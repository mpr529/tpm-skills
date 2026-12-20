import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import type { TestContext } from 'node:test';

import {
  hasFields,
  isArrayOf,
  isNumber,
  isRecord,
  isString,
  parseJson,
  readJson,
  type Guard,
} from '../../../scripts/test-json.ts';
import * as tools from '../scripts/sprint_tools.ts';
import type { Summary, SprintRow } from '../scripts/sprint_tools.ts';

const SKILL = join(import.meta.dirname, '..');
const SCRIPT = join(SKILL, 'scripts/sprint_tools.ts');
const FIXTURES = join(SKILL, 'tests/fixtures');
const GOLDEN = join(FIXTURES, 'golden');

const ACTIVE =
  'com.atlassian.greenhopper.service.sprint.Sprint@3be2764[activatedDate=2026-10-14T15:02:27.177Z,' +
  'autoStartStop=false,completeDate=<null>,endDate=2026-10-28T15:40:00.000Z,' +
  'goal=Ship export, CSV writer\nHarden prod, id=7 in text,id=49124,incompleteIssuesDestinationId=<null>,' +
  'name=Cube 10/14/26 - 10/28/26,rapidViewId=23122,sequence=49124,startDate=2026-10-14T15:40:00.000Z,' +
  'state=ACTIVE,synced=false]';
const CLOSED =
  'com.atlassian.greenhopper.service.sprint.Sprint@1[activatedDate=2026-09-30T15:00:00.000Z,' +
  'autoStartStop=false,completeDate=2026-10-14T15:00:00.000Z,endDate=2026-10-14T15:00:00.000Z,' +
  'goal=<null>,id=48761,incompleteIssuesDestinationId=<null>,name=9/30/26 - 10/14/26,' +
  'rapidViewId=23123,sequence=48761,startDate=2026-09-30T15:00:00.000Z,state=CLOSED,synced=false]';

interface IssueOptions {
  epic?: string;
  parent?: string;
  points?: number;
  sprints?: unknown[];
}

function status(cat: string) {
  return { name: cat.charAt(0).toUpperCase() + cat.slice(1), statusCategory: { key: cat } };
}

function issue({
  key,
  itype,
  cat,
  opts = {},
}: {
  key: string;
  itype: string;
  cat: string;
  opts?: IssueOptions;
}) {
  const fields: Record<string, unknown> = {
    issuetype: { name: itype },
    status: status(cat),
    summary: `${key} summary`,
    customfield_13721: opts.epic ?? null,
    customfield_10214: opts.points ?? null,
    customfield_12020: opts.sprints ?? null,
  };
  if (opts.parent) fields['parent'] = { key: opts.parent };
  return { key, fields };
}

function tmpDir(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), 'sprint-tools-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** Save `issues` as a search result (or a bare list) in `dir`, like the MCP does. */
function write({
  dir,
  issues,
  wrap = true,
}: {
  dir: string;
  issues: unknown[];
  wrap?: boolean;
}): string {
  const path = join(dir, `r${readdirSync(dir).length}.json`);
  writeFileSync(path, JSON.stringify(wrap ? { issues } : issues));
  return path;
}

function cli(argv: string[]) {
  return spawnSync(process.execPath, [SCRIPT, ...argv], { cwd: SKILL, encoding: 'utf8' });
}

const isSprintRows: Guard<SprintRow[]> = (value): value is SprintRow[] =>
  Array.isArray(value) && value.every((row) => isRecord(row) && typeof row['issues'] === 'number');

const isSummary = hasFields<Summary>({
  tickets: isNumber,
  done: isNumber,
  epics: (value): value is Summary['epics'] => Array.isArray(value) && value.every(isRecord),
});

function run<T>(argv: string[], guard: Guard<T>): T {
  const proc = cli(argv);
  assert.equal(proc.status, 0, proc.stderr);
  assert.equal(proc.stderr, '');
  return parseJson(proc.stdout, guard, `sprint_tools ${argv.join(' ')}`);
}

