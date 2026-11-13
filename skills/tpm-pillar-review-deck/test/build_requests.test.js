const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const build = require('../scripts/build_requests.js');

const EXAMPLE = path.join(__dirname, '..', 'references', 'example_review.json');

function example() {
  return JSON.parse(fs.readFileSync(EXAMPLE, 'utf8'));
}

function requests(deck, label) {
  return deck.batches.find((b) => b.label === label).requests;
}

function allRequests(deck) {
  return deck.batches.flatMap((b) => b.requests);
}

function insertedText(reqs, objectId, row) {
  return reqs
    .filter((r) => r.insertText && r.insertText.objectId === objectId)
    .filter((r) => row === undefined || r.insertText.cellLocation.rowIndex === row)
    .map((r) => r.insertText.text);
}

function errorsFor(data) {
  return build.validate(data).join('\n');
}

function manyCaps(n, { firstName } = {}) {
  return Array.from({ length: n }, (_, i) => ({
    key: `TPMO-${2000 + i}`,
    name: firstName !== undefined && i === 0 ? firstName : `Capability ${i}`,
    status: 'Planned',
    health: 'on_track',
  }));
}

function appendixListLineCounts(reqs, objectIdPrefix) {
  return ['fc', 'ac', 'sc'].map(
    (suffix) => insertedText(reqs, `${objectIdPrefix}_${suffix}`)[0].split('\n').length
  );
}

test('example review builds a deck titled by pillar and date', () => {
  const deck = build.buildDeck(example());
  assert.equal(deck.title, 'Sustainability Pillar Review 11-4-26');
  assert.equal(deck.slides.length, 14);
  assert.deepEqual(
    deck.slides.slice(-3).map((s) => s.objectId),
    ['l1_01_pg', 'l1_02_pg', 'l1_03_pg']
  );
});

test('a shared L2 is listed on its pillar slide and the other-pillar slide', () => {
  const reqs = requests(build.buildDeck(example()), 'appendix L2 lists');
  const text = (id) => insertedText(reqs, id).join('');
  assert.match(text('l1_01_fc'), /TPMO-1101/);
  assert.match(text('l1_03_fc'), /TPMO-1101/);
  assert.match(text('l1_03_fc'), /TPMO-1104/);
  assert.doesNotMatch(text('l1_03_fc'), /TPMO-1103/);
});

test('structure batch adds rows, duplicates one slide per L1 in order, then drops the prototype', () => {
  const data = example();
  data.milestones.push({ ...data.milestones[0], key: 'TPMO-1199' });
  const reqs = requests(build.buildDeck(data), 'structure: table rows and appendix slides');
  const inserts = reqs.filter((r) => r.insertTableRows).map((r) => r.insertTableRows);
  assert.deepEqual(
    inserts.map((r) => [r.tableObjectId, r.number]),
    [
      ['s03_tb', 2],
      ['s04_tb', 1],
    ]
  );
  const dups = reqs.filter((r) => r.duplicateObject).map((r) => r.duplicateObject.objectIds.s13_pg);
  assert.deepEqual(dups, ['l1_03_pg', 'l1_02_pg', 'l1_01_pg']);
  assert.deepEqual(reqs.at(-1), { deleteObject: { objectId: 's13_pg' } });
  const ids = reqs.find((r) => r.duplicateObject).duplicateObject.objectIds;
  assert.equal(ids.s13_fc, 'l1_03_fc');
  assert.equal(ids.s13_ac, 'l1_03_ac');
  assert.equal(Object.keys(ids).length, 19);
});

