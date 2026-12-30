// The two graph views: the local graph, round the open note (graph-view's sidebar graph), and the
// global graph of the whole vault (graph-view's pop-up), each filling its pane.

import {
  ItemView,
  Keymap,
  TFile,
  Platform,
  setIcon,
  type HoverParent,
  type HoverPopover,
  type WorkspaceLeaf,
} from "obsidian";
import { unresolvedLink, type NodeKind } from "./filter";
import { showMessage } from "./graph/graph";
import { renderGraph, type GraphHandle, type GraphHost, type HostNode } from "./graph/host";
import type DandelionPlugin from "./main";
import { GraphPanel } from "./panel";
import type { GraphKind } from "./settings";

export const LOCAL_VIEW = "dandelion-local-graph";
export const GLOBAL_VIEW = "dandelion-global-graph";
/** The hover-link source the views preview notes as (see Obsidian's Page preview plugin). */
export const HOVER_SOURCE = "dandelion";

// Icons Lucide has renamed, or may not have in an older Obsidian, and what to draw instead.
const ICON_FALLBACKS: Record<string, string> = {
  home: "house",
  "locate-fixed": "crosshair",
  "maximize-2": "expand",
  tag: "tags",
  settings: "gear",
};

/** Draws Lucide icon `name` into `el`, or a stand-in if this Obsidian hasn't got it. */
function drawIcon(el: HTMLElement, name: string) {
  setIcon(el, name);
  const fallback = ICON_FALLBACKS[name];
  if (!el.querySelector("svg") && fallback) setIcon(el, fallback);
}

export abstract class GraphView extends ItemView implements HoverParent {
  // Opening a note from the graph never replaces the graph.
  override navigation = false;
  // The page preview shown for a note the mouse is on (see `preview`).
  hoverPopover: HoverPopover | null = null;
  private graphEl: HTMLElement | null = null;
  private teardown: (() => void) | null = null;
  private handle: GraphHandle | null = null;
  // Bumped by every redraw, so one still drawing when another starts gives way to it.
  private generation = 0;
  // A redraw waiting for the pane to have a size (it has none while hidden).
  private waiting: { keep: boolean } | null = null;
  private sizeWatch: ResizeObserver | null = null;
  /** The current note the graph was last drawn for. */
  protected drawnFor: string | null = null;
  // What the graph last drawn showed (see FilteredVault), and which of its nodes are attachments
  // or notes that don't exist yet.
  private drawnSignature: string | null = null;
  private kinds: Record<string, NodeKind> = {};
  // The pane of buttons in the top right corner, which outlasts the graphs drawn under it: the
  // graph's own buttons, and the global graph's settings panel (see `addToolbarButtons`).
  protected toolbar: HTMLElement | null = null;
  protected toolbarRow: HTMLElement | null = null;

  constructor(
    leaf: WorkspaceLeaf,
    protected plugin: DandelionPlugin,
  ) {
    super(leaf);
  }

  /** Which settings the view draws with. */
  abstract readonly kind: GraphKind;

  override getIcon(): string {
    return "dandelion";
  }

  protected override async onOpen(): Promise<void> {
    this.contentEl.empty();
    this.contentEl.addClass("dandelion-view");
    this.graphEl = this.contentEl.createDiv({ cls: "dandelion-graph" });
    this.toolbar = this.contentEl.createDiv({ cls: "dandelion-toolbar" });
    this.toolbarRow = this.toolbar.createDiv({ cls: "dandelion-toolbar-row" });
    this.addToolbarButtons(this.toolbar, this.toolbarRow);
    // The pane's own window's, which may be a pop-out.
    const Watch =
      (this.contentEl.win as Window & typeof globalThis).ResizeObserver ?? ResizeObserver;
    this.sizeWatch = new Watch(() => this.onSize());
    this.sizeWatch.observe(this.graphEl);
    // Once the workspace is up, so the current note is known (and at once if it already is).
    this.app.workspace.onLayoutReady(() => void this.redraw());
  }

  /** Adds the view's own buttons (after the graph's) to its toolbar. */
  protected addToolbarButtons(_toolbar: HTMLElement, _row: HTMLElement): void {}

