/**
 * FSRS-5 with its published default weights — the same scheduler the iPhone app runs
 * (ios/Librocast/Learning.swift), so answers given in a tutor call schedule reviews exactly
 * as answers given in the app's quiz.
 */
const W = [0.40255, 1.18385, 3.173, 15.69105, 7.1949, 0.5345, 1.4604, 0.0046, 1.54575, 0.1192, 1.01925, 1.9395, 0.11, 0.29605, 2.2698, 0.2315, 2.9898, 0.51655, 0.6621];
const DECAY = -0.5;
const FACTOR = 19 / 81;
const RETENTION = 0.9;
const DAY = 86_400_000;

export type Rating = 1 | 2 | 3 | 4;
export type CardState = { stability: number; difficulty: number; due: Date; lastReview: Date };

const clamp = (d: number) => Math.min(10, Math.max(1, d));
const initialDifficulty = (g: Rating) => clamp(W[4] - Math.exp(W[5] * (g - 1)) + 1);

export function interval(stability: number): number {
  const days = (stability / FACTOR) * (Math.pow(RETENTION, 1 / DECAY) - 1);
  return Math.min(36_500, Math.max(1, Math.round(days)));
}

function dueAt(now: Date, stability: number, g: Rating): Date {
  return new Date(now.getTime() + (g === 1 ? 10 * 60_000 : interval(stability) * DAY));
}

export function review(state: CardState | null, g: Rating, now = new Date()): CardState {
  if (!state) {
    const s = W[g - 1];
    return { stability: s, difficulty: initialDifficulty(g), due: dueAt(now, s, g), lastReview: now };
  }
  const elapsed = Math.max(0, (now.getTime() - state.lastReview.getTime()) / DAY);
  const { stability: s, difficulty: d } = state;
  const next = d + (-W[6] * (g - 3) * (10 - d)) / 9;
  const newD = clamp(W[7] * initialDifficulty(4) + (1 - W[7]) * next);
  let newS: number;
  if (elapsed < 1) {
    newS = s * Math.exp(W[17] * (g - 3 + W[18]));
  } else {
    const r = Math.pow(1 + (FACTOR * elapsed) / s, DECAY);
    if (g === 1) {
      newS = Math.min(s, W[11] * Math.pow(d, -W[12]) * (Math.pow(s + 1, W[13]) - 1) * Math.exp(W[14] * (1 - r)));
    } else {
      const hard = g === 2 ? W[15] : 1;
      const easy = g === 4 ? W[16] : 1;
      newS = s * (Math.exp(W[8]) * (11 - d) * Math.pow(s, -W[9]) * (Math.exp(W[10] * (1 - r)) - 1) * hard * easy + 1);
    }
  }
  newS = Math.max(0.01, newS);
  return { stability: newS, difficulty: newD, due: dueAt(now, newS, g), lastReview: now };
}