test('every template token is replaced, with per-slide tokens scoped to their page', () => {
  const reqs = requests(build.buildDeck(example()), 'tokens on every slide').map(
    (r) => r.replaceAllText
  );
  const tokens = new Set(reqs.map((r) => r.containsText.text.slice(2, -2)));
  assert.deepEqual(
    [...tokens].sort(),
    [...build.DECK_TOKENS, ...build.KT_TOKENS, ...build.L1_TOKENS].sort()
  );
  for (const r of reqs) {
    const token = r.containsText.text.slice(2, -2);
    assert.equal(Boolean(r.pageObjectIds), !build.DECK_TOKENS.includes(token), token);
    if (token !== 'L1_TAGLINE') assert.notEqual(r.replaceText.trim(), '', token);
  }
  const taglines = reqs
    .filter((r) => r.containsText.text === '{{L1_TAGLINE}}')
    .map((r) => r.replaceText);
  assert.deepEqual(taglines, [
    'Every major sustainability framework in one workflow.',
    '',
    'Platform L1. Only Sustainability L2s are listed.',
  ]);
  const deckFirst = reqs.findIndex((r) => r.pageObjectIds);
  assert.ok(reqs.slice(0, deckFirst).every((r) => !r.pageObjectIds));
  const appendix = reqs.find((r) => r.containsText.text === '{{APPENDIX_SLIDES}}');
  assert.equal(appendix.replaceText, '11–14');
});

test('key topic slides are always bracketed prompts for the TPM', () => {
  const reqs = requests(build.buildDeck(example()), 'tokens on every slide').map(
    (r) => r.replaceAllText
  );
  const on = (page, token) =>
    reqs.find((r) => r.pageObjectIds?.[0] === page && r.containsText.text === `{{${token}}}`)
      .replaceText;
  for (const n of [1, 2, 3]) {
    assert.equal(on(`kt${n}_pg`, 'KT_TITLE'), `[Key topic ${n}]`);
    for (const token of build.KT_TOKENS) assert.match(on(`kt${n}_pg`, token), /^\[.*\]$/, token);
  }
  const list = reqs.find((r) => r.containsText.text === '{{KEY_TOPIC_LIST}}').replaceText;
  assert.equal(list, '[Key topic titles]');
});

test('a milestone without evidence says data/feedback pending in amber', () => {
  const reqs = requests(build.buildDeck(example()), 'milestones table');
  const [withData, pending] = [1, 2].map((row) =>
    reqs.find(
      (r) =>
        r.insertText?.cellLocation.rowIndex === row && r.insertText.cellLocation.columnIndex === 3
    )
  );
  assert.match(withData.insertText.text, /42 tenants/);
  assert.doesNotMatch(withData.insertText.text, /pending/);
  assert.match(pending.insertText.text, /\nData\/feedback pending$/);
  const amber = reqs.find(
    (r) =>
      r.updateTextStyle?.cellLocation?.rowIndex === 2 &&
      r.updateTextStyle.cellLocation.columnIndex === 3 &&
      r.updateTextStyle.style.foregroundColor.opaqueColor.themeColor === 'ACCENT2'
  );
  assert.ok(amber);
  assert.equal(amber.updateTextStyle.style.bold, true);
});

test('only the template row is cleared; inserted rows are written into empty cells', () => {
  const reqs = requests(build.buildDeck(example()), 'milestones table');
  const cleared = reqs.filter((r) => r.deleteText).map((r) => r.deleteText.cellLocation.rowIndex);
  assert.deepEqual(cleared, [1, 1, 1, 1]);
  assert.equal(insertedText(reqs, 's03_tb', 2).length, 4);
});

test('gate and status styles follow the template color map', () => {
  assert.deepEqual(build.gateStyle('GA'), { color: 'ACCENT1', bold: true });
  assert.deepEqual(build.gateStyle('Customer Zero'), { color: 'ACCENT4', bold: true });
  assert.deepEqual(build.gateStyle('eap'), { color: 'ACCENT4', bold: true });
  assert.deepEqual(build.gateStyle('Discovery'), { color: 'LIGHT2', bold: false });
  const reqs = requests(build.buildDeck(example()), 'previous actions table');
  const status = reqs
    .filter((r) => r.updateTextStyle?.cellLocation.columnIndex === 3)
    .map((r) => r.updateTextStyle.style.foregroundColor.opaqueColor.themeColor);
  assert.deepEqual(status, ['ACCENT3', 'ACCENT1']);
});

