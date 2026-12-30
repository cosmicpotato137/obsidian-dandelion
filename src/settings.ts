// The plugin's settings, kept in its data.json in the same shape as graph-view's options in a
// Quartz config: `localGraph` and `globalGraph`, each with its `display` and `forces`.

import {
  globalGraphDefaults,
  localGraphDefaults,
  mergeGraphConfig,
  type GraphConfig,
  type PartialGraphConfig,
} from "./graph/config";

export interface DandelionSettings {
  localGraph: GraphConfig;
  globalGraph: GraphConfig;
}

export type GraphKind = "localGraph" | "globalGraph";

export function defaultSettings(): DandelionSettings {
  return {
    localGraph: mergeGraphConfig(localGraphDefaults),
    globalGraph: mergeGraphConfig(globalGraphDefaults),
  };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Those of `values`' keys that `known` has too: settings Dandelion no longer has are dropped. */
function knownKeys(values: unknown, known: object): Record<string, unknown> | undefined {
  if (!isObject(values)) return undefined;
  return Object.fromEntries(
    Object.entries(values).filter(([key]) => Object.prototype.hasOwnProperty.call(known, key)),
  );
}

/**
 * A graph's saved settings from before options were renamed (Dandelion 1.4 and earlier), in
 * today's names: `focusCurrent` is `focusCurrentOnOpen`; `display.lens` is `lensMode` (`"focus"`
 * is `"follow"`, `"scroll"` is `"fixed"`); `display.organic` and `organicStyle` are `graphStyle`
 * (`organic: false` is `"none"`); `forces.hoverSettleFade` is `simulationStopTime`; and
 * `display.lensSmoothing`, a fraction then, is a percentage now. Saved settings always held every
 * option, so those with `display.lens` are from then. Anything else is left as it was.
 */
export function migrateGraphSettings(saved: unknown): unknown {
  if (!isObject(saved)) return saved;
  const out: Record<string, unknown> = { ...saved };
  if ("focusCurrent" in out && !("focusCurrentOnOpen" in out)) {
    out.focusCurrentOnOpen = out.focusCurrent;
  }
  if (isObject(out.display)) {
    const display: Record<string, unknown> = { ...out.display };
    if (typeof display.lens === "string" && !("lensMode" in display)) {
      const lens = display.lens;
      display.lensMode = lens === "focus" ? "follow" : lens === "scroll" ? "fixed" : lens;
      if (typeof display.lensSmoothing === "number") display.lensSmoothing *= 100;
    }
    if (!("graphStyle" in display)) {
      if (display.organic === false) display.graphStyle = "none";
      else if (typeof display.organicStyle === "string") display.graphStyle = display.organicStyle;
    }
    out.display = display;
  }
  if (isObject(out.forces) && "hoverSettleFade" in out.forces) {
    out.forces = { simulationStopTime: out.forces.hoverSettleFade, ...out.forces };
  }
  return out;
}

/**
 * Saved settings (anything loadData gave) over the defaults: those saved under old names renamed
 * (see migrateGraphSettings), missing or mistyped groups ignored, and options that are gone (hover
 * highlighting, say) dropped.
 */
export function mergeSettings(saved: unknown): DandelionSettings {
  const from = isObject(saved) ? saved : {};
  const graph = (kind: GraphKind, defaults: GraphConfig) => {
    const over = knownKeys(migrateGraphSettings(from[kind]), defaults) as
      PartialGraphConfig | undefined;
    return mergeGraphConfig(defaults, {
      ...over,
      display: knownKeys(over?.display, defaults.display),
      forces: knownKeys(over?.forces, defaults.forces),
    });
  };
  return {
    localGraph: graph("localGraph", localGraphDefaults),
    globalGraph: graph("globalGraph", globalGraphDefaults),
  };
}

/** The value at a dotted `path` ("globalGraph.display.lensMagnification") in `root`. */
export function getPath(root: unknown, path: string): unknown {
  let at: unknown = root;
  for (const part of path.split(".")) {
    if (!isObject(at)) return undefined;
    at = at[part];
  }
  return at;
}

/** Sets the value at a dotted `path` in `root`, whose parents must already exist. */
export function setPath(root: unknown, path: string, value: unknown): boolean {
  const parts = path.split(".");
  const last = parts.pop();
  let at: unknown = root;
  for (const part of parts) {
    if (!isObject(at)) return false;
    at = at[part];
  }
  if (!isObject(at) || last === undefined) return false;
  at[last] = value;
  return true;
}
