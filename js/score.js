import { SCORING } from './config.js';

/**
 * Points for a solved riddle; unsolved riddles score nothing.
 * Whole numbers and one rounded-down division, so Firestore rules can repeat it exactly.
 */
export function score(ms, hints, s = SCORING) {
  const half = s.halfTimeSeconds * 1000;
  const keep = s.hintKeepPercent[Math.min(hints, s.hintKeepPercent.length - 1)];
  return s.solvePoints + Math.floor((s.bonusPoints * keep * half) / (100 * (half + Math.max(0, ms))));
}

/** Highest score first; ties go to the faster player. */
export const byScore = (a, b) => b.score - a.score || a.ms - b.ms;
