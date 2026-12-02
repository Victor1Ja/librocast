import { and, asc, eq } from "drizzle-orm";
import { audioToken, authenticateFeed } from "@/lib/auth/feed";
import { getDb } from "@/lib/db/client";
import { books, chapters, episodes } from "@/lib/db/schema";
import { env } from "@/lib/env";
import { renderFeed } from "@/lib/feed/rss";

export async function GET(request: Request, ctx: RouteContext<"/feeds/[file]">) {
  const auth = await authenticateFeed(request);
  if (auth instanceof Response) return auth;

  const slug = (await ctx.params).file.replace(/\.xml$/, "");
  const db = getDb();
  const [book] = await db
    .select()
    .from(books)
    .where(and(eq(books.slug, slug), eq(books.userId, auth.userId)));
  if (!book) return new Response("Not found", { status: 404 });

  const rows = await db
    .select({ episode: episodes, chapter: chapters })
    .from(episodes)
    .innerJoin(chapters, eq(chapters.feedEpisodeId, episodes.id))
    .where(eq(chapters.bookId, book.id))
    .orderBy(asc(chapters.index));

  const base = env().LIBROCAST_BASE_URL;
  const xml = renderFeed(
    {
      title: book.title,
      author: book.author,
      language: book.language,
      coverUrl: book.coverKey ? `${base}/covers/${book.id}.${book.coverKey.split(".").pop()}` : null,
      feedUrl: `${base}/feeds/${book.slug}.xml`,
    },
    rows.map(({ episode, chapter }) => ({
      id: episode.id,
      index: chapter.index,
      title: episode.version > 1 ? `${chapter.title} (v${episode.version})` : chapter.title,
      audioUrl: `${base}/audio/${episode.id}.mp3?k=${audioToken(auth.credentialId, episode.id)}`,
      bytes: episode.bytes,
      durationS: episode.durationS,
      publishedAt: episode.publishedAt ?? new Date(0),
      description: episode.description,
    })),
  );
  return new Response(xml, {
    headers: { "Content-Type": "application/rss+xml; charset=utf-8", "Cache-Control": "private, no-store" },
  });
}
