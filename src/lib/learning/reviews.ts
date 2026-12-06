import { and, desc, eq, inArray } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { books, chapters, quizItems, reviewLogs } from "@/lib/db/schema";
import { updateConcept } from "./concepts";

export type IncomingReview = {
  id: string;
  quizItemId: string;
  rating: number;
  stability?: number;
  difficulty?: number;
  due?: string;
  at: string;
};

/** Stores reviews of the user's own quiz items; resent batches are ignored by client id. */
export async function recordReviews(userId: string, reviews: IncomingReview[]): Promise<number> {
  if (reviews.length === 0) return 0;
  const db = getDb();
  const owned = await db
    .select({ id: quizItems.id, conceptId: quizItems.conceptId })
    .from(quizItems)
    .innerJoin(chapters, eq(chapters.id, quizItems.chapterId))
    .innerJoin(books, eq(books.id, chapters.bookId))
    .where(and(eq(books.userId, userId), inArray(quizItems.id, [...new Set(reviews.map((r) => r.quizItemId))])));
  const ok = new Set(owned.map((o) => o.id));
  const rows = reviews
    .filter((r) => ok.has(r.quizItemId))
    .map((r) => ({
      userId,
      quizItemId: r.quizItemId,
      rating: r.rating,
      stability: r.stability?.toFixed(4) ?? null,
      difficulty: r.difficulty?.toFixed(4) ?? null,
      dueAt: r.due ? new Date(r.due) : null,
      clientId: r.id,
      reviewedAt: new Date(r.at),
    }));
  if (rows.length === 0) return 0;
  const inserted = await db
    .insert(reviewLogs)
    .values(rows)
    .onConflictDoNothing()
    .returning({ quizItemId: reviewLogs.quizItemId, rating: reviewLogs.rating, reviewedAt: reviewLogs.reviewedAt });
  // Every answer also moves its concept, in the order the answers were given.
  const conceptOf = new Map(owned.map((o) => [o.id, o.conceptId]));
  for (const r of inserted.sort((a, b) => a.reviewedAt.getTime() - b.reviewedAt.getTime())) {
    const conceptId = conceptOf.get(r.quizItemId);
    if (conceptId) await updateConcept(userId, conceptId, r.rating, r.reviewedAt);
  }
  return inserted.length;
}

/** The latest scheduler state per quiz item, so a reinstalled app keeps its review dates. */
export async function latestReviews(userId: string) {
  const rows = await getDb()
    .selectDistinctOn([reviewLogs.quizItemId], {
      quizItemId: reviewLogs.quizItemId,
      rating: reviewLogs.rating,
      stability: reviewLogs.stability,
      difficulty: reviewLogs.difficulty,
      dueAt: reviewLogs.dueAt,
      reviewedAt: reviewLogs.reviewedAt,
    })
    .from(reviewLogs)
    .where(eq(reviewLogs.userId, userId))
    .orderBy(reviewLogs.quizItemId, desc(reviewLogs.reviewedAt));
  return rows;
}
