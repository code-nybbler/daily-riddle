import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { nameProblem, rulesFunctions } from '../js/names.js';
import { GOOD, BAD } from './names.data.js';

test('real names are allowed', () => {
  assert.deepEqual(GOOD.filter((n) => nameProblem(n)), []);
});

test('inappropriate names are refused, disguised ones too', () => {
  assert.deepEqual(BAD.filter((n) => !nameProblem(n)), []);
});

test('firestore.rules has the same filter', () => {
  const rules = readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8');
  assert.ok(rules.includes(rulesFunctions()), `Replace the nickname filter in firestore.rules with:\n\n    ${rulesFunctions()}\n`);
});
