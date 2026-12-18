import { and, asc, eq } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { books, chapters } from "@/lib/db/schema";
import { env } from "@/lib/env";
import { enqueueGenerate } from "@/lib/jobs/queue";
import { estimateChapter } from "@/lib/pipeline/estimate";
import { queueChapters, queueNewVersion } from "@/lib/pipeline/jobs";
import { parseStyle } from "@/lib/providers/llm";
import { defaultVoiceProfile } from "@/lib/voices";

export async function listBooks(userId: string) {
  return getDb()
    .select({ id: books.id, title: books.title, author: books.author, language: books.language, status: books.status })
    .from(books)
    .where(eq(books.userId, userId))
    .orderBy(asc(books.createdAt));
}

async function ownBook(userId: string, bookId: string) {
  if (!/^[0-9a-f-]{36}$/.test(bookId)) return null;
  const [book] = await getDb()
    .select()
    .from(books)
    .where(and(eq(books.id, bookId), eq(books.userId, userId)));
  return book ?? null;
}

/** Chapters with the same cost estimate the book page shows. */
export async function bookChapters(userId: string, bookId: string) {
  const book = await ownBook(userId, bookId);
  if (!book) return null;
  const { LLM_MODEL, ELEVENLABS_USD_PER_1K_CREDITS } = env();
  const maxSfx = book.sfxEnabled ? parseStyle(book.style)?.max_sound_effects : 0;
  const rows = await getDb().select().from(chapters).where(eq(chapters.bookId, book.id)).orderBy(asc(chapters.index));
  return {
    book: { id: book.id, title: book.title, author: book.author, language: book.language, status: book.status },
    chapters: rows.map((c) => ({
      id: c.id,
      index: c.index,
      title: c.title,
      status: c.status,
      error: c.error,
      published: c.feedEpisodeId !== null,
      skipped: c.skipped,
      usd: Math.round(estimateChapter(c.charCount, LLM_MODEL, ELEVENLABS_USD_PER_1K_CREDITS, maxSfx).usd * 100) / 100,
    })),
  };
}

export type GenerateResult =
  | { ok: true; queued: { index: number; title: string; usd: number }[]; usd: number }
  | { ok: false; status: number; error: string };

/**
 * Queues chapters by their index in the book. "generate" takes chapters never made or failed;
 * "new-version" takes published ones. maxUsd caps the estimate, so a mistaken call cannot
 * spend more than the caller agreed to.
 */
export async function generateChapters(
  userId: string,
  bookId: string,
  indexes: number[],
  mode: "generate" | "new-version",
  maxUsd: number,
): Promise<GenerateResult> {
  const listing = await bookChapters(userId, bookId);
  if (!listing) return { ok: false, status: 404, error: "Book not found" };
  const wanted = listing.chapters.filter((c) => indexes.includes(c.index));
  const missing = indexes.filter((i) => !wanted.some((c) => c.index === i));
  if (missing.length) return { ok: false, status: 400, error: `No chapter with index ${missing.join(", ")}` };
  const allowed = mode === "generate" ? ["extracted", "failed"] : ["published"];
  const wrong = wanted.filter((c) => !allowed.includes(c.status));
  if (wrong.length) {
    const list = wrong.map((c) => `${c.index} (${c.status})`).join(", ");
    return { ok: false, status: 409, error: `Not ${mode === "generate" ? "generatable" : "published"}: ${list}` };
  }
  const usd = Math.round(wanted.reduce((sum, c) => sum + c.usd, 0) * 100) / 100;
  if (usd > maxUsd) return { ok: false, status: 402, error: `Estimated $${usd.toFixed(2)} is above maxUsd $${maxUsd.toFixed(2)}` };

  const profile = await defaultVoiceProfile();
  const ids =
    mode === "generate"
      ? await queueChapters(listing.book.id, wanted.map((c) => c.id), profile.id)
      : (await Promise.all(wanted.map((c) => queueNewVersion(listing.book.id, c.id, profile.id)))).flat();
  await enqueueGenerate(ids);
  const queued = wanted.filter((c) => ids.includes(c.id));
  return { ok: true, queued: queued.map(({ index, title, usd }) => ({ index, title, usd })), usd };
}
