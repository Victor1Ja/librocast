import { and, eq, lte } from "drizzle-orm";
import { authenticateFeed } from "@/lib/auth/feed";
import { getDb } from "@/lib/db/client";
import { books, chapters, episodes } from "@/lib/db/schema";
import { enqueueTranscript } from "@/lib/jobs/queue";
import { keys } from "@/lib/storage/keys";
import { getText } from "@/lib/storage/s3";

/**
 * The episode's lines with when each is spoken, for the app's lyrics view. Episodes made before
 * transcripts get one built from their cached audio on first request: 202 until it is ready.
 */
export async function GET(request: Request, ctx: RouteContext<"/api/app/episodes/[id]/transcript">) {
  const auth = await authenticateFeed(request);
  if (auth instanceof Response) return auth;
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return Response.json({ error: "Not found" }, { status: 404 });

  const [row] = await getDb()
    .select({ bookId: books.id, index: chapters.index, version: episodes.version })
    .from(episodes)
    .innerJoin(chapters, eq(chapters.id, episodes.chapterId))
    .innerJoin(books, eq(books.id, chapters.bookId))
    // Scheduled episodes stay hidden until released, here as in the feeds.
    .where(and(eq(episodes.id, id), eq(books.userId, auth.userId), lte(episodes.publishedAt, new Date())));
  if (!row) return Response.json({ error: "Not found" }, { status: 404 });

  const stored = await getText(keys.transcript(row.bookId, row.index, row.version));
  if (!stored) {
    await enqueueTranscript(id);
    return Response.json({ status: "pending" }, { status: 202, headers: { "Retry-After": "10", "Cache-Control": "no-store" } });
  }
  return new Response(stored, { headers: { "Content-Type": "application/json", "Cache-Control": "private, max-age=3600" } });
}
