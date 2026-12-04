/**
 * Release schedule rules (plan 005), kept free of I/O so they can be tested directly.
 * Mode "generic" follows a calendar; mode "librocast" adapts to listening from the iPhone app.
 */

/** Spoken Spanish/English dialogue runs at about 15 characters a second. */
export const DIALOGUE_CHARS_PER_MINUTE = 900;
/** Released and not heard after this long counts as heard, so the calendar never stalls. */
export const WAITING_EXPIRY_DAYS = 7;
/** Generation takes minutes; scheduling this far ahead leaves room for retries. */
export const LEAD_MINUTES = 120;

export type CalendarSettings = {
  timeZone: string;
  releaseTime: string; // "HH:MM"
  releaseDays: number[]; // 0 = Sunday
  episodesPerRelease: number;
  waitingCap: number;
};

// ---------- Time zones (Intl only, no dependency) ----------

/** The wall-clock parts of `date` in `timeZone`. */
export function zonedParts(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    weekday: "short",
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "0";
  const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  return {
    year: Number(get("year")),
    month: Number(get("month")),
    day: Number(get("day")),
    hour: Number(get("hour")),
    minute: Number(get("minute")),
    second: Number(get("second")),
    weekday: weekdays.indexOf(get("weekday")),
  };
}

/** The instant when the clock in `timeZone` shows the given local date and time. */
export function zonedTime(year: number, month: number, day: number, hour: number, minute: number, timeZone: string): Date {
  const guess = Date.UTC(year, month - 1, day, hour, minute);
  // Two passes settle the offset even on daylight-saving days.
  let utc = guess;
  for (let i = 0; i < 2; i++) {
    const p = zonedParts(new Date(utc), timeZone);
    const shown = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
    utc += guess - shown;
  }
  return new Date(utc);
}

export function startOfMonth(now: Date, timeZone: string): Date {
  const p = zonedParts(now, timeZone);
  return zonedTime(p.year, p.month, 1, 0, 0, timeZone);
}

function parseTime(hhmm: string): { hour: number; minute: number } {
  const [h, m] = hhmm.split(":").map(Number);
  return { hour: Math.min(23, Math.max(0, h || 0)), minute: Math.min(59, Math.max(0, m || 0)) };
}

/** The next release instant at or after `now` on an allowed weekday; null if no day is allowed. */
export function nextRelease(now: Date, s: Pick<CalendarSettings, "timeZone" | "releaseTime" | "releaseDays">): Date | null {
  if (s.releaseDays.length === 0) return null;
  const { hour, minute } = parseTime(s.releaseTime);
  const today = zonedParts(now, s.timeZone);
  for (let d = 0; d <= 7; d++) {
    const local = new Date(Date.UTC(today.year, today.month - 1, today.day + d));
    if (!s.releaseDays.includes(local.getUTCDay())) continue;
    const at = zonedTime(local.getUTCFullYear(), local.getUTCMonth() + 1, local.getUTCDate(), hour, minute, s.timeZone);
    if (at.getTime() >= now.getTime()) return at;
  }
  return null;
}

// ---------- Calendar mode ----------

export type BookCandidate = {
  bookId: string;
  priority: number;
  /** Chapters still to generate, in order. */
  remaining: number;
  /** Chapters released or scheduled in the last week, so busy books yield their turn. */
  recentReleases: number;
};

/**
 * How many episodes the calendar releases at the next slot: the configured number, minus
 * what is already waiting unheard or already scheduled, never below zero.
 */
export function calendarCount(s: CalendarSettings, waitingUnheard: number, alreadyScheduled: number): number {
  return Math.max(0, Math.min(s.episodesPerRelease - alreadyScheduled, s.waitingCap - waitingUnheard - alreadyScheduled));
}

/**
 * Round-robin across books in rotation: the book with the fewest recent releases goes first,
 * then priority; one chapter per book per turn. Returns book ids, repeated when a book gives
 * more than one chapter; the caller takes that many of its next chapters in order.
 */
