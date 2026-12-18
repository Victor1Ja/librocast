import { env } from "@/lib/env";

export interface TimedWord {
  text: string;
  start: number;
}

/** Words of an audio file with when each starts (ElevenLabs Scribe), to time a transcript after the fact. */
export async function transcribeWords(audio: Uint8Array, language: string | null): Promise<TimedWord[]> {
  const { ELEVENLABS_API_KEY } = env();
  if (!ELEVENLABS_API_KEY) throw new Error("ELEVENLABS_API_KEY is not set on the worker service.");
  const form = new FormData();
  form.append("model_id", "scribe_v2");
  form.append("timestamps_granularity", "word");
  if (language) form.append("language_code", language.slice(0, 2).toLowerCase());
  form.append("file", new Blob([new Uint8Array(audio)], { type: "audio/mpeg" }), "episode.mp3");
  const response = await fetch("https://api.elevenlabs.io/v1/speech-to-text", {
    method: "POST",
    headers: { "xi-api-key": ELEVENLABS_API_KEY },
    body: form,
  });
  if (!response.ok) throw new Error(`ElevenLabs speech-to-text ${response.status}: ${(await response.text()).slice(0, 300)}`);
  const result = (await response.json()) as { words?: { text: string; start: number; type?: string }[] };
  return (result.words ?? []).filter((w) => w.type === undefined || w.type === "word").map((w) => ({ text: w.text, start: w.start }));
}