test('empty tables get one "none" row instead of the template placeholder', () => {
  const data = example();
  data.milestones = [];
  data.product_reviews = [];
  const deck = build.buildDeck(data);
  assert.deepEqual(insertedText(requests(deck, 'milestones table'), 's03_tb'), [
    'No stage gates reached since the previous review',
    '—',
    '—',
    '—',
  ]);
  assert.equal(
    insertedText(requests(deck, 'product review table'), 's10_tb')[0],
    'No product reviews since the previous review'
  );
  assert.ok(
    !requests(deck, 'structure: table rows and appendix slides').some(
      (r) => r.insertTableRows?.tableObjectId === 's03_tb'
    )
  );
});

test('long L2 lists stop at the box limit with a "+N more" line', () => {
  const data = example();
  data.initiatives[0].capabilities = manyCaps(14, { firstName: 'x'.repeat(32) });
  const reqs = requests(build.buildDeck(data), 'appendix L2 lists');
  const [fc] = insertedText(reqs, 'l1_01_fc');
  const [sc] = insertedText(reqs, 'l1_01_sc');
  const lines = fc.split('\n');
  assert.equal(lines.length, build.MAX_CAPS);
  assert.equal(lines.at(-1), '+4 more L2s in Jira');
  assert.match(lines[0], /TPMO-2000/);
  assert.equal(sc.split('\n').length, build.MAX_CAPS);
});

test('an L1 with no L2s says so', () => {
  const data = example();
  data.initiatives[1].capabilities = [];
  const reqs = requests(build.buildDeck(data), 'appendix L2 lists');
  assert.deepEqual(insertedText(reqs, 'l1_02_fc'), ['No L2 capabilities linked in Jira']);
  assert.deepEqual(insertedText(reqs, 'l1_02_ac'), ['—']);
});

test('appendix fc, ac, and sc stay line-aligned for empty, normal, and "+N more" lists', () => {
  const empty = example();
  empty.initiatives[1].capabilities = [];
  const emptyReqs = requests(build.buildDeck(empty), 'appendix L2 lists');
  assert.deepEqual(appendixListLineCounts(emptyReqs, 'l1_02'), [1, 1, 1]);

  const normalReqs = requests(build.buildDeck(example()), 'appendix L2 lists');
  const normalCounts = appendixListLineCounts(normalReqs, 'l1_01');
  assert.equal(normalCounts[0], normalCounts[1]);
  assert.equal(normalCounts[1], normalCounts[2]);

  const many = example();
  many.initiatives[0].capabilities = manyCaps(14);
  const manyReqs = requests(build.buildDeck(many), 'appendix L2 lists');
  assert.deepEqual(appendixListLineCounts(manyReqs, 'l1_01'), [
    build.MAX_CAPS,
    build.MAX_CAPS,
    build.MAX_CAPS,
  ]);
});

test('appendix allocation is a blank percent on each L1 and each shown L2', () => {
  const data = example();
  data.initiatives[0].capabilities = manyCaps(14);
  const deck = build.buildDeck(data);
  const alloc = requests(deck, 'tokens on every slide')
    .map((r) => r.replaceAllText)
    .filter((r) => r.containsText.text === '{{L1_ALLOC}}');
  assert.deepEqual(
    alloc.map((r) => [r.pageObjectIds, r.replaceText]),
    [
      [['l1_01_pg'], '—%'],
      [['l1_02_pg'], '—%'],
      [['l1_03_pg'], '—%'],
    ]
  );
  const lists = requests(deck, 'appendix L2 lists');
  const [shown] = insertedText(lists, 'l1_01_ac');
  const lines = shown.split('\n');
  assert.equal(lines.length, build.MAX_CAPS);
  assert.deepEqual(lines.slice(0, -1), Array(build.MAX_CAPS - 1).fill('—%'));
  assert.equal(lines.at(-1), ' ');
  const ids = requests(deck, 'structure: table rows and appendix slides').find(
    (r) => r.duplicateObject
  ).duplicateObject.objectIds;
  assert.equal(ids.s13_ac, 'l1_03_ac');
  assert.equal(ids.s13_h3, 'l1_03_h3');
  assert.equal(ids.s13_al, 'l1_03_al');
});

