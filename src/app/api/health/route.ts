import { sql } from "drizzle-orm";
import { connection } from "next/server";
import { getDb } from "@/lib/db/client";
import { checkBucket } from "@/lib/storage/s3";

async function probe(fn: () => Promise<unknown>): Promise<"ok" | "error"> {
  try {
    await fn();
    return "ok";
  } catch (error) {
    console.error("health check failed:", error);
    return "error";
  }
}

export async function GET() {
  await connection();
  const [db, s3] = await Promise.all([
    probe(() => getDb().execute(sql`select 1`)),
    probe(checkBucket),
  ]);
  const healthy = db === "ok" && s3 === "ok";
  return Response.json({ db, s3 }, { status: healthy ? 200 : 503 });
}
