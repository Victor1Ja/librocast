import { learnedConcepts } from "./concepts";
import { level, recall } from "./mastery";

/** Every learned concept with its level, for the web Progress page and the app. */
export async function masteryView(userId: string, now = new Date()) {
  const learned = await learnedConcepts(userId);
  return learned
    .map((l) => ({
      id: l.concept.id,
      name: l.concept.name,
      summary: l.concept.summary,
      bookId: l.book.id,
      book: l.book.title,
      chapterIndex: l.chapter.index,
      chapter: l.chapter.title,
      level: level(l.card, now),
      recall: l.card ? recall(l.card, now) : null,
      dueAt: l.card?.dueAt ?? null,
      lastNote: l.lastNote,
    }))
    .sort((a, b) => a.book.localeCompare(b.book) || a.chapterIndex - b.chapterIndex);
}
