// The graph settings: graph-view's `D3Config` (Graph.tsx), less the canvas size (a view fills its
// pane), with the local and global graphs' defaults.

import {
  defaultDisplayOptions,
  defaultForceOptions,
  globalDisplayOptions,
  globalForceOptions,
  type GraphDisplayOptions,
  type GraphForceOptions,
} from "./obsidian";

export type { GraphDisplayOptions, GraphForceOptions };

/**
 * Every graph navigates by clicks and taps. A click (or tap) on a node or its label highlights it
 * and its neighbours, and a click on it again opens it; a click on one of its highlighted
 * neighbours highlights that one instead, and a click anywhere else only clears the highlight.
 * Pointing at a node highlights nothing. On a touch screen (the "scroll" lens) a tapped node is
 * also brought into the lens.
 */
export interface GraphConfig {
  /**
   * Let a mouse move nodes around, under the "focus" lens; dragging a node highlights it. Always
   * off on touch screens: a finger (or pen) never moves a node. Unrelated to scrolling a graph on
   * a touch screen by touch and drag, which always works.
   */
  drag: boolean;
  /**
   * Zoom the graph in and out with the mouse wheel (or a trackpad pinch) round the pointer, and by
   * pinching with two fingers on a touch screen, between `maxZoomOut` and `maxZoomIn`.
   */
  zoom: boolean;
  /** With `zoom`, how far in the graph can be zoomed, as a percentage of its first size (>= 100). */
  maxZoomIn: number;
  /** With `zoom`, how far out the graph can be zoomed, as a percentage of its first size (1 to 100). */
  maxZoomOut: number;
  /** Show a button that highlights `homePage` and brings it back into view, zoomed as at first. */
  homeButton: boolean;
  /** The note the home button goes to, as a link would name it (`index`, `notes/start`). */
  homePage: string;
  /** Show a button that highlights the current note and centres the view on it. */
  locateButton: boolean;
  /** Highlight the current note as soon as the graph is drawn, as the home button does. */
  focusCurrent: boolean;
  /** Link depth round the current note to show, or -1 for every note. */
  depth: number;
  /** How spread out the graph is under the lens (1 = default). */
  scale: number;
  /** Label size, as a multiple of 15px. */
  fontSize: number;
  /** Tags to leave out of the graph. */
  removeTags: string[];
  /** Show a node for each tag, linked to the notes tagged with it. */
  showTags: boolean;
  /** Show a button that hides tag nodes, shared by every graph and remembered. */
  tagToggle: boolean;
  /** Show a node for each external (http/https) link. */
  showExternalLinks: boolean;
  /** Draw a node as an image when a note links to it with an image inside the link. */
  showLinkImages: boolean;
  /** While a node is highlighted, dim everything that isn't linked to it. */
  focusOnHover: boolean;
  /**
   * Obsidian's graph filters, named as in its `graph.json`. `search` shows only the notes an
   * Obsidian search query finds (empty: every note); the current note is always shown. It is
   * typed into the search button's field on the graph, not set among the other settings.
   */
  search: string;
  /** Show a node for each file that isn't a note (an image, a PDF) that a note links to. */
  showAttachments: boolean;
  /** Leave out links to notes that don't exist yet (Obsidian's "Existing files only"). */
  hideUnresolved: boolean;
  /** Show nodes that have no links in the graph. */
  showOrphans: boolean;
  display: GraphDisplayOptions;
  forces: GraphForceOptions;
}

/** Graph settings to lay over another: any of its options, and any keys of each group. */
export type PartialGraphConfig = Partial<Omit<GraphConfig, "display" | "forces">> & {
  display?: Partial<GraphDisplayOptions>;
  forces?: Partial<GraphForceOptions>;
};

export const localGraphDefaults: GraphConfig = {
  drag: false,
  zoom: false,
  maxZoomIn: 400,
  maxZoomOut: 25,
  homeButton: false,
  homePage: "index",
  locateButton: false,
  focusCurrent: false,
  depth: 1,
  scale: 1,
  fontSize: 1,
  showTags: true,
  tagToggle: true,
  showExternalLinks: true,
  showLinkImages: true,
  removeTags: [],
  focusOnHover: false,
  search: "",
  showAttachments: false,
  hideUnresolved: true,
  showOrphans: true,
  display: { ...defaultDisplayOptions },
  forces: { ...defaultForceOptions },
};

// The whole graph, focusing on a highlighted neighbourhood. It zooms, and it opens on the current
// note, highlighted, with buttons that go to the home note and back to it.
export const globalGraphDefaults: GraphConfig = {
  ...localGraphDefaults,
  drag: true,
  depth: -1,
  removeTags: ["#"],
  focusOnHover: true,
  zoom: true,
  homeButton: true,
  locateButton: true,
  focusCurrent: true,
  display: { ...globalDisplayOptions },
  forces: { ...globalForceOptions },
};

/** `overrides` over `defaults`: options replaced, and `display` and `forces` merged key by key. */
export function mergeGraphConfig(
  defaults: GraphConfig,
  overrides?: PartialGraphConfig,
): GraphConfig {
  return {
    ...defaults,
    ...overrides,
    removeTags: [...(overrides?.removeTags ?? defaults.removeTags)],
    display: { ...defaults.display, ...overrides?.display },
    forces: { ...defaults.forces, ...overrides?.forces },
  };
}
