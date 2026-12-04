// trace_items.ts lists every drafted sentence of the authored file with the Jira keys it is about,
// so the trace check in Step 7 (references/trace_check.md) can test each one against its facts.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import type { TestContext } from 'node:test';

import { buildTrace, itemsOf } from '../scripts/trace_items.ts';
import type { Item } from '../scripts/trace_items.ts';

const SCRIPT = join(import.meta.dirname, '../scripts/trace_items.ts');
const FIXTURES = join(import.meta.dirname, 'fixtures');
const EXTRACT = join(FIXTURES, 'golden/extract_jira/default.json');
const AUTHORED = join(FIXTURES, 'authored.json');
const read = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8')) as unknown;

function trace(): Item[] {
  return buildTrace(read(EXTRACT), read(AUTHORED))['items'] as Item[];
}
const at = (items: Item[], path: string): Item => {
  const item = items.find((i) => i.path === path);
  assert.ok(item, `no item at ${path}`);
  return item;
};

describe('trace items on the example authored file', () => {
  test('each why text is tied to its capability', () => {
    assert.deepEqual(at(trace(), 'why.TPMO-9101.text').keys, ['TPMO-9101']);
  });

  test('theme text carries the theme refs, and tokens in the text add their keys', () => {
    const items = trace();
    assert.deepEqual(at(items, 'themes[0].question').keys, [
      'TPMO-9101',
      'TPMO-9103',
      'TPMO-9105',
      'TPMO-9108',
    ]);
    assert.deepEqual(at(items, 'themes[1].evidence').keys, ['TPMO-9105']);
  });

  test('a bare ticket number of this deck counts as its key; other numbers do not', () => {
    const items = trace();
    assert.deepEqual(at(items, 'lead_drafts.help[0]').keys, ['TPMO-9101']);
    assert.deepEqual(at(items, 'status_bullets[0].text').keys, []);
  });

  test('fixed labels and bracketed placeholders are not items', () => {
    const items = itemsOf({
      status_bullets: [{ label: 'Slipped', text: 'GA moved.' }],
      why: { 'TPMO-1': { tags: ['SCOPE'], text: '[Leads: say why]' } },
      next: [{ type: 'Decision', when: 'This week', text: 'Decide.', who: 'Pat', carried: 1 }],
    });
    assert.deepEqual(
      items.map((i) => i.path),
      ['status_bullets[0].text', 'next[0].when', 'next[0].text', 'next[0].who']
    );
  });

  test('Heads Up ids and prior outcomes are labels, not items; what happened is checked', () => {
    const items = itemsOf({
      why: { 'TPMO-1': { tags: ['SCOPE'], text: 'Scope is open.', heads_up: ['R-0042'] } },
      themes: [{ refs: ['TPMO-1'], title: 'Scope', question: 'Who decides?', heads_up: [] }],
      prior: {
        date: '2026-11-20',
        rows: [
          { type: 'Decision', focus: 'Sign off', outcome: 'Done', happened: 'Jira: signed 11/24' },
        ],
      },
    });
    assert.deepEqual(
      items.map((i) => i.path),
      [
        'why.TPMO-1.text',
        'themes[0].title',
        'themes[0].question',
        'prior.date',
        'prior.rows[0].focus',
        'prior.rows[0].happened',
      ]
    );
  });

  test('a group_status line is tied to the capabilities in its group, and groups are kept', () => {
    const extract = read(EXTRACT) as { capabilities: { key: string }[] };
    const [a, b, c] = extract.capabilities.map((x) => x.key);
    const grouped = {
      ...extract,
      groups: [{ jira_label: 'oe-a', label: 'Platform: core', description: '', keys: [a, b] }],
    };
    const built = buildTrace(grouped, {
      group_status: {
        'Platform: core': { landing: 'Tokens landed', watch: ['Sizing'] },
        Other: { landing: '–', watch: 'Owner not named' },
      },
    });
    const items = built['items'] as Item[];
    assert.deepEqual(at(items, 'group_status.Platform: core.landing').keys, [a, b].sort());
    assert.deepEqual(at(items, 'group_status.Platform: core.watch[0]').keys, [a, b].sort());
    assert.ok(at(items, 'group_status.Other.watch').keys.includes(c ?? ''));
    assert.ok(!at(items, 'group_status.Other.watch').keys.includes(a ?? ''));
    assert.deepEqual(built['groups'], grouped.groups);
  });

  test('facts hold the initiative and every capability, by key', () => {
    const facts = buildTrace(read(EXTRACT), read(AUTHORED))['facts'] as Record<
      string,
      { key: string }
    >;
    const extract = read(EXTRACT) as {
      capabilities: { key: string }[];
      initiative: { key: string };
    };
    assert.deepEqual(
      Object.keys(facts).sort(),
      [extract.initiative.key, ...extract.capabilities.map((c) => c.key)].sort()
    );
  });
});

describe('trace_items command', () => {
  const tmp = (t: TestContext) => {
    const dir = mkdtempSync(join(tmpdir(), 'trace-items-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    return dir;
  };

  test('writes trace.json and says how many items it found', (t) => {
    const out = join(tmp(t), 'trace.json');
    const run = spawnSync(
      process.execPath,
      [SCRIPT, '--extract', EXTRACT, '--authored', AUTHORED, '--out', out],
      {
        encoding: 'utf8',
      }
    );
    assert.equal(run.status, 0, run.stderr);
    assert.match(
      run.stdout,
      /^trace_items: \d+ items \(\d+ without a Jira key\), \d+ fact records, wrote /
    );
    const written = read(out) as { items: Item[]; signals: unknown };
    assert.ok(written.items.length > 20);
    assert.ok(written.signals);
  });

  test('exit 2 on an extract without capabilities or a missing flag', (t) => {
    const dir = tmp(t);
    const bad = spawnSync(
      process.execPath,
      [SCRIPT, '--extract', AUTHORED, '--authored', AUTHORED, '--out', join(dir, 'x.json')],
      { encoding: 'utf8' }
    );
    assert.equal(bad.status, 2);
    assert.match(bad.stderr, /extract has no capabilities list/);
    assert.equal(
      spawnSync(process.execPath, [SCRIPT, '--extract', EXTRACT], { encoding: 'utf8' }).status,
      2
    );
  });
});
