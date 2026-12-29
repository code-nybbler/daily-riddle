import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { score } from '../js/score.js';
import { normalize, isCorrect } from '../js/answer.js';
import { dateAt, addDays, riddleNumber } from '../js/day.js';
import { GAME } from '../js/config.js';
import { createLocalBackend } from '../js/backend/local.js';

const riddles = JSON.parse(readFileSync(new URL('../data/riddles.json', import.meta.url)));

test('score rewards speed and fewer hints', () => {
  assert.equal(score(0, 0), 1000);
  assert.equal(score(300_000, 0), 550);
  assert.equal(score(300_000, 1), 437);
  assert.ok(score(30_000, 0) > score(60_000, 0));
  assert.ok(score(30_000, 1) < score(30_000, 0));
  assert.ok(score(1e9, 3) >= 100);
});

test('answers forgive case, spacing, punctuation, accents and articles', () => {
  for (const g of ['Echo', ' an ECHO! ', 'e-c h.o', 'écho']) assert.equal(normalize(g), 'echo');
  assert.ok(isCorrect('The Books.', riddles[0]));
  assert.ok(!isCorrect('  ', riddles[0]));
  assert.ok(!isCorrect('tree', riddles[0]));
  assert.equal(normalize('Ant'), 'ant');
});

test('the date follows the game time zone', () => {
  assert.equal(dateAt(Date.parse('2026-12-29T04:59:00Z'), 'America/New_York'), '2026-12-28');
  assert.equal(dateAt(Date.parse('2026-12-29T05:00:00Z'), 'America/New_York'), '2026-12-29');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(riddleNumber('2026-12-21', '2026-12-21'), 1);
});

test('sample riddles are complete', () => {
  for (const r of riddles) {
    assert.equal(r.hints.length, 3, r.id);
    assert.ok(isCorrect(r.answer, r));
  }
});

test('a full round: join, reveal, hint, wrong guess, solve', async () => {
  const mem = new Map();
  const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  let t = Date.parse(`${GAME.launchDate}T17:00:00Z`);
  const make = () => createLocalBackend({ riddles, storage, clock: () => t });
  let b = make();
  const d = dateAt(b.now());
  await assert.rejects(b.start(d), { code: 'not-member' });
  await b.signIn();
  await assert.rejects(b.join('nope', 'Luke'), { code: 'bad-code' });
  await b.join(' sphinx ', 'Luke');
  assert.equal(await b.getAttempt(d), null);
  await b.start(d);
  t += 60_000;
  await b.start(d); // revealing again must not restart the clock
  await b.takeHint(d);
  b = make(); // nor must a reload
  assert.equal((await b.guess(d, 'tree')).correct, false);
  await assert.rejects(b.guess(d, 'book'), { code: 'too-soon' });
  t += 60_000;
  const { correct, attempt } = await b.guess(d, 'A Book');
  assert.ok(correct);
  assert.equal(attempt.ms, 120_000);
  assert.equal(attempt.score, score(120_000, 1));
  await b.takeHint(d); // hints after solving change nothing
  assert.equal((await b.getAttempt(d)).score, score(120_000, 1));
  const me = (await b.getDayBoard(d)).find((r) => r.uid === 'me');
  assert.equal(me.hints, 1);
  b.preview.nextDay();
  await assert.rejects(b.guess(d, 'book'), { code: 'closed' });
  assert.equal((await b.getAnswer(d)).answer, 'book');
  assert.equal((await b.getAllTimeBoard()).find((r) => r.uid === 'me').solved, 1);
});
