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
const EXAMPLE = join(SKILL, 'assets/example_review.json');
const DECK = join(SKILL, 'tests/fixtures/deck_edited.json');

/** The user's shell, not this test runner: no inherited NODE_OPTIONS or test-runner context. */
function userEnv(): NodeJS.ProcessEnv {
  const { NODE_OPTIONS: _options, NODE_TEST_CONTEXT: _context, ...env } = process.env;
  return env;
}

/** Run the shipped scripts under `skillDir` the way SKILL.md tells the agent to. */
function runScripts(skillDir: string, cwd: string) {
  const node = (args: string[]) =>
    spawnSync(process.execPath, args, { cwd, encoding: 'utf8', env: userEnv() });
  const script = join(skillDir, 'scripts/build_requests.ts');
  return [
    node([script, '--data', EXAMPLE, '--out-dir', join(cwd, 'new')]),
    node([script, '--data', EXAMPLE, '--deck', DECK, '--out-dir', join(cwd, 'update')]),
    node([join(skillDir, 'scripts/check_deck.ts'), '--deck', DECK]),
  ];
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
  const host = mkdtempSync(join(tmpdir(), 'pillar-host-'));
  t.after(() => rmSync(host, { recursive: true, force: true }));
  writeFileSync(join(host, 'package.json'), JSON.stringify(hostPackage));
  const skill = join(host, 'skills/tpm-pillar-review-deck');
  mkdirSync(skill, { recursive: true });
  cpSync(join(SKILL, 'scripts'), join(skill, 'scripts'), { recursive: true });
  if (!shipModuleMarker) rmSync(join(skill, 'scripts/package.json'));
  return host;
}

test('the scripts print nothing on stderr on the normal path, Node warnings included', (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'pillar-clean-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  for (const proc of runScripts(SKILL, cwd)) {
    assert.equal(proc.status, 0, proc.stderr);
    assert.equal(proc.stderr, '');
  }
});

test('the scripts run cleanly under a host package.json that has no "type"', (t) => {
  const host = hostProject({ t, hostPackage: { name: 'host' } });
  for (const proc of runScripts(join(host, 'skills/tpm-pillar-review-deck'), host)) {
    assert.equal(proc.status, 0, proc.stderr);
    assert.equal(proc.stderr, '');
  }
});

test('the scripts run under a host package.json with "type": "commonjs"', (t) => {
  const host = hostProject({ t, hostPackage: { name: 'host', type: 'commonjs' } });
  for (const proc of runScripts(join(host, 'skills/tpm-pillar-review-deck'), host)) {
    assert.equal(proc.status, 0, proc.stderr);
    assert.equal(proc.stderr, '');
  }
});

test('the shipped scripts/package.json is what keeps those hosts working', (t) => {
  const typeless = hostProject({ t, hostPackage: { name: 'host' }, shipModuleMarker: false });
  const [warned] = runScripts(join(typeless, 'skills/tpm-pillar-review-deck'), typeless);
  assert.match(warned?.stderr ?? '', /MODULE_TYPELESS_PACKAGE_JSON/);

  const commonjs = hostProject({
    t,
    hostPackage: { name: 'host', type: 'commonjs' },
    shipModuleMarker: false,
  });
  const [crashed] = runScripts(join(commonjs, 'skills/tpm-pillar-review-deck'), commonjs);
  assert.notEqual(crashed?.status, 0);
});
