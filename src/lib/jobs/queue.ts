import { PgBoss } from "pg-boss";
import { env } from "@/lib/env";

export const QUEUES = {
  ingest: "book.ingest",
  generate: "chapter.generate",
  tick: "queue.tick",
  voices: "book.voices",
  quiz: "chapter.quiz",
  transcribe: "note.transcribe",
  index: "source.index",
  tutorProcess: "tutor.process",
  transcript: "episode.transcript",
} as const;

export type IngestJob = { bookId: string };
export type GenerateJob = { chapterId: string };
export type VoicesJob = { bookId: string };
export type QuizJob = { chapterId: string };
export type TranscribeJob = { noteId: string };
export type IndexJob = { bookId: string };
export type TutorProcessJob = { callId: string };
export type TranscriptJob = { episodeId: string };

/**
 * A worker killed mid-job (a deploy, a crash) stops sending heartbeats, so pg-boss retries the
 * job about a minute later instead of waiting for it to expire. Every step of a chapter is
 * cached in the bucket, so a retry resumes where it stopped without paying again; the extra
 * retries leave room for a few deploys during one chapter.
 */
const HEARTBEAT = { heartbeatSeconds: 60 };
// Scripting plus synthesis of a long chapter can take well over pg-boss's 15-minute default.
export const GENERATE_OPTIONS = { retryLimit: 4, retryDelay: 30, retryBackoff: true, expireInSeconds: 3600, ...HEARTBEAT };
export const INGEST_OPTIONS = { retryLimit: 2, retryDelay: 30, expireInSeconds: 900, ...HEARTBEAT };
// A missed tick is simply covered by the next one, 15 minutes later.
export const TICK_OPTIONS = { retryLimit: 0, expireInSeconds: 600 };

const globalForBoss = globalThis as unknown as { librocastBoss?: Promise<PgBoss> };

/** Producer used by the web process; the worker owns the schema, queues and maintenance. */
function producer(): Promise<PgBoss> {
  globalForBoss.librocastBoss ??= (async () => {
    const boss = new PgBoss({
      connectionString: env().DATABASE_URL,
      max: 2,
      supervise: false,
      schedule: false,
      migrate: false,
    });
    boss.on("error", (error) => console.error("pg-boss:", error));
    await boss.start();
    return boss;
  })();
  return globalForBoss.librocastBoss;
}

export async function enqueueIngest(bookId: string): Promise<void> {
  await (await producer()).send(QUEUES.ingest, { bookId } satisfies IngestJob, INGEST_OPTIONS);
}

export const VOICES_OPTIONS = { retryLimit: 2, retryDelay: 60, expireInSeconds: 600, ...HEARTBEAT };

export const QUIZ_OPTIONS = { retryLimit: 4, retryDelay: 30, retryBackoff: true, expireInSeconds: 1800, ...HEARTBEAT };
export const INDEX_OPTIONS = { retryLimit: 3, retryDelay: 60, retryBackoff: true, expireInSeconds: 1800, ...HEARTBEAT };
export const TRANSCRIBE_OPTIONS = { retryLimit: 3, retryDelay: 60, expireInSeconds: 600, ...HEARTBEAT };

export async function enqueueQuizzes(chapterIds: string[]): Promise<void> {
  if (chapterIds.length === 0) return;
  await (await producer()).insert(
    QUEUES.quiz,
    chapterIds.map((chapterId) => ({ data: { chapterId } satisfies QuizJob, ...QUIZ_OPTIONS })),
  );
}

/** Retries every two minutes while ElevenLabs is still finishing the conversation. */
export const TUTOR_PROCESS_OPTIONS = { retryLimit: 5, retryDelay: 120, expireInSeconds: 600, ...HEARTBEAT };

/** One job per call: a hang-up and the sweep can both ask for it. */
export async function enqueueTutorProcess(callId: string, delaySeconds = 60): Promise<void> {
  await (await producer()).send(QUEUES.tutorProcess, { callId } satisfies TutorProcessJob, {
    ...TUTOR_PROCESS_OPTIONS,
    startAfter: delaySeconds,
    singletonKey: `tutor:${callId}`,
  });
}

// Uses only cached audio, so a failure has nothing to resume; the app asks again later.
export const TRANSCRIPT_OPTIONS = { retryLimit: 1, retryDelay: 30, expireInSeconds: 600, ...HEARTBEAT };

/** One job per episode however many times the app asks while it runs. */
export async function enqueueTranscript(episodeId: string): Promise<void> {
  await (await producer()).send(QUEUES.transcript, { episodeId } satisfies TranscriptJob, {
    ...TRANSCRIPT_OPTIONS,
    singletonKey: `transcript:${episodeId}`,
  });
}

export async function enqueueTranscribe(noteId: string): Promise<void> {
  await (await producer()).send(QUEUES.transcribe, { noteId } satisfies TranscribeJob, TRANSCRIBE_OPTIONS);
}

export async function enqueueVoices(bookId: string): Promise<void> {
  await (await producer()).send(QUEUES.voices, { bookId } satisfies VoicesJob, VOICES_OPTIONS);
}

export async function enqueueGenerate(chapterIds: string[]): Promise<void> {
  if (chapterIds.length === 0) return;
  await (await producer()).insert(
    QUEUES.generate,
    chapterIds.map((chapterId) => ({ data: { chapterId } satisfies GenerateJob, ...GENERATE_OPTIONS })),
  );
}
