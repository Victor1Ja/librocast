import { createHash } from "node:crypto";
import { env } from "@/lib/env";

/** ElevenLabs asks for at most 2,000 characters across all inputs of one dialogue request. */
export const MAX_BLOCK_CHARS = 2000;

export interface VoicedLine {
  text: string;
  voiceId: string;
}

function splitLongText(text: string, max: number): string[] {
  const sentences = text.match(/[^.!?…]+[.!?…]*\s*/g) ?? [text];
  const parts: string[] = [];
  let current = "";
  for (const sentence of sentences) {
    if (current && current.length + sentence.length > max) {
      parts.push(current.trim());
      current = "";
    }
    // A single sentence longer than the limit is cut at a space.
    let s = sentence;
    while (s.length > max) {
      const cut = s.lastIndexOf(" ", max) > 0 ? s.lastIndexOf(" ", max) : max;
      parts.push(s.slice(0, cut).trim());
      s = s.slice(cut);
    }
    current += s;
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

/** Groups consecutive lines into requests under the per-request character limit. */
export function toBlocks(lines: VoicedLine[], max = MAX_BLOCK_CHARS): VoicedLine[][] {
  const blocks: VoicedLine[][] = [];
  let block: VoicedLine[] = [];
  let size = 0;
  for (const line of lines) {
    for (const text of splitLongText(line.text, max)) {
      if (block.length && size + text.length > max) {
        blocks.push(block);
        block = [];
        size = 0;
      }
      block.push({ text, voiceId: line.voiceId });
      size += text.length;
    }
  }
  if (block.length) blocks.push(block);
  return blocks;
}

/** Content hash of everything that affects the audio, so a retry never pays twice. */
export function blockKey(block: VoicedLine[], model: string, language: string | null): string {
  return createHash("sha256")
    .update(JSON.stringify({ provider: "elevenlabs", model, language, block }))
    .digest("hex");
}

export async function synthesizeBlock(block: VoicedLine[], language: string | null): Promise<Uint8Array> {
  const { ELEVENLABS_API_KEY, ELEVENLABS_MODEL } = env();
  if (!ELEVENLABS_API_KEY) throw new Error("ELEVENLABS_API_KEY is not set on the worker service.");
  const response = await fetch("https://api.elevenlabs.io/v1/text-to-dialogue?output_format=mp3_44100_128", {
    method: "POST",
    headers: { "xi-api-key": ELEVENLABS_API_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({
      model_id: ELEVENLABS_MODEL,
      inputs: block.map((l) => ({ text: l.text, voice_id: l.voiceId })),
      ...(language ? { language_code: language.slice(0, 2).toLowerCase() } : {}),
    }),
  });
  if (!response.ok) {
    const body = (await response.text()).slice(0, 500);
    // The raw 404 does not tell the user where the voice ID comes from.
    if (body.includes("voice_not_found")) {
      throw new Error(`ElevenLabs cannot find one of the host voices. Pick voices your account can use in Settings → Hosts. ${body}`);
    }
    throw new Error(`ElevenLabs ${response.status}: ${body}`);
  }
  return new Uint8Array(await response.arrayBuffer());
}
