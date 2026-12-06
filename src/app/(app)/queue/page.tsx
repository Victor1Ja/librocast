import { and, asc, eq, gte, inArray, isNotNull, sql } from "drizzle-orm";
import Link from "next/link";
import { requireUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { books, chapters, costLedger, episodes, listeningEvents, queueBooks, reviewLogs } from "@/lib/db/schema";
import { latestReviews } from "@/lib/learning/reviews";
import { env } from "@/lib/env";
import { QUEUE_FEED_SLUG } from "@/lib/feed/rss";
import { listeningSessions, startOfMonth } from "@/lib/schedule/policy";
import { settingsFor } from "@/lib/schedule/tick";
import { addToQueue, moveInQueue, removeFromQueue, saveListening, toggleQueueBook } from "../../queue-actions";
import { StatusBadge, usd } from "../ui";
import { CopyField } from "./client";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export default async function QueuePage() {
  const user = await requireUser();
  const db = getDb();
  const s = await settingsFor(user.id);
  const now = new Date();
  const fmt = (d: Date) =>
    d.toLocaleString("en-GB", { timeZone: s.timeZone, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

  const rotation = await db
    .select({ book: books, priority: queueBooks.priority, active: queueBooks.active })
    .from(queueBooks)
    .innerJoin(books, eq(books.id, queueBooks.bookId))
    .where(eq(queueBooks.userId, user.id))
    .orderBy(asc(queueBooks.priority));
  const others = (await db.select().from(books).where(eq(books.userId, user.id))).filter(
    (b) => b.status !== "rejected" && !rotation.some((r) => r.book.id === b.id),
  );
  const upcoming = await db
    .select({ chapter: chapters, book: books })
    .from(chapters)
    .innerJoin(books, eq(books.id, chapters.bookId))
    .where(and(eq(books.userId, user.id), isNotNull(chapters.releaseAt), gte(chapters.releaseAt, now)))
    .orderBy(asc(chapters.releaseAt));

  // Listening over the last four weeks, from the iPhone app's events.
  const fourWeeks = new Date(now.getTime() - 28 * 86_400_000);
  const events = await db
    .select({
      episodeId: listeningEvents.episodeId,
      kind: listeningEvents.kind,
      positionS: listeningEvents.positionS,
      occurredAt: listeningEvents.occurredAt,
      bookId: chapters.bookId,
    })
    .from(listeningEvents)
    .innerJoin(episodes, eq(episodes.id, listeningEvents.episodeId))
    .innerJoin(chapters, eq(chapters.id, episodes.chapterId))
    .where(and(eq(listeningEvents.userId, user.id), gte(listeningEvents.occurredAt, fourWeeks)));
  const sessions = listeningSessions(events);
  const bookOf = new Map(events.map((e) => [e.episodeId, e.bookId]));
  const weeks = [0, 1, 2, 3].map((w) => {
    const end = now.getTime() - w * 7 * 86_400_000;
    const start = end - 7 * 86_400_000;
    return sessions.filter((x) => x.start.getTime() >= start && x.start.getTime() < end).reduce((sum, x) => sum + x.minutes, 0);
  });
  const byBook = new Map<string, number>();
  for (const x of sessions) {
    const id = bookOf.get(x.episodeId);
    if (id) byBook.set(id, (byBook.get(id) ?? 0) + x.minutes);
  }
  const titles = new Map((await db.select({ id: books.id, title: books.title }).from(books).where(eq(books.userId, user.id))).map((b) => [b.id, b.title]));

  const [reviewed] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(reviewLogs)
    .where(and(eq(reviewLogs.userId, user.id), gte(reviewLogs.reviewedAt, new Date(now.getTime() - 7 * 86_400_000))));
  const schedule = await latestReviews(user.id);
  const dueNow = schedule.filter((r) => r.dueAt && r.dueAt <= now).length;

  const monthStart = startOfMonth(now, s.timeZone);
  const [spent] = await db
    .select({ usd: sql<string>`coalesce(sum(${costLedger.estimatedUsd}), 0)` })
    .from(costLedger)
    .innerJoin(books, eq(books.id, costLedger.bookId))
    .where(and(eq(books.userId, user.id), gte(costLedger.createdAt, monthStart)));
  const monthMinutes = sessions.filter((x) => x.start >= monthStart).reduce((sum, x) => sum + x.minutes, 0);
  const spentUsd = Number(spent.usd);
  const inRotation = rotation.filter((r) => r.active).map((r) => r.book.id);
  const waiting = inRotation.length
    ? await db
        .select({ n: sql<number>`count(*)::int` })
        .from(chapters)
        .where(and(inArray(chapters.bookId, inRotation), inArray(chapters.status, ["extracted", "failed"]), eq(chapters.skipped, false)))
    : [{ n: 0 }];

  return (
    <>
      <h1>My queue</h1>
      <p className="muted">
        Chapters are generated just before they are released, so books you drop cost nothing. {s.mode === "generic"
          ? "Podcast apps get a fixed calendar."
          : "The librocast iPhone app gets an adaptive queue that follows when and how much you listen."}
      </p>

      <section className="card stack">
        <h2>Status</h2>
        <p className="small">
          {s.lastTickAt ? <>Last check {fmt(s.lastTickAt)}: {s.scheduleNote}</> : "The schedule runs every 15 minutes once a book is in the queue."}
        </p>
        <p className="small muted">
          This month: {usd(spentUsd)} of {usd(Number(s.monthlyBudgetUsd))} budget · {Math.round(monthMinutes)} min heard
          {monthMinutes > 0 && <> · {usd(spentUsd / monthMinutes)} per minute heard</>} · {waiting[0].n} chapters left in rotation
        </p>
      </section>

      <div className="layout-2">
        <div className="stack" style={{ gap: 24 }}>
          <section className="card stack">
            <h2>Books in rotation</h2>
            {rotation.length === 0 && <p className="small muted">No books yet. Add one below or from its page.</p>}
            {rotation.length > 0 && (
              <div className="table-wrap">
                <table>
                  <tbody>
                    {rotation.map((r, i) => (
                      <tr key={r.book.id} className={r.active ? undefined : "muted"}>
                        <td className="muted">{i + 1}</td>
                        <td>
                          <Link href={`/books/${r.book.id}`}>{r.book.title}</Link>
                          {byBook.has(r.book.id) && <div className="small muted">{Math.round(byBook.get(r.book.id) ?? 0)} min heard in 4 weeks</div>}
                        </td>
                        <td className="num">
                          <form className="row" style={{ gap: 6, justifyContent: "flex-end" }}>
                            <input type="hidden" name="bookId" value={r.book.id} />
                            <button className="btn-link small" name="direction" value="up" formAction={moveInQueue} disabled={i === 0}>
                              ↑
                            </button>
                            <button className="btn-link small" name="direction" value="down" formAction={moveInQueue} disabled={i === rotation.length - 1}>
                              ↓
                            </button>
                            <button className="btn-link small" formAction={toggleQueueBook}>
                              {r.active ? "Pause" : "Resume"}
                            </button>
                            <button className="btn-link small" formAction={removeFromQueue}>
                              Remove
                            </button>
                          </form>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {others.length > 0 && (
              <form action={addToQueue} className="row">
                <select name="bookId" aria-label="Book to add">
                  {others.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.title}
                    </option>
                  ))}
                </select>
                <button className="btn">Add to queue</button>
              </form>
            )}
          </section>

          <section className="card stack">
            <h2>Next releases</h2>
            {upcoming.length === 0 ? (
              <p className="small muted">Nothing scheduled yet.</p>
            ) : (
              <div className="table-wrap">
                <table>
                  <tbody>
                    {upcoming.map(({ chapter, book }) => (
                      <tr key={chapter.id}>
                        <td>{chapter.releaseAt && fmt(chapter.releaseAt)}</td>
                        <td>
                          {book.title} · <span className="muted">{chapter.title}</span>
                        </td>
                        <td>
                          <StatusBadge status={chapter.status} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="card stack">
            <h2>Listening</h2>
            <p className="small muted">From the librocast iPhone app (podcast apps don&apos;t report what you hear).</p>
            <div className="row small">
              {weeks.map((m, w) => (
                <span key={w} className="badge badge-neutral">
                  {w === 0 ? "This week" : `${w} week${w > 1 ? "s" : ""} ago`}: {Math.round(m)} min
                </span>
              ))}
            </div>
            <p className="small">
              Review: {reviewed.n} answers this week · {schedule.length} questions learning · {dueNow} due (as of the phone&apos;s last sync)
            </p>
            {[...byBook.entries()].map(([id, m]) => (
              <div key={id} className="small">
                {titles.get(id)}: {Math.round(m)} min
              </div>
            ))}
          </section>
        </div>

        <aside className="card stack">
          <h2>Settings</h2>
          <form action={saveListening} className="stack">
            <label className="stack" style={{ gap: 4 }}>
              <span className="small">Where you listen</span>
              <select name="mode" defaultValue={s.mode}>
                <option value="generic">Podcast app (calendar)</option>
                <option value="librocast">librocast iPhone app (adaptive)</option>
              </select>
            </label>
            <label className="stack" style={{ gap: 4 }}>
              <span className="small">Time zone</span>
              <input name="timeZone" list="zones" defaultValue={s.timeZone} />
              <datalist id="zones">
                {Intl.supportedValuesOf("timeZone").map((z) => (
                  <option key={z} value={z} />
                ))}
              </datalist>
            </label>
            <label className="stack" style={{ gap: 4 }}>
              <span className="small">Monthly budget (USD)</span>
              <input name="monthlyBudgetUsd" type="number" min={0} step={1} defaultValue={Number(s.monthlyBudgetUsd)} />
            </label>
            <fieldset className="stack" style={{ gap: 6, border: 0, padding: 0 }}>
              <legend className="small">Calendar (podcast app; also the morning release while the adaptive queue learns)</legend>
              <div className="row small" style={{ gap: 6 }}>
                {DAYS.map((d, i) => (
                  <label key={d} className="row" style={{ gap: 2 }}>
                    <input type="checkbox" name="releaseDay" value={i} defaultChecked={s.releaseDays.includes(i)} />
                    {d}
                  </label>
                ))}
              </div>
              <label className="row small">
                At <input name="releaseTime" type="time" defaultValue={s.releaseTime} />
              </label>
              <label className="row small">
                Episodes each time <input name="episodesPerRelease" type="number" min={1} max={10} defaultValue={s.episodesPerRelease} style={{ width: 70 }} />
              </label>
              <label className="row small">
                At most <input name="waitingCap" type="number" min={1} max={50} defaultValue={s.waitingCap} style={{ width: 70 }} /> waiting unheard
              </label>
            </fieldset>
            <label className="row small">
              <input type="checkbox" name="paused" defaultChecked={s.paused} /> Pause the schedule
            </label>
            <button className="btn btn-primary">Save</button>
          </form>
          <h2>One feed for the whole queue</h2>
          <p className="small muted">Optional: subscribe to this in your podcast app to get every book in rotation as one show.</p>
          <CopyField value={`${env().LIBROCAST_BASE_URL}/feeds/${QUEUE_FEED_SLUG}.xml`} label="Queue feed URL" />
        </aside>
      </div>
    </>
  );
}
