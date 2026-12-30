// Every graph option, in the sections the settings tab and the global graph's panel show them
// in, with how each is edited and when it applies.

import type { GraphConfig } from "./graph/config";
import {
  displayRanges,
  forceRanges,
  type GraphDisplayOptions,
  type GraphForceOptions,
} from "./graph/obsidian";
import { getPath, setPath } from "./settings";

type Cfg = GraphConfig;

/** One option, as the settings show it. `key` is its path within a graph's settings. */
export type Option = {
  key: string;
  name: string;
  desc: string;
  /** Shown only while this holds for the graph's settings. */
  when?: (cfg: Cfg) => boolean;
  /**
   * False leaves it out of the global graph's panel, which has a control of its own for it (a
   * button on the graph); the settings tab still shows it.
   */
  panel?: boolean;
} & (
    | { type: "toggle" }
    | { type: "slider"; min: number; max: number; step: number; format?: (v: number) => string }
    | { type: "number"; min?: number; max?: number; step?: number | "any" }
    | { type: "dropdown"; options: Record<string, string> }
    | { type: "text"; placeholder?: string }
  );

export interface Section {
  /** Identifies the section among a graph's (for its page, and its fold in the graph's panel). */
  id: string;
  heading: string;
  /** One line on what its options are about, for its page's entry. */
  desc: string;
  options: Option[];
}

const ms = (v: number) => `${v} ms`;
const px = (v: number) => `${v} px`;
const times = (v: number) => `${v}×`;
const percent = (v: number) => `${v}%`;
const zeroOff = (f: (v: number) => string) => (v: number) => (v === 0 ? "off" : f(v));
const organic = (c: Cfg) => c.display.graphStyle !== "none";
const focusLens = (c: Cfg) => c.display.lensMode !== "fixed";
const scrollLens = (c: Cfg) => c.display.lensMode !== "follow";
/** A display or force option's range (see obsidian.ts), as a slider's `min` and `max`. */
const displayRange = (name: keyof GraphDisplayOptions) => {
  const [min, max] = displayRanges[name]!;
  return { min, max };
};
const forceRange = (name: keyof GraphForceOptions) => {
  const [min, max] = forceRanges[name]!;
  return { min, max };
};

