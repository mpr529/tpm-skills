import assert from 'node:assert/strict';
import { test } from 'node:test';

import { buildDeck } from '../scripts/build_new.ts';
import { MAX_ROWS } from '../scripts/review_schema.ts';
import { formatDate, parseDate } from '../scripts/text_utils.ts';
import { validate } from '../scripts/validate.ts';
import { at, errorsFor, example } from './build_fixtures.ts';

test('validation reports every problem with its path', () => {
  assert.deepEqual(validate(example()), []);
  const data = example();
  at(data.milestones, 0).date = '2026-09-01';
  at(data.milestones, 1).key = 'not-a-key';
  Object.assign(at(data.previous_actions, 0), { status: 'Closed' });
  Object.assign(data, { key_topics: [{ title: 'No source given' }] });
  Object.assign(at(at(data.initiatives, 0).capabilities, 0), { health: 'green' });
  const errors = errorsFor(data);
  assert.match(errors, /milestones\[0\]\.date: must fall on or after the previous review/);
  assert.match(errors, /milestones\[1\]\.key/);
  assert.match(errors, /previous_actions\[0\]\.status: one of Done, In progress, Blocked, Dropped/);
  assert.match(errors, /key_topics\[0\]\.source: required/);
  assert.match(errors, /initiatives\[0\]\.capabilities\[0\]\.health/);
  assert.throws(() => buildDeck(data), /milestones\[0\]\.date/);
});

test('validation rejects more rows than a table holds and impossible dates', () => {
  const data = example();
  const candidate = at(data.demo_candidates, 0);
  data.demo_candidates = Array.from({ length: MAX_ROWS + 1 }, () => candidate);
  data.review_date = '2026-02-30';
  const errors = errorsFor(data);
  assert.match(errors, /demo_candidates: at most 6 rows/);
  const seven = example();
  const milestone = at(seven.milestones, 0);
  seven.milestones = Array.from({ length: 7 }, () => milestone);
  assert.equal(errorsFor(seven), '');
  seven.milestones.push(milestone);
  assert.match(errorsFor(seven), /milestones: at most 7 rows/);
  assert.match(errors, /review\.review_date: expected a YYYY-MM-DD date/);
  assert.equal(parseDate('2026-02-30'), null);
});

test('product reviews must fall inside the review window', () => {
  const data = example();
  const review = at(data.product_reviews, 0);
  review.date = '2025-01-01';
  assert.match(
    errorsFor(data),
    /product_reviews\[0\]\.date: must fall on or after the previous review and on or before this one/
  );
  review.date = data.review_date;
  assert.equal(errorsFor(data), '');
  review.date = data.previous_review_date;
  assert.equal(errorsFor(data), '');
});

test('L2 names longer than one appendix line and long visions are rejected', () => {
  const data = example();
  const l1 = at(data.initiatives, 0);
  at(l1.capabilities, 0).name = 'x'.repeat(33);
  l1.vision = 'x'.repeat(251);
  const errors = errorsFor(data);
  assert.match(
    errors,
    /initiatives\[0\]\.capabilities\[0\]\.name: longer than 32 characters; use the short name/
  );
  assert.match(errors, /initiatives\[0\]\.vision: longer than 250 characters/);
});

test('non-array capabilities collect every validation error', () => {
  const data = example();
  const l1 = at(data.initiatives, 0);
  Object.assign(l1, { capabilities: 'none' });
  l1.vision = 'x'.repeat(251);
  const errors = errorsFor(data);
  assert.match(errors, /initiatives\[0\]\.capabilities: expected a list/);
  assert.match(errors, /initiatives\[0\]\.vision: longer than 250 characters/);
  assert.doesNotMatch(errors, /forEach/);
});

test('table and title fields enforce length limits', () => {
  const data = example();
  data.leadership = 'x'.repeat(101);
  at(data.milestones, 0).gate = 'x'.repeat(29);
  at(data.previous_actions, 0).owner = 'x'.repeat(37);
  at(data.product_reviews, 0).presenter = 'x'.repeat(41);
  at(data.demo_candidates, 0).ready = 'x'.repeat(25);
  at(data.initiatives, 0).name = 'x'.repeat(81);
  const errors = errorsFor(data);
  assert.match(errors, /review\.leadership: longer than 100/);
  assert.match(errors, /milestones\[0\]\.gate: longer than 28/);
  assert.match(errors, /previous_actions\[0\]\.owner: longer than 36/);
  assert.match(errors, /product_reviews\[0\]\.presenter: longer than 40/);
  assert.match(errors, /demo_candidates\[0\]\.ready: longer than 24/);
  assert.match(errors, /initiatives\[0\]\.name: longer than 80/);
});

test('L2 names longer than one appendix line and long visions are rejected', () => {
  const data = example();
  const l1 = at(data.initiatives, 0);
  at(l1.capabilities, 0).name = 'x'.repeat(33);
  l1.vision = 'x'.repeat(251);
  const errors = errorsFor(data);
  assert.match(errors, /initiatives\[0\]\.capabilities\[0\]\.name: longer than 32 characters/);
  assert.match(errors, /initiatives\[0\]\.vision: longer than 250 characters/);
});

test('L1 lead names are checked for type and length', () => {
  const data = example();
  const l1 = at(data.initiatives, 0);
  Object.assign(l1, { pm: 42 });
  l1.tpm = 'x'.repeat(81);
  const errors = errorsFor(data);
  assert.match(errors, /initiatives\[0\]\.pm: must be a string/);
  assert.match(errors, /initiatives\[0\]\.tpm: longer than 80 characters/);
});

test('validation needs remarks or evidence on a milestone', () => {
  const data = example();
  at(data.milestones, 1).remarks = '';
  assert.match(errorsFor(data), /milestones\[1\]: needs remarks or evidence/);
});

test('date formats', () => {
  assert.equal(formatDate('2026-11-04', 'long'), 'Wednesday, November 4, 2026');
  assert.equal(formatDate('2026-11-04', 'short'), 'Nov 4, 2026');
  assert.equal(formatDate('2026-11-04', 'day'), 'Nov 4');
  assert.equal(formatDate('2026-11-04', 'title'), '11-4-26');
});
