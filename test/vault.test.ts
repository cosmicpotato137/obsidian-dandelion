import { describe, expect, it } from "vitest";
import { TFile } from "obsidian";
import type { App } from "obsidian";
import { VaultIndex, noteTags, noteTitle } from "../src/vault";

// The stand-in TFile (test/__mocks__/obsidian.ts) takes its path; the real one is made by Obsidian.
const makeFile = (path: string) => new (TFile as unknown as new (path: string) => TFile)(path);

interface FakeNote {
  text?: string;
  frontmatter?: Record<string, unknown>;
  tags?: string[];
  links?: string[];
}

/** An App with just what VaultIndex reads, over `notes` (Markdown) and `others` (other files). */
function fakeApp(notes: Record<string, FakeNote>, others: string[] = []) {
  const files = new Map<string, TFile>();
  for (const path of [...Object.keys(notes), ...others]) files.set(path, makeFile(path));
  const reads: string[] = [];
  const resolvedLinks: Record<string, Record<string, number>> = {};
  for (const [path, note] of Object.entries(notes)) {
    resolvedLinks[path] = Object.fromEntries((note.links ?? []).map((l) => [l, 1]));
  }
  const byName = (linkpath: string) =>
    files.get(linkpath) ??
    files.get(linkpath + ".md") ??
    [...files.values()].find((f) => f.path.endsWith("/" + linkpath) || f.basename === linkpath) ??
    null;
  const app = {
    vault: {
      getMarkdownFiles: () => [...files.values()].filter((f) => f.extension === "md"),
      cachedRead: async (file: TFile) => {
        reads.push(file.path);
        return notes[file.path]?.text ?? "";
      },
    },
    metadataCache: {
      resolvedLinks,
      unresolvedLinks: {} as Record<string, Record<string, number>>,
      getFileCache: (file: TFile) => {
        const note = notes[file.path];
        return note
          ? { frontmatter: note.frontmatter, tags: (note.tags ?? []).map((tag) => ({ tag })) }
          : null;
      },
      getFirstLinkpathDest: (linkpath: string) => byName(linkpath),
    },
  };
  return { app: app as unknown as App, files, reads };
}

describe("VaultIndex", () => {
  const notes: Record<string, FakeNote> = {
    "index.md": {
      frontmatter: { title: "Home" },
      tags: ["#Start"],
      links: ["notes/a.md", "pics/cover.png", "index.md"],
      text:
        "Hello [site](https://example.com/#top). " +
        "[![](pics/cover.png)](notes/a.md) [![[logo.svg]]](https://example.com) " +
        "[![](https://cdn.com/x.png)](Missing note)",
    },
    "notes/a.md": { frontmatter: { tags: ["start", "b"] }, text: "No links here." },
  };

  it("lists every note with its title, links and tags, and what its text links to", async () => {
    const { app } = fakeApp(notes, ["pics/cover.png", "pics/logo.svg"]);
    const vault = await new VaultIndex(app).build({ externalLinks: true, linkImages: true });
    expect([...vault.data.keys()].sort()).toEqual(["index.md", "notes/a.md"]);
    expect(vault.data.get("index.md")).toEqual({
      title: "Home",
      // Links to itself are dropped; links to other files are left for the model to drop.
      links: ["notes/a.md", "pics/cover.png"],
      tags: ["Start"],
    });
    expect(vault.data.get("notes/a.md")).toEqual({ title: "a", links: [], tags: ["start", "b"] });
    expect(vault.externalLinks).toEqual({
      "index.md": [
        { url: "https://example.com/", text: "site" },
        // The image link's own URL; a wiki embed has no alt text to label it with.
        { url: "https://example.com", text: "example.com" },
      ],
    });
    // A link to a note that doesn't exist gives no image.
    expect(vault.linkImages).toEqual({
      "notes/a.md": "pics/cover.png",
      "https://example.com": "pics/logo.svg",
    });
  });

  it("reads a note's text again only once it has changed, and only when asked to", async () => {
    const { app, files, reads } = fakeApp(notes);
    const index = new VaultIndex(app);
    const first = await index.build({ externalLinks: true, linkImages: false });
    expect(reads.sort()).toEqual(["index.md", "notes/a.md"]);
    reads.length = 0;
    const again = await index.build({ externalLinks: true, linkImages: false });
    expect(reads).toEqual([]);
    expect(again.signature).toBe(first.signature);
    files.get("notes/a.md")!.stat.mtime = 2;
    await index.build({ externalLinks: true, linkImages: false });
    expect(reads).toEqual(["notes/a.md"]);
    reads.length = 0;
    const none = await index.build({ externalLinks: false, linkImages: false });
    expect(reads).toEqual([]);
    expect(none.externalLinks).toEqual({});
    expect(none.signature).not.toBe(first.signature);
  });

  it("titles notes by their frontmatter title, or else their name", () => {
    const file = makeFile("x/Some note.md");
    expect(noteTitle(file, { frontmatter: { title: "  Titled " } })).toBe("Titled");
    expect(noteTitle(file, { frontmatter: { title: 2026 } })).toBe("2026");
    expect(noteTitle(file, { frontmatter: { title: "" } })).toBe("Some note");
    expect(noteTitle(file, null)).toBe("Some note");
  });

  it("lists each tag once, in any case, as first written", () => {
    expect(
      noteTags({
        tags: [{ tag: "#A" }, { tag: "#a" }],
        frontmatter: { tags: ["b", "A"] },
      } as never),
    ).toEqual(["A", "b"]);
    expect(noteTags(null)).toEqual([]);
  });
});
