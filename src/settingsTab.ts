// The settings tab: every graph option, for the local and the global graph. Each graph has a page,
// with a page for each section of its options (Filters, Content, Navigation, ...). Declared with
// Obsidian's setting definitions (1.13+), so they are searchable from the settings search; older
// versions get the same definitions drawn the classic way (see `display`).

import {
  Notice,
  PluginSettingTab,
  Setting,
  setIcon,
  type App,
  type SettingDefinition,
  type SettingDefinitionItem,
  type SettingGroupItem,
} from "obsidian";
import type { GraphConfig } from "./graph/config";
import type DandelionPlugin from "./main";
import { SECTIONS, optionValue, setOptionValue, type Option } from "./options";
import type { GraphKind } from "./settings";

/** Where the "Buy me a coffee" button at the bottom of the tab goes. */
export const COFFEE_URL = "https://www.buymeacoffee.com/macintyre.sunde";

/**
 * The "Buy me a coffee" button: a plain link drawn like one of Obsidian's accent buttons, in the
 * theme's colours, rather than Buy Me a Coffee's own script (plugins don't load remote code).
 */
function coffeeButton(el: HTMLElement): HTMLAnchorElement {
  const doc = el.ownerDocument;
  const link = doc.createElement("a");
  link.className = "dandelion-coffee";
  link.href = COFFEE_URL;
  link.target = "_blank";
  link.rel = "noopener";
  link.setAttribute("aria-label", "Buy me a coffee");
  const icon = doc.createElement("span");
  icon.className = "dandelion-coffee-icon";
  setIcon(icon, "coffee");
  const text = doc.createElement("span");
  text.textContent = "Buy me a coffee";
  link.append(icon, text);
  el.appendChild(link);
  return link;
}

const PAGES: { kind: GraphKind; name: string; desc: string }[] = [
  {
    kind: "localGraph",
    name: "Local graph",
    desc: "The notes linked to the one you have open, shown in the sidebar.",
  },
  {
    kind: "globalGraph",
    name: "Global graph",
    desc: "Every note in your vault, opened in its own tab.",
  },
];

export class DandelionSettingTab extends PluginSettingTab {
  constructor(
    app: App,
    private plugin: DandelionPlugin,
  ) {
    super(app, plugin);
  }

  private optionDefinition(kind: GraphKind, option: Option): SettingDefinition {
    const key = `${kind}.${option.key}`;
    const base = {
      name: option.name,
      desc: option.desc,
      visible: option.when ? () => option.when!(this.plugin.settings[kind]) : undefined,
    };
    switch (option.type) {
      case "toggle":
        return { ...base, control: { type: "toggle", key } };
      case "slider":
        return {
          ...base,
          control: {
            type: "slider",
            key,
            min: option.min,
            max: option.max,
            step: option.step,
            displayFormat: option.format ?? ((v) => String(v)),
          },
        };
      case "number":
        return {
          ...base,
          control: { type: "number", key, min: option.min, max: option.max, step: option.step },
        };
      case "dropdown":
        return { ...base, control: { type: "dropdown", key, options: option.options } };
      case "text":
        return { ...base, control: { type: "text", key, placeholder: option.placeholder } };
    }
  }

  /** A graph's page: a page for each section of its options, then its defaults button. */
  private pageItems(kind: GraphKind): SettingDefinitionItem[] {
    const sections: SettingGroupItem[] = SECTIONS.map((section) => ({
      type: "page",
      id: `${kind}-${section.id}`,
      name: section.heading,
      desc: section.desc,
      items: [
        {
          type: "group",
          id: `${kind}-${section.id}-options`,
          items: section.options.map((option) => this.optionDefinition(kind, option)),
        },
      ],
    }));
    const items: SettingDefinitionItem[] = [
      { type: "group", id: `${kind}-sections`, items: sections },
    ];
    items.push({
      type: "group",
      id: `${kind}-reset`,
      items: [
        {
          name: "Reset to defaults",
          desc: "Set every option for this graph back to how it was when you installed Dandelion.",
          action: () => {
            void this.plugin.resetGraphSettings(kind).then(() => {
              new Notice(
                `Dandelion: ${PAGES.find((p) => p.kind === kind)!.name.toLowerCase()} settings reset to defaults.`,
              );
              // Obsidian 1.13+ draws the tab from the definitions; before, `display` does.
              if (typeof this.update === "function") this.update();
              this.redraw();
            });
          },
        },
      ],
    });
    return items;
  }

  override getSettingDefinitions(): SettingDefinitionItem[] {
    const pages: SettingGroupItem[] = PAGES.map((page) => ({
      type: "page",
      id: page.kind,
      name: page.name,
      desc: page.desc,
      items: this.pageItems(page.kind),
    }));
    return [
      { type: "group", heading: "Graphs", items: pages },
      {
        type: "group",
        heading: "Export and import",
        items: [
          {
            name: "Export or import settings",
            desc: "Copy every setting as JSON, or paste settings in to replace them",
            action: () => this.plugin.openTransfer(),
          },
        ],
      },
      {
        type: "group",
        id: "support",
        items: [
          {
            name: "Support Dandelion",
            desc: "If Dandelion is useful to you, you can buy me a coffee",
            render: (setting) => {
              setting.setName("Support Dandelion");
              setting.setDesc("If Dandelion is useful to you, you can buy me a coffee");
              coffeeButton(setting.controlEl);
            },
          },
        ],
      },
    ];
  }

