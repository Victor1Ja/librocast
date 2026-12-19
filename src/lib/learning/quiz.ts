import { and, eq, inArray } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { books, chapters, concepts, costLedger, quizItems, voiceProfiles } from "@/lib/db/schema";
import { env } from "@/lib/env";
import { CREDITS, creditsUsd, llmUsd } from "@/lib/pipeline/estimate";
import { parseStyle, QUIZ_PROMPT_VERSION, type QuizBank, writeQuiz } from "@/lib/providers/llm";
import { blockKey, synthesizeBlock } from "@/lib/providers/tts";
import { keys } from "@/lib/storage/keys";
import { exists, getText, putObject } from "@/lib/storage/s3";
import { defaultVoiceProfile, languageName } from "@/lib/voices";

/**
 * Writes and voices a chapter's quiz bank (plan 007). Every step is cached — the model's
 * answer in the bucket, each voiced line by content hash — so a retry after a restart resumes
 * without paying again.
 */
export async function generateQuiz(chapterId: string): Promise<void> {
  const db = getDb();
  const [chapter] = await db.select().from(chapters).where(eq(chapters.id, chapterId));
  if (!chapter) return;
  const [book] = await db.select().from(books).where(eq(books.id, chapter.bookId));
  try {
    await db.update(chapters).set({ quizStatus: "queued", quizError: null }).where(eq(chapters.id, chapterId));
    const { LLM_MODEL, ELEVENLABS_MODEL, ELEVENLABS_USD_PER_1K_CREDITS } = env();

    // 1. Concepts and questions, once per prompt version.
    const bankKey = keys.quiz(book.id, chapter.index, QUIZ_PROMPT_VERSION);
    const cached = await getText(bankKey);
    let bank: QuizBank;
    if (cached) {
      bank = JSON.parse(cached) as QuizBank;
    } else {
      const text = await getText(chapter.textKey);
      if (!text) throw new Error("Chapter text is missing from storage.");
      const result = await writeQuiz({
        bookTitle: book.title,
        bookAuthor: book.author,
        chapterTitle: chapter.title,
        chapterText: text,
        language: languageName(book.language),
      });
      bank = result.bank;
      await putObject(bankKey, JSON.stringify(bank), "application/json");
      await db.insert(costLedger).values({
        bookId: book.id,
        chapterId,
        provider: "anthropic-quiz",
        unit: "tokens",
        amount: result.usage.inputTokens + result.usage.outputTokens,
        estimatedUsd: llmUsd(LLM_MODEL, result.usage.inputTokens, result.usage.outputTokens).toFixed(4),
      });
    }

    // 2. Store it, replacing an older bank of the same chapter.
    const existing = await db.select({ id: quizItems.id, v: quizItems.promptVersion }).from(quizItems).where(eq(quizItems.chapterId, chapterId));
    if (existing.length === 0 || existing.some((e) => e.v !== QUIZ_PROMPT_VERSION)) {
      await db.transaction(async (tx) => {
        await tx.delete(concepts).where(eq(concepts.chapterId, chapterId));
        const saved = await tx
          .insert(concepts)
          .values(bank.concepts.map((c) => ({ chapterId, name: c.name, summary: c.summary })))
          .returning({ id: concepts.id, name: concepts.name });
        const byName = new Map(saved.map((c) => [c.name.trim().toLowerCase(), c.id]));
        const items = bank.items.map((item) => ({
          chapterId,
          // A question naming an unknown concept is filed under the first one rather than lost.
          conceptId: byName.get(item.concept.trim().toLowerCase()) ?? saved[0].id,
          question: item.question,
          answer: item.answer,
          rubric: item.rubric,
          difficulty: item.difficulty,
          promptVersion: QUIZ_PROMPT_VERSION,
        }));
        if (items.length) await tx.insert(quizItems).values(items);
      });
    }

    // 3. Voice each question (host A) and answer (host B) so the phone only plays audio.
    const [profile] = book.voiceProfileId
      ? await db.select().from(voiceProfiles).where(eq(voiceProfiles.id, book.voiceProfileId))
      : [await defaultVoiceProfile()];
    const voiceA = book.hostAVoice ?? profile.hostAVoice;
    const voiceB = book.hostBVoice ?? profile.hostBVoice;
    const stability = parseStyle(book.style)?.voice_stability;
    const items = await db.select().from(quizItems).where(eq(quizItems.chapterId, chapterId));
    let paidChars = 0;
    for (const item of items) {
      const voiced: Partial<typeof quizItems.$inferInsert> = {};
      for (const [field, text, voiceId] of [
        ["questionAudioKey", item.question, voiceA],
        ["answerAudioKey", item.answer, voiceB],
      ] as const) {
        const block = [{ text, voiceId }];
        const context = stability !== undefined ? { stability } : {};
        const key = keys.segment(blockKey(block, ELEVENLABS_MODEL, book.language, context));
        if (!(await exists(key))) {
          await putObject(key, (await synthesizeBlock(block, book.language, context)).audio, "audio/mpeg");
          paidChars += text.length;
        }
        voiced[field] = key;
      }
      await db.update(quizItems).set(voiced).where(eq(quizItems.id, item.id));
    }
    if (paidChars > 0) {
      await db.insert(costLedger).values({
        bookId: book.id,
        chapterId,
        provider: "elevenlabs-quiz",
        unit: "chars",
        amount: paidChars,
        estimatedUsd: creditsUsd(paidChars * CREDITS.perChar, ELEVENLABS_USD_PER_1K_CREDITS).toFixed(4),
      });
    }
    await db.update(chapters).set({ quizStatus: "ready", quizError: null }).where(eq(chapters.id, chapterId));
  } catch (error) {
    await db
      .update(chapters)
      .set({ quizStatus: "failed", quizError: error instanceof Error ? error.message : String(error) })
      .where(eq(chapters.id, chapterId));
    throw error;
  }
}

/** Marks chapters as waiting for a quiz; the caller sends the jobs. Only chapters with an episode. */
export async function queueQuizzes(bookId: string, chapterIds?: string[]): Promise<string[]> {
  const db = getDb();
  const rows = await db
    .update(chapters)
    .set({ quizStatus: "queued", quizError: null })
    .where(
      and(
        eq(chapters.bookId, bookId),
        inArray(chapters.quizStatus, ["none", "failed"]),
        ...(chapterIds ? [inArray(chapters.id, chapterIds)] : []),
      ),
    )
    .returning({ id: chapters.id, feedEpisodeId: chapters.feedEpisodeId });
  const ready = rows.filter((r) => r.feedEpisodeId).map((r) => r.id);
  // Chapters without an episode yet go back; their quiz follows the episode.
  const later = rows.filter((r) => !r.feedEpisodeId).map((r) => r.id);
  if (later.length) await db.update(chapters).set({ quizStatus: "none" }).where(inArray(chapters.id, later));
  return ready;
}
