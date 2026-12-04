import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { users } from "@/lib/db/schema";
import { hashPassword, randomToken, verifyPassword } from "./crypto";

// Unknown usernames still pay for one scrypt, so response time does not reveal which exist.
let dummyHash: Promise<string> | undefined;

/** The account behind a username and password, or null. Callers own rate limiting. */
export async function verifyAccount(username: string, password: string) {
  const [user] = await getDb().select().from(users).where(eq(users.username, username));
  dummyHash ??= hashPassword(randomToken(16));
  const valid = await verifyPassword(password, user?.passwordHash ?? (await dummyHash));
  return user && valid ? user : null;
}
