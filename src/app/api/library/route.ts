import { and, count, desc, eq, lte, max } from "drizzle-orm";
import { authenticateFeed } from "@/lib/auth/feed";
import { getDb } from "@/lib/db/client";
import { books, chapters, episodes } from "@/lib/db/schema";
import { env } from "@/lib/env";

/**
 * The device's whole library, so the iPhone app can show every book from one credential
 * instead of one pasted feed URL. Same device auth as the feeds; only books with an episode
 * in their feed are listed, newest episode first.
 */
export async function GET(request: Request) {
  const auth = await authenticateFeed(request);
  if (auth instanceof Response) return auth;

  const base = env().LIBROCAST_BASE_URL;
  const rows = await getDb()
    .select({
      book: books,
      episodes: count(episodes.id),
      latest: max(episodes.publishedAt),
    })
    .from(books)
    .innerJoin(chapters, eq(chapters.bookId, books.id))
    .innerJoin(episodes, eq(episodes.id, chapters.feedEpisodeId))
    // Scheduled episodes count only once released.
    .where(and(eq(books.userId, auth.userId), lte(episodes.publishedAt, new Date())))
    .groupBy(books.id)
    .orderBy(desc(max(episodes.publishedAt)));

  return Response.json(
    {
      books: rows.map(({ book, episodes: n, latest }) => ({
        id: book.id,
        title: book.title,
        author: book.author,
        feedUrl: `${base}/feeds/${book.slug}.xml`,
        coverUrl: book.coverKey ? `${base}/covers/${book.id}.${book.coverKey.split(".").pop()}` : null,
        episodes: n,
        latestEpisodeAt: latest,
      })),
    },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
