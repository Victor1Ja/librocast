import { env } from "@/lib/env";

async function call<T>(path: string, body: object, what: string): Promise<T> {
  const { ELEVENLABS_API_KEY } = env();
  if (!ELEVENLABS_API_KEY) throw new Error("ELEVENLABS_API_KEY is not set on the worker service.");
  const response = await fetch(`https://api.elevenlabs.io${path}`, {
    method: "POST",
    headers: { "xi-api-key": ELEVENLABS_API_KEY, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    const text = (await response.text()).slice(0, 500);
    // The raw 401 does not say which switch to flip.
    if (response.status === 401 && text.includes("permission")) {
      throw new Error(`The ElevenLabs API key needs the "Voice generation" permission (ElevenLabs → API keys). ${text}`);
    }
    throw new Error(`ElevenLabs ${what} ${response.status}: ${text}`);
  }
  return (await response.json()) as T;
}

/**
 * Designs a voice from a description and saves it to the ElevenLabs account; returns its id.
 * The first of the designer's previews is kept, so the same description and seed give the
 * same voice.
 */
export async function designVoice(name: string, description: string, seed: number): Promise<string> {
  const design = await call<{ previews: { generated_voice_id: string }[] }>(
    "/v1/text-to-voice/design",
    { voice_description: description, model_id: "eleven_ttv_v3", auto_generate_text: true, seed },
    "voice design",
  );
  const preview = design.previews[0];
  if (!preview) throw new Error("ElevenLabs voice design returned no previews.");
  const voice = await call<{ voice_id: string }>(
    "/v1/text-to-voice",
    { voice_name: name, voice_description: description, generated_voice_id: preview.generated_voice_id, labels: { app: "librocast" } },
    "voice create",
  );
  return voice.voice_id;
}