export function roundRobin(books: BookCandidate[], count: number): string[] {
  const pools = books
    .filter((b) => b.remaining > 0)
    .map((b) => ({ ...b, left: b.remaining }))
    .sort((a, b) => a.recentReleases - b.recentReleases || a.priority - b.priority);
  const picked: string[] = [];
  while (picked.length < count && pools.some((p) => p.left > 0)) {
    for (const p of pools) {
      if (picked.length >= count) break;
      if (p.left > 0) {
        picked.push(p.bookId);
        p.left -= 1;
      }
    }
  }
  return picked;
}

// ---------- Budget ----------

/** Chapters (by estimated cost, in order) that fit in what is left of the month's budget. */
export function withinBudget<T extends { usd: number }>(items: T[], budgetUsd: number, spentUsd: number): { fit: T[]; held: T[] } {
  let left = budgetUsd - spentUsd;
  const fit: T[] = [];
  const held: T[] = [];
  for (const item of items) {
    if (item.usd <= left) {
      fit.push(item);
      left -= item.usd;
    } else {
      held.push(item);
    }
  }
  return { fit, held };
}

// ---------- Adaptive mode ----------

export type ListenEvent = {
  episodeId: string;
  kind: string;
  positionS: number;
  occurredAt: Date;
};

export type Profile = {
  /** Days with any listening in the window; below 3 the policy uses the cold start. */
  activeDays: number;
  /** Average minutes heard per weekday (0 = Sunday). */
  minutesByWeekday: number[];
  /** The hour listening usually starts, per weekday. */
  windowHourByWeekday: number[];
  /** Median session length in minutes. */
  typicalSessionMinutes: number;
};

const DEFAULT_WINDOW_HOUR = 8;
const DEFAULT_SESSION_MINUTES = 20;
const SESSION_GAP_MS = 5 * 60_000;

export type Session = { episodeId: string; start: Date; minutes: number };

/** Listening sessions: consecutive events on one episode with no gap over five minutes. */
export function listeningSessions(events: ListenEvent[]): Session[] {
  const sorted = events
    .filter((e) => e.kind !== "downloaded")
    .sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime());
  const done: Session[] = [];
  const open = new Map<string, { start: Date; from: number; to: number; last: number }>();
  const close = (episodeId: string, s: { start: Date; from: number; to: number }) =>
    done.push({ episodeId, start: s.start, minutes: Math.max(0, s.to - s.from) / 60 });
  for (const e of sorted) {
    const s = open.get(e.episodeId);
    if (s && e.occurredAt.getTime() - s.last <= SESSION_GAP_MS) {
      s.to = Math.max(s.to, e.positionS);
      s.from = Math.min(s.from, e.positionS);
      s.last = e.occurredAt.getTime();
    } else {
      if (s) close(e.episodeId, s);
      open.set(e.episodeId, { start: e.occurredAt, from: e.positionS, to: e.positionS, last: e.occurredAt.getTime() });
    }
  }
  for (const [episodeId, s] of open) close(episodeId, s);
  return done;
}

/** Listening profile from the last four weeks of events. */
export function buildProfile(events: ListenEvent[], now: Date, timeZone: string, weeks = 4): Profile {
  const since = now.getTime() - weeks * 7 * 86_400_000;
  const recent = events.filter((e) => e.occurredAt.getTime() >= since);

  const sessions = listeningSessions(recent);
  const minutesByDay = new Map<string, { weekday: number; minutes: number }>();
  const startsByWeekday: number[][] = Array.from({ length: 7 }, () => []);
  const lengths: number[] = [];
  for (const s of sessions) {
    const minutes = s.minutes;
    if (minutes < 0.5) continue;
    const p = zonedParts(s.start, timeZone);
    const key = `${p.year}-${p.month}-${p.day}`;
    const day = minutesByDay.get(key) ?? { weekday: p.weekday, minutes: 0 };
    day.minutes += minutes;
    minutesByDay.set(key, day);
    startsByWeekday[p.weekday].push(p.hour);
    lengths.push(minutes);
  }

  const minutesByWeekday = Array.from({ length: 7 }, (_, wd) => {
    const total = [...minutesByDay.values()].filter((d) => d.weekday === wd).reduce((sum, d) => sum + d.minutes, 0);
    return total / weeks;
  });
  const allStarts = startsByWeekday.flat();
  const overallHour = allStarts.length ? mode(allStarts) : DEFAULT_WINDOW_HOUR;
  const windowHourByWeekday = startsByWeekday.map((hours) => (hours.length ? mode(hours) : overallHour));
  lengths.sort((a, b) => a - b);
  const typicalSessionMinutes = lengths.length ? lengths[Math.floor(lengths.length / 2)] : DEFAULT_SESSION_MINUTES;

  return { activeDays: minutesByDay.size, minutesByWeekday, windowHourByWeekday, typicalSessionMinutes };
}