test('every style range sits inside the text inserted for its target', () => {
  const data = example();
  data.initiatives[0].capabilities.push({
    key: 'TPMO-1999',
    name: 'Ünïcode — “quotes” 🌍',
    status: 'Planned',
    health: 'delayed',
  });
  const lengths = new Map();
  const keyOf = (r) => JSON.stringify([r.objectId, r.cellLocation ?? null]);
  for (const r of allRequests(build.buildDeck(data))) {
    if (r.insertText) lengths.set(keyOf(r.insertText), r.insertText.text.length);
    if (r.updateTextStyle) {
      const { startIndex, endIndex } = r.updateTextStyle.textRange;
      const len = lengths.get(keyOf(r.updateTextStyle));
      assert.ok(len !== undefined, 'style before insert');
      assert.ok(
        startIndex >= 0 && startIndex < endIndex && endIndex <= len,
        keyOf(r.updateTextStyle)
      );
      assert.equal(r.updateTextStyle.style.fontFamily, 'Inter');
      assert.equal(r.updateTextStyle.style.italic, false, 'template placeholders are italic');
    }
  }
});

test('validation reports every problem with its path', () => {
  const data = example();
  data.milestones[0].date = '2026-09-01';
  data.milestones[1].key = 'not-a-key';
  data.previous_actions[0].status = 'Closed';
  data.key_topics = [{ title: 'Drafted by the agent' }];
  data.initiatives[0].capabilities[0].health = 'green';
  const errors = errorsFor(data);
  assert.match(errors, /milestones\[0\]\.date: must fall after the previous review/);
  assert.match(errors, /milestones\[1\]\.key/);
  assert.match(errors, /previous_actions\[0\]\.status: one of Done, In progress, Blocked, Dropped/);
  assert.match(errors, /key_topics: remove it; the TPM writes the key topic slides/);
  assert.match(errors, /initiatives\[0\]\.capabilities\[0\]\.health/);
  assert.throws(() => build.buildDeck(data), /milestones\[0\]\.date/);
});

test('validation rejects more rows than a table holds and impossible dates', () => {
  const data = example();
  data.demo_candidates = Array.from({ length: build.MAX_ROWS + 1 }, () => data.demo_candidates[0]);
  data.review_date = '2026-02-30';
  const errors = errorsFor(data);
  assert.match(errors, /demo_candidates: at most 6 rows/);
  assert.match(errors, /review\.review_date: expected a YYYY-MM-DD date/);
  assert.equal(build.parseDate('2026-02-30'), null);
});

test('product reviews must fall inside the review window', () => {
  const data = example();
  data.product_reviews[0].date = '2025-01-01';
  assert.match(
    errorsFor(data),
    /product_reviews\[0\]\.date: must fall after the previous review and on or before this one/
  );
  data.product_reviews[0].date = data.review_date;
  assert.equal(errorsFor(data), '');
});

test('non-array capabilities collect every validation error', () => {
  const data = example();
  data.initiatives[0].capabilities = 'none';
  data.initiatives[0].vision = 'x'.repeat(251);
  const errors = errorsFor(data);
  assert.match(errors, /initiatives\[0\]\.capabilities: expected a list/);
  assert.match(errors, /initiatives\[0\]\.vision: longer than 250 characters/);
  assert.doesNotMatch(errors, /forEach/);
});

