"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { chooseFeedVersion, deleteBook, generateEpisodes, newVersion, retryChapter } from "../../../actions";
import { addToQueue, designVoices, makeQuizzes, markListened, removeFromQueue, resetVoices, setBookAudio, toggleSkip } from "../../../queue-actions";
import { CopyField } from "../../queue/client";
import { minutes, StatusBadge, usd } from "../../ui";

export function AutoRefresh({ active }: { active: boolean }) {
  const router = useRouter();
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => router.refresh(), 8000);
    return () => clearInterval(timer);
  }, [active, router]);
  return null;
}

export interface ChapterItem {
  id: string;
  index: number;
  title: string;
  words: number;
  usd: number;
  status: string;
  error: string | null;
  feedEpisodeId: string | null;
  /** The feed episode counts as heard (player at 95%, or marked on the web). */
  heard: boolean;
  /** Future release time set by the schedule, ISO. */
  releaseAt: string | null;
  skipped: boolean;
  quizStatus: "none" | "queued" | "ready" | "failed";
  quizError: string | null;
  quizCount: number;
  quizUsd: number;
  episodes: { id: string; version: number; durationS: number }[];
}

const SELECTABLE = ["extracted", "failed"];
const WORKING = ["queued", "scripting", "synthesizing", "assembling"];

