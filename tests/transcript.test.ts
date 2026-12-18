import { describe, expect, it } from "vitest";
import { segmentTimeline } from "@/lib/pipeline/assemble";
import { buildTranscript, displayText, estimateTranscript } from "@/lib/pipeline/transcript";

const names = { host_a: "Ana", host_b: "Leo" };

describe("transcript", () => {
  it("drops audio tags from what is shown", () => {
    expect(displayText("[thoughtful] Hola,  [short pause] soy Ana. [long pause]")).toBe("Hola, soy Ana.");
  });

  it("scales probed segment lengths to the joined speech and shifts them by the intro", () => {
    const { starts, durations } = segmentTimeline([3, 10, 5], 18, 6);
    expect(starts).toEqual([6, 9, 19]);
    expect(durations).toEqual([3, 10, 5]);
    const scaled = segmentTimeline([5, 5], 9, 0);
    expect(scaled.starts).toEqual([0, 4.5]);
  });

  it("places measured lines at their segment and spreads unmeasured ones by length", () => {
    const t = buildTranscript(
      [
        { segment: 0, lines: [{ speaker: "host_a", text: "Hola." }, { speaker: "host_b", text: "[dry] Hola." }], timings: [{ start: 0, end: 1 }, { start: 1.2, end: 2 }] },
        { segment: 2, lines: [{ speaker: "host_a", text: "ab" }, { speaker: "host_b", text: "abcdef" }], timings: null },
      ],
      [6, 8, 12],
      [2, 4, 8],
      names,
    );
    expect(t.exact).toBe(false);
    expect(t.lines).toEqual([
      { speaker: "host_a", name: "Ana", text: "Hola.", start: 6, end: 7 },
      { speaker: "host_b", name: "Leo", text: "Hola.", start: 7.2, end: 8 },
      { speaker: "host_a", name: "Ana", text: "ab", start: 12, end: 14 },
      { speaker: "host_b", name: "Leo", text: "abcdef", start: 14, end: 20 },
    ]);
  });

  it("is exact when every line was measured", () => {
    const t = buildTranscript([{ segment: 0, lines: [{ speaker: "host_a", text: "Hola." }], timings: [{ start: 0, end: 1 }] }], [0], [1], names);
    expect(t.exact).toBe(true);
  });

  it("spreads the script over the speech when the segments are gone, skipping cues and tag-only turns", () => {
    const t = estimateTranscript(
      [
        { speaker: "sfx", text: "door" },
        { speaker: "host_a", text: "abc" },
        { speaker: "host_b", text: "[long pause]" },
        { speaker: "host_b", text: "abc" },
      ],
      6,
      18,
      names,
    );
    expect(t.lines.map((l) => [l.name, l.start, l.end])).toEqual([
      ["Ana", 6, 12],
      ["Leo", 12, 18],
    ]);
  });
});
