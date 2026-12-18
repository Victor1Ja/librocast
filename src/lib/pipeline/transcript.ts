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
  /** Silences found in the segment's audio, used to place lines when timings are missing. */
  pauses?: LineTiming[];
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

/**
 * Moves the boundaries between estimated lines into real silences: a line ends where a silence
 * starts and the next begins where it ends. All boundaries of a block are placed together
 * (dynamic programming over the silences, in order), so one bad estimate does not push the
 * rest out of place. A turn change leaves a longer silence than a comma, so longer silences
 * cost less; none further than `reach` from its estimate is used.
 */
export function snapToPauses(spans: LineTiming[], pauses: LineTiming[], reach = 8): LineTiming[] {
  const n = spans.length - 1;
  const mid = (p: LineTiming) => (p.start + p.end) / 2;
  const sorted = [...pauses].sort((a, b) => a.start - b.start);
  if (n < 1 || sorted.length < n) return spans;
  const cost = (k: number, j: number) => {
    const d = Math.abs(mid(sorted[j]) - spans[k].end);
    return d > reach ? Infinity : d - 2 * (sorted[j].end - sorted[j].start);
  };
  const m = sorted.length;
  // best[k][j]: cheapest placement of boundaries 0..k with boundary k in silence j.
  const best = Array.from({ length: n }, () => new Array<number>(m).fill(Infinity));
  const from = Array.from({ length: n }, () => new Array<number>(m).fill(-1));
  for (let j = 0; j < m; j++) best[0][j] = cost(0, j);
  for (let k = 1; k < n; k++) {
    let runMin = Infinity;
    let runArg = -1;
    for (let j = 0; j < m; j++) {
      if (j > 0 && best[k - 1][j - 1] < runMin) {
        runMin = best[k - 1][j - 1];
        runArg = j - 1;
      }
      const c = cost(k, j);
      if (runArg >= 0 && Number.isFinite(c) && runMin + c < best[k][j]) {
        best[k][j] = runMin + c;
        from[k][j] = runArg;
      }
    }
  }
  let j = best[n - 1].reduce((arg, v, i) => (v < best[n - 1][arg] ? i : arg), 0);
  if (!Number.isFinite(best[n - 1][j])) return spans;
  const out = spans.map((s) => ({ ...s }));
  for (let k = n - 1; k >= 0; k--) {
    out[k].end = sorted[j].start;
    out[k + 1].start = sorted[j].end;
    j = from[k][j];
  }
  return out;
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
    const estimated = measured ? null : spread(piece.lines.map((l) => l.text), 0, segmentDurationsS[piece.segment]);
    const spans = measured ?? (piece.pauses?.length ? snapToPauses(estimated!, piece.pauses) : estimated!);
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

const token = (s: string) => s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/[^\p{L}\p{N}]+/gu, "");

/**
 * Re-times an estimated transcript with the words heard in the episode (speech-to-text): each
 * line starts at the first of its words, found in order. Lines not found keep their estimate,
 * kept between their neighbours. Exact once every line is found.
 */
export function alignToWords(transcript: Transcript, words: { text: string; start: number }[]): Transcript {
  const heard = words.map((w) => ({ w: token(w.text), t: w.start })).filter((w) => w.w);
  let from = 0;
  const found = transcript.lines.map((line) => {
    const first = line.text.split(/\s+/).map(token).filter(Boolean).slice(0, 3);
    if (!first.length) return null;
    // Bounded, so a line the voice skipped cannot pull the search far ahead.
    for (let i = from; i < Math.min(heard.length, from + 150); i++) {
      if (first.every((f, k) => heard[i + k]?.w === f)) {
        from = i + 1;
        return heard[i].t;
      }
    }
    return null;
  });
  const matched = found.filter((t) => t !== null).length;
  // Too few matches means the words are not this script (another version, another language).
  if (matched < transcript.lines.length * 0.6) return transcript;
  const lines = transcript.lines.map((l, i) => ({ ...l, start: found[i] ?? l.start }));
  for (let i = 1; i < lines.length; i++) {
    if (lines[i].start < lines[i - 1].start) lines[i].start = lines[i - 1].start;
  }
  lines.forEach((l, i) => {
    l.start = round(l.start);
    l.end = i + 1 < lines.length ? round(Math.max(lines[i + 1].start, l.start)) : round(Math.max(l.end, l.start));
  });
  return { exact: matched === transcript.lines.length, lines };
}
