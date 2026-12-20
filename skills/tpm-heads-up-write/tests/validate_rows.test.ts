import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';

import { defined, section, Skill, tableWith } from '../../../scripts/skill-smoke.ts';
import {
  ALLOWED,
  FLAGS,
  HEADERS,
  LIMITS,
  NEW_RISK_REQUIRED,
  validate,
} from '../scripts/validate_rows.ts';

const SKILL = new Skill(import.meta.filename);
const COLUMNS = SKILL.read('references/draft_columns.md');
const HERE = import.meta.dirname;
const SCRIPT = join(HERE, '..', 'scripts', 'validate_rows.ts');
const DRAFTS = join(HERE, 'fixtures', 'drafts.json');
const TODAY = '2026-12-04';
const TMP = mkdtempSync(join(tmpdir(), 'validate-rows-'));
after(() => rmSync(TMP, { recursive: true, force: true }));

/** The 19 headers as draft_columns.md lists them. */
function documentedHeaders(): string[] {
  const listed = section({ text: COLUMNS, title: 'Headers' }).match(/`(draft_id ·[^`]+)`/)?.[1];
  assert.ok(listed, 'Headers has no `draft_id · …` line');
  return listed.split('·').map((h) => h.trim());
}

/** Column name -> the back-ticked values in its Allowed values row. */
function documentedValues(): Map<string, string[]> {
  const rows = tableWith(
    section({ text: COLUMNS, title: 'Allowed values' }),
    'Column',
    'Write exactly'
  );
  const values = new Map<string, string[]>();
  for (const entry of rows) {
    const listed = [...(entry['Write exactly'] ?? '').matchAll(/`([^`]+)`/g)].map((m) =>
      defined(m[1])
    );
    for (const m of (entry['Column'] ?? '').matchAll(/`(\w+)`/g)) values.set(defined(m[1]), listed);
  }
  return values;
}

function row(changes: Partial<Record<(typeof HEADERS)[number], string>> = {}): string[] {
  const cells: Record<string, string> = {
    ...Object.fromEntries(HEADERS.map((name) => [name, ''])),
    draft_id: 'D-20261204-k7q2',
    target: 'TPMO-9002',
    title: 'Custom roles may not survive the migration',
    description: 'Because the schema changes, roles may be dropped.',
    impact: 'Timeline',
    source: 'Technical',
    proposed_by: 'jordan.avery@example.com',
    proposed_at: TODAY,
    reason: 'Wed sync notes',
    ...changes,
  };
  return HEADERS.map((name) => cells[name] ?? '');
}

function problems(rows: unknown[], existing: string[] = [], fix = false): string[] {
  return validate({ rows, existingIds: new Set(existing), options: { today: TODAY, fix } });
}

function file(payload: unknown): string {
  const path = join(TMP, `rows-${Math.random().toString(36).slice(2)}.json`);
  writeFileSync(path, JSON.stringify(payload));
  return path;
}

function cli(...args: string[]): { code: number | null; out: string } {
  const result = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' });
  return { code: result.status, out: result.stdout + result.stderr };
}

describe('the script keeps its own copy of draft_columns.md', () => {
  test('headers match the documented 19, in order', () => {
    assert.deepEqual([...HEADERS], documentedHeaders());
    assert.equal(HEADERS.length, 19);
  });

  test('allowed values match the documented table exactly', () => {
    const documented = documentedValues();
    for (const [name, values] of Object.entries(ALLOWED)) {
      assert.deepEqual([...values], documented.get(name), name);
    }
    assert.deepEqual([...FLAGS], documented.get('materialized'));
    assert.deepEqual([...FLAGS], documented.get('raised_to_l1'));
    const notChoices = new Set([
      'materialized',
      'raised_to_l1',
      'owners',
      'links',
      'title',
      'description',
      'next_step_or_outcome',
    ]);
    assert.deepEqual(
      [...documented.keys()].filter((name) => !notChoices.has(name)).sort(),
      Object.keys(ALLOWED).sort()
    );
  });

  test('limits match the documented ones', () => {
    for (const phrase of [
      `at most ${LIMITS.title} characters`,
      `at most ${LIMITS.reason} characters`,
      `at most ${LIMITS.description.toLocaleString('en-US')} characters`,
      `Display text at most ${LIMITS.linkText} characters`,
    ]) {
      assert.ok(COLUMNS.includes(phrase), phrase);
    }
    assert.equal(LIMITS.next_step_or_outcome, LIMITS.description);
    const four = section({ text: COLUMNS, title: 'The 19 columns' });
    assert.ok(four.includes(NEW_RISK_REQUIRED.map((n) => `\`${n}\``).join(' · ')));
  });
});

