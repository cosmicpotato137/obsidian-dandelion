// Exporting and importing the settings: every option of both graphs as JSON, in a window where
// they can be copied out, or replaced by pasting settings in (see TransferModal).

import { Modal, Notice, type App } from "obsidian";
import type DandelionPlugin from "./main";
import { defaultSettings, mergeSettings, type DandelionSettings } from "./settings";

/** The settings as they are now, as JSON: `localGraph` and `globalGraph`, each in full. */
export function settingsToText(settings: DandelionSettings): string {
  return JSON.stringify(settings, null, 2);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Settings read from `text` (as `settingsToText` writes them): over the defaults, as saved
 * settings are loaded (old names renamed, unknown options dropped), and any option whose value
 * isn't of its type left at its default and listed in `ignored` (`localGraph.depth`). Throws an
 * Error saying what is wrong when the text isn't settings at all.
 */
export function settingsFromText(text: string): {
  settings: DandelionSettings;
  ignored: string[];
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    throw new Error(`Not valid JSON: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (!isObject(parsed) || !(isObject(parsed.localGraph) || isObject(parsed.globalGraph))) {
    throw new Error('Expected an object with "localGraph" and "globalGraph".');
  }
  const settings = mergeSettings(parsed);
  const defaults = defaultSettings();
  const ignored: string[] = [];
  // A group that isn't an object is left out when merging: say so.
  for (const kind of ["localGraph", "globalGraph"] as const) {
    const graph = parsed[kind];
    if (!isObject(graph)) continue;
    for (const group of ["display", "forces"]) {
      if (group in graph && !isObject(graph[group])) ignored.push(`${kind}.${group}`);
    }
  }
  // Puts back the default for every value in `into` of another type than its default in `from`.
  const check = (into: Record<string, unknown>, from: Record<string, unknown>, path: string) => {
    for (const [key, base] of Object.entries(from)) {
      const value = into[key];
      if (isObject(base)) {
        if (isObject(value)) check(value, base, `${path}.${key}`);
        else {
          into[key] = base;
          ignored.push(`${path}.${key}`);
        }
      } else if (
        typeof value !== typeof base ||
        (typeof value === "number" && !Number.isFinite(value))
      ) {
        into[key] = base;
        ignored.push(`${path}.${key}`);
      }
    }
  };
  for (const kind of ["localGraph", "globalGraph"] as const) {
    check(
      settings[kind] as unknown as Record<string, unknown>,
      defaults[kind] as unknown as Record<string, unknown>,
      kind,
    );
  }
  return { settings, ignored };
}

/**
 * A window holding every setting as JSON: Copy puts it on the clipboard, and Import replaces the
 * settings with whatever has been pasted in its place (see `settingsFromText`).
 */
export class TransferModal extends Modal {
  constructor(
    app: App,
    private plugin: DandelionPlugin,
  ) {
    super(app);
  }

  override onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    this.modalEl.addClass("dandelion-transfer");
    this.titleEl.setText("Export or import settings");
    contentEl.createEl("p", {
      cls: "dandelion-transfer-desc",
      text: "Copy these settings to keep or share them, or paste settings here and import them.",
    });
    const text = contentEl.createEl("textarea", { cls: "dandelion-transfer-text" });
    text.spellcheck = false;
    text.rows = 18;
    text.value = settingsToText(this.plugin.settings);
    const error = contentEl.createDiv({ cls: "dandelion-transfer-error" });
    const buttons = contentEl.createDiv({ cls: "modal-button-container" });
    const copy = buttons.createEl("button", { text: "Copy" });
    copy.addEventListener("click", () => {
      void navigator.clipboard.writeText(text.value).then(
        () => new Notice("Dandelion: settings copied."),
        () => new Notice("Dandelion: couldn't copy the settings."),
      );
    });
    const apply = buttons.createEl("button", { cls: "mod-cta", text: "Import" });
    apply.addEventListener("click", () => {
      let read;
      try {
        read = settingsFromText(text.value);
      } catch (err) {
        error.setText(err instanceof Error ? err.message : String(err));
        return;
      }
      error.setText("");
      void this.plugin.importSettings(read.settings).then(() => {
        new Notice(
          read.ignored.length > 0
            ? `Dandelion: settings imported, except ${read.ignored.join(", ")}.`
            : "Dandelion: settings imported.",
        );
        this.close();
      });
    });
  }

  override onClose(): void {
    this.contentEl.empty();
  }
}
