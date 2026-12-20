import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { clean, section, Skill, tableWith } from '../../../scripts/skill-smoke.ts';
import { isRecord, parseJson, readJson } from '../../../scripts/test-json.ts';
import { checkRaid, derivedPriority, PRIORITY_MATRIX, STALE_DAYS } from '../scripts/check_raid.ts';
import type { Finding } from '../scripts/check_raid.ts';

const SKILL = new Skill(import.meta.filename);
const SCRIPT = join(import.meta.dirname, '../scripts/check_raid.ts');
const FIXTURE = join(import.meta.dirname, 'fixtures/raid_log.json');
const TODAY = '2026-12-04';

function report(log: unknown = readJson(FIXTURE, isRecord), today = TODAY) {
  const out = checkRaid(log, today);
  return {
    findings: out.findings,
    counts: out['counts'] as Record<string, Record<string, unknown>>,
  };
}
const checksFor = (findings: Finding[], id: string): string[] =>
  findings
    .filter((f) => f.id === id)
    .map((f) => f.check)
    .sort();

function run(...args: string[]) {
  return spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' });
}

describe('check_raid on the example log', () => {
  test('a clean P1 with a mitigation plan has no findings', () => {
    assert.deepEqual(checksFor(report().findings, 'R-001'), []);
  });

  test('priority that does not match the matrix is reported with the derived value', () => {
    const finding = report().findings.find((f) => f.id === 'R-002');
    assert.equal(finding?.check, 'priority_mismatch');
    assert.match(finding?.detail ?? '', /is P2, not P1/);
  });

  test('missing owner, TBD date, unflagged P1 and a stale item are all reported', () => {
    assert.deepEqual(checksFor(report().findings, 'R-003'), [
      'missing_owner',
      'p1_unflagged',
      'stale',
      'tbd',
    ]);
  });

  test('a P1 issue with no resolution plan must be flagged; a flagged one passes', () => {
    const { findings } = report();
    assert.deepEqual(checksFor(findings, 'I-001'), []);
    assert.deepEqual(checksFor(findings, 'I-002'), ['p1_unflagged']);
  });

  test('closed items and confirmed assumptions are not checked for dates', () => {
    const { findings } = report();
    assert.deepEqual(checksFor(findings, 'R-004'), []);
    assert.deepEqual(checksFor(findings, 'A-003'), []);
  });

  test('an Unvalidated assumption past its validation date is reported', () => {
    const { findings } = report();
    assert.deepEqual(checksFor(findings, 'A-001'), ['assumption_overdue']);
    assert.deepEqual(checksFor(findings, 'A-002'), []);
  });

  test('counts give the close-out and status-line numbers', () => {
    const { counts } = report();
    assert.deepEqual(counts['risks'], {
      logged: 4,
      open: 3,
      open_by_priority: { P1: 2, P2: 1, P3: 0 },
    });
    assert.deepEqual(counts['issues'], { logged: 2, open: 2, from_risks: 1 });
    assert.deepEqual(counts['assumptions'], {
      logged: 3,
      unvalidated: 2,
      confirmed: 1,
      invalidated: 0,
    });
    assert.deepEqual(counts['decisions'], { logged: 1 });
  });
});

describe('check_raid from_risks', () => {
  test('a risk with a blank id does not make blank from_risk issues count as promoted', () => {
    const log = {
      risks: [{ id: '' }, { id: '  ' }, { id: 'R-1' }],
      issues: [
        { id: 'I-1', from_risk: '' },
        { id: 'I-2' },
        { id: 'I-3', from_risk: 'R-1' },
        { id: 'I-4', from_risk: 'R-404' },
      ],
    };
    const { counts } = report(log);
    assert.equal(counts['issues']?.['from_risks'], 1);
  });
});

