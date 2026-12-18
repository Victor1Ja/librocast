import type { LineTiming } from "@/lib/providers/tts";

export type Host = "host_a" | "host_b";

export interface TranscriptLine {
  speaker: Host;
  name: string;
  text: string;
  start: number;
  end: number;
}

/** What the app shows as lyrics. exact is false when some times were spread by length instead of measured. */
export interface Transcript {
  exact: boolean;
  lines: TranscriptLine[];
}

/** One voiced block: its segment in the episode, its lines and, when ElevenLabs reported them, their times. */
export interface SpokenPiece {
  segment: number;
  lines: { speaker: Host; text: string }[];
  timings: LineTiming[] | null;
}

/** Audio tags are delivery directions, not words the listener hears. */
export function displayText(text: string): string {
  return text.replace(/\[[^\]]*\]/g, "").replace(/\s+/g, " ").trim();
}

/** Spreads a span over lines in proportion to how much each one says. */
function spread(texts: string[], from: number, length: number): LineTiming[] {
  const weights = texts.map((t) => Math.max(displayText(t).length, 1));
  const total = weights.reduce((a, b) => a + b, 0);
  let at = from;
  return weights.map((w) => {
    const span = { start: at, end: at + (length * w) / total };
    at = span.end;
    return span;
  });
}

const round = (s: number) => Math.round(s * 100) / 100;

export function buildTranscript(
  pieces: SpokenPiece[],
  segmentStartsS: number[],
  segmentDurationsS: number[],
  names: Record<Host, string>,
): Transcript {
  let exact = true;
  const lines: TranscriptLine[] = [];
  for (const piece of pieces) {
    const base = segmentStartsS[piece.segment];
    const measured =
      piece.timings?.length === piece.lines.length && piece.timings.every((t) => Number.isFinite(t.start) && Number.isFinite(t.end))
        ? piece.timings
        : null;
    if (!measured) exact = false;
    const spans = measured ?? spread(piece.lines.map((l) => l.text), 0, segmentDurationsS[piece.segment]);
    piece.lines.forEach((line, i) => {
      const text = displayText(line.text);
      if (!text) return;
      lines.push({ speaker: line.speaker, name: names[line.speaker], text, start: round(base + spans[i].start), end: round(base + spans[i].end) });
    });
  }
  return { exact, lines };
}

/** Last resort when the voiced segments are gone: the script spread over the whole speech. */
export function estimateTranscript(
  script: { speaker: string; text: string }[],
  speechStartS: number,
  speechEndS: number,
  names: Record<Host, string>,
): Transcript {
  const spoken = script.filter((l): l is { speaker: Host; text: string } => l.speaker !== "sfx" && displayText(l.text) !== "");
  const spans = spread(spoken.map((l) => l.text), speechStartS, Math.max(speechEndS - speechStartS, 1));
  return {
    exact: false,
    lines: spoken.map((l, i) => ({ speaker: l.speaker, name: names[l.speaker], text: displayText(l.text), start: round(spans[i].start), end: round(spans[i].end) })),
  };
}
