import path from "node:path/posix";
import { XMLParser } from "fast-xml-parser";
import { unzipSync, type UnzipFileInfo } from "fflate";
import { convert } from "html-to-text";
import { type ExtractedBook, mergeShortChapters, RejectedFileError } from "./types";

const MAX_ENTRIES = 5000;
const MAX_ENTRY_BYTES = 50 * 1024 * 1024;
const MAX_TOTAL_BYTES = 400 * 1024 * 1024;

// Font obfuscation (IDPF and Adobe) hides embedded fonts, not the text: it is not DRM.
const FONT_OBFUSCATION = new Set([
  "http://www.idpf.org/2008/embedding",
  "http://ns.adobe.com/pdf/enc#RC",
]);

const DRM_FILES: Record<string, string> = {
  "META-INF/rights.xml": "Adobe DRM",
  "META-INF/sinf.xml": "Apple FairPlay DRM",
  "META-INF/license.lcpl": "Readium LCP DRM",
};

// Entities are left unexpanded so a crafted DOCTYPE cannot blow up memory.
const xml = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "",
  removeNSPrefix: true,
  processEntities: false,
  textNodeName: "#text",
  isArray: (name) => ["item", "itemref", "EncryptedData", "creator", "title", "language", "meta"].includes(name),
});

const XML_ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function decodeEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&(amp|lt|gt|quot|apos);/g, (_, name: string) => XML_ENTITIES[name]);
}

function textOf(node: unknown): string | null {
  if (node == null) return null;
  if (typeof node === "string" || typeof node === "number") return decodeEntities(String(node)).trim();
  if (Array.isArray(node)) return textOf(node[0]);
  if (typeof node === "object" && "#text" in node) return textOf((node as Record<string, unknown>)["#text"]);
  return null;
}

function unzipEpub(data: Uint8Array): Record<string, Uint8Array> {
  let entries = 0;
  let total = 0;
  return unzipSync(data, {
    filter(file: UnzipFileInfo) {
      entries += 1;
      total += file.originalSize;
      if (entries > MAX_ENTRIES || file.originalSize > MAX_ENTRY_BYTES || total > MAX_TOTAL_BYTES) {
        throw new RejectedFileError("The EPUB is too large once uncompressed.");
      }
      if (file.name.startsWith("/") || file.name.split("/").includes("..")) {
        throw new RejectedFileError("The EPUB contains unsafe file paths.");
      }
      return true;
    },
  });
}

export function assertNoDrm(files: Record<string, Uint8Array>): void {
  for (const [name, kind] of Object.entries(DRM_FILES)) {
    if (files[name]) throw new RejectedFileError(`This book is protected with ${kind}. librocast only accepts DRM-free books.`);
  }
  const encryption = files["META-INF/encryption.xml"];
  if (!encryption) return;
  const parsed = xml.parse(Buffer.from(encryption).toString("utf8"));
  const entries: Array<{ EncryptionMethod?: { Algorithm?: string } }> = parsed?.encryption?.EncryptedData ?? [];
  if (entries.some((e) => !FONT_OBFUSCATION.has(e.EncryptionMethod?.Algorithm ?? ""))) {
    throw new RejectedFileError("This book is encrypted (DRM). librocast only accepts DRM-free books.");
  }
}

function readText(files: Record<string, Uint8Array>, name: string): string | null {
  const data = files[name];
  return data ? Buffer.from(data).toString("utf8") : null;
}

function stripFragment(href: string): string {
  return decodeURIComponent(href.split("#")[0]);
}

