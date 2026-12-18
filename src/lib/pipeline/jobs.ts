import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { books, chapters, costLedger, episodes, voiceProfiles } from "@/lib/db/schema";
import { env } from "@/lib/env";
import { analyzeStyle, type BookStyle, type DialogueLine, parseStyle, PROMPT_VERSION, writeDialogue } from "@/lib/providers/llm";
import { composeTheme, sfxKey, synthesizeSfx } from "@/lib/providers/sound";
import { designVoice } from "@/lib/providers/voice-design";
import { blockContext, blockKey, hasSpokenText, synthesizeBlock, toBlocks, type VoicedLine } from "@/lib/providers/tts";
import { keys } from "@/lib/storage/keys";
import { exists, getBytes, getText, putObject } from "@/lib/storage/s3";
import { defaultVoiceProfile, languageName } from "@/lib/voices";
import { assembleEpisode } from "./assemble";
import { extractEpub } from "./epub";
import {
  CREDITS,
  creditsUsd,
  estimateBookSetup,
  llmUsd,
  MAX_SFX_PER_EPISODE,
  SFX_SECONDS,
  targetDialogueChars,
  THEME_SECONDS,
} from "./estimate";
import { extractPdf } from "./pdf";
import { detectFormat, RejectedFileError } from "./types";

export function slugify(text: string): string {
  return (
    text
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "book"
  );
}

const IMAGE_EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png" };

export async function ingestBook(bookId: string): Promise<void> {
  const db = getDb();
  const [book] = await db.select().from(books).where(eq(books.id, bookId));
  if (!book) return;
  const source = await getBytes(keys.source(bookId));
  if (!source) throw new Error(`Source file missing for book ${bookId}`);

  let extracted;
  let format;
  try {
    format = detectFormat(source);
    extracted = format === "epub" ? extractEpub(source) : await extractPdf(source);
  } catch (error) {
    if (!(error instanceof RejectedFileError)) throw error;
    await db.update(books).set({ status: "rejected", statusDetail: error.message }).where(eq(books.id, bookId));
    return;
  }

  let coverKey: string | null = null;
  const ext = extracted.cover ? IMAGE_EXT[extracted.cover.contentType] : undefined;
  if (extracted.cover && ext) {
    coverKey = keys.cover(bookId, ext);
    await putObject(coverKey, extracted.cover.data, extracted.cover.contentType);
  }

  const rows: (typeof chapters.$inferInsert)[] = [];
  for (const [index, chapter] of extracted.chapters.entries()) {
    const textKey = keys.chapterText(bookId, index + 1);
    await putObject(textKey, chapter.text, "text/plain; charset=utf-8");
    rows.push({ bookId, index: index + 1, title: chapter.title, textKey, charCount: chapter.text.length });
  }

  await db.transaction(async (tx) => {
    // A retried ingest replaces what an earlier attempt wrote.
    await tx.delete(chapters).where(eq(chapters.bookId, bookId));
    await tx.insert(chapters).values(rows);
    await tx
      .update(books)
      .set({
        title: extracted.title,
        author: extracted.author,
        language: extracted.language,
        format,
        coverKey,
        slug: `${slugify(extracted.title)}-${bookId.slice(0, 6)}`,
        status: "awaiting_approval",
        statusDetail: null,
      })
      .where(eq(books.id, bookId));
  });
}

async function setChapter(chapterId: string, values: Partial<typeof chapters.$inferInsert>) {
  await getDb().update(chapters).set(values).where(eq(chapters.id, chapterId));
}

const IN_PROGRESS = ["queued", "scripting", "synthesizing", "assembling"] as const;

export async function refreshBookStatus(bookId: string): Promise<void> {
  const db = getDb();
  const rows = await db.select({ status: chapters.status }).from(chapters).where(eq(chapters.bookId, bookId));
  const statuses = rows.map((r) => r.status);
  const status = statuses.some((s) => (IN_PROGRESS as readonly string[]).includes(s))
    ? "processing"
    : statuses.includes("published")
      ? "published"
      : statuses.includes("failed")
        ? "failed"
        : "awaiting_approval";
  await db.update(books).set({ status }).where(eq(books.id, bookId));
}

const STYLE_EXCERPTS = 5;
const STYLE_EXCERPT_CHARS = 6000;