describe('parseSprint', () => {
  test('goal with commas and newlines', () => {
    const s = tools.parseSprint(ACTIVE);
    assert.equal(s.id, '49124');
    assert.equal(s.board, '23122');
    assert.equal(s.state, 'ACTIVE');
    assert.equal(s.name, 'Cube 10/14/26 - 10/28/26');
    assert.equal(s.goal, 'Ship export, CSV writer\nHarden prod, id=7 in text');
    assert.equal(s.complete, null);
  });

  test('null goal is empty', () => {
    assert.equal(tools.parseSprint(CLOSED).goal, '');
  });

  test('a string-form goal is trimmed and an object-form goal is kept as Jira sent it', () => {
    const raw = ACTIVE.replace(
      'goal=Ship export, CSV writer\nHarden prod, id=7 in text',
      'goal=\n  Ship export \n'
    );
    assert.equal(tools.parseSprint(raw).goal, 'Ship export');
    assert.equal(tools.parseSprint({ id: 1, goal: '  Ship export\n' }).goal, '  Ship export\n');
  });

  test('goal containing field names', () => {
    const raw = ACTIVE.replace(
      'goal=Ship export',
      'goal=Ship export,id=7,name=Bogus,rapidViewId=1'
    );
    const s = tools.parseSprint(raw);
    assert.deepEqual([s.id, s.name, s.board], ['49124', 'Cube 10/14/26 - 10/28/26', '23122']);
    assert.ok(s.goal.startsWith('Ship export,id=7,name=Bogus,rapidViewId=1, CSV writer'));
  });

  test('object form without id', () => {
    assert.equal(tools.parseSprint({ name: 'S', state: 'future' }).id, null);
  });

  test('object form', () => {
    const s = tools.parseSprint({ id: 5, name: 'S5', state: 'active', boardId: 9, goal: null });
    assert.deepEqual([s.id, s.board, s.state, s.goal], ['5', '9', 'ACTIVE', '']);
  });
});

