import { asc } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { voiceProfiles } from "@/lib/db/schema";

// Premade ElevenLabs voices (Sarah, George) that every account can use; change them in Settings.
const DEFAULT_PROFILE = {
  name: "Default",
  ttsProvider: "elevenlabs",
  hostAName: "Ana",
  hostAVoice: "EXAVITQu4vr4xnSDxMaL",
  hostBName: "Leo",
  hostBVoice: "JBFqnCBsd6RMkjVDRZzb",
};

export async function defaultVoiceProfile() {
  const db = getDb();
  const [existing] = await db.select().from(voiceProfiles).orderBy(asc(voiceProfiles.createdAt)).limit(1);
  if (existing) return existing;
  const [created] = await db.insert(voiceProfiles).values(DEFAULT_PROFILE).returning();
  return created;
}

export function languageName(code: string | null): string {
  if (!code) return "the same language as the chapter text";
  try {
    return new Intl.DisplayNames(["en"], { type: "language" }).of(code) ?? code;
  } catch {
    return code;
  }
}