describe('check_raid rules', () => {
  const risk = (extra: Record<string, unknown>) => ({
    risks: [
      {
        id: 'R-9',
        category: 'Technical',
        probability: 'Low',
        impact: 'Low',
        priority: 'P3',
        owner: 'Pat Example',
        mitigation: 'Pat files the request',
        target_date: '2026-12-31',
        status: 'Open',
        last_updated: '2026-12-01',
        escalation: 'No',
        ...extra,
      },
    ],
  });

  test('the stale threshold is 14 days', () => {
    assert.deepEqual(checksFor(report(risk({ last_updated: '2026-11-21' })).findings, 'R-9'), []);
    assert.deepEqual(checksFor(report(risk({ last_updated: '2026-11-20' })).findings, 'R-9'), [
      'stale',
    ]);
  });

  test('a missing target date on an open item is reported', () => {
    assert.deepEqual(checksFor(report(risk({ target_date: '' })).findings, 'R-9'), [
      'missing_date',
    ]);
  });

  test('a malformed date or rating is bad input data', () => {
    assert.deepEqual(checksFor(report(risk({ target_date: '12/31' })).findings, 'R-9'), [
      'bad_value',
    ]);
    assert.deepEqual(checksFor(report(risk({ impact: 'Severe' })).findings, 'R-9'), ['bad_value']);
  });

  test('a status outside the schema is bad_value for a risk and an assumption', () => {
    assert.deepEqual(checksFor(report(risk({ status: 'Pending' })).findings, 'R-9'), ['bad_value']);
    const assumptions = report({
      assumptions: [
        {
          id: 'A-9',
          owner: 'Pat Example',
          validation_method: 'Pat confirms the date',
          validation_date: '2026-12-31',
          status: 'Pending',
          last_updated: '2026-12-01',
        },
      ],
    }).findings;
    assert.deepEqual(checksFor(assumptions, 'A-9'), ['bad_value']);
  });

  test('an issue impact outside Low, Medium or High is bad_value', () => {
    const issues = report({
      issues: [
        {
          id: 'I-9',
          category: 'Technical',
          impact: 'Severe',
          priority: 'P2',
          owner: 'Pat Example',
          resolution: 'Pat restores the service',
          target_date: '2026-12-31',
          status: 'Open',
          last_updated: '2026-12-01',
          escalation: 'No',
        },
      ],
    }).findings;
    assert.deepEqual(checksFor(issues, 'I-9'), ['bad_value']);
  });

  test('a category outside the schema is bad_value for a risk', () => {
    assert.deepEqual(checksFor(report(risk({ category: 'Weather' })).findings, 'R-9'), [
      'bad_value',
    ]);
    assert.deepEqual(checksFor(report(risk({ category: undefined })).findings, 'R-9'), [
      'bad_value',
    ]);
  });

  test('an issue priority outside P1, P2 or P3 and a bad category are bad_value', () => {
    const issue = (extra: Record<string, unknown>) => ({
      issues: [
        {
          id: 'I-9',
          category: 'Technical',
          impact: 'High',
          priority: 'P2',
          owner: 'Pat Example',
          resolution: 'Pat restores the service',
          target_date: '2026-12-31',
          status: 'Open',
          last_updated: '2026-12-01',
          escalation: 'No',
          ...extra,
        },
      ],
    });
    assert.deepEqual(checksFor(report(issue({})).findings, 'I-9'), []);
    assert.deepEqual(checksFor(report(issue({ priority: 'P4' })).findings, 'I-9'), ['bad_value']);
    assert.deepEqual(checksFor(report(issue({ category: 'Weather' })).findings, 'I-9'), [
      'bad_value',
    ]);
  });

  test('an Unvalidated assumption stale at 14 days is reported only when last_updated is present', () => {
    const base = {
      owner: 'Pat Example',
      validation_method: 'Pat confirms the date',
      validation_date: '2026-12-31',
      status: 'Unvalidated',
    };
    const findings = report({
      assumptions: [
        { ...base, id: 'A-9', last_updated: '2026-11-20' },
        { ...base, id: 'A-10' },
        { ...base, id: 'A-11', last_updated: '2026-11-21' },
      ],
    }).findings;
    assert.deepEqual(checksFor(findings, 'A-9'), ['stale']);
    assert.deepEqual(checksFor(findings, 'A-10'), []);
    assert.deepEqual(checksFor(findings, 'A-11'), []);
  });

  test('a TBD mitigation counts as no plan for a P1', () => {
    const findings = report(
      risk({ probability: 'High', impact: 'High', priority: 'P1', mitigation: 'TBD' })
    ).findings;
    assert.deepEqual(checksFor(findings, 'R-9'), ['p1_unflagged', 'tbd']);
  });

  test('a decision needs a decision-maker and a date', () => {
    const findings = report({ decisions: [{ id: 'D-9', title: 'Chose vendor Y' }] }).findings;
    assert.deepEqual(checksFor(findings, 'D-9'), ['missing_date', 'missing_owner']);
  });
});

describe('priority matrix copy', () => {
  test('the script matrix matches the Risk Priority Matrix in the reference', () => {
    const reference = SKILL.read('references/raid_references.md');
    const rows = tableWith(
      section({ text: reference, title: 'Risk Priority Matrix' }),
      'Low impact',
      'High impact'
    );
    assert.equal(rows.length, 3);
    for (const row of rows) {
      const probability = clean(row[''] ?? '').split(/\s+/)[0] ?? '';
      for (const impact of ['Low', 'Medium', 'High']) {
        assert.equal(
          PRIORITY_MATRIX[probability]?.[impact],
          clean(row[`${impact} impact`] ?? ''),
          `${probability}/${impact}`
        );
      }
    }
    assert.equal(derivedPriority('High', 'High'), 'P1');
    assert.equal(derivedPriority('Severe', 'High'), undefined);
  });
});

