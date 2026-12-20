// classify_board.ts turns the saved Monday pages into the per-assignee report; these tests pin the
// hierarchy, section, dedup and assignee rules of references/classification.md (quality rules 3-8).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { section, Skill } from '../../../scripts/skill-smoke.ts';
import {
  buildReport,
  cellDates,
  classify,
  readBoardInfo,
  readItems,
  weekOf,
} from '../scripts/classify_board.ts';
import type { Options, Report } from '../scripts/classify_board.ts';

const SCRIPT = join(import.meta.dirname, '../scripts/classify_board.ts');
const FIXTURES = join(import.meta.dirname, 'fixtures');
const INFO = join(FIXTURES, 'board_info.json');
const PAGES = join(FIXTURES, 'pages');
const TODAY = '2026-12-09';
const BOARD = 'Northwind Launch (Jan 15th)';
const CLASSIFY = new Skill(import.meta.filename).read('references/classification.md');
const read = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8')) as unknown;

const ARGS = [
  '--info',
  INFO,
  '--pages',
  PAGES,
  '--today',
  TODAY,
  '--parent-status',
  'status',
  '--parent-owner',
  'person',
  '--parent-timeline',
  'timeline',
  '--parent-active',
  'In Progress',
  '--parent-terminal',
  'Done',
  '--parent-terminal',
  'Abandoned',
  '--parent-terminal',
  'Duplicate',
  '--sub-status',
  'status_sub',
  '--sub-owner',
  'person_sub',
  '--sub-date',
  'date0',
  '--sub-active',
  'Working on it',
  '--sub-terminal',
  'Done',
  '--sub-terminal',
  "Won't do",
];

function options(extra: Partial<Options> = {}): Options {
  return {
    today: TODAY,
    parent: {
      status: 'status',
      owner: 'person',
      timeline: 'timeline',
      active: ['In Progress'],
      terminal: ['Done', 'Abandoned', 'Duplicate'],
    },
    sub: {
      status: 'status_sub',
      owner: 'person_sub',
      date: 'date0',
      active: ['Working on it'],
      terminal: ['Done', "Won't do"],
    },
    notes: [],
    boardName: BOARD,
    boardUrl: 'https://northwind.example.com/boards/1001',
    ...extra,
  };
}

function report(extra: Partial<Options> = {}): Report {
  const pages = ['page-001.json', 'page-002.json'].map((f) => read(join(PAGES, f)));
  return buildReport(readItems(pages), options(extra));
}

const titles = (r: Report, name: string): string[] =>
  r.rows
    .filter((row) => row.section === name)
    .map((row) => row.title)
    .sort();

function block(markdown: string, name: string): string {
  const start = markdown.indexOf(`### ${name}\n`);
  assert.ok(start >= 0, `no block for ${name}`);
  const next = markdown.indexOf('\n### ', start + 1);
  return markdown.slice(start, next < 0 ? undefined : next);
}

