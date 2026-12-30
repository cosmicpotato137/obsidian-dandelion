// The vault as the graph sees it, standing in for Quartz's content index and the files graph-view's
// emitter wrote: every note with its title, links and tags, its external links, and the images
// links with an image inside them give the nodes they point to.

import { getAllTags, type App, type CachedMetadata, TFile } from "obsidian";
import type { ContentDetails, ExternalLink } from "./graph/layout";
import { parseNoteLinks, type NoteLinks } from "./markdown";

export interface VaultData {
  /** Every note, keyed by its vault path. */
  data: Map<string, ContentDetails>;
  /** External links per note, keyed by its vault path. */
  externalLinks: Record<string, ExternalLink[]>;
  /** The image to draw as each node a link with an image inside points to, by node ID. */
  linkImages: Record<string, string>;
  /** Links to notes that don't exist, as written (`Some note`), per note, keyed by its path. */
  unresolved: Record<string, string[]>;
  /** A string that changes whenever anything above does. */
  signature: string;
}

/** What to read from the notes' text, which takes reading every note. */
export interface ReadOptions {
  externalLinks: boolean;
  linkImages: boolean;
}

const httpUrl = /^https?:\/\//i;

/** A note's title: its `title` frontmatter, as Quartz uses, or else its file name. */
export function noteTitle(file: TFile, cache: CachedMetadata | null): string {
  const title: unknown = cache?.frontmatter?.["title"];
  if (typeof title === "string" && title.trim() !== "") return title.trim();
  if (typeof title === "number") return String(title);
  return file.basename;
}

/** A note's tags, without their `#`, each once (in any case), in the order first found. */
export function noteTags(cache: CachedMetadata | null): string[] {
  const out = new Map<string, string>();
  for (const tag of (cache && getAllTags(cache)) ?? []) {
    const name = tag.replace(/^#/, "");
    const key = name.toLowerCase();
    if (name !== "" && !out.has(key)) out.set(key, name);
  }
  return [...out.values()];
}

/** `text`, URL-decoded where it is, as Markdown link destinations often are. */
function decoded(text: string): string {
  try {
    return decodeURI(text);
  } catch (_err) {
    return text;
  }
}

export class VaultIndex {
  // Each note's links found in its text, kept until the note changes.
  private parsed = new Map<string, { mtime: number; size: number; links: NoteLinks }>();

  constructor(private app: App) {}

  /**
   * The vault as it is now. The notes' text is read only for what `read` asks for, and only for
   * notes that have changed since it was last read.
   */
  async build(read: ReadOptions): Promise<VaultData> {
    const { vault, metadataCache } = this.app;
    const files = vault.getMarkdownFiles();
    const data = new Map<string, ContentDetails>();
    const externalLinks: Record<string, ExternalLink[]> = {};
    const linkImages: Record<string, string> = {};
    const unresolved: Record<string, string[]> = {};
    const readText = read.externalLinks || read.linkImages;
    const seen = new Set<string>();

    for (const file of files) {
      const cache = metadataCache.getFileCache(file);
      const resolved = metadataCache.resolvedLinks[file.path] ?? {};
      data.set(file.path, {
        title: noteTitle(file, cache),
        links: Object.keys(resolved).filter((dest) => dest !== file.path),
        tags: noteTags(cache),
      });
      const missing = Object.keys(metadataCache.unresolvedLinks[file.path] ?? {});
      if (missing.length > 0) unresolved[file.path] = missing;
      if (!readText) continue;
      seen.add(file.path);
      const links = await this.linksOf(file);
      if (read.externalLinks && links.external.length > 0)
        externalLinks[file.path] = links.external;
      if (read.linkImages) {
        for (const link of links.images) {
          const target = this.resolveTarget(link.target, file.path);
          const src = target !== null ? this.resolveImage(link.src, file.path) : null;
          // The first link to give a node an image wins.
          if (target !== null && src !== null && !(target in linkImages)) linkImages[target] = src;
        }
      }
    }
    // Forget notes that are gone.
    if (readText) {
      for (const path of this.parsed.keys()) if (!seen.has(path)) this.parsed.delete(path);
    }

    const signature = JSON.stringify([
      [...data].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)),
      externalLinks,
      linkImages,
      unresolved,
    ]);
    return { data, externalLinks, linkImages, unresolved, signature };
  }

  /** The links in `file`'s text, read again only if it has changed. */
  private async linksOf(file: TFile): Promise<NoteLinks> {
    const known = this.parsed.get(file.path);
    if (known && known.mtime === file.stat.mtime && known.size === file.stat.size)
      return known.links;
    let links: NoteLinks = { external: [], images: [] };
    try {
      links = parseNoteLinks(await this.app.vault.cachedRead(file));
    } catch (err) {
      console.warn("[Dandelion] Could not read " + file.path + ":", err);
    }
    this.parsed.set(file.path, { mtime: file.stat.mtime, size: file.stat.size, links });
    return links;
  }

  /**
   * The node a link with an image inside points to: an http(s) URL without its fragment, or the
   * path of the note it links to. Null for anything else (another kind of file, a missing note).
   */
  private resolveTarget(target: string, sourcePath: string): string | null {
    if (httpUrl.test(target)) return target.split("#")[0] ?? target;
    if (/^[a-z][a-z\d+\-.]*:/i.test(target)) return null;
    const linkpath = decoded(target).split(/[#^]/)[0] ?? "";
    if (linkpath === "") return null;
    const file =
      this.app.metadataCache.getFirstLinkpathDest(linkpath, sourcePath) ??
      this.app.metadataCache.getFirstLinkpathDest(linkpath.replace(/\.md$/i, ""), sourcePath);
    return file && file.extension === "md" ? file.path : null;
  }

  /**
   * Where a link's image is, as the graph loads it (see the host's `imageUrl`): an http(s) URL as
   * it is, or the vault path of the image file. Null for anything else, such as a `data:` URL or a
   * missing file.
   */
  private resolveImage(src: string, sourcePath: string): string | null {
    if (httpUrl.test(src)) return src;
    if (/^[a-z][a-z\d+\-.]*:/i.test(src)) return null;
    const linkpath = decoded(src).split(/[#|]/)[0] ?? "";
    if (linkpath === "") return null;
    const file = this.app.metadataCache.getFirstLinkpathDest(linkpath, sourcePath);
    return file instanceof TFile ? file.path : null;
  }
}