describe('check_raid command line', () => {
  test('writes the report to --out and exits 0', () => {
    const dir = mkdtempSync(join(tmpdir(), 'check-raid-'));
    try {
      const out = join(dir, 'report.json');
      const result = run('--log', FIXTURE, '--today', TODAY, '--out', out);
      assert.equal(result.status, 0, result.stderr);
      const written = parseJson(readFileSync(out, 'utf8'), isRecord, 'report');
      assert.equal(written['today'], TODAY);
      assert.match(result.stderr, /check_raid: \d+ findings/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('without --out the report is printed to stdout', () => {
    const result = run('--log', FIXTURE, '--today', TODAY);
    assert.equal(result.status, 0, result.stderr);
    const written = parseJson(result.stdout, isRecord, 'report');
    assert.equal(written['today'], TODAY);
    const counts = written['counts'];
    assert.ok(isRecord(counts), 'report has counts');
    assert.deepEqual(counts['decisions'], { logged: 1 });
  });

  test('bad input exits 2 with the usage line', () => {
    const dir = mkdtempSync(join(tmpdir(), 'check-raid-'));
    try {
      const bad = join(dir, 'bad.json');
      writeFileSync(bad, '{"risks": "none"}');
      for (const args of [
        ['--log', FIXTURE],
        ['--log', bad, '--today', TODAY],
        ['--log', FIXTURE, '--today', '12/4'],
      ]) {
        const result = run(...args);
        assert.equal(result.status, 2, args.join(' '));
        assert.match(result.stderr, /usage:/);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('check_raid in the docs', () => {
  const TASKS = SKILL.read('references/task_steps.md');
  const CHECKS = [
    'missing_owner',
    'missing_date',
    'tbd',
    'bad_value',
    'priority_mismatch',
    'p1_unflagged',
    'stale',
    'assumption_overdue',
  ];

  test('the check table lists exactly the checks the script reports', () => {
    const rows = tableWith(
      section({ text: TASKS, title: 'Checking the log with check_raid.ts' }),
      'check',
      'Rule it covers'
    );
    assert.deepEqual(
      rows.map((r) => clean(r['check'] ?? '')),
      CHECKS
    );
    const emitted = new Set(
      [...readFileSync(SCRIPT, 'utf8').matchAll(/check: '([a-z_0-9]+)'/g)].map((m) => m[1])
    );
    assert.deepEqual([...emitted].sort(), [...CHECKS].sort());
  });

  test('the documented stale threshold is the script threshold', () => {
    assert.equal(STALE_DAYS, 14);
    assert.ok(
      SKILL.read('references/raid_references.md').includes(
        `${STALE_DAYS} or more days before \`--today\``
      )
    );
    assert.ok(TASKS.includes(`${STALE_DAYS} or more days before today`));
  });

  test('the missing_date row says last_updated is optional on assumptions', () => {
    const rows = tableWith(
      section({ text: TASKS, title: 'Checking the log with check_raid.ts' }),
      'check',
      'Rule it covers'
    );
    const row = rows.find((r) => clean(r['check'] ?? '') === 'missing_date');
    assert.ok(row, 'missing_date row exists');
    const rule = clean(row['Rule it covers'] ?? '');
    assert.ok(rule.includes('validation date for an Unvalidated assumption'), rule);
    assert.ok(rule.includes('optional on assumptions'), rule);
    const noDate = report({
      assumptions: [
        {
          id: 'A-9',
          owner: 'Pat Example',
          validation_method: 'Pat confirms the date',
          validation_date: '2026-12-31',
          status: 'Unvalidated',
        },
      ],
    }).findings;
    assert.deepEqual(checksFor(noDate, 'A-9'), []);
  });

  test('triage steps 1-3, 5 and 6 read the script findings', () => {
    const triage = section({ text: TASKS, title: 'Task 2: Triage Existing RAID Log' });
    const step = (n: number): string =>
      triage
        .split('\n')
        .find((line) => line.startsWith(`${n}. `))
        ?.slice(`${n}. `.length) ?? '';
    assert.ok(triage.includes('running `check_raid.ts`'));
    assert.ok(step(1).includes('`p1_unflagged`'));
    assert.ok(step(2).includes('`missing_owner`') && step(2).includes('`tbd`'));
    assert.ok(step(3).includes('`stale`'));
    assert.ok(step(5).includes('`assumption_overdue`'));
    assert.ok(step(6).includes('`priority_mismatch`'));
  });

  test('task 1 self-checks and task 5 takes its counts from the script', () => {
    const task1 = section({ text: TASKS, title: 'Task 1: Generate Initial RAID Log' });
    assert.match(task1, /Self-check before delivery: .*run `check_raid.ts`/);
    const task5 = section({ text: TASKS, title: 'Task 5: Program Close-Out Summary' });
    assert.ok(task5.includes('`counts.issues.from_risks` over `counts.risks.logged`'));
  });

  test('the skill says when the script runs', () => {
    const instructions = section({ text: SKILL.read(), title: 'Instructions' });
    assert.ok(
      instructions.includes('in Tasks 1, 2 and 5, and in Task 4 when the log has real size')
    );
    assert.ok(TASKS.includes('Tasks 1, 2 and 5 always run it'));
    assert.ok(SKILL.read().includes('without it, check the log by hand against the same rules'));
  });

  test('the JSON shape names every field the script reads', () => {
    const shape = section({
      text: SKILL.read('references/raid_references.md'),
      title: 'JSON log for check_raid.ts',
    });
    const read = new Set(
      [...readFileSync(SCRIPT, 'utf8').matchAll(/(?:entry|i|r|e|log)\['([a-z_]+)'\]/g)].map(
        (m) => m[1]
      )
    );
    for (const field of read) assert.ok(shape.includes(`"${field}"`), field ?? '');
  });
});