function run(args: string[]): { status: number | null; stdout: string; stderr: string } {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

describe('hierarchy (quality rule 3)', () => {
  test('a terminal parent drops itself and every subitem, even open ones', () => {
    const ids = report().rows.map((r) => r.id);
    for (const id of ['2002', '3006', '2003', '3007']) assert.ok(!ids.includes(id), id);
  });

  test('a container parent is not listed; its subitems are', () => {
    const ids = report().rows.map((r) => r.id);
    assert.ok(!ids.includes('2001'));
    assert.ok(!ids.includes('2009'));
    for (const id of ['3001', '3002', '3003', '3008']) assert.ok(ids.includes(id), id);
  });

  test('a leaf parent is evaluated itself', () => {
    const ids = report().rows.map((r) => r.id);
    for (const id of ['2004', '2005', '2006']) assert.ok(ids.includes(id), id);
  });

  test('flat subitems with parent_item_id are joined to their parent', () => {
    const roots = readItems([
      {
        items: [
          { id: 1, name: 'Parent', column_values: { status: 'Abandoned', person: 'Pat Lee' } },
          {
            id: 2,
            name: 'Child',
            parent_item_id: 1,
            column_values: { status_sub: 'Working on it', person_sub: 'Pat Lee' },
          },
        ],
      },
    ]);
    assert.equal(roots.length, 1);
    assert.equal(roots[0]?.children[0]?.name, 'Child');
    assert.equal(buildReport(roots, options()).rows.length, 0);
  });

  test('items repeated across pages are read once', () => {
    assert.equal(report().rows.filter((r) => r.id === '2004').length, 1);
    assert.equal(report().counts.items, 17);
  });
});

describe('sections (quality rules 4 to 6)', () => {
  test('each row lands in exactly one section', () => {
    const r = report();
    assert.deepEqual(titles(r, 'in-progress'), ['Launch comms', 'Wire webhooks']);
    assert.deepEqual(titles(r, 'past-due'), ['Draft runbook', 'Legal review']);
    assert.deepEqual(titles(r, 'upcoming'), ['Load test', 'Pricing page', 'Wire webhooks']);
  });

  test('an overdue in-progress row is listed once, under In progress, with an overdue note', () => {
    const r = report();
    const rows = r.rows.filter((row) => row.id === '3001');
    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.section, 'in-progress');
    assert.equal(rows[0]?.note, 'target completion overdue');
    assert.equal(
      classify({ start: '2026-11-01', end: '2026-12-01', kind: 'timeline' }, true, TODAY)?.note,
      'timeline overdue'
    );
  });

  test('past due is strictly before today', () => {
    assert.equal(
      classify({ start: TODAY, end: TODAY, kind: 'date' }, false, TODAY)?.section,
      'upcoming'
    );
    assert.equal(
      classify({ start: '2026-12-08', end: '2026-12-08', kind: 'date' }, false, TODAY)?.section,
      'past-due'
    );
  });

  test('upcoming needs a start in the Monday-to-Sunday week of today and an end not yet passed', () => {
    assert.deepEqual(weekOf(TODAY), { start: '2026-12-07', end: '2026-12-13' });
    assert.deepEqual(weekOf('2026-12-13'), { start: '2026-12-07', end: '2026-12-13' });
    assert.deepEqual(weekOf('2026-12-07'), { start: '2026-12-07', end: '2026-12-13' });
    assert.equal(
      classify({ start: '2026-12-14', end: '2026-12-20', kind: 'timeline' }, false, TODAY),
      undefined
    );
    assert.equal(
      classify({ start: '2026-12-01', end: '2026-12-20', kind: 'timeline' }, false, TODAY),
      undefined
    );
    assert.equal(
      classify({ start: '2026-12-07', end: '2026-12-12', kind: 'timeline' }, false, TODAY)?.section,
      'upcoming'
    );
  });

  test('terminal labels match across case and curly apostrophes', () => {
    const ids = report().rows.map((r) => r.id);
    assert.ok(!ids.includes('3004'));
    assert.ok(!ids.includes('3005'));
    assert.ok(!ids.includes('2007'));
  });

  test('timelines and dates are read from text, value JSON or a date field', () => {
    assert.deepEqual(cellDates({ text: '2026-12-01 - 2026-12-20' }), {
      start: '2026-12-01',
      end: '2026-12-20',
    });
    assert.deepEqual(cellDates({ text: '', value: '{"from":"2026-12-01","to":"2026-12-20"}' }), {
      start: '2026-12-01',
      end: '2026-12-20',
    });
    assert.deepEqual(cellDates({ value: '{"date":"2026-12-03"}' }), {
      start: '2026-12-03',
      end: '2026-12-03',
    });
    assert.deepEqual(cellDates(''), {});
  });

  test('a subitem timeline wins over its date column, in both directions', () => {
    const roots = readItems([
      {
        items: [
          {
            id: 1,
            name: 'Parent',
            url: 'https://northwind.example.com/boards/1001/pulses/1',
            column_values: { status: 'Not Started', person: 'Pat Lee' },
            subitems: [
              {
                id: 2,
                name: 'Timed child',
                url: 'https://northwind.example.com/boards/1002/pulses/2',
                column_values: {
                  status_sub: 'Stuck',
                  person_sub: 'Pat Lee',
                  timeline_sub: '2026-12-07 - 2026-12-12',
                  date0: '2026-12-01',
                },
              },
              {
                id: 3,
                name: 'Late timed child',
                url: 'https://northwind.example.com/boards/1002/pulses/3',
                column_values: {
                  status_sub: 'Stuck',
                  person_sub: 'Pat Lee',
                  timeline_sub: '2026-11-20 - 2026-12-01',
                  date0: '2026-12-10',
                },
              },
            ],
          },
        ],
      },
    ]);
    const r = buildReport(
      roots,
      options({
        sub: {
          status: 'status_sub',
          owner: 'person_sub',
          timeline: 'timeline_sub',
          date: 'date0',
          active: ['Working on it'],
          terminal: ['Done', "Won't do"],
        },
      })
    );
    const byId = (id: string) => r.rows.find((row) => row.id === id);
    assert.equal(byId('2')?.section, 'upcoming');
    assert.equal(byId('2')?.dates, '2026-12-07 to 2026-12-12');
    assert.equal(byId('3')?.section, 'past-due');
    assert.equal(byId('3')?.dates, '2026-11-20 to 2026-12-01');
  });

  test('active and terminal labels match across case, spaces and apostrophes', () => {
    const roots = readItems([
      {
        items: [
          {
            id: 1,
            name: 'Shouted active parent',
            url: 'https://northwind.example.com/boards/1001/pulses/1',
            column_values: {
              status: '  in progress  ',
              person: 'Ana Diaz',
              timeline: '2026-12-01 - 2026-12-20',
            },
          },
          {
            id: 2,
            name: 'Shouted done parent',
            url: 'https://northwind.example.com/boards/1001/pulses/2',
            column_values: {
              status: 'DONE',
              person: 'Ana Diaz',
              timeline: '2026-11-20 - 2026-12-01',
            },
          },
          {
            id: 3,
            name: 'Parent',
            url: 'https://northwind.example.com/boards/1001/pulses/3',
            column_values: { status: 'Not Started', person: 'Bo Chen' },
            subitems: [
              {
                id: 4,
                name: 'Shouted active child',
                url: 'https://northwind.example.com/boards/1002/pulses/4',
                column_values: {
                  status_sub: '  WORKING ON IT ',
                  person_sub: 'Bo Chen',
                  date0: '2026-12-10',
                },
              },
              {
                id: 5,
                name: 'Shouted closed child',
                url: 'https://northwind.example.com/boards/1002/pulses/5',
                column_values: {
                  status_sub: 'WON’T DO',
                  person_sub: 'Bo Chen',
                  date0: '2026-12-01',
                },
              },
            ],
          },
        ],
      },
    ]);
    const r = buildReport(roots, options());
    assert.deepEqual(
      r.rows.map((row) => row.id),
      ['1', '4']
    );
    assert.ok(r.rows.every((row) => row.section === 'in-progress'));
  });

  test('the report states today and the week window once, as ISO dates', () => {
    const md = report().markdown;
    const line = 'Today: 2026-12-09. Week window: 2026-12-07 (Monday) to 2026-12-13 (Sunday).';
    assert.equal(md.split(line).length, 2);
  });

  test('the header names the board and links the board URL', () => {
    const prefix =
      '# Northwind Launch (Jan 15th): launch board report\n\n' +
      'Board: [Northwind Launch (Jan 15th)](https://northwind.example.com/boards/1001)\n\n' +
      'Today: 2026-12-09. Week window: 2026-12-07 (Monday) to 2026-12-13 (Sunday).\n';
    assert.ok(report().markdown.startsWith(prefix));
    assert.ok(
      report({ boardUrl: undefined }).markdown.includes('\nBoard: Northwind Launch (Jan 15th)\n')
    );
  });
});

