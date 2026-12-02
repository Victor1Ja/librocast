import { describe, expect, it } from "vitest";
import { extractEpub } from "@/lib/pipeline/epub";
import { chaptersBySize, extractPdf, isEncrypted, stripRunningLines } from "@/lib/pipeline/pdf";
import { detectFormat, mergeShortChapters, RejectedFileError } from "@/lib/pipeline/types";
import { longLine, makeEpub, makePdf } from "./fixtures";

describe("EPUB", () => {
  it("extracts metadata, cover and TOC-titled chapters", () => {
    const book = extractEpub(makeEpub());
    expect(book.title).toBe("Test & Book");
    expect(book.author).toBe("Ada Writer");
    expect(book.language).toBe("es");
    expect(book.cover?.contentType).toBe("image/jpeg");
    expect(book.chapters.map((c) => c.title)).toEqual(["The First Chapter", "Second"]);
    // The copyright page is folded in and the untitled split file continues chapter one.
    expect(book.chapters[0].text).toContain("Copyright 2026");
    expect(book.chapters[0].text).toContain("beta");
    expect(book.chapters[1].text).toContain("gamma");
  });

  it.each([
    ["META-INF/rights.xml", "<rights/>"],
    ["META-INF/license.lcpl", "{}"],
  ])("rejects DRM marker %s", (file, content) => {
    expect(() => extractEpub(makeEpub({ [file]: content }))).toThrow(RejectedFileError);
  });

  const encryption = (algorithm: string) =>
    `<encryption xmlns="urn:oasis:names:tc:opendocument:xmlns:container" xmlns:enc="http://www.w3.org/2001/04/xmlenc#"><enc:EncryptedData><enc:EncryptionMethod Algorithm="${algorithm}"/></enc:EncryptedData></encryption>`;

  it("accepts font obfuscation", () => {
    const epub = makeEpub({ "META-INF/encryption.xml": encryption("http://www.idpf.org/2008/embedding") });
    expect(extractEpub(epub).chapters.length).toBe(2);
  });

  it("rejects real encryption", () => {
    const epub = makeEpub({ "META-INF/encryption.xml": encryption("http://www.w3.org/2001/04/xmlenc#aes128-cbc") });
    expect(() => extractEpub(epub)).toThrow(/DRM/);
  });

  it("rejects path traversal", () => {
    expect(() => extractEpub(makeEpub({ "../evil.txt": "x" }))).toThrow(RejectedFileError);
  });
});

describe("PDF", () => {
  const page = (word: string, n: number) => `Running Head\n${longLine(word, 1200)}\n${n}`;

  it("uses bookmarks for chapters and strips running heads", async () => {
    const pages = [page("intro", 1), page("alpha", 2), page("alpha", 3), page("beta", 4), page("beta", 5)];
    const book = await extractPdf(
      makePdf(pages, [
        { title: "Chapter One", page: 1 },
        { title: "Chapter Two", page: 3 },
      ]),
    );
    expect(book.title).toBe("Paper Title");
    expect(book.author).toBe("Bo Author");
    expect(book.chapters.map((c) => c.title)).toEqual(["Chapter One", "Chapter Two"]);
    expect(book.chapters[0].text).toContain("intro");
    expect(book.chapters[1].text).toContain("beta");
    expect(book.chapters[1].text).not.toContain("Running Head");
  });

  it("falls back to size-based parts without bookmarks", async () => {
    const book = await extractPdf(makePdf(Array.from({ length: 6 }, (_, i) => page("word", i))));
    expect(book.chapters[0].title).toBe("Part 1");
  });

  it("rejects encrypted and text-less PDFs", async () => {
    const encrypted = Buffer.concat([Buffer.from(makePdf(["x"])), Buffer.from("trailer << /Encrypt 9 0 R >>")]);
    expect(isEncrypted(new Uint8Array(encrypted))).toBe(true);
    await expect(extractPdf(new Uint8Array(encrypted))).rejects.toThrow(/encrypted/);
    await expect(extractPdf(makePdf(["", ""]))).rejects.toThrow(/scanned/);
  });

  it("splits by size and strips page numbers", () => {
    expect(chaptersBySize(Array.from({ length: 4 }, () => "x".repeat(20_000))).length).toBe(2);
    const stripped = stripRunningLines(["Head\nbody one\n1", "Head\nbody two\n2", "Head\nbody three\n3"]);
    expect(stripped).toEqual(["body one", "body two", "body three"]);
  });
});

describe("format detection and merging", () => {
  it("detects by magic bytes", () => {
    expect(detectFormat(makeEpub())).toBe("epub");
    expect(detectFormat(makePdf(["hello"]))).toBe("pdf");
    expect(() => detectFormat(new TextEncoder().encode("hello"))).toThrow(RejectedFileError);
  });

  it("folds short chapters into the next one", () => {
    const merged = mergeShortChapters([
      { title: "Dedication", text: "short" },
      { title: "One", text: "a".repeat(2000) },
      { title: "Afterword", text: "tiny" },
    ]);
    expect(merged.map((c) => c.title)).toEqual(["One"]);
    expect(merged[0].text.startsWith("short")).toBe(true);
    expect(merged[0].text.endsWith("tiny")).toBe(true);
  });
});
