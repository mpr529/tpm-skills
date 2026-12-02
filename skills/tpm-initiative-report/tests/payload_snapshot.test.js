// Approval test: the full Slides payload for the example data must match the approved copy in
// payload_snapshot.test.js.snapshot. The contract tests check what the docs promise; this one
// catches any other change to the payload. After an intended change, rerun with
//   node --test --test-update-snapshots skills/tpm-initiative-report/tests/payload_snapshot.test.js
// and review the snapshot diff in the pull request as you would code.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const generate = require('../scripts/slides_requests.js');

// A small invented curated file, not assets/initiatives.json, so editing the shipped curated data
// does not change the snapshot; only a change to the builder does.
const CURATED = path.join(__dirname, 'fixtures', 'curated_sample.json');
const LIVE = path.join(__dirname, 'fixtures', 'live_data_sample.json');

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

test('the payload for the curated and live data fixtures matches the approved snapshot', (t) => {
  // The cover prints the current month, so pin the clock.
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-11-15T12:00:00Z') });
  const outDir = path.join(tmpDir(t, 'report-snapshot-'), 'out');
  const curated = generate.readJson(CURATED, 'curated data');
  const live = generate.readJson(LIVE, 'live data');
  assert.deepEqual(generate.validateCurated(curated), []);
  assert.deepEqual(generate.validateLiveData(live, curated), []);
  const groups = generate.buildGroups(curated, live);
  const assets = Object.fromEntries(
    generate.ASSET_FILES.map((file) => [file, `https://assets.example/${file}`])
  );
  generate.writeBatches(groups, outDir, assets);
  t.assert.snapshot(outDirText(outDir), asText);
});
