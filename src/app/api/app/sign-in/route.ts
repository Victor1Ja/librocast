import { z } from "zod";
import { verifyAccount } from "@/lib/auth/account";
import { ensureAdmin } from "@/lib/auth/bootstrap";
import { createFeedCredential } from "@/lib/auth/feed";
import { clientIp, isRateLimited, recordFailure, RETRY_AFTER_S } from "@/lib/auth/rate-limit";

const Body = z.object({
  username: z.string().min(1).max(200),
  password: z.string().min(1).max(1000),
  device: z.string().trim().min(1).max(60).default("iPhone"),
});

/**
 * The iPhone app signs in with the account, once, and gets its own device credential back.
 * The account password is never stored on the phone, and the device shows up in Settings,
 * where it can be revoked like any podcast app.
 */
export async function POST(request: Request) {
  const ip = clientIp(request.headers);
  if (await isRateLimited(ip)) {
    return Response.json(
      { error: "Too many failed attempts. Try again in 15 minutes." },
      { status: 429, headers: { "Retry-After": String(RETRY_AFTER_S) } },
    );
  }
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Username and password are required." }, { status: 400 });

  await ensureAdmin();
  const { username, password, device } = parsed.data;
  const user = await verifyAccount(username, password);
  if (!user) {
    await recordFailure(ip);
    return Response.json({ error: "Incorrect username or password." }, { status: 401 });
  }

  const credential = await createFeedCredential(user.id, `librocast app (${device})`);
  return Response.json(credential, { status: 201, headers: { "Cache-Control": "no-store" } });
}
