import { createHmac } from "node:crypto";
import { eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getDb } from "@/lib/db/client";
import { users } from "@/lib/db/schema";
import { env } from "@/lib/env";
import { safeEqual } from "./crypto";

const COOKIE = "librocast_session";
const MAX_AGE_S = 30 * 24 * 3600;

function sign(payload: string, secret: string): string {
  return createHmac("sha256", secret).update(payload).digest("base64url");
}

export function encodeSession(userId: string, expiresAt: number, secret: string): string {
  const payload = Buffer.from(JSON.stringify({ u: userId, e: expiresAt })).toString("base64url");
  return `${payload}.${sign(payload, secret)}`;
}

export function decodeSession(value: string, secret: string, now = Date.now()): string | null {
  const [payload, mac] = value.split(".");
  if (!payload || !mac || !safeEqual(mac, sign(payload, secret))) return null;
  const { u, e } = JSON.parse(Buffer.from(payload, "base64url").toString()) as { u: string; e: number };
  return e > now ? u : null;
}

export async function startSession(userId: string): Promise<void> {
  const { AUTH_SECRET, LIBROCAST_BASE_URL } = env();
  (await cookies()).set(COOKIE, encodeSession(userId, Date.now() + MAX_AGE_S * 1000, AUTH_SECRET), {
    httpOnly: true,
    secure: LIBROCAST_BASE_URL.startsWith("https:"),
    // Lax keeps the cookie off cross-site POSTs, which is the CSRF defence for the upload route.
    sameSite: "lax",
    path: "/",
    maxAge: MAX_AGE_S,
  });
}

export async function endSession(): Promise<void> {
  (await cookies()).delete(COOKIE);
}

export async function currentUser() {
  const value = (await cookies()).get(COOKIE)?.value;
  const userId = value ? decodeSession(value, env().AUTH_SECRET) : null;
  if (!userId) return null;
  const [user] = await getDb().select().from(users).where(eq(users.id, userId));
  return user ?? null;
}

export async function requireUser() {
  const user = await currentUser();
  if (!user) redirect("/login");
  return user;
}