/** Reads excerpts spread across the book once and stores how it tells its story. */
async function ensureBookStyle(book: typeof books.$inferSelect): Promise<BookStyle> {
  const known = parseStyle(book.style);
  if (known) return known;

  const db = getDb();
  const all = await db.select().from(chapters).where(eq(chapters.bookId, book.id)).orderBy(asc(chapters.index));
  const step = Math.max(1, Math.floor(all.length / STYLE_EXCERPTS));
  const picked = all.filter((_, i) => i % step === 0).slice(0, STYLE_EXCERPTS);
  const excerpts = [];
  for (const chapter of picked) {
    const text = await getText(chapter.textKey);
    if (text) excerpts.push({ chapterTitle: chapter.title, text: text.slice(0, STYLE_EXCERPT_CHARS) });
  }
  const { style, usage } = await analyzeStyle({
    bookTitle: book.title,
    bookAuthor: book.author,
    language: languageName(book.language),
    excerpts,
  });
  const { LLM_MODEL } = env();
  await db.update(books).set({ style }).where(eq(books.id, book.id));
  await db.insert(costLedger).values({
    bookId: book.id,
    provider: "anthropic",
    unit: "tokens",
    amount: usage.inputTokens + usage.outputTokens,
    estimatedUsd: llmUsd(LLM_MODEL, usage.inputTokens, usage.outputTokens).toFixed(4),
  });
  return style;
}

/**
 * Designs the two host voices for a book from its style and keeps them for its next episodes.
 * Styles analysed before voice briefs existed are analysed again first.
 */
export async function designBookVoices(bookId: string): Promise<void> {
  const db = getDb();
  const [book] = await db.select().from(books).where(eq(books.id, bookId));
  if (!book) return;
  let style = parseStyle(book.style);
  if (!style?.host_voices) {
    await db.update(books).set({ style: null }).where(eq(books.id, book.id));
    style = await ensureBookStyle({ ...book, style: null });
  }
  const briefs = style.host_voices;
  if (!briefs) throw new Error("The style analysis did not describe the host voices.");
  // A seed from the book id keeps a retry from designing different voices.
  const seed = parseInt(book.id.replace(/-/g, "").slice(0, 8), 16);
  // Each voice is saved as soon as it exists, so a retry after a restart does not create it twice.
  if (!book.hostAVoice) {
    const hostAVoice = await designVoice(`librocast · ${book.title.slice(0, 40)} · A`, briefs.host_a, seed);
    await db.update(books).set({ hostAVoice }).where(eq(books.id, book.id));
  }
  if (!book.hostBVoice) {
    const hostBVoice = await designVoice(`librocast · ${book.title.slice(0, 40)} · B`, briefs.host_b, seed + 1);
    await db.update(books).set({ hostBVoice }).where(eq(books.id, book.id));
  }
}

/** Composes the book's instrumental theme once; every episode of the book shares it. */
async function ensureBookTheme(book: typeof books.$inferSelect, style: BookStyle): Promise<Uint8Array> {
  const key = keys.theme(book.id);
  const cached = (await exists(key)) ? await getBytes(key) : null;
  if (cached) return cached;
  const theme = await composeTheme(style.music_brief);
  await putObject(key, theme, "audio/mpeg");
  const { ELEVENLABS_USD_PER_1K_CREDITS } = env();
  await getDb()
    .insert(costLedger)
    .values({
      bookId: book.id,
      provider: "elevenlabs-music",
      unit: "seconds",
      amount: THEME_SECONDS,
      estimatedUsd: estimateBookSetup("", ELEVENLABS_USD_PER_1K_CREDITS, { style: true, theme: false }).usd.toFixed(4),
    });
  return theme;
}

interface StoredScript {
  chapter_id: string;
  language: string | null;
  hosts: { host_a: string; host_b: string };
  prompt_version: string;
  style?: BookStyle;
  show_notes?: string;
  lines: DialogueLine[];
}

