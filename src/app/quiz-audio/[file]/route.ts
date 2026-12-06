import { eq } from "drizzle-orm";
import { verifyAudioToken } from "@/lib/auth/feed";
import { getDb } from "@/lib/db/client";
import { books, chapters, quizItems } from "@/lib/db/schema";
import { presignGet } from "@/lib/storage/s3";

const FILE = /^([0-9a-f-]{36})-(q|a)\.mp3$/;

/** Voiced quiz question or answer, behind the same signed-token scheme as episode audio. */
export async function GET(request: Request, ctx: RouteContext<"/quiz-audio/[file]">) {
  const match = FILE.exec((await ctx.params).file);
  if (!match) return new Response("Not found", { status: 404 });
  const [, itemId, side] = match;
  const owner = await verifyAudioToken(new URL(request.url).searchParams.get("k"), `quiz-${itemId}-${side}`);
  if (!owner) return new Response("Not found", { status: 404 });
  const [row] = await getDb()
    .select({ q: quizItems.questionAudioKey, a: quizItems.answerAudioKey, userId: books.userId })
    .from(quizItems)
    .innerJoin(chapters, eq(chapters.id, quizItems.chapterId))
    .innerJoin(books, eq(books.id, chapters.bookId))
    .where(eq(quizItems.id, itemId));
  const key = side === "q" ? row?.q : row?.a;
  if (!row || row.userId !== owner || !key) return new Response("Not found", { status: 404 });
  return new Response(null, { status: 302, headers: { Location: await presignGet(key), "Cache-Control": "private, no-store" } });
}

export { GET as HEAD };