describe('commands', () => {
  test('sprints dedupes and puts active first', (t) => {
    const path = write({
      dir: tmpDir(t),
      issues: [
        issue({ key: 'A-1', itype: 'Task', cat: 'done', opts: { sprints: [CLOSED, ACTIVE] } }),
        issue({ key: 'A-2', itype: 'Task', cat: 'new', opts: { sprints: [ACTIVE] } }),
      ],
    });
    const rows = run(['sprints', path], isSprintRows);
    assert.deepEqual(
      rows.map((r) => r.id),
      ['49124', '48761']
    );
    assert.equal(rows[0]?.issues, 2);
  });

  test('sprints custom field', (t) => {
    const item = issue({ key: 'A-1', itype: 'Task', cat: 'new' });
    item.fields['customfield_1'] = [ACTIVE];
    const rows = run(
      ['sprints', '--sprint-field', 'customfield_1', write({ dir: tmpDir(t), issues: [item] })],
      isSprintRows
    );
    assert.equal(rows[0]?.board, '23122');
  });

  test('summarize groups by epic', (t) => {
    const dir = tmpDir(t);
    const first = write({
      dir,
      issues: [
        issue({ key: 'C-1', itype: 'Task', cat: 'done', opts: { epic: 'C-100', points: 3 } }),
        issue({
          key: 'C-2',
          itype: 'Task',
          cat: 'indeterminate',
          opts: { epic: 'C-100', points: 2 },
        }),
        issue({ key: 'C-3', itype: 'Sub-task', cat: 'done', opts: { parent: 'C-1', points: 1 } }),
        issue({ key: 'C-50', itype: 'Epic', cat: 'indeterminate' }),
      ],
    });
    const second = write({
      dir,
      issues: [
        issue({ key: 'C-4', itype: 'Sub-task', cat: 'new', opts: { parent: 'C-999' } }),
        issue({ key: 'C-5', itype: 'Bug', cat: 'new' }),
      ],
      wrap: false,
    });
    const result = run(['summarize', first, second], isSummary);
    assert.deepEqual([result.tickets, result.done], [6, 2]);
    const epics = new Map(result.epics.map((e) => [e.epic, e]));
    assert.deepEqual(new Set(epics.keys()), new Set(['C-100', 'C-50', 'parent:C-999', 'no-epic']));
    const c100 = epics.get('C-100');
    assert.deepEqual([c100?.total, c100?.done, c100?.in_progress], [3, 2, 1]);
    assert.deepEqual([c100?.points_total, c100?.points_done, c100?.pointed], [6, 4, 3]);
    assert.equal(result.epics[0]?.epic, 'C-100');
  });

  test('sprints tolerates a sprint without id', (t) => {
    const path = write({
      dir: tmpDir(t),
      issues: [
        issue({
          key: 'A-1',
          itype: 'Task',
          cat: 'new',
          opts: { sprints: [{ name: 'No id', state: 'active' }, ACTIVE] },
        }),
      ],
    });
    assert.equal(run(['sprints', path], isSprintRows).length, 2);
  });

  test('rows without key or fields fail clearly', (t) => {
    const dir = tmpDir(t);
    for (const row of [{ fields: {} }, { key: 'A-1' }]) {
      const path = write({ dir, issues: [row] });
      assert.throws(() => tools.loadIssues([path]), /has no key or fields/);
      const proc = cli(['summarize', path]);
      assert.equal(proc.status, 1);
      assert.match(proc.stderr, /has no key or fields/);
      assert.equal(proc.stdout, '');
    }
  });

  test('summarize groups children of an epic parent', (t) => {
    const epicParent = { key: 'E-1', fields: { issuetype: { name: 'Epic' } } };
    const child = issue({ key: 'E-2', itype: 'Task', cat: 'done' });
    child.fields['parent'] = epicParent;
    const story = issue({ key: 'E-3', itype: 'Story', cat: 'new', opts: { parent: 'E-1' } });
    const subtask = issue({ key: 'E-4', itype: 'Sub-task', cat: 'done', opts: { parent: 'E-3' } });
    story.fields['parent'] = epicParent;
    const result = run(
      [
        'summarize',
        write({
          dir: tmpDir(t),
          issues: [
            issue({ key: 'E-1', itype: 'Epic', cat: 'indeterminate' }),
            child,
            story,
            subtask,
          ],
        }),
      ],
      isSummary
    );
    assert.deepEqual(
      result.epics.map((e) => [e.epic, e.total, e.done]),
      [['E-1', 4, 2]]
    );
  });

  test('summarize epic parent outside the sprint', (t) => {
    const child = issue({ key: 'F-2', itype: 'Task', cat: 'done' });
    child.fields['parent'] = { key: 'F-1', fields: { issuetype: { name: 'Epic' } } };
    const result = run(['summarize', write({ dir: tmpDir(t), issues: [child] })], isSummary);
    assert.equal(result.epics[0]?.epic, 'F-1');
  });

  test('summarize dedupes across pages', (t) => {
    const page = write({
      dir: tmpDir(t),
      issues: [issue({ key: 'D-1', itype: 'Task', cat: 'done', opts: { epic: 'D-9' } })],
    });
    const result = run(['summarize', page, page], isSummary);
    assert.equal(result.tickets, 1);
  });

  test('summarize reads a result saved as MCP text blocks the same as the raw result', (t) => {
    const dir = tmpDir(t);
    const pages = ['jira_sprint_issues_page1.json', 'jira_sprint_issues_page2.json'];
    const raw = pages.map((p) => join(FIXTURES, p));
    const wrapped = pages.map((p, i) => {
      const text = readFileSync(join(FIXTURES, p), 'utf8');
      const half = Math.floor(text.length / 2);
      const blocks = [
        { type: 'text', text: text.slice(0, half) },
        { type: 'text', text: text.slice(half) },
      ];
      const path = join(dir, `blocks${i}.json`);
      writeFileSync(path, JSON.stringify(blocks));
      return path;
    });
    assert.deepEqual(
      run(['summarize', ...wrapped], isSummary),
      run(['summarize', ...raw], isSummary)
    );
    const bad = join(dir, 'bad.json');
    writeFileSync(bad, JSON.stringify([{ type: 'text', text: 'not json' }]));
    const proc = cli(['summarize', bad]);
    assert.equal(proc.status, 1);
    assert.match(proc.stderr, /the text blocks hold no JSON/);
  });
});

