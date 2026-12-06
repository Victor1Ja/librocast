import { and, eq } from "drizzle-orm";
import { currentUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { voiceNotes } from "@/lib/db/schema";
import { presignGet } from "@/lib/storage/s3";

/** A voice note's audio for the web Notes page (session only). */
export async function GET(_request: Request, ctx: RouteContext<"/notes-audio/[file]">) {
  const user = await currentUser();
  if (!user) return new Response("Not found", { status: 404 });
  const id = (await ctx.params).file.replace(/\.m4a$/, "");
  if (!/^[0-9a-f-]{36}$/.test(id)) return new Response("Not found", { status: 404 });
  const [note] = await getDb()
    .select({ audioKey: voiceNotes.audioKey })
    .from(voiceNotes)
    .where(and(eq(voiceNotes.id, id), eq(voiceNotes.userId, user.id)));
  // Notes the tutor saved from a call have no audio.
  if (!note?.audioKey) return new Response("Not found", { status: 404 });
  return new Response(null, { status: 302, headers: { Location: await presignGet(note.audioKey), "Cache-Control": "private, no-store" } });
}
