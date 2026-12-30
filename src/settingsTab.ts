// The settings tab: every graph option, for the local and the global graph, each on its own page.
// Declared with Obsidian's setting definitions (1.13+), so they are searchable from the settings
// search; older versions get the same definitions drawn the classic way (see `display`).

import {
  Notice,
  PluginSettingTab,
  Setting,
  type App,
  type SettingDefinition,
  type SettingDefinitionItem,
  type SettingGroupItem,
} from "obsidian";
import type { GraphConfig } from "./graph/config";
import type DandelionPlugin from "./main";
import { getPath, parseTagList, setPath, type GraphKind } from "./settings";

type Cfg = GraphConfig;

/** One option, as the tab shows it. `key` is its path within a graph's settings. */
type Option = {
  key: string;
  name: string;
  desc: string;
  /** Shown only while this holds for the graph's settings. */
  when?: (cfg: Cfg) => boolean;
} & (
  | { type: "toggle" }
  | { type: "slider"; min: number; max: number; step: number; format?: (v: number) => string }
  | { type: "number"; min?: number; max?: number; step?: number | "any" }
  | { type: "dropdown"; options: Record<string, string> }
  | { type: "text"; placeholder?: string }
);

interface Section {
  heading: string;
  options: Option[];
}

const ms = (v: number) => `${v} ms`;
const px = (v: number) => `${v} px`;
const times = (v: number) => `${v}×`;
const percent = (v: number) => `${v}%`;
const zeroOff = (f: (v: number) => string) => (v: number) => (v === 0 ? "off" : f(v));
const organic = (c: Cfg) => c.display.organic;
const focusLens = (c: Cfg) => c.display.lens !== "scroll";
const scrollLens = (c: Cfg) => c.display.lens !== "focus";

