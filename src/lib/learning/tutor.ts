import { and, desc, eq, gt, gte, inArray, isNotNull, sql } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { quizItems, reviewLogs, tutorCalls, type TutorCallResult, voiceProfiles } from "@/lib/db/schema";
import { enqueueTutorProcess } from "@/lib/jobs/queue";
import { conversationDetails, conversationToken, ensureTutorAgent, TUTOR_MAX_SECONDS } from "@/lib/providers/agents";
import { defaultVoiceProfile, languageName } from "@/lib/voices";
import { learnedConcepts, updateConcept } from "./concepts";
import { type Rating, review } from "./fsrs";
import { type Level, partnerFor, planCall } from "./mastery";
import { latestReviews } from "./reviews";

/** About eight topics is a ten-minute call; more_topics adds more if time is left. */
const TOPICS_PER_CALL = 8;
/** A call left open longer than this can no longer record results. */
const CALL_TTL_MS = 2 * 60 * 60_000;
const GOAL: Record<Level, string> = {
  new: "recall what stuck, then build it",
  fragile: "easy recall with hints; check the last note",
  progress: "explain why or how",
  solid: "apply to a new case or connect",
};

type Learned = Awaited<ReturnType<typeof learnedConcepts>>;

/** The prompt text for a list of topics, numbered from `from`, with up to two guide questions each. */
async function topicBrief(plan: ReturnType<typeof planCall>, learned: Learned, from: number) {
  const guide = await getDb().select().from(quizItems).where(inArray(quizItems.conceptId, plan.map((p) => p.id)));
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
        `Topic ${from + i} (concept id: ${p.id}; book: ${l.book.title}; chapter: ${l.chapter.title}; level: ${p.level}; goal: ${GOAL[p.level]})`,
        `Idea: ${l.concept.name} — ${l.concept.summary}`,
        l.lastNote ? `Last time: ${l.lastNote}` : null,
        questions ? `Guide questions:\n${questions}` : null,
        partner ? `Connect with: ${partner.concept.name} — ${partner.concept.summary} (${partner.book.title}, ${partner.chapter.title})` : null,
      ]
        .filter(Boolean)
        .join("\n");
    })
    .join("\n\n");
  return { brief, guideIds: guide.filter((g) => plan.some((p) => p.id === g.conceptId)).map((g) => g.id) };
}

/** A call still open (two hours), or null; every tool the agent calls goes through this. */
export async function openCall(callId: string) {
  const [call] = await getDb()
    .select()
    .from(tutorCalls)
    .where(and(eq(tutorCalls.id, callId), gt(tutorCalls.startedAt, new Date(Date.now() - CALL_TTL_MS))));
  return call ?? null;
}

/** The agent's more_topics tool: four more topics by the same policy, skipping those already covered. */
export async function moreTopics(callId: string) {
  const call = await openCall(callId);
  if (!call) return null;
  const learned = (await learnedConcepts(call.userId)).filter((l) => !call.conceptIds.includes(l.concept.id));
  const plan = planCall(learned.map((l) => l.candidate), 4);
  if (plan.length === 0) return { brief: "There is nothing else learned to review today.", count: 0 };
  const { brief, guideIds } = await topicBrief(plan, learned, call.conceptIds.length + 1);
  await getDb()
    .update(tutorCalls)
    .set({ conceptIds: [...call.conceptIds, ...plan.map((p) => p.id)], quizItemIds: [...call.quizItemIds, ...guideIds] })
    .where(eq(tutorCalls.id, callId));
  return { brief, count: plan.length };
}

/** How many earlier calls the tutor remembers. */
const CALLS_REMEMBERED = 3;
/** Shorter calls were hung up at the start: nothing to remember or list. */
export const MIN_CALL_SECONDS = 60;

/**
 * What the tutor should remember from the last calls: summary, what was left open, the
 * listener's own ideas and what they wanted to explore. Plain text for the prompt.
 */
export async function callMemory(userId: string, language: string): Promise<string> {
  const calls = await getDb()
    .select()
    .from(tutorCalls)
    .where(and(eq(tutorCalls.userId, userId), isNotNull(tutorCalls.processedAt), isNotNull(tutorCalls.summary), gte(tutorCalls.durationS, MIN_CALL_SECONDS)))
    .orderBy(desc(tutorCalls.startedAt))
    .limit(CALLS_REMEMBERED);
  if (calls.length === 0) return "This is the first call.";
  const day = new Intl.DateTimeFormat(language === "Spanish" ? "es" : "en", { weekday: "long", day: "numeric", month: "long" });
  return calls
    .map((c) => {
      const m = c.memory;
      return [
        `Call of ${day.format(c.startedAt)} (${Math.round((c.durationS ?? 0) / 60)} min): ${c.summary}`,
        m?.pending.length ? `Left open: ${m.pending.join("; ")}` : null,
        m?.ideas.length ? `Their ideas: ${m.ideas.join("; ")}` : null,
        m?.interests.length ? `Wanted to explore: ${m.interests.join("; ")}` : null,
      ]
        .filter(Boolean)
        .join("\n");
    })
    .join("\n\n");
}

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
  const { brief, guideIds } = await topicBrief(plan, learned, 1);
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
    .values({ userId, quizItemIds: guideIds, conceptIds })
    .returning({ id: tutorCalls.id });
  const firstMessage =
    language === "Spanish"
      ? `¡Hola! Hoy repasamos ${plan.length} ideas de ${bookTitles.join(" y ")}. ¿Empezamos?`
      : `Hi! Today we'll go over ${plan.length} ideas from ${bookTitles.join(" and ")}. Shall we start?`;
  return {
    callId: call.id,
    token,
    questionCount: plan.length,
    dynamicVariables: {
      call_id: call.id,
      session_brief: brief,
      call_memory: await callMemory(userId, language),
      language,
      first_message: firstMessage,
    },
  };
}

/**
 * The agent's record_result webhook: moves the concept's card and, when a guide question was
 * used, that question's schedule too, so the offline quiz and the call stay in step.
 */
export async function recordTutorResult(callId: string, conceptId: string, rating: number, note: string | null, quizItemId: string | null) {
  const call = await openCall(callId);
  if (!call || !call.conceptIds.includes(conceptId)) return null;
  await applyTutorResult(call, conceptId, rating, note, quizItemId, new Date());
  return { minutesLeft: Math.max(0, Math.round((call.startedAt.getTime() + TUTOR_MAX_SECONDS * 1000 - Date.now()) / 60_000)) };
}

/** Moves the concept's card, and the guide question's schedule when one was used. */
export async function applyTutorResult(
  call: typeof tutorCalls.$inferSelect,
  conceptId: string,
  rating: number,
  note: string | null,
  quizItemId: string | null,
  now: Date,
  by: TutorCallResult["by"] = "tutor",
) {
  const db = getDb();
  const callId = call.id;
  const result: TutorCallResult = { conceptId, rating, note: note?.trim() || null, by };
  await db
    .update(tutorCalls)
    .set({ results: sql`${tutorCalls.results} || ${JSON.stringify([result])}::jsonb` })
    .where(eq(tutorCalls.id, callId));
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
}

/**
 * Called by the app on hang-up: links the conversation and keeps its length and cost. The
 * transcript is read a minute later by a worker job, once ElevenLabs has finished with it.
 */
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
    })
    .where(eq(tutorCalls.id, callId));
  await enqueueTutorProcess(callId);
}
