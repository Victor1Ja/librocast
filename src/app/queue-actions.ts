"use server";

import { and, asc, eq, max, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { books, chapters, listeningSettings, queueBooks } from "@/lib/db/schema";
import { enqueueQuizzes, enqueueVoices } from "@/lib/jobs/queue";
import { queueQuizzes } from "@/lib/learning/quiz";
import { setListened } from "@/lib/listening/progress";
import { settingsFor } from "@/lib/schedule/tick";

async function ownBook(bookId: string) {
  const user = await requireUser();
  const [book] = await getDb()
    .select()
    .from(books)
    .where(and(eq(books.id, bookId), eq(books.userId, user.id)));
  if (!book) throw new Error("Book not found");
  return { user, book };
}

export async function addToQueue(form: FormData): Promise<void> {
  const { user, book } = await ownBook(String(form.get("bookId")));
  const db = getDb();
  const [last] = await db.select({ p: max(queueBooks.priority) }).from(queueBooks).where(eq(queueBooks.userId, user.id));
  await db
    .insert(queueBooks)
    .values({ userId: user.id, bookId: book.id, priority: (last?.p ?? -1) + 1 })
    .onConflictDoUpdate({ target: [queueBooks.userId, queueBooks.bookId], set: { active: true } });
  await settingsFor(user.id);
  revalidatePath(`/books/${book.id}`);
  revalidatePath("/queue");
}

export async function removeFromQueue(form: FormData): Promise<void> {
  const { user, book } = await ownBook(String(form.get("bookId")));
  await getDb().delete(queueBooks).where(and(eq(queueBooks.userId, user.id), eq(queueBooks.bookId, book.id)));
  revalidatePath(`/books/${book.id}`);
  revalidatePath("/queue");
}

export async function toggleQueueBook(form: FormData): Promise<void> {
  const { user, book } = await ownBook(String(form.get("bookId")));
  await getDb()
    .update(queueBooks)
    .set({ active: sql`not ${queueBooks.active}` })
    .where(and(eq(queueBooks.userId, user.id), eq(queueBooks.bookId, book.id)));
  revalidatePath("/queue");
}

/** Swaps a book with its neighbour; priorities are renumbered so they stay 0, 1, 2… */
export async function moveInQueue(form: FormData): Promise<void> {
  const { user, book } = await ownBook(String(form.get("bookId")));
  const up = form.get("direction") === "up";
  const db = getDb();
  const rows = await db.select().from(queueBooks).where(eq(queueBooks.userId, user.id)).orderBy(asc(queueBooks.priority));
  const order = rows.map((r) => r.bookId);
  const i = order.indexOf(book.id);
  const j = up ? i - 1 : i + 1;
  if (i < 0 || j < 0 || j >= order.length) return;
  [order[i], order[j]] = [order[j], order[i]];
  for (const [priority, bookId] of order.entries()) {
    await db.update(queueBooks).set({ priority }).where(and(eq(queueBooks.userId, user.id), eq(queueBooks.bookId, bookId)));
  }
  revalidatePath("/queue");
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export async function saveListening(form: FormData): Promise<void> {
  const user = await requireUser();
  await settingsFor(user.id);
  const zone = String(form.get("timeZone") ?? "UTC");
  const validZone = Intl.supportedValuesOf("timeZone").includes(zone) || zone === "UTC";
  const int = (name: string, min: number, maxValue: number, fallback: number) => {
    const n = Number(form.get(name));
    return Number.isFinite(n) ? Math.min(maxValue, Math.max(min, Math.round(n))) : fallback;
  };
  const releaseTime = String(form.get("releaseTime") ?? "07:00");
  await getDb()
    .update(listeningSettings)
    .set({
      mode: form.get("mode") === "librocast" ? "librocast" : "generic",
      timeZone: validZone ? zone : "UTC",
      monthlyBudgetUsd: String(Math.min(10_000, Math.max(0, Number(form.get("monthlyBudgetUsd")) || 0))),
      releaseTime: TIME.test(releaseTime) ? releaseTime : "07:00",
      releaseDays: form
        .getAll("releaseDay")
        .map(Number)
        .filter((d) => d >= 0 && d <= 6),
      episodesPerRelease: int("episodesPerRelease", 1, 10, 2),
      waitingCap: int("waitingCap", 1, 50, 6),
      paused: form.get("paused") === "on",
      updatedAt: new Date(),
    })
    .where(eq(listeningSettings.userId, user.id));
  revalidatePath("/queue");
}

export async function markListened(episodeId: string, listened: boolean, form: FormData): Promise<void> {
  const user = await requireUser();
  await setListened(user.id, episodeId, listened);
  revalidatePath(`/books/${String(form.get("bookId"))}`);
}

export async function toggleSkip(chapterId: string, form: FormData): Promise<void> {
  const { book } = await ownBook(String(form.get("bookId")));
  await getDb()
    .update(chapters)
    .set({ skipped: sql`not ${chapters.skipped}` })
    .where(and(eq(chapters.id, chapterId), eq(chapters.bookId, book.id)));
  revalidatePath(`/books/${book.id}`);
}

export async function setBookAudio(form: FormData): Promise<void> {
  const { book } = await ownBook(String(form.get("bookId")));
  await getDb()
    .update(books)
    .set({ musicEnabled: form.get("music") === "on", sfxEnabled: form.get("sfx") === "on" })
    .where(eq(books.id, book.id));
  revalidatePath(`/books/${book.id}`);
}

/** Asks the worker to design voices for this book from its style (ElevenLabs Voice Design). */
export async function designVoices(form: FormData): Promise<void> {
  const { book } = await ownBook(String(form.get("bookId")));
  // A fresh design replaces both voices; the job keeps whichever already exist.
  await getDb().update(books).set({ hostAVoice: null, hostBVoice: null }).where(eq(books.id, book.id));
  await enqueueVoices(book.id);
  revalidatePath(`/books/${book.id}`);
}

/** Back to the hosts in Settings; the designed voices stay in the ElevenLabs account. */
export async function resetVoices(form: FormData): Promise<void> {
  const { book } = await ownBook(String(form.get("bookId")));
  await getDb().update(books).set({ hostAVoice: null, hostBVoice: null }).where(eq(books.id, book.id));
  revalidatePath(`/books/${book.id}`);
}

/** Review questions for chapters that already have an episode but no quiz yet (or a failed one). */
export async function makeQuizzes(form: FormData): Promise<void> {
  const { book } = await ownBook(String(form.get("bookId")));
  await enqueueQuizzes(await queueQuizzes(book.id));
  revalidatePath(`/books/${book.id}`);
}

export async function retryQuiz(chapterId: string, form: FormData): Promise<void> {
  const { book } = await ownBook(String(form.get("bookId")));
  await enqueueQuizzes(await queueQuizzes(book.id, [chapterId]));
  revalidatePath(`/books/${book.id}`);
}
