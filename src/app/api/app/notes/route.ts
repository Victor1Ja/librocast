import { and, desc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { authenticateFeed } from "@/lib/auth/feed";
import { getDb } from "@/lib/db/client";
import { books, chapters, episodes, voiceNotes } from "@/lib/db/schema";
import { enqueueTranscribe } from "@/lib/jobs/queue";
import { keys } from "@/lib/storage/keys";
import { putObject } from "@/lib/storage/s3";

/** Voice notes are short thoughts; ten minutes of AAC is well under this. */
const MAX_BYTES = 20 * 1024 * 1024;

const Fields = z.object({
  id: z.string().min(1).max(80),
  episodeId: z.uuid().optional(),
  position: z.coerce.number().int().min(0).max(86_400).optional(),
  duration: z.coerce.number().int().min(0).max(3_600),
  recordedAt: z.iso.datetime({ offset: true }),
});

/** Uploads a note recorded on the phone (multipart: the fields above plus `file`); the server transcribes it. */
export async function POST(request: Request) {
  const auth = await authenticateFeed(request);
  if (auth instanceof Response) return auth;
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BYTES + 64 * 1024) {
    return Response.json({ error: "The note is too large." }, { status: 413 });
  }
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  const parsed = Fields.safeParse({
    id: form?.get("id") ?? undefined,
    episodeId: form?.get("episodeId") || undefined,
    position: form?.get("position") || undefined,
    duration: form?.get("duration") ?? 0,
    recordedAt: form?.get("recordedAt") ?? undefined,
  });
  if (!parsed.success || !(file instanceof File) || file.size === 0 || file.size > MAX_BYTES) {
    return Response.json({ error: "Invalid note." }, { status: 400 });
  }
  const db = getDb();
  const [existing] = await db
    .select({ id: voiceNotes.id })
    .from(voiceNotes)
    .where(and(eq(voiceNotes.userId, auth.userId), eq(voiceNotes.clientId, parsed.data.id)));
  // The app retries uploads after a dropped connection; the second copy is the same note.
  if (existing) return Response.json({ id: existing.id });

  let episodeId: string | null = null;
  if (parsed.data.episodeId) {
    const [own] = await db
      .select({ id: episodes.id })
      .from(episodes)
      .innerJoin(chapters, eq(chapters.id, episodes.chapterId))
      .innerJoin(books, eq(books.id, chapters.bookId))
      .where(and(eq(episodes.id, parsed.data.episodeId), eq(books.userId, auth.userId)));
    episodeId = own?.id ?? null;
  }
  const noteId = crypto.randomUUID();
  const audioKey = keys.voiceNote(auth.userId, noteId);
  await putObject(audioKey, new Uint8Array(await file.arrayBuffer()), "audio/mp4");
  await db.insert(voiceNotes).values({
    id: noteId,
    userId: auth.userId,
    episodeId,
    positionS: parsed.data.position ?? null,
    audioKey,
    durationS: parsed.data.duration,
    clientId: parsed.data.id,
    recordedAt: new Date(parsed.data.recordedAt),
  });
  await enqueueTranscribe(noteId);
  return Response.json({ id: noteId }, { status: 201 });
}

export async function GET(request: Request) {
  const auth = await authenticateFeed(request);
  if (auth instanceof Response) return auth;
  const notes = await getDb()
    .select({
      clientId: voiceNotes.clientId,
      status: voiceNotes.status,
      transcript: voiceNotes.transcript,
      recordedAt: voiceNotes.recordedAt,
      audioKey: voiceNotes.audioKey,
    })
    .from(voiceNotes)
    .where(eq(voiceNotes.userId, auth.userId))
    .orderBy(desc(voiceNotes.recordedAt))
    .limit(500);
  // Notes without audio were saved by the tutor during a call; the phone has never seen them.
  const body = notes.map(({ audioKey, ...note }) => ({ ...note, source: audioKey ? "voice" : "tutor" }));
  return Response.json({ notes: body }, { headers: { "Cache-Control": "private, no-store" } });
}

/** Deletes a note the tutor saved (`?id=` its client id); recorded notes live on the phone. */
export async function DELETE(request: Request) {
  const auth = await authenticateFeed(request);
  if (auth instanceof Response) return auth;
  const clientId = new URL(request.url).searchParams.get("id");
  if (!clientId) return Response.json({ error: "Missing id." }, { status: 400 });
  await getDb()
    .delete(voiceNotes)
    .where(and(eq(voiceNotes.userId, auth.userId), eq(voiceNotes.clientId, clientId), isNull(voiceNotes.audioKey)));
  return new Response(null, { status: 204 });
}