const SECTIONS: Section[] = [
  {
    heading: "Content",
    options: [
      {
        key: "depth",
        name: "Depth",
        desc: "How many links away from the current note to show. All shows every note.",
        type: "slider",
        min: -1,
        max: 6,
        step: 1,
        format: (v) => (v < 0 ? "all" : String(v)),
      },
      {
        key: "showTags",
        name: "Tags",
        desc: "Show a node for each tag, linked to the notes tagged with it.",
        type: "toggle",
      },
      {
        key: "tagToggle",
        name: "Tag toggle button",
        desc: "Show a button that hides tag nodes. The choice is shared by every graph and remembered.",
        type: "toggle",
        when: (c) => c.showTags,
      },
      {
        key: "removeTags",
        name: "Left-out tags",
        desc: "Tags never shown as nodes, separated by commas or spaces.",
        type: "text",
        placeholder: "draft, private",
        when: (c) => c.showTags,
      },
      {
        key: "showExternalLinks",
        name: "External links",
        desc: "Show a node (a diamond) for each http(s) link in a note.",
        type: "toggle",
      },
      {
        key: "showLinkImages",
        name: "Link images",
        desc:
          "Draw a node as an image when a note links to it with an image inside the link, as in " +
          "[![](cover.png)](Other note.md) or [![logo](logo.svg)](https://example.com).",
        type: "toggle",
      },
    ],
  },
  {
    heading: "Navigation",
    options: [
      {
        key: "drag",
        name: "Drag nodes",
        desc: "Let a mouse move nodes around. A finger never does: it scrolls the graph.",
        type: "toggle",
      },
      {
        key: "zoom",
        name: "Zoom",
        desc: "Zoom with the mouse wheel, a trackpad pinch, or two fingers on a touch screen.",
        type: "toggle",
      },
      {
        key: "maxZoomIn",
        name: "Most zoom in",
        desc: "How far in the graph can be zoomed, as a percentage of its first size.",
        type: "slider",
        min: 100,
        max: 1600,
        step: 25,
        format: percent,
        when: (c) => c.zoom,
      },
      {
        key: "maxZoomOut",
        name: "Most zoom out",
        desc: "How far out the graph can be zoomed, as a percentage of its first size.",
        type: "slider",
        min: 1,
        max: 100,
        step: 1,
        format: percent,
        when: (c) => c.zoom,
      },
      {
        key: "homeButton",
        name: "Home button",
        desc: "Show a button that highlights the home note and brings it into view, zoomed as at first.",
        type: "toggle",
      },
      {
        key: "homePage",
        name: "Home note",
        desc: "The note the home button goes to, named as a link would name it.",
        type: "text",
        placeholder: "index",
        when: (c) => c.homeButton,
      },
      {
        key: "locateButton",
        name: "Locate button",
        desc: "Show a button that highlights the current note and centres the view on it.",
        type: "toggle",
      },
      {
        key: "focusCurrent",
        name: "Open on the current note",
        desc: "Highlight the current note as soon as the graph is drawn, as the home button does.",
        type: "toggle",
      },
      {
        key: "tapAction",
        name: "Tap action",
        desc: "What tapping a node on a touch screen does. Select highlights it first; a second tap opens it.",
        type: "dropdown",
        options: { open: "Open the note", select: "Select, then open" },
      },
    ],
  },
  {
    heading: "Hover",
    options: [
      {
        key: "hover",
        name: "Hover effects",
        desc:
          "Highlight a hovered node's neighbourhood and simulate it apart from the rest. Off, " +
          "only dragging a node highlights it.",
        type: "toggle",
      },
      {
        key: "focusOnHover",
        name: "Dim the rest",
        desc: "While a node is highlighted, dim everything but its neighbourhood.",
        type: "toggle",
      },
      {
        key: "display.hoverDelay",
        name: "Hover delay",
        desc: "How long the mouse has to rest on a node before it is highlighted.",
        type: "slider",
        min: 0,
        max: 1000,
        step: 25,
        format: zeroOff(ms),
      },
      {
        key: "display.hoverFade",
        name: "Highlight fade",
        desc: "How long the highlight takes to fade in or out.",
        type: "slider",
        min: 0,
        max: 1500,
        step: 25,
        format: zeroOff(ms),
      },
      {
        key: "display.hoverLinkSlack",
        name: "Link slack",
        desc: "How far the mouse may stray from a highlighted link and keep the highlight, to follow it.",
        type: "slider",
        min: 0,
        max: 60,
        step: 1,
        format: px,
      },
      {
        key: "display.hoverShift",
        name: "Shift against the mouse",
        desc: "How far the highlighted nodes move against the mouse, as a multiple of how far it moves.",
        type: "slider",
        min: 0,
        max: 4,
        step: 0.1,
        format: times,
      },
      {
        key: "display.hoverEdgeBias",
        name: "Edge bias",
        desc: "How strongly that shift keeps the highlighted nodes off the edges.",
        type: "slider",
        min: 0,
        max: 8,
        step: 0.1,
      },
    ],
  },
  {
    heading: "Appearance",
    options: [
      {
        key: "scale",
        name: "Spread",
        desc: "How spread out the graph is drawn under the lens.",
        type: "slider",
        min: 0.1,
        max: 3,
        step: 0.05,
        format: times,
      },
      {
        key: "fontSize",
        name: "Label size",
        desc: "Label text size, as a multiple of 15 px.",
        type: "slider",
        min: 0.2,
        max: 2,
        step: 0.05,
      },
      {
        key: "display.labelWidth",
        name: "Label width",
        desc: "Widest a line of label text may be, in multiples of the label size; longer titles wrap.",
        type: "slider",
        min: 0,
        max: 40,
        step: 1,
        format: (v) => (v === 0 ? "no wrap" : `${v} em`),
      },
      {
        key: "display.textFadeThreshold",
        name: "Text fade threshold",
        desc: "Lens magnification (as a power of two) at which labels are fully shown.",
        type: "slider",
        min: -3,
        max: 3,
        step: 0.1,
      },
      {
        key: "display.nodeSize",
        name: "Node size",
        desc: "Node size multiplier.",
        type: "slider",
        min: 0.1,
        max: 5,
        step: 0.1,
        format: times,
      },
      {
        key: "display.linkThickness",
        name: "Link thickness",
        desc: "Link thickness multiplier.",
        type: "slider",
        min: 0.1,
        max: 5,
        step: 0.1,
        format: times,
      },
      {
        key: "display.imageSize",
        name: "Image node size",
        desc: "How much bigger a node drawn as an image is than a plain one.",
        type: "slider",
        min: 0.5,
        max: 5,
        step: 0.1,
        format: times,
      },
      {
        key: "display.arrows",
        name: "Arrows",
        desc: "Draw arrowheads showing which way each link points.",
        type: "toggle",
      },
    ],
  },
  {
    heading: "Organic membrane",
    options: [
      {
        key: "display.organic",
        name: "Organic rendering",
        desc: "Draw nodes and links as one smooth membrane, so links melt into the nodes they join.",
        type: "toggle",
      },
      {
        key: "display.organicStyle",
        name: "Style",
        desc: "Cells gives each node a cell, with walls between neighbouring cells; goo is smooth.",
        type: "dropdown",
        options: { cells: "Cells", goo: "Goo" },
        when: organic,
      },
      {
        key: "display.cellSize",
        name: "Cell size",
        desc: "How far each cell reaches past its node.",
        type: "slider",
        min: 0,
        max: 60,
        step: 1,
        format: px,
        when: (c) => c.display.organic && c.display.organicStyle === "cells",
      },
      {
        key: "display.organicBlend",
        name: "Blend",
        desc: "How far apart shapes start melting together, as a multiple of the default.",
        type: "slider",
        min: 0.2,
        max: 4,
        step: 0.05,
        format: times,
        when: organic,
      },
      {
        key: "display.organicGlow",
        name: "Glow",
        desc: "Opacity of the soft halo round the membrane.",
        type: "slider",
        min: 0,
        max: 1,
        step: 0.05,
        when: organic,
      },
    ],
  },
  {
    heading: "Lens",
    options: [
      {
        key: "display.lens",
        name: "Lens",
        desc:
          "Focus magnifies the area under the mouse. Scroll holds the lens at the centre and " +
          "scrolls the graph under it. Auto uses scroll on touch screens and focus otherwise.",
        type: "dropdown",
        options: { auto: "Auto", focus: "Focus", scroll: "Scroll" },
      },
      {
        key: "display.lensMagnification",
        name: "Magnification",
        desc: "How much bigger nodes are at the lens centre than in the plain layout.",
        type: "slider",
        min: 1,
        max: 16,
        step: 0.5,
        format: times,
      },
      {
        key: "display.lensReach",
        name: "Reach",
        desc: "How far outside the graph the mouse starts drawing nodes towards itself.",
        type: "slider",
        min: 0,
        max: 300,
        step: 5,
        format: zeroOff(px),
        when: focusLens,
      },
      {
        key: "display.lensPull",
        name: "Pull",
        desc: "How strongly nodes are drawn towards a mouse approaching from outside.",
        type: "slider",
        min: 0,
        max: 0.9,
        step: 0.05,
        when: focusLens,
      },
      {
        key: "display.lensLinkPull",
        name: "Link pull",
        desc: "How much a link near the lens shortens, as a fraction of its length.",
        type: "slider",
        min: 0,
        max: 0.9,
        step: 0.05,
      },
      {
        key: "display.lensLinkPullRadius",
        name: "Link pull radius",
        desc: "How close the lens centre must come to a node for its links to start pulling in.",
        type: "slider",
        min: 0,
        max: 400,
        step: 10,
        format: px,
      },
      {
        key: "display.lensInset",
        name: "Inset",
        desc: "Gap between the pane's edge and the box nodes are kept in.",
        type: "slider",
        min: 0,
        max: 100,
        step: 1,
        format: px,
      },
      {
        key: "display.lensHideScale",
        name: "Hide scale",
        desc: "Nodes the lens shrinks below this fraction of their size fade out. 0 never hides them.",
        type: "slider",
        min: 0,
        max: 1,
        step: 0.05,
      },
      {
        key: "display.lensLabelRadius",
        name: "Label radius",
        desc: "No label is drawn further than this from the lens centre. 0 shows every label.",
        type: "slider",
        min: 0,
        max: 800,
        step: 10,
        format: zeroOff(px),
      },
      {
        key: "display.lensSmoothing",
        name: "Smoothing",
        desc: "How gently the lens follows the mouse: 0 snaps, 0.95 drifts.",
        type: "slider",
        min: 0,
        max: 0.95,
        step: 0.05,
      },
      {
        key: "display.lensTransition",
        name: "Transition",
        desc: "How long the lens takes to blend in as the mouse enters the graph.",
        type: "slider",
        min: 0,
        max: 2000,
        step: 50,
        format: zeroOff(ms),
        when: focusLens,
      },
      {
        key: "display.lensSpread",
        name: "Neighbour spread",
        desc:
          "Scroll lens: the least gap between a selected node's neighbours, spread on rings round " +
          "it. 0 leaves them to the physics.",
        type: "slider",
        min: 0,
        max: 100,
        step: 1,
        format: zeroOff(px),
        when: scrollLens,
      },
      {
        key: "display.scrollSpeed",
        name: "Scroll speed",
        desc: "Scroll lens: how far the graph moves for each pixel a finger drags it.",
        type: "slider",
        min: 0.1,
        max: 10,
        step: 0.1,
        format: times,
        when: scrollLens,
      },
      {
        key: "display.nodeSpacing",
        name: "Node spacing",
        desc:
          "The least room each node gets on screen. A graph that would be drawn tighter overflows " +
          "the pane instead, and only the part in view is simulated. 0 always fits the whole graph.",
        type: "slider",
        min: 0,
        max: 200,
        step: 1,
        format: zeroOff(px),
      },
      {
        key: "display.lensEdgePan",
        name: "Edge pan",
        desc: "Focus lens, on a graph bigger than the pane: how near an edge the mouse moves the view.",
        type: "slider",
        min: 0,
        max: 200,
        step: 5,
        format: zeroOff(px),
        when: focusLens,
      },
    ],
  },
  {
    heading: "Forces",
    options: [
      {
        key: "forces.centreForce",
        name: "Centre force",
        desc: "Pulls every node towards the centre.",
        type: "slider",
        min: 0,
        max: 1,
        step: 0.01,
      },
      {
        key: "forces.repelForce",
        name: "Repel force",
        desc: "Pushes all nodes away from one another.",
        type: "slider",
        min: 0,
        max: 20,
        step: 0.1,
      },
      {
        key: "forces.linkForce",
        name: "Link force",
        desc: "Pulls linked nodes towards each other.",
        type: "slider",
        min: 0,
        max: 1,
        step: 0.01,
      },
      {
        key: "forces.linkDistance",
        name: "Link distance",
        desc: "Length links settle at when nothing else pulls on them.",
        type: "slider",
        min: 30,
        max: 500,
        step: 1,
      },
      {
        key: "forces.hoverRestHold",
        name: "Rest hold",
        desc: "While a node is hovered, how long the rest of the graph keeps moving before it settles.",
        type: "slider",
        min: 0,
        max: 10000,
        step: 100,
        format: ms,
      },
      {
        key: "forces.hoverFocusHold",
        name: "Focus hold",
        desc: "While a node is hovered or dragged, how long its neighbourhood keeps moving.",
        type: "slider",
        min: 0,
        max: 10000,
        step: 100,
        format: ms,
      },
      {
        key: "forces.hoverSettleFade",
        name: "Settle fade",
        desc: "How long settling, and the stops below, take to ease the motion down to nothing.",
        type: "slider",
        min: 0,
        max: 5000,
        step: 50,
        format: zeroOff(ms),
      },
      {
        key: "forces.stopAfter",
        name: "Stop after",
        desc: "Seconds the physics runs for after whatever last set it going. 0 never stops it so.",
        type: "slider",
        min: 0,
        max: 60,
        step: 1,
        format: (v) => (v === 0 ? "never" : `${v} s`),
      },
      {
        key: "forces.stopEnergy",
        name: "Stop energy",
        desc:
          "Percent of its peak energy at which the physics is brought to a stop. 0 never stops it " +
          "so; much above 0.001 stops the first layout before it has unfolded.",
        type: "number",
        min: 0,
        max: 100,
        step: "any",
      },
    ],
  },
];

