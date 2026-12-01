const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { mkdtempSync, writeFileSync, existsSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const generate = require('../scripts/slides_requests.js');

const SCRIPT = join(__dirname, '../scripts/slides_requests.js');
const SAMPLE = join(__dirname, 'fixtures/live_data_sample.json');
const curated = generate.readJson(generate.CURATED_PATH, 'curated data');
const initiatives = curated.groups.flatMap((g) => g.initiatives);

function run(args) {
  const out = mkdtempSync(join(tmpdir(), 'tpm-initiative-report-'));
  const res = spawnSync(process.execPath, [SCRIPT, ...args, '--out-dir', join(out, 'slides')], {
    encoding: 'utf8',
  });
  const wrote = existsSync(join(out, 'slides', 'plan.json'));
  rmSync(out, { recursive: true, force: true });
  return { ...res, wrote };
}

const inputDir = mkdtempSync(join(tmpdir(), 'tpm-initiative-data-'));
after(() => rmSync(inputDir, { recursive: true, force: true }));

function writeTemp(name, content) {
  const file = join(inputDir, name);
  writeFileSync(file, content);
  return file;
}

test('curated initiatives.json passes validation', () => {
  assert.deepEqual(generate.validateCurated(curated), []);
});

test('initiative keys and Jira source keys are unique', () => {
  const keys = initiatives.map((i) => i.key);
  assert.equal(new Set(keys).size, keys.length);
  const detailsKeys = initiatives.map((i) => i.detailsKey || i.key);
  assert.equal(new Set(detailsKeys).size, detailsKeys.length);
  const epicsKeys = initiatives.map((i) => i.epicsKey || i.key);
  assert.equal(new Set(epicsKeys).size, epicsKeys.length);
});

test('every initiative has curated text and belongs to a named group', () => {
  curated.groups.forEach((g) => {
    assert.ok(g.name && g.subtitle && g.accentColor, JSON.stringify(g.name));
    g.initiatives.forEach((i) => {
      for (const f of ['name', 'owner', 'tableSummary', 'overview']) {
        assert.ok(typeof i[f] === 'string' && i[f].trim(), `${i.key}.${f}`);
      }
    });
  });
});

test('validateCurated reports duplicate keys and missing text', () => {
  const bad = {
    groups: [
      {
        name: 'G',
        subtitle: 'S',
        accentColor: '0074E8',
        initiatives: [
          { key: 'TPMO-1', name: 'A', owner: 'O', tableSummary: 'T', overview: 'V' },
          { key: 'TPMO-1', name: 'B', owner: 'O', tableSummary: '', overview: 'V' },
        ],
      },
    ],
  };
  const errors = generate.validateCurated(bad);
  assert.ok(
    errors.some((e) => /duplicate key/.test(e)),
    errors
  );
  assert.ok(
    errors.some((e) => /tableSummary/.test(e)),
    errors
  );
});

test('sample live data covers every curated initiative', () => {
  const live = generate.readJson(SAMPLE, 'live data');
  assert.deepEqual(generate.validateLiveData(live, curated), []);
  const groups = generate.buildGroups(curated, live);
  const byf = groups.flatMap((g) => g.initiatives).find((i) => i.key === 'PRG-165 / TPMO-47');
  assert.equal(byf.status, live.issues['PRG-165'].status);
  assert.equal(byf.epics, live.issues['TPMO-47'].epics);
});

test('validateLiveData names missing issues and malformed epics', () => {
  const live = generate.readJson(SAMPLE, 'live data');
  delete live.issues['TPMO-161'];
  live.issues['TPMO-47'].epics = [{ name: 'x' }];
  const errors = generate.validateLiveData(live, curated);
  assert.ok(
    errors.some((e) => e.includes('issues["TPMO-161"] is missing')),
    errors
  );
  assert.ok(
    errors.some((e) => e.includes('issues["TPMO-47"].epics[0]')),
    errors
  );
  assert.deepEqual(generate.validateLiveData({ issues: [] }, curated), [
    '"issues" must be an object keyed by Jira issue key',
  ]);
});

test('parseArgs requires --data and --out-dir, and takes an optional --assets', () => {
  assert.deepEqual(generate.parseArgs(['--data', 'x.json', '--out-dir', 'o']), {
    dataPath: 'x.json',
    outDir: 'o',
    assetsPath: null,
  });
  assert.equal(
    generate.parseArgs(['--data', 'x.json', '--out-dir', 'o', '--assets', 'a.json']).assetsPath,
    'a.json'
  );
  assert.throws(() => generate.parseArgs([]), /--data/);
  assert.throws(() => generate.parseArgs(['--data']), /--data/);
  assert.throws(() => generate.parseArgs(['--data', '--other']), /--data/);
  assert.throws(() => generate.parseArgs(['--data', 'x.json']), /--out-dir/);
});

test('CLI exits 1 without --data', () => {
  const res = spawnSync(process.execPath, [SCRIPT, '--out-dir', join(inputDir, 'x')], {
    encoding: 'utf8',
  });
  assert.equal(res.status, 1);
  assert.match(res.stderr, /missing --data/);
  assert.match(res.stderr, /references\/live_data_format\.md/);
  assert.equal(existsSync(join(inputDir, 'x')), false);
});

test('CLI exits 1 on unreadable, non-JSON, or incomplete live data', () => {
  const missing = run(['--data', join(inputDir, 'does-not-exist.json')]);
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /cannot read live data/);

  const notJson = run(['--data', writeTemp('not-json.json', '{ not json')]);
  assert.equal(notJson.status, 1);
  assert.match(notJson.stderr, /not valid JSON/);

  const incomplete = run(['--data', writeTemp('empty.json', JSON.stringify({ issues: {} }))]);
  assert.equal(incomplete.status, 1);
  assert.match(incomplete.stderr, /live_data_format\.md/);
  assert.match(incomplete.stderr, /issues\["TPMO-161"\] is missing/);
  assert.equal(incomplete.wrote, false);
});

test('CLI writes the batches from valid live data', () => {
  const res = run(['--data', SAMPLE]);
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.wrote, true);
  assert.match(res.stdout, /wrote \d+ batch files/);
});

test('CLI builds the deck and names an initiative with no Status Update', () => {
  const live = generate.readJson(SAMPLE, 'live data');
  live.issues['TPMO-161'].statusUpdate = null;
  const res = run(['--data', writeTemp('no-status-update.json', JSON.stringify(live))]);
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.wrote, true);
  assert.match(res.stderr, /slides_requests: warning — TPMO-161 has no Status Update/);
});

test('only the BYOF initiative reads its details and epics from different keys', () => {
  const split = initiatives.filter((i) => i.detailsKey || i.epicsKey);
  assert.deepEqual(
    split.map((i) => [i.key, i.detailsKey, i.epicsKey]),
    [['PRG-165 / TPMO-47', 'PRG-165', 'TPMO-47']]
  );
});

test('CLI exits 1 when the batches cannot be written', () => {
  const blocker = writeTemp('blocker', 'a file, not a directory');
  const res = spawnSync(
    process.execPath,
    [SCRIPT, '--data', SAMPLE, '--out-dir', join(blocker, 'slides')],
    { encoding: 'utf8' }
  );
  assert.equal(res.status, 1);
});
