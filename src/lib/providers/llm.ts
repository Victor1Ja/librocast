import { readFileSync } from "node:fs";
import path from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { env } from "@/lib/env";

/** Bump when prompts/dialogue.md or prompts/style.md change meaningfully; stored with every script (ADR 0005). */
export const PROMPT_VERSION = "4";

/** Chapters longer than this are scripted in sections with a running summary. */
const SECTION_CHARS = 120_000;

/** Host lines carry spoken text; "sfx" lines carry an English sound-effect description. */
export const DialogueLine = z.object({
  speaker: z.enum(["host_a", "host_b", "sfx"]),
  text: z.string(),
});
export type DialogueLine = z.infer<typeof DialogueLine>;

const SectionScript = z.object({
  lines: z.array(DialogueLine),
  summary: z.string(),
  show_notes: z.string(),
});

/** How the book tells its story; analysed once per book so every episode sounds like the same show. */
export const BookStyle = z.object({
  genre: z.string(),
  register: z.string(),
  narrative_voice: z.string(),
  emotional_temperature: z.string(),
  pace: z.enum(["slow", "measured", "lively", "fast"]),
  tone_keywords: z.array(z.string()),
  delivery: z.string(),
  emphasis_moments: z.string(),
  host_dynamic: z.string(),
  tag_palette: z.array(z.string()),
  tags_to_avoid: z.array(z.string()),
  pronunciation_notes: z.array(z.string()),
  music_brief: z.string(),
  sound_design: z.string(),
  max_sound_effects: z.number().int().min(0).max(4),
  voice_stability: z.number().min(0).max(1),
  host_voices: z.object({ host_a: z.string(), host_b: z.string() }),
});
/** A stored style; books analysed before voice design existed have no `host_voices`. */
export type BookStyle = Omit<z.infer<typeof BookStyle>, "host_voices"> & { host_voices?: z.infer<typeof BookStyle>["host_voices"] };

/**
 * Styles analysed before later fields existed keep working: the old cap of two effects,
 * neutral stability and no designed voices.
 */
export function parseStyle(value: unknown): BookStyle | null {
  const parsed = BookStyle.extend({
    max_sound_effects: z.number().int().min(0).max(4).default(2),
    voice_stability: z.number().min(0).max(1).default(0.5),
    host_voices: BookStyle.shape.host_voices.optional(),
  }).safeParse(value);
  return parsed.success ? parsed.data : null;
}

export interface DialogueRequest {
  bookTitle: string;
  bookAuthor: string | null;
  chapterTitle: string;
  chapterText: string;
  language: string;
  hostA: string;
  hostB: string;
  targetChars: number;
  style: BookStyle;
}

export interface DialogueResult {
  lines: DialogueLine[];
  showNotes: string;
  usage: { inputTokens: number; outputTokens: number };
}

const templates = new Map<string, string>();

function fill(name: string, values: Record<string, string>): string {
  let template = templates.get(name);
  if (!template) {
    template = readFileSync(path.join(process.cwd(), "prompts", `${name}.md`), "utf8");
    templates.set(name, template);
  }
  return template.replace(/\{\{(\w+)\}\}/g, (_, key: string) => values[key] ?? "");
}

function styleBrief(style: BookStyle): string {
  return [
    `Genre: ${style.genre}`,
    `Register: ${style.register}`,
    `Narrative voice: ${style.narrative_voice}`,
    `Emotional temperature: ${style.emotional_temperature}`,
    `Pace: ${style.pace}`,
    `Tone: ${style.tone_keywords.join(", ")}`,
    `Delivery: ${style.delivery}`,
    `Moments that deserve emphasis: ${style.emphasis_moments}`,
    `Host dynamic: ${style.host_dynamic}`,
    `Audio tags that fit: ${style.tag_palette.join(" ")}`,
    `Audio tags to avoid: ${style.tags_to_avoid.join(" ") || "none"}`,
    `Pronunciation: ${style.pronunciation_notes.join("; ") || "nothing special"}`,
    `Sound design: ${style.sound_design} At most ${style.max_sound_effects} sound effects in this episode.`,
  ].join("\n");
}

