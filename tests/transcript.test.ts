import { describe, expect, it } from "vitest";
import { segmentTimeline } from "@/lib/pipeline/assemble";
import { alignToWords, buildTranscript, displayText, estimateTranscript, snapToPauses } from "@/lib/pipeline/transcript";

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

  it("moves estimated boundaries into nearby silences, preferring longer ones", () => {
    const spans = [{ start: 0, end: 5 }, { start: 5, end: 10 }, { start: 10, end: 15 }];
    const pauses = [{ start: 4.4, end: 4.6 }, { start: 6.2, end: 7 }, { start: 9.9, end: 10.1 }];
    expect(snapToPauses(spans, pauses)).toEqual([{ start: 0, end: 6.2 }, { start: 7, end: 9.9 }, { start: 10.1, end: 15 }]);
    // Too few silences, or none within reach, leave the estimate alone.
    expect(snapToPauses(spans, [{ start: 12, end: 12.2 }])).toEqual(spans);
    expect(snapToPauses(spans, [{ start: 30, end: 30.2 }, { start: 31, end: 31.2 }])).toEqual(spans);
  });

  it("places a block's boundaries together, so two close ones do not fight over one silence", () => {
    // Taken one at a time, the first boundary would grab the silence at 5.2 and leave the second without one.
    const spans = [{ start: 0, end: 5 }, { start: 5, end: 5.5 }, { start: 5.5, end: 10 }];
    const pauses = [{ start: 3.9, end: 4.1 }, { start: 5.1, end: 5.3 }];
    expect(snapToPauses(spans, pauses)).toEqual([{ start: 0, end: 3.9 }, { start: 4.1, end: 5.1 }, { start: 5.3, end: 10 }]);
  });

  it("re-times lines from the words heard, in order, keeping unmatched ones between their neighbours", () => {
    const line = (name: string, text: string, start: number, end: number) => ({ speaker: "host_a" as const, name, text, start, end });
    const estimate = {
      exact: false,
      lines: [line("Ana", "Hola, soy Ana.", 6, 9), line("Leo", "¿Qué tal?", 9, 12), line("Ana", "Sigamos con Maquiavelo.", 12, 20)],
    };
    const words = ["Hola", "soy", "Ana", "Bien", "gracias", "Sigamos", "con", "Maquiavelo"].map((text, i) => ({ text, start: 6.5 + i }));
    const t = alignToWords(estimate, words);
    expect(t.exact).toBe(false);
    expect(t.lines.map((l) => [l.start, l.end])).toEqual([[6.5, 9], [9, 11.5], [11.5, 20]]);
    // Words from something else leave the estimate as it was.
    expect(alignToWords(estimate, [{ text: "otra", start: 1 }])).toBe(estimate);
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
