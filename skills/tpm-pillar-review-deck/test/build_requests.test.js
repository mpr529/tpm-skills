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

test('example review builds a deck titled by pillar and date', () => {
  const deck = build.buildDeck(example());
  assert.equal(deck.title, 'Sustainability Pillar Review 11-4-26');
  assert.equal(deck.slides.length, 14);
  assert.deepEqual(
    deck.slides.slice(-2).map((s) => s.objectId),
    ['l1_01_pg', 'l1_02_pg']
  );
});

test('structure batch adds rows, duplicates one slide per L1 in order, then drops the prototype', () => {
  const data = example();
  data.milestones.push({ ...data.milestones[0], key: 'TPMO-1199' });
  const reqs = requests(build.buildDeck(data), 'structure: table rows and appendix slides');
  const inserts = reqs.filter((r) => r.insertTableRows).map((r) => r.insertTableRows);
  assert.deepEqual(
    inserts.map((r) => [r.tableObjectId, r.number]),
    [
      ['bd_tb', 1],
      ['s02_tb', 1],
      ['s03_tb', 2],
      ['s04_tb', 1],
    ]
  );
  const l1Dups = reqs.filter((r) => r.duplicateObject?.objectId === 's13_pg');
  const dups = l1Dups.map((r) => r.duplicateObject.objectIds.s13_pg);
  assert.deepEqual(dups, ['l1_02_pg', 'l1_01_pg']);
  assert.deepEqual(reqs.at(-1), { deleteObject: { objectId: 's13_pg' } });
  const ids = l1Dups[0].duplicateObject.objectIds;
  assert.equal(ids.s13_fc, 'l1_02_fc');
  assert.equal(Object.keys(ids).length, 16);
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
  assert.deepEqual(taglines, ['Every major sustainability framework in one workflow.', '']);
  const deckFirst = reqs.findIndex((r) => r.pageObjectIds);
  assert.ok(reqs.slice(0, deckFirst).every((r) => !r.pageObjectIds));
  const appendix = reqs.find((r) => r.containsText.text === '{{APPENDIX_SLIDES}}');
  assert.equal(appendix.replaceText, '12–14', 'the board slide moves the appendix down one');
});

function tokenValues(data) {
  const reqs = requests(build.buildDeck(data), 'tokens on every slide').map(
    (r) => r.replaceAllText
  );
  return {
    on: (page, token) =>
      reqs.find((r) => r.pageObjectIds?.[0] === page && r.containsText.text === `{{${token}}}`)
        .replaceText,
    list: reqs.find((r) => r.containsText.text === '{{KEY_TOPIC_LIST}}').replaceText,
  };
}

test('without key topics, every key topic slide gets the bracketed prompts', () => {
  const none = example();
  delete none.key_topics;
  const empty = { ...example(), key_topics: [] };
  for (const data of [none, empty]) {
    const { on, list } = tokenValues(data);
    for (const n of [1, 2, 3]) {
      assert.equal(on(`kt${n}_pg`, 'KT_TITLE'), `[Key topic ${n}]`);
      for (const token of build.KT_TOKENS) assert.match(on(`kt${n}_pg`, token), /^\[.*\]$/, token);
    }
    assert.equal(list, '[Key topic titles]');
  }
});

test('an approved key topic fills its slide; empty fields and unused slides keep the prompts', () => {
  const { on, list } = tokenValues(example());
  assert.equal(on('kt1_pg', 'KT_TITLE'), 'ISSB disclosures EAP needs a data partner');
  assert.equal(on('kt1_pg', 'KT_OWNER'), 'Avery Lee');
  assert.equal(on('kt1_pg', 'KT_RELATED'), 'TPMO-1103 ISSB disclosures');
  assert.match(on('kt1_pg', 'KT_CONTEXT'), /^The EAP depends on emissions factors/);
  assert.match(on('kt1_pg', 'KT_ASK'), /^Approve the partner license spend/);
  assert.equal(on('kt1_pg', 'KT_OPTIONS'), '[Options considered, recommended option first]');
  for (const n of [2, 3]) {
    assert.equal(on(`kt${n}_pg`, 'KT_TITLE'), `[Key topic ${n}]`);
    for (const token of build.KT_TOKENS) assert.match(on(`kt${n}_pg`, token), /^\[.*\]$/, token);
  }
  assert.equal(list, 'ISSB disclosures EAP needs a data partner');
});

test('key topic titles fill the agenda in order, and the plan lists each topic with its source', () => {
  const data = example();
  data.key_topics.push({ ...data.key_topics[0], title: 'Second topic', options: 'A, then B' });
  const deck = build.buildDeck(data);
  assert.equal(tokenValues(data).list, 'ISSB disclosures EAP needs a data partner; Second topic');
  assert.deepEqual(
    deck.slides.filter((s) => /^kt\d_pg$/.test(s.objectId)).map((s) => s.label),
    [
      'Key topic 1: ISSB disclosures EAP needs a data partner',
      'Key topic 2: Second topic',
      'Key topic 3 (placeholder for the TPM)',
    ]
  );
  assert.deepEqual(
    deck.keyTopics.map((t) => [t.slide, t.prompts]),
    [
      ['kt1_pg', ['options']],
      ['kt2_pg', []],
    ]
  );
  assert.match(deck.keyTopics[0].source, /Initiative Review transcript/);
});

