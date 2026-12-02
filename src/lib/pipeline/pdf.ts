import { extractText, getDocumentProxy, getMeta } from "unpdf";
import { type ExtractedBook, type ExtractedChapter, mergeShortChapters, RejectedFileError } from "./types";

/** Without bookmarks, chapters are cut at page boundaries around this size (~15 minutes of reading). */
const TARGET_CHAPTER_CHARS = 25_000;
const MIN_CHARS_PER_PAGE = 100;

type PdfDocument = Awaited<ReturnType<typeof getDocumentProxy>>;
type OutlineEntry = { title: string; dest: string | unknown[] | null; items: OutlineEntry[] };

// Any encryption dictionary, owner-password-only included, is publisher protection (ADR 0008).
export function isEncrypted(data: Uint8Array): boolean {
  return /\/Encrypt\s*(\d+\s+\d+\s+R|<<)/.test(Buffer.from(data).toString("latin1"));
}

/** Drops lines that repeat at the top or bottom of most pages (running heads, page numbers). */
export function stripRunningLines(pages: string[]): string[] {
  const edges = (page: string) => {
    const lines = page.split("\n").map((l) => l.trim()).filter(Boolean);
    return [...lines.slice(0, 2), ...lines.slice(-2)];
  };
  const normalize = (line: string) => line.replace(/\d+/g, "#");
  const counts = new Map<string, number>();
  for (const page of pages) {
    for (const key of new Set(edges(page).map(normalize))) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const threshold = Math.max(3, pages.length * 0.5);
  return pages.map((page) =>
    page
      .split("\n")
      .filter((line) => {
        const t = line.trim();
        return !/^\d+$/.test(t) && (counts.get(normalize(t)) ?? 0) < threshold;
      })
      .join("\n")
      .trim(),
  );
}

async function outlineStarts(pdf: PdfDocument): Promise<{ title: string; page: number }[]> {
  let entries = ((await pdf.getOutline()) ?? []) as OutlineEntry[];
  // A single top-level entry is usually the book title; its children are the chapters.
  if (entries.length === 1 && entries[0].items.length > 1) entries = entries[0].items;
  const starts: { title: string; page: number }[] = [];
  for (const entry of entries) {
    try {
      const dest = typeof entry.dest === "string" ? await pdf.getDestination(entry.dest) : entry.dest;
      const ref = dest?.[0];
      if (!ref) continue;
      const page = typeof ref === "number" ? ref : await pdf.getPageIndex(ref as Parameters<PdfDocument["getPageIndex"]>[0]);
      starts.push({ title: entry.title.trim() || `Chapter ${starts.length + 1}`, page });
    } catch {
      // Broken bookmarks are common; the remaining ones still give usable chapters.
    }
  }
  return starts.sort((a, b) => a.page - b.page).filter((s, i, all) => i === 0 || s.page !== all[i - 1].page);
}

export function chaptersBySize(pages: string[]): ExtractedChapter[] {
  const chapters: ExtractedChapter[] = [];
  let buffer: string[] = [];
  let size = 0;
  for (const page of pages) {
    buffer.push(page);
    size += page.length;
    if (size >= TARGET_CHAPTER_CHARS) {
      chapters.push({ title: `Part ${chapters.length + 1}`, text: buffer.join("\n\n") });
      buffer = [];
      size = 0;
    }
  }
  if (buffer.length) chapters.push({ title: `Part ${chapters.length + 1}`, text: buffer.join("\n\n") });
  return chapters;
}

export async function extractPdf(data: Uint8Array): Promise<ExtractedBook> {
  if (isEncrypted(data)) {
    throw new RejectedFileError("This PDF is encrypted or restricted. librocast only accepts unprotected files.");
  }
  // pdf.js takes ownership of the buffer it is given, so it gets a copy.
  const pdf = await getDocumentProxy(new Uint8Array(data));
  const { info } = await getMeta(pdf);
  if (info.EncryptFilterName) {
    throw new RejectedFileError("This PDF is encrypted or restricted. librocast only accepts unprotected files.");
  }
  const { text } = await extractText(pdf, { mergePages: false });
  const totalChars = text.reduce((sum, page) => sum + page.trim().length, 0);
  if (totalChars < Math.max(1, text.length) * MIN_CHARS_PER_PAGE) {
    throw new RejectedFileError("This PDF has little or no selectable text (it may be scanned). OCR is not supported.");
  }
  const pages = stripRunningLines(text);

  const starts = await outlineStarts(pdf);
  let chapters: ExtractedChapter[];
  if (starts.length >= 2) {
    chapters = [];
    const front = pages.slice(0, starts[0].page).join("\n\n").trim();
    if (front) chapters.push({ title: "Front matter", text: front });
    starts.forEach((start, i) => {
      const end = starts[i + 1]?.page ?? pages.length;
      chapters.push({ title: start.title, text: pages.slice(start.page, end).join("\n\n").trim() });
    });
  } else {
    chapters = chaptersBySize(pages);
  }

  const str = (v: string | null | undefined) => v?.trim() || null;
  return {
    title: str(info.Title) ?? "Untitled",
    author: str(info.Author),
    language: str(info.Language),
    cover: null,
    chapters: mergeShortChapters(chapters.filter((c) => c.text)),
  };
}
