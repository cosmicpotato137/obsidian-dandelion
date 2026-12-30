# Dandelion

An Obsidian graph view ported from
[quartz-dandelion](https://github.com/cosmicpotato137/quartz-dandelion): the same WebGL2
renderer, physics and lens, drawing your vault instead of a Quartz site.

- **Organic membrane**: nodes and links melt into one signed-distance-field membrane, divided
  into cells (or smooth goo).
- **Fisheye lens**: the area under the mouse is magnified, and nodes grow towards it as it
  approaches from outside. On touch screens the lens sits at the centre and the graph scrolls
  under it.
- **Click to navigate**: on the global graph, a click (or tap) on a note or its label highlights
  it: it is pinned, its neighbourhood is simulated apart from the rest, and everything else is
  dimmed. A second click opens it. On the local graph, a click opens the note straight away
  (**Highlight on click**, under Highlighting, switches between the two).
- **Big graphs** overflow the pane instead of squeezing together; only the part in view is
  simulated, and the mouse at an edge pans the view.
- **Tags, external links and link images**: tags and http(s) links become nodes, and a link
  with an image inside it (`[![](cover.png)](Other note.md)`) draws its target as that image.
- **Home and locate buttons**, zoom (wheel, trackpad or pinch), and a tag toggle.
- **Readable labels**: each label sits on a box in the background colour (**Label background**,
  under Appearance; 0 turns it off).
- **Obsidian's graph filters**: a search button on every graph, and tags, attachments, existing
  files only and orphans with every other option in a settings panel on the global graph.

## Installing

Build it, then copy `main.js`, `manifest.json` and `styles.css` into
`<vault>/.obsidian/plugins/dandelion/` and turn on **Dandelion** under Settings → Community
plugins.

```sh
npm install
npm run build
```

## Using it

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

Notes you have opened are drawn in the visited colour, as visited pages are on a Quartz site;
the first time, the notes opened recently count. The graphs follow the last Markdown note opened:
images, PDFs and canvases leave them where they were.

A graph's buttons sit in a small pane in its top right corner. The search button (a magnifying
glass) opens a search field under them: the graph then shows only the notes the search finds (see
Filters). The button stays lit while a search is on, open or shut; Escape shuts the field. On the
global graph, the gear opens a settings panel under them, like the one on Obsidian's own graph:
**Filters** first, then the rest of the options in sections that fold shut. Changes apply at once and are saved, as in
the settings tab. Hover an option's name for what it does. Tap anywhere outside the panel on a
touch screen to close it. The panel stays open (or shut), and
its sections as you left them. Tags have no switch there: the tag button beside the gear shows
and hides them (the settings tab still has **Tags**, which takes the tag nodes and the button
away altogether).

### Filters

As on Obsidian's graph:

- **Search** (the search button on the graph) shows only the notes an Obsidian search finds.
  Each graph has its own, kept with its settings. Words must all be in the note's
  path or text (in any case), `"a phrase"` as written, `/regex/` a regular expression; `-term`
  leaves notes out, `OR` finds either, `( ... )` groups. `file:`, `path:` and `content:` look only
  there, `tag:#t` finds #t and the tags nested in it, `line:( ... )` needs every term on one line,
  and `[property]` / `[property:value]` look at the frontmatter. The current note is always shown.
- **Tags** (in the settings tab; on the global graph, its tag button), **Attachments** (files that
  aren't notes, such as images and PDFs, that notes link to), **Existing files only** (off, links
  to notes that don't exist yet are nodes too; clicking one makes the note) and **Orphans** (nodes
  with no links in the graph).
- **Depth**: how many links from the current note to show (all, on the global graph).

## Settings

Settings → Dandelion has a page for each graph, **Local graph** and **Global graph**. Each has a
page for each section of its options (Filters, Content, Navigation, Highlighting, Appearance,
Organic look, Lens and Forces), each option with its description, and a button to reset that
graph to its defaults. In Obsidian 1.13 and later the options can be found from the settings search.

They are saved in `.obsidian/plugins/dandelion/data.json` in the same shape as graph-view's
options in a Quartz config, so a graph set up for a site can be copied across (as JSON):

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

Anything left out takes its default. Every graph redraws as soon as an option changes, keeping
its nodes where they are. Each option's range and default (local and global) are noted in
`src/graph/config.ts` and `src/graph/obsidian.ts`, the same as graph-view's README lists them; the
settings' sliders cover the same ranges, and a number outside its range is clamped to it.

