// Approval test: the full Slides payload for the example data must match the approved copy in
// payload_snapshot.test.js.snapshot. The contract tests check what the docs promise; this one
// catches any other change to the payload. After an intended change, rerun with
//   node --test --test-update-snapshots skills/tpm-initiative-review-deck/tests/payload_snapshot.test.js
// and review the snapshot diff in the pull request as you would code.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const childProcess = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const FIXTURES = path.join(__dirname, 'fixtures');
const SCRIPT = path.join(__dirname, '../scripts/slides_requests.js');
const EXTRACT = path.join(__dirname, '../scripts/extract_jira.py');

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

function run(command, args) {
  const env = { ...process.env };
  delete env.JIRA_BASE_URL;
  const result = childProcess.spawnSync(command, args, { encoding: 'utf8', env });
  assert.equal(result.status, 0, result.stderr);
}

test('the payload for the Jira and authored fixtures matches the approved snapshot', (t) => {
  const dir = tmpDir(t, 'review-snapshot-');
  const extract = path.join(dir, 'extract.json');
  const outDir = path.join(dir, 'out');
  run('python3', [
    '-I',
    EXTRACT,
    '--initiative-key',
    'TPMO-9001',
    '--generated',
    '2026-11-03',
    '--out',
    extract,
    path.join(FIXTURES, 'jira_initiative.json'),
    path.join(FIXTURES, 'jira_epics.json'),
  ]);
  run('node', [
    SCRIPT,
    '--extract',
    extract,
    '--authored',
    path.join(FIXTURES, 'authored.json'),
    '--out-dir',
    outDir,
  ]);
  t.assert.snapshot(outDirText(outDir), asText);
});
