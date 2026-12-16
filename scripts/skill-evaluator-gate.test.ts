import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import type { SpawnSyncReturns } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, relative, resolve } from 'node:path';
import { describe, test } from 'node:test';
import type { TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  JUNIT_DIR,
  POLICY_PATH,
  checkSkill,
  countFindings,
  qualityScore,
  renderSummary,
  stageSkill,
} from './skill-evaluator-gate.ts';
import type { Outcome, PassResult } from './skill-evaluator-gate.ts';

const GATE = join(dirname(fileURLToPath(import.meta.url)), 'skill-evaluator-gate.ts');

/** Stands in for `skillevaluator`: records what each pass scanned and its argv, then reports. */
const FAKE_SKILLEVALUATOR = `#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const args = process.argv.slice(2);
const out = args[args.indexOf('-o') + 1];
const target = args[args.length - 1];
const mode = args.includes('--checks') ? 'security' : 'checks';
fs.mkdirSync(out, { recursive: true });
const seen = fs
  .readdirSync(target, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => path.relative(target, path.join(entry.parentPath, entry.name)))
  .sort();
const name = path.basename(target);
const fail = name === process.env.FAKE_FAIL_SKILL && mode === process.env.FAKE_FAIL_PASS;
const findings = [{ severity: fail ? 'high' : 'medium' }];
const report = { results: [{ validator: mode, status: fail ? 'failed' : 'passed',
  findings, quality: { overall_score: 85.0 } }] };
fs.writeFileSync(path.join(out, 'skillevaluator-output-1.json'), JSON.stringify(report));
if (args[args.indexOf('-r') + 1].split(',').includes('junit')) {
  fs.writeFileSync(path.join(out, 'skillevaluator-output-1.junit.xml'), '<testsuites name="' + mode + '"/>');
}
fs.writeFileSync(path.join(process.env.FAKE_LOG_DIR, mode + '-' + name), seen.join('\\n'));
fs.writeFileSync(path.join(process.env.FAKE_LOG_DIR, 'argv-' + mode + '-' + name), args.join('\\n'));
console.log('fake run', mode, target);
process.exit(fail ? 1 : 0);
`;

function write(path: string, content: string | Uint8Array = 'x'): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
}

function tempDir(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), 'skill-evaluator-gate-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function filesUnder(dir: string): string[] {
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((path) => statSync(join(dir, path)).isFile())
    .map((path) => path.split('\\').join('/'))
    .sort();
}

describe('stage skill', () => {
  test('stage drops code and binary files', (t) => {
    const tmp = tempDir(t);
    const skill = join(tmp, 'skills', 'tpm-demo');
    write(join(skill, 'SKILL.md'), '# demo');
    write(join(skill, 'references', 'process-reference.md'));
    write(join(skill, 'references', 'guide.md'));
    write(join(skill, 'references', 'brand', 'font.woff2'), new Uint8Array([0xff, 0xfe, 0, 1]));
    write(join(skill, 'scripts', 'run.ts'));
    write(join(skill, 'tests', 'run.test.ts'));
    write(join(skill, 'tests', 'other.ts'));
    const staged = stageSkill(skill, join(tmp, 'stage'));
    assert.deepEqual(filesUnder(staged), [
      'SKILL.md',
      'references/guide.md',
      'references/process-reference.md',
    ]);
    assert.equal(relative(join(tmp, 'stage'), staged), 'tpm-demo');
  });

  test('stage skips an allowlisted vendored bundle, not other vendor files', (t) => {
    const tmp = tempDir(t);
    const skill = join(tmp, 'skills', 'tpm-pillar-review-deck');
    write(join(skill, 'SKILL.md'), '# demo');
    write(join(skill, 'vendor', 'initiative.mjs'));
    write(join(skill, 'vendor', 'other.mjs'));
    const staged = stageSkill(skill, join(tmp, 'stage'));
    assert.deepEqual(filesUnder(staged), ['SKILL.md', 'vendor/other.mjs']);
  });
});

describe('check skill', () => {
  test('security pass scans the stage root skill without nesting', async (t) => {
    const root = tempDir(t);
    const skill = join(root, 'skills', 'tpm-demo');
    write(join(skill, 'SKILL.md'), '# demo');
    write(join(skill, 'references', 'guide.md'));
    const stageRoot = join(root, 'stage');
    const targets = new Map<string, string>();
    const fakeRunPass = ({ name, target }: { name: string; target: string }) => {
      targets.set(name, target);
      return Promise.resolve({ pass: name, ok: true } as PassResult);
    };

    await checkSkill({
      skill,
      outRoot: join(root, 'out'),
      stageRoot,
      policy: undefined,
      minScore: undefined,
      runOne: fakeRunPass,
    });

    assert.equal(targets.get('checks'), skill);
    assert.equal(targets.get('security'), join(stageRoot, 'tpm-demo'));
    assert.ok(statSync(join(stageRoot, 'tpm-demo', 'SKILL.md')).isFile());
    assert.ok(!existsSync(join(stageRoot, 'tpm-demo', 'tpm-demo')));
  });
});