export function ChapterTable({
  bookId,
  chapters,
  setupUsd,
}: {
  bookId: string;
  chapters: ChapterItem[];
  /** Style analysis and theme music, paid once with the book's first episode. */
  setupUsd: number;
}) {
  const selectable = chapters.filter((c) => SELECTABLE.includes(c.status));
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const total = useMemo(() => {
    const episodes = chapters.filter((c) => selected.has(c.id)).reduce((sum, c) => sum + c.usd, 0);
    return selected.size > 0 ? episodes + setupUsd : 0;
  }, [chapters, selected, setupUsd]);
  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const allSelected = selectable.length > 0 && selectable.every((c) => selected.has(c.id));

  return (
    <form
      action={async (form) => {
        await generateEpisodes(form);
        setSelected(new Set());
      }}
      onSubmit={(e) => {
        const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
        // Choosing a version, marking as listened and skipping cost nothing, so no confirmation.
        if (submitter && ["feedChoice", "listenedChoice", "skipChoice"].includes(submitter.name)) return;
        if (submitter?.name === "quizChoice") {
          const chapter = chapters.find((c) => c.id === submitter.value);
          if (chapter && !confirm(`Write and voice review questions for “${chapter.title}” for about ${usd(chapter.quizUsd)}?`)) e.preventDefault();
          return;
        }
        if (submitter?.name === "chapterId") {
          // Only "New version" (shown on published chapters) spends money again; Retry resumes a failed run.
          const chapter = chapters.find((c) => c.id === submitter.value);
          if (chapter?.status === "published" && !confirm(`Make a new version of “${chapter.title}” for about ${usd(chapter.usd)}? The current episode stays in the feed.`)) {
            e.preventDefault();
          }
          return;
        }
        if (!confirm(`Generate ${selected.size} episodes for about ${usd(total)}? Charges go to your API accounts.`)) {
          e.preventDefault();
        }
      }}
    >
      <input type="hidden" name="bookId" value={bookId} />
      <div className="card table-wrap" style={{ padding: 0 }}>
        <table>
          <thead>
            <tr>
              <th style={{ width: 36 }}>
                <input
                  type="checkbox"
                  aria-label="Select all chapters that can be generated"
                  checked={allSelected}
                  disabled={selectable.length === 0}
                  onChange={() => setSelected(allSelected ? new Set() : new Set(selectable.map((c) => c.id)))}
                />
              </th>
              <th className="hide-sm">#</th>
              <th>Chapter</th>
              <th className="num hide-sm">Words</th>
              <th className="num">Est. cost</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {chapters.map((c) => {
              const state = c.status === "published" ? "published" : c.status === "failed" ? "failed" : WORKING.includes(c.status) ? "working" : "";
              return (
                <tr key={c.id} className={state ? `state-${state}` : undefined}>
                  <td>
                    <input
                      type="checkbox"
                      name="chapter"
                      value={c.id}
                      aria-label={`Select ${c.title}`}
                      checked={selected.has(c.id)}
                      disabled={!SELECTABLE.includes(c.status)}
                      onChange={() => toggle(c.id)}
                    />
                  </td>
                  <td className="muted hide-sm">{c.index}</td>
                  <td>
                    <div>{c.title}</div>
                    {c.episodes.map((ep) => (
                      <div key={ep.id} className="row small muted" style={{ marginTop: 4 }}>
                        {c.episodes.length > 1 && <span>v{ep.version}</span>}
                        <audio controls preload="none" src={`/audio/${ep.id}.mp3`} />
                        <span>{minutes(ep.durationS)}</span>
                        {c.episodes.length > 1 &&
                          (ep.id === c.feedEpisodeId ? (
                            <span className="badge badge-ok">In feed</span>
                          ) : (
                            <button
                              className="btn-link small"
                              name="feedChoice"
                              value={`${c.id}:${ep.id}`}
                              formAction={chooseFeedVersion}
                            >
                              Put in feed
                            </button>
                          ))}
                      </div>
                    ))}
                    <div className="row small" style={{ marginTop: 4 }}>
                      {c.releaseAt && (
                        <span className="badge badge-info">
                          Scheduled for {new Date(c.releaseAt).toLocaleString(undefined, { weekday: "short", hour: "2-digit", minute: "2-digit" })}
                        </span>
                      )}
                      {c.feedEpisodeId && !c.releaseAt && (
                        <>
                          {c.heard && <span className="badge badge-ok">Heard</span>}
                          <button
                            className="btn-link small"
                            name="listenedChoice"
                            value={`${c.feedEpisodeId}:${c.heard ? "0" : "1"}`}
                            formAction={markListened}
                          >
                            {c.heard ? "Mark as unheard" : "Mark as listened"}
                          </button>
                        </>
                      )}
                      {c.status === "published" && (
                        <button className="btn-link small" name="chapterId" value={c.id} formAction={newVersion}>
                          New version
                        </button>
                      )}
                      {!c.feedEpisodeId && SELECTABLE.includes(c.status) && (
                        <button className="btn-link small" name="skipChoice" value={c.id} formAction={toggleSkip}>
                          {c.skipped ? "Include in schedule" : "Skip in schedule"}
                        </button>
                      )}
                      {c.skipped && <span className="badge badge-neutral">Skipped</span>}
                      {c.quizStatus === "ready" && <span className="badge badge-ok">Quiz · {c.quizCount} questions</span>}
                      {c.quizStatus === "queued" && <span className="badge badge-info">Writing quiz</span>}
                      {c.quizStatus === "failed" && (
                        <>
                          <span className="error-line">Quiz failed: {c.quizError?.slice(0, 120)}</span>
                          <button className="btn-link small" name="quizChoice" value={c.id} formAction={makeQuizzes}>
                            Retry quiz
                          </button>
                        </>
                      )}
                    </div>
                    {c.status === "failed" && c.error && (
                      <div className="row" style={{ marginTop: 4 }}>
                        <span className="error-line">{c.error.slice(0, 200)}</span>
                        <button className="btn-link small" name="chapterId" value={c.id} formAction={retryChapter}>
                          Retry
                        </button>
                      </div>
                    )}
                  </td>
                  <td className="num muted hide-sm">{c.words.toLocaleString()}</td>
                  <td className="num">{usd(c.usd)}</td>
                  <td>
                    <StatusBadge status={c.status} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="actionbar">
        <div className="stack" style={{ gap: 2 }}>
          <span>
            {selected.size} selected · Estimated <span className="num">{usd(total)}</span>
            {selected.size > 0 && setupUsd > 0 && (
              <span className="muted small"> (includes {usd(setupUsd)} once for this book: theme music and style)</span>
            )}
          </span>
          <details className="small">
            <summary>How is this estimated?</summary>
            <p className="muted" style={{ marginTop: 6 }}>
              Each episode: Claude reads the chapter and writes a dialogue of about 60% of its length (3–15
              minutes), ElevenLabs voices it (1 credit per character) and adds up to the book&apos;s maximum of short
              sound effects (40 credits per second), then Claude writes 3–8 review questions and ElevenLabs voices
              each question and answer. Once per book: Claude studies the book&apos;s style and
              ElevenLabs composes a 90-second theme (about 900 credits per minute). Credits are priced at your
              plan&apos;s rate; real costs appear on your Anthropic and ElevenLabs bills.
            </p>
          </details>
        </div>
        <button className="btn btn-primary" disabled={selected.size === 0}>
          {selected.size === 0
            ? "Select chapters to generate"
            : `Generate ${selected.size} ${selected.size === 1 ? "episode" : "episodes"} (${usd(total)})`}
        </button>
      </div>
    </form>
  );
}

export function FeedBox({ feedUrl }: { feedUrl: string }) {
  return (
    <aside className="card stack">
      <h2>Listen in your podcast app</h2>
      <CopyField value={feedUrl} label="Feed URL" />
      <p className="small muted">
        The app will ask for a username and password: create one per device in{" "}
        <Link href="/settings">Settings</Link>. Episodes appear as they are published.
      </p>
      <details>
        <summary>Apple Podcasts</summary>
        <ol>
          <li>iPhone: Library → ⋯ → Follow a Show by URL. Mac: File → Follow a Show by URL.</li>
          <li>Paste the feed URL and enter the device&apos;s username and password if asked.</li>
          <li>If it does not ask, use the “URL with credentials” shown when you create the device.</li>
        </ol>
      </details>
      <details>
        <summary>AntennaPod</summary>
        <ol>
          <li>Add podcast → Add podcast by RSS address.</li>
          <li>Paste the feed URL, then enter the username and password.</li>
        </ol>
      </details>
      <details>
        <summary>Pocket Casts and others</summary>
        <ol>
          <li>Use the “URL with credentials” from Settings (it has the password inside).</li>
        </ol>
      </details>
      <p className="small muted">This link is private. Don&apos;t share it.</p>
    </aside>
  );
}

export function DeleteBook({ bookId }: { bookId: string }) {
  return (
    <form
      action={deleteBook}
      onSubmit={(e) => {
        if (!confirm("Delete this book, its episodes and its feed? This cannot be undone.")) e.preventDefault();
      }}
    >
      <input type="hidden" name="bookId" value={bookId} />
      <button className="btn btn-danger small">Delete book</button>
    </form>
  );
}

export function QueueButton({ bookId, inQueue }: { bookId: string; inQueue: boolean }) {
  return (
    <form action={inQueue ? removeFromQueue : addToQueue}>
      <input type="hidden" name="bookId" value={bookId} />
      <button className={inQueue ? "btn" : "btn btn-primary"}>{inQueue ? "In my queue ✓ (remove)" : "Add to my queue"}</button>
    </form>
  );
}

/** Music and effects switches; off gives a plain audiobook feel for the next episodes. */
export function BookAudio({ bookId, music, sfx }: { bookId: string; music: boolean; sfx: boolean }) {
  return (
    <form action={setBookAudio} className="row small">
      <input type="hidden" name="bookId" value={bookId} />
      <label className="row" style={{ gap: 4 }}>
        <input type="checkbox" name="music" defaultChecked={music} onChange={(e) => e.currentTarget.form?.requestSubmit()} />
        Theme music
      </label>
      <label className="row" style={{ gap: 4 }}>
        <input type="checkbox" name="sfx" defaultChecked={sfx} onChange={(e) => e.currentTarget.form?.requestSubmit()} />
        Sound effects
      </label>
    </form>
  );
}

/** Voices made for this book from its style, or the hosts from Settings. */
export function BookVoices({ bookId, designed }: { bookId: string; designed: boolean }) {
  return (
    <form
      action={designed ? resetVoices : designVoices}
      className="row small"
      onSubmit={(e) => {
        if (!designed && !confirm("Design two voices for this book with ElevenLabs Voice Design? It uses ElevenLabs credits and adds two voices to your account. Episodes made after that use them.")) {
          e.preventDefault();
        }
      }}
    >
      <input type="hidden" name="bookId" value={bookId} />
      {designed && <span className="badge badge-ok">Voices designed for this book</span>}
      <button className="btn-link small">{designed ? "Use the Settings hosts" : "Design voices for this book"}</button>
    </form>
  );
}

/** Review questions for chapters published before quizzes existed. */
export function MakeQuizzes({ bookId, count, usd: total }: { bookId: string; count: number; usd: number }) {
  return (
    <form
      action={makeQuizzes}
      onSubmit={(e) => {
        if (!confirm(`Write and voice review questions for ${count} chapters for about ${usd(total)}?`)) e.preventDefault();
      }}
    >
      <input type="hidden" name="bookId" value={bookId} />
      <button className="btn-link small">
        Make review questions ({count} {count === 1 ? "chapter" : "chapters"}, {usd(total)})
      </button>
    </form>
  );
}
