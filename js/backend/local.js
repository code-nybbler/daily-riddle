// Stand-in for Firebase. Everything is kept in this browser and the coworkers are made up.
// Answers are readable in the page here, which the real backend must not allow.
import { GAME } from '../config.js';
import { score, byScore } from '../score.js';
import { isCorrect, normalize } from '../answer.js';
import { nameProblem } from '../names.js';
import { dateAt, addDays, riddleNumber } from '../day.js';
import { BackendError } from './index.js';

export const PREVIEW_CODE = 'SPHINX';
const KEY = 'daily-riddle-preview';
const GUESS_GAP_MS = 3000;
const COWORKERS = [
  { uid: 's1', name: 'Priya', pace: 70 },
  { uid: 's2', name: 'Marcus', pace: 130 },
  { uid: 's3', name: 'Elena', pace: 190 },
  { uid: 's4', name: 'Tom', pace: 320 },
  { uid: 's5', name: 'Aisha', pace: 110 },
  { uid: 's6', name: 'Jonah', pace: 520 },
];

// Same made-up result for the same person and day on every visit.
function chance(seed) {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return ((h ^ (h >>> 16)) >>> 0) / 2 ** 32;
}

function sampleResults(date) {
  return COWORKERS.filter((c) => chance(`${c.uid}${date}played`) < 0.8).map((c) => {
    const ms = Math.round(1000 * c.pace * (0.4 + 1.4 * chance(`${c.uid}${date}time`)));
    const hints = Math.floor(3.4 * chance(`${c.uid}${date}hints`) ** 2);
    return { uid: c.uid, name: c.name, ms, hints, score: score(ms, hints) };
  });
}

export function createLocalBackend({ riddles, storage, clock = Date.now }) {
  const fresh = () => ({ user: null, member: null, attempts: {}, dayOffset: 0 });
  let state = fresh();
  try {
    state = { ...state, ...JSON.parse(storage.getItem(KEY)) };
  } catch {
    /* storage blocked or empty: keep going in memory */
  }
  const save = () => {
    try {
      storage.setItem(KEY, JSON.stringify(state));
    } catch {
      /* same */
    }
  };

  const now = () => clock() + state.dayOffset * 86_400_000;
  const riddleFor = (date) => {
    const i = riddleNumber(date) - 1;
    return riddles[((i % riddles.length) + riddles.length) % riddles.length];
  };
  const needMember = () => {
    if (!state.member) throw new BackendError('not-member', 'Join with an invite code first.');
  };
  const needAttempt = (date) => {
    needMember();
    const a = state.attempts[date];
    if (!a) throw new BackendError('not-started', 'Reveal the riddle first.');
    if (date !== dateAt(now())) throw new BackendError('closed', 'That riddle has closed. A new one is ready.');
    return a;
  };
  const view = (date) => {
    const a = state.attempts[date];
    if (!a) return null;
    const r = riddleFor(date);
    return {
      date,
      startedAt: a.startedAt,
      question: r.question,
      hintCount: r.hints.length,
      hints: r.hints.slice(0, a.hints),
      solved: a.ms !== undefined,
      ...(a.ms !== undefined && { ms: a.ms, score: a.score, answer: r.answer }),
    };
  };
  const results = (date) => {
    const a = state.attempts[date];
    const mine =
      state.member && a?.ms !== undefined
        ? [{ ...state.member, ms: a.ms, hints: a.hints, score: a.score }]
        : [];
    return [...sampleResults(date), ...mine].sort(byScore);
  };

  return {
    now,
    async getSession() {
      return { user: state.user, member: state.member };
    },
    async signIn() {
      state.user = { uid: 'me', name: '' };
      save();
      return state.user;
    },
    async signOut() {
      state.user = null;
      state.member = null;
      save();
    },
    async join(code, name) {
      if (!state.user) throw new BackendError('signed-out', 'Sign in first.');
      if (normalize(code) !== normalize(PREVIEW_CODE)) {
        throw new BackendError('bad-code', 'That code is not right. Check it with whoever invited you.');
      }
      const nick = name.normalize('NFC').trim();
      const problem = nameProblem(nick);
      if (problem) throw new BackendError('bad-name', problem);
      state.member = { uid: state.user.uid, name: nick };
      save();
      return state.member;
    },
    async getAttempt(date) {
      return view(date);
    },
    async start(date) {
      needMember();
      if (date !== dateAt(now())) throw new BackendError('closed', 'That riddle has closed. A new one is ready.');
      state.attempts[date] ??= { startedAt: now(), hints: 0 };
      save();
      return view(date);
    },
    async takeHint(date) {
      const a = needAttempt(date);
      if (a.ms === undefined && a.hints < riddleFor(date).hints.length) a.hints += 1;
      save();
      return view(date);
    },
    async guess(date, text) {
      const a = needAttempt(date);
      if (now() - (a.lastGuessAt ?? 0) < GUESS_GAP_MS) {
        throw new BackendError('too-soon', 'Give it a few seconds between guesses.');
      }
      a.lastGuessAt = now();
      save();
      const correct = isCorrect(text, riddleFor(date));
      if (correct && a.ms === undefined) {
        a.ms = Math.max(0, now() - a.startedAt);
        a.score = score(a.ms, a.hints);
        save();
      }
      return { correct, attempt: view(date) };
    },
    async getAnswer(date) {
      if (date >= dateAt(now()) || date < GAME.launchDate) return null;
      const { question, answer } = riddleFor(date);
      return { question, answer };
    },
    async getDayBoard(date) {
      return results(date);
    },
    async getAllTimeBoard() {
      const totals = new Map();
      for (let d = GAME.launchDate; d <= dateAt(now()); d = addDays(d, 1)) {
        for (const r of results(d)) {
          const t = totals.get(r.uid) ?? { uid: r.uid, name: r.name, total: 0, solved: 0 };
          t.total += r.score;
          t.solved += 1;
          totals.set(r.uid, t);
        }
      }
      return [...totals.values()].sort((a, b) => b.total - a.total || a.solved - b.solved);
    },

    // Only the stand-in has these; the page shows its preview controls when they exist.
    preview: {
      code: PREVIEW_CODE,
      nextDay() {
        state.dayOffset += 1;
        save();
      },
      reset() {
        state = fresh();
        save();
      },
    },
  };
}