test('key topics are checked for count, required fields, and fit', () => {
  const data = example();
  const topic = data.key_topics[0];
  data.key_topics = [
    { ...topic, title: 'x'.repeat(43) },
    { ...topic, source: '' },
    { ...topic, context: 'word '.repeat(120) },
    { ...topic, ask: 7 },
  ];
  const errors = errorsFor(data);
  assert.match(errors, /key_topics: at most 3 key topic slides/);
  assert.match(errors, /key_topics\[0\]\.title: longer than 42 characters/);
  assert.match(errors, /key_topics\[1\]\.source: required/);
  assert.match(errors, /key_topics\[2\]\.context: about 9 lines of 34 characters fit/);
  assert.match(errors, /key_topics\[3\]\.ask: must be a string/);
  data.key_topics = 'not a list';
  assert.match(errorsFor(data), /key_topics: expected a list/);
});

test('the board roadmap check copies the product review slide and lands after the milestones', () => {
  const deck = build.buildDeck(example());
  assert.deepEqual(
    deck.slides.slice(0, 5).map((s) => s.objectId),
    ['s01_pg', 's02_pg', 's03_pg', 'bd_pg', 's04_pg']
  );
  const structure = requests(deck, 'structure: table rows and appendix slides');
  assert.equal(structure[0].duplicateObject.objectId, 's10_pg');
  assert.equal(structure[0].duplicateObject.objectIds.s10_tb, 'bd_tb');
  assert.deepEqual(structure[1], {
    updateSlidesPosition: { slideObjectIds: ['bd_pg'], insertionIndex: 3 },
  });
  const firstProductRowInsert = structure.findIndex(
    (r) => r.insertTableRows?.tableObjectId === 's10_tb'
  );
  assert.ok(firstProductRowInsert === -1 || firstProductRowInsert > 0, 'copy before rows go in');
  const reqs = requests(deck, 'board roadmap table');
  const widths = reqs.filter((r) => r.updateTableColumnProperties);
  assert.equal(widths.length, 5);
  const total = widths.reduce(
    (n, r) => n + r.updateTableColumnProperties.tableColumnProperties.columnWidth.magnitude,
    0
  );
  assert.equal(total, 8046720, 'the copied table keeps its overall width');
  assert.deepEqual(insertedText(reqs, 'bd_tb', 0), [
    'Board item',
    'Board deck says',
    'Now',
    'Next board update',
    'Call',
  ]);
  const [item, said, , , call] = insertedText(reqs, 'bd_tb', 2);
  assert.equal(item, 'ISSB disclosures\nTPMO-1103');
  assert.equal(said, 'EAP · Jan\nOn Track');
  assert.equal(call, 'Redirect');
  const callStyle = reqs.find(
    (r) =>
      r.updateTextStyle?.cellLocation?.rowIndex === 2 &&
      r.updateTextStyle.cellLocation.columnIndex === 4
  );
  assert.equal(callStyle.updateTextStyle.style.foregroundColor.opaqueColor.themeColor, 'ACCENT2');
  const text = requests(deck, 'shorter slide text').filter((r) =>
    r.replaceAllText.pageObjectIds.includes('bd_pg')
  );
  assert.ok(text.some((r) => r.replaceAllText.replaceText === 'Board Roadmap Check'));
  assert.ok(text.some((r) => /Oct BoD update/.test(r.replaceAllText.replaceText)));
});

test('without a board block there is no board slide and the agenda keeps seven rows', () => {
  const data = example();
  delete data.board;
  const deck = build.buildDeck(data);
  assert.ok(!deck.slides.some((s) => s.objectId === 'bd_pg'));
  assert.ok(!deck.batches.some((b) => b.label === 'board roadmap table'));
  const agenda = requests(deck, 'agenda');
  const rows = new Set(
    agenda.filter((r) => r.insertText).map((r) => r.insertText.cellLocation.rowIndex)
  );
  assert.deepEqual([...rows].sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7]);
  const appendix = insertedText(agenda, 's02_tb', 7);
  assert.deepEqual(appendix, ['7', 'Appendix: L1/L2 hierarchy', 'Reference', '11–13']);
});

test('the agenda is rewritten from the slide list, with short names and slide numbers', () => {
  const agenda = requests(build.buildDeck(example()), 'agenda');
  const row = (n) => insertedText(agenda, 's02_tb', n);
  assert.deepEqual(row(1), ['1', 'Shipped since last review', '~10 min', '3']);
  assert.deepEqual(row(2), ['2', 'Board roadmap check', '~10 min', '4']);
  assert.deepEqual(row(3), ['3', "Last review's actions", '~5 min', '5']);
  assert.deepEqual(row(4), ['4', 'Key topics (1)', '~30 min', '6–8']);
  assert.deepEqual(row(8), ['8', 'Appendix: L1/L2 hierarchy', 'Reference', '12–14']);
  const cleared = agenda.filter((r) => r.deleteText).map((r) => r.deleteText.cellLocation.rowIndex);
  assert.ok(!cleared.includes(8), 'the inserted row is empty and is not cleared');
});

