export interface ExtractedChapter {
  title: string;
  text: string;
}

export interface ExtractedBook {
  title: string;
  author: string | null;
  language: string | null;
  cover: { data: Uint8Array; contentType: string } | null;
  chapters: ExtractedChapter[];
}

/** A file the user uploaded that librocast must not or cannot process; the message is shown in the UI. */
export class RejectedFileError extends Error {}

export type BookFormat = "epub" | "pdf";

export function detectFormat(data: Uint8Array): BookFormat {
  if (data[0] === 0x50 && data[1] === 0x4b) return "epub";
  if (Buffer.from(data.subarray(0, 1024)).includes("%PDF-")) return "pdf";
  throw new RejectedFileError("Only EPUB and PDF files are supported.");
}

/** Short leftovers (copyright pages, dedications) are folded into a neighbour, not made episodes. */
export const MIN_CHAPTER_CHARS = 1500;

export function mergeShortChapters(chapters: ExtractedChapter[]): ExtractedChapter[] {
  const result: ExtractedChapter[] = [];
  let carry = "";
  for (const chapter of chapters) {
    const text = [carry, chapter.text].filter(Boolean).join("\n\n");
    if (text.length < MIN_CHAPTER_CHARS) {
      carry = text;
      continue;
    }
    result.push({ title: chapter.title, text });
    carry = "";
  }
  if (carry && result.length > 0) {
    const last = result[result.length - 1];
    last.text = `${last.text}\n\n${carry}`;
  } else if (carry) {
    result.push({ title: chapters[0]?.title ?? "Chapter 1", text: carry });
  }
  return result;
}
