# Dandelion

An Obsidian graph view ported from
[quartz-graph-view](https://github.com/cosmicpotato137/quartz-organic-graph) (branch
`ray-marched-graph`): the same WebGL2
renderer, physics and lens, drawing your vault instead of a Quartz site.

- **Organic membrane**: nodes and links melt into one signed-distance-field membrane, divided
  into cells (or smooth goo).
- **Fisheye lens**: the area under the mouse is magnified, and nodes grow towards it as it
  approaches from outside. On touch screens the lens sits at the centre and the graph scrolls
  under it.
- **Hover physics**: a hovered note is pinned, its neighbourhood is simulated apart from the rest
  and pulled in, and the highlight follows its links.
- **Big graphs** overflow the pane instead of squeezing together; only the part in view is
  simulated, and the mouse at an edge pans the view.
- **Tags, external links and link images**: tags and http(s) links become nodes, and a link
  with an image inside it (`[![](cover.png)](Other note.md)`) draws its target as that image.
- **Home and locate buttons**, zoom (wheel, trackpad or pinch), and a tag toggle.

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
| **Show or hide tags**                 | The same as the tag button on a graph: hides tag nodes in every graph, remembered for the vault.                              |

Click a note to open it (Ctrl/Cmd-click for a new tab), a tag to search for it, an external link to
open it in the browser. With the Page preview core plugin on, hovering a note with Ctrl/Cmd held
previews it.

Notes you have opened are drawn in the visited colour, as visited pages are on a Quartz site;
the first time, the notes opened recently count. The graphs follow the last Markdown note opened:
images, PDFs and canvases leave them where they were.

## Settings

Settings → Dandelion has a page for each graph, **Local graph** and **Global graph**, with every
graph-view option in groups: Content, Navigation, Hover, Appearance, Organic membrane, Lens and
Forces, each with its description, and a button to restore that page's defaults. In Obsidian 1.13
and later the options can be found from the settings search.

They are saved in `.obsidian/plugins/dandelion/data.json` in the same shape as graph-view's
options in a Quartz config, so a graph set up for a site can be copied across (as JSON):

```json
{
  "localGraph": {
    "depth": 1,
    "display": { "lensMagnification": 5 },
    "forces": { "repelForce": 10 }
  },
  "globalGraph": { "homePage": "index", "display": { "organicStyle": "goo" } }
}
```

Anything left out takes its default. Every graph redraws as soon as an option changes, keeping
its nodes where they are.

Compared with graph-view's options:

- `width` and `height` are gone: a graph fills its pane, and resizes with it.
- `homePage` names a note as a link would (`index`, `notes/start`), found as Obsidian finds a
  link from the vault root.
- `removeTags` matches tags in any case, with or without their `#`; tags are one node in any
  case, as in Obsidian.
- A note's label is its `title` frontmatter, as Quartz uses, or else its file name.

## Colours

The graph takes its colours from the theme, through CSS variables on `.dandelion-graph`. Set them
in a CSS snippet to recolour it:

| Variable                | Used for                                                         | Default                                    |
| ----------------------- | ---------------------------------------------------------------- | ------------------------------------------ |
| `--dandelion-secondary` | the current note, external links                                 | `--graph-node-focused` (the accent colour) |
| `--dandelion-tertiary`  | visited notes and tags                                           | `--color-cyan`                             |
| `--dandelion-gray`      | other notes and tags, highlighted links                          | `--graph-node`                             |
| `--dandelion-lightgray` | links, the membrane's cells                                      | `--graph-line`                             |
| `--dandelion-dark`      | label text                                                       | `--graph-text`                             |
| `--dandelion-light`     | the background hollow nodes are filled with and dimming fades to | whatever is behind the graph               |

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

The rest is the Obsidian side: `main.ts` (the plugin), `view.ts` (the two views), `vault.ts`
(the vault index), `markdown.ts` (external links and link images in a note's text), `settings.ts`
and `settingsTab.ts`.

The tests run the graph end to end in happy-dom against a mock WebGL2 context, and the plugin
against a small stand-in for the Obsidian API (`test/__mocks__/obsidian.ts`); there is no GPU or
Obsidian in them, so how the graph looks still needs checking in Obsidian itself.

Ported from graph-view at `9158716`.

## License

MIT, as graph-view is. See [LICENSE](LICENSE).
