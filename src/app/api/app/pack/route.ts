import { and, asc, eq, inArray, lte } from "drizzle-orm";
import { audioToken, authenticateFeed } from "@/lib/auth/feed";
import { getDb } from "@/lib/db/client";
import { books, chapters, concepts, episodes, quizItems } from "@/lib/db/schema";
import { env } from "@/lib/env";

/**
 * Everything the app needs to review offline (plan 007): per released chapter, its concepts
 * and voiced questions with signed audio URLs. Episodes themselves come from the feeds.
 */
export async function GET(request: Request) {
  const auth = await authenticateFeed(request);
  if (auth instanceof Response) return auth;
  const db = getDb();
  const base = env().LIBROCAST_BASE_URL;
  const rows = await db
    .select({ book: books, chapter: chapters, episodeId: episodes.id })
    .from(chapters)
    .innerJoin(books, eq(books.id, chapters.bookId))
    .innerJoin(episodes, eq(episodes.id, chapters.feedEpisodeId))
    .where(and(eq(books.userId, auth.userId), eq(chapters.quizStatus, "ready"), lte(episodes.publishedAt, new Date())))
    .orderBy(asc(books.title), asc(chapters.index));
  const chapterIds = rows.map((r) => r.chapter.id);
  const allConcepts = chapterIds.length ? await db.select().from(concepts).where(inArray(concepts.chapterId, chapterIds)) : [];
  const allItems = chapterIds.length ? await db.select().from(quizItems).where(inArray(quizItems.chapterId, chapterIds)) : [];
  const url = (itemId: string, side: "q" | "a") =>
    `${base}/quiz-audio/${itemId}-${side}.mp3?k=${audioToken(auth.credentialId, `quiz-${itemId}-${side}`)}`;

  const byBook = new Map<string, { id: string; title: string; chapters: unknown[] }>();
  for (const { book, chapter, episodeId } of rows) {
    const entry = byBook.get(book.id) ?? { id: book.id, title: book.title, chapters: [] };
    entry.chapters.push({
      index: chapter.index,
      title: chapter.title,
      episodeId,
      concepts: allConcepts.filter((c) => c.chapterId === chapter.id).map((c) => ({ id: c.id, name: c.name, summary: c.summary })),
      items: allItems
        .filter((i) => i.chapterId === chapter.id && i.questionAudioKey && i.answerAudioKey)
        .map((i) => ({
          id: i.id,
          conceptId: i.conceptId,
          question: i.question,
          answer: i.answer,
          rubric: i.rubric,
          difficulty: i.difficulty,
          questionAudioUrl: url(i.id, "q"),
          answerAudioUrl: url(i.id, "a"),
        })),
    });
    byBook.set(book.id, entry);
  }
  return Response.json(
    { generatedAt: new Date().toISOString(), books: [...byBook.values()] },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