test('long template titles and notes are swapped for short ones, page by page, before the tokens', () => {
  const deck = build.buildDeck(example());
  const labels = deck.batches.map((b) => b.label);
  assert.ok(labels.indexOf('shorter slide text') < labels.indexOf('tokens on every slide'));
  const swaps = requests(deck, 'shorter slide text').map((r) => r.replaceAllText);
  for (const r of swaps) assert.equal(r.pageObjectIds.length, 1, r.containsText.text);
  const to = (from) => swaps.find((r) => r.containsText.text === from).replaceText;
  assert.equal(to('Milestones Achieved since Previous Review'), 'Shipped Since Last Review');
  assert.equal(to('Demo Candidates for All P&T Product Reveals'), 'Demo Candidates');
  assert.equal(to('Section 1 · ~10 min. '), '');
  const keyTopicSuffix = swaps.filter((r) => r.containsText.text === '  Pillar key topic');
  assert.equal(keyTopicSuffix.length, 3);
  const noPrevious = { ...example(), previous_actions: [] };
  const note = requests(build.buildDeck(noPrevious), 'shorter slide text')
    .map((r) => r.replaceAllText)
    .find((r) => r.containsText.text.startsWith('From the Actions slide of'));
  assert.equal(note.replaceText, 'Nothing open from an earlier review.');
});

test('board items are checked for count, calls, status, and length', () => {
  const data = example();
  const item = data.board.items[0];
  data.board.items = [
    { ...item, call: 'Maybe' },
    { ...item, status: 'Green' },
    { ...item, now: 'x'.repeat(91) },
    { ...item, key: 'not-a-key' },
    item,
    item,
    item,
  ];
  const errors = errorsFor(data);
  assert.match(errors, /board\.items: at most 5 rows fit/);
  assert.match(errors, /board\.items\[0\]\.call: one of Ships this month, Redirect/);
  assert.match(errors, /board\.items\[1\]\.status: one of On Track, At Risk, Critical/);
  assert.match(errors, /board\.items\[2\]\.now: longer than 78 characters/);
  assert.match(errors, /board\.items\[3\]\.key/);
  data.board = { update: 'Oct BoD update', items: [] };
  assert.match(errorsFor(data), /board\.items: expected at least one item/);
});

test('card line estimate counts each paragraph as at least one line', () => {
  assert.equal(build.cardLines('short'), 1);
  assert.equal(build.cardLines('x'.repeat(35)), 2);
  assert.equal(build.cardLines('• one\n• two\n\n• three'), 4);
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
  data.initiatives[0].capabilities = Array.from({ length: 14 }, (_, i) => ({
    key: `TPMO-${2000 + i}`,
    name: i === 0 ? 'A short name that fills the full column.' : `Capability ${i}`,
    status: 'Planned',
    health: 'on_track',
  }));
  const reqs = requests(build.buildDeck(data), 'appendix L2 lists');
  const [fc] = insertedText(reqs, 'l1_01_fc');
  const [sc] = insertedText(reqs, 'l1_01_sc');
  const lines = fc.split('\n');
  assert.equal(lines.length, build.MAX_CAPS);
  assert.equal(lines.at(-1), '+4 more L2s in Jira');
  assert.ok(lines[0].endsWith('column.'), 'a 40-character name is not cut');
  assert.equal(sc.split('\n').length, build.MAX_CAPS);
});

test('an L1 with no L2s says so', () => {
  const data = example();
  data.initiatives[1].capabilities = [];
  const reqs = requests(build.buildDeck(data), 'appendix L2 lists');
  assert.deepEqual(insertedText(reqs, 'l1_02_fc'), ['No L2 capabilities linked in Jira']);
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
  data.key_topics = [{ title: 'No source given' }];
  data.initiatives[0].capabilities[0].health = 'green';
  const errors = errorsFor(data);
  assert.match(errors, /milestones\[0\]\.date: must fall after the previous review/);
  assert.match(errors, /milestones\[1\]\.key/);
  assert.match(errors, /previous_actions\[0\]\.status: one of Done, In progress, Blocked, Dropped/);
  assert.match(errors, /key_topics\[0\]\.source: required/);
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

test('L2 names longer than one appendix line and long visions are rejected', () => {
  const data = example();
  data.initiatives[0].capabilities[0].name = 'x'.repeat(41);
  data.initiatives[0].vision = 'x'.repeat(251);
  const errors = errorsFor(data);
  assert.match(
    errors,
    /initiatives\[0\]\.capabilities\[0\]\.name: longer than 40 characters; use the short name/
  );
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
    assert.equal(plan.batches.length, 10);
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
