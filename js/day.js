import { GAME } from './config.js';

const DAY = 86_400_000;

/** The game's calendar date (YYYY-MM-DD) at a moment in time. */
export function dateAt(ms, timeZone = GAME.timeZone) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
      .formatToParts(new Date(ms))
      .map((x) => [x.type, x.value]),
  );
  return `${p.year}-${p.month}-${p.day}`;
}

/** Move a YYYY-MM-DD date by whole days. */
export const addDays = (date, n) => new Date(Date.parse(date) + n * DAY).toISOString().slice(0, 10);

/** 1 on launch day, 2 the day after, and so on. */
export const riddleNumber = (date, launch = GAME.launchDate) =>
  Math.round((Date.parse(date) - Date.parse(launch)) / DAY) + 1;
