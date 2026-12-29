// Run: npx firebase emulators:exec --only firestore --project demo-riddle "node --test test.mjs"
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { initializeTestEnvironment, assertFails as no, assertSucceeds as yes } from '@firebase/rules-unit-testing';
import { doc, setDoc, getDoc, getDocs, updateDoc, deleteDoc, collection, serverTimestamp, Timestamp, increment } from 'firebase/firestore';
import { makeBackend, midnight } from '../js/backend/firebase.js';
import { score } from '../js/score.js';
import { dateAt, addDays } from '../js/day.js';

const env = await initializeTestEnvironment({ projectId: 'demo-riddle', firestore: { rules: fs.readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8085 } });
const dbs = {}; const db = (u) => dbs[u] ??= env.authenticatedContext(u).firestore();
const S = (u) => makeBackend(db(u), { ready: async () => {}, uid: () => u, signIn: async () => {}, signOut: async () => {} });
const raw = (f) => env.withSecurityRulesDisabled((c) => f(c.firestore()));
const sleep = (n) => new Promise((r) => setTimeout(r, n));
const code = (c) => (e) => e.code === c;
const T = dateAt(Date.now()), TM = addDays(T, 1), Y = addDays(T, -1);
const riddle = (day) => ({ day, question: 'What has keys but no locks?', hints: ['h1', 'h2', 'h3'], accept: ['a piano', 'pianos'], answer: 'A piano' });
const fresh = () => ({ startedAt: serverTimestamp(), hintsUsed: 0, guesses: 0, lastGuess: '', lastGuessAt: null });
let codes;
before(async () => {
  await env.clearFirestore();
  await raw((d) => setDoc(doc(d, 'admins/luke'), {}));
  assert.equal(await S('luke').admin.importRiddles([riddle(1), riddle(2), riddle(3)], Y), 3);
  codes = await S('luke').admin.createInvites(8);
  for (const [i, u] of ['luke', 'ann', 'bob', 'cat', 'dee'].entries()) await S(u).join(codes[i].toLowerCase(), u);
});
after(() => env.cleanup());

test('invite codes', async () => {
  for (const c of [codes[0], 'AAAAAAAAAAAA', '', '../x']) await assert.rejects(S('eve').join(c, 'eve'), code('bad-code'));
  await assert.rejects(S('ann').join(codes[5], 'ann'), code('bad-code')); // already in
  const d = db('eve');
  await no(getDocs(collection(d, 'invites')));
  await no(getDoc(doc(d, 'invites', codes[5])));
  await no(updateDoc(doc(d, 'invites', codes[5]), { uses: increment(1) }));
  await no(setDoc(doc(d, 'members/eve'), { code: codes[5], joinedAt: serverTimestamp() }));
  await no(setDoc(doc(d, 'profiles/eve'), { name: 'eve' }));
  await no(setDoc(doc(d, 'admins/eve'), {}));
  await no(S('ann').admin.createInvites(1));
  await no(S('ann').admin.importRiddles([riddle(4)], Y));
  await raw((x) => setDoc(doc(x, 'invites/EXPIREDEXPIR'), { uses: 0, maxUses: 1, expiresAt: Timestamp.fromMillis(1) }));
  await assert.rejects(S('eve').join('EXPIREDEXPIR', 'eve'), code('bad-code'));
  const race = await Promise.allSettled(['r1', 'r2', 'r3'].map((u) => S(u).join(codes[6], u)));
  assert.equal(race.filter((r) => r.status === 'fulfilled').length, 1);
  assert.deepEqual((await S('eve').getSession()).member, null);
  assert.equal((await S('ann').getSession()).member.name, 'ann');
});

test('strangers and signed-out visitors see nothing', async () => {
  for (const d of [db('eve'), env.unauthenticatedContext().firestore()]) {
    for (const p of [`days/${T}`, `days/${T}/content/question`, `days/${T}/content/answer`, 'profiles/ann', 'members/ann', 'results/x']) await no(getDoc(doc(d, p)));
    await no(getDocs(collection(d, 'results')));
  }
});

test('nothing leaks early and the attempt cannot be rewound', async () => {
  const d = db('bob'), s = S('bob');
  await no(getDoc(doc(d, `days/${T}/content/question`)));
  await no(setDoc(doc(d, `days/${TM}/attempts/bob`), fresh()));
  await no(setDoc(doc(d, `days/${Y}/attempts/bob`), fresh()));
  await assert.rejects(s.start(TM), code('no-riddle'));
  await assert.rejects(s.start(Y), code('closed'));
  assert.deepEqual(await s.getAnswer(Y), { question: 'What has keys but no locks?', answer: 'A piano' });
  assert.equal(await s.getAnswer(TM), null);
  for (const p of ['question', 'answer']) await no(getDoc(doc(d, `days/${TM}/content/${p}`)));
  await no(getDocs(collection(d, `days/${T}/content`)));
  await no(getDocs(collection(d, `days/${T}/hints`)));
  await no(setDoc(doc(d, `days/${T}/attempts/bob`), { ...fresh(), startedAt: Timestamp.fromMillis(Date.now() + 5000) }));
  assert.equal(await s.getAttempt(T), null);
  const v = await s.start(T);
  assert.deepEqual([v.question, v.hintCount, v.hints, v.solved], ['What has keys but no locks?', 3, [], false]);
  await no(getDoc(doc(d, `days/${T}/hints/1`)));
  await no(getDoc(doc(d, `days/${T}/content/answer`)));
  assert.equal(await s.getAnswer(T), null);
  assert.deepEqual((await s.takeHint(T)).hints, ['h1']);
  await no(getDoc(doc(d, `days/${T}/hints/2`)));
  const a = doc(d, `days/${T}/attempts/bob`);
  for (const bad of [{ hintsUsed: 0 }, { hintsUsed: 3 }, { startedAt: serverTimestamp() }, { hintsUsed: 2, lastGuess: 'x' }]) await no(updateDoc(a, bad));
  await no(setDoc(a, fresh())); await no(deleteDoc(a));
  await no(getDoc(doc(db('ann'), `days/${T}/attempts/bob`)));
  await no(updateDoc(doc(d, `days/${T}`), { closesAt: Timestamp.now() }));
  assert.equal((await s.start(T)).startedAt, v.startedAt); // starting twice keeps the first time
});