describe('assignee blocks (quality rules 7 and 8)', () => {
  const INTRO =
    CLASSIFY.match(/^> (HI! .*)$/m)?.[1] ?? assert.fail('no intro in classification.md');

  test('every block carries the intro from classification.md word for word', () => {
    const md = report().markdown;
    const intro = INTRO.replace('{board name}', BOARD);
    const blocks = md.split('\n### ').length - 1;
    assert.equal(blocks, 5);
    assert.equal(md.split(intro).length - 1, blocks);
  });

  test('a person with no listed rows gets no block', () => {
    const md = report().markdown;
    assert.ok(!md.includes('### Fay Hall'));
    assert.ok(!md.includes('### Gus Hart'));
  });

  test('comma-separated owners each get the same link', () => {
    const link = '[Draft runbook](https://northwind.example.com/boards/1002/pulses/3002)';
    const md = report().markdown;
    assert.ok(block(md, 'Ana Diaz').includes(link));
    assert.ok(block(md, 'Bo Chen').includes(link));
  });

  test('a row with no owner is listed under Unassigned, last', () => {
    const roots = readItems([
      {
        items: [
          {
            id: 1,
            name: 'Owned',
            url: 'https://northwind.example.com/boards/1001/pulses/1',
            column_values: {
              status: 'In Progress',
              person: 'Ana Diaz',
              timeline: '2026-12-01 - 2026-12-20',
            },
          },
          {
            id: 2,
            name: 'Ownerless',
            url: 'https://northwind.example.com/boards/1001/pulses/2',
            column_values: {
              status: 'In Progress',
              person: '',
              timeline: '2026-12-01 - 2026-12-20',
            },
          },
          {
            id: 3,
            name: 'Owned late in the alphabet',
            url: 'https://northwind.example.com/boards/1001/pulses/3',
            column_values: {
              status: 'In Progress',
              person: 'Wen Young',
              timeline: '2026-12-01 - 2026-12-20',
            },
          },
        ],
      },
    ]);
    const md = buildReport(roots, options()).markdown;
    const names = [...md.matchAll(/^### (.*)$/gm)].map((m) => m[1]);
    assert.deepEqual(names, ['Ana Diaz', 'Wen Young', 'Unassigned']);
    assert.ok(
      block(md, 'Unassigned').includes(
        '[Ownerless](https://northwind.example.com/boards/1001/pulses/2)'
      )
    );
  });

  test('blocks sort by surname and empty subsections say *none*', () => {
    const names = [...report().markdown.matchAll(/^### (.*)$/gm)].map((m) => m[1]);
    assert.deepEqual(names, ['Bo Chen', 'Ana Diaz', 'Cy Evans', 'Dee Fox', 'Eli Gray']);
    assert.ok(block(report().markdown, 'Dee Fox').includes('**Past due**\n\n*none*'));
  });

  test('duplicate titles carry their parent link', () => {
    const md = report().markdown;
    assert.ok(
      block(md, 'Eli Gray').includes(
        '_Subitem under [Support training](https://northwind.example.com/boards/1001/pulses/2009)_'
      )
    );
    assert.ok(!block(md, 'Cy Evans').includes('Subitem under'));
  });

  test('a missing pulse URL is built from the board URL, or warned about', () => {
    assert.ok(
      report().markdown.includes(
        '[Launch comms](https://northwind.example.com/boards/1001/pulses/2004)'
      )
    );
    const bare = report({ boardUrl: undefined });
    assert.ok(bare.markdown.includes('Launch comms (no URL)'));
    assert.equal(bare.warnings.length, 1);
  });

  test('--only prints one section and drops assignees with nothing in it', () => {
    const md = report({ only: 'past-due' }).markdown;
    assert.ok(!md.includes('**In progress**'));
    assert.ok(!md.includes('**Upcoming**'));
    const names = [...md.matchAll(/^### (.*)$/gm)].map((m) => m[1]);
    assert.deepEqual(names, ['Bo Chen', 'Ana Diaz', 'Cy Evans']);
  });

  test('notes print as a footer', () => {
    assert.ok(
      report({ notes: ['Blocked counts as In progress for this run.'] }).markdown.endsWith(
        '- Blocked counts as In progress for this run.\n'
      )
    );
  });

  test('the section order matches classification.md', () => {
    const output = section({ text: CLASSIFY, title: 'Output format' });
    assert.ok(output.indexOf('1. **In progress**') < output.indexOf('2. **Past due**'));
    const md = block(report().markdown, 'Ana Diaz');
    assert.ok(md.indexOf('**In progress**') < md.indexOf('**Past due**'));
    assert.ok(md.indexOf('**Past due**') < md.indexOf('**Upcoming**'));
  });
});

describe('board info', () => {
  test('reads the board name, url, column ids and labels from a wrapped MCP result', () => {
    const info = readBoardInfo(read(INFO));
    assert.equal(info.name, BOARD);
    assert.ok(info.columnIds.has('status_sub'));
    assert.ok(info.labels.has("won't do"));
  });
});

describe('command line', () => {
  test('writes the report and a summary line', () => {
    const dir = mkdtempSync(join(tmpdir(), 'classify-'));
    try {
      const out = join(dir, 'report.md');
      const r = run([...ARGS, '--out', out]);
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, /2 pages, 17 items, 7 listed for 5 assignees/);
      assert.equal(readFileSync(out, 'utf8'), report().markdown);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('an invented column id or status label fails with exit 2', () => {
    const bad = run([...ARGS.map((a) => (a === 'date0' ? 'date9' : a)), '--out', '/dev/null']);
    assert.equal(bad.status, 2);
    assert.match(bad.stderr, /column id date9 is not in the board info/);
    const label = run([...ARGS, '--parent-active', 'Blocked', '--out', '/dev/null']);
    assert.equal(label.status, 2);
    assert.match(label.stderr, /status label "Blocked" is not in the board info/);
  });

  test('subitems without --sub-* columns, a bad date and an empty folder fail with exit 2', () => {
    const cut = ARGS.indexOf('--sub-status');
    assert.equal(run([...ARGS.slice(0, cut), '--out', '/dev/null']).status, 2);
    assert.equal(
      run([...ARGS.map((a) => (a === TODAY ? '12/09/2026' : a)), '--out', '/dev/null']).status,
      2
    );
    const dir = mkdtempSync(join(tmpdir(), 'classify-'));
    try {
      writeFileSync(join(dir, 'notes.txt'), 'not a page');
      const empty = run([...ARGS.map((a) => (a === PAGES ? dir : a)), '--out', '/dev/null']);
      assert.equal(empty.status, 2);
      assert.match(empty.stderr, /no saved page files/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
