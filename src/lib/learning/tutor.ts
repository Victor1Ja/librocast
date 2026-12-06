import { and, eq, gt, inArray } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { quizItems, reviewLogs, tutorCalls, voiceProfiles } from "@/lib/db/schema";
import { conversationDetails, conversationToken, ensureTutorAgent } from "@/lib/providers/agents";
import { defaultVoiceProfile, languageName } from "@/lib/voices";
import { learnedConcepts, updateConcept } from "./concepts";
import { type Rating, review } from "./fsrs";
import { type Level, partnerFor, planCall } from "./mastery";
import { latestReviews } from "./reviews";

/** About eight topics is a ten-minute call. */
const TOPICS_PER_CALL = 8;
/** A call left open longer than this can no longer record results. */
const CALL_TTL_MS = 2 * 60 * 60_000;
const GOAL: Record<Level, string> = {
  new: "recall what stuck, then build it",
  fragile: "easy recall with hints; check the last note",
  progress: "explain why or how",
  solid: "apply to a new case or connect",
};

/**
 * Picks the call's topics from everything learned (planCall: at risk, new, solid to deepen,
 * interleaved) and starts an ElevenLabs conversation about them.
 */
export async function startTutorCall(userId: string) {
  const db = getDb();
  const now = new Date();
  const learned = await learnedConcepts(userId);
  const plan = planCall(learned.map((l) => l.candidate), TOPICS_PER_CALL, now);
  if (plan.length === 0) return null;

  const conceptIds = plan.map((p) => p.id);
  const guide = await db.select().from(quizItems).where(inArray(quizItems.conceptId, conceptIds));
  const brief = plan
    .map((p, i) => {
      const l = learned.find((x) => x.concept.id === p.id)!;
      const questions = guide
        .filter((q) => q.conceptId === p.id)
        .slice(0, 2)
        .map((q) => `- (quiz item id: ${q.id}) ${q.question} | Reference: ${q.answer} | Must contain: ${q.rubric}`)
        .join("\n");
      const partnerId = p.level === "solid" || p.reason === "deepen" ? partnerFor(p.id, learned.map((x) => x.candidate)) : null;
      const partner = partnerId ? learned.find((x) => x.concept.id === partnerId) : null;
      return [
        `Topic ${i + 1} (concept id: ${p.id}; book: ${l.book.title}; chapter: ${l.chapter.title}; level: ${p.level}; goal: ${GOAL[p.level]})`,
        `Idea: ${l.concept.name} — ${l.concept.summary}`,
        l.lastNote ? `Last time: ${l.lastNote}` : null,
        questions ? `Guide questions:\n${questions}` : null,
        partner ? `Connect with: ${partner.concept.name} — ${partner.concept.summary} (${partner.book.title}, ${partner.chapter.title})` : null,
      ]
        .filter(Boolean)
        .join("\n");
    })
    .join("\n\n");

  const first = learned.find((x) => x.concept.id === plan[0].id)!;
  const bookTitles = [...new Set(plan.map((p) => learned.find((x) => x.concept.id === p.id)!.book.title))];
  const language = languageName(first.book.language);
  const [profile] = first.book.voiceProfileId
    ? await db.select().from(voiceProfiles).where(eq(voiceProfiles.id, first.book.voiceProfileId))
    : [await defaultVoiceProfile()];
  const agentId = await ensureTutorAgent(profile.hostAVoice);
  const token = await conversationToken(agentId);

  const [call] = await db
    .insert(tutorCalls)
    .values({ userId, quizItemIds: guide.map((g) => g.id), conceptIds })
    .returning({ id: tutorCalls.id });
  const firstMessage =
    language === "Spanish"
      ? `¡Hola! Hoy repasamos ${plan.length} ideas de ${bookTitles.join(" y ")}. ¿Empezamos?`
      : `Hi! Today we'll go over ${plan.length} ideas from ${bookTitles.join(" and ")}. Shall we start?`;
  return {
    callId: call.id,
    token,
    questionCount: plan.length,
    dynamicVariables: { call_id: call.id, session_brief: brief, language, first_message: firstMessage },
  };
}

/**
 * The agent's record_result webhook: moves the concept's card and, when a guide question was
 * used, that question's schedule too, so the offline quiz and the call stay in step.
 */
export async function recordTutorResult(callId: string, conceptId: string, rating: number, note: string | null, quizItemId: string | null) {
  const db = getDb();
  const [call] = await db.select().from(tutorCalls).where(and(eq(tutorCalls.id, callId), gt(tutorCalls.startedAt, new Date(Date.now() - CALL_TTL_MS))));
  if (!call || !call.conceptIds.includes(conceptId)) return false;
  const now = new Date();
  await updateConcept(call.userId, conceptId, rating, now, note?.trim() || null);
  if (quizItemId && call.quizItemIds.includes(quizItemId)) {
    const g = Math.min(4, Math.max(1, Math.round(rating))) as Rating;
    const [last] = (await latestReviews(call.userId)).filter((r) => r.quizItemId === quizItemId);
    const previous =
      last?.stability && last.difficulty && last.dueAt
        ? { stability: Number(last.stability), difficulty: Number(last.difficulty), due: last.dueAt, lastReview: last.reviewedAt }
        : null;
    const next = review(previous, g, now);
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
        reviewedAt: now,
      })
      .onConflictDoNothing();
  }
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
