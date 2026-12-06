import { and, eq, isNotNull } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { books, chapters, conceptMastery, concepts, episodeProgress, episodes } from "@/lib/db/schema";
import { type Rating, review } from "./fsrs";
import type { CandidateConcept, ConceptCard } from "./mastery";

/**
 * Moves a concept's card with one result (a quiz answer about it or a tutor's judgement).
 * Results older than the card's last review are ignored, so late uploads cannot rewind it.
 */
export async function updateConcept(userId: string, conceptId: string, rating: number, at: Date, note?: string | null) {
  const db = getDb();
  const g = Math.min(4, Math.max(1, Math.round(rating))) as Rating;
  const [row] = await db
    .select()
    .from(conceptMastery)
    .where(and(eq(conceptMastery.userId, userId), eq(conceptMastery.conceptId, conceptId)));
  if (row && row.lastReviewedAt > at) return;
  const next = review(
    row ? { stability: Number(row.stability), difficulty: Number(row.difficulty), due: row.dueAt, lastReview: row.lastReviewedAt } : null,
    g,
    at,
  );
  const values = {
    stability: next.stability.toFixed(4),
    difficulty: next.difficulty.toFixed(4),
    dueAt: next.due,
    lastReviewedAt: at,
    reviews: (row?.reviews ?? 0) + 1,
    lapses: (row?.lapses ?? 0) + (g === 1 ? 1 : 0),
    ...(note !== undefined ? { lastNote: note } : {}),
  };
  await db
    .insert(conceptMastery)
    .values({ userId, conceptId, ...values })
    .onConflictDoUpdate({ target: [conceptMastery.userId, conceptMastery.conceptId], set: values });
}

export function toCard(row: typeof conceptMastery.$inferSelect): ConceptCard {
  return {
    stability: Number(row.stability),
    difficulty: Number(row.difficulty),
    dueAt: row.dueAt,
    lastReviewedAt: row.lastReviewedAt,
    reviews: row.reviews,
    lapses: row.lapses,
  };
}

/**
 * Everything the listener has learned: concepts of chapters whose episode they finished, plus
 * any concept already reviewed. Each with its card, book and chapter.
 */
export async function learnedConcepts(userId: string) {
  const db = getDb();
  const finished = await db
    .select({ chapterId: chapters.id, completedAt: episodeProgress.completedAt })
    .from(episodeProgress)
    .innerJoin(episodes, eq(episodes.id, episodeProgress.episodeId))
    .innerJoin(chapters, eq(chapters.id, episodes.chapterId))
    .where(and(eq(episodeProgress.userId, userId), isNotNull(episodeProgress.completedAt)));
  const cards = await db.select().from(conceptMastery).where(eq(conceptMastery.userId, userId));
  const chapterIds = [...new Set(finished.map((f) => f.chapterId))];
  const conceptIds = cards.map((c) => c.conceptId);
  if (chapterIds.length === 0 && conceptIds.length === 0) return [];
  const rows = await db
    .select({ concept: concepts, chapter: chapters, book: books })
    .from(concepts)
    .innerJoin(chapters, eq(chapters.id, concepts.chapterId))
    .innerJoin(books, eq(books.id, chapters.bookId))
    .where(eq(books.userId, userId));
  const relevant = rows.filter((r) => chapterIds.includes(r.chapter.id) || conceptIds.includes(r.concept.id));
  return relevant.map((r) => {
    const card = cards.find((c) => c.conceptId === r.concept.id);
    const learned = finished.find((f) => f.chapterId === r.chapter.id)?.completedAt ?? card?.lastReviewedAt ?? new Date(0);
    return {
      concept: r.concept,
      chapter: r.chapter,
      book: r.book,
      card: card ? toCard(card) : null,
      lastNote: card?.lastNote ?? null,
      candidate: {
        id: r.concept.id,
        chapterId: r.chapter.id,
        bookId: r.book.id,
        card: card ? toCard(card) : null,
        learnedAt: learned,
      } satisfies CandidateConcept,
    };
  });
}
