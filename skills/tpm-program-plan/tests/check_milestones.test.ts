// check_milestones.ts checks the §6 milestone table and the §6a Monday CSV before a plan is shown
// (references/plan_checks.md), so a broken import never reaches the user.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { fencedBlocks, section, Skill } from '../../../scripts/skill-smoke.ts';
import {
  check,
  CSV_HEADER,
  parseCsv,
  planCsv,
  planMilestones,
  STATUS_LABELS,
} from '../scripts/check_milestones.ts';

const SKILL = new Skill(import.meta.filename);
const SCRIPT = join(import.meta.dirname, '../scripts/check_milestones.ts');
const PLAN = readFileSync(join(import.meta.dirname, 'fixtures/plan.md'), 'utf8');
const SCHEMA = SKILL.read('references/program_plan_schema.md');
const HEADER = CSV_HEADER.join(',');
const TABLE_HEAD =
  '| M-ID | Milestone | Success criteria (binary pass/fail) | Target date | Owner | Owner email (optional) | Depends on (M-IDs) | Critical path? (Y/N) |\n| --- | --- | --- | --- | --- | --- | --- | --- |\n';

function table(...rows: string[]): string {
  return `## 6. Milestone plan\n\n${TABLE_HEAD}${rows.map((r) => `${r}\n`).join('')}`;
}

function details(input: { plan?: string; csv?: string }): string[] {
  return check(input).problems.map((p) => p.detail);
}

function hasProblem(input: { plan?: string; csv?: string }, pattern: RegExp): void {
  const found = details(input);
  assert.ok(
    found.some((d) => pattern.test(d)),
    `no problem matching ${pattern} in ${JSON.stringify(found)}`
  );
}

function run(...args: string[]): { status: number | null; out: string } {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
}

describe('the sample plan', () => {
  test('passes with a merged milestone gap, a TBD date and quoted fields', () => {
    assert.deepEqual(check({ plan: PLAN }).problems, []);
    assert.equal(check({ plan: PLAN }).milestones, 4);
    assert.equal(check({ plan: PLAN }).csvRows, 4);
  });

  test('finds the §6 table and the CSV block', () => {
    assert.deepEqual(
      planMilestones(PLAN)?.map((m) => [m.id, m.depends]),
      [
        ['M01', []],
        ['M02', ['M01']],
        ['M03', ['M01', 'M02']],
        ['M05', ['M03']],
      ]
    );
    assert.ok(planCsv(PLAN)?.startsWith(HEADER));
  });

  test('the CLI exits 0 on the sample plan', () => {
    const r = run('--plan', join(import.meta.dirname, 'fixtures/plan.md'));
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /OK \(4 milestones in §6, 4 CSV rows\)/);
  });
});

