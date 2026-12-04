import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lte, max, sql } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import {
  books,
  chapters,
  costLedger,
  episodeProgress,
  episodes,
  listeningEvents,
  listeningSettings,
  queueBooks,
} from "@/lib/db/schema";
import { env } from "@/lib/env";
import { estimateBookSetup, estimateChapter, MAX_SFX_PER_EPISODE, targetDialogueChars } from "@/lib/pipeline/estimate";
import { parseStyle } from "@/lib/providers/llm";
import { defaultVoiceProfile } from "@/lib/voices";
import {
  adaptiveTargetChars,
  bufferTarget,
  buildProfile,
  calendarCount,
  DIALOGUE_CHARS_PER_MINUTE,
  LEAD_MINUTES,
  nextRelease,
  releaseTime,
  roundRobin,
  scoreBooks,
  startOfMonth,
  WAITING_EXPIRY_DAYS,
  withinBudget,
} from "./policy";

const DAY = 86_400_000;
const GENERATING = ["queued", "scripting", "synthesizing", "assembling"] as const;

export type Settings = typeof listeningSettings.$inferSelect;

export async function settingsFor(userId: string): Promise<Settings> {
  const db = getDb();
  await db.insert(listeningSettings).values({ userId }).onConflictDoNothing();
  const [row] = await db.select().from(listeningSettings).where(eq(listeningSettings.userId, userId));
  return row;
}

type Chapter = typeof chapters.$inferSelect;
type Book = typeof books.$inferSelect;
type Planned = { chapter: Chapter; book: Book; releaseAt: Date; targetChars: number | null; usd: number };

/** Chapters still to generate in each active book in rotation, in reading order. */
async function rotation(userId: string) {
  const db = getDb();
  const rows = await db
    .select({ book: books, priority: queueBooks.priority })
    .from(queueBooks)
    .innerJoin(books, eq(books.id, queueBooks.bookId))
    .where(and(eq(queueBooks.userId, userId), eq(queueBooks.active, true)))
    .orderBy(asc(queueBooks.priority));
  if (rows.length === 0) return [];
  const pending = await db
    .select()
    .from(chapters)
    .where(
      and(
        inArray(chapters.bookId, rows.map((r) => r.book.id)),
        inArray(chapters.status, ["extracted", "failed"]),
        eq(chapters.skipped, false),
        isNull(chapters.feedEpisodeId),
      ),
    )
    .orderBy(asc(chapters.index));
  return rows.map((r) => ({ ...r, next: pending.filter((c) => c.bookId === r.book.id) }));
}

function chapterUsd(book: Book, chapter: Chapter, setupCounted: Set<string>): number {
  const { LLM_MODEL, ELEVENLABS_USD_PER_1K_CREDITS } = env();
  const style = book.style ? parseStyle(book.style) : null;
  const maxSfx = book.sfxEnabled ? (style?.max_sound_effects ?? MAX_SFX_PER_EPISODE) : 0;
  let usd = estimateChapter(chapter.charCount, LLM_MODEL, ELEVENLABS_USD_PER_1K_CREDITS, maxSfx).usd;
  if (!setupCounted.has(book.id)) {
    setupCounted.add(book.id);
    usd += estimateBookSetup(LLM_MODEL, ELEVENLABS_USD_PER_1K_CREDITS, { style: Boolean(book.style), theme: !book.musicEnabled }).usd;
  }
  return usd;
}

/** Recorded spend this month plus the estimate of work already queued, in USD. */
async function committedUsd(userId: string, since: Date): Promise<number> {
  const db = getDb();
  const [spent] = await db
    .select({ usd: sql<string>`coalesce(sum(${costLedger.estimatedUsd}), 0)` })
    .from(costLedger)
    .innerJoin(books, eq(books.id, costLedger.bookId))
    .where(and(eq(books.userId, userId), gte(costLedger.createdAt, since)));
  const inFlight = await db
    .select({ chapter: chapters, book: books })
    .from(chapters)
    .innerJoin(books, eq(books.id, chapters.bookId))
    .where(and(eq(books.userId, userId), inArray(chapters.status, [...GENERATING])));
  const counted = new Set<string>();
  const queued = inFlight.reduce((sum, r) => sum + chapterUsd(r.book, r.chapter, counted), 0);
  return Number(spent.usd) + queued;
}

