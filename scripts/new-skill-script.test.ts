import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import type { SpawnSyncReturns } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { hasFields, isArrayOf, isString, parseJson } from './test-json.ts';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const SKILL = 'tpm-sample-scripts';
const MODEL_SKILL = 'tpm-raid-log';

function referencePaths(text: string): string[] {
  return parseJson(
    text,
    hasFields<{ references: { path: string }[] }>({
      references: isArrayOf(hasFields<{ path: string }>({ path: isString })),
    }),
    'tsconfig.json'
  ).references.map((ref) => ref.path);
}

describe('new-skill-script scaffold', () => {
  let root = '';

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'new-skill-script-')));
    mkdirSync(join(root, 'scripts'));
    copyFileSync(
      join(repoRoot, 'scripts', 'new-skill-script.ts'),
      join(root, 'scripts', 'new-skill-script.ts')
    );
    for (const name of ['package.json', 'tsconfig.json']) {
      copyFileSync(join(repoRoot, name), join(root, name));
    }
    mkdirSync(join(root, 'skills', SKILL), { recursive: true });
    writeFileSync(join(root, 'skills', SKILL, 'SKILL.md'), '# sample\n');
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  function run(...args: string[]): SpawnSyncReturns<string> {
    return spawnSync('node', [join(root, 'scripts', 'new-skill-script.ts'), ...args], {
      cwd: root,
      encoding: 'utf8',
    });
  }

  const read = (path: string): string => readFileSync(join(root, path), 'utf8');

  test("a skill's first script gets the shape every executable skill has", () => {
    const proc = run('--', SKILL, 'check_sample');
    assert.equal(proc.status, 0, proc.stderr);
    const model = (file: string): string =>
      readFileSync(join(repoRoot, 'skills', MODEL_SKILL, 'scripts', file), 'utf8');
    assert.equal(read(`skills/${SKILL}/scripts/package.json`), model('package.json'));
    assert.equal(
      read(`skills/${SKILL}/scripts/tsconfig.json`),
      model('tsconfig.json').replaceAll(MODEL_SKILL, SKILL)
    );

    const before = referencePaths(readFileSync(join(repoRoot, 'tsconfig.json'), 'utf8'));
    const after = referencePaths(read('tsconfig.json'));
    const added = `skills/${SKILL}/scripts`;
    assert.deepEqual(
      after.filter((path) => path !== added),
      before
    );
    const skillRefs = after.filter((path) => path.startsWith('skills/'));
    assert.deepEqual(skillRefs, [...skillRefs].sort());

    const { NODE_TEST_CONTEXT: _context, ...env } = process.env;
    const suite = spawnSync(
      'node',
      ['--test', join(root, 'skills', SKILL, 'tests', 'check_sample.test.ts')],
      { cwd: root, env, encoding: 'utf8' }
    );
    assert.equal(suite.status, 0, suite.stdout + suite.stderr);

    assert.match(proc.stdout, /## Available Scripts/);
    assert.ok(
      proc.stdout.includes('| [`scripts/check_sample.ts`](scripts/check_sample.ts) |'),
      proc.stdout
    );
    assert.ok(
      proc.stdout.includes('| `scripts/package.json`, `scripts/tsconfig.json` |'),
      proc.stdout
    );
    assert.match(proc.stdout, /Node \d+ or newer" under `## Prerequisites`/);
    assert.match(proc.stdout, new RegExp(`bump:skill -- ${SKILL} minor`));
  });

  test('a second script leaves package.json, tsconfig.json and the root references alone', () => {
    assert.equal(run(SKILL, 'first_one').status, 0);
    const snapshot = ['tsconfig.json', `skills/${SKILL}/scripts/tsconfig.json`].map(read);
    const proc = run(SKILL, 'second_one.ts');
    assert.equal(proc.status, 0, proc.stderr);
    assert.deepEqual(
      ['tsconfig.json', `skills/${SKILL}/scripts/tsconfig.json`].map(read),
      snapshot
    );
    assert.ok(existsSync(join(root, 'skills', SKILL, 'scripts', 'second_one.ts')));
    assert.ok(existsSync(join(root, 'skills', SKILL, 'tests', 'second_one.test.ts')));
    assert.ok(!proc.stdout.includes('scripts/package.json'), proc.stdout);
  });

  test('rejects a missing skill, a bad name, and an existing script', () => {
    const missing = run('tpm-no-such-skill', 'check');
    assert.equal(missing.status, 1);
    assert.match(missing.stderr, /SKILL\.md does not exist/);
    assert.equal(run(SKILL, 'Check-Sample').status, 1);
    assert.equal(run(SKILL).status, 1);
    assert.equal(run(SKILL, 'check').status, 0);
    const again = run(SKILL, 'check');
    assert.equal(again.status, 1);
    assert.match(again.stderr, /already exists/);
  });
});
