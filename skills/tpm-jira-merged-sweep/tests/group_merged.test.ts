// group_merged.ts sorts tickets stuck in Merged into Groups A, B, C and D
// (references/merged_groups.md), so the Merged-to-Done proposal holds only tickets whose release
// shipped after their last merge.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { section, Skill } from '../../../scripts/skill-smoke.ts';
import { hasFields, isArrayOf, isRecord, parseJson } from '../../../scripts/test-json.ts';
import {
  DEFAULT_MIN_AGE_DAYS,
  EXIT_INPUT,
  EXIT_OK,
  group,
  issuesFrom,
  main,
  parseArgs,
  parseDay,
  parseReleaseDates,
  type Groups,
} from '../scripts/group_merged.ts';

const SKILL = new Skill(import.meta.filename);
const SCRIPT = join(import.meta.dirname, '../scripts/group_merged.ts');
const FIXTURE = join(import.meta.dirname, 'fixtures/search.json');
const TODAY = new Date('2026-12-09T00:00:00Z');
const GROUPS = SKILL.read('references/merged_groups.md');

function merged(key: string, updated: string, fixVersions: object[]) {
  return { key, fields: { summary: key, status: { name: 'Merged' }, updated, fixVersions } };
}

const isGroups = hasFields<Groups>({
  groupA: isArrayOf(isRecord) as never,
  groupB: isArrayOf(isRecord) as never,
  groupC: isArrayOf(isRecord) as never,
  groupD: isArrayOf(isRecord) as never,
  remergeChecks: isArrayOf(isRecord) as never,
  missingReleaseDates: isArrayOf(isRecord) as never,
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
    const shipped = [{ name: 'lib 2.0.0', released: true, releaseDate: '2026-11-01' }];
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

  test('a released version with no release date sends the ticket to Group D', () => {
    const groups = group(
      [merged('ABC-20', '2026-11-01T10:00:00.000Z', [{ name: 'lib 3.0.0', released: true }])],
      TODAY
    );
    assert.deepEqual(keys(groups.groupA), []);
    assert.deepEqual(keys(groups.groupD), ['ABC-20']);
    assert.match(groups.groupD[0]?.reason ?? '', /no release date/);
  });

  test('a Rosie version with a null release date is listed as missing and dated from the supplied file', () => {
    const rosie = { id: '1465734', name: 'react-dart 7.3.3', released: true, releaseDate: null };
    const issues = [merged('FED-5514', '2026-11-01T10:00:00.000Z', [rosie])];
    const first = group(issues, TODAY);
    assert.deepEqual(keys(first.groupD), ['FED-5514']);
    assert.deepEqual(first.missingReleaseDates, [{ id: '1465734', name: 'react-dart 7.3.3' }]);
    const dated = group(issues, TODAY, { releaseDates: new Map([['1465734', '2026-11-24']]) });
    assert.deepEqual(keys(dated.groupA), ['FED-5514']);
    assert.deepEqual(dated.missingReleaseDates, []);
    assert.equal(
      dated.remergeChecks[0]?.jql,
      'key in (FED-5514) AND status changed to Merged after "2026-11-25"'
    );
    const byName = group(issues, TODAY, {
      releaseDates: new Map([['react-dart 7.3.3', '2026-11-24']]),
    });
    assert.deepEqual(keys(byName.groupA), ['FED-5514']);
  });

  test('a Jira release date wins over a supplied one, and a version dated nowhere stays in Group D', () => {
    const issues = [
      merged('ABC-30', '2026-11-01T10:00:00.000Z', [
        { id: '1', name: 'lib 1.0.0', released: true, releaseDate: '2026-10-01' },
      ]),
      merged('ABC-31', '2026-11-01T10:00:00.000Z', [
        { id: '2', name: 'lib 2.0.0', released: true, releaseDate: null },
      ]),
    ];
    const groups = group(issues, TODAY, { releaseDates: new Map([['1', '2026-10-20']]) });
    assert.deepEqual(keys(groups.groupA), ['ABC-30']);
    assert.match(groups.remergeChecks[0]?.jql ?? '', /after "2026-10-02"/);
    assert.deepEqual(keys(groups.groupD), ['ABC-31']);
    assert.match(
      groups.groupD[0]?.reason ?? '',
      /no release date in Jira or in the supplied dates/
    );
  });

  test('a ticket merged again after its release goes to Group D, not Group A', () => {
    const issues = issuesFrom(parseJson(readFileSync(FIXTURE, 'utf8'), isRecord, FIXTURE));
    const groups = group(issues, TODAY, { remerged: new Set(['ABC-1']) });
    assert.deepEqual(keys(groups.groupA), []);
    assert.equal(
      groups.groupD.find((r) => r.key === 'ABC-1')?.reason,
      'moved to Merged again after a release'
    );
  });

  test('each Group A ticket gets a re-merge query from the day after its earliest release', () => {
    const shipped = (day: string) => [{ name: `lib ${day}`, released: true, releaseDate: day }];
    const groups = group(
      [
        merged('ABC-30', '2026-11-01T10:00:00.000Z', [
          ...shipped('2026-10-15'),
          ...shipped('2026-10-01'),
        ]),
        merged('ABC-31', '2026-11-01T10:00:00.000Z', shipped('2026-10-01')),
        merged('ABC-32', '2026-11-01T10:00:00.000Z', shipped('2026-10-31')),
      ],
      TODAY
    );
    assert.deepEqual(groups.remergeChecks, [
      {
        releasedOn: '2026-10-01',
        keys: ['ABC-30', 'ABC-31'],
        jql: 'key in (ABC-30, ABC-31) AND status changed to Merged after "2026-10-02"',
      },
      {
        releasedOn: '2026-10-31',
        keys: ['ABC-32'],
        jql: 'key in (ABC-32) AND status changed to Merged after "2026-11-01"',
      },
    ]);
  });

  test('the age guard holds a ticket exactly at the minimum age and skips one a minute younger', () => {
    const shipped = [{ name: 'lib 2.0.0', released: true, releaseDate: '2026-11-01' }];
    const groups = group(
      [
        merged('ABC-40', '2026-11-25T00:00:00.000Z', shipped),
        merged('ABC-41', '2026-11-25T00:01:00.000Z', shipped),
      ],
      TODAY
    );
    assert.deepEqual(keys(groups.groupA), ['ABC-40']);
    assert.equal(groups.skipped.tooRecent, 1);
  });

  test('a minimum age of 0 lets a ticket updated today through', () => {
    const shipped = [{ name: 'lib 2.0.0', released: true, releaseDate: '2026-11-01' }];
    const groups = group([merged('ABC-42', '2026-12-09T00:00:00.000Z', shipped)], TODAY, {
      minAgeDays: 0,
    });
    assert.deepEqual(keys(groups.groupA), ['ABC-42']);
  });

  test('a bare array of issues is accepted and anything else is refused', () => {
    assert.equal(issuesFrom([]).length, 0);
    assert.throws(() => issuesFrom({ total: 0 }));
    assert.throws(() => issuesFrom([null]), /issues\[0\] is not an object/);
    assert.throws(() => issuesFrom({ issues: [{ key: 'ABC-1' }, 'ABC-2'] }), /issues\[1\]/);
  });
});

