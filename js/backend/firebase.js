// Firebase storage for the daily riddle, same interface as index.js describes.
// Runs on the free plan: firestore.rules checks every write, so nothing here is trusted.
import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut } from 'firebase/auth';
import {
  collection, count, doc, getAggregateFromServer, getDocFromServer, getDocsFromServer, getFirestore,
  increment, query, serverTimestamp, setDoc, sum, Timestamp, updateDoc, where, writeBatch,
} from 'firebase/firestore';
import { GAME } from '../config.js';
import { score, byScore } from '../score.js';
import { normalize } from '../answer.js';
import { nameProblem } from '../names.js';
import { addDays, dateAt } from '../day.js';
import { BackendError } from './index.js';

const GUESS_GAP_MS = 3000;
// Firestore keeps microseconds; the rules drop everything below a millisecond, so do the same.
const ms = (t) => t.seconds * 1000 + Math.floor(t.nanoseconds / 1e6);
const refused = (e) => e.code === 'permission-denied';

export function createBackend(firebaseConfig) {
  const app = initializeApp(firebaseConfig);
  const auth = getAuth(app);
  return makeBackend(getFirestore(app), {
    ready: () => auth.authStateReady(),
    uid: () => auth.currentUser?.uid ?? null,
    signIn: () => signInWithPopup(auth, new GoogleAuthProvider()),
    signOut: () => signOut(auth),
  });
}