export async function generateChapter(chapterId: string): Promise<void> {
  const db = getDb();
  const [chapter] = await db.select().from(chapters).where(eq(chapters.id, chapterId));
  if (!chapter || chapter.status === "published") return;
  const [book] = await db.select().from(books).where(eq(books.id, chapter.bookId));
  const [profile] = book.voiceProfileId
    ? await db.select().from(voiceProfiles).where(eq(voiceProfiles.id, book.voiceProfileId))
    : [await defaultVoiceProfile()];
  const { LLM_MODEL, ELEVENLABS_MODEL, ELEVENLABS_USD_PER_1K_CREDITS } = env();

  try {
    await setChapter(chapterId, { status: "scripting", error: null });
    const scriptKey = keys.script(book.id, chapter.index, PROMPT_VERSION, chapter.version);
    const stored = await getText(scriptKey);
    let lines: DialogueLine[];
    let showNotes: string | null = null;
    if (stored) {
      const script = JSON.parse(stored) as StoredScript;
      lines = script.lines;
      showNotes = script.show_notes ?? null;
    } else {
      const text = await getText(chapter.textKey);
      if (!text) throw new Error("Chapter text is missing from storage.");
      const analysed = await ensureBookStyle(book);
      // With effects switched off the script gets no cues at all, not cues that are then dropped.
      const style = analysed && !book.sfxEnabled ? { ...analysed, max_sound_effects: 0 } : analysed;
      const result = await writeDialogue({
        bookTitle: book.title,
        bookAuthor: book.author,
        chapterTitle: chapter.title,
        chapterText: text,
        language: languageName(book.language),
        hostA: profile.hostAName,
        hostB: profile.hostBName,
        // The adaptive queue may ask for a shorter episode, closer to a usual listening session.
        targetChars: chapter.targetChars ?? targetDialogueChars(chapter.charCount),
        style,
      });
      lines = result.lines;
      showNotes = result.showNotes || null;
      const script: StoredScript = {
        chapter_id: chapter.id,
        language: book.language,
        hosts: { host_a: profile.hostAName, host_b: profile.hostBName },
        prompt_version: PROMPT_VERSION,
        style,
        show_notes: result.showNotes,
        lines,
      };
      await putObject(scriptKey, JSON.stringify(script, null, 2), "application/json");
      await db.insert(costLedger).values([
        {
          bookId: book.id,
          chapterId,
          provider: "anthropic",
          unit: "tokens",
          amount: result.usage.inputTokens + result.usage.outputTokens,
          estimatedUsd: llmUsd(LLM_MODEL, result.usage.inputTokens, result.usage.outputTokens).toFixed(4),
        },
      ]);
    }

    await setChapter(chapterId, { status: "synthesizing" });
    // Sound-effect cues split the dialogue, so each run of host lines is voiced on its own.
    const runs: ({ kind: "voice"; lines: VoicedLine[] } | { kind: "sfx"; description: string })[] = [];
    // Read again: the style may have been analysed after `book` was loaded.
    const style = parseStyle((await db.select({ style: books.style }).from(books).where(eq(books.id, book.id)))[0]?.style);
    // The prompt asks for the book's cap; this keeps a model that overshoots from costing more.
    let sfxLeft = book.sfxEnabled ? (style?.max_sound_effects ?? MAX_SFX_PER_EPISODE) : 0;
    for (const l of lines) {
      if (l.speaker === "sfx") {
        if (sfxLeft > 0 && l.text.trim()) runs.push({ kind: "sfx", description: l.text.trim() });
        sfxLeft--;
        continue;
      }
      const last = runs.at(-1);
      if (!hasSpokenText(l.text)) {
        // A tag-only turn still shapes the delivery when it ends the turn before it.
        const previous = last?.kind === "voice" ? last.lines.at(-1) : undefined;
        if (previous && l.text.trim()) previous.text = `${previous.text} ${l.text.trim()}`;
        continue;
      }
      // Voices designed for this book win over the profile's.
      const voiced = {
        text: l.text,
        voiceId: l.speaker === "host_a" ? (book.hostAVoice ?? profile.hostAVoice) : (book.hostBVoice ?? profile.hostBVoice),
      };
      if (last?.kind === "voice") last.lines.push(voiced);
      else runs.push({ kind: "voice", lines: [voiced] });
    }
    const segments: Uint8Array[] = [];
    let paidChars = 0;
    let sfxSeconds = 0;
    for (const run of runs) {
      if (run.kind === "sfx") {
        const key = keys.segment(sfxKey(run.description));
        const cached = (await exists(key)) ? await getBytes(key) : null;
        if (cached) {
          segments.push(cached);
          continue;
        }
        const audio = await synthesizeSfx(run.description);
        await putObject(key, audio, "audio/mpeg");
        segments.push(audio);
        sfxSeconds += SFX_SECONDS;
        continue;
      }
      const blocks = toBlocks(run.lines);
      for (const [i, block] of blocks.entries()) {
        const context = blockContext(blocks, i, style?.voice_stability);
        const key = keys.segment(blockKey(block, ELEVENLABS_MODEL, book.language, context));
        const cached = (await exists(key)) ? await getBytes(key) : null;
        if (cached) {
          segments.push(cached);
          continue;
        }
        const audio = await synthesizeBlock(block, book.language, context);
        await putObject(key, audio, "audio/mpeg");
        segments.push(audio);
        paidChars += block.reduce((n, l) => n + l.text.length, 0);
      }
    }
    if (sfxSeconds > 0) {
      await db.insert(costLedger).values({
        bookId: book.id,
        chapterId,
        provider: "elevenlabs-sfx",
        unit: "seconds",
        amount: sfxSeconds,
        estimatedUsd: creditsUsd(sfxSeconds * CREDITS.perSfxSecond, ELEVENLABS_USD_PER_1K_CREDITS).toFixed(4),
      });
    }
    if (paidChars > 0) {
      await db.insert(costLedger).values({
        bookId: book.id,
        chapterId,
        provider: "elevenlabs",
        unit: "chars",
        amount: paidChars,
        estimatedUsd: creditsUsd(paidChars * CREDITS.perChar, ELEVENLABS_USD_PER_1K_CREDITS).toFixed(4),
      });
    }

    await setChapter(chapterId, { status: "assembling" });
    const coverType = book.coverKey?.endsWith(".png") ? "image/png" : "image/jpeg";
    const coverData = book.coverKey ? await getBytes(book.coverKey) : null;
    const theme = style && book.musicEnabled ? await ensureBookTheme(book, style) : null;
    const episode = await assembleEpisode(
      segments,
      { title: chapter.title, album: book.title, artist: book.author, track: chapter.index },
      coverData ? { data: coverData, contentType: coverType } : null,
      theme,
    );
    const audioKey = keys.episode(book.id, chapter.index, chapter.version);
    await putObject(audioKey, episode.data, "audio/mpeg");

    const values = {
      chapterId,
      version: chapter.version,
      scriptKey,
      audioKey,
      durationS: episode.durationS,
      bytes: episode.data.byteLength,
      promptVersion: PROMPT_VERSION,
      description: showNotes,
      // Scheduled chapters stay hidden until their release; late ones come out as soon as they are ready.
      publishedAt: chapter.releaseAt && chapter.releaseAt > new Date() ? chapter.releaseAt : new Date(),
    };
    const [saved] = await db
      .insert(episodes)
      .values(values)
      .onConflictDoUpdate({ target: [episodes.chapterId, episodes.version], set: values })
      .returning({ id: episodes.id });
    // A new version waits on the book page until the user puts it in the feed.
    await setChapter(chapterId, {
      status: "published",
      error: null,
      ...(chapter.feedEpisodeId ? {} : { feedEpisodeId: saved.id }),
    });
  } catch (error) {
    await setChapter(chapterId, { status: "failed", error: error instanceof Error ? error.message : String(error) });
    throw error;
  } finally {
    await refreshBookStatus(book.id);
  }
}

