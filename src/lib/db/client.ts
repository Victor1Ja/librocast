import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { env } from "@/lib/env";
import * as schema from "./schema";

export type Db = NodePgDatabase<typeof schema>;

// Kept on globalThis so Next.js hot reload in dev does not open a new pool per edit.
const globalForDb = globalThis as unknown as { librocastDb?: { pool: Pool; db: Db } };

export function getDb(): Db {
  if (!globalForDb.librocastDb) {
    const pool = new Pool({ connectionString: env().DATABASE_URL, max: 5 });
    globalForDb.librocastDb = { pool, db: drizzle(pool, { schema }) };
  }
  return globalForDb.librocastDb.db;
}
