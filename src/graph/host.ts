// What the graph (graph.ts) needs from whoever draws it, and what it hands back: the typed face of
// `renderGraph`, whose body is untyped plain JavaScript.

import type { GraphConfig } from "./config";
import { renderGraph as render } from "./graph";
import type { BlobFetcher } from "./images";
import type { ContentDetails, ExternalLink } from "./layout";

/** A node as the host sees it, when it is to be opened or previewed. */
export interface HostNode {
  /** A note's vault path, a tag's `#tag` (lower case), or an external link's URL. */
  id: string;
  text: string;
  tag: boolean;
  external: boolean;
}

export interface GraphHost {
  /** The graph's settings. */
  config: GraphConfig;
  /** Every note, keyed by its ID (its vault path). */
  data: Map<string, ContentDetails>;
  /** External links per note, keyed by the note's ID. */
  externalLinks: Record<string, ExternalLink[] | undefined>;
  /** The image to draw as each node a link with an image inside points to, by node ID. */
  linkImages: Record<string, string | undefined>;
  /** The current note's ID, or null for none. */
  current: string | null;
  /** IDs of the notes (and tags) visited, coloured as such. */
  visited: Set<string>;
  /** The home button's note, or null for none. */
  homeId: string | null;
  /** Whether tags are hidden by the tag toggle. */
  hideTags: boolean;
  /** Whether external links are hidden by the external link toggle. */
  hideExternalLinks?: boolean;
  /** Nodes that are attachments or notes that don't exist yet, by ID, coloured as such. */
  kinds?: Record<string, "attachment" | "unresolved">;
  /**
   * A toolbar of the host's own for the graph's buttons, which outlasts the graph: they go at the
   * start of `buttons`, and are taken out again when the graph is torn down. The lens leaves the
   * graph plain while the mouse is anywhere over `area`. Without one, the graph puts its buttons
   * in a row in its own top right corner.
   */
  toolbar?: { buttons: HTMLElement; area: HTMLElement };
  /** Where to start nodes, by ID, in world coordinates (from an earlier render). */
  positions?: Record<string, [number, number]>;
  /**
   * The view to start with, from an earlier render of the same graph (see `viewState`). Without
   * one, the graph opens afresh (on the current note, with `focusCurrentOnOpen`).
   */
  view?: ViewState;
  /** Whether this render is no longer wanted, checked after each wait. */
  isStale?(): boolean;
  /** Called once the graph is up, before its first frame, with its handle. */
  attach?(handle: GraphHandle): void;
  /** Opens a node; `event` is the click or tap that asked for it. */
  open(node: HostNode, event: PointerEvent): void;
  /** The mouse has moved onto a node, for hover previews; `target` is the canvas. */
  hover?(node: HostNode, event: PointerEvent, target: HTMLElement): void;
  /** Flips the tag toggle, and redraws the graphs that have one. */
  toggleTags(): void;
  /** Flips the external link toggle, and redraws the graphs that have one. */
  toggleExternalLinks?(): void;
  /**
   * The nodes highlighted so far, for the back and forward buttons (see `Trail`): the host's, so
   * the trail outlasts a redraw. Without one, the graph keeps a trail of its own.
   */
  trail?: Trail;
  /** When set, the graph has a button that calls it to open the global graph. */
  openGlobal?(): void;
  /** Draws icon `name` (a Lucide icon name) into a button. */
  icon(el: HTMLElement, name: string): void;
  /** The URL to load a link image from (see `GraphNode.image`); also the cache key. */
  imageUrl(src: string): string;
  /** Fetches an image's file from a URL `imageUrl` gave. */
  fetchImage: BlobFetcher;
}

/**
 * The nodes a graph has highlighted, by ID, in the order they were highlighted, which its back and
 * forward buttons walk as a browser's walk its pages, and `at`, the index of the one highlighted
 * last, or walked to last (-1: none yet). The graph changes it in place.
 */
export interface Trail {
  ids: string[];
  at: number;
}

/** Where a graph's view is: its zoom, and the world point it is centred on (null: the middle). */
export interface ViewState {
  zoom: number;
  centre: [number, number] | null;
}

/** What the host can do with a graph once it is up. */
export interface GraphHandle {
  /** Where each placed node in play is now, in world coordinates, by ID. */
  positions(): Record<string, [number, number]>;
  /** The ID of the hovered (highlighted) node, or null. */
  hovered(): string | null;
  /** Resizes the graph to `width` x `height` CSS pixels. */
  resize(width: number, height: number): void;
  /** Makes `id` the current note and `visited` the visited ones, recolouring the graph. */
  setCurrent(id: string | null, visited?: Set<string>): void;
  /** Reads the theme's colours again and recolours the graph. */
  refreshTheme(): void;
  /** Highlights node `id` as a hover does (null: clears it). */
  focus(id: string | null): void;
  /** The view now, for a redraw to carry on from. */
  viewState(): ViewState;
}

/**
 * Draws a graph into `container`, which must have a size, and resolves to a function that tears
 * it down again. See graph.ts.
 */
export const renderGraph: (container: HTMLElement, host: GraphHost) => Promise<() => void> = render;