/** Maps content file paths to their table-of-contents titles (first entry wins). */
function tocTitles(files: Record<string, Uint8Array>, tocPath: string | null, isNav: boolean): Map<string, string> {
  const titles = new Map<string, string>();
  const source = tocPath ? readText(files, tocPath) : null;
  if (!source || !tocPath) return titles;
  const base = path.dirname(tocPath);
  const add = (href: string, label: string) => {
    const key = path.join(base, stripFragment(href));
    const title = decodeEntities(label.replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
    if (title && !titles.has(key)) titles.set(key, title);
  };
  if (isNav) {
    const toc = source.match(/<nav[^>]*epub:type="toc"[^>]*>([\s\S]*?)<\/nav>/)?.[1] ?? source;
    for (const m of toc.matchAll(/<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)) add(m[1], m[2]);
  } else {
    for (const m of source.matchAll(/<navPoint[\s\S]*?<text>([\s\S]*?)<\/text>[\s\S]*?<content[^>]*src="([^"]+)"/g)) add(m[2], m[1]);
  }
  return titles;
}

export function xhtmlToText(html: string): string {
  return convert(html, {
    wordwrap: false,
    selectors: [
      { selector: "a", options: { ignoreHref: true } },
      { selector: "img", format: "skip" },
      { selector: "h1", options: { uppercase: false } },
      { selector: "h2", options: { uppercase: false } },
      { selector: "h3", options: { uppercase: false } },
      { selector: "table", format: "dataTable" },
    ],
  })
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

type ManifestItem = { id: string; href: string; "media-type": string; properties?: string };

export function extractEpub(data: Uint8Array): ExtractedBook {
  const files = unzipEpub(data);
  assertNoDrm(files);

  const container = readText(files, "META-INF/container.xml");
  const opfPath: string | undefined = container
    ? [xml.parse(container)?.container?.rootfiles?.rootfile].flat()[0]?.["full-path"]
    : undefined;
  const opfSource = opfPath ? readText(files, opfPath) : null;
  if (!opfPath || !opfSource) throw new RejectedFileError("This file is not a valid EPUB (no package document).");

  const opf = xml.parse(opfSource)?.package;
  const base = path.dirname(opfPath);
  const resolve = (href: string) => path.join(base, stripFragment(href));
  const manifest: ManifestItem[] = opf?.manifest?.item ?? [];
  const byId = new Map(manifest.map((item) => [item.id, item]));

  const nav = manifest.find((item) => item.properties?.split(" ").includes("nav"));
  const ncx = byId.get(opf?.spine?.toc) ?? manifest.find((item) => item["media-type"] === "application/x-dtbncx+xml");
  const titles = nav ? tocTitles(files, resolve(nav.href), true) : tocTitles(files, ncx ? resolve(ncx.href) : null, false);

  const sections: { title: string | null; text: string }[] = [];
  for (const ref of (opf?.spine?.itemref ?? []) as Array<{ idref: string; linear?: string }>) {
    const item = byId.get(ref.idref);
    if (!item || ref.linear === "no" || item === nav) continue;
    const file = resolve(item.href);
    const html = readText(files, file);
    if (!html) continue;
    const text = xhtmlToText(html);
    if (text) sections.push({ title: titles.get(file) ?? null, text });
  }

  // Spine items without a TOC entry continue the previous chapter (split files, part pages).
  const chapters: { title: string; text: string }[] = [];
  for (const section of sections) {
    const current = chapters[chapters.length - 1];
    if (section.title || !current) {
      chapters.push({ title: section.title ?? `Chapter ${chapters.length + 1}`, text: section.text });
    } else {
      current.text = `${current.text}\n\n${section.text}`;
    }
  }
  const merged = mergeShortChapters(chapters);
  if (merged.length === 0) throw new RejectedFileError("No readable text was found in this EPUB.");

  const metadata = opf?.metadata ?? {};
  const coverId =
    manifest.find((item) => item.properties?.split(" ").includes("cover-image"))?.id ??
    (metadata.meta as Array<{ name?: string; content?: string }> | undefined)?.find((m) => m.name === "cover")?.content;
  const coverItem = coverId ? byId.get(coverId) : undefined;
  const coverData = coverItem ? files[resolve(coverItem.href)] : undefined;

  return {
    title: textOf(metadata.title) || "Untitled",
    author: textOf(metadata.creator),
    language: textOf(metadata.language),
    cover:
      coverItem && coverData && coverItem["media-type"].startsWith("image/")
        ? { data: coverData, contentType: coverItem["media-type"] }
        : null,
    chapters: merged,
  };
}
