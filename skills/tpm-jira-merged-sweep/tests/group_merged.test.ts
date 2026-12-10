// group_merged.ts sorts tickets stuck in Merged into Groups A, B and C (references/merged_groups.md),
// so the Merged-to-Done proposal holds only tickets whose release shipped.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import {
  DEFAULT_MIN_AGE_DAYS,
  EXIT_INPUT,
  EXIT_OK,
  group,
  issuesFrom,
  main,
  parseDay,
  type Groups,
} from '../scripts/group_merged.ts';
import { section, Skill } from './skill-smoke.ts';
import { hasFields, isArrayOf, isRecord, parseJson } from './test-json.ts';

const SKILL = new Skill(import.meta.filename);
const SCRIPT = join(import.meta.dirname, '../scripts/group_merged.ts');
const FIXTURE = join(import.meta.dirname, 'fixtures/search.json');
const TODAY = new Date('2026-12-09T00:00:00Z');
const GROUPS = SKILL.read('references/merged_groups.md');

const isGroups = hasFields<Groups>({
  groupA: isArrayOf(isRecord) as never,
  groupB: isArrayOf(isRecord) as never,
  groupC: isArrayOf(isRecord) as never,
  groupD: isArrayOf(isRecord) as never,
  skipped: isRecord as never,
});

function fixtureGroups(): Groups {
  return group(issuesFrom(parseJson(readFileSync(FIXTURE, 'utf8'), isRecord, FIXTURE)), TODAY);
}

function keys(rows: { key: string }[]): string[] {
  return rows.map((r) => r.key);
}

describe('grouping', () => {
  test('only a ticket whose every Fix Version shipped is in Group A', () => {
    assert.deepEqual(keys(fixtureGroups().groupA), ['ABC-1']);
  });

  test('released and unreleased versions together go to Group D, naming the unreleased ones', () => {
    const groups = fixtureGroups();
    assert.deepEqual(keys(groups.groupD), ['ABC-2']);
    assert.deepEqual(groups.groupD[0]?.versions, ['lib 1.3.0', 'lib 1.3.1']);
    assert.deepEqual(groups.groupD[0]?.unreleased, ['lib 1.3.0']);
  });

  test('unreleased versions go to Group B and no version to Group C', () => {
    const groups = fixtureGroups();
    assert.deepEqual(keys(groups.groupB), ['ABC-3']);
    assert.deepEqual(keys(groups.groupC), ['ABC-4']);
  });

  test('tickets not in Merged or updated too recently are skipped and counted', () => {
    assert.deepEqual(fixtureGroups().skipped, { notMerged: 1, tooRecent: 1 });
  });

  test('no ticket lands in two groups', () => {
    const groups = fixtureGroups();
    const all = [...groups.groupA, ...groups.groupB, ...groups.groupC, ...groups.groupD].map(
      (r) => r.key
    );
    assert.equal(new Set(all).size, all.length);
  });

  test('a missing assignee reads Unassigned', () => {
    assert.equal(fixtureGroups().groupD.find((r) => r.key === 'ABC-2')?.assignee, 'Unassigned');
  });

  test('the age guard fails closed on a missing or unparsable updated date', () => {
    const shipped = [{ name: 'lib 2.0.0', released: true }];
    const ticket = (key: string, updated?: string) => ({
      key,
      fields: {
        summary: key,
        status: { name: 'Merged' },
        fixVersions: shipped,
        ...(updated && { updated }),
      },
    });
    const groups = group(
      [ticket('ABC-10'), ticket('ABC-11', 'garbage'), ticket('ABC-12', '2026-12-08T10:00:00.000Z')],
      TODAY
    );
    assert.deepEqual(keys(groups.groupA), []);
    assert.equal(groups.skipped.tooRecent, 3);
  });

  test('a bare array of issues is accepted and anything else is refused', () => {
    assert.equal(issuesFrom([]).length, 0);
    assert.throws(() => issuesFrom({ total: 0 }));
  });
});

describe('documented rules match the script', () => {
  test('the query waits the same number of days as the script default', () => {
    const query = section({ text: GROUPS, title: 'Query' });
    assert.ok(query.includes(`updated <= -${DEFAULT_MIN_AGE_DAYS}d`));
    assert.ok(query.includes(`${DEFAULT_MIN_AGE_DAYS}-day wait`));
  });

  test('the group table names the same four rules', () => {
    const table = section({ text: GROUPS, title: 'Groups' });
    assert.match(table, /\| A \| Every Fix Version has `released` true \| Propose Done \|/);
    assert.match(table, /\| B \| One or more Fix Versions, none released \| Owner looks \|/);
    assert.match(table, /\| C \| No Fix Version \| Owner looks \|/);
    assert.match(table, /\| D \| Released and unreleased Fix Versions both \| Owner confirms \|/);
  });
});

describe('command line', () => {
  test('no input exits with the input error', () => {
    assert.equal(main([]), EXIT_INPUT);
  });

  test('a bad flag exits with the input error', () => {
    assert.equal(main([FIXTURE, '--today', 'yesterday']), EXIT_INPUT);
  });

  test('--today must be a real calendar date', () => {
    assert.equal(main([FIXTURE, '--today', '2026-13-45']), EXIT_INPUT);
    assert.equal(main([FIXTURE, '--today', '2026-02-31']), EXIT_INPUT);
    assert.equal(parseDay('2026-02-31'), null);
    assert.equal(parseDay('2026-02-28')?.toISOString(), '2026-02-28T00:00:00.000Z');
  });

  test('a run on the fixture prints the groups as JSON', () => {
    const run = spawnSync(process.execPath, [SCRIPT, FIXTURE, '--today', '2026-12-09'], {
      encoding: 'utf8',
    });
    assert.equal(run.status, EXIT_OK, run.stderr);
    const out = parseJson(run.stdout, isGroups, 'group_merged.ts output');
    assert.equal(out.groupA.length, 1);
    assert.equal(out.groupD.length, 1);
  });
});