const PAGES: { kind: GraphKind; name: string; desc: string }[] = [
  {
    kind: "localGraph",
    name: "Local graph",
    desc: "The graph round the open note, in the sidebar.",
  },
  {
    kind: "globalGraph",
    name: "Global graph",
    desc: "Every note in the vault, in a tab of its own.",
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

  private pageItems(kind: GraphKind): SettingDefinitionItem[] {
    const items: SettingDefinitionItem[] = SECTIONS.map((section) => ({
      type: "group",
      id: `${kind}-${section.heading}`,
      heading: section.heading,
      items: section.options.map((option) => this.optionDefinition(kind, option)),
    }));
    items.push({
      type: "group",
      id: `${kind}-reset`,
      items: [
        {
          name: "Restore defaults",
          desc: "Set every option on this page back to its default.",
          action: () => {
            void this.plugin.resetGraphSettings(kind).then(() => {
              new Notice("Dandelion: restored the defaults.");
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
    return [{ type: "group", heading: "Graphs", items: pages }];
  }

  override getControlValue(key: string): unknown {
    const value = getPath(this.plugin.settings, key);
    return Array.isArray(value) ? value.join(", ") : value;
  }

  override async setControlValue(key: string, value: unknown): Promise<void> {
    const current = getPath(this.plugin.settings, key);
    const next = Array.isArray(current) && typeof value === "string" ? parseTagList(value) : value;
    if (typeof current === "number" && (typeof next !== "number" || !Number.isFinite(next))) return;
    setPath(this.plugin.settings, key, next);
    // Shows or hides the options that depend on this one (Obsidian 1.13+; before, `display` does).
    if (typeof this.refreshDomState === "function") this.refreshDomState();
    await this.plugin.saveSettings();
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