// Recorded from sprint_tools.py before the TypeScript port. The comparison re-prints the golden
// through JSON.stringify, so it checks every key, value and their order, and differs from the
// Python bytes only where json.dumps escaped non-ASCII text or wrote a whole float as `6.0`.
describe('golden output recorded from the Python helper', () => {
  const cases: [string, string[]][] = [
    ['sprints.json', ['sprints', 'jira_sprint_field.json']],
    [
      'sprints_no_sprint_field.json',
      ['sprints', 'jira_sprint_issues_page1.json', 'jira_sprint_issues_page2.json'],
    ],
    [
      'sprints_custom_field.json',
      ['sprints', '--sprint-field', 'customfield_1', 'jira_custom_fields.json'],
    ],
    [
      'summarize.json',
      ['summarize', 'jira_sprint_issues_page1.json', 'jira_sprint_issues_page2.json'],
    ],
    [
      'summarize_custom_fields.json',
      [
        'summarize',
        '--epic-field',
        'customfield_2',
        '--points-field',
        'customfield_3',
        'jira_custom_fields.json',
      ],
    ],
    ['summarize_sprint_field.json', ['summarize', 'jira_sprint_field.json']],
  ];
  for (const [golden, args] of cases) {
    test(golden, () => {
      const argv = args.map((arg) => (arg.endsWith('.json') ? join(FIXTURES, arg) : arg));
      const proc = cli(argv);
      assert.equal(proc.status, 0, proc.stderr);
      assert.equal(proc.stderr, '');
      const expected = JSON.parse(readFileSync(join(GOLDEN, golden), 'utf8')) as unknown;
      assert.equal(proc.stdout, `${JSON.stringify(expected, null, 1)}\n`);
    });
  }

  interface CliRun {
    args: string[];
    status: number;
    stdout: string;
    stderr: string;
  }

  const isCliRuns = isArrayOf(
    hasFields<CliRun>({
      args: isArrayOf(isString),
      status: isNumber,
      stdout: isString,
      stderr: isString,
    })
  );

  test('usage, help and error exits', () => {
    const runs = readJson(
      join(GOLDEN, 'sprint_tools_cli.json'),
      isCliRuns,
      'sprint_tools_cli.json'
    );
    assert.ok(runs.length >= 10);
    const renamed = (text: string) => text.replaceAll('sprint_tools.py', 'sprint_tools.ts');
    for (const expected of runs) {
      const proc = cli(expected.args);
      const label = JSON.stringify(expected.args);
      assert.equal(proc.status, expected.status, label);
      assert.equal(proc.stdout, renamed(expected.stdout), label);
      assert.equal(proc.stderr, renamed(expected.stderr), label);
    }
  });
});

describe('command line', () => {
  test('flags take --flag=value and unambiguous abbreviations, as argparse did', () => {
    const args = tools.parseArgs(['summarize', '--epic=cf_9', '--points', 'cf_8', 'a.json']);
    assert.deepEqual(args, {
      command: 'summarize',
      files: ['a.json'],
      sprintField: tools.DEFAULT_FIELDS.sprint,
      epicField: 'cf_9',
      pointsField: 'cf_8',
    });
    assert.equal(tools.parseArgs(['sprints', 'a.json', '--h']), null);
  });

  test('result files may come before and after a flag', () => {
    const args = tools.parseArgs(['summarize', 'a.json', '--epic-field', 'cf_9', 'b.json']);
    assert.deepEqual(args?.files, ['a.json', 'b.json']);
  });

  test('-- ends the flags, so a file name may start with a dash', () => {
    assert.deepEqual(tools.parseArgs(['sprints', '--', '--odd.json'])?.files, ['--odd.json']);
  });

  test('an unreadable or malformed result file exits 1 with one line on stderr', (t) => {
    const dir = tmpDir(t);
    const missing = cli(['sprints', join(dir, 'nope.json')]);
    assert.equal(missing.status, 1);
    assert.match(missing.stderr, /^sprint_tools: cannot read .*nope\.json: .+\n$/);
    const bad = join(dir, 'bad.json');
    writeFileSync(bad, '{not json');
    const malformed = cli(['summarize', bad]);
    assert.equal(malformed.status, 1);
    assert.match(malformed.stderr, /^sprint_tools: .*bad\.json is not valid JSON: .+\n$/);
    const notList = write({ dir, issues: [], wrap: false });
    writeFileSync(notList, JSON.stringify({ issues: 'none' }));
    assert.match(cli(['summarize', notList]).stderr, /no issues list/);
  });

  test('summaries are cut at 90 characters without splitting an emoji', (t) => {
    const item = issue({ key: 'S-1', itype: 'Task', cat: 'done' });
    item.fields['summary'] = `${'🚀'.repeat(89)}🚀🚀 tail`;
    const result = run(['summarize', write({ dir: tmpDir(t), issues: [item] })], isSummary);
    assert.equal(result.epics[0]?.tickets[0]?.summary, '🚀'.repeat(90));
  });
});