/** Released, unheard episodes of the user's books, with what is left to hear. */
async function unheard(userId: string, now: Date) {
  return getDb()
    .select({
      bookId: books.id,
      publishedAt: episodes.publishedAt,
      leftS: sql<number>`${episodes.durationS} - coalesce(${episodeProgress.positionS}, 0)`,
    })
    .from(chapters)
    .innerJoin(books, eq(books.id, chapters.bookId))
    .innerJoin(episodes, eq(episodes.id, chapters.feedEpisodeId))
    .leftJoin(episodeProgress, and(eq(episodeProgress.episodeId, episodes.id), eq(episodeProgress.userId, userId)))
    .where(and(eq(books.userId, userId), lte(episodes.publishedAt, now), isNull(episodeProgress.completedAt)));
}

/** Chapters with a release date still in the future (generating or generated). */
async function scheduledAhead(userId: string, now: Date) {
  return getDb()
    .select({ chapter: chapters })
    .from(chapters)
    .innerJoin(books, eq(books.id, chapters.bookId))
    .where(and(eq(books.userId, userId), isNotNull(chapters.releaseAt), gte(chapters.releaseAt, now)));
}

function plan(entries: { book: Book; next: Chapter[] }[], bookIds: string[], at: Date, targetFor: (c: Chapter) => number | null): Omit<Planned, "usd">[] {
  const taken = new Map<string, number>();
  return bookIds.flatMap((bookId) => {
    const entry = entries.find((e) => e.book.id === bookId);
    const n = taken.get(bookId) ?? 0;
    taken.set(bookId, n + 1);
    const chapter = entry?.next[n];
    return entry && chapter ? [{ chapter, book: entry.book, releaseAt: at, targetChars: targetFor(chapter) }] : [];
  });
}

async function calendarPlan(userId: string, s: Settings, now: Date, entries: Awaited<ReturnType<typeof rotation>>) {
  const slot = nextRelease(now, s);
  if (!slot) return { planned: [], note: "No release days are selected." };
  if (slot.getTime() - now.getTime() > LEAD_MINUTES * 60_000) {
    return { planned: [], note: `Next release ${slot.toISOString()}; chapters are generated two hours before.` };
  }
  const ahead = await scheduledAhead(userId, now);
  const forSlot = ahead.filter((r) => r.chapter.releaseAt?.getTime() === slot.getTime()).length;
  const waiting = (await unheard(userId, now)).filter(
    (e) => e.publishedAt && now.getTime() - e.publishedAt.getTime() < WAITING_EXPIRY_DAYS * DAY,
  ).length;
  const count = calendarCount(s, waiting, forSlot);
  if (count === 0) {
    return { planned: [], note: forSlot > 0 ? `Release at ${slot.toISOString()} is already scheduled.` : `${waiting} episodes are waiting unheard (cap ${s.waitingCap}); nothing new this time.` };
  }
  const weekAgo = new Date(now.getTime() - 7 * DAY);
  const recent = await getDb()
    .select({ bookId: chapters.bookId, n: sql<number>`count(*)::int` })
    .from(chapters)
    .where(and(inArray(chapters.bookId, entries.map((e) => e.book.id)), gte(chapters.releaseAt, weekAgo)))
    .groupBy(chapters.bookId);
  const picks = roundRobin(
    entries.map((e) => ({
      bookId: e.book.id,
      priority: e.priority,
      remaining: e.next.length,
      recentReleases: recent.find((r) => r.bookId === e.book.id)?.n ?? 0,
    })),
    count,
  );
  return { planned: plan(entries, picks, slot, () => null), note: `Scheduled ${picks.length} for ${slot.toISOString()}.` };
}

