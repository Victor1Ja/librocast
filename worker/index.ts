import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { PgBoss } from "pg-boss";
import { Pool } from "pg";
import { env } from "../src/lib/env";
import { GENERATE_OPTIONS, type GenerateJob, INGEST_OPTIONS, type IngestJob, QUEUES, TICK_OPTIONS, VOICES_OPTIONS, type VoicesJob } from "../src/lib/jobs/queue";
import { designBookVoices, generateChapter, ingestBook } from "../src/lib/pipeline/jobs";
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

  await boss.createQueue(QUEUES.ingest, INGEST_OPTIONS);
  await boss.createQueue(QUEUES.generate, GENERATE_OPTIONS);
  await boss.createQueue(QUEUES.tick, TICK_OPTIONS);
  await boss.createQueue(QUEUES.voices, VOICES_OPTIONS);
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

  const shutdown = async () => {
    await boss.stop({ graceful: true });
    process.exit(0);
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