  /** The graph settings a control key (`globalGraph.display.lensMode`) is in, and its key there. */
  private locate(key: string): { config: GraphConfig; key: string } | null {
    const dot = key.indexOf(".");
    const kind = key.slice(0, dot);
    if (kind !== "localGraph" && kind !== "globalGraph") return null;
    return { config: this.plugin.settings[kind], key: key.slice(dot + 1) };
  }

  override getControlValue(key: string): unknown {
    const at = this.locate(key);
    return at ? optionValue(at.config, at.key) : undefined;
  }

  override async setControlValue(key: string, value: unknown): Promise<void> {
    const at = this.locate(key);
    if (!at || !setOptionValue(at.config, at.key, value)) return;
    // Shows or hides the options that depend on this one (Obsidian 1.13+; before, `display` does).
    if (typeof this.refreshDomState === "function") this.refreshDomState();
    await this.plugin.saveSettings(this);
  }

  /** The settings changed somewhere else (a graph's panel): show them as they are now. */
  settingsChanged(): void {
    if (typeof this.update === "function") this.update();
    this.redraw();
  }

  // Obsidian before 1.13 has no setting definitions: draw the same ones the classic way. Options
  // shown or hidden by another are worked out again whenever one changes.
  override display(): void {
    const { containerEl } = this;
    const scroll = containerEl.scrollTop;
    containerEl.empty();
    for (const item of this.getSettingDefinitions()) this.drawItem(containerEl, item);
    containerEl.scrollTop = scroll;
  }

  /** Re-renders the classic tab, where `refreshDomState` and `update` don't. */
  private redraw(): void {
    if (this.containerEl.isShown() && this.containerEl.querySelector(".dandelion-classic")) {
      this.display();
    }
  }

  private drawItem(el: HTMLElement, item: SettingDefinitionItem): void {
    const shown = (v: boolean | (() => boolean) | undefined) =>
      v === undefined || (typeof v === "function" ? v() : v);
    if ("type" in item && item.type === "page") {
      if (!shown(item.visible)) return;
      const heading = new Setting(el).setName(item.name).setHeading();
      heading.settingEl.addClass("dandelion-classic");
      if (typeof item.desc === "string") heading.setDesc(item.desc);
      for (const child of item.items ?? []) this.drawItem(el, child);
      return;
    }
    if ("type" in item && (item.type === "group" || item.type === "list")) {
      if (!shown(item.visible)) return;
      if (item.heading) new Setting(el).setName(item.heading).setHeading();
      for (const child of item.items ?? []) this.drawItem(el, child);
      return;
    }
    const def = item as SettingDefinition;
    if (!shown(def.visible)) return;
    const setting = new Setting(el).setName(def.name);
    if (def.desc) setting.setDesc(def.desc);
    if ("render" in def && def.render) {
      def.render(setting, undefined as never);
      return;
    }
    if ("action" in def && def.action) {
      const action = def.action;
      setting.addButton((b) => b.setButtonText(def.name).onClick(() => action(b.buttonEl, 0)));
      return;
    }
    if (!("control" in def) || !def.control) return;
    const control = def.control;
    const value = this.getControlValue(control.key);
    const set = async (v: unknown) => {
      await this.setControlValue(control.key, v);
      this.display();
    };
    switch (control.type) {
      case "toggle":
        setting.addToggle((t) => t.setValue(value === true).onChange(set));
        break;
      case "slider":
        setting.addSlider((s) =>
          s
            .setLimits(control.min, control.max, control.step)
            .setValue(typeof value === "number" ? value : control.min)
            .setDynamicTooltip()
            .onChange(set),
        );
        break;
      case "number":
        setting.addText((t) => {
          t.inputEl.type = "number";
          t.inputEl.inputMode = "decimal";
          if (control.step !== undefined) t.inputEl.step = String(control.step);
          t.setValue(String(value ?? "")).onChange((text) => {
            const n = Number(text);
            if (text.trim() !== "" && Number.isFinite(n)) void this.setControlValue(control.key, n);
          });
        });
        break;
      case "dropdown":
        setting.addDropdown((d) =>
          d
            .addOptions(control.options)
            .setValue(String(value ?? ""))
            .onChange(set),
        );
        break;
      case "text":
        setting.addText((t) =>
          t
            .setPlaceholder(control.placeholder ?? "")
            .setValue(String(value ?? ""))
            .onChange((text) => void this.setControlValue(control.key, text)),
        );
        break;
      default:
        break;
    }
  }
}
