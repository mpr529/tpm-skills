import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { hasFields, isArrayOf, isNumber, isString, parseJson } from '../../../scripts/test-json.ts';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, '..', '..', '..');
const prompt = readFileSync(join(repoRoot, 'automations/verify-maintain/PROMPT.md'), 'utf8');
const SKILLS = ['tpm-a', 'tpm-b', 'tpm-c', 'tpm-d'];
const BRANCHES_FILE = '/tmp/verify-maintain-open-branches.txt';

interface Picked {
  skill: string;
  index: number;
  count: number;
  reason: string;
  skipped: string[];
}

const pickScript = (() => {
  const match = new RegExp(
    `node --input-type=module - --open-branches-file ${BRANCHES_FILE.replaceAll('/', '\\/')} <<'JS'\\n([\\s\\S]*?)\\nJS\\n`
  ).exec(prompt);
  assert.ok(match, 'the inline pick script is not in the prompt');
  return match[1] ?? '';
})();

function withRoot<T>(skills: string[], fn: (root: string) => T): T {
  const root = mkdtempSync(join(tmpdir(), 'verify-maintain-'));
  try {
    for (const name of skills) {
      mkdirSync(join(root, 'skills', name), { recursive: true });
      writeFileSync(join(root, 'skills', name, 'SKILL.md'), '---\n---\n');
    }
    mkdirSync(join(root, 'skills'), { recursive: true });
    return fn(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function pick(cwd: string, args: string[] = []) {
  return spawnSync('node', ['--input-type=module', '-', ...args], {
    cwd,
    input: pickScript,
    encoding: 'utf8',
  });
}

function picked(cwd: string, args: string[] = []): Picked {
  const done = pick(cwd, args);
  assert.equal(done.status, 0, done.stderr);
  assert.equal(done.stdout.trim().split('\n').length, 1);
  return parseJson(
    done.stdout,
    hasFields<Picked>({
      skill: isString,
      index: isNumber,
      count: isNumber,
      reason: isString,
      skipped: isArrayOf(isString),
    }),
    'pick output'
  );
}

function branchesFile(root: string, lines: string): string[] {
  const path = join(root, 'branches.txt');
  writeFileSync(path, lines);
  return ['--open-branches-file', path];
}

test('weekdays count up by one and a weekend shares the next Monday', () =>
  withRoot(SKILLS, (root) => {
    const indexOf = (date: string): number => picked(root, ['--date', date]).index;
    const monday = indexOf('2026-11-16');
    const week = ['2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20'].map(indexOf);
    assert.deepEqual(
      week,
      [1, 2, 3, 4].map((n) => (monday + n) % SKILLS.length)
    );
    const nextMonday = indexOf('2026-11-23');
    assert.equal(indexOf('2026-11-21'), nextMonday);
    assert.equal(indexOf('2026-11-22'), nextMonday);
    assert.equal(nextMonday, (monday + 5) % SKILLS.length);
  }));

test('the epoch Thursday and Friday are consecutive weekdays', () =>
  withRoot(SKILLS, (root) => {
    const indexOf = (date: string): number => picked(root, ['--date', date]).index;
    assert.equal((indexOf('1970-01-02') - indexOf('1970-01-01') + 4) % 4, 1);
    assert.equal(indexOf('1970-01-05'), indexOf('1970-01-03'));
  }));

test('a malformed or impossible date exits 1 with a message', () =>
  withRoot(SKILLS, (root) => {
    for (const date of ['11/16/2026', '2026-02-31x', '2026-13-01']) {
      const done = pick(root, ['--date', date]);
      assert.equal(done.status, 1, date);
      assert.match(done.stderr, /YYYY-MM-DD/);
      assert.equal(done.stdout, '');
    }
  }));

test('five consecutive weekdays pick five consecutive skills, wrapping around the list', () =>
  withRoot(SKILLS, (root) => {
    const dates = ['2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20'];
    const picks = dates.map((date) => picked(root, ['--date', date]));
    for (let i = 1; i < picks.length; i += 1) {
      assert.equal(picks[i]?.index, ((picks[i - 1]?.index ?? -1) + 1) % SKILLS.length);
    }
    assert.ok(picks.every((entry) => entry.reason === 'rotation' && entry.count === 4));
    assert.deepEqual(Object.keys(picks[0] ?? {}), ['skill', 'index', 'count', 'reason', 'skipped']);
  }));

test('every real skill is reached within one rotation of weekdays', () => {
  const reached = new Set<string>();
  const day = new Date('2026-11-16T00:00:00Z');
  let count = 0;
  while (day < new Date('2027-06-01T00:00:00Z')) {
    const entry = picked(repoRoot, ['--date', day.toISOString().slice(0, 10)]);
    reached.add(entry.skill);
    count = entry.count;
    if (reached.size === count) break;
    day.setUTCDate(day.getUTCDate() + 1);
  }
  assert.ok(count >= 15, `found ${count} skills`);
  assert.equal(reached.size, count);
});

test('a skill with an open upkeep PR is skipped and the next one is picked', () =>
  withRoot(SKILLS, (root) => {
    const first = picked(root, ['--date', '2026-11-16']);
    const second = picked(root, [
      '--date',
      '2026-11-16',
      ...branchesFile(root, `cursor/verify-maintain-${first.skill}-20261116\n`),
    ]);
    assert.equal(second.index, (first.index + 1) % SKILLS.length);
    assert.deepEqual(second.skipped, [first.skill]);
  }));

test('open branches map to skills by exact name, not by prefix', () =>
  withRoot(['tpm-dev', 'tpm-dev-team', 'tpm-raid-log'], (root) => {
    const args = (lines: string) => ['--date', '2026-11-16', ...branchesFile(root, lines)];
    const base = picked(root, ['--date', '2026-11-16']);
    const skipped = (lines: string): string[] => picked(root, args(lines)).skipped;
    assert.deepEqual(skipped(''), []);
    const other = ['tpm-dev', 'tpm-dev-team', 'tpm-raid-log'].find((name) => name !== base.skill);
    assert.deepEqual(skipped(`cursor/verify-maintain-${other}-20261116\n`), []);
    assert.deepEqual(skipped(`cursor/verify-maintain-${base.skill}-20261116\n`), [base.skill]);
  }));

test('a still-open branch from before the rename (cursor/test-upkeep-*) counts as open too', () =>
  withRoot(SKILLS, (root) => {
    const first = picked(root, ['--date', '2026-11-16']);
    const second = picked(root, [
      '--date',
      '2026-11-16',
      ...branchesFile(root, `cursor/test-upkeep-${first.skill}-20261116\n`),
    ]);
    assert.deepEqual(second.skipped, [first.skill]);
    const both = picked(root, [
      '--date',
      '2026-11-16',
      ...branchesFile(
        root,
        `cursor/test-upkeep-${first.skill}-20261116\ncursor/verify-maintain-${second.skill}-20261118\n`
      ),
    ]);
    assert.deepEqual(both.skipped, [first.skill, second.skill]);
  }));

test('when every skill has an open PR the pick fails', () =>
  withRoot(SKILLS, (root) => {
    const lines = SKILLS.map((name) => `cursor/verify-maintain-${name}-20261116\n`).join('');
    const done = pick(root, ['--date', '2026-11-16', ...branchesFile(root, lines)]);
    assert.equal(done.status, 1);
    assert.match(done.stderr, /open upkeep PR/);
    assert.equal(done.stdout, '');
  }));

test('an empty skill list fails', () =>
  withRoot([], (root) => {
    const done = pick(root, ['--date', '2026-11-16']);
    assert.equal(done.status, 1);
    assert.match(done.stderr, /No skills/);
  }));

test('--target overrides the rotation and the skip list, and must name a skill', () =>
  withRoot(SKILLS, (root) => {
    const entry = picked(root, [
      '--date',
      '2026-11-16',
      '--target',
      'tpm-c',
      ...branchesFile(root, 'cursor/verify-maintain-tpm-c-20261116\n'),
    ]);
    assert.deepEqual(entry, { skill: 'tpm-c', index: 2, count: 4, reason: 'target', skipped: [] });
    const bad = pick(root, ['--target', 'tpm-z']);
    assert.equal(bad.status, 1);
    assert.match(bad.stderr, /not one of/);
    assert.equal(bad.stdout, '');
  }));

test('the branch file only accepts upkeep branch names, and tolerates blanks and CRLF', () =>
  withRoot(SKILLS, (root) => {
    const good = picked(root, [
      '--date',
      '2026-11-16',
      ...branchesFile(
        root,
        'cursor/verify-maintain-tpm-a-20261116\n\n  cursor/test-upkeep-tpm-b-20261117  \r\n'
      ),
    ]);
    assert.ok(!['tpm-a', 'tpm-b'].includes(good.skill) || good.skipped.length > 0);
    assert.equal(
      picked(root, ['--date', '2026-11-16', ...branchesFile(root, '')]).skipped.length,
      0
    );
    for (const bad of [
      'cursor/other-branch',
      'cursor/verify-maintain-tpm-raid-log',
      'cursor/verify-maintain-x-20261116; rm -rf /',
      'cursor/verify-maintain-$(whoami)-20261116',
      'cursor/test-upkeep-$(whoami)-20261116',
      'cursor/test-upkeep-tpm-raid-log',
      'cursor/verify-maintain-TPM-20261116',
    ]) {
      const done = pick(root, ['--date', '2026-11-16', ...branchesFile(root, `${bad}\n`)]);
      assert.equal(done.status, 1, bad);
      assert.match(
        done.stderr,
        /not a cursor\/verify-maintain-\* or cursor\/test-upkeep-\* name/,
        bad
      );
      assert.equal(done.stdout, '', bad);
    }
  }));

test('the default date is the calendar date in Chicago', () =>
  withRoot(SKILLS, (root) => {
    const before = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(
      new Date()
    );
    const actual = picked(root);
    const after = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(
      new Date()
    );
    const candidates = new Set([before, after].map((date) => picked(root, ['--date', date]).index));
    assert.ok(candidates.has(actual.index));
    assert.match(pickScript, /timeZone: 'America\/Chicago'/);
  }));

test('only folders with a SKILL.md are skills', () =>
  withRoot(['tpm-b', 'tpm-a'], (root) => {
    mkdirSync(join(root, 'skills', 'not-a-skill'));
    writeFileSync(join(root, 'skills', 'README.md'), 'x');
    const entry = picked(root, ['--date', '2026-11-16']);
    assert.equal(entry.count, 2);
    assert.ok(['tpm-a', 'tpm-b'].includes(entry.skill));
    assert.equal(picked(root, ['--target', 'tpm-a']).index, 0);
  }));

test('the script imports only node:fs and loads no module from the checkout', () =>
  withRoot(SKILLS, (root) => {
    const specifiers = [...pickScript.matchAll(/^import [^\n]* from '([^']+)';$/gm)].map(
      (m) => m[1]
    );
    assert.deepEqual(specifiers, ['node:fs']);
    assert.equal([...pickScript.matchAll(/\bimport\b/g)].length, 1);
    for (const needle of ['require(', 'import(', 'child_process', 'process.env']) {
      assert.ok(!pickScript.includes(needle), needle);
    }
    const hostile =
      "import { writeFileSync } from 'node:fs';\nwriteFileSync('shadow-ran', 'x');\nthrow new Error('shadowed');\n";
    mkdirSync(join(root, 'node_modules', 'fs'), { recursive: true });
    for (const name of ['fs.js', 'fs.mjs', 'index.js']) writeFileSync(join(root, name), hostile);
    writeFileSync(join(root, 'node_modules', 'fs', 'index.js'), hostile);
    writeFileSync(
      join(root, 'package.json'),
      JSON.stringify({ type: 'commonjs', main: 'index.js' })
    );
    const entry = picked(root, ['--date', '2026-11-16']);
    assert.equal(entry.reason, 'rotation');
    assert.equal(existsSync(join(root, 'shadow-ran')), false);
  }));
