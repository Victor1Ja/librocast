import { count } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { users } from "@/lib/db/schema";
import { env } from "@/lib/env";
import { hashPassword } from "./crypto";

// v1 expects one user, created from the environment the first time someone tries to log in.
export async function ensureAdmin(): Promise<void> {
  const { ADMIN_USERNAME, ADMIN_PASSWORD } = env();
  if (!ADMIN_USERNAME || !ADMIN_PASSWORD) return;
  const db = getDb();
  const [{ n }] = await db.select({ n: count() }).from(users);
  if (n > 0) return;
  await db
    .insert(users)
    .values({ username: ADMIN_USERNAME, passwordHash: await hashPassword(ADMIN_PASSWORD) })
    .onConflictDoNothing();
}
