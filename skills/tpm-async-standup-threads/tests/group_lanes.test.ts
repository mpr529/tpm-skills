// group_lanes.ts turns saved sprint-search pages into swim lanes by the rules in
// references/jira_lanes.md. The pages here are synthetic and use a made-up Epic Link field id.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import type { TestContext } from 'node:test';

import { format, groupLanes, pageIssues } from '../scripts/group_lanes.ts';

const SCRIPT = join(import.meta.dirname, '../scripts/group_lanes.ts');
const EPIC_FIELD = 'cf_epic';

const PAGE_1 = {
  issues: [
    { key: 'ATL-1', fields: { issuetype: { name: 'Story' }, cf_epic: 'ATL-100' } },
    { key: 'ATL-2', fields: { issuetype: { name: 'Story' }, cf_epic: { key: 'ATL-100' } } },
    { key: 'ATL-3', fields: { issuetype: { name: 'Sub-task' }, parent: { key: 'ATL-1' } } },
    {
      key: 'ATL-4',
      fields: {
        issuetype: { name: 'Sub-task' },
        parent: { key: 'ATL-200', fields: { issuetype: { name: 'Epic' } } },
      },
    },
    { key: 'ATL-5', fields: { issuetype: { name: 'Bug' }, cf_epic: null } },
    { key: 'ATL-100', fields: { issuetype: { name: 'Epic' } } },
  ],
};
const PAGE_2 = [
  {
    key: 'ATL-6',
    fields: {
      issuetype: { name: 'Sub-task' },
      parent: { key: 'ATL-99', fields: { issuetype: { name: 'Story' } } },
    },
  },
  { key: 'ATL-7', fields: { issuetype: { name: 'Story' }, cf_epic: 'ATL-200' } },
];

function saved(t: TestContext, pages: unknown[]): string[] {
  const dir = mkdtempSync(join(tmpdir(), 'lanes-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return pages.map((page, i) => {
    const file = join(dir, `page${i + 1}.json`);
    writeFileSync(file, typeof page === 'string' ? page : JSON.stringify(page));
    return file;
  });
}

function run(args: string[]): { status: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' });
  return { status: r.status, out: r.stdout, err: r.stderr };
}

describe('group_lanes applies the grouping rules', () => {
  test('lanes count across pages, through parents, most tickets first', (t) => {
    const r = run(['--epic-field', EPIC_FIELD, ...saved(t, [PAGE_1, PAGE_2])]);
    assert.equal(r.status, 0, r.err);
    assert.deepEqual(r.out.trim().split('\n'), [
      'ATL-100\t3',
      'ATL-200\t2',
      'skipped (no epic)\t1\tATL-5',
      'unresolved parent\t1\tATL-6:ATL-99',
    ]);
  });

  test('an epic in the result is a lane, not a ticket', () => {
    const issues = pageIssues(PAGE_1, 'page');
    const { lanes } = groupLanes(issues, EPIC_FIELD);
    assert.equal(lanes.find(([epic]) => epic === 'ATL-100')?.[1], 3);
    assert.ok(!lanes.some(([, n]) => n === 0));
  });

  test('a sub-task takes the Epic Link of a parent story in the result', () => {
    const issues = pageIssues(
      [
        { key: 'A-1', fields: { issuetype: { name: 'Story' }, cf_epic: 'A-9' } },
        { key: 'A-2', fields: { issuetype: { name: 'Sub-task' }, parent: { key: 'A-1' } } },
      ],
      'page'
    );
    assert.deepEqual(groupLanes(issues, EPIC_FIELD).lanes, [['A-9', 2]]);
  });

  test('a sub-task whose parent story has no epic is skipped, not unresolved', () => {
    const issues = pageIssues(
      [
        { key: 'A-1', fields: { issuetype: { name: 'Story' } } },
        { key: 'A-2', fields: { issuetype: { name: 'Sub-task' }, parent: { key: 'A-1' } } },
      ],
      'page'
    );
    const result = groupLanes(issues, EPIC_FIELD);
    assert.deepEqual(result.skipped, ['A-1', 'A-2']);
    assert.deepEqual(result.unresolvedParent, []);
  });

  test('equal lanes keep the order their first ticket was seen', () => {
    const issues = pageIssues(
      [
        { key: 'A-1', fields: { cf_epic: 'A-20' } },
        { key: 'A-2', fields: { cf_epic: 'A-10' } },
      ],
      'page'
    );
    assert.equal(format(groupLanes(issues, EPIC_FIELD)).split('\n')[0], 'A-20\t1');
  });

  test('no issues still prints both count lines', () => {
    assert.equal(
      format(groupLanes([], EPIC_FIELD)),
      'skipped (no epic)\t0\t\nunresolved parent\t0\t\n'
    );
  });
});

describe('group_lanes rejects bad input with exit 2', () => {
  test('missing arguments, an unknown flag, a missing or malformed page', (t) => {
    const [good, bad, noIssues, noKey] = saved(t, [
      PAGE_1,
      'not json',
      { total: 0 },
      [{ summary: 'no key' }],
    ]);
    assert.equal(run([]).status, 2);
    assert.equal(run(['--epic-field', EPIC_FIELD]).status, 2);
    assert.equal(run([good ?? '']).status, 2);
    assert.equal(run(['--nope', good ?? '']).status, 2);
    for (const [file, message] of [
      [bad, /cannot read .*page2\.json/],
      [noIssues, /holds no issues list/],
      [noKey, /issue 1 has no key/],
    ] as const) {
      const r = run(['--epic-field', EPIC_FIELD, file ?? '']);
      assert.equal(r.status, 2);
      assert.match(r.err, message);
    }
    assert.equal(run(['--epic-field', EPIC_FIELD, '/nonexistent/page.json']).status, 2);
  });

  test('--help prints the usage and exits 0', () => {
    const r = run(['--help']);
    assert.equal(r.status, 0);
    assert.match(r.out, /^usage: node scripts\/group_lanes\.ts --epic-field/);
  });
});
