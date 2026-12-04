"use server";

import { and, eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { ensureAdmin } from "@/lib/auth/bootstrap";
import { hashPassword, randomToken, verifyPassword } from "@/lib/auth/crypto";
import { createFeedCredential } from "@/lib/auth/feed";
import { clientIp, isRateLimited, recordFailure } from "@/lib/auth/rate-limit";
import { endSession, requireUser, startSession } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { books, chapters, feedCredentials, users, voiceProfiles } from "@/lib/db/schema";
import { enqueueGenerate } from "@/lib/jobs/queue";
import { queueChapters, queueNewVersion, setFeedEpisode } from "@/lib/pipeline/jobs";
import { keys } from "@/lib/storage/keys";
import { deletePrefix } from "@/lib/storage/s3";
import { defaultVoiceProfile } from "@/lib/voices";

export type FormState = { error?: string; ok?: string; secret?: { label: string; username: string; password: string } };

// Unknown usernames still pay for one scrypt, so response time does not reveal which exist.
let dummyHash: Promise<string> | undefined;

export async function login(_prev: FormState, form: FormData): Promise<FormState> {
  const ip = clientIp(await headers());
  if (await isRateLimited(ip)) return { error: "Too many failed attempts. Try again in 15 minutes." };
  await ensureAdmin();
  const username = String(form.get("username") ?? "");
  const password = String(form.get("password") ?? "");
  const [user] = await getDb().select().from(users).where(eq(users.username, username));
  dummyHash ??= hashPassword(randomToken(16));
  const valid = await verifyPassword(password, user?.passwordHash ?? (await dummyHash));
  if (!user || !valid) {
    await recordFailure(ip);
    return { error: "Incorrect username or password." };
  }
  await startSession(user.id);
  redirect("/");
}

export async function logout(): Promise<void> {
  await endSession();
  redirect("/login");
}

async function ownBook(bookId: string) {
  const user = await requireUser();
  const [book] = await getDb()
    .select()
    .from(books)
    .where(and(eq(books.id, bookId), eq(books.userId, user.id)));
  if (!book) throw new Error("Book not found");
  return book;
}

export async function generateEpisodes(form: FormData): Promise<void> {
  const book = await ownBook(String(form.get("bookId")));
  const chapterIds = form.getAll("chapter").map(String);
  const profile = await defaultVoiceProfile();
  const queued = await queueChapters(book.id, chapterIds, profile.id);
  await enqueueGenerate(queued);
  revalidatePath(`/books/${book.id}`);
}

export async function retryChapter(form: FormData): Promise<void> {
  const book = await ownBook(String(form.get("bookId")));
  const profile = await defaultVoiceProfile();
  const queued = await queueChapters(book.id, [String(form.get("chapterId"))], book.voiceProfileId ?? profile.id);
  await enqueueGenerate(queued);
  revalidatePath(`/books/${book.id}`);
}

export async function newVersion(form: FormData): Promise<void> {
  const book = await ownBook(String(form.get("bookId")));
  const profile = await defaultVoiceProfile();
  const queued = await queueNewVersion(book.id, String(form.get("chapterId")), profile.id);
  await enqueueGenerate(queued);
  revalidatePath(`/books/${book.id}`);
}

export async function chooseFeedVersion(form: FormData): Promise<void> {
  const book = await ownBook(String(form.get("bookId")));
  // The button sits inside the chapter table's form, so one value carries both ids.
  const [chapterId, episodeId] = String(form.get("feedChoice")).split(":");
  await setFeedEpisode(book.id, chapterId, episodeId);
  revalidatePath(`/books/${book.id}`);
}

export async function deleteBook(form: FormData): Promise<void> {
  const book = await ownBook(String(form.get("bookId")));
  const db = getDb();
  const busy = await db
    .select({ id: chapters.id })
    .from(chapters)
    .where(and(eq(chapters.bookId, book.id), inArray(chapters.status, ["queued", "scripting", "synthesizing", "assembling"])));
  if (busy.length) throw new Error("Wait until the running episodes finish before deleting this book.");
  await deletePrefix(keys.bookPrefix(book.id));
  await db.delete(books).where(eq(books.id, book.id));
  revalidatePath("/");
  redirect("/");
}

export async function addDevice(_prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const label = String(form.get("label") ?? "").trim().slice(0, 60);
  if (!label) return { error: "Give the device a name, for example “iPhone”." };
  const { username, secret } = await createFeedCredential(user.id, label);
  revalidatePath("/settings");
  return { secret: { label, username, password: secret } };
}

export async function revokeDevice(form: FormData): Promise<void> {
  const user = await requireUser();
  await getDb()
    .update(feedCredentials)
    .set({ revokedAt: new Date() })
    .where(and(eq(feedCredentials.id, String(form.get("id"))), eq(feedCredentials.userId, user.id)));
  revalidatePath("/settings");
}

export async function saveHosts(_prev: FormState, form: FormData): Promise<FormState> {
  await requireUser();
  const value = (name: string) => String(form.get(name) ?? "").trim();
  const fields = {
    hostAName: value("hostAName"),
    hostAVoice: value("hostAVoice"),
    hostBName: value("hostBName"),
    hostBVoice: value("hostBVoice"),
  };
  if (Object.values(fields).some((v) => !v)) return { error: "All four fields are required." };
  const profile = await defaultVoiceProfile();
  await getDb().update(voiceProfiles).set(fields).where(eq(voiceProfiles.id, profile.id));
  revalidatePath("/settings");
  return { ok: "Saved. New episodes will use these hosts." };
}
