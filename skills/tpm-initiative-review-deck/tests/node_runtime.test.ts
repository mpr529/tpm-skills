// The scripts run with `node <skill>/scripts/x.ts` on the user's machine, where an agent reads
// stderr. A host project may hold the installed skill under a `package.json` of its own, so these
// tests run the scripts from a copy of the skill below one.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { TestContext } from 'node:test';

const SKILL = join(import.meta.dirname, '..');
const FIXTURES = join(SKILL, 'tests/fixtures');
const fixture = (name: string) => join(FIXTURES, name);
const ENTRY_POINTS = [
  'check_order.ts',
  'extract_asks.ts',
  'extract_jira.ts',
  'finalize_deck.ts',
  'heads_up.ts',
  'prior_review.ts',
  'slides_requests.ts',
  'trace_items.ts',
  'verify_slide.ts',
];

/** The user's shell, not this test runner: no inherited NODE_OPTIONS or test-runner context. */
function userEnv(): NodeJS.ProcessEnv {
  const { NODE_OPTIONS: _options, NODE_TEST_CONTEXT: _context, ...env } = process.env;
  return { ...env, JIRA_BASE_URL: '' };
}

/** Run every shipped script under `skillDir` the way SKILL.md tells the agent to. */
function runScripts(skillDir: string, cwd: string) {
  const script = (name: string) => join(skillDir, 'scripts', name);
  const node = (args: string[]) =>
    spawnSync(process.execPath, args, { cwd, encoding: 'utf8', env: userEnv() });
  const extract = join(cwd, 'extract.json');
  return [
    node([
      script('extract_jira.ts'),
      '--initiative-key',
      'TPMO-9001',
      '--generated',
      '2026-11-03',
      '--out',
      extract,
      fixture('jira_initiative.json'),
      fixture('jira_epics.json'),
    ]),
    node([
      script('heads_up.ts'),
      '--l1-key',
      'TPMO-9001',
      '--app-url',
      'https://app.example.com/exec',
      '--ledgers',
      fixture('heads_up_ledgers.json'),
      '--risks',
      fixture('heads_up_risks.json'),
      '--today',
      '2026-11-18',
      '--out',
      join(cwd, 'heads_up.json'),
    ]),
    node([
      script('extract_asks.ts'),
      '--extract',
      fixture('asks_extract.json'),
      '--asks',
      fixture('asks_tab.json'),
      '--list-tickets',
    ]),
    node([
      script('slides_requests.ts'),
      '--extract',
      extract,
      '--authored',
      fixture('authored.json'),
      '--out-dir',
      join(cwd, 'slides'),
    ]),
    node([script('prior_review.ts'), fixture('prior_deck.json')]),
    node([
      script('trace_items.ts'),
      '--extract',
      extract,
      '--authored',
      fixture('authored.json'),
      '--out',
      join(cwd, 'trace.json'),
    ]),
    // A real check needs a slide read back from Google Slides; --help still loads the module.
    node([script('verify_slide.ts'), '--help']),
    // Likewise a real order check needs a read of the finished deck.
    node([script('check_order.ts'), '--help']),
    node([
      script('finalize_deck.ts'),
      '--deck',
      fixture('review_deck.json'),
      '--out',
      join(cwd, 'cleanup.json'),
    ]),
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
  const host = mkdtempSync(join(tmpdir(), 'review-host-'));
  t.after(() => rmSync(host, { recursive: true, force: true }));
  writeFileSync(join(host, 'package.json'), JSON.stringify(hostPackage));
  const skill = join(host, 'skills/tpm-initiative-review-deck');
  mkdirSync(skill, { recursive: true });
  cpSync(join(SKILL, 'scripts'), join(skill, 'scripts'), { recursive: true });
  if (!shipModuleMarker) rmSync(join(skill, 'scripts/package.json'));
  return host;
}

test('every entry point in scripts/ is run here', () => {
  const imported = [
    'cli.ts',
    'compact_requests.ts',
    'dates.ts',
    'deck_context.ts',
    'merge_inputs.ts',
    'review_model.ts',
    'slide_adapter.ts',
    'slides_api.ts',
    'slides_health.ts',
    'slides_intro.ts',
    'slides_risks.ts',
    'slides_voice.ts',
    'validate.ts',
  ];
  const shipped = readdirSync(join(SKILL, 'scripts')).filter((f) => f.endsWith('.ts'));
  assert.deepEqual(shipped.filter((f) => !imported.includes(f)).sort(), ENTRY_POINTS);
});

test('the scripts print nothing on stderr on the normal path, Node warnings included', (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'review-clean-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const procs = runScripts(SKILL, cwd);
  assert.equal(procs.length, ENTRY_POINTS.length);
  for (const proc of procs) {
    assert.equal(proc.status, 0, proc.stderr);
    assert.equal(proc.stderr, '');
  }
});

test('the scripts run cleanly under a host package.json that has no "type"', (t) => {
  const host = hostProject({ t, hostPackage: { name: 'host' } });
  for (const proc of runScripts(join(host, 'skills/tpm-initiative-review-deck'), host)) {
    assert.equal(proc.status, 0, proc.stderr);
    assert.equal(proc.stderr, '');
  }
});

test('the scripts run under a host package.json with "type": "commonjs"', (t) => {
  const host = hostProject({ t, hostPackage: { name: 'host', type: 'commonjs' } });
  for (const proc of runScripts(join(host, 'skills/tpm-initiative-review-deck'), host)) {
    assert.equal(proc.status, 0, proc.stderr);
    assert.equal(proc.stderr, '');
  }
});

test('the shipped scripts/package.json is what keeps those hosts working', (t) => {
  const typeless = hostProject({ t, hostPackage: { name: 'host' }, shipModuleMarker: false });
  const [warned] = runScripts(join(typeless, 'skills/tpm-initiative-review-deck'), typeless);
  assert.match(warned?.stderr ?? '', /MODULE_TYPELESS_PACKAGE_JSON/);

  const commonjs = hostProject({
    t,
    hostPackage: { name: 'host', type: 'commonjs' },
    shipModuleMarker: false,
  });
  const [crashed] = runScripts(join(commonjs, 'skills/tpm-initiative-review-deck'), commonjs);
  assert.notEqual(crashed?.status, 0);
});
