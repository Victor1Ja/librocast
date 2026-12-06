import { describe, expect, it } from "vitest";
import { hashPassword, hashSecret, verifyPassword } from "@/lib/auth/crypto";
import { parseBasicAuth } from "@/lib/auth/feed";
import { decodeSession, encodeSession } from "@/lib/auth/session";
import { renderFeed } from "@/lib/feed/rss";
import { estimateBookSetup, estimateChapter, targetDialogueChars } from "@/lib/pipeline/estimate";
import { slugify } from "@/lib/pipeline/jobs";
import { splitSections } from "@/lib/providers/llm";
import { blockKey, MAX_BLOCK_CHARS, toBlocks } from "@/lib/providers/tts";
import { keys } from "@/lib/storage/keys";

describe("auth", () => {
  it("hashes and verifies passwords", async () => {
    const stored = await hashPassword("correct horse");
    expect(await verifyPassword("correct horse", stored)).toBe(true);
    expect(await verifyPassword("wrong", stored)).toBe(false);
  });

  it("signs sessions and rejects tampering and expiry", () => {
    const secret = "s".repeat(40);
    const token = encodeSession("user-1", Date.now() + 1000, secret);
    expect(decodeSession(token, secret)).toBe("user-1");
    expect(decodeSession(token, "x".repeat(40))).toBeNull();
    expect(decodeSession(`${token}x`, secret)).toBeNull();
    expect(decodeSession(encodeSession("user-1", Date.now() - 1, secret), secret)).toBeNull();
  });

  it("parses Basic auth with colons in the secret", () => {
    const header = `Basic ${Buffer.from("lc-abc:se:cret").toString("base64")}`;
    expect(parseBasicAuth(header)).toEqual({ username: "lc-abc", secret: "se:cret" });
    expect(parseBasicAuth("Bearer x")).toBeNull();
    expect(hashSecret("a")).toHaveLength(64);
  });
});

describe("feed", () => {
  it("escapes, blocks directories and labels AI audio", () => {
    const xml = renderFeed(
      { title: "Tom & Jerry <3", author: null, language: "es", coverUrl: null, feedUrl: "https://x/feeds/a.xml" },
      [
        {
          id: "e1",
          index: 1,
          title: "Uno",
          audioUrl: "https://x/audio/e1.mp3",
          bytes: 10,
          durationS: 3725,
          publishedAt: new Date(0),
          description: "Show notes & more",
        },
      ],
    );
    expect(xml).toContain("<title>Tom &amp; Jerry &lt;3</title>");
    expect(xml).toContain("<itunes:block>Yes</itunes:block>");
    expect(xml).toContain("AI-generated");
    expect(xml).toContain("Show notes &amp; more");
    expect(xml).toContain("<itunes:duration>01:02:05</itunes:duration>");
    expect(xml).toContain('length="10" type="audio/mpeg"');
  });
});

