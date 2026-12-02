import { eq } from "drizzle-orm";
import { authenticateFeed, verifyAudioToken } from "@/lib/auth/feed";
import { currentUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { books, chapters, episodes } from "@/lib/db/schema";
import { presignGet } from "@/lib/storage/s3";

const UUID = /^[0-9a-f-]{36}$/;

// HEAD shares the handler: some podcast apps probe enclosures before downloading.
// The web UI's player uses the session; podcast apps use the feed's signed token or Basic auth.
export async function GET(request: Request, ctx: RouteContext<"/audio/[file]">) {
  const id = (await ctx.params).file.replace(/\.mp3$/, "");
  if (!UUID.test(id)) return new Response("Not found", { status: 404 });

  const user = await currentUser();
  const tokenOwner = user ? null : await verifyAudioToken(new URL(request.url).searchParams.get("k"), id);
  const auth = user ? { userId: user.id } : tokenOwner ? { userId: tokenOwner } : await authenticateFeed(request);
  if (auth instanceof Response) return auth;
  const [row] = await getDb()
    .select({ audioKey: episodes.audioKey, userId: books.userId })
    .from(episodes)
    .innerJoin(chapters, eq(episodes.chapterId, chapters.id))
    .innerJoin(books, eq(chapters.bookId, books.id))
    .where(eq(episodes.id, id));
  if (!row || row.userId !== auth.userId) return new Response("Not found", { status: 404 });

  // The bucket serves the bytes (and Range requests); this process never streams audio.
  return new Response(null, {
    status: 302,
    headers: { Location: await presignGet(row.audioKey), "Cache-Control": "private, no-store" },
  });
}

export { GET as HEAD };
