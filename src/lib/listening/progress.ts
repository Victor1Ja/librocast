import { and, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { books, chapters, episodeProgress, episodes, likes, listeningEvents } from "@/lib/db/schema";

/** An episode counts as heard at 95%, the same rule the player uses. */
export const HEARD_FRACTION = 0.95;

export type ListeningEvent = {
  clientEventId?: string;
  episodeId: string;
  kind: "started" | "progress" | "paused" | "completed" | "downloaded";
  positionS: number;
  occurredAt: Date;
};

/** Episode ids among `ids` that belong to the user, with their durations. */
async function ownedEpisodes(userId: string, ids: string[]) {
  if (ids.length === 0) return new Map<string, number>();
  const rows = await getDb()
    .select({ id: episodes.id, durationS: episodes.durationS })
    .from(episodes)
    .innerJoin(chapters, eq(chapters.id, episodes.chapterId))
    .innerJoin(books, eq(books.id, chapters.bookId))
    .where(and(eq(books.userId, userId), inArray(episodes.id, ids)));
  return new Map(rows.map((r) => [r.id, r.durationS]));
}

/**
 * Stores a batch of events and moves each episode's bookmark to its latest position.
 * Duplicates (same client event id) are ignored, so the app can resend a batch safely.
 */
export async function recordEvents(
  userId: string,
  source: "player" | "audio_request" | "manual",
  device: string | null,
  events: ListeningEvent[],
): Promise<number> {
  const owned = await ownedEpisodes(userId, [...new Set(events.map((e) => e.episodeId))]);
  const valid = events.filter((e) => owned.has(e.episodeId));
  if (valid.length === 0) return 0;
  const db = getDb();
  const inserted = await db
    .insert(listeningEvents)
    .values(
      valid.map((e) => ({
        userId,
        episodeId: e.episodeId,
        source,
        kind: e.kind,
        positionS: Math.max(0, Math.round(e.positionS)),
        device,
        clientEventId: e.clientEventId ?? null,
        occurredAt: e.occurredAt,
      })),
    )
    .onConflictDoNothing()
    .returning({ episodeId: listeningEvents.episodeId, kind: listeningEvents.kind, positionS: listeningEvents.positionS, occurredAt: listeningEvents.occurredAt });

  // Audio requests are hints only, and "started"/"downloaded" can fire before the player has
  // seeked to the bookmark; only the newest position-bearing event moves it.
  if (source === "audio_request") return inserted.length;
  const latest = new Map<string, (typeof inserted)[number]>();
  for (const e of inserted) {
    if (e.kind === "downloaded" || e.kind === "started") continue;
    const seen = latest.get(e.episodeId);
    if (!seen || e.occurredAt > seen.occurredAt) latest.set(e.episodeId, e);
  }
  for (const e of latest.values()) {
    const duration = owned.get(e.episodeId) ?? 0;
    const heard = e.kind === "completed" || (duration > 0 && e.positionS >= duration * HEARD_FRACTION);
    await db
      .insert(episodeProgress)
      .values({ userId, episodeId: e.episodeId, positionS: e.positionS, completedAt: heard ? e.occurredAt : null, updatedAt: e.occurredAt })
      .onConflictDoUpdate({
        target: [episodeProgress.userId, episodeProgress.episodeId],
        set: {
          positionS: e.positionS,
          // Once heard stays heard; replaying an episode does not un-hear it.
          completedAt: heard ? sql`coalesce(${episodeProgress.completedAt}, ${e.occurredAt.toISOString()}::timestamptz)` : sql`${episodeProgress.completedAt}`,
          updatedAt: e.occurredAt,
        },
        setWhere: sql`${episodeProgress.updatedAt} <= ${e.occurredAt.toISOString()}::timestamptz`,
      });
  }
  return inserted.length;
}

/** "Mark as listened" from the web, or undoing it. */
export async function setListened(userId: string, episodeId: string, listened: boolean): Promise<void> {
  const owned = await ownedEpisodes(userId, [episodeId]);
  if (!owned.has(episodeId)) throw new Error("Episode not found");
  const now = new Date();
  if (listened) {
    await recordEvents(userId, "manual", "web", [
      { episodeId, kind: "completed", positionS: owned.get(episodeId) ?? 0, occurredAt: now },
    ]);
  } else {
    await getDb()
      .update(episodeProgress)
      .set({ completedAt: null, positionS: 0, updatedAt: now })
      .where(and(eq(episodeProgress.userId, userId), eq(episodeProgress.episodeId, episodeId)));
  }
}

export async function progressFor(userId: string) {
  return getDb()
    .select({
      episodeId: episodeProgress.episodeId,
      positionS: episodeProgress.positionS,
      completedAt: episodeProgress.completedAt,
      updatedAt: episodeProgress.updatedAt,
    })
    .from(episodeProgress)
    .where(eq(episodeProgress.userId, userId));
}

export async function likedIds(userId: string): Promise<string[]> {
  const rows = await getDb()
    .select({ episodeId: likes.episodeId })
    .from(likes)
    .where(eq(likes.userId, userId))
    .orderBy(sql`${likes.createdAt} desc`);
  return rows.map((r) => r.episodeId);
}

export async function setLiked(userId: string, episodeId: string, liked: boolean): Promise<void> {
  const owned = await ownedEpisodes(userId, [episodeId]);
  if (!owned.has(episodeId)) throw new Error("Episode not found");
  const db = getDb();
  if (liked) await db.insert(likes).values({ userId, episodeId }).onConflictDoNothing();
  else await db.delete(likes).where(and(eq(likes.userId, userId), eq(likes.episodeId, episodeId)));
}
