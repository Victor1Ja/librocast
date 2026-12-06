/**
 * How well each concept is held, and which concepts a tutor call should cover (plan 007).
 * Pure functions, so the policy is testable and the same everywhere it is shown.
 */

const DAY = 86_400_000;
const FACTOR = 19 / 81;
const DECAY = -0.5;

export type ConceptCard = { stability: number; difficulty: number; dueAt: Date; lastReviewedAt: Date; reviews: number; lapses: number };
export type Level = "new" | "fragile" | "progress" | "solid";

/** Probability of recalling it now (FSRS forgetting curve). */
export function recall(card: ConceptCard, now = new Date()): number {
  const elapsed = Math.max(0, (now.getTime() - card.lastReviewedAt.getTime()) / DAY);
  return Math.pow(1 + (FACTOR * elapsed) / card.stability, DECAY);
}

/**
 * - new: never reviewed;
 * - fragile: under 70% chance of recalling it today;
 * - solid: over 90% today and it would last three weeks or more;
 * - progress: everything in between.
 */
export function level(card: ConceptCard | null, now = new Date()): Level {
  if (!card) return "new";
  const r = recall(card, now);
  if (r < 0.7) return "fragile";
  if (r >= 0.9 && card.stability >= 21) return "solid";
  return "progress";
}

export type CandidateConcept = {
  id: string;
  chapterId: string;
  bookId: string;
  card: ConceptCard | null;
  /** When its chapter's episode was finished; newer learning is introduced first. */
  learnedAt: Date;
};

export type Pick = { id: string; level: Level; reason: "at_risk" | "new" | "deepen" };

/**
 * The concepts for one call: about half at risk (lowest recall first), a quarter new from
 * recently finished chapters, a quarter solid ones to deepen rather than repeat. Slots one
 * group cannot fill go to the others. The order interleaves chapters, so the call never stays
 * on one chapter twice in a row when it can avoid it.
 */
export function planCall(concepts: CandidateConcept[], size = 8, now = new Date()): Pick[] {
  const withLevel = concepts.map((c) => ({ ...c, level: level(c.card, now), r: c.card ? recall(c.card, now) : 0 }));
  const atRisk = withLevel
    .filter((c) => c.level === "fragile" || (c.level === "progress" && c.card && c.card.dueAt <= now))
    .sort((a, b) => a.r - b.r);
  const fresh = withLevel.filter((c) => c.level === "new").sort((a, b) => b.learnedAt.getTime() - a.learnedAt.getTime());
  // Solid concepts least recently touched first, so deepening rotates across the library.
  const solid = withLevel
    .filter((c) => c.level === "solid" || (c.level === "progress" && c.card && c.card.dueAt > now))
    .sort((a, b) => (a.card?.lastReviewedAt.getTime() ?? 0) - (b.card?.lastReviewedAt.getTime() ?? 0));

  const quota = { at_risk: Math.ceil(size * 0.5), new: Math.floor(size * 0.25), deepen: size - Math.ceil(size * 0.5) - Math.floor(size * 0.25) };
  const pools = { at_risk: atRisk, new: fresh, deepen: solid } as const;
  const picked: (typeof withLevel[number] & { reason: Pick["reason"] })[] = [];
  const take = (reason: Pick["reason"], n: number) => {
    for (const c of pools[reason]) {
      if (n <= 0) break;
      if (picked.some((p) => p.id === c.id)) continue;
      picked.push({ ...c, reason });
      n--;
    }
  };
  take("at_risk", quota.at_risk);
  take("new", quota.new);
  take("deepen", quota.deepen);
  // Unused slots: more at risk first, then new, then deepen.
  for (const reason of ["at_risk", "new", "deepen"] as const) take(reason, size - picked.length);

  // Interleave: never the same chapter twice in a row when another is left.
  const ordered: typeof picked = [];
  const left = [...picked];
  while (left.length) {
    const prev = ordered.at(-1)?.chapterId;
    const i = left.findIndex((c) => c.chapterId !== prev);
    ordered.push(left.splice(i === -1 ? 0 : i, 1)[0]);
  }
  return ordered.map((c) => ({ id: c.id, level: c.level, reason: c.reason }));
}

/** A concept from another chapter to connect a solid one with, preferring another book. */
export function partnerFor(conceptId: string, concepts: CandidateConcept[]): string | null {
  const self = concepts.find((c) => c.id === conceptId);
  if (!self) return null;
  const others = concepts.filter((c) => c.chapterId !== self.chapterId && c.card);
  const otherBook = others.filter((c) => c.bookId !== self.bookId);
  const pool = otherBook.length ? otherBook : others;
  if (!pool.length) return null;
  // Deterministic per concept, so a retry of the same call proposes the same link.
  const hash = [...conceptId].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7);
  return pool[hash % pool.length].id;
}
