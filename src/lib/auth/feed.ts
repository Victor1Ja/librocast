import { createHmac } from "node:crypto";
import { and, eq, gte, isNull, sql } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { authFailures, feedCredentials } from "@/lib/db/schema";
import { env } from "@/lib/env";
import { hashSecret, randomToken, safeEqual } from "./crypto";

const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES = 10;

export function parseBasicAuth(header: string | null): { username: string; secret: string } | null {
  if (!header?.startsWith("Basic ")) return null;
  const decoded = Buffer.from(header.slice(6), "base64").toString();
  const i = decoded.indexOf(":");
  return i > 0 ? { username: decoded.slice(0, i), secret: decoded.slice(i + 1) } : null;
}

function clientIp(request: Request): string {
  // Railway's edge puts the real client address first in X-Forwarded-For.
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
}

const unauthorized = () =>
  new Response("Authentication required", {
    status: 401,
    headers: { "WWW-Authenticate": 'Basic realm="librocast", charset="UTF-8"' },
  });

/** Returns the owner of a valid feed credential, or the response to send instead. */
export async function authenticateFeed(request: Request): Promise<{ userId: string; credentialId: string } | Response> {
  const db = getDb();
  const ip = clientIp(request);
  const now = Date.now();

  const [recent] = await db
    .select({ total: sql<number>`coalesce(sum(${authFailures.count}), 0)::int` })
    .from(authFailures)
    .where(and(eq(authFailures.ip, ip), gte(authFailures.windowStart, new Date(now - WINDOW_MS))));
  if (recent.total >= MAX_FAILURES) {
    return new Response("Too many failed attempts", { status: 429, headers: { "Retry-After": "900" } });
  }

  const creds = parseBasicAuth(request.headers.get("authorization"));
  if (creds) {
    const [row] = await db
      .select()
      .from(feedCredentials)
      .where(and(eq(feedCredentials.username, creds.username), isNull(feedCredentials.revokedAt)));
    if (row && safeEqual(row.secretHash, hashSecret(creds.secret))) {
      // Shown in Settings so an unused or unexpectedly active device stands out.
      await db.update(feedCredentials).set({ lastUsedAt: new Date() }).where(eq(feedCredentials.id, row.id));
      return { userId: row.userId, credentialId: row.id };
    }

    await db
      .insert(authFailures)
      .values({ ip, windowStart: new Date(now - (now % WINDOW_MS)), count: 1 })
      .onConflictDoUpdate({
        target: [authFailures.ip, authFailures.windowStart],
        set: { count: sql`${authFailures.count} + 1` },
      });
  }
  return unauthorized();
}

export async function createFeedCredential(userId: string, label: string) {
  const username = `lc-${randomToken(6)}`;
  const secret = randomToken(32);
  await getDb()
    .insert(feedCredentials)
    .values({ userId, label, username, secretHash: hashSecret(secret) });
  return { username, secret };
}

function audioSignature(credentialId: string, episodeId: string): string {
  return createHmac("sha256", env().AUTH_SECRET).update(`audio:${credentialId}:${episodeId}`).digest("base64url");
}

/**
 * Apple Podcasts sends Basic auth for the feed but not for enclosures, so each audio URL in
 * the feed carries a token bound to the device credential and the episode. Revoking the
 * device invalidates its tokens.
 */
export function audioToken(credentialId: string, episodeId: string): string {
  return `${credentialId}.${audioSignature(credentialId, episodeId)}`;
}

/** Owner of the device credential behind a valid audio token, or null. */
export async function verifyAudioToken(token: string | null, episodeId: string): Promise<string | null> {
  const [credentialId, signature] = token?.split(".") ?? [];
  if (!credentialId || !signature || !/^[0-9a-f-]{36}$/.test(credentialId)) return null;
  if (!safeEqual(signature, audioSignature(credentialId, episodeId))) return null;
  const [row] = await getDb()
    .select({ userId: feedCredentials.userId })
    .from(feedCredentials)
    .where(and(eq(feedCredentials.id, credentialId), isNull(feedCredentials.revokedAt)));
  return row?.userId ?? null;
}