describe("generation helpers", () => {
  it("keeps every TTS block under the limit and preserves text", () => {
    const lines = [
      { text: "Hola. ".repeat(500), voiceId: "a" },
      { text: "Short reply.", voiceId: "b" },
    ];
    const blocks = toBlocks(lines);
    for (const block of blocks) {
      expect(block.reduce((n, l) => n + l.text.length, 0)).toBeLessThanOrEqual(MAX_BLOCK_CHARS);
    }
    expect(blocks.flat().at(-1)).toEqual({ text: "Short reply.", voiceId: "b" });
    expect(blockKey(blocks[0], "m", "es")).not.toBe(blockKey(blocks[0], "m", "en"));
  });

  it("splits long chapters at paragraph breaks", () => {
    const text = Array.from({ length: 10 }, (_, i) => `${i}`.repeat(30_000)).join("\n\n");
    const sections = splitSections(text, 120_000);
    expect(sections.length).toBeGreaterThan(1);
    expect(sections.join("").replace(/\s/g, "")).toBe(text.replace(/\s/g, ""));
  });

  it("estimates within sensible bounds", () => {
    expect(targetDialogueChars(1000)).toBe(3000);
    expect(targetDialogueChars(1_000_000)).toBe(14_000);
    const e = estimateChapter(30_000, "claude-sonnet-5-5", 0.2);
    expect(e.usd).toBeGreaterThan(0.5);
    expect(e.usd).toBeLessThan(5);
    // 4 effects x 3 s x 40 credits at $0.20 per 1,000 credits.
    expect(e.sfxUsd).toBeCloseTo(0.096, 3);
    expect(estimateChapter(30_000, "claude-sonnet-5-5", 0.2, 0).sfxUsd).toBe(0);
    expect(e.usd).toBeCloseTo(e.llmUsd + e.voiceUsd + e.sfxUsd + e.quizUsd, 6);
    expect(e.quizUsd).toBeGreaterThan(0);
  });

  it("charges the theme and style analysis once per book", () => {
    const first = estimateBookSetup("claude-sonnet-5-5", 0.2, { style: false, theme: false });
    // 90 s of music at about 900 credits per minute.
    expect(first.themeUsd).toBeCloseTo(0.27, 2);
    expect(first.styleUsd).toBeGreaterThan(0);
    expect(estimateBookSetup("claude-sonnet-5-5", 0.2, { style: true, theme: true }).usd).toBe(0);
  });

  it("slugifies accents and symbols", () => {
    expect(slugify("Cien años de soledad!")).toBe("cien-anos-de-soledad");
  });
});

describe("episode versions", () => {
  it("keeps version 1 at the original keys and gives later versions their own", () => {
    expect(keys.episode("b", 3, 1)).toBe("books/b/episodes/3.mp3");
    expect(keys.episode("b", 3, 2)).toBe("books/b/episodes/3.v2.mp3");
    expect(keys.script("b", 3, "2", 1)).toBe("books/b/chapters/3/script.v2.json");
    expect(keys.script("b", 3, "2", 2)).toBe("books/b/chapters/3/script.v2.e2.json");
  });
});

describe("quiz", () => {
  it("sizes the bank to the chapter", async () => {
    const { quizSize } = await import("@/lib/providers/llm");
    expect(quizSize(1_000).items).toBe(3);
    expect(quizSize(12_500).items).toBe(5);
    expect(quizSize(200_000).items).toBe(8);
  });
});

describe("voice block joins", () => {
  it("passes up to 100 characters of the neighbouring blocks and keeps old cache keys", async () => {
    const { blockContext } = await import("@/lib/providers/tts");
    const a = [{ text: "x".repeat(150) + "END", voiceId: "a" }];
    const b = [{ text: "middle", voiceId: "b" }];
    const c = [{ text: "START" + "y".repeat(150), voiceId: "a" }];
    const ctx = blockContext([a, b, c], 1, 0.4);
    expect(ctx.previousText?.endsWith("END")).toBe(true);
    expect(ctx.previousText?.length).toBeLessThanOrEqual(100);
    expect(ctx.futureText?.startsWith("START")).toBe(true);
    expect(ctx.stability).toBe(0.4);
    expect(blockContext([b], 0)).toEqual({});
    expect(blockKey(b, "m", "es")).toBe(blockKey(b, "m", "es", {}));
    expect(blockKey(b, "m", "es")).not.toBe(blockKey(b, "m", "es", ctx));
  });
});

describe("rag chunking", () => {
  it("keeps fragments under the limit, splits long paragraphs and overlaps", async () => {
    const { chunkText } = await import("@/lib/rag/chunk");
    const para = (n: number, word: string) => Array.from({ length: n }, (_, i) => `${word}${i}.`).join(" ");
    const text = [para(80, "uno"), para(80, "dos"), para(400, "tres")].join("\n\n");
    const chunks = chunkText(text, 600, 60);
    expect(chunks.length).toBeGreaterThan(3);
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(600 + 60 + 2);
    // Each later fragment begins with the end of the one before.
    const lastWord = chunks[0].trim().split(" ").at(-1) ?? "";
    expect(chunks[1].slice(0, 80)).toContain(lastWord);
    expect(chunkText("corto")).toEqual(["corto"]);
  });
});