export const SECTIONS: Section[] = [
  {
    id: "filters",
    heading: "Filters",
    desc: "Choose which notes, tags and files appear in the graph. To show only the notes a search finds, use the search button on the graph.",
    options: [
      {
        key: "showTags",
        name: "Tags",
        desc: "Show tags as nodes, linked to the notes that use them.",
        type: "toggle",
        // The tag toggle button on the graph shows and hides them there.
        panel: false,
      },
      {
        key: "showAttachments",
        name: "Attachments",
        desc: "Show images, PDFs and other files that your notes link to.",
        type: "toggle",
      },
      {
        key: "hideUnresolved",
        name: "Existing files only",
        desc: "Hide links to notes that haven't been created yet.",
        type: "toggle",
      },
      {
        key: "showOrphans",
        name: "Orphans",
        desc: "Show notes that aren't linked to anything.",
        type: "toggle",
      },
      {
        key: "depth",
        name: "Depth",
        desc: 'How many links away from the open note to show; "all" shows the whole vault.',
        type: "slider",
        min: -1,
        max: 6,
        step: 1,
        format: (v) => (v < 0 ? "all" : String(v)),
      },
    ],
  },
  {
    id: "content",
    heading: "Content",
    desc: "Tags, links to websites, and images as nodes.",
    options: [
      {
        key: "tagToggle",
        name: "Tag button",
        desc: "Show a button on the graph that hides and shows tags. Hiding tags there hides them in every graph.",
        type: "toggle",
        when: (c) => c.showTags,
      },
      {
        key: "showExternalLinks",
        name: "External links",
        desc: "Show links to websites as diamond-shaped nodes.",
        type: "toggle",
      },
      {
        key: "showLinkImages",
        name: "Link images",
        desc: "When a link is wrapped around an image, show that image as the node, as in [![](cover.png)](Other note.md).",
        type: "toggle",
      },
    ],
  },
  {
    id: "navigation",
    heading: "Navigation",
    desc: "Dragging, zooming, and the graph's buttons.",
    options: [
      {
        key: "drag",
        name: "Drag nodes",
        desc: "Move nodes by dragging them with the mouse. On a touch screen, dragging always moves the whole graph.",
        type: "toggle",
      },
      {
        key: "zoom",
        name: "Zoom",
        desc: "Zoom with the scroll wheel, a trackpad pinch, or two fingers on a touch screen.",
        type: "toggle",
      },
      {
        key: "maxZoomIn",
        name: "Maximum zoom in",
        desc: "How far you can zoom in, compared with the graph's starting size.",
        type: "slider",
        min: 100,
        max: 1600,
        step: 25,
        format: percent,
        when: (c) => c.zoom,
      },
      {
        key: "maxZoomOut",
        name: "Maximum zoom out",
        desc: "How far you can zoom out, compared with the graph's starting size.",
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
        desc: "Show a button that takes you to your home note in the graph.",
        type: "toggle",
      },
      {
        key: "homePage",
        name: "Home note",
        desc: "The note the home button takes you to. Type its name as you would in a link.",
        type: "text",
        placeholder: "index",
        when: (c) => c.homeButton,
      },
      {
        key: "locateButton",
        name: "Locate button",
        desc: "Show a button that takes you to the note you have open.",
        type: "toggle",
      },
      {
        key: "focusCurrentOnOpen",
        name: "Start at the open note",
        desc: "When the graph opens, highlight the note you have open and centre the view on it.",
        type: "toggle",
      },
    ],
  },
  {
    id: "hover",
    heading: "Highlighting",
    desc: "Whether a click highlights a note before opening it, and how the highlight fades.",
    options: [
      {
        key: "focusNodes",
        name: "Highlight on click",
        desc: "Click (or tap) a note or its label to highlight it and its neighbours and dim the rest, and again to open it. When off, a click opens the note straight away.",
        type: "toggle",
      },
      {
        key: "display.hoverFade",
        name: "Highlight fade",
        desc: "How long the highlight takes to appear and disappear.",
        type: "slider",
        ...displayRange("hoverFade"),
        step: 25,
        format: zeroOff(ms),
      },
    ],
  },
  {
    id: "appearance",
    heading: "Appearance",
    desc: "Labels, and the size of nodes and links.",
    options: [
      {
        key: "scale",
        name: "Spread",
        desc: "How far apart nodes are drawn on screen.",
        type: "slider",
        min: 0.1,
        max: 3,
        step: 0.05,
        format: times,
      },
      {
        key: "fontSize",
        name: "Label size",
        desc: "Text size of the note names shown under nodes.",
        type: "slider",
        min: 0.2,
        max: 2,
        step: 0.05,
      },
      {
        key: "display.labelWidth",
        name: "Label width",
        desc: "Names longer than this wrap onto more lines. 0 keeps every name on one line.",
        type: "slider",
        ...displayRange("labelWidth"),
        step: 1,
        format: (v) => (v === 0 ? "off" : `${v} em`),
      },
      {
        key: "display.labelBackground",
        name: "Label background",
        desc:
          "Put a box in the background colour behind each label, so labels stay readable over " +
          "nodes and links. Higher values make the box more solid; 0 turns it off.",
        type: "slider",
        ...displayRange("labelBackground"),
        step: 0.05,
        format: (v) => (v === 0 ? "off" : `${Math.round(v * 100)}%`),
      },
      {
        key: "display.textFadeThreshold",
        name: "Text fade threshold",
        desc: "How much a node has to be magnified before its name appears. Lower values show more labels.",
        type: "slider",
        ...displayRange("textFadeThreshold"),
        step: 0.1,
      },
      {
        key: "display.nodeSize",
        name: "Node size",
        desc: "Make every node bigger or smaller.",
        type: "slider",
        ...displayRange("nodeSize"),
        step: 0.1,
        format: times,
      },
      {
        key: "display.linkThickness",
        name: "Link thickness",
        desc: "Make every link thicker or thinner.",
        type: "slider",
        ...displayRange("linkThickness"),
        step: 0.1,
        format: times,
      },
      {
        key: "display.imageSize",
        name: "Image size",
        desc: "How much bigger nodes shown as images are than other nodes.",
        type: "slider",
        ...displayRange("imageSize"),
        step: 0.1,
        format: times,
      },
      {
        key: "display.arrows",
        name: "Arrows",
        desc: "Show which way each link points.",
        type: "toggle",
      },
    ],
  },
  {
    id: "membrane",
    heading: "Organic",
    desc: "The soft, cell-like shape that joins nodes and links.",
    options: [
      {
        key: "display.graphStyle",
        name: "Style",
        desc: "Cells draws nodes and links as one soft shape, with links flowing into the nodes they join and walls between neighbouring cells. Goo is the same shape without cells. None draws links as plain lines.",
        type: "dropdown",
        options: { cells: "Cells", goo: "Goo", none: "None" },
      },
      {
        key: "display.cellSize",
        name: "Cell size",
        desc: "How far each node's cell reaches around it.",
        type: "slider",
        ...displayRange("cellSize"),
        step: 1,
        format: px,
        when: (c) => c.display.graphStyle === "cells",
      },
      {
        key: "display.organicBlend",
        name: "Blend",
        desc: "How close shapes have to be before they merge. Higher values merge them from further apart.",
        type: "slider",
        ...displayRange("organicBlend"),
        step: 0.05,
        format: times,
        when: organic,
      },
      {
        key: "display.organicGlow",
        name: "Glow",
        desc: "Strength of the soft glow around the shape. 0 turns it off.",
        type: "slider",
        ...displayRange("organicGlow"),
        step: 0.05,
        when: organic,
      },
    ],
  },
  {
    id: "lens",
    heading: "Lens",
    desc: "The magnifying lens that enlarges the part of the graph you point at.",
    options: [
      {
        key: "display.lensMode",
        name: "Lens mode",
        desc: "Follow pointer magnifies wherever the pointer is. Fixed in centre keeps the lens in the middle and you drag the graph under it. Automatic uses fixed in centre on touch screens.",
        type: "dropdown",
        options: { auto: "Automatic", follow: "Follow pointer", fixed: "Fixed in centre" },
      },
      {
        key: "display.lensMagnification",
        name: "Magnification",
        desc: "How much the lens enlarges nodes at its centre.",
        type: "slider",
        ...displayRange("lensMagnification"),
        step: 0.5,
        format: times,
      },
      {
        key: "display.lensReach",
        name: "Pull distance",
        desc: "How far outside the graph the pointer starts pulling nodes towards it. 0 turns pulling off.",
        type: "slider",
        ...displayRange("lensReach"),
        step: 10,
        format: zeroOff(px),
        when: focusLens,
      },
      {
        key: "display.lensPull",
        name: "Pull strength",
        desc: "How strongly nodes are pulled towards a pointer that is just outside the graph.",
        type: "slider",
        ...displayRange("lensPull"),
        step: 0.05,
        when: focusLens,
      },
      {
        key: "display.lensInset",
        name: "Edge margin",
        desc: "Space kept clear between the graph and the edges of the pane.",
        type: "slider",
        ...displayRange("lensInset"),
        step: 1,
        format: px,
      },
      {
        key: "display.lensHideScale",
        name: "Hide small nodes",
        desc: "Hide nodes the lens shrinks below this fraction of their normal size, so the edges stay tidy. 0 never hides them.",
        type: "slider",
        ...displayRange("lensHideScale"),
        step: 0.05,
      },
      {
        key: "display.lensSmoothing",
        name: "Smoothing",
        desc: "How smoothly the lens follows the pointer. 0 keeps up instantly; higher values glide.",
        type: "slider",
        ...displayRange("lensSmoothing"),
        step: 5,
        format: percent,
      },
      {
        key: "display.lensTransition",
        name: "Fade-in time",
        desc: "How long the lens takes to appear when the pointer moves onto the graph.",
        type: "slider",
        ...displayRange("lensTransition"),
        step: 50,
        format: zeroOff(ms),
        when: focusLens,
      },
      {
        key: "display.scrollSpeed",
        name: "Scroll speed",
        desc: "How far the graph moves when you drag it with a finger.",
        type: "slider",
        ...displayRange("scrollSpeed"),
        step: 0.1,
        format: times,
        when: scrollLens,
      },
      {
        key: "display.nodeSpacing",
        name: "Node spacing",
        desc: "The least room each node gets. A graph too big to fit at this spacing extends past the pane, and you pan around it. 0 always fits the whole graph in the pane.",
        type: "slider",
        ...displayRange("nodeSpacing"),
        step: 1,
        format: zeroOff(px),
      },
      {
        key: "display.lensEdgePan",
        name: "Pan at edges",
        desc: "When the graph is bigger than the pane, moving the pointer this close to an edge pans the view. 0 turns it off.",
        type: "slider",
        ...displayRange("lensEdgePan"),
        step: 5,
        format: zeroOff(px),
        when: focusLens,
      },
    ],
  },
  {
    id: "forces",
    heading: "Forces",
    desc: "How the graph arranges itself, and when it stops moving.",
    options: [
      {
        key: "forces.centreForce",
        name: "Centre force",
        desc: "Pulls every node towards the middle. Higher values make the graph more compact.",
        type: "slider",
        ...forceRange("centreForce"),
        step: 0.01,
      },
      {
        key: "forces.repelForce",
        name: "Repel force",
        desc: "Pushes nodes apart. Higher values spread the graph out.",
        type: "slider",
        ...forceRange("repelForce"),
        step: 0.1,
      },
      {
        key: "forces.linkForce",
        name: "Link force",
        desc: "Pulls linked nodes together. Higher values keep them closer.",
        type: "slider",
        ...forceRange("linkForce"),
        step: 0.01,
      },
      {
        key: "forces.linkDistance",
        name: "Link distance",
        desc: "The length links settle at.",
        type: "slider",
        ...forceRange("linkDistance"),
        step: 1,
      },
      {
        key: "forces.simulationStopTime",
        name: "Slow-down time",
        desc: "How long the graph takes to slow to a stop.",
        type: "slider",
        ...forceRange("simulationStopTime"),
        step: 100,
        format: zeroOff(ms),
      },
      {
        key: "forces.stopAfter",
        name: "Stop after",
        desc: "Stop all movement this long after the graph was last disturbed. Never lets it run until it settles on its own.",
        type: "slider",
        ...forceRange("stopAfter"),
        step: 1,
        format: (v) => (v === 0 ? "never" : `${v} s`),
      },
      {
        key: "forces.stopEnergy",
        name: "Stop threshold",
        desc: "Stop all movement once it has calmed to this percentage of its peak. Higher values stop sooner; above 0.001 the graph may stop before it has finished arranging itself. 0 turns this off.",
        type: "number",
        ...forceRange("stopEnergy"),
        step: "any",
      },
    ],
  },
];

/** An option's value as its control shows it. */
export function optionValue(config: GraphConfig, key: string): unknown {
  return getPath(config, key);
}

/**
 * Sets option `key` of `config` from what its control gave: a number that isn't one is refused.
 * Whether it was set.
 */
export function setOptionValue(config: GraphConfig, key: string, value: unknown): boolean {
  const current = getPath(config, key);
  if (typeof current === "number" && (typeof value !== "number" || !Number.isFinite(value))) {
    return false;
  }
  return setPath(config, key, value);
}
