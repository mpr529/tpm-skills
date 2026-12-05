// The scripts run with `node <skill>/scripts/x.ts` on the user's machine, where an agent reads
// stderr. A host project may hold the installed skill under a `package.json` of its own, so these
// tests run the scripts from a copy of the skill below one.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { TestContext } from 'node:test';

const SKILL = join(import.meta.dirname, '..');
const SAMPLE = join(SKILL, 'tests/fixtures/live_data_sample.json');
const ASSETS = join(SKILL, 'tests/fixtures/assets_sample.json');
const JIRA_RESULTS = ['jira_batch_part1.json', 'jira_batch_part2.json'].map((f) =>
  join(SKILL, 'tests/fixtures', f)
);

/** The user's shell, not this test runner: no inherited NODE_OPTIONS or test-runner context. */
function userEnv(): NodeJS.ProcessEnv {
  const { NODE_OPTIONS: _options, NODE_TEST_CONTEXT: _context, ...env } = process.env;
  return env;
}

/**
 * Run every shipped script under `skillDir` the way SKILL.md tells the agent to. With `--assets`
 * and the sample data the builder still warns about initiatives with no Status Update, so only
 * the `slides_requests: warning` lines it means to print may reach stderr.
 */
function runScripts(skillDir: string, cwd: string) {
  const node = (args: string[]) =>
    spawnSync(process.execPath, args, { cwd, encoding: 'utf8', env: userEnv() });
  return [
    node([join(skillDir, 'scripts/extract_live_data.ts'), '--list-keys']),
    node([
      join(skillDir, 'scripts/extract_live_data.ts'),
      '--out',
      join(cwd, 'live.json'),
      ...JIRA_RESULTS,
    ]),
    node([
      join(skillDir, 'scripts/slides_requests.ts'),
      '--data',
      SAMPLE,
      '--out-dir',
      join(cwd, 'out'),
      '--assets',
      ASSETS,
    ]),
    // A real check needs a slide read back from Google Slides; --help still loads the module.
    node([join(skillDir, 'scripts/verify_slide.ts'), '--help']),
    node([join(skillDir, 'scripts/check_order.ts'), '--help']),
  ];
}

function unexpectedStderr(stderr: string): string[] {
  return stderr.split('\n').filter((line) => line && !line.startsWith('slides_requests: warning'));
}

/** A host project at a temp dir with `hostPackage` as its package.json and a copy of the skill. */
function hostProject({
  t,
  hostPackage,
  shipModuleMarker = true,
}: {
  t: TestContext;
  hostPackage: object;
  shipModuleMarker?: boolean;
}): string {
  const host = mkdtempSync(join(tmpdir(), 'report-host-'));
  t.after(() => rmSync(host, { recursive: true, force: true }));
  writeFileSync(join(host, 'package.json'), JSON.stringify(hostPackage));
  const skill = join(host, 'skills/tpm-initiative-report');
  mkdirSync(skill, { recursive: true });
  cpSync(join(SKILL, 'scripts'), join(skill, 'scripts'), { recursive: true });
  cpSync(join(SKILL, 'assets'), join(skill, 'assets'), { recursive: true });
  if (!shipModuleMarker) rmSync(join(skill, 'scripts/package.json'));
  return host;
}

test('the scripts print only their own warnings on stderr, Node warnings included', (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'report-clean-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  for (const proc of runScripts(SKILL, cwd)) {
    assert.equal(proc.status, 0, proc.stderr);
    assert.deepEqual(unexpectedStderr(proc.stderr), []);
  }
});

test('the scripts run cleanly under a host package.json that has no "type"', (t) => {
  const host = hostProject({ t, hostPackage: { name: 'host' } });
  for (const proc of runScripts(join(host, 'skills/tpm-initiative-report'), host)) {
    assert.equal(proc.status, 0, proc.stderr);
    assert.deepEqual(unexpectedStderr(proc.stderr), []);
  }
});

test('the scripts run under a host package.json with "type": "commonjs"', (t) => {
  const host = hostProject({ t, hostPackage: { name: 'host', type: 'commonjs' } });
  for (const proc of runScripts(join(host, 'skills/tpm-initiative-report'), host)) {
    assert.equal(proc.status, 0, proc.stderr);
    assert.deepEqual(unexpectedStderr(proc.stderr), []);
  }
});

test('the shipped scripts/package.json is what keeps those hosts working', (t) => {
  const typeless = hostProject({ t, hostPackage: { name: 'host' }, shipModuleMarker: false });
  const [warned] = runScripts(join(typeless, 'skills/tpm-initiative-report'), typeless);
  assert.match(warned?.stderr ?? '', /MODULE_TYPELESS_PACKAGE_JSON/);

  const commonjs = hostProject({
    t,
    hostPackage: { name: 'host', type: 'commonjs' },
    shipModuleMarker: false,
  });
  const [crashed] = runScripts(join(commonjs, 'skills/tpm-initiative-report'), commonjs);
  assert.notEqual(crashed?.status, 0);
});
