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
/** ElevenLabs rejects an input that is empty once its audio tags are removed, such as a lone "[long pause]". */
export function hasSpokenText(text: string): boolean {
  return /[\p{L}\p{N}]/u.test(text.replace(/\[[^\]]*\]/g, ""));
}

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

/** ElevenLabs accepts up to 100 characters of neighbouring text for continuity. */
const CONTEXT_CHARS = 100;

/**
 * How a block joins its neighbours, so intonation carries across the 2,000-character cut
 * instead of resetting: the end of the previous block and the start of the next one.
 */
export interface BlockContext {
  previousText?: string;
  futureText?: string;
  stability?: number;
}

export function blockContext(blocks: VoicedLine[][], i: number, stability?: number): BlockContext {
  const text = (b?: VoicedLine[]) => b?.map((l) => l.text).join(" ") ?? "";
  const previous = text(blocks[i - 1]).slice(-CONTEXT_CHARS).trim();
  const future = text(blocks[i + 1]).slice(0, CONTEXT_CHARS).trim();
  return { ...(previous ? { previousText: previous } : {}), ...(future ? { futureText: future } : {}), ...(stability !== undefined ? { stability } : {}) };
}

/** Content hash of everything that affects the audio, so a retry never pays twice. */
export function blockKey(block: VoicedLine[], model: string, language: string | null, context: BlockContext = {}): string {
  // Blocks voiced before context existed keep their old key, so their cached audio is reused.
  const extra = Object.keys(context).length ? { context } : {};
  return createHash("sha256")
    .update(JSON.stringify({ provider: "elevenlabs", model, language, block, ...extra }))
    .digest("hex");
}

/** When each input of a block is spoken, in seconds from the start of the block's audio. */
export interface LineTiming {
  start: number;
  end: number;
}

export interface VoicedBlock {
  audio: Uint8Array;
  timings: LineTiming[];
}

interface DialogueWithTimestamps {
  audio_base64: string;
  voice_segments: { start_time_seconds: number; end_time_seconds: number; dialogue_input_index: number }[];
}

/** The timestamps variant costs the same and reports when each input is spoken, for the transcript. */
export async function synthesizeBlock(block: VoicedLine[], language: string | null, context: BlockContext = {}): Promise<VoicedBlock> {
  const { ELEVENLABS_API_KEY, ELEVENLABS_MODEL } = env();
  if (!ELEVENLABS_API_KEY) throw new Error("ELEVENLABS_API_KEY is not set on the worker service.");
  const response = await fetch("https://api.elevenlabs.io/v1/text-to-dialogue/with-timestamps?output_format=mp3_44100_128", {
    method: "POST",
    headers: { "xi-api-key": ELEVENLABS_API_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({
      model_id: ELEVENLABS_MODEL,
      inputs: block.map((l) => ({ text: l.text, voice_id: l.voiceId })),
      ...(language ? { language_code: language.slice(0, 2).toLowerCase() } : {}),
      ...(context.previousText ? { previous_text: context.previousText } : {}),
      ...(context.futureText ? { future_text: context.futureText } : {}),
      ...(context.stability !== undefined ? { settings: { stability: context.stability } } : {}),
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
  const result = (await response.json()) as Partial<DialogueWithTimestamps>;
  if (!result.audio_base64) throw new Error("ElevenLabs returned no audio.");
  // An input may come back as several segments; its span runs from the first to the last.
  // Missing timings only make the transcript estimate them, so they never fail an episode.
  const timings = block.map((_, i) => {
    const own = (result.voice_segments ?? []).filter((s) => s.dialogue_input_index === i);
    return own.length
      ? { start: Math.min(...own.map((s) => s.start_time_seconds)), end: Math.max(...own.map((s) => s.end_time_seconds)) }
      : { start: NaN, end: NaN };
  });
  return { audio: new Uint8Array(Buffer.from(result.audio_base64, "base64")), timings };
}
