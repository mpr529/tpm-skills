// Approval test: the full Slides payload for the example data must match the approved copy in
// payload_snapshot.test.js.snapshot. The contract tests check what the docs promise; this one
// catches any other change to the payload. After an intended change, rerun with
//   node --test --test-update-snapshots skills/tpm-pillar-review-deck/tests/payload_snapshot.test.js
// and review the snapshot diff in the pull request as you would code.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const build = require('../scripts/build_requests.js');

const EXAMPLE = path.join(__dirname, '..', 'assets', 'example_review.json');

// What the script writes to --out-dir, as one text: each batch file with one request per line
// and every other file as written, so a change to the payload shows up as a few changed lines.
function outDirText(dir) {
  const files = fs
    .readdirSync(dir)
    .sort((a, b) => (a === 'plan.json' ? -1 : b === 'plan.json' ? 1 : a < b ? -1 : a > b ? 1 : 0));
  return files
    .flatMap((file) => {
      const body = fs.readFileSync(path.join(dir, file), 'utf8');
      const lines = /^batch-\d+\.json$/.test(file)
        ? JSON.parse(body).map((r) => JSON.stringify(r))
        : [body.trimEnd()];
      return [`== ${file}`, ...lines];
    })
    .join('\n');
}

function tmpDir(t, prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const asText = { serializers: [(text) => text] };

test('the payload for assets/example_review.json matches the approved snapshot', (t) => {
  const outDir = path.join(tmpDir(t, 'pillar-snapshot-'), 'out');
  assert.equal(build.main(['--data', EXAMPLE, '--out-dir', outDir]), 0);
  t.assert.snapshot(outDirText(outDir), asText);
});