function systemPrompt(req: DialogueRequest): string {
  return fill("dialogue", {
    host_a: req.hostA,
    host_b: req.hostB,
    language: req.language,
    book_title: req.bookTitle,
    book_author: req.bookAuthor ? ` by ${req.bookAuthor}` : "",
    chapter_title: req.chapterTitle,
    target_chars: String(req.targetChars),
    style: styleBrief(req.style),
  });
}

function client(): Anthropic {
  const { ANTHROPIC_API_KEY } = env();
  if (!ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY is not set on the worker service.");
  return new Anthropic({ apiKey: ANTHROPIC_API_KEY });
}

export interface StyleRequest {
  bookTitle: string;
  bookAuthor: string | null;
  language: string;
  /** Excerpts from several chapters, so the analysis sees more than the opening. */
  excerpts: { chapterTitle: string; text: string }[];
}

export async function analyzeStyle(req: StyleRequest): Promise<{ style: BookStyle; usage: DialogueResult["usage"] }> {
  const { LLM_MODEL } = env();
  const excerpts = req.excerpts
    .map((e) => `<excerpt chapter="${e.chapterTitle.replace(/"/g, "'")}">\n${e.text}\n</excerpt>`)
    .join("\n\n");
  const response = await client().beta.messages.parse({
    model: LLM_MODEL,
    max_tokens: 4000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "low", format: betaZodOutputFormat(BookStyle) },
    system: fill("style", {
      book_title: req.bookTitle,
      book_author: req.bookAuthor ? ` by ${req.bookAuthor}` : "",
      language: req.language,
    }),
    messages: [{ role: "user", content: excerpts }],
  });
  if (response.stop_reason === "refusal") throw new Error("The model declined to analyse this book's style.");
  const style = response.parsed_output;
  if (!style) throw new Error("The style analysis returned nothing.");
  return { style, usage: { inputTokens: response.usage.input_tokens, outputTokens: response.usage.output_tokens } };
}

/** Bump when prompts/quiz.md changes meaningfully; stored with every quiz item. */
export const QUIZ_PROMPT_VERSION = "1";

export const QuizBank = z.object({
  concepts: z.array(z.object({ name: z.string(), summary: z.string() })),
  items: z.array(
    z.object({
      concept: z.string(),
      question: z.string(),
      answer: z.string(),
      rubric: z.string(),
      difficulty: z.number().int().min(1).max(3),
    }),
  ),
});
export type QuizBank = z.infer<typeof QuizBank>;

/** About one question per 2,500 characters of chapter, between 3 and 8. */
export function quizSize(chapterChars: number): { concepts: string; items: number } {
  const items = Math.min(8, Math.max(3, Math.round(chapterChars / 2500)));
  return { concepts: items <= 4 ? "2 to 3" : "3 to 5", items };
}

export async function writeQuiz(req: {
  bookTitle: string;
  bookAuthor: string | null;
  chapterTitle: string;
  chapterText: string;
  language: string;
}): Promise<{ bank: QuizBank; usage: DialogueResult["usage"] }> {
  const { LLM_MODEL } = env();
  const size = quizSize(req.chapterText.length);
  // Very long chapters are cut; the questions cover the part the episode covers most.
  const text = req.chapterText.slice(0, SECTION_CHARS);
  const response = await client().beta.messages.parse({
    model: LLM_MODEL,
    max_tokens: 6000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "medium", format: betaZodOutputFormat(QuizBank) },
    system: fill("quiz", {
      book_title: req.bookTitle,
      book_author: req.bookAuthor ? ` by ${req.bookAuthor}` : "",
      language: req.language,
      concepts: size.concepts,
      items: String(size.items),
    }),
    messages: [{ role: "user", content: `Chapter: ${req.chapterTitle}\n\n<chapter>\n${text}\n</chapter>` }],
  });
  if (response.stop_reason === "refusal") throw new Error("The model declined to write questions for this chapter.");
  const bank = response.parsed_output;
  if (!bank || bank.items.length === 0) throw new Error("The quiz came back empty.");
  return { bank, usage: { inputTokens: response.usage.input_tokens, outputTokens: response.usage.output_tokens } };
}

