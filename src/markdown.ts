// Finds what Obsidian's metadata cache doesn't record in a note's Markdown: its external links,
// and links with an image inside them. graph-view's emitter found these in Quartz's HTML; here they
// are read from the source, as Obsidian would render it.

import type { ExternalLink } from "./graph/layout";

/** A link with an image inside it, as written: where it points, and the image's source. */
export interface ImageLink {
  /** The link's target: a URL, or a note as a Markdown link names it (still URL-encoded). */
  target: string;
  /** The image's source: a URL, or a vault path or file name. */
  src: string;
}

export interface NoteLinks {
  /** The note's http(s) links, one per URL (without its `#fragment`), labelled. */
  external: ExternalLink[];
  /** Its links with an image inside, in order. */
  images: ImageLink[];
}

const httpUrl = /^https?:\/\//i;

/** `text` with every character of `re`'s matches blanked to spaces (lengths kept). */
function blank(text: string, re: RegExp): string {
  return text.replace(re, (m) => m.replace(/[^\n]/g, " "));
}

/**
 * `text` with the parts that never render as links blanked out, so nothing in them is found: the
 * frontmatter, fenced code blocks, inline code, `%%` comments and HTML comments. Lengths are kept.
 */
export function maskNonLinks(text: string): string {
  let out = text;
  out = blank(out, /^---\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/);
  // A fence runs to a closing fence of the same character, at least as long, or to the end.
  out = blank(out, /^[ \t]*(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^[ \t]*\1[`~]*[ \t]*$|(?![\s\S]))/gm);
  out = blank(out, /%%[\s\S]*?(?:%%|(?![\s\S]))/g);
  out = blank(out, /<!--[\s\S]*?(?:-->|(?![\s\S]))/g);
  out = blank(out, /(`+)(?!`)[\s\S]*?[^`]\1(?!`)/g);
  return out;
}

/** `url` without its `#fragment`. */
function withoutFragment(url: string): string {
  return url.split("#")[0] ?? url;
}

/** A link destination without the `<...>` some are wrapped in. */
function destination(raw: string): string {
  const trimmed = raw.trim();
  return trimmed.startsWith("<") && trimmed.endsWith(">") ? trimmed.slice(1, -1) : trimmed;
}

/** `text` with its whitespace runs collapsed to single spaces, and trimmed. */
function collapseSpace(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/** Link text as it reads: images by their alt text, and emphasis, code and highlight marks gone. */
function plainText(text: string): string {
  return collapseSpace(
    text
      .replace(/!\[\[([^\]|]*)(?:\|[^\]]*)?\]\]/g, "")
      .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/(\*\*|__|\*|_|~~|==|`)/g, ""),
  );
}

/** The alt text of the first image in link text, or "". */
function imageAlt(text: string): string {
  const md = /!\[([^\]]*)\]\(/.exec(text);
  return md ? collapseSpace(md[1] ?? "") : "";
}

/** A label for a URL with no text of its own: its host and path. */
export function fallbackLabel(url: string): string {
  try {
    const parsed = new URL(url);
    return (parsed.hostname + parsed.pathname).replace(/\/+$/, "");
  } catch (_err) {
    return url;
  }
}

// A Markdown link destination: `<...>` or a run without spaces or unbalanced parentheses, then an
// optional title.
const DEST = String.raw`(<[^>\n]*>|(?:[^\s()]|\((?:[^\s()])*\))+)(?:\s+(?:"[^"\n]*"|'[^'\n]*'))?\s*`;
// Link text: anything but brackets, or one level of nested brackets (an image inside).
const LINK_TEXT = String.raw`((?:[^\[\]\n]|\[[^\[\]\n]*\]|\[\[[^\[\]\n]*\]\])*)`;

/** Strips trailing punctuation a bare URL is unlikely to end with, as autolinkers do. */
function trimBareUrl(url: string): string {
  let out = url.replace(/[.,;:!?'"*_~]+$/, "");
  // A closing parenthesis is kept only if it closes one in the URL.
  while (out.endsWith(")") && (out.match(/\(/g) ?? []).length < (out.match(/\)/g) ?? []).length) {
    out = out.slice(0, -1).replace(/[.,;:!?'"*_~]+$/, "");
  }
  return out;
}

/**
 * The external links and image links in a note's Markdown. External links are Markdown links and
 * autolinks to http(s) URLs, bare http(s) URLs (which Obsidian makes links) and HTML `<a>` tags;
 * each URL once, labelled with the first link's text (an image-only link by its alt text, and a
 * link whose text is its URL by its host and path). Images (`![...](...)`) are not links.
 */
export function parseNoteLinks(source: string): NoteLinks {
  const text = maskNonLinks(source);
  const found: { at: number; url: string; label: string }[] = [];
  const images: { at: number; link: ImageLink }[] = [];
  // Markdown links are blanked once read, so their URLs aren't found again as bare ones.
  let rest = text;

  const markdownLink = new RegExp(String.raw`(?<!!)\[${LINK_TEXT}\]\(\s*${DEST}\)`, "g");
  for (const m of text.matchAll(markdownLink)) {
    const at = m.index ?? 0;
    // The link text as written: code spans in it were blanked to find the link, but read as text.
    const inner = source.slice(at + 1, at + 1 + (m[1] ?? "").length);
    const href = destination(m[2] ?? "");
    rest = rest.slice(0, at) + " ".repeat(m[0].length) + rest.slice(at + m[0].length);
    const image =
      /^\s*!\[[^\]]*\]\(\s*(<[^>\n]*>|[^\s)]+)/.exec(inner) ??
      /^\s*!\[\[([^\]|#\n]+)(?:[#|][^\]]*)?\]\]/.exec(inner);
    if (image && href)
      images.push({ at, link: { target: href, src: destination(image[1] ?? "") } });
    if (!httpUrl.test(href)) continue;
    const url = withoutFragment(href);
    const label = plainText(inner) || imageAlt(inner);
    found.push({ at, url, label: label && label !== href && label !== url ? label : "" });
  }

  for (const m of rest.matchAll(/<(https?:\/\/[^\s<>]+)>/gi)) {
    rest =
      rest.slice(0, m.index) + " ".repeat(m[0].length) + rest.slice((m.index ?? 0) + m[0].length);
    found.push({ at: m.index ?? 0, url: withoutFragment(m[1] ?? ""), label: "" });
  }

  const anchor =
    /<a\s[^>]*?href\s*=\s*(?:"(https?:\/\/[^"]*)"|'(https?:\/\/[^']*)')[^>]*>([\s\S]*?)<\/a>/gi;
  for (const m of rest.matchAll(anchor)) {
    const href = m[1] ?? m[2] ?? "";
    rest =
      rest.slice(0, m.index) + " ".repeat(m[0].length) + rest.slice((m.index ?? 0) + m[0].length);
    const label = collapseSpace((m[3] ?? "").replace(/<[^>]*>/g, ""));
    const url = withoutFragment(href);
    found.push({
      at: m.index ?? 0,
      url,
      label: label && label !== href && label !== url ? label : "",
    });
  }

  // Bare URLs, not inside an image's source (images were left in `rest`).
  const imageSources = /!\[[^\]\n]*\]\([^)\n]*\)/g;
  rest = blank(rest, imageSources);
  for (const m of rest.matchAll(/(?<![\w/@])https?:\/\/[^\s<>[\]"'`]+/gi)) {
    const url = withoutFragment(trimBareUrl(m[0]));
    if (/^https?:\/\/[^/.]+\.[^/]/i.test(url) || /^https?:\/\/localhost\b/i.test(url)) {
      found.push({ at: m.index ?? 0, url, label: "" });
    }
  }

  found.sort((a, b) => a.at - b.at);
  const external = new Map<string, string>();
  for (const f of found) {
    if (!f.url || external.has(f.url)) continue;
    external.set(f.url, f.label || fallbackLabel(f.url));
  }
  images.sort((a, b) => a.at - b.at);
  return {
    external: Array.from(external, ([url, text]) => ({ url, text })),
    images: images.map((i) => i.link),
  };
}
