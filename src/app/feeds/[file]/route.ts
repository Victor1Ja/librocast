import { and, asc, desc, eq, lte } from "drizzle-orm";
import { audioToken, authenticateFeed } from "@/lib/auth/feed";
import { getDb } from "@/lib/db/client";
import { books, chapters, episodes, queueBooks } from "@/lib/db/schema";
import { env } from "@/lib/env";
import { QUEUE_FEED_SLUG, renderFeed } from "@/lib/feed/rss";

const xmlResponse = (xml: string) =>
  new Response(xml, {
    headers: { "Content-Type": "application/rss+xml; charset=utf-8", "Cache-Control": "private, no-store" },
  });

export async function GET(request: Request, ctx: RouteContext<"/feeds/[file]">) {
  const auth = await authenticateFeed(request);
  if (auth instanceof Response) return auth;

  const slug = (await ctx.params).file.replace(/\.xml$/, "");
  const db = getDb();
  const base = env().LIBROCAST_BASE_URL;
  const now = new Date();
  const toItem = (
    { episode, chapter }: { episode: typeof episodes.$inferSelect; chapter: typeof chapters.$inferSelect },
    prefix = "",
  ) => ({
    id: episode.id,
    index: chapter.index,
    title: prefix + (episode.version > 1 ? `${chapter.title} (v${episode.version})` : chapter.title),
    audioUrl: `${base}/audio/${episode.id}.mp3?k=${audioToken(auth.credentialId, episode.id)}`,
    bytes: episode.bytes,
    durationS: episode.durationS,
    publishedAt: episode.publishedAt ?? new Date(0),
    description: episode.description,
  });

  if (slug === QUEUE_FEED_SLUG) {
    const rows = await db
      .select({ episode: episodes, chapter: chapters, book: books })
      .from(episodes)
      .innerJoin(chapters, eq(chapters.feedEpisodeId, episodes.id))
      .innerJoin(books, eq(books.id, chapters.bookId))
      .innerJoin(queueBooks, and(eq(queueBooks.bookId, books.id), eq(queueBooks.userId, auth.userId)))
      .where(and(eq(books.userId, auth.userId), lte(episodes.publishedAt, now)))
      .orderBy(desc(episodes.publishedAt));
    return xmlResponse(
      renderFeed(
        { title: "librocast — Mi cola", author: null, language: null, coverUrl: null, feedUrl: `${base}/feeds/${QUEUE_FEED_SLUG}.xml` },
        rows.map((r) => toItem(r, `${r.book.title} · `)),
      ),
    );
  }

  const [book] = await db
    .select()
    .from(books)
    .where(and(eq(books.slug, slug), eq(books.userId, auth.userId)));
  if (!book) return new Response("Not found", { status: 404 });

  // Episodes scheduled for later stay out of the feed until their release time.
  const rows = await db
    .select({ episode: episodes, chapter: chapters })
    .from(episodes)
    .innerJoin(chapters, eq(chapters.feedEpisodeId, episodes.id))
    .where(and(eq(chapters.bookId, book.id), lte(episodes.publishedAt, now)))
    .orderBy(asc(chapters.index));

  return xmlResponse(
    renderFeed(
      {
        title: book.title,
        author: book.author,
        language: book.language,
        coverUrl: book.coverKey ? `${base}/covers/${book.id}.${book.coverKey.split(".").pop()}` : null,
        feedUrl: `${base}/feeds/${book.slug}.xml`,
      },
      rows.map((r) => toItem(r)),
    ),
  );
}
