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

/** Saved settings (anything loadData gave) over the defaults; missing or mistyped groups ignored. */
export function mergeSettings(saved: unknown): DandelionSettings {
  const from = isObject(saved) ? saved : {};
  const graph = (kind: GraphKind, defaults: GraphConfig) => {
    const over = isObject(from[kind]) ? (from[kind] as PartialGraphConfig) : undefined;
    return mergeGraphConfig(defaults, {
      ...over,
      display: isObject(over?.display) ? over?.display : undefined,
      forces: isObject(over?.forces) ? over?.forces : undefined,
      removeTags: Array.isArray(over?.removeTags)
        ? over.removeTags.filter((t): t is string => typeof t === "string")
        : undefined,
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

/** Tags typed into a setting: separated by commas or spaces, each without its `#`. */
export function parseTagList(text: string): string[] {
  const out: string[] = [];
  for (const part of text.split(/[\s,]+/)) {
    const tag = part.replace(/^#/, "").trim();
    if (tag !== "" && !out.includes(tag)) out.push(tag);
  }
  return out;
}
