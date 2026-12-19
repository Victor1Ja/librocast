/**
 * Rough, deliberately conservative cost estimate shown before anything is spent.
 * Prices are in USD per million tokens and change over time; unknown models fall back to Sonnet's.
 */
const LLM_PRICES: Record<string, { input: number; output: number }> = {
  "claude-sonnet-5-5": { input: 2, output: 10 },
  "claude-opus-5-5": { input: 4, output: 20 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5 },
};

const CHARS_PER_TOKEN = 3.5;
const PROMPT_TOKENS = 1500;
// Adaptive thinking and JSON structure add output tokens beyond the spoken text.
const OUTPUT_OVERHEAD = 1.6;

/**
 * ElevenLabs bills in credits (pricing FAQ, checked 2026-12-02): dialogue 1 credit per
 * character, sound effects 40 per second, music about 900 per minute. A credit costs about
 * $0.165–0.20 depending on the plan; ELEVENLABS_USD_PER_1K_CREDITS sets it.
 */
export const CREDITS = { perChar: 1, perSfxSecond: 40, perMusicMinute: 900 } as const;
/** Upper bound the dialogue prompt allows; used until the book's own cap is known. */
export const MAX_SFX_PER_EPISODE = 4;
export const SFX_SECONDS = 3;
export const THEME_SECONDS = 90;
/** ElevenLabs Scribe, per hour of audio; only used to time transcripts of episodes made before them. */
export const STT_USD_PER_HOUR = 0.4;
const STYLE_SAMPLE_CHARS = 5 * 6000;
const STYLE_OUTPUT_TOKENS = 2000;

export function creditsUsd(credits: number, usdPer1kCredits: number): number {
  return (credits / 1000) * usdPer1kCredits;
}

/** Spoken dialogue length: about 60% of the chapter, between ~3 and ~15 minutes. */
export function targetDialogueChars(chapterChars: number): number {
  return Math.round(Math.min(14_000, Math.max(3_000, chapterChars * 0.6)));
}

export interface ChapterEstimate {
  dialogueChars: number;
  llmUsd: number;
  voiceUsd: number;
  sfxUsd: number;
  /** Review questions written and voiced after the episode (plan 007). */
  quizUsd: number;
  usd: number;
}

/** A quiz question plus its answer, as voiced. */
const QUIZ_CHARS_PER_ITEM = 220;
const QUIZ_OUTPUT_TOKENS = 1500;

export function estimateChapter(
  chapterChars: number,
  model: string,
  usdPer1kCredits: number,
  maxSoundEffects = MAX_SFX_PER_EPISODE,
): ChapterEstimate {
  const dialogueChars = targetDialogueChars(chapterChars);
  const llmInputTokens = Math.round(chapterChars / CHARS_PER_TOKEN) + PROMPT_TOKENS;
  const llmOutputTokens = Math.round((dialogueChars / CHARS_PER_TOKEN) * OUTPUT_OVERHEAD);
  const llm = llmUsd(model, llmInputTokens, llmOutputTokens);
  const voiceUsd = creditsUsd(dialogueChars * CREDITS.perChar, usdPer1kCredits);
  const sfxUsd = creditsUsd(maxSoundEffects * SFX_SECONDS * CREDITS.perSfxSecond, usdPer1kCredits);
  const quizItems = Math.min(8, Math.max(3, Math.round(chapterChars / 2500)));
  const quizUsd =
    llmUsd(model, Math.round(Math.min(chapterChars, 120_000) / CHARS_PER_TOKEN) + PROMPT_TOKENS, QUIZ_OUTPUT_TOKENS) +
    creditsUsd(quizItems * QUIZ_CHARS_PER_ITEM * CREDITS.perChar, usdPer1kCredits);
  return { dialogueChars, llmUsd: llm, voiceUsd, sfxUsd, quizUsd, usd: llm + voiceUsd + sfxUsd + quizUsd };
}

/** One-time cost of a book's first episode: the style analysis and the theme music. */
export function estimateBookSetup(
  model: string,
  usdPer1kCredits: number,
  done: { style: boolean; theme: boolean },
): { styleUsd: number; themeUsd: number; usd: number } {
  const styleUsd = done.style
    ? 0
    : llmUsd(model, Math.round(STYLE_SAMPLE_CHARS / CHARS_PER_TOKEN) + PROMPT_TOKENS, STYLE_OUTPUT_TOKENS);
  const themeUsd = done.theme ? 0 : creditsUsd((THEME_SECONDS / 60) * CREDITS.perMusicMinute, usdPer1kCredits);
  return { styleUsd, themeUsd, usd: styleUsd + themeUsd };
}

export function llmUsd(model: string, inputTokens: number, outputTokens: number): number {
  const price = LLM_PRICES[model] ?? LLM_PRICES["claude-sonnet-5-5"];
  return (inputTokens * price.input + outputTokens * price.output) / 1_000_000;
}