/** Per-book engagement: released episodes, how many were heard, last listening, last scheduled. */
async function engagement(userId: string, list: { bookId: string; priority: number }[], now: Date) {
  if (list.length === 0) return [];
  const db = getDb();
  const bookIds = list.map((b) => b.bookId);
  const released = await db
    .select({ bookId: chapters.bookId, completedAt: episodeProgress.completedAt })
    .from(chapters)
    .innerJoin(episodes, eq(episodes.id, chapters.feedEpisodeId))
    .leftJoin(episodeProgress, and(eq(episodeProgress.episodeId, episodes.id), eq(episodeProgress.userId, userId)))
    .where(and(inArray(chapters.bookId, bookIds), lte(episodes.publishedAt, now)));
  const lastListen = await db
    .select({ bookId: chapters.bookId, at: max(listeningEvents.occurredAt) })
    .from(listeningEvents)
    .innerJoin(episodes, eq(episodes.id, listeningEvents.episodeId))
    .innerJoin(chapters, eq(chapters.id, episodes.chapterId))
    .where(and(eq(listeningEvents.userId, userId), eq(listeningEvents.source, "player"), inArray(chapters.bookId, bookIds)))
    .groupBy(chapters.bookId);
  const [latest] = await db
    .select({ bookId: chapters.bookId })
    .from(chapters)
    .where(and(inArray(chapters.bookId, bookIds), isNotNull(chapters.releaseAt)))
    .orderBy(desc(chapters.releaseAt))
    .limit(1);
  return list.map((b) => {
    const mine = released.filter((r) => r.bookId === b.bookId);
    return {
      bookId: b.bookId,
      priority: b.priority,
      released: mine.length,
      heard: mine.filter((r) => r.completedAt).length,
      unheardWaiting: mine.filter((r) => !r.completedAt).length,
      lastListenedAt: lastListen.find((l) => l.bookId === b.bookId)?.at ?? null,
      lastScheduled: latest?.bookId === b.bookId,
    };
  });
}

/**
 * What the app suggests next: the first unheard released episode of each book, books in the
 * order the adaptive policy scores them (books in rotation first, then the rest).
 */
export async function suggestions(userId: string, now = new Date()) {
  const db = getDb();
  const rotationRows = await db
    .select({ bookId: queueBooks.bookId, priority: queueBooks.priority })
    .from(queueBooks)
    .where(and(eq(queueBooks.userId, userId), eq(queueBooks.active, true)));
  const all = await db.select({ id: books.id }).from(books).where(eq(books.userId, userId));
  const list = [
    ...rotationRows,
    ...all.filter((b) => !rotationRows.some((r) => r.bookId === b.id)).map((b, i) => ({ bookId: b.id, priority: 100 + i })),
  ];
  const next = await db
    .select({ bookId: chapters.bookId, episodeId: episodes.id, index: chapters.index })
    .from(chapters)
    .innerJoin(books, eq(books.id, chapters.bookId))
    .innerJoin(episodes, eq(episodes.id, chapters.feedEpisodeId))
    .leftJoin(episodeProgress, and(eq(episodeProgress.episodeId, episodes.id), eq(episodeProgress.userId, userId)))
    .where(and(eq(books.userId, userId), lte(episodes.publishedAt, now), isNull(episodeProgress.completedAt)))
    .orderBy(asc(chapters.index));
  const firstUnheard = new Map<string, string>();
  for (const n of next) if (!firstUnheard.has(n.bookId)) firstUnheard.set(n.bookId, n.episodeId);
  const scored = scoreBooks(
    (await engagement(userId, list, now)).map((b) => ({ ...b, hasNextChapter: firstUnheard.has(b.bookId) })),
    now,
  );
  return {
    episodeIds: scored.map((b) => firstUnheard.get(b.bookId)).filter((id): id is string => Boolean(id)),
    flaggedBookIds: scored.filter((b) => b.abandoned).map((b) => b.bookId),
  };
}

