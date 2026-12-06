import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { voiceNotes } from "@/lib/db/schema";
import { env } from "@/lib/env";
import { getBytes } from "@/lib/storage/s3";

/** Transcribes an uploaded voice note with ElevenLabs Scribe; the phone only records. */
export async function transcribeNote(noteId: string): Promise<void> {
  const db = getDb();
  const [note] = await db.select().from(voiceNotes).where(eq(voiceNotes.id, noteId));
  if (!note || note.status === "transcribed" || !note.audioKey) return;
  const { ELEVENLABS_API_KEY } = env();
  if (!ELEVENLABS_API_KEY) throw new Error("ELEVENLABS_API_KEY is not set on the worker service.");
  const audio = await getBytes(note.audioKey);
  if (!audio) throw new Error("Voice note audio is missing from storage.");

  const form = new FormData();
  form.append("model_id", "scribe_v2");
  form.append("file", new Blob([new Uint8Array(audio)], { type: "audio/mp4" }), "note.m4a");
  const response = await fetch("https://api.elevenlabs.io/v1/speech-to-text", {
    method: "POST",
    headers: { "xi-api-key": ELEVENLABS_API_KEY },
    body: form,
  });
  if (!response.ok) {
    const text = (await response.text()).slice(0, 300);
    // Out of retries, the note stays readable as audio and shows why it has no text.
    await db.update(voiceNotes).set({ status: "failed", transcript: null }).where(eq(voiceNotes.id, noteId));
    throw new Error(`ElevenLabs speech-to-text ${response.status}: ${text}`);
  }
  const result = (await response.json()) as { text?: string };
  await db
    .update(voiceNotes)
    .set({ transcript: (result.text ?? "").trim(), status: "transcribed" })
    .where(eq(voiceNotes.id, noteId));
}
