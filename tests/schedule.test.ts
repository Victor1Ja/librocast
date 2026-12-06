import { describe, expect, it } from "vitest";
import {
  adaptiveTargetChars,
  bufferTarget,
  buildProfile,
  calendarCount,
  type ListenEvent,
  nextRelease,
  releaseTime,
  roundRobin,
  scoreBooks,
  startOfMonth,
  withinBudget,
  zonedParts,
  zonedTime,
} from "@/lib/schedule/policy";

const MADRID = "Europe/Madrid";

describe("time zones", () => {
  it("converts local wall time to an instant, across daylight saving", () => {
    expect(zonedTime(2026, 1, 15, 7, 0, MADRID).toISOString()).toBe("2026-01-15T06:00:00.000Z");
    expect(zonedTime(2026, 7, 15, 7, 0, MADRID).toISOString()).toBe("2026-07-15T05:00:00.000Z");
    expect(zonedParts(new Date("2026-07-15T05:00:00Z"), MADRID).hour).toBe(7);
  });

  it("finds the month start in the user's zone", () => {
    expect(startOfMonth(new Date("2026-12-04T12:00:00Z"), MADRID).toISOString()).toBe("2026-11-30T23:00:00.000Z");
  });
});

describe("calendar", () => {
  const s = { timeZone: MADRID, releaseTime: "07:00", releaseDays: [1, 3, 5], episodesPerRelease: 2, waitingCap: 6 };

  it("picks the next allowed day and time", () => {
    // Friday 2026-12-04 10:00 Madrid → next is Monday 07:00.
    expect(nextRelease(new Date("2026-12-04T09:00:00Z"), s)?.toISOString()).toBe("2026-12-07T06:00:00.000Z");
    // Friday 06:00 Madrid → today 07:00.
    expect(nextRelease(new Date("2026-12-04T05:00:00Z"), s)?.toISOString()).toBe("2026-12-04T06:00:00.000Z");
    expect(nextRelease(new Date(), { ...s, releaseDays: [] })).toBeNull();
  });

  it("respects the waiting cap and what is already scheduled", () => {
    expect(calendarCount(s, 0, 0)).toBe(2);
    expect(calendarCount(s, 5, 0)).toBe(1);
    expect(calendarCount(s, 6, 0)).toBe(0);
    expect(calendarCount(s, 0, 2)).toBe(0);
  });

  it("alternates books, quieter and higher priority first", () => {
    const books = [
      { bookId: "a", priority: 0, remaining: 5, recentReleases: 3 },
      { bookId: "b", priority: 1, remaining: 1, recentReleases: 0 },
      { bookId: "c", priority: 2, remaining: 0, recentReleases: 0 },
    ];
    expect(roundRobin(books, 3)).toEqual(["b", "a", "a"]);
    expect(roundRobin(books, 10)).toHaveLength(6);
  });

  it("holds back what does not fit the budget", () => {
    const { fit, held } = withinBudget([{ usd: 2 }, { usd: 5 }, { usd: 1 }], 10, 4);
    expect(fit).toEqual([{ usd: 2 }, { usd: 1 }]);
    expect(held).toEqual([{ usd: 5 }]);
  });
});

describe("adaptive queue", () => {
  const now = new Date("2026-12-04T12:00:00Z");
  // Weekday mornings at 08:00 Madrid, 25 minutes each, for two weeks.
  const events: ListenEvent[] = [];
  for (let d = 1; d <= 14; d++) {
    const day = new Date(now.getTime() - d * 86_400_000);
    const wd = zonedParts(day, MADRID).weekday;
    if (wd === 0 || wd === 6) continue;
    const p = zonedParts(day, MADRID);
    const start = zonedTime(p.year, p.month, p.day, 8, 0, MADRID);
    for (let m = 0; m <= 25; m += 5) {
      events.push({ episodeId: `e${d}`, kind: m === 0 ? "started" : "progress", positionS: m * 60, occurredAt: new Date(start.getTime() + m * 60_000) });
    }
  }

  it("learns the window, daily minutes and session length", () => {
    const profile = buildProfile(events, now, MADRID);
    expect(profile.activeDays).toBe(10);
    expect(profile.windowHourByWeekday[1]).toBe(8);
    expect(profile.typicalSessionMinutes).toBe(25);
    expect(profile.minutesByWeekday[1]).toBeCloseTo(12.5);
    expect(profile.minutesByWeekday[0]).toBe(0);
  });

  it("releases an hour before the next window and sizes the buffer", () => {
    const profile = buildProfile(events, now, MADRID);
    // Friday 13:00 Madrid → next window Saturday 08:00 (the usual hour) → release 07:00.
    expect(releaseTime(now, profile, MADRID).toISOString()).toBe("2026-12-05T06:00:00.000Z");
    expect(bufferTarget(now, profile, MADRID)).toBeGreaterThanOrEqual(25);
  });

  it("prefers engaged books and flags abandoned ones", () => {
    const scored = scoreBooks(
      [
        { bookId: "loved", priority: 1, released: 4, heard: 4, unheardWaiting: 0, lastListenedAt: now, lastScheduled: false, hasNextChapter: true },
        { bookId: "dropped", priority: 0, released: 5, heard: 0, unheardWaiting: 5, lastListenedAt: null, lastScheduled: false, hasNextChapter: true },
        { bookId: "done", priority: 0, released: 3, heard: 3, unheardWaiting: 0, lastListenedAt: now, lastScheduled: false, hasNextChapter: false },
      ],
      now,
    );
    expect(scored.map((s) => s.bookId)).toEqual(["loved", "dropped"]);
    expect(scored[1].abandoned).toBe(true);
  });

  it("moves episode length toward the usual session", () => {
    expect(adaptiveTargetChars(14_000, 10)).toBe(9_000);
    expect(adaptiveTargetChars(6_000, 30)).toBe(6_000);
    expect(adaptiveTargetChars(14_000, 1)).toBe(3_000);
  });
});

describe("FSRS on the server", () => {
  it("matches the app's scheduler: good, good, good → 3, 11, 35 days; again → 10 minutes", async () => {
    const { review } = await import("@/lib/learning/fsrs");
    let now = new Date("2026-01-01T00:00:00Z");
    const days: number[] = [];
    let s = null;
    for (const g of [3, 3, 3] as const) {
      s = review(s, g, now);
      days.push(Math.round((s.due.getTime() - now.getTime()) / 86_400_000));
      now = s.due;
    }
    expect(days).toEqual([3, 11, 35]);
    const again = review(s, 1, now);
    expect(again.due.getTime() - now.getTime()).toBe(10 * 60_000);
  });
});