describe('§6 table rules', () => {
  const ok = '| M01 | Kickoff | Charter signed | 2027-01-04 | Avery Lane | | — | Y |';

  test('M-IDs are unique, well formed and ascending', () => {
    hasProblem({ plan: table(ok, ok.replace('Kickoff', 'Again')) }, /M01 is used twice/);
    hasProblem(
      { plan: table('| M02 | B | c | 2027-01-04 | A | | — | Y |', ok) },
      /M01 is out of order/
    );
    hasProblem({ plan: table('| Milestone 1 | B | c | 2027-01-04 | A | | — | Y |') }, /is not M01/);
  });

  test('a duplicate M-ID is reported once, as used twice, not also as out of order', () => {
    const second = ok.replace('Kickoff', 'Again');
    const found = details({ plan: table(ok, second) });
    assert.deepEqual(
      found.filter((d) => /M01/.test(d)),
      ['M-ID M01 is used twice']
    );
  });

  test('milestones are listed in ascending date order, not just M-ID order', () => {
    hasProblem(
      {
        plan: table(
          ok,
          '| M02 | B | c | 2027-03-01 | A | | — | N |',
          '| M03 | C | c | 2027-02-01 | A | | — | N |'
        ),
      },
      /M03 \(2027-02-01\) is dated before M02 \(2027-03-01\), which is listed above it; list milestones in ascending date order/
    );
  });

  test('same-day, TBD and undated milestones do not break the date order', () => {
    const found = details({
      plan: table(
        ok,
        '| M02 | B | c | 2027-01-04 | A | | — | N |',
        '| M03 | C | c | TBD | A | | — | N |',
        '| M04 | D | c | 2027-02-01 | A | | — | N |'
      ),
    });
    assert.deepEqual(
      found.filter((d) => /order/.test(d)),
      []
    );
  });

  test('every Depends on resolves to an M-ID, never to itself', () => {
    hasProblem(
      { plan: table(ok, '| M02 | B | c | 2027-01-05 | A | | M09 | N |') },
      /depends on "M09", which is not an M-ID/
    );
    hasProblem(
      { plan: table('| M01 | A | c | 2027-01-04 | A | | M01 | N |') },
      /M01 depends on itself/
    );
  });

  test('a dependency cycle is reported with its path', () => {
    const plan = table(
      '| M01 | A | c | TBD | A | | M03 | Y |',
      '| M02 | B | c | TBD | A | | M01 | Y |',
      '| M03 | C | c | TBD | A | | M02 | Y |'
    );
    hasProblem({ plan }, /dependency cycle M01 → M03 → M02 → M01/);
  });

  test('a milestone is never dated before one it depends on', () => {
    const plan = table(ok, '| M02 | B | c | 2027-01-03 | A | | M01 | N |');
    hasProblem({ plan }, /M02 \(2027-01-03\) is dated before M01 \(2027-01-04\)/);
    assert.deepEqual(
      details({ plan: table(ok, '| M02 | B | c | 2027-01-04 | A | | M01 | N |') }),
      []
    );
  });

  test('dates are real ISO dates or TBD, and Critical path is Y or N', () => {
    hasProblem(
      { plan: table('| M01 | A | c | 2027-02-30 | A | | — | Y |') },
      /not a YYYY-MM-DD date or TBD/
    );
    hasProblem(
      { plan: table('| M01 | A | c | Feb 2027 | A | | — | Y |') },
      /not a YYYY-MM-DD date or TBD/
    );
    hasProblem(
      { plan: table('| M01 | A | c | 2027-02-01 | A | | — | Maybe |') },
      /Critical path "Maybe" must be Y or N/
    );
  });
});