/** Marks the chosen chapters as queued; the caller enqueues the jobs. */
export async function queueChapters(bookId: string, chapterIds: string[], voiceProfileId: string) {
  const db = getDb();
  const queued = await db
    .update(chapters)
    .set({ status: "queued", error: null })
    .where(
      and(
        eq(chapters.bookId, bookId),
        inArray(chapters.id, chapterIds),
        inArray(chapters.status, ["extracted", "failed"]),
      ),
    )
    .returning({ id: chapters.id });
  await db.update(books).set({ voiceProfileId, status: "processing" }).where(eq(books.id, bookId));
  return queued.map((c) => c.id);
}

/** Queues a fresh script and audio for a published chapter; the feed keeps its current version. */
export async function queueNewVersion(bookId: string, chapterId: string, voiceProfileId: string) {
  const db = getDb();
  const [latest] = await db
    .select({ version: sql<number>`coalesce(max(${episodes.version}), 0)` })
    .from(episodes)
    .where(eq(episodes.chapterId, chapterId));
  const queued = await db
    .update(chapters)
    .set({ status: "queued", error: null, version: Number(latest.version) + 1 })
    .where(and(eq(chapters.bookId, bookId), eq(chapters.id, chapterId), eq(chapters.status, "published")))
    .returning({ id: chapters.id });
  await db.update(books).set({ voiceProfileId, status: "processing" }).where(eq(books.id, bookId));
  return queued.map((c) => c.id);
}

/** Chooses which version of a chapter podcast apps get. */
export async function setFeedEpisode(bookId: string, chapterId: string, episodeId: string): Promise<void> {
  const db = getDb();
  const [episode] = await db
    .select({ id: episodes.id })
    .from(episodes)
    .innerJoin(chapters, eq(episodes.chapterId, chapters.id))
    .where(and(eq(episodes.id, episodeId), eq(chapters.id, chapterId), eq(chapters.bookId, bookId)));
  if (!episode) throw new Error("Episode not found");
  await db.update(chapters).set({ feedEpisodeId: episode.id }).where(eq(chapters.id, chapterId));
}