test('guessing, forged results and boards', async () => {
  const s = S('cat'), d = db('cat');
  await assert.rejects(s.guess(T, 'piano'), code('not-started'));
  await s.start(T);
  assert.equal((await s.guess(T, 'A Door!')).correct, false);
  await assert.rejects(s.guess(T, 'piano'), code('too-soon'));
  const at = doc(d, `days/${T}/attempts/cat`);
  await no(updateDoc(at, { guesses: 2, lastGuess: 'piano', lastGuessAt: serverTimestamp() })); // the rules enforce the gap too
  await sleep(3200);
  await s.takeHint(T);
  await no(updateDoc(at, { guesses: 1, lastGuess: 'piano', lastGuessAt: serverTimestamp() })); // uncounted guess
  await yes(updateDoc(at, { guesses: 2, lastGuess: 'piano', lastGuessAt: serverTimestamp() }));
  const a = (await getDoc(at)).data(), f = (t) => t.seconds * 1000 + Math.floor(t.nanoseconds / 1e6);
  const el = f(a.lastGuessAt) - f(a.startedAt);
  const good = { uid: 'cat', date: T, solvedAt: a.lastGuessAt, ms: el, hints: 1, guesses: 2, score: score(el, 1) };
  const r = doc(d, `results/${T}_cat`);
  for (const bad of [{ score: 1000 }, { ms: 1 }, { hints: 0 }, { guesses: 1 }, { uid: 'ann' }, { date: Y }, { extra: 1 }]) await no(setDoc(r, { ...good, ...bad }));
  await no(setDoc(doc(d, `results/${T}_ann`), good));
  await no(setDoc(doc(db('bob'), `results/${T}_bob`), { ...good, uid: 'bob' }));
  const again = await s.getAttempt(T); // reload after a right guess that was never claimed
  assert.deepEqual([again.solved, again.score, again.answer], [true, good.score, 'A piano']);
  await no(updateDoc(r, { score: 1000 })); await no(deleteDoc(r));
  await S('dee').start(T);
  assert.equal((await S('dee').guess(T, ' the  PIÁNO ')).correct, true);
  const board = await S('bob').getDayBoard(T);
  assert.deepEqual(board.map((x) => x.name), ['dee', 'cat']);
  assert.ok(!JSON.stringify(board).includes('piano'));
  const all = await S('bob').getAllTimeBoard();
  assert.deepEqual(all.map((x) => [x.name, x.solved]), [['dee', 1], ['cat', 1]]);
  assert.equal(all[1].total, good.score);
});

test('rules and site agree on the score', async () => {
  const cases = [[30000, 0], [120000, 1], [600000, 3], [1, 0], [86399999, 3]];
  for (let i = 0; i < 40; i++) cases.push([Math.floor(Math.random() * 3e6), i % 4]);
  for (const [t, hints] of cases) {
    const t0 = Date.now() - 9e7;
    await raw((x) => setDoc(doc(x, `days/${T}/attempts/ann`), { startedAt: Timestamp.fromMillis(t0), hintsUsed: hints, guesses: 1, lastGuess: 'piano', lastGuessAt: Timestamp.fromMillis(t0 + t) }));
    assert.equal((await S('ann').getAttempt(T)).score, score(t, hints), `${t} ms, ${hints} hints`);
    await deleteDoc(doc(db('luke'), `results/${T}_ann`));
  }
  assert.deepEqual([score(30000, 0), score(120000, 1), score(600000, 3)], [918, 582, 175]);
});

test('midnight follows the game time zone through clock changes', () => {
  const iso = (d) => new Date(midnight(d)).toISOString();
  assert.equal(iso('2027-01-04'), '2027-01-04T05:00:00.000Z');
  assert.equal(iso('2027-03-15'), '2027-03-15T04:00:00.000Z');
});

test('the nickname filter holds even when the page is bypassed', async () => {
  const { GOOD, BAD } = await import('../test/names.data.js');
  const ref = doc(db('ann'), 'profiles/ann');
  for (const name of GOOD) await yes(setDoc(ref, { name }));
  for (const name of BAD) await no(setDoc(ref, { name }));
  await assert.rejects(S('eve').join(codes[5], 'sh1t'), code('bad-name'));
  await yes(setDoc(ref, { name: 'ann' }));
});
