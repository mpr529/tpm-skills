// Runs the Slides request builders the way a user's agent does: plain `node` on a copy of each
// skill outside this repo, so nothing resolves from the repo's node_modules. Replaces the bash
// smoke that ran in checks / ci-extras; as part of test:node it reaches Skynet by name.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import type { SpawnSyncReturns } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, test } from 'node:test';
import type { TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';

import { isRecord, parseJson } from './test-json.ts';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

/** A copy of `skills/<name>/` in a fresh temp dir, removed when the test ends. */
function copySkill(t: TestContext, name: string): { skill: string; out: string } {
  const root = mkdtempSync(join(tmpdir(), 'slides-smoke-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const skill = join(root, name);
  cpSync(join(repoRoot, 'skills', name), skill, { recursive: true });
  const out = join(root, 'out');
  mkdirSync(out);
  return { skill, out };
}

function node(cwd: string, args: string[]): SpawnSyncReturns<string> {
  return spawnSync(process.execPath, args, { cwd, encoding: 'utf8' });
}

function assertRan(done: SpawnSyncReturns<string>): void {
  assert.equal(done.status, 0, done.stdout + done.stderr);
}

function assertPlan(dir: string): void {
  const plan = join(dir, 'plan.json');
  assert.ok(existsSync(plan) && statSync(plan).size > 0, `${plan} is missing or empty`);
}

describe('Slides request builders run from a copy of the skill', () => {
  test('tpm-initiative-review-deck extracts Jira data and builds the deck plan', (t) => {
    const { skill, out } = copySkill(t, 'tpm-initiative-review-deck');
    const extract = join(out, 'extract.json');
    assertRan(
      node(skill, [
        'scripts/extract_jira.ts',
        '--initiative-key',
        'TPMO-9001',
        '--generated',
        '2026-11-03',
        '--out',
        extract,
        'tests/fixtures/jira_initiative.json',
        'tests/fixtures/jira_epics.json',
      ])
    );
    const deck = join(out, 'deck');
    assertRan(
      node(skill, [
        'scripts/slides_requests.ts',
        '--extract',
        extract,
        '--authored',
        'tests/fixtures/authored.json',
        '--out-dir',
        deck,
      ])
    );
    assertPlan(deck);
  });

  test('tpm-initiative-report builds the report plan', (t) => {
    const { skill, out } = copySkill(t, 'tpm-initiative-report');
    const report = join(out, 'report');
    assertRan(
      node(skill, [
        'scripts/slides_requests.ts',
        '--data',
        'tests/fixtures/live_data_sample.json',
        '--out-dir',
        report,
      ])
    );
    assertPlan(report);
  });

  test('tpm-initiative-report exits non-zero on invalid data and writes no plan', (t) => {
    const { skill, out } = copySkill(t, 'tpm-initiative-report');
    const live = parseJson(
      readFileSync(join(skill, 'tests/fixtures/live_data_sample.json'), 'utf8'),
      isRecord,
      'live_data_sample.json'
    );
    const issues = live['issues'];
    assert.ok(isRecord(issues));
    const issue = issues['TPMO-161'];
    assert.ok(isRecord(issue), 'the fixture has TPMO-161');
    issue['status'] = '';
    const bad = join(skill, 'bad.json');
    writeFileSync(bad, JSON.stringify(live));
    const dir = join(out, 'bad');
    const done = node(skill, ['scripts/slides_requests.ts', '--data', bad, '--out-dir', dir]);
    assert.notEqual(done.status, 0, 'invalid data exited 0');
    assert.ok(!existsSync(join(dir, 'plan.json')));
  });

  test('tpm-sprint-review-slide summarizes a sprint and builds the slide plan', (t) => {
    const { skill, out } = copySkill(t, 'tpm-sprint-review-slide');
    const summary = node(skill, [
      'scripts/sprint_tools.ts',
      'summarize',
      'tests/fixtures/jira_sprint_issues_page1.json',
    ]);
    assertRan(summary);
    assert.ok(summary.stdout.trim().length > 0, 'summarize printed nothing');
    const sprint = join(out, 'sprint');
    assertRan(
      node(skill, [
        'scripts/slides_requests.ts',
        '--data',
        'assets/example_slide.json',
        '--out-dir',
        sprint,
      ])
    );
    assertPlan(sprint);
  });
});
