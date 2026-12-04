// Approval test: the full Slides payload for the example data must match the approved copy in
// payload_snapshot.test.ts.snapshot. The contract tests check what the docs promise; this one
// catches any other change to the payload. After an intended change, rerun with
//   node --test --test-update-snapshots skills/tpm-sprint-review-slide/tests/payload_snapshot.test.ts
// and review the snapshot diff in the pull request as you would code.
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { TestContext } from 'node:test';

import * as generate from '../scripts/slides_requests.ts';

const EXAMPLE = join(import.meta.dirname, '../assets/example_slide.json');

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

test('the payload for assets/example_slide.json matches the approved snapshot', (t) => {
  const outDir = join(tmpDir(t, 'sprint-snapshot-'), 'out');
  const data: unknown = JSON.parse(readFileSync(EXAMPLE, 'utf8'));
  generate.buildPlan({ rawData: data, outDir, args: {}, env: {} });
  t.assert.snapshot(outDirText(outDir), asText);
});
