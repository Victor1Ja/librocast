import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { PgBoss } from "pg-boss";
import { Pool } from "pg";
import { env } from "../src/lib/env";
import {
  GENERATE_OPTIONS,
  type GenerateJob,
  INDEX_OPTIONS,
  type IndexJob,
  INGEST_OPTIONS,
  type IngestJob,
  QUEUES,
  QUIZ_OPTIONS,
  type QuizJob,
  TICK_OPTIONS,
  TRANSCRIBE_OPTIONS,
  type TranscribeJob,
  TRANSCRIPT_OPTIONS,
  type TranscriptJob,
  enqueueTutorProcess,
  TUTOR_PROCESS_OPTIONS,
  type TutorProcessJob,
  VOICES_OPTIONS,
  type VoicesJob,
} from "../src/lib/jobs/queue";
import { transcribeNote } from "../src/lib/learning/notes";
import { generateQuiz } from "../src/lib/learning/quiz";
import { callsToProcess, processTutorCall } from "../src/lib/learning/tutor-review";
import { and, eq, inArray } from "drizzle-orm";
import { getDb } from "../src/lib/db/client";
import { chapters } from "../src/lib/db/schema";
import { buildEpisodeTranscript, designBookVoices, generateChapter, ingestBook, refreshBookStatus } from "../src/lib/pipeline/jobs";
import { booksToIndex, indexBook } from "../src/lib/rag/index-source";
import { runTick } from "../src/lib/schedule/tick";