describe('validate rows', () => {
  test('a conforming batch passes', () => {
    assert.deepEqual(problems([row(), row({ draft_id: 'D-20261204-zz99' })]), []);
  });

  test('every row must be exactly 19 text values, never padded', () => {
    assert.match(problems([[...row(), '']])[0] ?? '', /has 20 values; it must have exactly 19/);
    assert.match(problems([row().slice(0, -1)])[0] ?? '', /has 18 values/);
    assert.match(problems([[...row().slice(0, -1), 1]])[0] ?? '', /not text/);
  });

  test('only allowed values, in any capitals', () => {
    assert.deepEqual(problems([row({ severity: ' major ', impact: 'timeline' })]), []);
    assert.match(
      problems([row({ impact: 'Timeline & Delivery' })]).join(),
      /impact .* not allowed/
    );
    assert.match(problems([row({ raised_to_l1: 'yes' })]).join(), /raised_to_l1 must be TRUE/);
  });

  test('no cell starts like a formula: = + @ or a hyphen with no space after it', () => {
    assert.match(problems([row({ description: '=SUM(A1)' })]).join(), /starts with =, \+, @/);
    assert.match(problems([row({ next_step_or_outcome: '+1 engineer' })]).join(), /=, \+, @/);
    for (const cell of ['-1 engineer', '-SUM(A1)', '@mention the owner', '-']) {
      assert.match(
        problems([row({ next_step_or_outcome: cell })]).join(),
        /starts with =, \+, @/,
        cell
      );
    }
    assert.deepEqual(problems([row({ next_step_or_outcome: 'Plan -1 week' })]), []);
    assert.deepEqual(problems([row({ next_step_or_outcome: '- Plus one engineer' })]), []);
  });

  test('draft ids are well formed and unique in the batch and on the inbox', () => {
    assert.match(problems([row(), row()]).join(), /used twice/);
    assert.match(problems([row({ draft_id: 'D-2026-k7q2' })]).join(), /D-YYYYMMDD-xxxx/);
    assert.match(problems([row({ draft_id: 'D-20260230-k7q2' })]).join(), /not a real date/);
    assert.match(problems([row()], ['D-20261204-k7q2']).join(), /already on the Drafts tab/);
  });

  test('reason is at most 300 characters and the other limits hold', () => {
    assert.deepEqual(problems([row({ reason: 'x'.repeat(300) })]), []);
    assert.match(problems([row({ reason: 'x'.repeat(301) })]).join(), /reason is 301/);
    assert.match(problems([row({ title: 'x'.repeat(81) })]).join(), /title is 81/);
    assert.match(problems([row({ links: 'Roadmap | docs.example.com' })]).join(), /https/);
  });

  test('new risks, changes, closing and flags follow the column rules', () => {
    assert.match(problems([row({ source: '' })]).join(), /a new risk needs source/);
    const change = { target: 'R-0042', title: '', description: '', impact: '', source: '' };
    assert.match(problems([row(change)]).join(), /at least one field/);
    assert.deepEqual(problems([row({ ...change, owners: 'Jordan Avery' })]), []);
    assert.match(problems([row({ status: 'Closed' })]).join(), /Closed needs/);
    assert.match(
      problems([row({ materialized: 'TRUE', likelihood: 'Possible' })]).join(),
      /Almost certain/
    );
    assert.match(problems([row({ withdrawn: 'TRUE' })]).join(), /withdrawn must be blank/);
    assert.match(problems([row({ proposed_at: '2026-12-01' })]).join(), /today/);
    assert.match(problems([row({ proposed_by: 'Jordan Avery' })]).join(), /work email/);
  });

  test('fixes must name a draft already on the inbox and keep its date', () => {
    const fixed = row({ draft_id: 'D-20261201-a1b2', proposed_at: '2026-12-01' });
    assert.deepEqual(problems([fixed], ['D-20261201-a1b2'], true), []);
    assert.match(problems([row()], ['D-20261201-a1b2'], true).join(), /nothing to fix/);
  });
});

describe('command line', () => {
  test('prints OK and exits 0 for good rows', () => {
    const result = cli('--rows', file([row()]), '--drafts', DRAFTS, '--today', TODAY);
    assert.equal(result.code, 0, result.out);
    assert.match(
      result.out,
      /^OK: 1 row\(s\), 19 text values each, draft_id unique on the Drafts tab/
    );
  });

  test('accepts the append payload shape and exits 1 with one line per problem', () => {
    const bad = { values: [row({ severity: 'Severe' }), [...row(), '']] };
    const result = cli('--rows', file(bad), '--today', TODAY);
    assert.equal(result.code, 1);
    assert.equal(result.out.trimEnd().split('\n').length, 2);
  });

  test('bad input exits 2', () => {
    assert.equal(cli().code, 2);
    assert.equal(cli('--rows', file([])).code, 2);
    assert.equal(cli('--rows', file([row()]), '--fixes').code, 2);
  });
});