export const CallReview = z.object({
  results: z.array(
    z.object({
      concept_id: z.string(),
      rating: z.number().int().min(1).max(4),
      note: z.string(),
      quiz_item_id: z.string(),
    }),
  ),
  summary: z.string(),
  pending: z.array(z.string()),
  ideas: z.array(z.string()),
  interests: z.array(z.string()),
});
export type CallReview = z.infer<typeof CallReview>;

/** Reads a finished tutor call: results for topics the tutor did not save, and a summary. */
export async function reviewCall(req: {
  topics: string;
  saved: string;
  transcript: string;
  language: string;
}): Promise<{ review: CallReview; usage: DialogueResult["usage"] }> {
  const { LLM_MODEL } = env();
  const response = await client().beta.messages.parse({
    model: LLM_MODEL,
    max_tokens: 3000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "low", format: betaZodOutputFormat(CallReview) },
    system: fill("tutor-review", { topics: req.topics, saved: req.saved, language: req.language }),
    messages: [{ role: "user", content: `<transcript>\n${req.transcript}\n</transcript>` }],
  });
  if (response.stop_reason === "refusal" || !response.parsed_output) throw new Error("The call review came back empty.");
  return { review: response.parsed_output, usage: { inputTokens: response.usage.input_tokens, outputTokens: response.usage.output_tokens } };
}

export function splitSections(text: string, size = SECTION_CHARS): string[] {
  if (text.length <= size) return [text];
  const sections: string[] = [];
  let rest = text;
  while (rest.length > size) {
    const cut = rest.lastIndexOf("\n\n", size);
    const at = cut > size / 2 ? cut : size;
    sections.push(rest.slice(0, at).trim());
    rest = rest.slice(at);
  }
  if (rest.trim()) sections.push(rest.trim());
  return sections;
}

export async function writeDialogue(req: DialogueRequest): Promise<DialogueResult> {
  const { LLM_MODEL } = env();
  const anthropic = client();

  const sections = splitSections(req.chapterText);
  const lines: DialogueLine[] = [];
  const notes: string[] = [];
  const usage = { inputTokens: 0, outputTokens: 0 };
  let summary = "";

  for (const [i, section] of sections.entries()) {
    const position =
      sections.length === 1
        ? "This is the whole chapter."
        : `This is section ${i + 1} of ${sections.length} of the chapter.${summary ? ` Previous summary: ${summary}` : ""}`;
    const response = await anthropic.beta.messages.parse({
      model: LLM_MODEL,
      max_tokens: 16000,
      // Re-runs a declined request on another model inside the same call.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "medium", format: betaZodOutputFormat(SectionScript) },
      system: systemPrompt({ ...req, targetChars: Math.round(req.targetChars / sections.length) }),
      messages: [{ role: "user", content: `${position}\n\n<chapter>\n${section}\n</chapter>` }],
    });
    usage.inputTokens += response.usage.input_tokens;
    usage.outputTokens += response.usage.output_tokens;
    if (response.stop_reason === "refusal") throw new Error("The model declined to script this chapter.");
    if (response.stop_reason === "max_tokens") throw new Error("The script was cut off (max_tokens).");
    const parsed = response.parsed_output;
    if (!parsed || parsed.lines.length === 0) throw new Error("The model returned no dialogue.");
    lines.push(...parsed.lines.filter((l) => l.text.trim()));
    summary = parsed.summary;
    notes.push(parsed.show_notes.trim());
  }
  return { lines, showNotes: notes.filter(Boolean).join("\n\n"), usage };
}
