import { and, asc, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { books, chapters, episodeProgress, episodes, queueBooks, quizItems } from "@/lib/db/schema";
import { env } from "@/lib/env";
import { estimateBookSetup, estimateChapter } from "@/lib/pipeline/estimate";
import { sql } from "drizzle-orm";
import { parseStyle } from "@/lib/providers/llm";
import { keys } from "@/lib/storage/keys";
import { exists } from "@/lib/storage/s3";
import { Cover, StatusBadge } from "../../ui";
import { AutoRefresh, BookAudio, BookVoices, type ChapterItem, ChapterTable, DeleteBook, FeedBox, MakeQuizzes, QueueButton } from "./client";

const WORKING = ["queued", "scripting", "synthesizing", "assembling"];

export default async function BookPage({ params }: PageProps<"/books/[id]">) {
  const user = await requireUser();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const db = getDb();
  const [book] = await db
    .select()
    .from(books)
    .where(and(eq(books.id, id), eq(books.userId, user.id)));
  if (!book) notFound();

  const rows = await db
    .select({ chapter: chapters, episode: episodes })
    .from(chapters)
    .leftJoin(episodes, eq(episodes.chapterId, chapters.id))
    .where(eq(chapters.bookId, book.id))
    .orderBy(asc(chapters.index), asc(episodes.version));

  const heard = new Set(
    (
      await db
        .select({ episodeId: episodeProgress.episodeId, completedAt: episodeProgress.completedAt })
        .from(episodeProgress)
        .innerJoin(episodes, eq(episodes.id, episodeProgress.episodeId))
        .innerJoin(chapters, eq(chapters.id, episodes.chapterId))
        .where(and(eq(episodeProgress.userId, user.id), eq(chapters.bookId, book.id)))
    )
      .filter((p) => p.completedAt)
      .map((p) => p.episodeId),
  );
  const quizCounts = new Map(
    (
      await db
        .select({ chapterId: quizItems.chapterId, n: sql<number>`count(*)::int` })
        .from(quizItems)
        .innerJoin(chapters, eq(chapters.id, quizItems.chapterId))
        .where(eq(chapters.bookId, book.id))
        .groupBy(quizItems.chapterId)
    ).map((r) => [r.chapterId, r.n]),
  );
  const [inQueue] = await db
    .select({ active: queueBooks.active })
    .from(queueBooks)
    .where(and(eq(queueBooks.userId, user.id), eq(queueBooks.bookId, book.id)));

  const { LLM_MODEL, ELEVENLABS_USD_PER_1K_CREDITS, LIBROCAST_BASE_URL } = env();
  const style = parseStyle(book.style);
  const setup = estimateBookSetup(LLM_MODEL, ELEVENLABS_USD_PER_1K_CREDITS, {
    style: style !== null,
    theme: !book.musicEnabled || (await exists(keys.theme(book.id))),
  });
  const byChapter = new Map<string, ChapterItem>();
  for (const { chapter, episode } of rows) {
    const item = byChapter.get(chapter.id) ?? {
      id: chapter.id,
      index: chapter.index,
      title: chapter.title,
      words: Math.round(chapter.charCount / 6),
      usd: estimateChapter(chapter.charCount, LLM_MODEL, ELEVENLABS_USD_PER_1K_CREDITS, book.sfxEnabled ? style?.max_sound_effects : 0).usd,
      status: chapter.status,
      error: chapter.error,
      feedEpisodeId: chapter.feedEpisodeId,
      heard: chapter.feedEpisodeId ? heard.has(chapter.feedEpisodeId) : false,
      releaseAt: chapter.releaseAt && chapter.releaseAt > new Date() ? chapter.releaseAt.toISOString() : null,
      skipped: chapter.skipped,
      quizStatus: chapter.quizStatus,
      quizError: chapter.quizError,
      quizCount: quizCounts.get(chapter.id) ?? 0,
      quizUsd: estimateChapter(chapter.charCount, LLM_MODEL, ELEVENLABS_USD_PER_1K_CREDITS).quizUsd,
      episodes: [],
    };
    if (episode) item.episodes.push({ id: episode.id, version: episode.version, durationS: episode.durationS });
    byChapter.set(chapter.id, item);
  }
  const items = [...byChapter.values()];
  const published = items.filter((i) => i.feedEpisodeId).length;
  const working = book.status === "uploaded" || items.some((i) => WORKING.includes(i.status) || i.quizStatus === "queued");
  const missingQuiz = items.filter((i) => i.feedEpisodeId && (i.quizStatus === "none" || i.quizStatus === "failed"));

  return (
    <>
      <AutoRefresh active={working} />
      <div className="book-head">
        <Cover bookId={book.id} coverKey={book.coverKey} title={book.title} />
        <div className="stack">
          <h1>{book.title}</h1>
          {book.author && <p className="muted">{book.author}</p>}
          <div className="row small muted">
            <StatusBadge status={book.status} />
            {items.length > 0 && <span>{items.length} chapters</span>}
            {book.format && <span>{book.format.toUpperCase()}</span>}
            <span>
              Feed: {published} {published === 1 ? "episode" : "episodes"}
            </span>
          </div>
          <div className="row">
            <QueueButton bookId={book.id} inQueue={Boolean(inQueue)} />
            <BookAudio bookId={book.id} music={book.musicEnabled} sfx={book.sfxEnabled} />
            <BookVoices bookId={book.id} designed={Boolean(book.hostAVoice && book.hostBVoice)} />
            {missingQuiz.length > 0 && (
              <MakeQuizzes bookId={book.id} count={missingQuiz.length} usd={missingQuiz.reduce((sum, i) => sum + i.quizUsd, 0)} />
            )}
          </div>
        </div>
      </div>

      {book.status === "uploaded" && (
        <p className="alert alert-ok">Reading the file and finding chapters. This page refreshes on its own.</p>
      )}
      {book.status === "rejected" && <p className="alert alert-bad">{book.statusDetail}</p>}

      {items.length > 0 && (
        <div className="layout-2">
          <ChapterTable bookId={book.id} chapters={items} setupUsd={setup.usd} />
          <FeedBox feedUrl={`${LIBROCAST_BASE_URL}/feeds/${book.slug}.xml`} />
        </div>
      )}

      <DeleteBook bookId={book.id} />
    </>
  );
}