export function makeBackend(db, auth) {
  let offset = 0; // server clock minus this device's clock, learned when a riddle is started
  const at = (...path) => doc(db, ...path);
  const read = async (ref) => (await getDocFromServer(ref)).data();
  const attemptRef = (date) => at('days', date, 'attempts', auth.uid());
  const resultRef = (date) => at('results', `${date}_${auth.uid()}`);
  const now = () => Date.now() + offset;
  const closed = () => new BackendError('closed', 'That riddle has closed. A new one is ready.');

  async function needOpen(date) {
    const day = await read(at('days', date));
    if (!day || now() < ms(day.opensAt)) throw new BackendError('no-riddle', 'There is no riddle for that day.');
    if (now() >= ms(day.closesAt)) throw closed();
    return day;
  }

  // Turns a correct last guess into a result. Null means the guess was wrong.
  async function claim(date, a) {
    const time = ms(a.lastGuessAt) - ms(a.startedAt);
    const r = {
      uid: auth.uid(), date, solvedAt: a.lastGuessAt, ms: time,
      hints: a.hintsUsed, guesses: a.guesses, score: score(time, a.hintsUsed),
    };
    try {
      await setDoc(resultRef(date), r);
      return r;
    } catch (e) {
      if (refused(e)) return null;
      throw e;
    }
  }

  async function view(date) {
    const [a, saved] = await Promise.all([read(attemptRef(date)), read(resultRef(date))]);
    if (!a) return null;
    // A right guess whose result never got saved, for example because the connection dropped.
    const r = saved ?? (a.lastGuessAt ? await claim(date, a) : null);
    const [day, question, answer, ...hints] = await Promise.all([
      read(at('days', date)),
      read(at('days', date, 'content', 'question')),
      r ? read(at('days', date, 'content', 'answer')) : null,
      ...Array.from({ length: a.hintsUsed }, (_, i) => read(at('days', date, 'hints', String(i + 1)))),
    ]);
    return {
      date, startedAt: ms(a.startedAt), question: question.text, hintCount: day.hintCount,
      hints: hints.map((h) => h.text), solved: Boolean(r),
      ...(r && { ms: r.ms, score: r.score, answer: answer.display }),
    };
  }

  const names = async () =>
    new Map((await getDocsFromServer(collection(db, 'profiles'))).docs.map((p) => [p.id, p.data().name]));

  return {
    now,
    async getSession() {
      await auth.ready();
      const uid = auth.uid();
      if (!uid) return { user: null, member: null };
      const joined = await read(at('members', uid));
      const name = joined ? (await read(at('profiles', uid)))?.name ?? '' : '';
      return { user: { uid, name }, member: joined ? { uid, name } : null };
    },
    async signIn() {
      await auth.signIn();
      return { uid: auth.uid(), name: '' }; // the Google name is deliberately not used
    },
    signOut: () => auth.signOut(),

    async join(code, name) {
      const uid = auth.uid();
      if (!uid) throw new BackendError('signed-out', 'Sign in first.');
      const clean = String(code).toUpperCase().replace(/[^A-Z0-9]/g, '');
      const bad = new BackendError('bad-code', 'That code is not right. Check it with whoever invited you.');
      const nick = name.normalize('NFC').trim();
      const problem = nameProblem(nick);
      if (problem) throw new BackendError('bad-name', problem);
      if (!clean) throw bad;
      const b = writeBatch(db);
      b.update(at('invites', clean), { uses: increment(1) });
      b.set(at('members', uid), { code: clean, joinedAt: serverTimestamp() });
      b.set(at('profiles', uid), { name: nick });
      try {
        await b.commit();
      } catch (e) {
        if (refused(e) || e.code === 'not-found') throw bad;
        throw e;
      }
      return { uid, name: nick };
    },

    getAttempt: view,

    async start(date) {
      if (!(await read(attemptRef(date)))) {
        await needOpen(date);
        const before = Date.now();
        await setDoc(attemptRef(date), { startedAt: serverTimestamp(), hintsUsed: 0, guesses: 0, lastGuess: '', lastGuessAt: null });
        const after = Date.now();
        offset = ms((await read(attemptRef(date))).startedAt) - (before + after) / 2;
      }
      return view(date);
    },

    async takeHint(date) {
      const [day, a, r] = await Promise.all([needOpen(date), read(attemptRef(date)), read(resultRef(date))]);
      if (!a) throw new BackendError('not-started', 'Reveal the riddle first.');
      if (!r && a.hintsUsed < day.hintCount) await updateDoc(attemptRef(date), { hintsUsed: a.hintsUsed + 1 });
      return view(date);
    },

    async guess(date, text) {
      const lastGuess = normalize(text).slice(0, 60);
      const [, a, r] = await Promise.all([needOpen(date), read(attemptRef(date)), read(resultRef(date))]);
      if (!a) throw new BackendError('not-started', 'Reveal the riddle first.');
      if (r || !lastGuess) return { correct: Boolean(r), attempt: await view(date) };
      const tooSoon = new BackendError('too-soon', 'Give it a few seconds between guesses.');
      if (a.lastGuessAt && now() - ms(a.lastGuessAt) < GUESS_GAP_MS - 1000) throw tooSoon;
      try {
        await updateDoc(attemptRef(date), { guesses: a.guesses + 1, lastGuess, lastGuessAt: serverTimestamp() });
      } catch (e) {
        if (refused(e)) throw tooSoon;
        throw e;
      }
      const attempt = await view(date);
      return { correct: attempt.solved, attempt };
    },

    async getAnswer(date) {
      try {
        const [q, a] = await Promise.all([read(at('days', date, 'content', 'question')), read(at('days', date, 'content', 'answer'))]);
        return q && a ? { question: q.text, answer: a.display } : null;
      } catch (e) {
        if (refused(e)) return null;
        throw e;
      }
    },

    async getDayBoard(date) {
      const [who, rows] = await Promise.all([
        names(), getDocsFromServer(query(collection(db, 'results'), where('date', '==', date)))]);
      return rows.docs.map((d) => d.data())
        .map((r) => ({ uid: r.uid, name: who.get(r.uid) ?? 'Former player', score: r.score, ms: r.ms, hints: r.hints }))
        .sort(byScore);
    },

    // One total per player, added up by the server: about one read each instead of one per result.
    async getAllTimeBoard() {
      const rows = await Promise.all([...(await names())].map(async ([uid, name]) => {
        const mine = query(collection(db, 'results'), where('uid', '==', uid));
        const t = (await getAggregateFromServer(mine, { total: sum('score'), solved: count() })).data();
        return { uid, name, total: t.total, solved: t.solved };
      }));
      return rows.filter((r) => r.solved > 0).sort((a, b) => b.total - a.total || a.solved - b.solved);
    },

    // Refused by the rules for everyone except the admin.
    admin: {
      isAdmin: async () => Boolean(auth.uid() && (await read(at('admins', auth.uid())))),

      async createInvites(howMany, { maxUses = 1, days = 30 } = {}) {
        const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 32 of them; no I, O, 0 or 1
        const codes = Array.from({ length: howMany }, () =>
          Array.from(crypto.getRandomValues(new Uint8Array(12)), (x) => letters[x % 32]).join(''));
        const b = writeBatch(db);
        for (const code of codes) {
          b.set(at('invites', code), { uses: 0, maxUses, expiresAt: Timestamp.fromMillis(Date.now() + days * 864e5) });
        }
        await b.commit();
        return codes;
      },

      // Takes the riddle file as written: [{ day, question, answer, accept, hints }].
      // Day 1 runs on firstDate. Riddles whose day has already opened are left alone.
      async importRiddles(riddles, firstDate = GAME.launchDate) {
        let saved = 0;
        for (const r of riddles) {
          const date = addDays(firstDate, r.day - 1);
          const opensAt = midnight(date);
          if (opensAt <= Date.now() && (await read(at('days', date)))) continue;
          const b = writeBatch(db);
          b.set(at('days', date), {
            hintCount: r.hints.length,
            opensAt: Timestamp.fromMillis(opensAt),
            closesAt: Timestamp.fromMillis(midnight(addDays(date, 1))),
          });
          b.set(at('days', date, 'content', 'question'), { text: r.question });
          b.set(at('days', date, 'content', 'answer'), {
            display: r.answer, accepted: [...new Set([r.answer, ...(r.accept ?? [])].map(normalize))],
          });
          r.hints.forEach((text, i) => b.set(at('days', date, 'hints', String(i + 1)), { text }));
          await b.commit();
          saved += 1;
        }
        return saved;
      },
    },
  };
}

// The first moment of a date in the game's time zone, found by bisection so clock changes are handled.
export function midnight(date) {
  let lo = Date.parse(`${date}T00:00:00Z`) - 864e5;
  let hi = lo + 2 * 864e5;
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (dateAt(mid) < date) lo = mid;
    else hi = mid;
  }
  return hi;
}
