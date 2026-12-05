// Approval test: the full Slides payload for the example data must match the approved copy in
// payload_snapshot.test.ts.snapshot. The contract tests check what the docs promise; this one
// catches any other change to the payload. After an intended change, rerun with
//   node --test --test-update-snapshots skills/tpm-initiative-report/tests/payload_snapshot.test.ts
// and review the snapshot diff in the pull request as you would code.
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { TestContext } from 'node:test';

import * as generate from '../scripts/slides_requests.ts';
import type { Curated, LiveData } from '../scripts/slides_requests.ts';

// A small invented curated file, not assets/initiatives.json, so editing the shipped curated data
// does not change the snapshot; only a change to the builder does.
const CURATED = join(import.meta.dirname, 'fixtures', 'curated_sample.json');
const LIVE = join(import.meta.dirname, 'fixtures', 'live_data_sample.json');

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

test('the payload for the curated and live data fixtures matches the approved snapshot', (t) => {
  // The cover prints the current month, so pin the clock.
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-11-15T12:00:00Z') });
  const outDir = join(tmpDir(t, 'report-snapshot-'), 'out');
  const curated = generate.readJson(CURATED, 'curated data') as Curated;
  const live = generate.readJson(LIVE, 'live data') as LiveData;
  assert.deepEqual(generate.validateCurated(curated), []);
  assert.deepEqual(generate.validateLiveData(live, curated), []);
  const groups = generate.buildGroups(curated, live);
  const assets = Object.fromEntries(
    generate.ASSET_FILES.map((file) => [file, `https://assets.example/${file}`])
  );
  generate.writeBatches({ groups, outDir, assets });
  t.assert.snapshot(outDirText(outDir), asText);
});