describe('documented rules match the script', () => {
  test('the query waits the same number of days as the script default', () => {
    const query = section({ text: GROUPS, title: 'Query' });
    assert.ok(query.includes(`updated <= -${DEFAULT_MIN_AGE_DAYS}d`));
    assert.ok(query.includes(`${DEFAULT_MIN_AGE_DAYS}-day wait`));
  });

  test('the re-merge query in the docs is the one the script prints', () => {
    assert.ok(
      GROUPS.includes('`key in (KEYS) AND status changed to Merged after "<day after release>"`')
    );
    const [check] = fixtureGroups().remergeChecks;
    assert.match(
      check?.jql ?? '',
      /^key in \(ABC-1\) AND status changed to Merged after "2026-10-16"$/
    );
  });

  test('the group table names the same four rules', () => {
    const table = section({ text: GROUPS, title: 'Groups' });
    assert.match(
      table,
      /\| A \| Every Fix Version has `released` true and a release date \(Jira, else rmconsole\), and no re-merge after the earliest \| Propose Done \|/
    );
    assert.match(table, /\| B \| One or more Fix Versions, none released \| Owner looks \|/);
    assert.match(table, /\| C \| No Fix Version \| Owner looks \|/);
    assert.match(
      table,
      /\| D \| Released and unreleased Fix Versions both, or all released but unproven \| Owner confirms \|/
    );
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

  test('--min-age-days takes a whole number of days and nothing else', () => {
    assert.equal(parseArgs([FIXTURE, '--min-age-days', '0']).minAgeDays, 0);
    for (const bad of ['-1', 'ten', '', '1.5']) {
      assert.equal(main([FIXTURE, '--min-age-days', bad]), EXIT_INPUT, bad);
    }
  });

  test('without --today the age is measured from now', () => {
    const { today, minAgeDays } = parseArgs([FIXTURE]);
    assert.ok(Math.abs(today.getTime() - Date.now()) < 60_000);
    assert.equal(minAgeDays, DEFAULT_MIN_AGE_DAYS);
  });

  test('--remerged takes a comma list of issue keys and nothing else', () => {
    assert.deepEqual(
      [...parseArgs([FIXTURE, '--remerged', 'ABC-1, ABC-2']).remerged],
      ['ABC-1', 'ABC-2']
    );
    assert.equal(main([FIXTURE, '--remerged', 'abc-1']), EXIT_INPUT);
    assert.equal(main([FIXTURE, '--remerged', '']), EXIT_INPUT);
  });

  test('--release-dates takes a JSON object of version to calendar date and nothing else', () => {
    assert.deepEqual(
      [...parseReleaseDates({ '1465734': '2026-11-24' })],
      [['1465734', '2026-11-24']]
    );
    for (const bad of [null, [], { x: '2026-13-01' }, { x: 5 }, { '': '2026-11-24' }])
      assert.throws(() => parseReleaseDates(bad));
    const dir = mkdtempSync(join(tmpdir(), 'merged-dates-'));
    const badFile = join(dir, 'bad.json');
    writeFileSync(badFile, '{"1465734": "Nov 24"}');
    assert.equal(main([FIXTURE, '--release-dates', badFile]), EXIT_INPUT);
    assert.equal(main([FIXTURE, '--release-dates', join(dir, 'missing.json')]), EXIT_INPUT);
    assert.equal(main([FIXTURE, '--release-dates', '--today']), EXIT_INPUT);
  });

  test('a run with --release-dates moves a dated Rosie version into Group A', () => {
    const dir = mkdtempSync(join(tmpdir(), 'merged-dates-'));
    const search = join(dir, 'search.json');
    const dates = join(dir, 'dates.json');
    const rosie = { id: '9', name: 'app 1.2.3', released: true, releaseDate: null };
    writeFileSync(search, JSON.stringify([merged('ABC-40', '2026-11-01T10:00:00.000Z', [rosie])]));
    writeFileSync(dates, JSON.stringify({ '9': '2026-11-20' }));
    const run = spawnSync(
      process.execPath,
      [SCRIPT, search, '--today', '2026-12-09', '--release-dates', dates],
      { encoding: 'utf8' }
    );
    assert.equal(run.status, EXIT_OK, run.stderr);
    const out = parseJson(run.stdout, isGroups, 'group_merged.ts output');
    assert.deepEqual(keys(out.groupA), ['ABC-40']);
    assert.equal(out.missingReleaseDates.length, 0);
  });

  test('the usage line runs the script from the skill folder', () => {
    const run = spawnSync(process.execPath, [SCRIPT], { encoding: 'utf8' });
    assert.equal(run.status, EXIT_INPUT);
    assert.match(run.stderr, /node \$SK\/scripts\/group_merged\.ts/);
  });

  test('a run on the fixture prints the groups as JSON', () => {
    const run = spawnSync(process.execPath, [SCRIPT, FIXTURE, '--today', '2026-12-09'], {
      encoding: 'utf8',
    });
    assert.equal(run.status, EXIT_OK, run.stderr);
    const out = parseJson(run.stdout, isGroups, 'group_merged.ts output');
    assert.equal(out.groupA.length, 1);
    assert.equal(out.groupD.length, 1);
    assert.equal(out.remergeChecks.length, 1);
  });

  test('a run with --remerged moves that ticket out of Group A', () => {
    const run = spawnSync(
      process.execPath,
      [SCRIPT, FIXTURE, '--today', '2026-12-09', '--remerged', 'ABC-1'],
      { encoding: 'utf8' }
    );
    assert.equal(run.status, EXIT_OK, run.stderr);
    const out = parseJson(run.stdout, isGroups, 'group_merged.ts output');
    assert.equal(out.groupA.length, 0);
    assert.equal(out.groupD.length, 2);
  });
});