  /**
   * The settings changed, through `origin` (the settings tab, or a panel), or the view would
   * otherwise redraw with them anyway (see `saveSettings`).
   */
  settingsChanged(_origin: object | undefined): void {}

  protected override async onClose(): Promise<void> {
    this.generation++;
    this.sizeWatch?.disconnect();
    this.sizeWatch = null;
    this.stop();
  }

  private size(): [number, number] {
    const el = this.graphEl;
    return el ? [el.clientWidth, el.clientHeight] : [0, 0];
  }

  private onSize() {
    const [w, h] = this.size();
    if (!(w > 0 && h > 0)) return;
    if (this.waiting) {
      const { keep } = this.waiting;
      void this.redraw(keep);
      return;
    }
    this.handle?.resize(w, h);
  }

  private stop() {
    this.teardown?.();
    this.teardown = null;
    this.handle = null;
  }

  /**
   * Draws the graph afresh, from the vault and the settings as they are now. With `keep`, nodes
   * start where they are in the graph drawn now. A pane with no size (hidden) is drawn once it
   * has one.
   */
  async redraw(keep = false): Promise<void> {
    const el = this.graphEl;
    if (!el) return;
    const generation = ++this.generation;
    const [w, h] = this.size();
    if (!(w > 0 && h > 0)) {
      this.waiting = { keep: keep || !!this.waiting?.keep };
      return;
    }
    this.waiting = null;
    const positions = keep && this.handle ? this.handle.positions() : undefined;
    const view = keep && this.handle ? this.handle.viewState() : undefined;
    let vault;
    try {
      vault = await this.plugin.vaultData();
    } catch (_err) {
      if (generation === this.generation)
        showMessage(el, "Couldn't read the vault to draw the graph.");
      return;
    }
    if (generation !== this.generation) return;
    const current = this.plugin.current;
    let filtered;
    try {
      filtered = await this.plugin.filtered(vault, this.kind, current);
    } catch (err) {
      console.error("[Dandelion] Could not filter the vault:", err);
      if (generation === this.generation)
        showMessage(el, "Couldn't read the vault to draw the graph.");
      return;
    }
    if (generation !== this.generation) return;
    this.stop();
    this.drawnFor = current;
    this.drawnSignature = filtered.signature;
    this.kinds = filtered.kinds;
    if (this.kind === "localGraph" && current === null) {
      showMessage(el, "Open a note to see its links.");
      return;
    }
    const config = this.plugin.settings[this.kind];
    const plugin = this.plugin;
    const host: GraphHost = {
      config,
      data: filtered.data,
      kinds: filtered.kinds,
      externalLinks: vault.externalLinks,
      linkImages: vault.linkImages,
      current,
      visited: plugin.visited,
      homeId: config.homeButton ? plugin.resolveNote(config.homePage) : null,
      hideTags: plugin.hideTags,
      toolbar:
        this.toolbar && this.toolbarRow
          ? { buttons: this.toolbarRow, area: this.toolbar }
          : undefined,
      positions,
      view,
      isStale: () => generation !== this.generation,
      attach: (handle) => {
        this.handle = handle;
      },
      open: (node, event) => this.openNode(node, event),
      hover: (node, event, target) => this.preview(node, event, target),
      toggleTags: () => void plugin.toggleTags(),
      openGlobal: this.kind === "localGraph" ? () => void plugin.openGlobal() : undefined,
      icon: (button, name) => drawIcon(button, name),
      imageUrl: (src) => plugin.imageUrl(src),
      fetchImage: (url) => plugin.fetchImage(url),
    };
    let teardown: () => void;
    try {
      teardown = await renderGraph(el, host);
    } catch (err) {
      console.error("[Dandelion] Could not draw the graph:", err);
      if (generation === this.generation)
        showMessage(el, "Something went wrong drawing the graph.");
      return;
    }
    if (generation !== this.generation) {
      teardown();
      return;
    }
    this.teardown = teardown;
  }

  /**
   * The current note changed, or a node was visited: the local graph is redrawn round a new note,
   * and otherwise the graph is recoloured.
   */
  noteChanged(): void {
    if (this.kind === "localGraph" && this.plugin.current !== this.drawnFor) {
      void this.redraw();
      return;
    }
    this.handle?.setCurrent(this.plugin.current, this.plugin.visited);
    this.drawnFor = this.plugin.current;
  }