Compared with graph-view's options:

- `width` and `height` are gone: a graph fills its pane, and resizes with it.
- `homePage` names a note as a link would (`index`, `notes/start`), found as Obsidian finds a
  link from the vault root.
- Tags are one node in any case, as in Obsidian.
- A note's label is its `title` frontmatter, as Quartz uses, or else its file name.
- The filters are Obsidian's, under the names in its `graph.json`: `search`, `showAttachments`,
  `hideUnresolved` and `showOrphans` (and `showTags`, which both have). `search` is set with the
  search button on the graph rather than in the settings.
- Options graph-view no longer has are gone here too: those for hovering (`hover`,
  `clickToNavigate`, `tapAction`, `hoverDelay`, `hoverLinkSlack`, `hoverShift`,
  `hoverEdgeBias`), `focusOnHover` (replaced by `focusNodes`), `removeTags`, `lensLinkPull`,
  `lensLinkPullRadius`, `lensLabelRadius`, `lensSpread`, `hoverRestHold` and `hoverFocusHold`.
  Saved ones are dropped when the plugin loads.
- Settings saved by Dandelion 1.4 and earlier under old names are renamed when the plugin loads:
  `focusCurrent` to `focusCurrentOnOpen`, `display.lens` to `display.lensMode` (`focus` to
  `follow`, `scroll` to `fixed`), `display.organic` and `display.organicStyle` to
  `display.graphStyle` (`organic: false` to `none`) and `forces.hoverSettleFade` to
  `forces.simulationStopTime`. `display.lensSmoothing`, a fraction then, becomes a percentage.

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

## How it differs from the Quartz plugin

- The data comes from Obsidian's metadata cache: resolved links (including embeds and
  frontmatter links) between Markdown notes, and every tag, inline or in frontmatter. External
  links and link images aren't in the cache, so each note's text is read for them (skipping
  frontmatter, code and comments), and read again only when the note changes.
- Tag nodes have no tag page to open, so clicking one searches for the tag, and it counts as
  visited from then.
- External link images are fetched with Obsidian's `requestUrl`, which isn't held to CORS, so
  logos from sites that send no CORS headers load here too.
- d3 is bundled rather than loaded from a CDN, and graphs work in pop-out windows.
- The scripting API (`window.quartzGraph`, used by quartz-graph-intro) isn't exposed; the
  director support behind it is still in `src/graph/graph.ts`.

## Development

```sh
npm run dev     # rebuild main.js on every change
npm run check   # typecheck, lint, format check and tests
npm run build   # typecheck and build a minified main.js
```

`src/graph/` is graph-view's `src/components/scripts/`, kept close to it so later changes there
can be carried over by diffing:

| File                                                              | From graph-view                                                                                                                                                 |
| ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `math`, `color`, `lens`, `scene`, `shaders`, `labels`, `obsidian` | unchanged                                                                                                                                                       |
| `renderer`                                                        | plus `resize`, which reallocates the membrane's targets for the new size                                                                                        |
| `images`                                                          | the host fetches the files (`BlobFetcher`)                                                                                                                      |
| `layout`                                                          | `buildGraphModel` takes notes by vault path and makes `#tag` nodes; the physics is unchanged                                                                    |
| `graph`                                                           | `graph.inline.ts` as a module: the host (`host.ts`) supplies the data and is called back to open notes; its handle also resizes, recolours and reports its view |

The rest is the Obsidian side: `main.ts` (the plugin), `view.ts` (the two views and their
toolbars), `vault.ts` (the vault index), `markdown.ts` (external links and link images in a note's
text), `filter.ts` and `search.ts` (Obsidian's graph filters and search syntax), `options.ts`
(every option, in its section, as both the settings tab and the panel show it), `panel.ts` (the
global graph's settings panel), `settings.ts` and `settingsTab.ts`.

The tests run the graph end to end in happy-dom against a mock WebGL2 context, and the plugin
against a small stand-in for the Obsidian API (`test/__mocks__/obsidian.ts`); there is no GPU or
Obsidian in them, so how the graph looks still needs checking in Obsidian itself.

Ported from graph-view at `9158716`.

## License

MIT, as graph-view is. See [LICENSE](LICENSE).
