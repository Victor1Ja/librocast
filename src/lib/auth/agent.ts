import { asc } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { users } from "@/lib/db/schema";
import { env } from "@/lib/env";
import { hashSecret, safeEqual } from "./crypto";
import { clientIp, isRateLimited, recordFailure, RETRY_AFTER_S } from "./rate-limit";

/**
 * Bearer key for scripts and coding agents (AGENT_API_KEY). It acts as the instance owner,
 * the first user, because v1 has one user. Without the variable the API does not exist.
 */
export async function authenticateAgent(request: Request): Promise<{ userId: string } | Response> {
  const key = env().AGENT_API_KEY;
  if (!key) return new Response("Not found", { status: 404 });

  const ip = clientIp(request.headers);
  if (await isRateLimited(ip)) {
    return new Response("Too many failed attempts", { status: 429, headers: { "Retry-After": String(RETRY_AFTER_S) } });
  }
  const header = request.headers.get("authorization");
  const given = header?.startsWith("Bearer ") ? header.slice(7).trim() : "";
  // Hashing first gives both sides the same length, so the comparison stays constant-time.
  if (!given || !safeEqual(hashSecret(given), hashSecret(key))) {
    await recordFailure(ip);
    return new Response("Authentication required", { status: 401, headers: { "WWW-Authenticate": 'Bearer realm="librocast"' } });
  }

  const [owner] = await getDb().select({ id: users.id }).from(users).orderBy(asc(users.createdAt)).limit(1);
  if (!owner) return new Response("No user yet", { status: 409 });
  return { userId: owner.id };
}
