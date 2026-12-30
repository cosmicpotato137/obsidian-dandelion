import { describe, expect, it } from "vitest";
import { fallbackLabel, maskNonLinks, parseNoteLinks } from "../src/markdown";

const urls = (text: string) => parseNoteLinks(text).external.map((l) => l.url);

describe("parseNoteLinks: external links", () => {
  it("finds Markdown links, autolinks, bare URLs and HTML anchors, each URL once", () => {
    const { external } = parseNoteLinks(
      [
        "See [Example](https://example.com/a#part) and <https://autolink.org/x>.",
        "A bare one: https://bare.net/page. Again: [again](https://example.com/a).",
        '<a href="https://html.dev/">HTML <b>link</b></a>',
      ].join("\n"),
    );
    expect(external).toEqual([
      { url: "https://example.com/a", text: "Example" },
      { url: "https://autolink.org/x", text: "autolink.org/x" },
      { url: "https://bare.net/page", text: "bare.net/page" },
      { url: "https://html.dev/", text: "HTML link" },
    ]);
  });

  it("labels links by their text without markup, or else by host and path", () => {
    const { external } = parseNoteLinks(
      "[**Bold** `code`](https://a.com) [https://b.com/x](https://b.com/x) [![Logo](l.png)](https://c.com)",
    );
    expect(external).toEqual([
      { url: "https://a.com", text: "Bold code" },
      { url: "https://b.com/x", text: "b.com/x" },
      { url: "https://c.com", text: "Logo" },
    ]);
  });

  it("doesn't count images, internal links or other schemes as external links", () => {
    expect(
      urls("![pic](https://img.com/a.png) [note](Other%20note.md) [mail](mailto:a@b.c) [[Wiki]]"),
    ).toEqual([]);
  });

  it("skips frontmatter, code, and comments", () => {
    const text = [
      "---",
      "source: https://front.matter/",
      "---",
      "```",
      "https://fenced.code/",
      "```",
      "`https://inline.code/` %% https://comment.obs/ %% <!-- https://comment.html/ -->",
      "https://kept.com/",
    ].join("\n");
    expect(urls(text)).toEqual(["https://kept.com/"]);
  });

  it("trims punctuation a sentence puts after a bare URL, keeping balanced parentheses", () => {
    expect(urls("(see https://en.wikipedia.org/wiki/Foo_(bar)), and https://x.org/y!")).toEqual([
      "https://en.wikipedia.org/wiki/Foo_(bar)",
      "https://x.org/y",
    ]);
  });

  it("keeps the masked text the same length", () => {
    const text = "a `b` c\n```\nd\n```\n%% e %%";
    expect(maskNonLinks(text)).toHaveLength(text.length);
  });

  it("falls back to the URL itself when it can't be parsed", () => {
    expect(fallbackLabel("https://example.com/a/b/")).toBe("example.com/a/b");
    expect(fallbackLabel("not a url")).toBe("not a url");
  });
});

describe("parseNoteLinks: image links", () => {
  it("finds links with a Markdown or wiki image inside", () => {
    const { images } = parseNoteLinks(
      [
        "[![cover](covers/a.png)](Other%20note.md)",
        "[![[logo.svg|64]]](https://example.com)",
        "[![](<my pics/b.jpg>)](<Some note>)",
        "[plain](Third.md)",
      ].join("\n"),
    );
    expect(images).toEqual([
      { target: "Other%20note.md", src: "covers/a.png" },
      { target: "https://example.com", src: "logo.svg" },
      { target: "Some note", src: "my pics/b.jpg" },
    ]);
  });
});
