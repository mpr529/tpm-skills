import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';

import { hasFields, isArrayOf, isNumber, isString, parseJson } from '../../../scripts/test-json.ts';

const SCRIPT = join(import.meta.dirname, '..', 'scripts', 'prior_review.ts');

function text(value: string) {
  return { textElements: [{ textRun: { content: value ? value : '\n' } }] };
}

function slide(title: string, rows: string[][]) {
  const table = {
    tableRows: rows.map((row) => ({ tableCells: row.map((c) => ({ text: text(c) })) })),
  };
  return {
    objectId: 'review01',
    pageElements: [{ shape: { text: text(title) } }, { table }],
  };
}

function run(path: string) {
  return spawnSync(process.execPath, [SCRIPT, path], { encoding: 'utf8' });
}

interface Row {
  type: string;
  when: string;
  focus: string;
  who: string;
  carried: number;
}

function rowsOf(stdout: string): Row[] {
  return parseJson(
    stdout,
    hasFields<{ rows: Row[] }>({
      rows: isArrayOf(
        hasFields<Row>({
          type: isString,
          when: isString,
          focus: isString,
          who: isString,
          carried: isNumber,
        })
      ),
    }),
    'prior_review output'
  ).rows;
}

describe('PriorReviewTest', () => {
  let dir = '';
  let path = '';
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'prior-review-'));
    path = join(dir, 'prior.json');
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const write = ({ slides, wrap = true }: { slides: unknown[]; wrap?: boolean }) =>
    writeFileSync(path, JSON.stringify(wrap ? { content: { slides } } : { slides }));

  test('reads the edited rows and carried counts', () => {
    const header = ['Type', 'When', 'Likely focus · draft from Jira', 'Who'];
    const rows = [
      header,
      ['Decision', 'This week', 'TPMO-9101 confirm the start date', 'Alex Rivera'],
      ['Check-in', '11/10', 'TPMO-9108 schedule the security review  [Carried over]', 'Sam Chen'],
      ['Decision', 'No date', 'TPMO-9103 confirm QA sign-off  [Carried over 3x]', '–'],
      ['Customer', '', '', ''],
    ];
    const other = slide('Concerns, asks and FYIs', [['Type', 'x', 'y', 'z']]);
    write({ slides: [other, slide('Where will your focus be in the next 2 weeks?', rows)] });
    const result = run(path);
    assert.equal(result.status, 0, result.stderr);
    const got = rowsOf(result.stdout);
    assert.deepEqual(
      got.map((r) => r.carried),
      [0, 1, 3]
    );
    assert.equal(got[1]?.focus, 'TPMO-9108 schedule the security review');
    assert.deepEqual(got[0], {
      type: 'Decision',
      when: 'This week',
      focus: 'TPMO-9101 confirm the start date',
      who: 'Alex Rivera',
      carried: 0,
    });
  });

  test('accepts a result without the content wrapper', () => {
    const rows = [
      ['Type', 'When', 'Focus', 'Who'],
      ['Decision', 'Now', 'Review A & B', 'Sam'],
    ];
    write({ slides: [slide('Where will your focus be in the next 2 weeks?', rows)], wrap: false });
    assert.equal(rowsOf(run(path).stdout)[0]?.focus, 'Review A & B');
  });

  test('reads the title the builder writes', () => {
    const rows = [
      ['Type', 'When', 'Focus', 'Who'],
      ['Decision', 'Now', 'Pick a pilot', 'Sam'],
    ];
    write({ slides: [slide('Focus for the next 2 weeks', rows)] });
    assert.equal(rowsOf(run(path).stdout)[0]?.focus, 'Pick a pilot');
  });

  test('deck without the focus slide exits 4', () => {
    write({ slides: [slide('Concerns, asks and FYIs', [['Type', 'x', 'y', 'z']])] });
    const result = run(path);
    assert.equal(result.status, 4);
    assert.ok(result.stderr.includes('no slide titled'));
  });

  test('not a presentation exits 2', () => {
    writeFileSync(path, 'not json');
    assert.equal(run(path).status, 2);
    writeFileSync(path, '{"nothing": 1}');
    assert.equal(run(path).status, 2);
  });

  test('a table whose header is not Type and When is skipped', () => {
    const rows = [
      ['When', 'Type', 'Focus', 'Who'],
      ['Now', 'Decision', 'Pick a pilot', 'Sam'],
    ];
    write({ slides: [slide('Focus for the next 2 weeks', rows)] });
    assert.equal(run(path).status, 4);
  });

  test('prints compact JSON with non-ASCII escaped, as the Python did', () => {
    const rows = [
      ['Type', 'When', 'Focus', 'Who'],
      ['Decision', 'Now', 'Pick a pilot', 'Zoë'],
    ];
    write({ slides: [slide('Focus for the next 2 weeks', rows)] });
    assert.equal(
      run(path).stdout,
      '{"rows": [{"type": "Decision", "when": "Now", "focus": "Pick a pilot", "who": "Zo\\u00eb", "carried": 0}]}\n'
    );
  });

  test('a wrong number of arguments prints the usage and exits 2', () => {
    const result = spawnSync(process.execPath, [SCRIPT], { encoding: 'utf8' });
    assert.equal(result.status, 2);
    assert.equal(result.stderr, 'prior_review: usage: prior_review.ts PRESENTATION.json\n');
  });
});
