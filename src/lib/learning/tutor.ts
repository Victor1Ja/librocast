import { and, eq, gt, inArray, isNotNull } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { books, chapters, concepts, episodeProgress, episodes, quizItems, reviewLogs, tutorCalls, voiceProfiles } from "@/lib/db/schema";
import { conversationDetails, conversationToken, ensureTutorAgent } from "@/lib/providers/agents";
import { defaultVoiceProfile, languageName } from "@/lib/voices";
import { type Rating, review } from "./fsrs";
import { latestReviews } from "./reviews";

/** About eight questions is a ten-minute call. */
const QUESTIONS_PER_CALL = 8;
/** A call left open longer than this can no longer record answers. */
const CALL_TTL_MS = 2 * 60 * 60_000;

/**
 * Picks the call's questions the way the app's quiz does — due reviews first, then new ones
 * from chapters the listener has finished — and starts an ElevenLabs conversation for them.
 */
export async function startTutorCall(userId: string) {
  const db = getDb();
  const now = new Date();
  const schedule = await latestReviews(userId);
  const due = schedule.filter((r) => r.dueAt && r.dueAt <= now).map((r) => r.quizItemId);
  const seen = new Set(schedule.map((r) => r.quizItemId));

  const heard = await db
    .select({ chapterId: chapters.id })
    .from(episodeProgress)
    .innerJoin(episodes, eq(episodes.id, episodeProgress.episodeId))
    .innerJoin(chapters, eq(chapters.id, episodes.chapterId))
    .where(and(eq(episodeProgress.userId, userId), isNotNull(episodeProgress.completedAt)));
  const fresh = heard.length
    ? (await db.select({ id: quizItems.id }).from(quizItems).where(inArray(quizItems.chapterId, heard.map((h) => h.chapterId))))
        .map((q) => q.id)
        .filter((id) => !seen.has(id))
    : [];
  const ids = [...due, ...fresh].slice(0, QUESTIONS_PER_CALL);
  if (ids.length === 0) return null;

  const rows = await db
    .select({ item: quizItems, concept: concepts.name, chapter: chapters.title, book: books })
    .from(quizItems)
    .innerJoin(concepts, eq(concepts.id, quizItems.conceptId))
    .innerJoin(chapters, eq(chapters.id, quizItems.chapterId))
    .innerJoin(books, eq(books.id, chapters.bookId))
    .where(and(inArray(quizItems.id, ids), eq(books.userId, userId)));
  const ordered = ids.map((id) => rows.find((r) => r.item.id === id)).filter((r) => r !== undefined);

  const brief = ordered
    .map(
      (r, i) =>
        `Question ${i + 1} (id: ${r.item.id}; book: ${r.book.title}; chapter: ${r.chapter}; concept: ${r.concept})\n` +
        `Question: ${r.item.question}\nReference answer: ${r.item.answer}\nMust contain: ${r.item.rubric}`,
    )
    .join("\n\n");
  const bookTitles = [...new Set(ordered.map((r) => r.book.title))];
  const language = languageName(ordered[0].book.language);

  const firstBook = ordered[0].book;
  const [profile] = firstBook.voiceProfileId
    ? await db.select().from(voiceProfiles).where(eq(voiceProfiles.id, firstBook.voiceProfileId))
    : [await defaultVoiceProfile()];
  const agentId = await ensureTutorAgent(profile.hostAVoice);
  const token = await conversationToken(agentId);

  const [call] = await db
    .insert(tutorCalls)
    .values({ userId, quizItemIds: ordered.map((r) => r.item.id) })
    .returning({ id: tutorCalls.id });
  const firstMessage =
    language === "Spanish"
      ? `¡Hola! Hoy repasamos ${ordered.length} ideas de ${bookTitles.join(" y ")}. ¿Empezamos?`
      : `Hi! Today we'll go over ${ordered.length} ideas from ${bookTitles.join(" and ")}. Shall we start?`;
  return {
    callId: call.id,
    token,
    questionCount: ordered.length,
    dynamicVariables: { call_id: call.id, session_brief: brief, language, first_message: firstMessage },
  };
}

/** The agent's record_answer webhook: schedules the question with FSRS, like the app would. */
export async function recordTutorAnswer(callId: string, quizItemId: string, rating: number) {
  const db = getDb();
  const [call] = await db.select().from(tutorCalls).where(and(eq(tutorCalls.id, callId), gt(tutorCalls.startedAt, new Date(Date.now() - CALL_TTL_MS))));
  if (!call || !call.quizItemIds.includes(quizItemId)) return false;
  const g = Math.min(4, Math.max(1, Math.round(rating))) as Rating;
  const [last] = (await latestReviews(call.userId)).filter((r) => r.quizItemId === quizItemId);
  const previous =
    last?.stability && last.difficulty && last.dueAt
      ? { stability: Number(last.stability), difficulty: Number(last.difficulty), due: last.dueAt, lastReview: last.reviewedAt }
      : null;
  const next = review(previous, g);
  await db
    .insert(reviewLogs)
    .values({
      userId: call.userId,
      quizItemId,
      rating: g,
      stability: next.stability.toFixed(4),
      difficulty: next.difficulty.toFixed(4),
      dueAt: next.due,
      // One result per question per call; the agent retrying the webhook does not double it.
      clientId: `tutor:${callId}:${quizItemId}`,
      reviewedAt: next.lastReview,
    })
    .onConflictDoNothing();
  return true;
}

/** Called by the app on hang-up: links the conversation and keeps its length, cost and summary. */
export async function endTutorCall(userId: string, callId: string, conversationId: string | null) {
  const db = getDb();
  const [call] = await db.select().from(tutorCalls).where(and(eq(tutorCalls.id, callId), eq(tutorCalls.userId, userId)));
  if (!call) return;
  let details: Awaited<ReturnType<typeof conversationDetails>> | null = null;
  if (conversationId) details = await conversationDetails(conversationId).catch(() => null);
  await db
    .update(tutorCalls)
    .set({
      conversationId,
      endedAt: new Date(),
      durationS: details?.metadata?.call_duration_secs ?? null,
      costUsd: details?.metadata?.cost_fiat !== undefined ? details.metadata.cost_fiat.toFixed(4) : null,
      summary: details?.analysis?.transcript_summary ?? null,
    })
    .where(eq(tutorCalls.id, callId));
}
