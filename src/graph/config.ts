// The graph settings, with the local and global graphs' defaults. A view fills its pane, so the
// canvas has no size of its own here.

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
 * Every graph navigates by clicks and taps. With `focusNodes`, a click (or tap) on a node or its
 * label highlights it and its neighbours and dims the rest, and a click on it again opens it; a
 * click on one of its highlighted neighbours highlights that one instead, and a click anywhere else
 * only clears the highlight. Without, a click on a node opens it straight away. Pointing at a node
 * highlights nothing. On a touch screen (the `"fixed"` lens) a tapped node is also brought into the
 * lens.
 *
 * Each option's comment ends with its range, where it has one (the values the graph accepts;
 * others are clamped to it), and its default. A default given as "local X, global Y" differs
 * between the local and the global graph.
 */
export interface GraphConfig {
  /**
   * Let a mouse move nodes around by clicking and dragging them, under the `"follow"` lens. Always
   * off on touch screens: a finger (or pen) never moves a node. Unrelated to scrolling a graph on a
   * touch screen by touch and drag, which always works (default: local false, global true).
   */
  drag: boolean;
  /**
   * Zoom the graph in and out with the mouse wheel (or a trackpad pinch) round the pointer, and by
   * pinching with two fingers on a touch screen, between `maxZoomOut` and `maxZoomIn` (default:
   * local false, global true).
   */
  zoom: boolean;
  /**
   * With `zoom`, how far in the graph can be zoomed, as a percentage of its first size (range: 100
   * to 1600; default: 400).
   */
  maxZoomIn: number;
  /**
   * With `zoom`, how far out the graph can be zoomed, as a percentage of its first size (range: 1
   * to 100; default: 25).
   */
  maxZoomOut: number;
  /**
   * Show a button that highlights `homePage` and brings it back into view, zoomed as at first
   * (default: local false, global true).
   */
  homeButton: boolean;
  /**
   * The note the home button goes to, as a link would name it (`index`, `notes/start`) (default:
   * `"index"`).
   */
  homePage: string;
  /**
   * Show a button that highlights the current note and centres the view on it (default: local
   * false, global true).
   */
  locateButton: boolean;
  /**
   * Show back and forward buttons that highlight the nodes highlighted before, in the order they
   * were highlighted, as a browser's do its pages, and bring each into view. They step past nodes
   * that aren't in the graph now (default: local false, global true).
   */
  historyButtons: boolean;
  /**
   * Highlight the current note as soon as the graph opens, as the home button does (default: local
   * false, global true).
   */
  focusCurrentOnOpen: boolean;
  /**
   * Link depth round the current note to show (-1 = every note; range: -1 or more; default: local
   * 1, global -1).
   */
  depth: number;
  /** How spread out the graph is under the lens (range: 0.1 to 3; default: 1). */
  scale: number;
  /** Label size, as a multiple of 15px (range: 0.2 to 2; default: 1). */
  fontSize: number;
  /** Show a node for each tag, linked to the notes tagged with it (default: true). */
  showTags: boolean;
  /** Show a button that hides tag nodes, shared by every graph and remembered (default: true). */
  tagToggle: boolean;
  /** Show a node, drawn as a diamond, for each external (http/https) link (default: true). */
  showExternalLinks: boolean;
  /**
   * With `showExternalLinks`, show a button that hides external link nodes, shared by every graph
   * and remembered (default: true).
   */
  externalLinkToggle: boolean;
  /**
   * Draw a node as an image when a note links to it with an image inside the link (default: true).
   */
  showLinkImages: boolean;
  /**
   * Whether nodes can be focused. On, a click (or tap) on a node highlights it and its neighbours
   * and dims everything not linked to it, and a second click opens it. Off, a click opens it
   * straight away (default: local false, global true).
   */
  focusNodes: boolean;
  /**
   * Obsidian's graph filters, named as in its `graph.json`. `search` shows only the notes an
   * Obsidian search query finds (empty: every note); the current note is always shown. It is
   * typed into the search button's field on the graph, not set among the other settings, and only
   * applies while the graph has that button (`searchButton`) (default: `""`).
   */
  search: string;
  /**
   * Show the search button on the graph, which opens the field `search` is typed into. Without it
   * the graph isn't searched (default: local false, global true).
   */
  searchButton: boolean;
  /**
   * Show a node for each file that isn't a note (an image, a PDF) that a note links to (default:
   * false).
   */
  showAttachments: boolean;
  /**
   * Leave out links to notes that don't exist yet (Obsidian's "Existing files only") (default:
   * true).
   */
  hideUnresolved: boolean;
  /** Show nodes that have no links in the graph (default: true). */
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
  historyButtons: false,
  focusCurrentOnOpen: false,
  depth: 1,
  scale: 1,
  fontSize: 1,
  showTags: true,
  tagToggle: true,
  showExternalLinks: true,
  externalLinkToggle: true,
  showLinkImages: true,
  focusNodes: false,
  search: "",
  searchButton: false,
  showAttachments: false,
  hideUnresolved: true,
  showOrphans: true,
  display: { ...defaultDisplayOptions },
  forces: { ...defaultForceOptions },
};

// The whole graph, focusing on a highlighted neighbourhood. It zooms, and it opens on the current
// note, highlighted, with buttons that go to the home note and back to it, and back and forward
// through the nodes highlighted.
export const globalGraphDefaults: GraphConfig = {
  ...localGraphDefaults,
  drag: true,
  depth: -1,
  focusNodes: true,
  zoom: true,
  homeButton: true,
  locateButton: true,
  historyButtons: true,
  focusCurrentOnOpen: true,
  searchButton: true,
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
    display: { ...defaults.display, ...overrides?.display },
    forces: { ...defaults.forces, ...overrides?.forces },
  };
}
