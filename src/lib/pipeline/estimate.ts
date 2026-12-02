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

/** Spoken dialogue length: about 60% of the chapter, between ~3 and ~15 minutes. */
export function targetDialogueChars(chapterChars: number): number {
  return Math.round(Math.min(14_000, Math.max(3_000, chapterChars * 0.6)));
}

export interface ChapterEstimate {
  dialogueChars: number;
  llmInputTokens: number;
  llmOutputTokens: number;
  usd: number;
}

export function estimateChapter(
  chapterChars: number,
  model: string,
  ttsUsdPer1kChars: number,
): ChapterEstimate {
  const price = LLM_PRICES[model] ?? LLM_PRICES["claude-sonnet-5-5"];
  const dialogueChars = targetDialogueChars(chapterChars);
  const llmInputTokens = Math.round(chapterChars / CHARS_PER_TOKEN) + PROMPT_TOKENS;
  const llmOutputTokens = Math.round((dialogueChars / CHARS_PER_TOKEN) * OUTPUT_OVERHEAD);
  const usd =
    (llmInputTokens * price.input + llmOutputTokens * price.output) / 1_000_000 +
    (dialogueChars / 1000) * ttsUsdPer1kChars;
  return { dialogueChars, llmInputTokens, llmOutputTokens, usd };
}

export function llmUsd(model: string, inputTokens: number, outputTokens: number): number {
  const price = LLM_PRICES[model] ?? LLM_PRICES["claude-sonnet-5-5"];
  return (inputTokens * price.input + outputTokens * price.output) / 1_000_000;
}