describe('§6a CSV rules', () => {
  const row = 'Kickoff,M01,2027-01-04,,Charter signed,,Y,Not started';

  test('the header must be exactly the documented one', () => {
    hasProblem({ csv: `Name,MID,Target date\n${row}\n` }, /header must be exactly/);
  });

  test('a field with an unquoted comma shifts the row', () => {
    hasProblem(
      { csv: `${HEADER}\nKickoff,M01,2027-01-04,,Signed, no items,,Y,Not started\n` },
      /9 fields, expected 8/
    );
  });

  test('quoting mistakes are caught', () => {
    hasProblem(
      { csv: `${HEADER}\nKickoff,M01,2027-01-04,,Say "hi" now,,Y,Not started\n` },
      /double quote inside a field/
    );
    hasProblem(
      { csv: `${HEADER}\nKickoff,M01,2027-01-04,,"Signed" off,,Y,Not started\n` },
      /text after the closing quote/
    );
    hasProblem(
      { csv: `${HEADER}\nKickoff,M01,2027-01-04,,"Signed off,,Y,Not started\n` },
      /never closed/
    );
    assert.deepEqual(parseCsv('a,"b ""c"", d"\n').rows, [['a', 'b "c", d']]);
  });

  test('dates, Depends on, Critical path and Status follow §6a', () => {
    hasProblem(
      { csv: `${HEADER}\nKickoff,M01,TBD,,c,,Y,Not started\n` },
      /leave it empty when TBD/
    );
    hasProblem(
      { csv: `${HEADER}\nKickoff,M01,01/04/2027,,c,,Y,Not started\n` },
      /not a YYYY-MM-DD date/
    );
    hasProblem(
      { csv: `${HEADER}\nKickoff,M01,,,c,—,Y,Not started\n` },
      /leave it empty when there is no dependency/
    );
    hasProblem({ csv: `${HEADER}\nKickoff,M01,,,c,,Yes,Not started\n` }, /must be Y or N/);
    hasProblem(
      { csv: `${HEADER}\nKickoff,M01,,,c,,Y,Blocked\n` },
      /Status "Blocked" is not one of/
    );
  });

  test('the CSV gets the same M-ID, dependency and cycle rules as §6', () => {
    hasProblem(
      { csv: `${HEADER}\n${row}\nB,M02,2027-01-05,,c,M07,N,Not started\n` },
      /not an M-ID in the CSV/
    );
    hasProblem({ csv: `${HEADER}\nB,M02,,,c,,N,Not started\n${row}\n` }, /M01 is out of order/);
    hasProblem(
      {
        csv: `${HEADER}\nB,M01,2027-03-01,,c,,N,Not started\nC,M02,2027-02-01,,c,,N,Not started\n`,
      },
      /M02 \(2027-02-01\) is dated before M01 \(2027-03-01\)/
    );
  });

  test('one CSV row per §6 milestone, with the same values', () => {
    const plan = PLAN.replace('GA,M05,,,Launched to all regions,M03,Y,Not started\n', '');
    hasProblem({ plan }, /3 data rows for 4 milestones/);
    hasProblem({ plan }, /M05 from §6 has no CSV row/);
    hasProblem(
      { plan: PLAN.replace('Beta,M03,2027-02-22', 'Beta,M03,2027-02-23') },
      /M03 Target date is "2027-02-23" in the CSV and "2027-02-22" in §6/
    );
    hasProblem(
      { plan: PLAN.replace('"M01,M02",N', 'M01,N') },
      /M03 Depends on is "M01" in the CSV/
    );
  });

  test('a --csv file overrides the block in the plan', () => {
    const dir = mkdtempSync(join(tmpdir(), 'check-milestones-'));
    try {
      const csv = join(dir, 'milestones.csv');
      writeFileSync(csv, `${HEADER}\n${row}\n`);
      const r = run('--plan', join(import.meta.dirname, 'fixtures/plan.md'), '--csv', csv);
      assert.equal(r.status, 1, r.out);
      assert.match(r.out, /1 data rows for 4 milestones/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('command line', () => {
  test('no arguments, an unknown flag or a plan with no table is bad input', () => {
    assert.equal(run().status, 2);
    assert.equal(run('--json').status, 2);
    const dir = mkdtempSync(join(tmpdir(), 'check-milestones-'));
    try {
      const empty = join(dir, 'plan.md');
      writeFileSync(empty, '# Plan\n\nNo milestones yet.\n');
      const r = run('--plan', empty);
      assert.equal(r.status, 2);
      assert.match(r.out, /no §6 milestone table/);
      assert.equal(run('--plan', join(dir, 'missing.md')).status, 2);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('the script and the docs agree', () => {
  test('the CSV header and status labels are the ones schema §6a defines', () => {
    const imported = section({ text: SCHEMA, title: '6a.' });
    const block = fencedBlocks(imported).find((b) => b.startsWith('Name,'));
    assert.equal(block?.trim(), HEADER);
    for (const label of STATUS_LABELS) assert.ok(imported.includes(`\`${label}\``), label);
  });

  test('the board status labels in the references are the ones the script accepts', () => {
    const lines = SKILL.read('references/program_plan_references.md').split('\n');
    const at = lines.findIndex((line) => line.startsWith('**Status labels**'));
    assert.ok(at >= 0, 'program_plan_references.md has no Status labels list');
    const listed = (lines[at + 1] ?? '').split(' — ')[0] ?? '';
    const labels = [...listed.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
    assert.deepEqual(labels, STATUS_LABELS);
  });

  test('the Monday export tasks run the check before showing the plan', () => {
    const body = SKILL.read();
    for (const task of ['Task 1', 'Task 2', 'Task 5', 'Task 7']) {
      assert.ok(section({ text: body, title: task }).includes('check_milestones.ts'), task);
    }
    const scripts = section({ text: body, title: 'Available Scripts' });
    assert.ok(scripts.includes('scripts/check_milestones.ts'));
  });

  test('plan_checks.md documents the command and every rule it enforces', () => {
    const checks = section({
      text: SKILL.read('references/plan_checks.md'),
      title: 'Milestone check',
    });
    assert.ok(checks.includes('node <skill-dir>/scripts/check_milestones.ts --plan'));
    for (const rule of [
      'unique',
      'ascending',
      'ascending date order',
      'resolves',
      'cycle',
      'dated before',
      'header',
      'one row per',
      'quot',
      'YYYY-MM-DD',
      '`Y` or `N`',
    ]) {
      assert.ok(checks.includes(rule), rule);
    }
    assert.match(checks, /exit `1`/i);
    assert.match(checks, /exit `2`/i);
  });
});
