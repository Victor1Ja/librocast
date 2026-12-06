import { and, eq, gt, inArray, isNull, lt } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { books, chapters, concepts, costLedger, quizItems, tutorCalls, type TutorCallMemory } from "@/lib/db/schema";
import { env } from "@/lib/env";
import { llmUsd } from "@/lib/pipeline/estimate";
import { conversationDetails, type ConversationDetails, recentConversations, TUTOR_MAX_SECONDS } from "@/lib/providers/agents";
import { reviewCall } from "@/lib/providers/llm";
import { languageName } from "@/lib/voices";
import { applyTutorResult } from "./tutor";

/** Finds the conversation of a call the app never closed, by the call id it was started with. */
async function findConversation(call: typeof tutorCalls.$inferSelect): Promise<{ id: string; details: ConversationDetails } | null> {
  for (const c of await recentConversations(call.startedAt)) {
    const details = await conversationDetails(c.conversation_id);
    if (details.conversation_initiation_client_data?.dynamic_variables?.call_id === call.id) return { id: c.conversation_id, details };
  }
  return null;
}

/**
 * Reads a call's transcript after it ends, however it ended (goodbye, time limit, lost line,
 * app closed): saves results for topics discussed but not saved during the call, and writes
 * the summary, length and cost.
 */
export async function processTutorCall(callId: string): Promise<void> {
  const db = getDb();
  const [call] = await db.select().from(tutorCalls).where(eq(tutorCalls.id, callId));
  if (!call || call.processedAt) return;

  let conversationId = call.conversationId;
  let details = conversationId ? await conversationDetails(conversationId) : null;
  if (!details) {
    const found = await findConversation(call);
    if (!found) {
      // A call that never connected leaves no conversation; the job retries for an hour before
      // giving up, in case ElevenLabs has not listed it yet.
      if (Date.now() - call.startedAt.getTime() < 60 * 60_000) throw new Error(`No conversation yet for call ${callId}.`);
      await db.update(tutorCalls).set({ processedAt: new Date() }).where(eq(tutorCalls.id, callId));
      return;
    }
    conversationId = found.id;
    details = found.details;
  }
  if (details.status !== "done" && details.status !== "failed") throw new Error(`Conversation ${conversationId} is ${details.status}.`);

  const turns = details.transcript ?? [];
  const saved = new Set<string>();
  for (const turn of turns) {
    for (const tool of turn.tool_calls ?? []) {
      if (tool.tool_name !== "record_result") continue;
      const conceptId = (JSON.parse(tool.params_as_json) as { concept_id?: string }).concept_id;
      if (conceptId) saved.add(conceptId);
    }
  }
  const pending = call.conceptIds.filter((id) => !saved.has(id));
  const listenerSpoke = turns.some((t) => t.role === "user" && t.message?.trim());

  // ElevenLabs' own summary is in English and describes the agent; ours replaces it when the
  // listener spoke, and a call where they never spoke has nothing to remember.
  let summary: string | null = null;
  let memory: TutorCallMemory | null = null;
  if (listenerSpoke) {
    const planned = await db
      .select({ concept: concepts, chapter: chapters, book: books })
      .from(concepts)
      .innerJoin(chapters, eq(concepts.chapterId, chapters.id))
      .innerJoin(books, eq(chapters.bookId, books.id))
      .where(inArray(concepts.id, call.conceptIds));
    const guide = await db.select().from(quizItems).where(inArray(quizItems.conceptId, call.conceptIds));
    const describe = (id: string) => {
      const p = planned.find((x) => x.concept.id === id);
      if (!p) return null;
      const questions = guide
        .filter((q) => q.conceptId === id)
        .map((q) => `  - (quiz item id: ${q.id}) ${q.question}`)
        .join("\n");
      return `- concept id ${id} (${p.book.title}, ${p.chapter.title}): ${p.concept.name} — ${p.concept.summary}${questions ? `\n${questions}` : ""}`;
    };
    const transcript = turns
      .filter((t) => t.message?.trim())
      .map((t) => `${t.role === "agent" ? "Tutor" : "Listener"}: ${t.message!.trim()}`)
      .join("\n");
    const first = planned[0];
    const { review, usage } = await reviewCall({
      topics: call.conceptIds.map(describe).filter(Boolean).join("\n"),
      saved: [...saved].map((id) => planned.find((p) => p.concept.id === id)?.concept.name ?? id).join(", ") || "none",
      transcript,
      language: languageName(first?.book.language ?? "es"),
    });
    const endedAt = call.endedAt ?? new Date(call.startedAt.getTime() + (details.metadata?.call_duration_secs ?? 0) * 1000);
    for (const r of review.results) {
      if (!pending.includes(r.concept_id)) continue;
      const quizItemId = call.quizItemIds.includes(r.quiz_item_id) ? r.quiz_item_id : null;
      await applyTutorResult(call, r.concept_id, r.rating, r.note.trim() || null, quizItemId, endedAt, "review");
    }
    summary = review.summary.trim() || summary;
    memory = { pending: review.pending, ideas: review.ideas, interests: review.interests };
    if (first) {
      await db.insert(costLedger).values({
        bookId: first.book.id,
        provider: "anthropic-tutor-review",
        unit: "tokens",
        amount: usage.inputTokens + usage.outputTokens,
        estimatedUsd: llmUsd(env().LLM_MODEL, usage.inputTokens, usage.outputTokens).toFixed(4),
      });
    }
  }

  await db
    .update(tutorCalls)
    .set({
      conversationId,
      endedAt: call.endedAt ?? new Date(call.startedAt.getTime() + (details.metadata?.call_duration_secs ?? 0) * 1000),
      durationS: details.metadata?.call_duration_secs ?? call.durationS,
      costUsd: details.metadata?.cost_fiat !== undefined ? details.metadata.cost_fiat.toFixed(4) : call.costUsd,
      summary,
      memory,
      processedAt: new Date(),
    })
    .where(eq(tutorCalls.id, callId));
}

/** Calls from the last two days that should have ended by now but were never processed. */
export async function callsToProcess(now = new Date()): Promise<string[]> {
  const rows = await getDb()
    .select({ id: tutorCalls.id })
    .from(tutorCalls)
    .where(
      and(
        isNull(tutorCalls.processedAt),
        lt(tutorCalls.startedAt, new Date(now.getTime() - (TUTOR_MAX_SECONDS + 5 * 60) * 1000)),
        gt(tutorCalls.startedAt, new Date(now.getTime() - 2 * 86_400_000)),
      ),
    );
  return rows.map((r) => r.id);
}
