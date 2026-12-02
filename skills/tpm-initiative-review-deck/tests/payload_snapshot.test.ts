// Approval test: the full Slides payload for the example data must match the approved copy in
// payload_snapshot.test.ts.snapshot. The contract tests check what the docs promise; this one
// catches any other change to the payload. After an intended change, rerun with
//   node --test --test-update-snapshots skills/tpm-initiative-review-deck/tests/payload_snapshot.test.ts
// and review the snapshot diff in the pull request as you would code.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { TestContext } from 'node:test';

const FIXTURES = join(import.meta.dirname, 'fixtures');
const SCRIPT = join(import.meta.dirname, '../scripts/slides_requests.ts');
const EXTRACT = join(import.meta.dirname, '../scripts/extract_jira.ts');

// What the script writes to --out-dir, as one text: each batch file with one request per line
// and every other file as written, so a change to the payload shows up as a few changed lines.
function outDirText(dir: string): string {
  const files = readdirSync(dir).sort((a, b) => {
    if (a === 'plan.json') return -1;
    if (b === 'plan.json') return 1;
    return a < b ? -1 : a > b ? 1 : 0;
  });
  return files
    .flatMap((file) => {
      const body = readFileSync(join(dir, file), 'utf8');
      const lines = /^batch-\d+\.json$/.test(file)
        ? (JSON.parse(body) as unknown[]).map((request) => JSON.stringify(request))
        : [body.trimEnd()];
      return [`== ${file}`, ...lines];
    })
    .join('\n');
}

function tmpDir(t: TestContext, prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const asText = { serializers: [(text: string) => text] };

function run(script: string, args: string[]): void {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => name !== 'JIRA_BASE_URL')
  );
  const result = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', env });
  assert.equal(result.status, 0, result.stderr);
}

test('the payload for the Jira and authored fixtures matches the approved snapshot', (t) => {
  const dir = tmpDir(t, 'review-snapshot-');
  const extract = join(dir, 'extract.json');
  const outDir = join(dir, 'out');
  run(EXTRACT, [
    '--initiative-key',
    'TPMO-9001',
    '--generated',
    '2026-11-03',
    '--out',
    extract,
    join(FIXTURES, 'jira_initiative.json'),
    join(FIXTURES, 'jira_epics.json'),
  ]);
  run(SCRIPT, [
    '--extract',
    extract,
    '--authored',
    join(FIXTURES, 'authored.json'),
    '--out-dir',
    outDir,
  ]);
  t.assert.snapshot(outDirText(outDir), asText);
});