test('table and title fields enforce length limits', () => {
  const data = example();
  data.leadership = 'x'.repeat(101);
  data.milestones[0].gate = 'x'.repeat(29);
  data.previous_actions[0].owner = 'x'.repeat(37);
  data.product_reviews[0].presenter = 'x'.repeat(41);
  data.demo_candidates[0].ready = 'x'.repeat(25);
  data.initiatives[0].name = 'x'.repeat(81);
  const errors = errorsFor(data);
  assert.match(errors, /review\.leadership: longer than 100/);
  assert.match(errors, /milestones\[0\]\.gate: longer than 28/);
  assert.match(errors, /previous_actions\[0\]\.owner: longer than 36/);
  assert.match(errors, /product_reviews\[0\]\.presenter: longer than 40/);
  assert.match(errors, /demo_candidates\[0\]\.ready: longer than 24/);
  assert.match(errors, /initiatives\[0\]\.name: longer than 80/);
});

test('L2 names longer than one appendix line and long visions are rejected', () => {
  const data = example();
  data.initiatives[0].capabilities[0].name = 'x'.repeat(33);
  data.initiatives[0].vision = 'x'.repeat(251);
  const errors = errorsFor(data);
  assert.match(errors, /initiatives\[0\]\.capabilities\[0\]\.name: longer than 32 characters/);
  assert.match(errors, /initiatives\[0\]\.vision: longer than 250 characters/);
});

test('L1 lead names are checked for type and length', () => {
  const data = example();
  data.initiatives[0].pm = 42;
  data.initiatives[0].tpm = 'x'.repeat(81);
  const errors = errorsFor(data);
  assert.match(errors, /initiatives\[0\]\.pm: must be a string/);
  assert.match(errors, /initiatives\[0\]\.tpm: longer than 80 characters/);
});

test('validation needs remarks or evidence on a milestone', () => {
  const data = example();
  data.milestones[1].remarks = '';
  assert.match(errorsFor(data), /milestones\[1\]: needs remarks or evidence/);
});

test('date formats', () => {
  assert.equal(build.formatDate('2026-11-04', 'long'), 'Wednesday, November 4, 2026');
  assert.equal(build.formatDate('2026-11-04', 'short'), 'Nov 4, 2026');
  assert.equal(build.formatDate('2026-11-04', 'day'), 'Nov 4');
  assert.equal(build.formatDate('2026-11-04', 'title'), '11-4-26');
});

test('CLI writes plan.json and batch files, and exits 1 with readable errors on bad data', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pillar-review-'));
  const log = console.log;
  const err = console.error;
  const out = [];
  console.log = (m) => out.push(m);
  console.error = (m) => out.push(m);
  try {
    assert.equal(build.main(['--data', EXAMPLE, '--out-dir', dir]), 0);
    const plan = JSON.parse(fs.readFileSync(path.join(dir, 'plan.json'), 'utf8'));
    assert.equal(plan.batches.length, 7);
    for (const b of plan.batches) {
      const reqs = JSON.parse(fs.readFileSync(path.join(dir, b.file), 'utf8'));
      assert.ok(Array.isArray(reqs) && reqs.length === b.requests);
    }
    const bad = path.join(dir, 'bad.json');
    fs.writeFileSync(bad, JSON.stringify({ ...example(), initiatives: [] }));
    out.length = 0;
    assert.equal(build.main(['--data', bad, '--out-dir', dir]), 1);
    assert.match(out.join('\n'), /^build_requests: initiatives: expected at least one L1/m);
    assert.equal(build.main(['--data', EXAMPLE]), 2);
    out.length = 0;
    assert.equal(build.main(['--data', EXAMPLE, '--out-dir', 'bad\0dir']), 1);
    assert.match(out.join('\n'), /^build_requests: --out-dir must be a non-empty directory path/m);
  } finally {
    console.log = log;
    console.error = err;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
