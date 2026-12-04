import { and, eq, gte, sql } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { authFailures } from "@/lib/db/schema";

const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES = 10;
export const RETRY_AFTER_S = WINDOW_MS / 1000;

/**
 * Railway's edge sets X-Real-IP to the client address. X-Forwarded-For keeps whatever the
 * client sent at its front, so trusting its first entry would let anyone dodge the limit.
 */
export function clientIp(headers: Headers): string {
  return headers.get("x-real-ip")?.trim() || "unknown";
}

export async function isRateLimited(ip: string): Promise<boolean> {
  const [recent] = await getDb()
    .select({ total: sql<number>`coalesce(sum(${authFailures.count}), 0)::int` })
    .from(authFailures)
    .where(and(eq(authFailures.ip, ip), gte(authFailures.windowStart, new Date(Date.now() - WINDOW_MS))));
  return recent.total >= MAX_FAILURES;
}

export async function recordFailure(ip: string): Promise<void> {
  const now = Date.now();
  await getDb()
    .insert(authFailures)
    .values({ ip, windowStart: new Date(now - (now % WINDOW_MS)), count: 1 })
    .onConflictDoUpdate({
      target: [authFailures.ip, authFailures.windowStart],
      set: { count: sql`${authFailures.count} + 1` },
    });
}
