# Dandelion

An organic graph view for Obsidian.

## Features

- **Local & Global Views** - See connections to the current page or explore the entire graph.
- **Interactive Exploration** - Clicking nodes highlights their neighbors, making the graph easy to traverse.
- **Responsive Navigation** - No more click and drag! Moving the mouse pans and zooms automatically.
- **Smooth Animations** - D3 force simulation, drawn by a single WebGL2 canvas.
- **External Links** - All links appear on the graph, not just internal ones.
- **Useful Buttons** - Home and Locate buttons that center tha graph on the homepage or the current page.
- **Filter** - Search nodes in the same way as on normal Obsidian graphs.

## Installation

### BRAT (Recommended)

[BRAT](https://github.com/TfTHacker/obsidian42-brat) installs plugins straight from their GitHub
releases and keeps them up to date.

1. Install **BRAT** from Settings → Community plugins → Browse, and turn it on.
2. Open the command palette and run **BRAT: Add a beta plugin for testing**.
3. Enter `cosmicpotato137/obsidian-dandelion` and click **Add Plugin**.
4. Under Settings → Community plugins, refresh the list and turn on **Dandelion**.

### Manual

Download `main.js`, `manifest.json` and `styles.css` from the
[latest release](https://github.com/cosmicpotato137/obsidian-dandelion/releases/latest) into
`<vault>/.obsidian/plugins/dandelion/`, then turn on **Dandelion** under Settings → Community
plugins.

### From source

Build it, then copy `main.js`, `manifest.json` and `styles.css` into
`<vault>/.obsidian/plugins/dandelion/` as above.

```sh
npm install
npm run build
```

## Usage

| Where                                 | What                                                                                                                          |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Ribbon icon, or **Open global graph** | Every note in the vault, in a tab of its own. It opens on the current note, highlighted.                                      |
| **Open local graph**                  | The notes round the open note, in the right sidebar. It follows the note you're on; its expand button opens the global graph. |
| **Toggle tags**                       | The same as the tag button on a graph: hides tag nodes in every graph, remembered for the vault.                              |

Every graph navigates by clicks. With **Highlight on click** (`focusNodes`, on for the global
graph), the first click on a node highlights it and its neighbours and dims the rest, and a
second click opens it (Ctrl/Cmd-click for a new tab): a note opens, a tag is searched for, and an
external link opens in the browser. Clicking a highlighted neighbour highlights that one instead,
and clicking anywhere else only clears the highlight. Without it (the local graph's default), a
click opens the node straight away. Resting the mouse on a node highlights nothing. A node's label
works as the node does: click it to highlight the node, and again to open it. Taps on a touch screen do the same, and bring the tapped note to the middle of
the lens; there, the highlighted notes' labels come and go with the lens as every label does with
nothing highlighted, so they don't crowd a small screen. With the Page preview core plugin on,
pointing at a note with Ctrl/Cmd held previews it.

Notes you have opened are drawn in the visited colour; the first time, the notes opened recently
count. A note's label is its `title` frontmatter, or else its file name. Tags that differ only in
case are one node, as in Obsidian. The graphs follow the last Markdown note opened:
images, PDFs and canvases leave them where they were.

A graph's buttons sit in a small pane in its top right corner. The search button (a magnifying
glass) opens a search field under them: the graph then shows only the notes the search finds (see
Searching). The button stays lit while a search is on, open or shut; Escape shuts the field. On the
global graph, the gear opens a settings panel under them, like the one on Obsidian's own graph:
**Filters** first, then the rest of the options in sections that fold shut. Changes apply at once and are saved, as in
the settings tab. Hover an option's name for what it does. Tap anywhere outside the panel on a
touch screen to close it. The panel stays open (or shut), and
its sections as you left them. Tags have no switch there: the tag button beside the gear shows
and hides them (the settings tab still has **Tags**, which takes the tag nodes and the button
away altogether).

### Searching

Click the search button (the magnifying glass) on a graph and type a search: the graph shows only
the notes it finds, plus the note you have open. The search works like Obsidian's own, and each
graph keeps its own. Clear the field to show every note again.

| To find notes…                                | Type                       | Example                             |
| --------------------------------------------- | -------------------------- | ----------------------------------- |
| with every word somewhere in the path or text | the words                  | `garden design`                     |
| with an exact phrase                          | the phrase in quotes       | `"garden design"`                   |
| with either word                              | `OR` (in capitals) between | `garden OR orchard`                 |
| without a word                                | `-` before it              | `garden -draft`                     |
| matching a pattern                            | a regular expression       | `/20\d\d-\d\d/`                     |
| by file name                                  | `file:`                    | `file:meeting`                      |
| in a folder                                   | `path:`                    | `path:projects/`                    |
| by their text only                            | `content:`                 | `content:"to do"`                   |
| with a tag (or a tag nested in it)            | `tag:`                     | `tag:#book`                         |
| with several words on the same line           | `line:( )`                 | `line:(buy milk)`                   |
| with a property                               | `[property]`               | `[status]`                          |
| with a property set to something              | `[property:value]`         | `[status:done]`                     |
| grouped together                              | `( )`                      | `(garden OR orchard) -tag:#archive` |

Words are matched in any case and anywhere in a word: `garden` also finds `Gardening`. A regular
expression is case-sensitive unless you add `i` after it (`/garden/i`). `file:`, `path:`,
`content:`, `tag:` and `line:` each take one word, a phrase or a group in brackets.

Some searches put together:

| Search                           | Shows                                                          |
| -------------------------------- | -------------------------------------------------------------- |
| `path:projects/ -tag:#archive`   | notes in the `projects` folder, except those tagged `#archive` |
| `tag:#book [status:reading]`     | books whose `status` property says `reading`                   |
| `file:(meeting OR standup) 2026` | notes named with "meeting" or "standup" that mention 2026      |
| `line:("TODO" urgent)`           | notes with a line holding both "TODO" and "urgent"             |
| `tag:#person -[email]`           | people with no `email` property                                |

To leave out tags, attachments, notes that don't exist yet or notes with no links, or to show only
notes a few links from the open one, use the Filters settings (below) or, on the global graph,
its settings panel.

## Settings

### Filters

Which notes, tags and files appear in the graph.

| Setting             | Key               | Default           | Range      | Description                                                                                                                                         |
| ------------------- | ----------------- | ----------------- | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Search              | `search`          | `""`              |            | An Obsidian search: the graph shows only the notes it finds (see Searching). Set with the search button on the graph, not in the settings.          |
| Tags                | `showTags`        | `true`            |            | Show tags as nodes, linked to the notes that use them. Off, the tag button goes too. Not in the global graph's panel, where the tag button does it. |
| Attachments         | `showAttachments` | `false`           |            | Show images, PDFs and other files that notes link to.                                                                                               |
| Existing files only | `hideUnresolved`  | `true`            |            | Hide links to notes that don't exist yet. Off, they are nodes too, and clicking one creates the note.                                               |
| Orphans             | `showOrphans`     | `true`            |            | Show notes with no links in the graph.                                                                                                              |
| Depth               | `depth`           | `1` (global `-1`) | -1 or more | How many links from the open note to show. -1 ("all") shows the whole vault.                                                                        |

### Content

Tags, links to websites and images as nodes.

| Setting        | Key                 | Default | Range | Description                                                                                                               |
| -------------- | ------------------- | ------- | ----- | ------------------------------------------------------------------------------------------------------------------------- |
| Tag button     | `tagToggle`         | `true`  |       | Show a button on the graph that hides and shows tags, in every graph, remembered for the vault.                           |
| External links | `showExternalLinks` | `true`  |       | Show links to websites as diamond nodes.                                                                                  |
| Link images    | `showLinkImages`    | `true`  |       | When a link is wrapped round an image, as in `[![](cover.png)](Other note.md)`, draw the node it points to as that image. |

### Navigation

Dragging, zooming and the buttons on the graph.

| Setting                | Key                  | Default                 | Range       | Description                                                                                                          |
| ---------------------- | -------------------- | ----------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------- |
| Drag nodes             | `drag`               | `false` (global `true`) |             | Move nodes by dragging them with the mouse. On a touch screen, dragging always moves the whole graph.                |
| Zoom                   | `zoom`               | `false` (global `true`) |             | Zoom with the scroll wheel, a trackpad pinch or two fingers.                                                         |
| Maximum zoom in        | `maxZoomIn`          | `400`                   | 100 to 1600 | With Zoom, how far you can zoom in, as a percentage of the graph's first size.                                       |
| Maximum zoom out       | `maxZoomOut`         | `25`                    | 1 to 100    | With Zoom, how far you can zoom out, as a percentage of the graph's first size.                                      |
| Home button            | `homeButton`         | `false` (global `true`) |             | Show a button that highlights the home note, brings it into view and zooms back to the first size.                   |
| Home note              | `homePage`           | `"index"`               |             | The note the home button goes to, named as a link would name it (`index`, `notes/start`), found from the vault root. |
| Locate button          | `locateButton`       | `false` (global `true`) |             | Show a button that highlights the open note and centres the view on it.                                              |
| Start at the open note | `focusCurrentOnOpen` | `false` (global `true`) |             | When the graph opens, highlight the open note and centre the view on it.                                             |

### Highlighting

What a click on a note does, and how the highlight fades.

| Setting            | Key                 | Default                 | Range        | Description                                                                                                                                                         |
| ------------------ | ------------------- | ----------------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Highlight on click | `focusNodes`        | `false` (global `true`) |              | A click (or tap) on a note or its label highlights it and its neighbours and dims the rest, and a second click opens it. Off, a click opens the note straight away. |
| Highlight fade     | `display.hoverFade` | `250` (global `1000`)   | 0 to 2000 ms | How long the highlight takes to appear and disappear. 0 switches at once.                                                                                           |

### Appearance

Labels, and the size of nodes and links.

| Setting             | Key                         | Default          | Range       | Description                                                                                                                |
| ------------------- | --------------------------- | ---------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------- |
| Spread              | `scale`                     | `1`              | 0.1 to 3    | How far apart nodes are drawn, before the lens.                                                                            |
| Label size          | `fontSize`                  | `1`              | 0.2 to 2    | Label text size, as a multiple of 15px.                                                                                    |
| Label width         | `display.labelWidth`        | `10`             | 0 to 40 ems | Labels wider than this wrap onto more lines. 0 keeps every label on one line.                                              |
| Label background    | `display.labelBackground`   | `0.6`            | 0 to 1      | Opacity of a box in the background colour behind each label, so labels stay readable over nodes and links. 0 turns it off. |
| Text fade threshold | `display.textFadeThreshold` | `1`              | -3 to 3     | How much a node has to be magnified, as a power of 2, before its label shows. Lower values show more labels.               |
| Node size           | `display.nodeSize`          | `1`              | 0.1 to 5    | Node size multiplier.                                                                                                      |
| Link thickness      | `display.linkThickness`     | `3` (global `5`) | 0.1 to 10   | Link thickness multiplier.                                                                                                 |
| Image size          | `display.imageSize`         | `1`              | 0.5 to 5    | How much bigger a node drawn as an image is than a plain node with the same links.                                         |
| Arrows              | `display.arrows`            | `false`          |             | Draw arrowheads showing which way each link points.                                                                        |

### Organic

The soft, cell-like shape that joins nodes and links.

| Setting   | Key                    | Default   | Range              | Description                                                                                                                               |
| --------- | ---------------------- | --------- | ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Style     | `display.graphStyle`   | `"cells"` | cells, goo or none | Cells: nodes and links melt into one membrane, with walls between neighbouring cells. Goo: the membrane without cells. None: plain lines. |
| Cell size | `display.cellSize`     | `10`      | 0 to 60 px         | Cells only: how far each node's cell reaches past it.                                                                                     |
| Blend     | `display.organicBlend` | `1`       | 0.2 to 4           | Cells and goo: how close shapes have to be before they merge, as a multiple of the default. Lower it if a dense graph looks spongy.       |
| Glow      | `display.organicGlow`  | `0.25`    | 0 to 1             | Cells and goo: strength of the soft glow round the membrane. 0 turns it off.                                                              |

### Lens

The magnifying lens over the part of the graph you point at, and panning round big graphs.

| Setting          | Key                         | Default               | Range               | Description                                                                                                                                                                                  |
| ---------------- | --------------------------- | --------------------- | ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lens mode        | `display.lensMode`          | `"auto"`              | auto, follow, fixed | Follow pointer (`follow`) magnifies wherever the pointer is. Fixed in centre (`fixed`) keeps the lens in the middle and you drag the graph under it. Automatic picks fixed on touch screens. |
| Magnification    | `display.lensMagnification` | `3` (global `4`)      | 1 to 16             | How much bigger nodes are at the lens centre. 1 turns the lens off.                                                                                                                          |
| Pull distance    | `display.lensReach`         | `500`                 | 0 to 1000 px        | Follow pointer only: how far outside the graph the pointer starts pulling nodes towards it. 0 turns pulling off.                                                                             |
| Pull strength    | `display.lensPull`          | `0.4` (global `0.85`) | 0 to 0.9            | Follow pointer only: how strongly nodes are pulled towards a pointer just outside the graph.                                                                                                 |
| Edge margin      | `display.lensInset`         | `25`                  | 0 to 100 px         | Space kept clear between the graph and the edges of the pane (at most a third of the pane).                                                                                                  |
| Hide small nodes | `display.lensHideScale`     | `0.9` (global `0.95`) | 0 to 1              | Nodes the lens shrinks below this fraction of their plain size fade out, and are gone at two thirds of it. 0 never hides them.                                                               |
| Smoothing        | `display.lensSmoothing`     | `70` (global `65`)    | 0 to 95 %           | How gently the lens follows the pointer: the percentage of the way still to go that it keeps each frame. 0 keeps up instantly.                                                               |
| Fade-in time     | `display.lensTransition`    | `500`                 | 0 to 2000 ms        | Follow pointer only: how long the lens and the labels take to appear when the pointer moves onto the graph, and to go when it leaves. 0 switches at once.                                    |
| Scroll speed     | `display.scrollSpeed`       | `2`                   | 0.1 to 10           | Fixed in centre only: how far the graph moves for each pixel a finger drags it, at the lens centre. 1 keeps it under the finger.                                                             |
| Node spacing     | `display.nodeSpacing`       | `40` (global `60`)    | 0 to 200 px         | The least room each node gets. A graph too big to fit at this spacing extends past the pane, and only the part in view is simulated. 0 always fits the whole graph.                          |
| Pan at edges     | `display.lensEdgePan`       | `60`                  | 0 to 200 px         | Follow pointer only, when the graph extends past the pane: how close to an edge the pointer has to come to pan the view that way. 0 turns it off.                                            |

### Forces

How the graph arranges itself, and when it stops moving.

| Setting        | Key                         | Default               | Range         | Description                                                                                                                                                                                    |
| -------------- | --------------------------- | --------------------- | ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Centre force   | `forces.centreForce`        | `0.52`                | 0 to 1        | Pulls every node towards the middle. Higher values make the graph more compact.                                                                                                                |
| Repel force    | `forces.repelForce`         | `10` (global `12`)    | 0 to 20       | Pushes nodes apart. Higher values spread the graph out.                                                                                                                                        |
| Link force     | `forces.linkForce`          | `0.5` (global `0.65`) | 0 to 1        | Pulls linked nodes together. Higher values keep them closer.                                                                                                                                   |
| Link distance  | `forces.linkDistance`       | `30` (global `250`)   | 30 to 500     | The length links settle at.                                                                                                                                                                    |
| Slow-down time | `forces.simulationStopTime` | `1000`                | 0 to 10000 ms | How long the graph takes to slow to a stop once Stop after or Stop threshold stops it. 0 stops it at once.                                                                                     |
| Stop after     | `forces.stopAfter`          | `5`                   | 0 to 60 s     | Stop all movement this long after the graph was last disturbed (opened, highlighted, dragged). 0 (never) lets it run until it settles.                                                         |
| Stop threshold | `forces.stopEnergy`         | `0.001`               | 0 to 100 %    | Stop all movement once it has calmed to this percentage of its peak energy. Higher values stop sooner; above 0.001 the graph may stop before it has finished arranging itself. 0 turns it off. |

### Defaults and saved settings

A default written `1` (global `-1`) differs between the local and the global graph. The sliders
cover each range, and a number outside it is clamped to it.

The settings are saved in `.obsidian/plugins/dandelion/data.json`, under `localGraph` and
`globalGraph`, by the keys above: a key written `display.x` or `forces.x` goes in that graph's
`display` or `forces` group. Anything left out takes its default.

```json
{
  "localGraph": {
    "depth": 1,
    "display": { "lensMagnification": 5 },
    "forces": { "repelForce": 10 }
  },
  "globalGraph": { "homePage": "index", "display": { "graphStyle": "goo" } }
}
```

The filters' keys are those of Obsidian's own `graph.json`. Saved settings that Dandelion no longer
has are dropped when the plugin loads: those for hovering (`hover`, `clickToNavigate`, `tapAction`,
`hoverDelay`, `hoverLinkSlack`, `hoverShift`, `hoverEdgeBias`, `hoverRestHold` and
`hoverFocusHold`), `focusOnHover`, `removeTags`, `lensLinkPull`, `lensLinkPullRadius`,
`lensLabelRadius` and `lensSpread`. Settings
saved by Dandelion 1.4 and earlier under old names are renamed: `focusCurrent` to
`focusCurrentOnOpen`, `display.lens` to `display.lensMode` (`focus` to `follow`, `scroll` to
`fixed`), `display.organic` and `display.organicStyle` to `display.graphStyle` (`organic: false` to
`none`) and `forces.hoverSettleFade` to `forces.simulationStopTime`. `display.lensSmoothing`, a
fraction then, becomes a percentage.

## Colours

The graph takes its colours from the theme, through CSS variables on `.dandelion-graph`. Set them
in a CSS snippet to recolour it:

| Variable                 | Used for                                                     | Default                                    |
| ------------------------ | ------------------------------------------------------------ | ------------------------------------------ |
| `--dandelion-secondary`  | the current note, external links                             | `--graph-node-focused` (the accent colour) |
| `--dandelion-tertiary`   | visited notes and tags                                       | `--color-cyan`                             |
| `--dandelion-gray`       | other notes and tags, highlighted links                      | `--graph-node`                             |
| `--dandelion-lightgray`  | links, the membrane's cells                                  | `--graph-line`                             |
| `--dandelion-dark`       | label text                                                   | `--graph-text`                             |
| `--dandelion-light`      | the background: hollow nodes, dimming, the box behind labels | whatever is behind the graph               |
| `--dandelion-attachment` | attachments                                                  | `--graph-node-attachment`                  |
| `--dandelion-unresolved` | notes that don't exist yet                                   | `--graph-node-unresolved`                  |

```css
.dandelion-graph {
  --dandelion-tertiary: var(--color-green);
}
```

## Where the graph comes from

- The data comes from Obsidian's metadata cache: resolved links (including embeds and
  frontmatter links) between Markdown notes, and every tag, inline or in frontmatter. External
  links and link images aren't in the cache, so each note's text is read for them (skipping
  frontmatter, code and comments), and read again only when the note changes.
- Tag nodes have no page to open, so clicking one searches for the tag, and it counts as visited
  from then.
- External link images are fetched with Obsidian's `requestUrl`, which isn't held to CORS, so
  logos from sites that send no CORS headers load too.
- d3 is bundled, and graphs work in pop-out windows.

## Development

```sh
npm run dev     # rebuild main.js on every change
npm run check   # typecheck, lint, format check and tests
npm run build   # typecheck and build a minified main.js
```

`src/graph/` is the graph itself: `config.ts` and `obsidian.ts` (the options and their
defaults and ranges), `layout.ts` (the graph model and the physics), `lens.ts` (the fisheye lens),
`scene.ts` (the placed nodes as instance buffers), `renderer.ts`, `shaders.ts`, `labels.ts` (the
label atlas) and `images.ts` (link images; the host fetches the files through `BlobFetcher`), with
`math.ts` and `color.ts`. `graph.ts` runs a graph in an element: the host (`host.ts`) supplies the
data and is called back to open notes, and its handle also resizes, recolours and reports its view.

The rest is the Obsidian side: `main.ts` (the plugin), `view.ts` (the two views and their
toolbars), `vault.ts` (the vault index), `markdown.ts` (external links and link images in a note's
text), `filter.ts` and `search.ts` (Obsidian's graph filters and search syntax), `options.ts`
(every option, in its section, as both the settings tab and the panel show it), `panel.ts` (the
global graph's settings panel), `settings.ts` and `settingsTab.ts`.

The tests run the graph end to end in happy-dom against a mock WebGL2 context, and the plugin
against a small stand-in for the Obsidian API (`test/__mocks__/obsidian.ts`); there is no GPU or
Obsidian in them, so how the graph looks still needs checking in Obsidian itself.

## License

MIT. See [LICENSE](LICENSE).
