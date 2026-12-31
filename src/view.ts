// The two graph views: the local graph, round the open note, and the global graph of the whole
// vault, each filling its pane.

import {
  ItemView,
  Keymap,
  SearchComponent,
  TFile,
  Platform,
  debounce,
  setIcon,
  type HoverParent,
  type HoverPopover,
  type WorkspaceLeaf,
} from "obsidian";
import { unresolvedLink, type NodeKind } from "./filter";
import { showMessage } from "./graph/graph";
import {
  renderGraph,
  type GraphHandle,
  type GraphHost,
  type HostNode,
  type Trail,
} from "./graph/host";
import type DandelionPlugin from "./main";
import { GraphPanel } from "./panel";
import type { GraphKind } from "./settings";

export const LOCAL_VIEW = "dandelion-local-graph";
export const GLOBAL_VIEW = "dandelion-global-graph";
/** The hover-link source the views preview notes as (see Obsidian's Page preview plugin). */
export const HOVER_SOURCE = "dandelion";

// How long typing in the search field pauses before the graph is filtered by it.
const TYPING_PAUSE = 400;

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

/** How far `el` is moved down by its CSS transform, in pixels (0 for none). */
function translateY(win: Window | null, el: HTMLElement): number {
  const transform = win?.getComputedStyle(el).transform ?? "";
  const matrix = /^matrix(3d)?\((.*)\)$/.exec(transform.trim());
  if (!matrix) return 0;
  const values = matrix[2]!.split(",").map(Number);
  const y = matrix[1] ? values[13] : values[5];
  return y !== undefined && Number.isFinite(y) ? y : 0;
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
  // graph's own buttons, the search button and its field, and the gear and its settings panel.
  protected toolbar: HTMLElement | null = null;
  protected toolbarRow: HTMLElement | null = null;
  // The search button, its field, and whether that is open (see `addSearch`).
  private searchButton: HTMLElement | null = null;
  private search: SearchComponent | null = null;
  private searchOpen = false;
  // The settings panel the gear opens (see `addPanel`).
  private panel: GraphPanel | null = null;
  // The nodes highlighted, for the graph's back and forward buttons: kept here, so a redraw goes
  // on from them.
  private trail: Trail = { ids: [], at: -1 };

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
    this.addSearch(this.toolbar, this.toolbarRow);
    this.addPanel(this.toolbar, this.toolbarRow);
    // The pane's own window's, which may be a pop-out.
    const Watch =
      (this.contentEl.win as Window & typeof globalThis).ResizeObserver ?? ResizeObserver;
    this.sizeWatch = new Watch(() => this.onSize());
    this.sizeWatch.observe(this.graphEl);
    // Obsidian's bars can come and go over the pane without it changing size.
    this.registerEvent(this.app.workspace.on("resize", () => this.fitToolbar()));
    this.registerEvent(this.app.workspace.on("layout-change", () => this.fitToolbar()));
    // Once the workspace is up, so the current note is known (and at once if it already is).
    this.app.workspace.onLayoutReady(() => void this.redraw());
  }

  /**
   * The gear, after the search button, and the settings panel it opens under the buttons, with
   * this graph's options, as on Obsidian's own graph.
   */
  private addPanel(toolbar: HTMLElement, row: HTMLElement): void {
    const gear = row.createEl("button", { cls: "clickable-icon dandelion-panel-toggle" });
    drawIcon(gear, "settings");
    gear.setAttribute(
      "aria-label",
      this.kind === "localGraph" ? "Local graph settings" : "Graph settings",
    );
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
      this.fitToolbar();
    };
    const setOpen = (open: boolean) => {
      this.plugin.panel.open[this.kind] = open;
      this.plugin.savePanel();
      show(open);
    };
    gear.addEventListener("click", () => setOpen(!this.panelOpen()));
    show(this.panelOpen());
    // On a touch screen the panel covers much of the graph, so a tap anywhere outside it closes
    // it, as a menu would, and does nothing else: caught before it reaches the graph. A mouse
    // leaves it open, as on Obsidian's own graph.
    this.registerDomEvent(
      this.contentEl,
      "pointerdown",
      (e: PointerEvent) => {
        if (!this.panelOpen() || toolbar.contains(e.target as Node)) return;
        if (e.pointerType === "mouse" && !Platform.isMobile) return;
        e.stopPropagation();
        e.preventDefault();
        setOpen(false);
      },
      { capture: true },
    );
  }

  private panelOpen(): boolean {
    return this.plugin.panel.open[this.kind];
  }

  /**
   * Keeps the toolbar (and the panel in it) clear of what Obsidian draws over the bottom of the
   * pane: the status bar on desktop, and on mobile the navigation bar (which can float over the
   * pane a little above its bottom, and slide out of sight and back) and the toolbar. How far up
   * they reach beside the toolbar goes into `--dandelion-covered`, which its height allows for.
   * On a phone it also allows for the strip at the bottom of the screen kept clear of controls
   * (the home indicator's), if the pane reaches down into it.
   */
  private fitToolbar(): void {
    const toolbar = this.toolbar;
    if (!toolbar) return;
    const doc = this.contentEl.ownerDocument;
    const win = doc.defaultView;
    const pane = this.contentEl.getBoundingClientRect();
    const box = toolbar.getBoundingClientRect();
    let covered = 0;
    for (const bar of Array.from(
      doc.querySelectorAll<HTMLElement>(".status-bar, .mobile-navbar, .mobile-toolbar"),
    )) {
      const r = bar.getBoundingClientRect();
      if (!(r.width > 0 && r.height > 0)) continue;
      // Where it is while shown: one slid out of sight comes back.
      const shift = translateY(win, bar);
      const top = r.top - shift;
      const bottom = r.bottom - shift;
      // Only one beside the toolbar, over the lower half of the pane.
      if (r.right <= box.left || r.left >= box.right) continue;
      if (top >= pane.bottom || bottom <= pane.top + pane.height / 2) continue;
      covered = Math.max(covered, pane.bottom - top);
    }
    if (Platform.isMobile && win) {
      const inset =
        parseFloat(win.getComputedStyle(doc.body).getPropertyValue("--safe-area-inset-bottom")) ||
        0;
      covered = Math.max(covered, inset - (win.innerHeight - pane.bottom));
    }
    toolbar.style.setProperty("--dandelion-covered", `${Math.round(covered)}px`);
  }

  /**
   * The search button, and the field it opens under the toolbar's buttons: the graph shows only
   * the notes a search in Obsidian's syntax finds (the `search` setting of the view's graph, kept
   * with the other settings but set only here). The field starts open while there is a search,
   * and the button stays lit while there is one, open or not. Escape in the field closes it.
   */
  private addSearch(toolbar: HTMLElement, row: HTMLElement): void {
    const button = row.createEl("button", { cls: "clickable-icon dandelion-search-toggle" });
    drawIcon(button, "search");
    button.setAttribute("aria-label", "Search");
    this.searchButton = button;
    const field = toolbar.createDiv({ cls: "dandelion-search" });
    const search = new SearchComponent(field);
    this.search = search;
    search.setPlaceholder("Search files...").setValue(this.query());
    search.inputEl.setAttribute("aria-label", "Show only notes that match");
    const apply = debounce(
      (query: string) => {
        this.plugin.settings[this.kind].search = query;
        void this.plugin.saveSettings(this);
      },
      TYPING_PAUSE,
      true,
    );
    search.onChange((query) => {
      apply(query);
      this.showSearch();
    });
    search.inputEl.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      this.setSearchOpen(false);
    });
    button.addEventListener("click", () => {
      this.setSearchOpen(!this.searchOpen);
      if (this.searchOpen) search.inputEl.focus();
    });
    this.register(() => apply.cancel());
    this.searchOpen = this.query() !== "";
    this.showSearch();
  }

  /** The search the graph is filtered by, as saved. */
  private query(): string {
    return (this.plugin.settings[this.kind].search ?? "").trim();
  }

  private setSearchOpen(open: boolean): void {
    this.searchOpen = open;
    this.showSearch();
  }

  /**
   * Shows the search field and button as they are now: neither while the graph has no search
   * button (`searchButton`), which also shuts the field.
   */
  private showSearch(): void {
    const toolbar = this.toolbar;
    const button = this.searchButton;
    if (!toolbar || !button || !this.search) return;
    const enabled = this.plugin.settings[this.kind].searchButton;
    button.hidden = !enabled;
    if (!enabled) this.searchOpen = false;
    const typed = this.search.getValue().trim() !== "";
    toolbar.toggleClass("is-searching", this.searchOpen);
    button.toggleClass("is-active", this.searchOpen || typed);
    button.setAttribute("aria-pressed", this.searchOpen ? "true" : "false");
  }

  /**
   * The settings changed, through `origin` (the settings tab, a panel, or this view's search), or
   * the view would otherwise redraw with them anyway (see `saveSettings`). The search button and
   * field, and the open panel, show them as they are now, unless they changed them.
   */
  settingsChanged(origin: object | undefined): void {
    if (this.panel && origin !== this.panel && origin !== this && this.panelOpen()) {
      this.panel.render();
    }
    if (!this.search) return;
    if (origin !== this && this.search.getValue().trim() !== this.query()) {
      this.search.setValue(this.query());
    }
    this.showSearch();
  }

  protected override async onClose(): Promise<void> {
    this.panel?.destroy();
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
    this.fitToolbar();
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
      hideExternalLinks: plugin.hideExternalLinks,
      trail: this.trail,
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
      toggleExternalLinks: () => void plugin.toggleExternalLinks(),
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
    return "Dandelion local";
  }
}

export class GlobalGraphView extends GraphView {
  readonly kind = "globalGraph";

  getViewType(): string {
    return GLOBAL_VIEW;
  }

  getDisplayText(): string {
    return "Dandelion global";
  }
}
