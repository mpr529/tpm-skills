import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import type { SpawnSyncReturns } from 'node:child_process';
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { parse } from 'yaml';

import { collectErrors } from './validate-marketplace.ts';
import { collectErrorsAndWarnings } from './validate-skills.ts';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const NAME = 'tpm-sample-scaffold';

/** The scaffold may still be `.mjs` while the TypeScript migration is in flight. */
const newSkillScript = ['new-skill.ts', 'new-skill.mjs']
  .map((file) => join(repoRoot, 'scripts', file))
  .find((path) => existsSync(path));

interface Marketplace {
  plugins: Record<string, { skills: string[] }>;
}

describe('new-skill scaffold', () => {
  let root = '';

  beforeEach(() => {
    assert.ok(newSkillScript, 'scripts/new-skill.ts (or .mjs) is missing');
    root = realpathSync(mkdtempSync(join(tmpdir(), 'new-skill-')));
    mkdirSync(join(root, 'scripts'));
    mkdirSync(join(root, 'skills'));
    copyFileSync(newSkillScript, join(root, 'scripts', basename(newSkillScript)));
    cpSync(join(repoRoot, 'templates'), join(root, 'templates'), { recursive: true });
    cpSync(join(repoRoot, 'assets'), join(root, 'assets'), { recursive: true });
    for (const name of ['marketplace.yaml', 'README.md']) {
      copyFileSync(join(repoRoot, name), join(root, name));
    }
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  function runNewSkill(...args: string[]): SpawnSyncReturns<string> {
    const script = join(root, 'scripts', basename(newSkillScript ?? ''));
    return spawnSync('node', [script, ...args], { cwd: root, encoding: 'utf8' });
  }

  test('scaffold passes the validators', () => {
    const proc = runNewSkill('--', NAME);
    assert.equal(proc.status, 0, proc.stderr);
    const skill = join(root, 'skills', NAME);
    assert.ok(existsSync(join(skill, 'SKILL.md')));
    assert.ok(existsSync(join(skill, 'references', 'process-reference.md')));
    assert.ok(!readFileSync(join(skill, 'SKILL.md'), 'utf8').includes('{{'));
    const harness = join('tests', 'skill-smoke.ts');
    assert.deepEqual(
      readFileSync(join(skill, harness)),
      readFileSync(join(repoRoot, 'templates', 'skill', harness))
    );
    const starter = readFileSync(join(skill, 'tests', 'skill.test.ts'), 'utf8');
    assert.ok(starter.includes(`Tests for the ${NAME} skill`), starter);
    assert.ok(!starter.includes('{{'));
    assert.deepEqual(readdirSync(join(skill, 'tests')).sort(), ['skill-smoke.ts', 'skill.test.ts']);

    // The starter runs the package smoke, which fails only on the TODO stubs an author replaces.
    const { NODE_TEST_CONTEXT: _context, ...env } = process.env;
    const suite = spawnSync(
      'node',
      ['--test', '--test-reporter=tap', join(skill, 'tests', 'skill.test.ts')],
      { cwd: root, env, encoding: 'utf8' }
    );
    const failed = [...suite.stdout.matchAll(/^\s*not ok \d+ - (.+)$/gm)].map((m) => m[1]);
    assert.deepEqual(
      failed,
      ['quality rules are a checklist', 'no placeholder text', 'package smoke'],
      suite.stdout
    );
    assert.match(suite.stdout, /^# pass 23$/m);
    assert.match(suite.stdout, /^# skipped 1$/m);

    const result = collectErrorsAndWarnings({ repoRoot: root, strictDuplicateTriggers: true });
    assert.deepEqual(result.errors, []);
    assert.deepEqual(result.warnings, []);
    const manifestErrors = collectErrors({
      manifestPath: join(root, 'marketplace.yaml'),
      repoRoot: root,
      skillsRoot: join(root, 'skills'),
    });
    assert.deepEqual(
      manifestErrors.filter((error) => !error.includes('does not resolve')),
      [],
      manifestErrors.join('\n')
    );

    const manifest = parse(readFileSync(join(root, 'marketplace.yaml'), 'utf8')) as Marketplace;
    const listed = Object.values(manifest.plugins).flatMap((plugin) => plugin.skills);
    assert.ok(listed.includes(`skills/${NAME}`), listed.join('\n'));
    assert.deepEqual(listed, [...listed].sort());
    const readme = readFileSync(join(root, 'README.md'), 'utf8');
    assert.ok(readme.includes(`| [${NAME}](skills/${NAME}/SKILL.md) |`));
  });

  test('rejects bad or existing names', () => {
    assert.equal(runNewSkill('Bad_Name').status, 1);
    mkdirSync(join(root, 'skills', NAME));
    const proc = runNewSkill(NAME);
    assert.equal(proc.status, 1);
    assert.ok(proc.stderr.includes('already exists'), proc.stderr);
  });

  test('templates are not treated as skills', () => {
    assert.ok(!existsSync(join(repoRoot, 'skills', 'skill')));
    assert.ok(!existsSync(join(repoRoot, 'templates', 'skill', '.no-process-reference')));
  });
});
