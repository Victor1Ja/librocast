import { and, desc, eq, inArray } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { conceptMastery, concepts, quizItems, reviewLogs, voiceNotes } from "@/lib/db/schema";
import { searchSources } from "@/lib/rag/search";
import { toCard } from "./concepts";
import { level, recall } from "./mastery";
import { openCall } from "./tutor";

/** Longest fragment handed back to the agent: enough to quote, short enough to keep turns fast. */
const QUOTE_CHARS = 900;

/** search_book: passages from the listener's own books, best first. */
export async function toolSearch(callId: string, query: string) {
  const call = await openCall(callId);
  if (!call) return null;
  const results = await searchSources(call.userId, query, { topK: 3 });
  return {
    results: results.map((r) => ({
      source: r.source,
      section: r.kind === "card" ? "Ficha del libro" : `Capítulo ${r.sectionIndex}: ${r.sectionTitle}`,
      text: r.content.length > QUOTE_CHARS ? `${r.content.slice(0, QUOTE_CHARS)}…` : r.content,
    })),
  };
}

/** concept_history: how the listener has done on a concept, to pick up past mistakes. */
export async function toolHistory(callId: string, conceptId: string) {
  const call = await openCall(callId);
  if (!call) return null;
  const db = getDb();
  const [concept] = await db.select().from(concepts).where(eq(concepts.id, conceptId));
  if (!concept) return { error: "Unknown concept." };
  const [row] = await db
    .select()
    .from(conceptMastery)
    .where(and(eq(conceptMastery.userId, call.userId), eq(conceptMastery.conceptId, conceptId)));
  const items = await db.select().from(quizItems).where(eq(quizItems.conceptId, conceptId));
  const answers = items.length
    ? await db
        .select({ quizItemId: reviewLogs.quizItemId, rating: reviewLogs.rating, at: reviewLogs.reviewedAt })
        .from(reviewLogs)
        .where(and(eq(reviewLogs.userId, call.userId), inArray(reviewLogs.quizItemId, items.map((i) => i.id))))
        .orderBy(desc(reviewLogs.reviewedAt))
        .limit(6)
    : [];
  const card = row ? toCard(row) : null;
  return {
    concept: concept.name,
    level: level(card),
    recall_today: card ? Math.round(recall(card) * 100) : null,
    reviews: row?.reviews ?? 0,
    times_forgotten: row?.lapses ?? 0,
    last_note: row?.lastNote ?? null,
    recent_answers: answers.map((a) => ({
      question: items.find((i) => i.id === a.quizItemId)?.question,
      rating: a.rating,
      date: a.at.toISOString().slice(0, 10),
    })),
  };
}

/** save_note: something the listener wants kept, shown on the Notes page. */
export async function toolNote(callId: string, text: string) {
  const call = await openCall(callId);
  if (!call) return null;
  const now = new Date();
  await getDb()
    .insert(voiceNotes)
    .values({
      userId: call.userId,
      audioKey: null,
      transcript: text.trim(),
      status: "transcribed",
      clientId: `tutor:${callId}:${now.getTime()}`,
      recordedAt: now,
    });
  return { saved: true };
}