function mode(values: number[]): number {
  const counts = new Map<number, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0];
}

/** The next listening window (start hour on its weekday) after `now`. */
export function nextWindow(now: Date, profile: Profile, timeZone: string): Date {
  const today = zonedParts(now, timeZone);
  for (let d = 0; d <= 7; d++) {
    const local = new Date(Date.UTC(today.year, today.month - 1, today.day + d));
    const wd = local.getUTCDay();
    // A weekday with no listening history still gets a window, at the usual hour.
    const at = zonedTime(local.getUTCFullYear(), local.getUTCMonth() + 1, local.getUTCDate(), profile.windowHourByWeekday[wd], 0, timeZone);
    if (at.getTime() > now.getTime()) return at;
  }
  return new Date(now.getTime() + 86_400_000);
}

/**
 * Minutes that should be ready and unheard: what is usually heard from now until the next
 * window, plus one session so there is always something to press play on.
 */
export function bufferTarget(now: Date, profile: Profile, timeZone: string): number {
  const window = nextWindow(now, profile, timeZone);
  const days = Math.max(1, Math.ceil((window.getTime() - now.getTime()) / 86_400_000));
  const today = zonedParts(now, timeZone).weekday;
  let expected = 0;
  for (let d = 0; d < days; d++) expected += profile.minutesByWeekday[(today + d) % 7];
  return expected + profile.typicalSessionMinutes;
}

/** When to release the next episode: an hour before the next window, or now if that has passed. */
export function releaseTime(now: Date, profile: Profile, timeZone: string): Date {
  const at = new Date(nextWindow(now, profile, timeZone).getTime() - 60 * 60_000);
  return at.getTime() > now.getTime() ? at : now;
}

export type BookStats = {
  bookId: string;
  priority: number;
  /** Released episodes in the last four weeks, and how many of them were heard. */
  released: number;
  heard: number;
  unheardWaiting: number;
  lastListenedAt: Date | null;
  /** The book of the most recently scheduled chapter, for variety. */
  lastScheduled: boolean;
  hasNextChapter: boolean;
};

export type ScoredBook = { bookId: string; score: number; abandoned: boolean };

/**
 * Engagement (completion, recent listening, a prior for new books) + variety + the author's
 * priority. A book left unheard for two weeks with episodes waiting slows down and is flagged.
 */
export function scoreBooks(stats: BookStats[], now: Date): ScoredBook[] {
  const maxPriority = Math.max(1, ...stats.map((s) => s.priority));
  return stats
    .filter((s) => s.hasNextChapter)
    .map((s) => {
      const completion = s.released > 0 ? s.heard / s.released : 0.5;
      const daysSince = s.lastListenedAt ? (now.getTime() - s.lastListenedAt.getTime()) / 86_400_000 : Infinity;
      const recency = daysSince <= 7 ? 0.2 : 0;
      const priority = 1 - s.priority / (maxPriority + 1);
      let score = 0.4 * completion + recency + 0.4 * priority - (s.lastScheduled ? 0.15 : 0);
      const abandoned = s.unheardWaiting >= 3 && daysSince > 14;
      if (abandoned) score *= 0.3;
      return { bookId: s.bookId, score, abandoned };
    })
    .sort((a, b) => b.score - a.score);
}

/**
 * Dialogue length nudged toward the usual session, never below a short episode or above the
 * chapter's own target.
 */
export function adaptiveTargetChars(defaultChars: number, typicalSessionMinutes: number): number {
  const session = Math.round(typicalSessionMinutes * DIALOGUE_CHARS_PER_MINUTE);
  return Math.max(3_000, Math.min(defaultChars, session));
}
