import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { repoRoot as root } from './docs-lib.ts';

const RUN_NODE_TESTS_SCRIPT = join(root, 'scripts/run_skill_node_tests.sh');

function run({ script, cwd, env }: { script: string; cwd: string; env: Record<string, string> }) {
  // Without this, a nested `node --test` reports to this runner instead of printing its results.
  // A CI run's TEST_REPORTS_DIR would make the nested run overwrite the real skills report.
  const { NODE_TEST_CONTEXT: _context, TEST_REPORTS_DIR: _reports, ...inherited } = process.env;
  return spawnSync('bash', [script], { cwd, env: { ...inherited, ...env }, encoding: 'utf8' });
}

/** A fresh repo-shaped temp tree with an empty `skills/`, removed after `body` runs. */
function withTempRepo(body: (dir: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), 'skill-test-discovery-'));
  try {
    mkdirSync(join(dir, 'skills'));
    body(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('run_skill_node_tests with REQUIRE_SUITES fails when no suites exist', () => {
  withTempRepo((dir) => {
    const proc = run({
      script: RUN_NODE_TESTS_SCRIPT,
      cwd: dir,
      env: {
        RUN_SKILL_NODE_TESTS_REQUIRE_SUITES: '1',
        REPO_ROOT: dir,
      },
    });
    assert.equal(proc.status, 1);
    assert.ok(proc.stderr.includes('no skills/*/tests/*.test.{js,ts} suites found'), proc.stderr);
  });
});

test('run_skill_node_tests with REQUIRE_SUITES fails when a skill with .ts scripts has no suite', () => {
  withTempRepo((dir) => {
    const testDir = join(dir, 'skills/tpm-other/tests');
    mkdirSync(testDir, { recursive: true });
    writeFileSync(
      join(testDir, 'other.test.ts'),
      "import test from 'node:test';\ntest('ok', () => {});\n"
    );
    const scriptsDir = join(dir, 'skills/tpm-untested/scripts');
    mkdirSync(scriptsDir, { recursive: true });
    writeFileSync(join(scriptsDir, 'build.ts'), 'export const x = 1;\n');
    const proc = run({
      script: RUN_NODE_TESTS_SCRIPT,
      cwd: dir,
      env: {
        RUN_SKILL_NODE_TESTS_REQUIRE_SUITES: '1',
        REPO_ROOT: dir,
      },
    });
    assert.equal(proc.status, 1);
    assert.ok(
      proc.stderr.includes('required suite missing: skills/tpm-untested/tests/*.test.{js,ts}'),
      proc.stderr
    );
  });
});

test('run_skill_node_tests runs a skill whose only suite is a .test.ts file', () => {
  withTempRepo((dir) => {
    const skill = join(dir, 'skills/tpm-typed');
    mkdirSync(join(skill, 'scripts'), { recursive: true });
    mkdirSync(join(skill, 'tests'), { recursive: true });
    writeFileSync(join(skill, 'scripts/build.ts'), 'export const answer: number = 42;\n');
    writeFileSync(
      join(skill, 'tests/build.test.ts'),
      "import assert from 'node:assert/strict';\nimport test from 'node:test';\n" +
        "import { answer } from '../scripts/build.ts';\n" +
        "test('typed suite ran', () => assert.equal(answer, 42));\n"
    );
    writeFileSync(join(dir, 'package.json'), '{"type": "module"}\n');
    const proc = run({
      script: RUN_NODE_TESTS_SCRIPT,
      cwd: dir,
      env: {
        RUN_SKILL_NODE_TESTS_REQUIRE_SUITES: '1',
        REPO_ROOT: dir,
      },
    });
    assert.equal(proc.status, 0, proc.stderr || proc.stdout);
    assert.match(proc.stdout, /==> node --test \(1 file\(s\)\)/);
    assert.ok(proc.stdout.includes('typed suite ran'), proc.stdout);
    assert.ok(!existsSync(join(dir, 'test-reports')), 'no report without TEST_REPORTS_DIR');
  });
});

test('run_skill_node_tests with TEST_REPORTS_DIR writes JUnit and still prints spec', () => {
  withTempRepo((dir) => {
    const tests = join(dir, 'skills/tpm-reported/tests');
    mkdirSync(tests, { recursive: true });
    writeFileSync(
      join(tests, 'one.test.ts'),
      "import test from 'node:test';\ntest('reported suite ran', () => {});\n"
    );
    writeFileSync(join(dir, 'package.json'), '{"type": "module"}\n');
    const proc = run({
      script: RUN_NODE_TESTS_SCRIPT,
      cwd: dir,
      env: { REPO_ROOT: dir, TEST_REPORTS_DIR: 'reports/nested' },
    });
    assert.equal(proc.status, 0, proc.stderr || proc.stdout);
    assert.match(proc.stdout, /✔ reported suite ran/);
    const xml = readFileSync(join(dir, 'reports/nested/skills.xml'), 'utf8');
    assert.match(xml, /^<\?xml /);
    assert.match(xml, /<testcase name="reported suite ran"/);
  });
});

test('run_skill_node_tests with REQUIRE_SUITES fails when a skill with scripts has no suite', () => {
  withTempRepo((dir) => {
    const testDir = join(dir, 'skills/tpm-other/tests');
    mkdirSync(testDir, { recursive: true });
    writeFileSync(
      join(testDir, 'other.test.js'),
      "const test = require('node:test');\ntest('ok', () => {});\n"
    );
    const scriptsDir = join(dir, 'skills/tpm-untested/scripts');
    mkdirSync(scriptsDir, { recursive: true });
    writeFileSync(join(scriptsDir, 'generate.js'), 'module.exports = {};\n');
    const proc = run({
      script: RUN_NODE_TESTS_SCRIPT,
      cwd: dir,
      env: {
        RUN_SKILL_NODE_TESTS_REQUIRE_SUITES: '1',
        REPO_ROOT: dir,
      },
    });
    assert.equal(proc.status, 1);
    assert.ok(proc.stderr.includes('required suite missing'), proc.stderr);
  });
});

test('run_skill_node_tests succeeds on the repo with the require flag', () => {
  const proc = run({
    script: RUN_NODE_TESTS_SCRIPT,
    cwd: root,
    env: { RUN_SKILL_NODE_TESTS_REQUIRE_SUITES: '1' },
  });
  assert.equal(proc.status, 0, proc.stderr || proc.stdout);
  assert.match(proc.stdout, /==> node --test \(\d+ file\(s\)\)/);
  assert.ok(proc.stdout.includes('clean strips Jira wiki markup'));
  assert.ok(proc.stdout.includes('sprints dedupes and puts active first'));
});