async function main() {
  const { DATABASE_URL, WORKER_CONCURRENCY } = env();

  // The worker owns migrations so web replicas never race each other on startup.
  const pool = new Pool({ connectionString: DATABASE_URL, max: 2 });
  await migrate(drizzle(pool), { migrationsFolder: "drizzle" });
  await pool.end();
  console.log("migrations applied");

  const boss = new PgBoss(DATABASE_URL);
  boss.on("error", (error) => console.error("pg-boss:", error));
  await boss.start();

  const queues = [
    [QUEUES.ingest, INGEST_OPTIONS],
    [QUEUES.generate, GENERATE_OPTIONS],
    [QUEUES.tick, TICK_OPTIONS],
    [QUEUES.voices, VOICES_OPTIONS],
    [QUEUES.quiz, QUIZ_OPTIONS],
    [QUEUES.transcribe, TRANSCRIBE_OPTIONS],
    [QUEUES.index, INDEX_OPTIONS],
    [QUEUES.tutorProcess, TUTOR_PROCESS_OPTIONS],
    [QUEUES.transcript, TRANSCRIPT_OPTIONS],
  ] as const;
  for (const [name, options] of queues) {
    await boss.createQueue(name, options);
    // createQueue leaves an existing queue as it was; this applies changed retry/heartbeat policy.
    await boss.updateQueue(name, options);
  }
  await recoverInterrupted(boss);
  // The release schedule (plan 005): calendar for podcast apps, adaptive queue for the iPhone app.
  await boss.schedule(QUEUES.tick, "*/15 * * * *", null, TICK_OPTIONS);

  await boss.work<IngestJob>(QUEUES.ingest, async ([job]) => {
    console.log(`ingest ${job.data.bookId}`);
    await ingestBook(job.data.bookId);
    // The tutor can search a book as soon as its chapters exist.
    await boss.send(QUEUES.index, { bookId: job.data.bookId } satisfies IndexJob, INDEX_OPTIONS);
  });
  await boss.work<GenerateJob>(QUEUES.generate, { localConcurrency: WORKER_CONCURRENCY }, async ([job]) => {
    console.log(`generate chapter ${job.data.chapterId}`);
    await generateChapter(job.data.chapterId);
    console.log(`chapter ${job.data.chapterId} published`);
    // Every new episode gets its review questions (plan 007), unless it already has them.
    const [chapter] = await getDb().select({ quizStatus: chapters.quizStatus }).from(chapters).where(eq(chapters.id, job.data.chapterId));
    if (chapter && (chapter.quizStatus === "none" || chapter.quizStatus === "failed")) {
      await getDb().update(chapters).set({ quizStatus: "queued", quizError: null }).where(eq(chapters.id, job.data.chapterId));
      await boss.send(QUEUES.quiz, { chapterId: job.data.chapterId } satisfies QuizJob, QUIZ_OPTIONS);
    }
  });
  await boss.work(QUEUES.tick, async () => {
    await recoverInterrupted(boss);
    // Calls the app never closed (crash, no signal) are processed here instead of on hang-up.
    for (const callId of await callsToProcess()) await enqueueTutorProcess(callId, 0);
    const queued = await runTick();
    if (queued.length > 0) {
      console.log(`schedule queued ${queued.length} chapters`);
      await boss.insert(QUEUES.generate, queued.map((chapterId) => ({ data: { chapterId } satisfies GenerateJob, ...GENERATE_OPTIONS })));
    }
  });
  await boss.work<VoicesJob>(QUEUES.voices, async ([job]) => {
    console.log(`design voices for ${job.data.bookId}`);
    await designBookVoices(job.data.bookId);
  });
  await boss.work<QuizJob>(QUEUES.quiz, async ([job]) => {
    console.log(`quiz for chapter ${job.data.chapterId}`);
    await generateQuiz(job.data.chapterId);
  });
  await boss.work<TranscribeJob>(QUEUES.transcribe, async ([job]) => {
    await transcribeNote(job.data.noteId);
  });
  await boss.work<TutorProcessJob>(QUEUES.tutorProcess, async ([job]) => {
    console.log(`process tutor call ${job.data.callId}`);
    await processTutorCall(job.data.callId);
  });
  await boss.work<TranscriptJob>(QUEUES.transcript, async ([job]) => {
    console.log(`transcript ${job.data.episodeId}`);
    await buildEpisodeTranscript(job.data.episodeId);
  });
  await boss.work<IndexJob>(QUEUES.index, async ([job]) => {
    console.log(`index ${job.data.bookId}`);
    await indexBook(job.data.bookId);
  });
  // Books uploaded before search existed, or embedded with another model, are indexed now.
  if (env().VOYAGE_API_KEY) {
    for (const bookId of await booksToIndex()) {
      await boss.send(QUEUES.index, { bookId } satisfies IndexJob, { ...INDEX_OPTIONS, singletonKey: `index:${bookId}` });
    }
  }
  console.log("worker ready");

  // Railway waits RAILWAY_DEPLOYMENT_DRAINING_SECONDS between SIGTERM and SIGKILL; running jobs
  // get most of that to finish. Whatever is still running is retried by the new deployment once
  // its heartbeat stops.
  const drainMs = Math.max(10, Number(process.env.RAILWAY_DEPLOYMENT_DRAINING_SECONDS ?? 0) - 10) * 1000;
  const shutdown = async () => {
    console.log(`stopping: finishing running jobs for up to ${drainMs / 1000}s`);
    await boss.stop({ graceful: true, timeout: drainMs });
    process.exit(0);
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

const IN_PROGRESS = ["queued", "scripting", "synthesizing", "assembling"] as const;

/**
 * Chapters left "in progress" with no job that will finish them (every retry used up while the
 * worker was being killed, so the job's own error handling never ran) are marked failed, so the
 * book page offers Retry and the schedule can pick them again.
 */
async function recoverInterrupted(boss: PgBoss) {
  const db = getDb();
  const stuck = await db.select({ id: chapters.id, bookId: chapters.bookId }).from(chapters).where(inArray(chapters.status, [...IN_PROGRESS]));
  for (const chapter of stuck) {
    const jobs = await boss.findJobs<GenerateJob>(QUEUES.generate, { data: { chapterId: chapter.id } });
    if (jobs.some((j) => ["created", "retry", "active"].includes(j.state))) continue;
    await db
      .update(chapters)
      .set({ status: "failed", error: "Interrupted by a restart after every retry; press Retry." })
      .where(and(eq(chapters.id, chapter.id), inArray(chapters.status, [...IN_PROGRESS])));
    await refreshBookStatus(chapter.bookId);
    console.log(`recovered interrupted chapter ${chapter.id}`);
  }
  // Same for quiz banks: queued with no job left to make them.
  const waiting = await db.select({ id: chapters.id }).from(chapters).where(eq(chapters.quizStatus, "queued"));
  for (const chapter of waiting) {
    const jobs = await boss.findJobs<QuizJob>(QUEUES.quiz, { data: { chapterId: chapter.id } });
    if (jobs.some((j) => ["created", "retry", "active"].includes(j.state))) continue;
    await db
      .update(chapters)
      .set({ quizStatus: "failed", quizError: "Interrupted by a restart after every retry." })
      .where(and(eq(chapters.id, chapter.id), eq(chapters.quizStatus, "queued")));
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
