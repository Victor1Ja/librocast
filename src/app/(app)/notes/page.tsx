import { desc, eq } from "drizzle-orm";
import { requireUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { books, chapters, episodes, voiceNotes } from "@/lib/db/schema";
import { minutes } from "../ui";

const when = (d: Date) => d.toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** Thoughts recorded in the iPhone app while listening, transcribed on the server. */
export default async function NotesPage() {
  const user = await requireUser();
  const notes = await getDb()
    .select({ note: voiceNotes, chapter: chapters.title, book: books.title })
    .from(voiceNotes)
    .leftJoin(episodes, eq(episodes.id, voiceNotes.episodeId))
    .leftJoin(chapters, eq(chapters.id, episodes.chapterId))
    .leftJoin(books, eq(books.id, chapters.bookId))
    .where(eq(voiceNotes.userId, user.id))
    .orderBy(desc(voiceNotes.recordedAt))
    .limit(200);

  return (
    <>
      <h1>Notes</h1>
      <p className="muted">Voice notes from the iPhone app. They are transcribed once the phone is back online.</p>
      {notes.length === 0 && <p className="small muted">No notes yet. Tap the microphone in the app&apos;s player to record one.</p>}
      <div className="stack">
        {notes.map(({ note, chapter, book }) => (
          <section key={note.id} className="card stack" style={{ gap: 8 }}>
            <div className="row small muted">
              <span>{when(note.recordedAt)}</span>
              {book && (
                <span>
                  {book} · {chapter}
                  {note.positionS !== null && <> · at {Math.floor(note.positionS / 60)}:{String(note.positionS % 60).padStart(2, "0")}</>}
                </span>
              )}
              <span>{minutes(note.durationS)}</span>
            </div>
            <p>{note.status === "transcribed" ? note.transcript || "(silence)" : note.status === "failed" ? "Could not transcribe." : "Transcribing…"}</p>
            {note.audioKey ? (
              <audio controls preload="none" src={`/notes-audio/${note.id}.m4a`} />
            ) : (
              <span className="small muted">Saved by the tutor during a call</span>
            )}
          </section>
        ))}
      </div>
    </>
  );
}
