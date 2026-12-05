// check_order.ts compares one `read_presentation` of the finished deck (fields `slides.objectId`)
// with plan.json, after order.json was sent and the starting slide deleted. The plan here is the
// one slides_requests.ts builds from the synthetic fixtures; the deck reads are made from it.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import type { TestContext } from 'node:test';

import { compareOrder, deckSlideIds, planSlides } from '../scripts/check_order.ts';
import * as sr from '../scripts/slides_requests.ts';
import { isRecord, readJson } from './test-json.ts';

const SCRIPT = join(import.meta.dirname, '../scripts/check_order.ts');
const BUILDER = join(import.meta.dirname, '../scripts/slides_requests.ts');
const FIXTURES = join(import.meta.dirname, 'fixtures');

function build(t: TestContext): { dir: string; plan: unknown; ids: string[] } {
  const dir = mkdtempSync(join(tmpdir(), 'check-order-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const r = spawnSync(
    process.execPath,
    [
      BUILDER,
      '--extract',
      join(FIXTURES, 'golden/extract_jira/default.json'),
      '--authored',
      join(FIXTURES, 'authored.json'),
      '--out-dir',
      join(dir, 'slides'),
    ],
    { encoding: 'utf8' }
  );
  assert.equal(r.status, 0, r.stderr);
  const plan = readJson(join(dir, 'slides/plan.json'), isRecord, 'plan.json');
  return { dir, plan, ids: planSlides(plan).map((s) => s.objectId) };
}

const read = (ids: string[]): unknown => ({
  content: { presentationId: 'deck-1', slides: ids.map((objectId) => ({ objectId })) },
});

function cli(t: TestContext, dir: string, deck: unknown): { status: number | null; out: string } {
  const file = join(dir, 'order_read.json');
  writeFileSync(file, typeof deck === 'string' ? deck : JSON.stringify(deck));
  const r = spawnSync(
    process.execPath,
    [SCRIPT, '--plan', join(dir, 'slides/plan.json'), '--deck', file],
    { encoding: 'utf8' }
  );
  if (r.stderr) t.diagnostic(r.stderr.trim());
  return { status: r.status, out: r.stdout };
}

describe('check_order confirms the final slide order against plan.json', () => {
  test('the plan order, and nothing else, passes', (t) => {
    const { dir, ids } = build(t);
    assert.ok(ids.length > 3);
    const r = cli(t, dir, read(ids));
    assert.equal(r.status, 0);
    assert.equal(r.out, `check_order: ok: ${ids.length} slides in plan order, nothing else\n`);
  });

  test('order.json itself puts the slides in plan order', (t) => {
    const { ids } = build(t);
    // Slides added the batches in arrival order; replay order.json's moves on a shuffled deck.
    const deck = [...ids].reverse();
    for (const { updateSlidesPosition: move } of sr.orderRequests(ids)) {
      const id = move.slideObjectIds[0] ?? '';
      deck.splice(deck.indexOf(id), 1);
      deck.splice(move.insertionIndex, 0, id);
    }
    const plan = planSlides({ slides: ids.map((objectId) => ({ objectId })) });
    assert.deepEqual(compareOrder(plan, deck), []);
    assert.deepEqual(deck, ids);
  });

  test('a slide out of place is named with where it belongs', (t) => {
    const { dir, ids } = build(t);
    const swapped = [...ids];
    [swapped[1], swapped[2]] = [swapped[2] ?? '', swapped[1] ?? ''];
    const r = cli(t, dir, read(swapped));
    assert.equal(r.status, 3);
    const belongs = `slide 3 \\(${ids[2]}\\) is where slide 2 \\(${ids[1]}\\) belongs`;
    assert.match(r.out, new RegExp(belongs));
  });

  test('a missing slide and a starting slide left behind are both reported', (t) => {
    const { dir, ids } = build(t);
    const deck = [...ids.slice(0, -1), 'p'];
    const r = cli(t, dir, read(deck));
    assert.equal(r.status, 3);
    assert.match(r.out, new RegExp(`missing slide ${ids.length} \\(${ids.at(-1)}\\)`));
    assert.match(r.out, new RegExp(`extra slide p at position ${ids.length} \\(not in plan`));
    assert.doesNotMatch(r.out, /belongs/);
  });

  test('the deck is found as a bare result or inside MCP text blocks', () => {
    const ids = ['a1', 'b2'];
    assert.deepEqual(deckSlideIds({ slides: [{ objectId: 'a1' }, { objectId: 'b2' }] }), ids);
    assert.deepEqual(deckSlideIds([{ type: 'text', text: JSON.stringify(read(ids)) }]), ids);
    assert.equal(deckSlideIds({ slides: [{ name: 'no id' }] }), null);
  });

  test('exit 2 for an unusable plan or deck', (t) => {
    const { dir } = build(t);
    assert.equal(cli(t, dir, 'not json').status, 2);
    assert.equal(cli(t, dir, { presentationId: 'deck-1' }).status, 2);
    assert.throws(() => planSlides({ slides: [{ n: 1 }] }), /plan slide 1 has no objectId/);
  });
});