describe('policy overlay', () => {
  const PROMOTED = [
    'SECURITY.Unknown (RP1)',
    'SECURITY.Sudo/Root Execution (PE2)',
    'SECURITY.Unrestricted Tool Access (EA1)',
    'SECURITY.Session Persistence (RA2)',
  ];

  test('overlay promotes the four risk rules to high', () => {
    const text = readFileSync(POLICY_PATH, 'utf8');
    const found = Object.fromEntries(
      Array.from(text.matchAll(/^\s*["']?(SECURITY\.[^":']+)["']?:\s*(\w+)\s*$/gm), (match) => [
        match[1],
        match[2],
      ])
    );
    assert.deepEqual(found, Object.fromEntries(PROMOTED.map((key) => [key, 'high'])));
  });

  test('quality score reads the quality result', () => {
    const report = { results: [{ validator: 'Other' }, { quality: { overall_score: 83.5 } }] };
    assert.equal(qualityScore(report), 83.5);
    assert.equal(qualityScore({}), null);
  });
});

interface GateRun {
  done: SpawnSyncReturns<string>;
  root: string;
  logs: string;
  summary: string;
}

describe('gate run', () => {
  function runGate(
    t: TestContext,
    extraEnv: Record<string, string> = {},
    extraArgs: string[] = []
  ): GateRun {
    const root = tempDir(t);
    for (const name of ['tpm-one', 'tpm-two']) {
      write(join(root, 'skills', name, 'SKILL.md'));
      write(join(root, 'skills', name, 'scripts', 'run.ts'));
      write(join(root, 'skills', name, 'references', 'notes.md'));
    }
    write(join(root, 'skills', 'not-a-skill', 'README.md'));
    const binDir = join(root, 'bin');
    const fake = join(binDir, 'skillevaluator');
    write(fake, FAKE_SKILLEVALUATOR);
    chmodSync(fake, 0o755);
    const logs = join(root, 'logs');
    mkdirSync(logs);
    const summary = join(root, 'step-summary.md');
    const done = spawnSync(
      process.execPath,
      [
        GATE,
        '--skills-dir',
        join(root, 'skills'),
        '--out',
        join(root, 'out'),
        '--workers',
        '2',
        ...extraArgs,
      ],
      {
        encoding: 'utf8',
        env: {
          ...process.env,
          PATH: `${binDir}${delimiter}${process.env['PATH'] ?? ''}`,
          FAKE_LOG_DIR: logs,
          GITHUB_STEP_SUMMARY: summary,
          ...extraEnv,
        },
      }
    );
    return { done, root, logs, summary };
  }

  const lines = (path: string): string[] => readFileSync(path, 'utf8').split('\n');

  test('passes when every pass exits zero', (t) => {
    const { done, root, summary } = runGate(t);
    assert.equal(done.status, 0, done.stdout + done.stderr);
    assert.ok(readFileSync(summary, 'utf8').includes('2 of 2 skills pass'));
    assert.ok(statSync(join(root, 'out', 'summary.md')).isFile());
    assert.ok(statSync(join(root, 'out', 'tpm-one', 'security', 'console.log')).isFile());
    assert.ok(!done.stdout.includes('not-a-skill'));
  });

  test('each pass scans what it should', (t) => {
    const { logs } = runGate(t);
    const checks = lines(join(logs, 'checks-tpm-one'));
    const security = lines(join(logs, 'security-tpm-one'));
    assert.ok(checks.includes(join('scripts', 'run.ts')));
    assert.ok(!security.includes(join('scripts', 'run.ts')));
    assert.ok(security.includes(join('references', 'notes.md')));
  });

  test('every pass writes JUnit, gathered into one folder for Skynet', (t) => {
    const { done, root, logs } = runGate(t, {
      FAKE_FAIL_SKILL: 'tpm-two',
      FAKE_FAIL_PASS: 'security',
    });
    assert.equal(done.status, 1, 'a failed pass still leaves its report');
    for (const name of ['checks-tpm-one', 'security-tpm-one']) {
      const argv = lines(join(logs, `argv-${name}`));
      assert.equal(argv[argv.indexOf('-r') + 1], 'json,markdown,junit');
    }
    const junit = join(root, 'out', JUNIT_DIR);
    assert.deepEqual(readdirSync(junit).sort(), [
      'tpm-one-checks.xml',
      'tpm-one-security.xml',
      'tpm-two-checks.xml',
      'tpm-two-security.xml',
    ]);
    assert.equal(
      readFileSync(join(junit, 'tpm-two-security.xml'), 'utf8'),
      '<testsuites name="security"/>'
    );
  });

  test('every pass gets the policy overlay and min score', (t) => {
    const { logs } = runGate(t);
    for (const name of ['checks-tpm-one', 'security-tpm-one']) {
      const argv = lines(join(logs, `argv-${name}`));
      const policy = argv[argv.indexOf('--policy') + 1] ?? '';
      assert.equal(resolve(policy), POLICY_PATH);
      assert.ok(statSync(policy).isFile());
      assert.equal(argv[argv.indexOf('--min-score') + 1], '80');
    }
  });

  test('fails and names the skill when a pass fails', (t) => {
    const { done, summary } = runGate(t, {
      FAKE_FAIL_SKILL: 'tpm-two',
      FAKE_FAIL_PASS: 'security',
    });
    assert.equal(done.status, 1);
    const text = readFileSync(summary, 'utf8');
    assert.ok(text.includes('1 of 2 skills pass'));
    assert.ok(text.includes('| `tpm-two` | 85 | pass | FAIL (exit 1) | 1 |'), text);
    assert.ok(done.stdout.includes('::error title=skill-evaluator::tpm-two security pass failed'));
  });

  test('--only scans just the named skills', (t) => {
    const { done, root, summary, logs } = runGate(t, {}, ['--only', 'tpm-two']);
    assert.equal(done.status, 0, done.stdout + done.stderr);
    assert.ok(readFileSync(summary, 'utf8').includes('1 of 1 skills pass'));
    assert.ok(existsSync(join(logs, 'checks-tpm-two')));
    assert.ok(!existsSync(join(logs, 'checks-tpm-one')));
    assert.ok(!existsSync(join(root, 'out', 'tpm-one')));
    assert.deepEqual(readdirSync(join(root, 'out', JUNIT_DIR)).sort(), [
      'tpm-two-checks.xml',
      'tpm-two-security.xml',
    ]);
  });

  test('--only takes names separated by spaces or commas', (t) => {
    const { done, summary } = runGate(t, {}, ['--only', 'tpm-one tpm-two,tpm-one']);
    assert.equal(done.status, 0, done.stdout + done.stderr);
    assert.ok(readFileSync(summary, 'utf8').includes('2 of 2 skills pass'));
  });

  test('--only with an unknown or empty list is a usage error that runs nothing', (t) => {
    for (const only of ['tpm-one,tpm-missing', 'not-a-skill', '']) {
      const { done, logs } = runGate(t, {}, ['--only', only]);
      assert.equal(done.status, 2, only);
      assert.ok(done.stderr.includes('argument --only'), done.stderr);
      assert.deepEqual(readdirSync(logs), [], 'no pass ran');
    }
  });

  test('missing skillevaluator is a usage error', (t) => {
    const tmp = tempDir(t);
    const skills = join(tmp, 'skills');
    write(join(skills, 'tpm-one', 'SKILL.md'));
    const done = spawnSync(
      process.execPath,
      [GATE, '--skills-dir', skills, '--out', join(tmp, 'o')],
      { encoding: 'utf8', env: { ...process.env, PATH: join(tmp, 'empty') } }
    );
    assert.equal(done.status, 2);
    assert.ok(done.stderr.includes('install-skill-evaluator.sh'), done.stderr);
  });

  test('count findings ignores unknown severities', () => {
    const report = { results: [{ findings: [{ severity: 'High' }, { severity: 'info' }, {}] }] };
    assert.equal(countFindings(report).high, 1);
    assert.equal(
      Object.values(countFindings(report)).reduce((sum, count) => sum + count, 0),
      1
    );
  });
});

test("summary scores format like Python's :g", () => {
  const outcome = (skill: string, score: unknown): Outcome => ({
    skill,
    passes: ['checks', 'security'].map((pass) => ({
      pass,
      ok: true,
      exit: 0,
      findings: { critical: 0, high: 0, medium: 0, low: 0 },
      score,
      log: '',
    })),
  });
  const cases: Array<[unknown, string]> = [
    [85, '85'],
    [83.5, '83.5'],
    [79.999999, '80'],
    [10.03125, '10.0312'],
    [10.03375, '10.0337'],
    [99.99995, '99.9999'],
    [123456.5, '123456'],
    [1234567, '1.23457e+06'],
    [0.00001, '1e-05'],
    [0.0001234, '0.0001234'],
    [0, '0'],
    [true, '1'],
    [null, 'n/a'],
  ];
  const summary = renderSummary(cases.map(([score], index) => outcome(`s${index}`, score)));
  for (const [index, [, cell]] of cases.entries()) {
    assert.ok(summary.includes(`| \`s${index}\` | ${cell} | pass | pass | 0 | 0 | 0 |`), cell);
  }
});
