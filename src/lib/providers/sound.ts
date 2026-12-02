import { createHash } from "node:crypto";
import { env } from "@/lib/env";

/** Sound effects stay short so they punctuate the conversation instead of interrupting it. */
export const SFX_SECONDS = 3;
/** One instrumental theme per book, long enough to loop under an episode without obvious seams. */
export const THEME_MS = 90_000;

function apiKey(): string {
  const { ELEVENLABS_API_KEY } = env();
  if (!ELEVENLABS_API_KEY) throw new Error("ELEVENLABS_API_KEY is not set on the worker service.");
  return ELEVENLABS_API_KEY;
}

async function post(endpoint: string, body: object, what: string): Promise<Uint8Array> {
  const response = await fetch(`https://api.elevenlabs.io${endpoint}?output_format=mp3_44100_128`, {
    method: "POST",
    headers: { "xi-api-key": apiKey(), "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    throw new Error(`ElevenLabs ${what} ${response.status}: ${(await response.text()).slice(0, 500)}`);
  }
  return new Uint8Array(await response.arrayBuffer());
}

export function sfxKey(description: string): string {
  return createHash("sha256").update(JSON.stringify({ provider: "elevenlabs-sfx", description, seconds: SFX_SECONDS })).digest("hex");
}

export function synthesizeSfx(description: string): Promise<Uint8Array> {
  return post(
    "/v1/sound-generation",
    { text: description, duration_seconds: SFX_SECONDS, prompt_influence: 0.5 },
    "sound effect",
  );
}

export function composeTheme(brief: string): Promise<Uint8Array> {
  return post(
    "/v1/music",
    {
      // Vocals or lyrics would fight the hosts' voices.
      prompt: `${brief}. Instrumental only, no vocals, no lyrics. Podcast theme that can sit quietly under speech.`,
      music_length_ms: THEME_MS,
    },
    "music",
  );
}