async function adaptivePlan(userId: string, s: Settings, now: Date, entries: Awaited<ReturnType<typeof rotation>>) {
  const db = getDb();
  const since = new Date(now.getTime() - 28 * DAY);
  const events = await db
    .select({ episodeId: listeningEvents.episodeId, kind: listeningEvents.kind, positionS: listeningEvents.positionS, occurredAt: listeningEvents.occurredAt })
    .from(listeningEvents)
    .where(and(eq(listeningEvents.userId, userId), gte(listeningEvents.occurredAt, since)));
  const profile = buildProfile(events, now, s.timeZone);

  const scored = scoreBooks(
    (await engagement(userId, entries.map((e) => ({ bookId: e.book.id, priority: e.priority })), now)).map((b) => ({
      ...b,
      hasNextChapter: (entries.find((e) => e.book.id === b.bookId)?.next.length ?? 0) > 0,
    })),
    now,
  );
  const flagged = scored.filter((b) => b.abandoned).map((b) => entries.find((e) => e.book.id === b.bookId)?.book.title);
  const flagNote = flagged.length ? ` Slowed down (episodes waiting, not heard in two weeks): ${flagged.join(", ")}.` : "";

  // Cold start: one episode of each of the top two books every morning until there is data.
  if (profile.activeDays < 3) {
    const slot = nextRelease(now, { ...s, releaseDays: [0, 1, 2, 3, 4, 5, 6] });
    if (!slot || slot.getTime() - now.getTime() > LEAD_MINUTES * 60_000) {
      return { planned: [], note: `Learning your listening (${profile.activeDays} days so far); next morning release ${slot?.toISOString()}.` + flagNote };
    }
    const ahead = await scheduledAhead(userId, now);
    if (ahead.some((r) => r.chapter.releaseAt?.getTime() === slot.getTime())) {
      return { planned: [], note: `Morning release at ${slot.toISOString()} is already scheduled.` };
    }
    const picks = scored.slice(0, 2).map((b) => b.bookId);
    return { planned: plan(entries, picks, slot, () => null), note: `Learning your listening: one episode each of ${picks.length} books for ${slot.toISOString()}.` + flagNote };
  }

  const ready = (await unheard(userId, now)).reduce((sum, e) => sum + Math.max(0, e.leftS) / 60, 0);
  const ahead = (await scheduledAhead(userId, now)).reduce(
    (sum, r) => sum + (r.chapter.targetChars ?? targetDialogueChars(r.chapter.charCount)) / DIALOGUE_CHARS_PER_MINUTE,
    0,
  );
  const target = bufferTarget(now, profile, s.timeZone);
  const buffer = ready + ahead;
  if (buffer >= target || scored.length === 0) {
    return { planned: [], note: `Buffer ${Math.round(buffer)} min of ${Math.round(target)} needed; nothing new.` + flagNote };
  }
  const at = releaseTime(now, profile, s.timeZone);
  const typical = profile.typicalSessionMinutes;
  return {
    planned: plan(entries, [scored[0].bookId], at, (c) => adaptiveTargetChars(targetDialogueChars(c.charCount), typical)),
    note: `Buffer ${Math.round(buffer)} min of ${Math.round(target)} needed; one episode for ${at.toISOString()} (about ${Math.round(typical)} min sessions).` + flagNote,
  };
}

/**
 * One pass of the release schedule for every user with books in rotation. Returns the chapter
 * ids it queued; the caller sends the generation jobs.
 */
export async function runTick(now = new Date()): Promise<string[]> {
  const db = getDb();
  const users = await db.selectDistinct({ userId: queueBooks.userId }).from(queueBooks).where(eq(queueBooks.active, true));
  const queued: string[] = [];
  for (const { userId } of users) {
    const s = await settingsFor(userId);
    let note: string;
    if (s.paused) {
      note = "Paused.";
    } else {
      const entries = await rotation(userId);
      const result = s.mode === "librocast" ? await adaptivePlan(userId, s, now, entries) : await calendarPlan(userId, s, now, entries);
      note = result.note;
      if (result.planned.length > 0) {
        const counted = new Set<string>();
        const priced = result.planned.map((p) => ({ ...p, usd: chapterUsd(p.book, p.chapter, counted) }));
        const spent = await committedUsd(userId, startOfMonth(now, s.timeZone));
        const { fit, held } = withinBudget(priced, Number(s.monthlyBudgetUsd), spent);
        if (held.length > 0) {
          note += ` Held back ${held.length} (monthly budget $${s.monthlyBudgetUsd}, about $${spent.toFixed(2)} committed).`;
        }
        const voice = await defaultVoiceProfile();
        for (const p of fit) {
          await db
            .update(chapters)
            .set({ status: "queued", error: null, releaseAt: p.releaseAt, targetChars: p.targetChars })
            .where(and(eq(chapters.id, p.chapter.id), inArray(chapters.status, ["extracted", "failed"])));
          await db
            .update(books)
            .set({ status: "processing", voiceProfileId: p.book.voiceProfileId ?? voice.id })
            .where(eq(books.id, p.book.id));
          queued.push(p.chapter.id);
        }
      }
    }
    await db.update(listeningSettings).set({ scheduleNote: note, lastTickAt: now }).where(eq(listeningSettings.userId, userId));
  }
  return queued;
}