  /**
   * The vault changed: redraws the graph, keeping where its nodes are, if what it shows changed
   * (its notes, links, tags or titles, or the notes its search finds).
   */
  async dataChanged(): Promise<void> {
    if (this.waiting) return;
    const generation = this.generation;
    const vault = await this.plugin.vaultData();
    const filtered = await this.plugin.filtered(vault, this.kind, this.plugin.current);
    if (generation !== this.generation) return;
    if (filtered.signature !== this.drawnSignature) void this.redraw(true);
  }

  /** The theme or a CSS snippet changed. */
  themeChanged(): void {
    this.handle?.refreshTheme();
  }

  private openNode(node: HostNode, event: PointerEvent) {
    if (node.external) {
      this.contentEl.win.open(node.id, "_blank", "noopener");
      return;
    }
    if (node.tag) {
      this.plugin.searchTag(node.id);
      return;
    }
    // A note that doesn't exist yet is made, as clicking its link would make it.
    if (this.kinds[node.id] === "unresolved") {
      void this.app.workspace.openLinkText(
        unresolvedLink(node.id),
        this.plugin.current ?? "",
        Keymap.isModEvent(event),
      );
      return;
    }
    const file = this.app.vault.getAbstractFileByPath(node.id);
    if (file instanceof TFile)
      void this.app.workspace.getLeaf(Keymap.isModEvent(event)).openFile(file);
  }

  private preview(node: HostNode, event: PointerEvent, target: HTMLElement) {
    if (node.tag || node.external || this.kinds[node.id] === "unresolved") return;
    this.app.workspace.trigger("hover-link", {
      event,
      source: HOVER_SOURCE,
      hoverParent: this,
      targetEl: target,
      linktext: node.id,
      sourcePath: this.plugin.current ?? "",
    });
  }
}

export class LocalGraphView extends GraphView {
  readonly kind = "localGraph";

  getViewType(): string {
    return LOCAL_VIEW;
  }

  getDisplayText(): string {
    return "Dandelion local graph";
  }
}

export class GlobalGraphView extends GraphView {
  readonly kind = "globalGraph";
  private panel: GraphPanel | null = null;

  // A gear that opens the settings panel under the buttons, as on Obsidian's own graph.
  protected override addToolbarButtons(toolbar: HTMLElement, row: HTMLElement): void {
    const gear = row.createEl("button", { cls: "clickable-icon dandelion-panel-toggle" });
    drawIcon(gear, "settings");
    gear.setAttribute("aria-label", "Graph settings");
    const panel = new GraphPanel(
      this.plugin,
      this.kind,
      toolbar.createDiv({ cls: "dandelion-panel" }),
    );
    this.panel = panel;
    const show = (open: boolean) => {
      toolbar.toggleClass("is-open", open);
      gear.toggleClass("is-active", open);
      gear.setAttribute("aria-pressed", open ? "true" : "false");
      // Drawn when opened, from the settings as they are then.
      if (open) panel.render();
    };
    const setOpen = (open: boolean) => {
      this.plugin.panel.open = open;
      this.plugin.savePanel();
      show(open);
    };
    gear.addEventListener("click", () => setOpen(!this.plugin.panel.open));
    show(this.plugin.panel.open);
    // On a touch screen the panel covers much of the graph, so a tap anywhere outside it closes
    // it, as a menu would, and does nothing else: caught before it reaches the graph. A mouse
    // leaves it open, as on Obsidian's own graph.
    this.registerDomEvent(
      this.contentEl,
      "pointerdown",
      (e: PointerEvent) => {
        if (!this.plugin.panel.open || toolbar.contains(e.target as Node)) return;
        if (e.pointerType === "mouse" && !Platform.isMobile) return;
        e.stopPropagation();
        e.preventDefault();
        setOpen(false);
      },
      { capture: true },
    );
  }

  override settingsChanged(origin: object | undefined): void {
    if (this.panel && origin !== this.panel && this.plugin.panel.open) this.panel.render();
  }

  protected override async onClose(): Promise<void> {
    this.panel?.destroy();
    await super.onClose();
  }

  getViewType(): string {
    return GLOBAL_VIEW;
  }

  getDisplayText(): string {
    return "Dandelion graph";
  }
}
