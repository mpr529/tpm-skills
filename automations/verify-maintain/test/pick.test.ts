import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  listSkills,
  main,
  pickSkill,
  readOpenBranches,
  rotationDate,
  skippedByBranches,
  weekdayOrdinal,
} from '../pick.ts';
import { hasFields, isArrayOf, isString, optional, parseJson } from '../../../scripts/test-json.ts';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, '..', '..', '..');
const pickScript = join(here, '..', 'pick.ts');
const SKILLS = ['tpm-a', 'tpm-b', 'tpm-c', 'tpm-d'];
const isPick = hasFields<{ reason: string; skill: string; skipped?: string[] }>({
  reason: isString,
  skill: isString,
  skipped: optional(isArrayOf(isString)),
});

function withTempDir<T>(fn: (dir: string) => T): T {
  const dir = mkdtempSync(join(tmpdir(), 'verify-maintain-'));
  try {
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function runCli(args: string[]) {
  return spawnSync('node', [pickScript, ...args], { encoding: 'utf8' });
}

test('weekdays count up by one and a weekend shares the next Monday', () => {
  const monday = weekdayOrdinal('2026-11-16');
  const week = ['2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20'].map(weekdayOrdinal);
  assert.deepEqual(week, [monday + 1, monday + 2, monday + 3, monday + 4]);
  assert.equal(weekdayOrdinal('2026-11-21'), monday + 5);
  assert.equal(weekdayOrdinal('2026-11-22'), monday + 5);
  assert.equal(weekdayOrdinal('2026-11-23'), monday + 5);
});

test('the epoch Thursday and Friday are consecutive weekdays', () => {
  assert.equal(weekdayOrdinal('1970-01-02') - weekdayOrdinal('1970-01-01'), 1);
  assert.equal(weekdayOrdinal('1970-01-05'), weekdayOrdinal('1970-01-03'));
});

test('a malformed or impossible date is rejected', () => {
  assert.throws(() => weekdayOrdinal('11/16/2026'), /YYYY-MM-DD/);
  assert.throws(() => weekdayOrdinal('2026-02-31x'), /YYYY-MM-DD/);
  assert.throws(() => weekdayOrdinal('2026-13-01'), /not a real date/);
});

test('five consecutive weekdays pick five consecutive skills, wrapping around the list', () => {
  const dates = ['2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20'];
  const picks = dates.map((date) => pickSkill(SKILLS, { date }));
  const indexes = picks.map((pick) => pick.index);
  indexes.slice(1).forEach((index, i) => {
    assert.equal(index, ((indexes[i] ?? -1) + 1) % SKILLS.length);
  });
  assert.ok(picks.every((pick) => pick.reason === 'rotation' && pick.count === 4));
});

test('every real skill is reached within one rotation of weekdays', () => {
  const skills = listSkills(repoRoot);
  assert.ok(skills.length >= 15, `found ${skills.length} skills`);
  const reached = new Set<string>();
  const day = new Date('2026-11-16T00:00:00Z');
  while (reached.size < skills.length && day < new Date('2027-06-01T00:00:00Z')) {
    const date = day.toISOString().slice(0, 10);
    reached.add(pickSkill(skills, { date }).skill);
    day.setUTCDate(day.getUTCDate() + 1);
  }
  assert.deepEqual([...reached].sort(), skills);
});

test('a skill with an open upkeep PR is skipped and the next one is picked', () => {
  const date = '2026-11-16';
  const first = pickSkill(SKILLS, { date });
  const second = pickSkill(SKILLS, { date, skip: [first.skill] });
  assert.equal(second.index, (first.index + 1) % SKILLS.length);
  assert.deepEqual(second.skipped, [first.skill]);
});

test('when every skill has an open PR the pick fails', () => {
  assert.throws(() => pickSkill(SKILLS, { date: '2026-11-16', skip: SKILLS }), /open upkeep PR/);
});

test('an empty skill list fails', () => {
  assert.throws(() => pickSkill([], { date: '2026-11-16' }), /No skills/);
});

test('--target overrides the rotation and the skip list, and must name a skill', () => {
  const pick = pickSkill(SKILLS, { date: '2026-11-16', skip: ['tpm-c'], target: 'tpm-c' });
  assert.deepEqual(pick, { skill: 'tpm-c', index: 2, count: 4, reason: 'target', skipped: [] });
  assert.throws(() => pickSkill(SKILLS, { date: '2026-11-16', target: 'tpm-z' }), /not one of/);
});

test('open branches map to skills by exact name, not by prefix', () => {
  const skills = ['tpm-dev', 'tpm-dev-team', 'tpm-raid-log'];
  assert.deepEqual(skippedByBranches(skills, ['cursor/test-upkeep-tpm-dev-team-20261116']), [
    'tpm-dev-team',
  ]);
  assert.deepEqual(
    skippedByBranches(skills, ['cursor/test-upkeep-tpm-dev-20261116', 'cursor/other-tpm-raid-log']),
    ['tpm-dev']
  );
  assert.deepEqual(skippedByBranches(skills, []), []);
});

test('the branch file only accepts upkeep branch names', () =>
  withTempDir((dir) => {
    const file = join(dir, 'branches.txt');
    writeFileSync(
      file,
      'cursor/test-upkeep-tpm-raid-log-20261116\n\n  cursor/test-upkeep-tpm-debate-20261117  \r\n'
    );
    assert.deepEqual(readOpenBranches(file), [
      'cursor/test-upkeep-tpm-raid-log-20261116',
      'cursor/test-upkeep-tpm-debate-20261117',
    ]);
    writeFileSync(file, '');
    assert.deepEqual(readOpenBranches(file), []);
    for (const bad of [
      'cursor/other-branch',
      'cursor/test-upkeep-tpm-raid-log',
      'cursor/test-upkeep-x-20261116; rm -rf /',
      'cursor/test-upkeep-$(whoami)-20261116',
      'cursor/test-upkeep-TPM-20261116',
    ]) {
      writeFileSync(file, `${bad}\n`);
      assert.throws(() => readOpenBranches(file), /not a cursor\/test-upkeep-\* name/, bad);
    }
  }));

test('the rotation date is the calendar date in Chicago, not UTC', () => {
  assert.equal(rotationDate(new Date('2026-11-17T03:00:00Z')), '2026-11-16');
  assert.equal(rotationDate(new Date('2026-11-17T12:00:00Z')), '2026-11-17');
});

test('only folders with a SKILL.md are skills', () =>
  withTempDir((dir) => {
    for (const name of ['tpm-b', 'tpm-a']) {
      mkdirSync(join(dir, 'skills', name), { recursive: true });
      writeFileSync(join(dir, 'skills', name, 'SKILL.md'), '---\n---\n');
    }
    mkdirSync(join(dir, 'skills', 'not-a-skill'));
    writeFileSync(join(dir, 'skills', 'README.md'), 'x');
    assert.deepEqual(listSkills(dir), ['tpm-a', 'tpm-b']);
    const line = main(['--date', '2026-11-16'], dir);
    assert.ok(line.endsWith('\n'));
    assert.deepEqual(Object.keys(JSON.parse(line)), [
      'skill',
      'index',
      'count',
      'reason',
      'skipped',
    ]);
  }));

test('the CLI prints one JSON line, combines --skip with the branch file, and exits 1 on error', () =>
  withTempDir((dir) => {
    const ok = runCli(['--date', '2026-11-16']);
    assert.equal(ok.status, 0, ok.stderr);
    const first = parseJson(ok.stdout, isPick, 'pick output');
    assert.equal(ok.stdout.trim().split('\n').length, 1);

    const file = join(dir, 'branches.txt');
    writeFileSync(file, `cursor/test-upkeep-${first.skill}-20261116\n`);
    const skipped = runCli(['--date', '2026-11-16', '--open-branches-file', file]);
    assert.equal(skipped.status, 0, skipped.stderr);
    const next = parseJson(skipped.stdout, isPick, 'pick output');
    assert.notEqual(next.skill, first.skill);
    assert.deepEqual(next.skipped, [first.skill]);

    const bad = runCli(['--target', 'tpm-does-not-exist']);
    assert.equal(bad.status, 1);
    assert.match(bad.stderr, /not one of/);
    assert.equal(bad.stdout, '');
  }));

test('the CLI runs from the repo root with the relative path PROMPT.md uses', () => {
  const result = spawnSync(
    'node',
    ['automations/verify-maintain/pick.ts', '--date', '2026-11-16'],
    { cwd: repoRoot, encoding: 'utf8' }
  );
  assert.equal(result.status, 0, result.stderr);
  const pick = parseJson(result.stdout, isPick, 'pick output');
  assert.equal(pick.reason, 'rotation');
  assert.ok(listSkills(repoRoot).includes(pick.skill));
  assert.equal(result.stdout.trim().split('\n').length, 1);
});

test('the CLI also runs through a symlinked path', () =>
  withTempDir((dir) => {
    const link = join(dir, 'pick-link.ts');
    symlinkSync(pickScript, link);
    const result = spawnSync('node', [link, '--date', '2026-11-16'], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(parseJson(result.stdout, isPick, 'pick output').reason, 'rotation');
  }));

test('importing pick.ts prints nothing and does not run the CLI', () => {
  const result = spawnSync(
    'node',
    ['--input-type=module', '-e', `await import(${JSON.stringify(pickScript)});`],
    { cwd: repoRoot, encoding: 'utf8' }
  );
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, '');
  assert.equal(result.stderr, '');
});
