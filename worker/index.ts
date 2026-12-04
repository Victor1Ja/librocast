import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { PgBoss } from "pg-boss";
import { Pool } from "pg";
import { env } from "../src/lib/env";
import { GENERATE_OPTIONS, type GenerateJob, INGEST_OPTIONS, type IngestJob, QUEUES, TICK_OPTIONS, VOICES_OPTIONS, type VoicesJob } from "../src/lib/jobs/queue";
import { and, eq, inArray } from "drizzle-orm";
import { getDb } from "../src/lib/db/client";
import { chapters } from "../src/lib/db/schema";
import { designBookVoices, generateChapter, ingestBook, refreshBookStatus } from "../src/lib/pipeline/jobs";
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
  });
  await boss.work<GenerateJob>(QUEUES.generate, { localConcurrency: WORKER_CONCURRENCY }, async ([job]) => {
    console.log(`generate chapter ${job.data.chapterId}`);
    await generateChapter(job.data.chapterId);
    console.log(`chapter ${job.data.chapterId} published`);
  });
  await boss.work(QUEUES.tick, async () => {
    await recoverInterrupted(boss);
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
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
