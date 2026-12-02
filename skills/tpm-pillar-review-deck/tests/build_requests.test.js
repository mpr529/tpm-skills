const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const build = require('../scripts/build_requests.js');

const EXAMPLE = path.join(__dirname, '..', 'assets', 'example_review.json');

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
  assert.equal(deck.slides.length, 16);
  assert.deepEqual(
    deck.slides.slice(-3).map((s) => s.objectId),
    ['l1_01_pg', 'l1_02_pg', 'l1_03_pg']
  );
});

test('a shared L2 is listed on its pillar slide and the other-pillar slide', () => {
  const reqs = requests(build.buildDeck(example()), 'appendix L2 lists');
  const text = (id) => insertedText(reqs, id).join('');
  assert.match(text('l1_01_fc'), /CSRD report builder/);
  assert.match(text('l1_03_fc'), /CSRD report builder/);
  assert.match(text('l1_03_fc'), /Accessibility paydown/);
  assert.doesNotMatch(text('l1_03_fc'), /ISSB disclosures/);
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
      ['sl_tb', 1],
      ['s02_tb', 1],
      ['s03_tb', 2],
      ['s04_tb', 1],
    ]
  );
  const l1Dups = reqs.filter((r) => r.duplicateObject?.objectId === 's13_pg');
  const dups = l1Dups.map((r) => r.duplicateObject.objectIds.s13_pg);
  assert.deepEqual(dups, ['l1_03_pg', 'l1_02_pg', 'l1_01_pg']);
  const deletes = reqs.slice(reqs.findIndex((r) => r.deleteObject));
  assert.deepEqual(
    deletes.map((r) => r.deleteObject.objectId),
    ['s13_pg', 's03_nt', 's04_nt', 's10_nt', 'dm_nt', 's11_nt', 'bd_nt', 'sl_nt'].concat([
      'l1_01_src',
      'l1_02_src',
      'l1_03_src',
    ])
  );
  const ids = l1Dups[0].duplicateObject.objectIds;
  assert.equal(ids.s13_fc, 'l1_03_fc');
  assert.equal(ids.s13_ac, 'l1_03_ac');
  assert.equal(Object.keys(ids).length, 19);
});

test('the product review slide is copied before its table grows, and borders go in the last batch', () => {
  const data = example();
  data.product_reviews.push({ ...data.product_reviews[0] }, { ...data.product_reviews[0] });
  const deck = build.buildDeck(data);
  const reqs = requests(deck, 'structure: table rows and appendix slides');
  const copies = reqs
    .map((r, i) => (r.duplicateObject?.objectId === 's10_pg' ? i : -1))
    .filter((i) => i >= 0);
  const grow = reqs.findIndex((r) => r.insertTableRows?.tableObjectId === 's10_tb');
  assert.equal(copies.length, 2);
  assert.ok(grow > Math.max(...copies), 'bd_pg and sl_pg must copy the one-row s10_tb');
  const last = deck.batches.at(-1);
  assert.equal(last.label, 'row groups');
  assert.ok(last.requests.length > 0);
  assert.ok(last.requests.every((r) => r.updateTableBorderProperties));
  const earlier = deck.batches.slice(0, -1).flatMap((b) => b.requests);
  assert.ok(!earlier.some((r) => r.updateTableBorderProperties));
});

test('the shorter-text swaps match the template strings in references/template_contract.md', () => {
  const contract = fs.readFileSync(
    path.join(__dirname, '..', 'references', 'template_contract.md'),
    'utf8'
  );
  const section = contract.slice(contract.indexOf('## Shorter slide text'));
  const rows = section
    .split('\n')
    .filter((line) => /^\| `[a-z0-9_]+_pg`/.test(line))
    .map((line) => line.split(' | ').map((part) => part.replace(/^\| /, '').replace(/ \|$/, '')));
  const swaps = requests(build.buildDeck(example()), 'shorter slide text')
    .filter((r) => r.replaceAllText)
    .map((r) => ({
      page: r.replaceAllText.pageObjectIds[0],
      from: r.replaceAllText.containsText.text,
      to: r.replaceAllText.replaceText,
    }));
  const titles = rows.filter(([page]) => /^`(s03|s04|s10|dm|s11)_pg`$/.test(page));
  assert.equal(titles.length, 5);
  for (const [page, template, short] of titles) {
    const id = page.replaceAll('`', '');
    assert.ok(
      swaps.some((s) => s.page === id && s.from === template && s.to === short),
      `${id}: no swap of "${template}" to "${short}"`
    );
  }
  const keyTopics = rows.find(([page]) => page.startsWith('`kt1_pg`'));
  const codes = (text) => [...text.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
  const from = codes(keyTopics[1]);
  const to = keyTopics[2].split(', ').map((part) => (part === 'removed' ? '' : codes(part)[0]));
  for (const page of ['kt1_pg', 'kt2_pg', 'kt3_pg']) {
    assert.deepEqual(
      swaps.filter((s) => s.page === page).map((s) => [s.from, s.to]),
      from.map((text, i) => [text, to[i]])
    );
  }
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
  assert.equal(appendix.replaceText, '13–16', 'the board and key effort slides move it down two');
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
  assert.equal(on('kt1_pg', 'KT_RELATED'), 'ISSB filers on the regulatory reporting launch');
  assert.match(
    on('kt1_pg', 'KT_CONTEXT'),
    /^EAP needs an unlicensed partner's emissions factors\n/
  );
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
    { ...topic, title: 'x'.repeat(49) },
    { ...topic, source: '' },
    { ...topic, context: 'word '.repeat(120) },
    { ...topic, ask: 7 },
  ];
  const errors = errorsFor(data);
  assert.match(errors, /key_topics: at most 3 key topic slides/);
  assert.match(errors, /key_topics\[0\]\.title: longer than 48 characters/);
  assert.match(errors, /key_topics\[1\]\.source: required/);
  assert.match(errors, /key_topics\[2\]\.context: about 9 lines of 40 characters fit/);
  assert.match(errors, /key_topics\[2\]\.context: a point runs past 2 lines/);
  assert.match(errors, /key_topics\[3\]\.ask: must be a string/);
  data.key_topics = 'not a list';
  assert.match(errorsFor(data), /key_topics: expected a list/);
});

test('the board roadmap check copies the product review slide and lands after the milestones', () => {
  const deck = build.buildDeck(example());
  assert.deepEqual(
    deck.slides.slice(0, 6).map((s) => s.objectId),
    ['s01_pg', 's02_pg', 's03_pg', 'bd_pg', 'sl_pg', 's04_pg']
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
    'Initiative/Use Case (L1)',
    'Current representation',
    'Status',
    'Action',
  ]);
  const clear = reqs.findIndex(
    (r) =>
      r.deleteText?.objectId === 'bd_tb' &&
      r.deleteText.cellLocation.rowIndex === 0 &&
      r.deleteText.cellLocation.columnIndex === 2
  );
  const merge = reqs.findIndex((r) => r.mergeTableCells);
  assert.ok(clear >= 0 && merge > clear, 'the covered header cell is emptied before the merge');
  assert.deepEqual(reqs[merge].mergeTableCells.tableRange, {
    location: { rowIndex: 0, columnIndex: 1 },
    rowSpan: 1,
    columnSpan: 2,
  });
  assert.equal(insertedText(reqs, 'bd_tb', 1)[0], 'Regulatory reporting');
  const [item, said, now, call] = insertedText(reqs, 'bd_tb', 2);
  assert.equal(item, 'ISSB disclosures', 'no Jira key, and the solution prints once');
  assert.equal(said, 'EAP · Jan\nOn Track');
  assert.equal(now, 'Needs a data license by Dec 1');
  assert.equal(call, 'Redirect\nShow At Risk', 'the next board line sits under the call');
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

test('without board or key effort blocks there is no copy slide and the agenda keeps seven rows', () => {
  const data = example();
  delete data.board;
  delete data.solutions;
  const deck = build.buildDeck(data);
  assert.ok(!deck.slides.some((s) => s.objectId === 'bd_pg'));
  assert.ok(!deck.batches.some((b) => b.label === 'board roadmap table'));
  const agenda = requests(deck, 'agenda');
  const rows = new Set(
    agenda.filter((r) => r.insertText).map((r) => r.insertText.cellLocation.rowIndex)
  );
  assert.deepEqual(
    [...rows].sort((a, b) => a - b),
    [1, 2, 3, 4, 5, 6, 7]
  );
  const appendix = insertedText(agenda, 's02_tb', 7);
  assert.deepEqual(appendix, ['7', 'Appendix: L1/L2 hierarchy', 'Reference', '11–14']);
});

test('the agenda is rewritten from the slide list, with short names and slide numbers', () => {
  const agenda = requests(build.buildDeck(example()), 'agenda');
  const row = (n) => insertedText(agenda, 's02_tb', n);
  assert.deepEqual(row(1), ['1', 'Shipped since last review', '~10 min', '3']);
  assert.deepEqual(row(2), ['2', 'Board roadmap and key efforts', '~10 min', '4–5']);
  assert.deepEqual(row(3), ['3', "Last review's actions", '~5 min', '6']);
  assert.deepEqual(row(4), ['4', 'Key topics (1)', '~30 min', '7–9']);
  assert.deepEqual(row(8), ['8', 'Appendix: L1/L2 hierarchy', 'Reference', '13–16']);
  const boardOnly = example();
  delete boardOnly.solutions;
  const only = requests(build.buildDeck(boardOnly), 'agenda');
  assert.deepEqual(insertedText(only, 's02_tb', 2), ['2', 'Board roadmap check', '~10 min', '4']);
  const solutionsOnly = example();
  delete solutionsOnly.board;
  const sol = requests(build.buildDeck(solutionsOnly), 'agenda');
  assert.deepEqual(insertedText(sol, 's02_tb', 2), ['2', 'Key efforts by solution', '~5 min', '4']);
  const cleared = agenda.filter((r) => r.deleteText).map((r) => r.deleteText.cellLocation.rowIndex);
  assert.ok(!cleared.includes(8), 'the inserted row is empty and is not cleared');
});

test('long template titles are swapped for short ones, page by page, before the tokens', () => {
  const deck = build.buildDeck(example());
  const labels = deck.batches.map((b) => b.label);
  assert.ok(labels.indexOf('shorter slide text') < labels.indexOf('tokens on every slide'));
  const swaps = requests(deck, 'shorter slide text').map((r) => r.replaceAllText);
  for (const r of swaps) assert.equal(r.pageObjectIds.length, 1, r.containsText.text);
  const to = (from) => swaps.find((r) => r.containsText.text === from).replaceText;
  assert.equal(to('Milestones Achieved since Previous Review'), 'Shipped Since Last Review');
  assert.equal(to('Demo Candidates for All P&T Product Reveals'), 'Demo Candidates');
  assert.equal(to('  |  {{L1_KEY}}'), '');
  assert.ok(!swaps.some((r) => r.containsText.text.startsWith('Section 1')));
  const keyTopicSuffix = swaps.filter((r) => r.containsText.text === '  Pillar key topic');
  assert.equal(keyTopicSuffix.length, 3);
});

test('Move up and Hold calls are bold green and bold red', () => {
  for (const [call, color] of [
    ['Move up', 'ACCENT1'],
    ['Hold', 'ACCENT5'],
  ]) {
    const data = example();
    data.board.items[1].call = call;
    assert.equal(errorsFor(data), '');
    const reqs = requests(build.buildDeck(data), 'board roadmap table');
    assert.equal(insertedText(reqs, 'bd_tb', 2)[3], `${call}\nShow At Risk`);
    const style = reqs.find(
      (r) =>
        r.updateTextStyle?.cellLocation?.rowIndex === 2 &&
        r.updateTextStyle.cellLocation.columnIndex === 4
    ).updateTextStyle.style;
    assert.equal(style.foregroundColor.opaqueColor.themeColor, color, call);
    assert.equal(style.bold, true);
  }
});

test('key efforts by solution: grouped rows, status colors, and wider gaps between solutions', () => {
  const data = example();
  data.groups[0].l2s.push('TPMO-1105');
  data.solutions.splice(1, 0, {
    solution: 'Regulatory reporting',
    effort: 'Taxonomy refresh',
    l2s: ['TPMO-1105'],
    health: 'not_in_delivery',
    now: 'Waiting on the 2027 taxonomy',
    next: 'Start Q1',
  });
  const deck = build.buildDeck(data);
  const reqs = requests(deck, 'key efforts table');
  assert.deepEqual(insertedText(reqs, 'sl_tb', 0), [
    'Initiative/Use Case (L1)',
    'Capability (L2)',
    'Status',
    'Now',
    'Next',
  ]);
  assert.deepEqual(insertedText(reqs, 'sl_tb', 1), [
    'Regulatory reporting',
    'Double materiality rework',
    'Delayed',
    'Sizing under way',
    'Estimate Nov 18',
  ]);
  assert.deepEqual(insertedText(reqs, 'sl_tb', 2), [
    'Taxonomy refresh',
    'Not started',
    'Waiting on the 2027 taxonomy',
    'Start Q1',
  ]);
  assert.equal(insertedText(reqs, 'sl_tb', 3)[0], 'Carbon accounting');
  const cleared = reqs.filter((r) => r.deleteText).map((r) => r.deleteText.cellLocation);
  assert.ok(
    cleared.every((c) => c.rowIndex <= 1),
    'only the copied row is cleared'
  );
  const status = reqs.find(
    (r) =>
      r.updateTextStyle?.cellLocation?.rowIndex === 1 &&
      r.updateTextStyle.cellLocation.columnIndex === 2
  ).updateTextStyle.style;
  assert.equal(status.foregroundColor.opaqueColor.themeColor, 'ACCENT5');
  const widths = reqs
    .filter((r) => r.updateTableColumnProperties)
    .map((r) => r.updateTableColumnProperties.tableColumnProperties.columnWidth.magnitude);
  const board = requests(deck, 'board roadmap table')
    .filter((r) => r.updateTableColumnProperties)
    .map((r) => r.updateTableColumnProperties.tableColumnProperties.columnWidth.magnitude);
  assert.deepEqual(widths, board, 'the two slides share column widths');
  assert.equal(
    widths.reduce((n, w) => n + w, 0),
    8046720
  );
  const borders = requests(deck, 'row groups')
    .map((r) => r.updateTableBorderProperties)
    .filter((r) => r.objectId === 'sl_tb')
    .map((r) => [r.tableRange.location.rowIndex, r.tableBorderProperties.weight.magnitude]);
  assert.deepEqual(borders, [
    [2, 19050],
    [3, 57150],
  ]);
  const text = requests(deck, 'shorter slide text').filter((r) =>
    r.replaceAllText.pageObjectIds.includes('sl_pg')
  );
  assert.ok(text.some((r) => r.replaceAllText.replaceText === 'Key Efforts by Solution'));
});

test('key efforts are checked for count, grouping, health, and Jira keys in the text', () => {
  const data = example();
  data.solutions.push({ ...data.solutions[0], effort: 'TPMO-1105 rework', l2s: [] });
  data.solutions.push(...Array.from({ length: 6 }, () => ({ ...data.solutions[1] })));
  data.solutions[1].health = 'green';
  const errors = errorsFor(data);
  assert.match(errors, /solutions: at most 8 rows fit/);
  assert.match(errors, /solutions\[1\]\.health: one of on_track/);
  assert.match(errors, /solutions\[2\]\.l2s: expected the Jira keys/);
  assert.match(errors, /solutions\[2\]\.effort: no Jira keys on the slide/);
  const overlap = example();
  overlap.solutions[0].l2s = ['TPMO-1103'];
  assert.match(errorsFor(overlap), /solutions\[0\]\.l2s: TPMO-1103 is on the board slide already/);
});

test('key efforts run from at risk to on track to not started, use cases kept together', () => {
  const data = example();
  data.groups.push({ name: 'Platform', l2s: ['TPMO-1201', 'TPMO-1202'] });
  data.solutions = [
    { ...data.solutions[1], effort: 'Supplier intake', health: 'not_in_delivery' },
    {
      solution: 'Platform',
      effort: 'Ingestion',
      l2s: ['TPMO-1201'],
      health: 'on_track',
      now: 'Live in staging',
      next: '',
    },
    {
      solution: 'Platform',
      effort: 'Key rotation',
      l2s: ['TPMO-1202'],
      health: 'at_risk',
      now: 'Spike not started',
    },
    { ...data.solutions[0], health: 'on_track' },
  ];
  assert.equal(errorsFor(data), '');
  const reqs = requests(build.buildDeck(data), 'key efforts table');
  const rows = [1, 2, 3, 4].map((r) => insertedText(reqs, 'sl_tb', r));
  assert.deepEqual(
    rows.map((r) => r.slice(0, 3)),
    [
      ['Platform', 'Key rotation', 'At risk'],
      ['Ingestion', 'On track', 'Live in staging'],
      ['Regulatory reporting', 'Double materiality rework', 'On track'],
      ['Carbon accounting', 'Supplier intake', 'Not started'],
    ]
  );
  assert.equal(rows[1].length, 3, 'an empty Next leaves its cell empty');
  const borders = requests(build.buildDeck(data), 'row groups')
    .filter((r) => r.updateTableBorderProperties.objectId === 'sl_tb')
    .map((r) => r.updateTableBorderProperties.tableBorderProperties.weight.magnitude);
  assert.deepEqual(borders, [19050, 57150, 57150]);
});

test('groups hold every key once and set one row order for both slides', () => {
  assert.deepEqual(build.buildDeck(example()).groups, [
    {
      name: 'Regulatory reporting',
      board: ['CSRD report builder', 'ISSB disclosures'],
      keyEfforts: ['Double materiality rework'],
      notShown: [],
    },
    {
      name: 'Carbon accounting',
      board: [],
      keyEfforts: ['Supplier emissions intake'],
      notShown: ['TPMO-1106'],
    },
  ]);
  const data = example();
  data.groups[1].l2s.push('TPMO-1101');
  data.groups.push({ name: 'TPMO-9 work', l2s: [] });
  data.solutions[0].solution = 'Carbon accounting';
  data.solutions[1].solution = 'Regulatory reporting';
  data.board.items[1].solution = 'Disclosures';
  const errors = errorsFor(data);
  assert.match(errors, /groups\[1\]\.l2s: TPMO-1101 is in another group too/);
  assert.match(errors, /groups\[2\]\.name: no Jira keys on the slide/);
  assert.match(errors, /groups\[2\]\.l2s: expected the Jira keys/);
  assert.match(errors, /board\.items\[1\]\.solution: expected the name of a group/);
  assert.match(errors, /solutions\[0\]: TPMO-1104 is in group Regulatory reporting/);
  assert.doesNotMatch(errors, /solutions\[1\]\.solution/);
  const wide = example();
  wide.board.items[0].l2s = ['TPMO-1106'];
  wide.groups[0].l2s.push('TPMO-1106');
  wide.groups[1].l2s.pop();
  assert.equal(errorsFor(wide), '');
  assert.deepEqual(build.buildDeck(wide).groups[1].notShown, []);
  wide.solutions[0].l2s = ['TPMO-1106'];
  assert.match(errorsFor(wide), /TPMO-1106 is on the board slide already/);
  const notes = build.buildUpdate(example(), snapshotOf(built(example())), { only: ['notes'] });
  assert.deepEqual(notes.changes, []);
  const model = built(example());
  assert.match(
    findElement(model, 'sl_pg_sn').text,
    /\nNot on the board or key efforts slides:\nCarbon accounting: TPMO-1106$/
  );
});

test('an Add row leaves the board deck cell empty, and key topics name a solution, not a key', () => {
  const data = example();
  data.solutions = data.solutions.filter((r) => !r.l2s.includes('TPMO-1102'));
  data.board.items.push({
    solution: 'Carbon accounting',
    item: 'Supplier emissions intake',
    key: 'TPMO-1102',
    said: '',
    status: '',
    now: 'Customer Zero Oct 28',
    next: 'Add as shipped',
    call: 'Add',
  });
  assert.equal(errorsFor(data), '');
  const reqs = requests(build.buildDeck(data), 'board roadmap table');
  const said = reqs.filter(
    (r) =>
      (r.insertText || r.deleteText) &&
      (r.insertText || r.deleteText).cellLocation.rowIndex === 3 &&
      (r.insertText || r.deleteText).cellLocation.columnIndex === 2
  );
  assert.deepEqual(said, [], 'an inserted, empty cell gets no requests');
  data.board.items[2].call = 'Redirect';
  assert.match(errorsFor(data), /board\.items\[2\]\.said: required/);
  const keyed = example();
  keyed.key_topics[0].related = 'TPMO-1103 ISSB disclosures';
  assert.match(errorsFor(keyed), /key_topics\[0\]\.related: name the solution or launch/);
});

test('board items are checked for count, calls, status, and length', () => {
  const data = example();
  const item = data.board.items[0];
  data.board.items = [
    { ...item, call: 'Maybe' },
    { ...item, status: 'Green' },
    { ...item, now: 'x'.repeat(37), next: 'TPMO-1 slips' },
    { ...item, key: 'not-a-key', solution: 'Carbon accounting' },
    item,
    item,
    item,
    item,
  ];
  const errors = errorsFor(data);
  assert.match(errors, /board\.items: at most 7 rows fit/);
  assert.match(errors, /board\.items\[0\]\.call: one of Ships this month, Redirect/);
  assert.match(errors, /board\.items\[1\]\.status: one of On Track, At Risk, Critical/);
  assert.match(errors, /board\.items\[2\]\.now: longer than 36 characters/);
  assert.match(errors, /board\.items\[2\]\.next: no Jira keys on the slide/);
  assert.match(errors, /board\.items\[3\]\.key/);
  assert.match(errors, /board\.items\[4\]\.solution: keep a solution's rows together/);
  data.board = { update: 'Oct BoD update', items: [] };
  assert.match(errorsFor(data), /board\.items: expected at least one item/);
});

test('card line estimate counts each paragraph as at least one line', () => {
  assert.equal(build.cardLines('short'), 1);
  assert.equal(build.cardLines('x'.repeat(40)), 1);
  assert.equal(build.cardLines('x'.repeat(41)), 2);
  // Slides wraps at spaces: 20 four-letter words (99 characters) need three 40-character lines.
  assert.equal(build.cardLines(Array(20).fill('word').join(' ')), 3);
  assert.equal(build.cardLines(`${'a'.repeat(39)} bb`), 2, 'a word that does not fit moves down');
  assert.equal(build.cardLines('• one\n• two\n\n• three'), 4);
});

test('a milestone without evidence shows only its remarks; the notes say what is owed', () => {
  const reqs = requests(build.buildDeck(example()), 'milestones table');
  const [withData, pending] = [1, 2].map((row) =>
    reqs.find(
      (r) =>
        r.insertText?.cellLocation.rowIndex === row && r.insertText.cellLocation.columnIndex === 4
    )
  );
  assert.match(withData.insertText.text, /42 tenants/);
  assert.doesNotMatch(pending.insertText.text, /pending|\n/);
  assert.ok(
    !reqs.some((r) => r.updateTextStyle?.style.foregroundColor.opaqueColor.themeColor === 'ACCENT2')
  );
  const notes = findElement(built(example()), 's03_pg_sn').text;
  assert.match(notes, /\nNo data or customer feedback yet: Supplier emissions intake\.\n/);
});

test('only the template row is cleared; inserted rows are written into empty cells', () => {
  const reqs = requests(build.buildDeck(example()), 'milestones table');
  const cleared = reqs.filter((r) => r.deleteText).map((r) => r.deleteText.cellLocation.rowIndex);
  assert.deepEqual(cleared, [0, 0, 0, 0, 1, 1, 1, 1]);
  assert.equal(insertedText(reqs, 's03_tb', 2).length, 5);
});

test('the milestones table leads with the use case, grouped like the board and key efforts', () => {
  const data = example();
  data.milestones.push({
    ...data.milestones[0],
    l2: 'Taxonomy pack',
    key: 'TPMO-1104',
    date: '2026-10-30',
  });
  data.milestones.push({
    ...data.milestones[1],
    l2: 'Partner feed',
    key: 'TPMO-1999',
    solution: 'Partners',
  });
  const deck = build.buildDeck(data);
  const structure = requests(deck, 'structure: table rows and appendix slides');
  assert.ok(structure.some((r) => r.insertTableColumns?.tableObjectId === 's03_tb'));
  const reqs = requests(deck, 'milestones table');
  assert.deepEqual(insertedText(reqs, 's03_tb', 0), [
    'Initiative/Use Case (L1)',
    'Capability (L2)',
    'Stage gate',
    'Date',
    'Remarks + Data/Metrics + Feedback',
  ]);
  assert.deepEqual(
    [1, 2, 3, 4].map((r) => insertedText(reqs, 's03_tb', r).slice(0, 2)),
    [
      ['Regulatory reporting', 'Taxonomy pack'],
      ['CSRD report builder', 'GA'],
      ['Carbon accounting', 'Supplier emissions intake'],
      ['Partners', 'Partner feed'],
    ]
  );
  const widths = reqs
    .filter((r) => r.updateTableColumnProperties)
    .map((r) => r.updateTableColumnProperties.tableColumnProperties.columnWidth.magnitude);
  assert.equal(
    widths.reduce((n, w) => n + w, 0),
    8046720
  );
  assert.equal(widths[0], 1463040, 'the use case column matches the board and key efforts');
  const borders = requests(deck, 'row groups')
    .filter((r) => r.updateTableBorderProperties.objectId === 's03_tb')
    .map((r) => r.updateTableBorderProperties.tableBorderProperties.weight.magnitude);
  assert.deepEqual(borders, [19050, 57150, 57150]);
});

test('an update adds the use case column to a deck built without it', () => {
  const model = built(example());
  const milestones = findElement(model, 's03_tb');
  milestones.rows = milestones.rows.map((r) => r.slice(1));
  milestones.widths = milestones.widths.slice(1);
  const plan = update(model, example());
  assert.ok(plan.changes.some((c) => c.ref === 's03_tb:column'));
  assert.ok(plan.batches[0].requests.some((r) => r.insertTableColumns));
  assert.deepEqual(findElement(model, 's03_tb').rows, findElement(built(example()), 's03_tb').rows);
  assert.deepEqual(build.buildUpdate(example(), snapshotOf(model)).changes, []);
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
  assert.deepEqual(insertedText(requests(deck, 'milestones table'), 's03_tb', 1), [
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
  data.initiatives[0].capabilities = manyCaps(14, { firstName: 'A short name that fills column.' });
  const reqs = requests(build.buildDeck(data), 'appendix L2 lists');
  const [fc] = insertedText(reqs, 'l1_01_fc');
  const [sc] = insertedText(reqs, 'l1_01_sc');
  const lines = fc.split('\n');
  assert.equal(lines.length, build.MAX_CAPS);
  assert.equal(lines.at(-1), '+4 more L2s in Jira');
  assert.ok(lines[0].endsWith('column.'), 'a name within the limit is not cut');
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
    (r) => r.duplicateObject?.objectId === 's13_pg'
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
  data.key_topics = [{ title: 'No source given' }];
  data.initiatives[0].capabilities[0].health = 'green';
  const errors = errorsFor(data);
  assert.match(errors, /milestones\[0\]\.date: must fall on or after the previous review/);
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
  const seven = example();
  seven.milestones = Array.from({ length: 7 }, () => seven.milestones[0]);
  assert.equal(errorsFor(seven), '');
  seven.milestones.push(seven.milestones[0]);
  assert.match(errorsFor(seven), /milestones: at most 7 rows/);
  assert.match(errors, /review\.review_date: expected a YYYY-MM-DD date/);
  assert.equal(build.parseDate('2026-02-30'), null);
});

test('product reviews must fall inside the review window', () => {
  const data = example();
  data.product_reviews[0].date = '2025-01-01';
  assert.match(
    errorsFor(data),
    /product_reviews\[0\]\.date: must fall on or after the previous review and on or before this one/
  );
  data.product_reviews[0].date = data.review_date;
  assert.equal(errorsFor(data), '');
  data.product_reviews[0].date = data.previous_review_date;
  assert.equal(errorsFor(data), '');
});

test('L2 names longer than one appendix line and long visions are rejected', () => {
  const data = example();
  data.initiatives[0].capabilities[0].name = 'x'.repeat(33);
  data.initiatives[0].vision = 'x'.repeat(251);
  const errors = errorsFor(data);
  assert.match(
    errors,
    /initiatives\[0\]\.capabilities\[0\]\.name: longer than 32 characters; use the short name/
  );
  assert.match(errors, /initiatives\[0\]\.vision: longer than 250 characters/);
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
    assert.equal(plan.batches.length, 12);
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

function shape(objectId, text) {
  return { objectId, text };
}

function table(objectId, header, bodyRows) {
  const rows = [header, ...Array.from({ length: bodyRows }, () => header.map(() => '[Row]'))];
  return { objectId, rows, widths: header.map(() => 1000000) };
}

function tableSlide(prefix, title, subtitle, note, header, bodyRows = 1) {
  return {
    objectId: `${prefix}_pg`,
    elements: [
      shape(`${prefix}_eb`, '{{PILLAR_UPPER}} PILLAR REVIEW'),
      shape(`${prefix}_ti`, title),
      shape(`${prefix}_su`, subtitle),
      table(`${prefix}_tb`, header, bodyRows),
      shape(`${prefix}_nt`, note),
      shape(`${prefix}_ft`, '{{PILLAR}} Pillar Review  |  {{REVIEW_DATE_SHORT}}'),
    ],
  };
}

function templateModel() {
  const tmpl = (id) => SHORT.find(([shapeId]) => shapeId === id)[1];
  const note = (page, id) => `${PREFIXES[page]}${tmpl(id)}`;
  const kt = (n) => ({
    objectId: `kt${n}_pg`,
    elements: [
      shape(`kt${n}_ti`, '{{KT_TITLE}}  Pillar key topic'),
      shape(`kt${n}_su`, 'Time Horizon: {{KT_HORIZON}}'),
      shape(`kt${n}_c0`, 'WHERE WE ARE\n\n{{KT_CONTEXT}}'),
      shape(`kt${n}_c1`, 'OPTIONS\n\n{{KT_OPTIONS}}'),
      shape(`kt${n}_c2`, 'ASK OF LEADERSHIP\n\n{{KT_ASK}}'),
      shape(`kt${n}_own`, 'Owner: {{KT_OWNER}}    Related L2: {{KT_RELATED}}'),
    ],
  });
  return [
    { objectId: 's01_pg', elements: [shape('s01_ti', '{{PILLAR}} Pillar Review')] },
    {
      objectId: 's02_pg',
      elements: [
        shape('s02_ti', 'Agenda'),
        table('s02_tb', ['#', 'Agenda item', 'Time', 'Slides'], 7),
      ],
    },
    tableSlide('s03', tmpl('s03_ti'), tmpl('s03_su'), note('s03_pg', 's03_nt'), [
      'L2',
      'Gate',
      'Date',
      'Remarks',
    ]),
    tableSlide(
      's04',
      tmpl('s04_ti'),
      tmpl('s04_su'),
      `${PREFIXES.s04_pg}From the Actions slide of the {{PREV_REVIEW_DATE}} review. Each item is Done, In progress, Blocked, or Dropped. Discussion notes: [AI drafts after the meeting, only for topics discussed]`,
      ['Action', 'Owner', 'Due', 'Status']
    ),
    kt(1),
    kt(2),
    kt(3),
    tableSlide('s10', tmpl('s10_ti'), tmpl('s10_su'), note('s10_pg', 's10_nt'), [
      'L2',
      'Gate',
      'Presenter',
      'Outcome',
      'Date',
    ]),
    tableSlide('dm', tmpl('dm_ti'), tmpl('dm_su'), note('dm_pg', 'dm_nt'), [
      'L2',
      'Milestone',
      'Presenter',
      'Why',
      'Ready',
    ]),
    tableSlide(
      's11',
      tmpl('s11_ti'),
      tmpl('s11_su'),
      note('s11_pg', 's11_nt'),
      ['Action', 'Owner', 'Due', 'Status'],
      5
    ),
    {
      objectId: 's12_pg',
      elements: [
        shape('s12_ti', 'Appendix: L1/L2 Hierarchy'),
        shape(
          's12_su',
          'One slide per L1 initiative with its L2 capabilities, from Jira as of {{JIRA_AS_OF}}.'
        ),
      ],
    },
    {
      objectId: 's13_pg',
      elements: [
        ['eb', '{{PILLAR_UPPER}}  |  INITIATIVES  |  {{L1_KEY}}'],
        ['ti', '{{L1_NAME}}'],
        ['ld', '{{L1_TAGLINE}}'],
        ['ds', '{{L1_VISION}}'],
        ['pp', 'PM {{L1_PM}}   ENG {{L1_ENG}}\nUXD {{L1_UXD}}   TPM {{L1_TPM}}'],
        ['al', 'Allocation (30d) {{L1_ALLOC}}'],
        ['ns', 'NORTH STAR METRIC\n{{L1_NORTH_STAR}}'],
        ['th', ''],
        ['h1', 'Capability (L2)'],
        ['h2', '{{QUARTER}} status'],
        ['h3', 'Alloc'],
        ['bg', ''],
        ['fc', 'TPMO-000  [L2 capability name]'],
        ['ac', '—%'],
        ['sc', '● [Next milestone]'],
        ['lg', '● On track'],
        [
          'src',
          'Health and C0/EAP/GA dates from Jira ({{JIRA_AS_OF}}). C0 = Customer Zero, EAP = early access, GA = general availability.',
        ],
        ['ft', '{{PILLAR}} Pillar Review  |  {{REVIEW_DATE_SHORT}}'],
      ].map(([suffix, text]) => shape(`s13_${suffix}`, text)),
    },
  ];
}

const SHORT = [
  ['s03_ti', 'Milestones Achieved since Previous Review'],
  ['s03_su', 'Stage gates and releases reached since {{PREV_REVIEW_DATE}}'],
  [
    's03_nt',
    'Filled from Jira (C0, EAP, and GA dates and status updates as of {{JIRA_AS_OF}}). Every launch row carries data or customer feedback, or says it is pending. Discussion notes: [AI drafts after the meeting, only for topics discussed]',
  ],
  ['s04_ti', 'Action Items from Previous Review'],
  ['s04_su', 'Closing the loop on commitments from the last review.'],
  ['s10_ti', 'Product Review Rollup'],
  [
    's10_su',
    'Product reviews since the previous review: stage gate, decision sought, and outcome.',
  ],
  [
    's10_nt',
    'From the Product Review Sign-Up Sheet ({{PILLAR}} tab), reviews from {{PREV_REVIEW_DATE}} to {{REVIEW_DATE_SHORT}}. Conditions and follow-ups carry into the Actions slide. Discussion notes: [AI drafts after the meeting]',
  ],
  ['dm_ti', 'Demo Candidates for All P&T Product Reveals'],
  [
    'dm_su',
    'Recent launches and reviewed work worth showing all of P&T, with a presenter and a ready date.',
  ],
  [
    'dm_nt',
    'Proposed from milestones achieved and product reviews; pillar leads confirm each candidate and presenter. Discussion notes: [AI drafts after the meeting]',
  ],
  ['s11_ti', 'Actions & Next Steps from Current Review'],
  [
    's11_su',
    'Actions and decisions from today’s discussion, with an owner and a due date for each.',
  ],
  [
    's11_nt',
    "Give each action an owner and a due date. The next review's action item check reads this slide. Session ID: {{PILLAR}} {{SESSION_DATE}}. Discussion notes: [AI drafts after the meeting]",
  ],
];
const PREFIXES = {
  s03_pg: 'Section 1 · ~10 min. ',
  s04_pg: 'Section 2 · ~5 min. ',
  s10_pg: 'Section 4 · ~5 min. ',
  dm_pg: 'Section 5 · ~5 min. ',
  s11_pg: 'Section 6 · ~5 min. ',
};

function findElement(model, objectId) {
  for (const page of model) {
    const el = page.elements.find((e) => e.objectId === objectId);
    if (el) return el;
    if (page.notes && page.notes.objectId === objectId) return page.notes;
  }
  throw new Error(`no element ${objectId}`);
}

// Every slide has a speaker notes shape, with an id the API picks.
function withNotes(model) {
  for (const page of model)
    page.notes = page.notes || { objectId: `${page.objectId}_sn`, text: '' };
  return model;
}

function textTarget(model, req) {
  const el = findElement(model, req.objectId);
  if (!req.cellLocation) {
    return { get: () => el.text, set: (t) => (el.text = t) };
  }
  const { rowIndex, columnIndex } = req.cellLocation;
  assert.ok(
    el.rows[rowIndex] && columnIndex < el.rows[rowIndex].length,
    `no cell ${rowIndex},${columnIndex}`
  );
  assert.ok(
    !(el.spans || {})[`${rowIndex}:${columnIndex}`]?.covered,
    `cell ${rowIndex},${columnIndex} of ${req.objectId} is inside a merged cell`
  );
  return {
    get: () => el.rows[rowIndex][columnIndex],
    set: (t) => (el.rows[rowIndex][columnIndex] = t),
  };
}

function apply(model, reqs) {
  for (const req of reqs) {
    const [kind, r] = Object.entries(req)[0];
    if (kind === 'duplicateObject') {
      const i = model.findIndex((p) => p.objectId === r.objectId);
      const id = (old) => {
        assert.ok(r.objectIds[old], `duplicate of ${r.objectId} leaves ${old} unmapped`);
        return r.objectIds[old];
      };
      const copy = structuredClone(model[i]);
      copy.objectId = id(copy.objectId);
      for (const el of copy.elements) el.objectId = id(el.objectId);
      if (copy.notes) copy.notes.objectId = `${copy.objectId}_sn`;
      model.splice(i + 1, 0, copy);
    } else if (kind === 'updateSlidesPosition') {
      const slide = model.find((p) => p.objectId === r.slideObjectIds[0]);
      const from = model.indexOf(slide);
      model.splice(from, 1);
      model.splice(from < r.insertionIndex ? r.insertionIndex - 1 : r.insertionIndex, 0, slide);
    } else if (kind === 'deleteObject') {
      const i = model.findIndex((p) => p.objectId === r.objectId);
      if (i >= 0) model.splice(i, 1);
      else {
        const page = model.find((p) => p.elements.some((e) => e.objectId === r.objectId));
        assert.ok(page, `no object ${r.objectId} to delete`);
        page.elements = page.elements.filter((e) => e.objectId !== r.objectId);
      }
    } else if (kind === 'insertTableRows') {
      const el = findElement(model, r.tableObjectId);
      const blank = () => el.rows[0].map(() => '');
      el.rows.splice(r.cellLocation.rowIndex + 1, 0, ...Array.from({ length: r.number }, blank));
    } else if (kind === 'insertTableColumns') {
      const el = findElement(model, r.tableObjectId);
      const at = r.cellLocation.columnIndex + (r.insertRight ? 1 : 0);
      for (const row of el.rows) row.splice(at, 0, ...Array.from({ length: r.number }, () => ''));
      el.widths.splice(at, 0, ...Array.from({ length: r.number }, () => 0));
    } else if (kind === 'deleteTableRow') {
      findElement(model, r.tableObjectId).rows.splice(r.cellLocation.rowIndex, 1);
    } else if (kind === 'updateTableColumnProperties') {
      findElement(model, r.objectId).widths[r.columnIndices[0]] =
        r.tableColumnProperties.columnWidth.magnitude;
    } else if (kind === 'replaceAllText') {
      const pages = model.filter((p) => !r.pageObjectIds || r.pageObjectIds.includes(p.objectId));
      const swap = (t) => t.split(r.containsText.text).join(r.replaceText);
      for (const p of pages) {
        for (const el of p.elements) {
          if (el.rows) el.rows = el.rows.map((row) => row.map(swap));
          else el.text = swap(el.text);
        }
      }
    } else if (kind === 'deleteText') {
      const t = textTarget(model, r);
      assert.notEqual(t.get(), '', `deleteText on empty ${r.objectId}`);
      if (r.textRange && r.textRange.type === 'FIXED_RANGE') {
        const { startIndex, endIndex } = r.textRange;
        assert.ok(endIndex <= t.get().length, `deleteText past the end of ${r.objectId}`);
        t.set(t.get().slice(0, startIndex) + t.get().slice(endIndex));
      } else t.set('');
    } else if (kind === 'insertText') {
      const t = textTarget(model, r);
      const at = r.insertionIndex || 0;
      assert.ok(at <= t.get().length, `insertText past the end of ${r.objectId}`);
      t.set(t.get().slice(0, at) + r.text + t.get().slice(at));
    } else if (kind === 'mergeTableCells') {
      // Slides keeps every merged cell's text, so the builder empties the covered ones first.
      const el = findElement(model, r.objectId);
      const { rowIndex, columnIndex } = r.tableRange.location;
      el.spans = el.spans || {};
      el.spans[`${rowIndex}:${columnIndex}`] = { span: r.tableRange.columnSpan };
      for (let k = 1; k < r.tableRange.columnSpan; k++) {
        assert.equal(el.rows[rowIndex][columnIndex + k], '', 'merging a cell that still has text');
        el.spans[`${rowIndex}:${columnIndex + k}`] = { covered: true };
      }
    } else if (kind === 'updateTableBorderProperties') {
      const el = findElement(model, r.objectId);
      el.borders = el.borders || {};
      el.borders[r.tableRange.location.rowIndex] = r.tableBorderProperties.weight.magnitude;
    } else if (kind === 'updateTextStyle') {
      const t = textTarget(model, r);
      assert.ok(r.textRange.endIndex <= t.get().length, `style past the end of ${r.objectId}`);
    } else {
      throw new Error(`the stand-in does not handle ${kind}`);
    }
  }
  return model;
}

function snapshotOf(model, revisionId = 'rev-1') {
  const text = (t) =>
    t === '' ? undefined : { textElements: [{}, { textRun: { content: `${t}\n` } }] };
  return {
    presentationId: 'deck-1',
    revisionId,
    slides: model.map((p) => ({
      objectId: p.objectId,
      ...(p.notes
        ? {
            slideProperties: {
              notesPage: {
                notesProperties: { speakerNotesObjectId: p.notes.objectId },
                pageElements: [
                  { objectId: `${p.objectId}_np`, shape: {} },
                  {
                    objectId: p.notes.objectId,
                    shape: p.notes.text ? { text: text(p.notes.text) } : {},
                  },
                ],
              },
            },
          }
        : {}),
      pageElements: p.elements.map((el) =>
        el.rows
          ? {
              objectId: el.objectId,
              table: {
                rows: el.rows.length,
                columns: el.rows[0].length,
                tableColumns: el.widths.map((magnitude) => ({
                  columnWidth: { magnitude, unit: 'EMU' },
                })),
                // The API leaves the cells a merge covers out of the row.
                tableRows: el.rows.map((row, r) => ({
                  tableCells: row
                    .map((t, c) => {
                      const span = (el.spans || {})[`${r}:${c}`];
                      if (span && span.covered) return null;
                      return {
                        location: { rowIndex: r, columnIndex: c },
                        columnSpan: span ? span.span : 1,
                        ...(t ? { text: text(t) } : {}),
                      };
                    })
                    .filter(Boolean),
                })),
              },
            }
          : { objectId: el.objectId, shape: el.text ? { text: text(el.text) } : {} }
      ),
    })),
  };
}

function built(data, skip = []) {
  const deck = build.buildDeck(data);
  const model = withNotes(templateModel());
  for (const b of deck.batches) if (!skip.includes(b.label)) apply(model, b.requests);
  if (!skip.includes('speaker notes')) {
    const notes = build.buildUpdate(data, snapshotOf(model), { only: ['notes'] });
    for (const b of notes.batches) apply(model, b.requests);
  }
  return model;
}

function update(model, data, options) {
  const plan = build.buildUpdate(data, snapshotOf(model), options);
  for (const b of plan.batches) apply(model, b.requests);
  return plan;
}

function cell(model, tableId, row, col) {
  return findElement(model, tableId).rows[row][col];
}

test('an update against the deck it just built changes nothing', () => {
  const model = built(example());
  const plan = build.buildUpdate(example(), snapshotOf(model));
  assert.deepEqual(plan.changes, []);
  assert.deepEqual(plan.batches, []);
  assert.equal(plan.requiredRevisionId, 'rev-1');
  assert.equal(plan.presentationId, 'deck-1');
  assert.deepEqual(
    plan.slides.map((s) => s.objectId),
    build.buildDeck(example()).slides.map((s) => s.objectId)
  );
});

test('an update rewrites only what differs, adds and removes rows, and lands idempotent', () => {
  const model = built(example());
  const data = example();
  data.milestones[1].evidence = 'Internal ESG team filed its first supplier batch.';
  data.product_reviews.push({
    ...data.product_reviews[0],
    l2: 'ISSB disclosures',
    date: '2026-10-30',
  });
  data.demo_candidates = [];
  data.jira_as_of = '2026-11-04';
  data.initiatives[0].capabilities[1].status = 'EAP Feb 2027';
  const plan = update(model, data);
  const refs = plan.changes.map((c) => c.ref);
  assert.ok(refs.includes('s03_tb:2:4'));
  assert.ok(refs.includes('s10_tb:2:0'));
  assert.ok(refs.includes('dm_tb:1:0'));
  assert.ok(refs.includes('s03_pg:notes') && refs.includes('s12_su'));
  assert.ok(refs.includes('l1_01_pg:notes'));
  assert.ok(refs.includes('l1_01_sc'));
  assert.ok(!refs.some((r) => r.startsWith('s04_tb') || r.startsWith('bd_tb')));
  const ms = plan.changes.find((c) => c.ref === 's03_tb:2:4');
  assert.equal(ms.where, 'Shipped since last review, row 2, Remarks + Data/Metrics + Feedback');
  assert.doesNotMatch(ms.before, /pending/);
  assert.match(ms.after, /first supplier batch/);
  const structure = plan.batches[0].requests;
  assert.deepEqual(
    structure.map((r) => Object.keys(r)[0]),
    ['insertTableRows']
  );
  assert.equal(cell(model, 'dm_tb', 1, 0), 'No demo candidates this review');
  assert.match(findElement(model, 's03_pg_sn').text, /^Reference\nDates from Jira, Nov 4, 2026\./);
  assert.match(findElement(model, 'l1_01_sc').text, /EAP Feb 2027/);
  assert.deepEqual(build.buildUpdate(data, snapshotOf(model)).changes, []);

  data.product_reviews.pop();
  const shrink = update(model, data);
  assert.deepEqual(shrink.batches[0].requests, [
    { deleteTableRow: { tableObjectId: 's10_tb', cellLocation: { rowIndex: 2, columnIndex: 0 } } },
  ]);
  assert.equal(shrink.changes[0].where, 'Product reviews, row 2 removed');
  assert.equal(findElement(model, 's10_tb').rows.length, 2);
});

test('an update keeps each typed allocation percent beside its L2 when the list grows', () => {
  const model = built(example());
  findElement(model, 'l1_01_ac').text = '60%\n40%';
  assert.deepEqual(build.buildUpdate(example(), snapshotOf(model)).changes, []);

  const data = example();
  data.initiatives[0].capabilities.unshift({
    key: 'TPMO-1198',
    name: 'Taxonomy mapping',
    status: 'Planned',
    health: 'on_track',
  });
  const plan = update(model, data, { only: ['appendix'] });
  const alloc = plan.changes.find((c) => c.ref === 'l1_01_ac');
  assert.equal(alloc.before, '60%\n40%', 'the change list shows the column it rewrites');
  assert.equal(alloc.after, '—%\n60%\n40%');
  assert.equal(findElement(model, 'l1_01_ac').text, '—%\n60%\n40%');
  assert.equal(findElement(model, 'l1_01_fc').text.split('\n')[0], 'Taxonomy mapping');
  assert.deepEqual(update(model, data, { only: ['appendix'] }).changes, []);
});

test('typed allocation percents follow their L2 through a reorder and a swap of the same length', () => {
  const model = built(example());
  findElement(model, 'l1_01_ac').text = '60%\n40%';
  const [first, second] = findElement(model, 'l1_01_fc').text.split('\n');

  const reordered = example();
  reordered.initiatives[0].capabilities.reverse();
  const moved = update(model, reordered, { only: ['appendix'] });
  assert.equal(findElement(model, 'l1_01_fc').text, `${second}\n${first}`);
  assert.equal(findElement(model, 'l1_01_ac').text, '40%\n60%');
  assert.equal(moved.changes.find((c) => c.ref === 'l1_01_ac').before, '60%\n40%');

  const swapped = example();
  swapped.initiatives[0].capabilities.reverse();
  swapped.initiatives[0].capabilities[1] = {
    key: 'TPMO-1198',
    name: 'Taxonomy mapping',
    status: 'Planned',
    health: 'on_track',
  };
  update(model, swapped, { only: ['appendix'] });
  assert.equal(findElement(model, 'l1_01_fc').text, `${second}\nTaxonomy mapping`);
  assert.equal(findElement(model, 'l1_01_ac').text, '40%\n—%');
});

test('typed allocation percents stay aligned when an L1 lists more L2s than the slide holds', () => {
  const data = example();
  const caps = Array.from({ length: 12 }, (_, i) => ({
    key: `TPMO-${2000 + i}`,
    name: `Capability ${i + 1}`,
    status: 'In progress',
    health: 'on_track',
  }));
  data.initiatives[0].capabilities = caps;
  const model = built(data);
  const typed = Array.from({ length: 10 }, (_, i) => `${i + 1}%`);
  findElement(model, 'l1_01_ac').text = [...typed, ' '].join('\n');
  assert.deepEqual(build.buildUpdate(data, snapshotOf(model)).changes, []);

  data.initiatives[0].capabilities = caps.slice(1);
  update(model, data, { only: ['appendix'] });
  const names = findElement(model, 'l1_01_fc').text.split('\n');
  const allocs = findElement(model, 'l1_01_ac').text.split('\n');
  assert.equal(names.length, 11);
  assert.equal(names[0], 'Capability 2');
  assert.deepEqual(allocs, [...typed.slice(1), '—%', '—%']);
  assert.equal(names[9], 'Capability 11');
});

test('an allocation column that no longer has one line per L2 is reset, and --keep leaves it', () => {
  const model = built(example());
  findElement(model, 'l1_01_ac').text = '60%';
  const plan = build.buildUpdate(example(), snapshotOf(model));
  assert.deepEqual(
    plan.changes.map((c) => [c.ref, c.before, c.after]),
    [['l1_01_ac', '60%', '—%\n—%']]
  );
  const kept = update(model, example(), { keep: ['l1_01_ac'] });
  assert.deepEqual(kept.changes, []);
  assert.equal(findElement(model, 'l1_01_ac').text, '60%');
});

test('an update leaves a deck built from the template without an allocation column as it is', () => {
  const model = built(example());
  for (const page of model) {
    page.elements = page.elements.filter((el) => !/^l1_\d+_(ac|al|h3)$/.test(el.objectId));
  }
  const plan = build.buildUpdate(example(), snapshotOf(model));
  assert.deepEqual(plan.changes, []);
  assert.ok(!plan.skipped.some((s) => s.ref.endsWith('_ac')));
});

test('hand edits show as changes with the deck text, and --keep leaves them', () => {
  const model = built(example());
  findElement(model, 'bd_tb').rows[1][3] = 'Report as shipped, with week-1 adoption.';
  findElement(model, 's10_su').text = 'Two reviews since the last session.';
  const plan = build.buildUpdate(example(), snapshotOf(model));
  assert.deepEqual(
    plan.changes.map((c) => [c.ref, c.before]),
    [
      ['s10_su', 'Two reviews since the last session.'],
      ['bd_tb:1:3', 'Report as shipped, with week-1 adoption.'],
    ]
  );
  const kept = update(model, example(), { keep: ['bd_tb:1:3', 's10_su', 'bd_tb:9:9'] });
  assert.deepEqual(kept.changes, []);
  assert.deepEqual(
    kept.kept.map((k) => k.ref),
    ['s10_su', 'bd_tb:1:3']
  );
  assert.deepEqual(kept.unusedKeep, ['bd_tb:9:9']);
  assert.equal(cell(model, 'bd_tb', 1, 3), 'Report as shipped, with week-1 adoption.');
});

test('--keep leaves a row the review no longer has, and removes the others', () => {
  const model = built(example());
  const reviews = findElement(model, 's10_tb');
  const width = reviews.rows[0].length;
  const handRow = (label) => [label, ...Array.from({ length: width - 1 }, () => '')];
  reviews.rows.push(handRow('Row to drop'), handRow('Row the TPM added'));
  const last = reviews.rows.length - 1;

  const plan = build.buildUpdate(example(), snapshotOf(model));
  assert.deepEqual(
    plan.changes.map((c) => [c.ref, c.before, c.after]),
    [
      [`s10_tb:${last}`, 'Row the TPM added', ''],
      [`s10_tb:${last - 1}`, 'Row to drop', ''],
    ]
  );

  const kept = update(model, example(), { keep: [`s10_tb:${last}`] });
  assert.deepEqual(
    kept.kept.map((k) => [k.ref, k.deck]),
    [[`s10_tb:${last}`, 'Row the TPM added']]
  );
  assert.deepEqual(kept.unusedKeep, []);
  assert.deepEqual(kept.batches[0].requests, [
    {
      deleteTableRow: {
        tableObjectId: 's10_tb',
        cellLocation: { rowIndex: last - 1, columnIndex: 0 },
      },
    },
  ]);
  assert.equal(reviews.rows.length, last);
  assert.equal(reviews.rows[last - 1][0], 'Row the TPM added');
  assert.deepEqual(update(model, example(), { keep: [`s10_tb:${last - 1}`] }).changes, []);
});

test('an update adds the board and key effort slides to a deck built without them', () => {
  const noBoard = example();
  delete noBoard.board;
  delete noBoard.solutions;
  const model = built(noBoard);
  assert.equal(findElement(model, 's02_tb').rows.length, 8);
  const plan = update(model, example());
  assert.deepEqual(plan.batches[0].requests.slice(0, 2), [
    {
      duplicateObject: {
        objectId: 's10_pg',
        objectIds: {
          s10_pg: 'bd_pg',
          s10_eb: 'bd_eb',
          s10_ti: 'bd_ti',
          s10_su: 'bd_su',
          s10_tb: 'bd_tb',
          s10_ft: 'bd_ft',
        },
      },
    },
    { updateSlidesPosition: { slideObjectIds: ['bd_pg'], insertionIndex: 3 } },
  ]);
  assert.deepEqual(plan.batches[0].requests[3], {
    updateSlidesPosition: { slideObjectIds: ['sl_pg'], insertionIndex: 4 },
  });
  assert.equal(model[3].objectId, 'bd_pg');
  assert.equal(model[4].objectId, 'sl_pg');
  assert.equal(findElement(model, 'bd_ti').text, 'Board Roadmap Check');
  assert.equal(findElement(model, 'sl_ti').text, 'Key Efforts by Solution');
  assert.equal(cell(model, 'bd_tb', 0, 4), 'Action');
  assert.equal(cell(model, 'bd_tb', 0, 1), 'Current representation');
  assert.ok(
    findElement(model, 'bd_tb').spans['0:2'].covered,
    'the header spans item and board says'
  );
  assert.equal(cell(model, 'bd_tb', 2, 1), 'ISSB disclosures');
  assert.equal(findElement(model, 'bd_tb').borders[2], 19050, 'same solution: thin border');
  assert.deepEqual(
    findElement(model, 's02_tb')
      .rows.map((r) => r[1])
      .slice(1, 4),
    ['Shipped since last review', 'Board roadmap and key efforts', "Last review's actions"]
  );
  assert.equal(cell(model, 's02_tb', 8, 3), '13–16');
  const fresh = built(example());
  assert.deepEqual(
    model.map((p) => p.objectId),
    fresh.map((p) => p.objectId)
  );
  assert.deepEqual(findElement(model, 'bd_tb').rows, findElement(fresh, 'bd_tb').rows);
  assert.deepEqual(
    plan.skipped.filter((s) => s.ref.endsWith(':notes')).map((s) => s.ref),
    ['bd_pg:notes', 'sl_pg:notes']
  );
  const second = update(model, example());
  assert.deepEqual(
    second.changes.map((c) => c.ref),
    ['bd_pg:notes', 'sl_pg:notes']
  );
  assert.equal(findElement(model, 'bd_pg_sn').text, findElement(fresh, 'bd_pg_sn').text);
  assert.deepEqual(build.buildUpdate(example(), snapshotOf(model)).changes, []);
});

test('key topics: an update fills prompts, syncs the title and lines, never rewrites cards', () => {
  const data = example();
  const model = built(data);
  findElement(model, 'kt1_c0').text = 'WHERE WE ARE\n\nRewritten by the TPM.';
  data.key_topics[0].owner = 'Avery Lee and Jordan Park';
  data.key_topics[0].related = 'ISSB filers';
  data.key_topics[0].context = 'A newer draft.';
  data.key_topics.push({
    title: 'Double materiality rework',
    source: 'Written by the TPM',
    ask: 'Fund two engineers in Q1.',
  });
  const plan = update(model, data);
  const change = (ref) => plan.changes.find((c) => c.ref === ref);
  assert.ok(change('kt2_pg:title') && change('kt2_pg:ask'));
  assert.deepEqual(
    [change('kt1_pg:owner').before, change('kt1_pg:owner').after],
    ['Avery Lee', 'Avery Lee and Jordan Park']
  );
  assert.equal(change('kt1_pg:related').before, 'ISSB filers on the regulatory reporting launch');
  assert.equal(
    findElement(model, 'kt1_own').text,
    'Owner: Avery Lee and Jordan Park    Supports: ISSB filers'
  );
  assert.equal(findElement(model, 'kt1_c0').text, 'WHERE WE ARE\n\nRewritten by the TPM.');
  assert.deepEqual(
    plan.skipped.filter((s) => s.ref.startsWith('kt1')).map((s) => s.ref),
    ['kt1_pg:context']
  );
  assert.equal(findElement(model, 'kt2_ti').text, 'Double materiality rework');
  assert.equal(findElement(model, 'kt2_c2').text, 'ASK OF LEADERSHIP\n\nFund two engineers in Q1.');
  assert.equal(
    findElement(model, 'kt2_c1').text,
    'OPTIONS\n\n[Options considered, recommended option first]'
  );
  assert.equal(cell(model, 's02_tb', 4, 1), 'Key topics (2)');
  assert.deepEqual(build.buildUpdate(data, snapshotOf(model)).changes, []);
});

test('a slide the TPM added among the key topics counts as one in the agenda', () => {
  const model = built(example());
  const added = {
    objectId: 'added_pg',
    elements: [shape('added_ti', 'Design and research staffing')],
  };
  model.splice(model.findIndex((p) => p.objectId === 'kt1_pg') + 1, 0, added);
  const plan = update(model, example());
  assert.equal(cell(model, 's02_tb', 4, 1), 'Key topics (2)');
  assert.equal(cell(model, 's02_tb', 4, 3), '7–10');
  assert.equal(cell(model, 's02_tb', 5, 3), '11');
  assert.ok(plan.slides.some((s) => s.label === 'Slide added in the deck (added_pg)'));
});

test('a deck built before the shorter text gets it from an update', () => {
  const model = built(example(), ['shorter slide text']);
  assert.equal(findElement(model, 's03_ti').text, 'Milestones Achieved since Previous Review');
  const plan = update(model, example(), { only: ['text', 'appendix'] });
  assert.deepEqual(
    plan.batches.map((b) => b.label),
    ['shorter slide text', 'appendix']
  );
  const fresh = built(example());
  for (const id of [
    's03_ti',
    's04_su',
    's10_su',
    'dm_su',
    'bd_ti',
    'sl_su',
    'kt1_ti',
    'l1_01_eb',
  ]) {
    assert.equal(findElement(model, id).text, findElement(fresh, id).text, id);
  }
  assert.deepEqual(build.buildUpdate(example(), snapshotOf(model)).changes, []);
});

test('an update deletes the gray notes an older deck has and drops the key from L1 eyebrows', () => {
  const model = built(example());
  const page = (id) => model.find((p) => p.objectId === id);
  page('s03_pg').elements.push(shape('s03_nt', 'Dates from Jira, Nov 3, 2026.'));
  page('bd_pg').elements.push(shape('bd_nt', 'Board columns from the Oct BoD update.'));
  page('l1_01_pg').elements.push(shape('l1_01_src', 'Health and dates from Jira.'));
  findElement(model, 'l1_02_eb').text = 'SUSTAINABILITY  |  INITIATIVES  |  TPMO-1002';
  const kept = build.buildUpdate(example(), snapshotOf(model), { keep: ['bd_nt'] });
  assert.deepEqual(
    kept.kept.map((k) => k.ref),
    ['bd_nt']
  );
  const plan = update(model, example());
  assert.deepEqual(
    plan.changes.map((c) => [c.ref, c.after]),
    [
      ['s03_nt', ''],
      ['bd_nt', ''],
      ['l1_01_src', ''],
      ['l1_02_eb', 'SUSTAINABILITY  |  INITIATIVES'],
    ]
  );
  for (const id of ['s03_nt', 'bd_nt', 'l1_01_src']) {
    assert.throws(() => findElement(model, id), /no element/);
  }
  assert.deepEqual(build.buildUpdate(example(), snapshotOf(model)).changes, []);
});

test('an L2 another pillar builds is left off the slides and named in its L1 notes', () => {
  const data = example();
  data.initiatives[0].excluded = [{ key: 'TPMO-1199', name: 'Managed Links', owner: 'R&P' }];
  assert.equal(errorsFor(data), '');
  const model = built(data);
  assert.ok(!/Managed Links/.test(findElement(model, 'l1_01_fc').text));
  assert.match(
    findElement(model, 'l1_01_pg_sn').text,
    /\nLinked to this L1 in Jira but owned by another pillar:\nManaged Links: TPMO-1199 \(R&P\)$/
  );
  data.initiatives[0].excluded = [{ key: 'x', name: 'Managed Links' }];
  const errors = errorsFor(data);
  assert.match(errors, /initiatives\[0\]\.excluded\[0\]\.key: expected a Jira key/);
  assert.match(errors, /initiatives\[0\]\.excluded\[0\]\.owner: required/);
});

test('an update merges an older board header, reads merged cells by column, and lands idempotent', () => {
  const model = built(example());
  const bd = findElement(model, 'bd_tb');
  delete bd.spans;
  bd.rows[0] = ['Initiative/Use Case (L1)', 'Board item', 'Board says', 'Now', 'Call'];
  const plan = update(model, example(), { only: ['board'] });
  assert.deepEqual(
    plan.changes.map((c) => c.ref),
    ['bd_tb:0:1', 'bd_tb:0:2', 'bd_tb:0:3', 'bd_tb:0:4', 'bd_tb:merge']
  );
  assert.deepEqual(bd.rows[0], [
    'Initiative/Use Case (L1)',
    'Current representation',
    '',
    'Status',
    'Action',
  ]);
  assert.ok(bd.spans['0:2'].covered);
  const again = build.buildUpdate(example(), snapshotOf(model), { only: ['board'] });
  assert.deepEqual(again.changes, [], 'the merged header reads back as the builder wrote it');
  bd.rows[2][2] = 'GA · Feb';
  const edit = build.buildUpdate(example(), snapshotOf(model), { only: ['board'] });
  assert.deepEqual(
    edit.changes.map((c) => [c.ref, c.where]),
    [['bd_tb:2:2', 'Board roadmap check, row 2, Board says']],
    'body cells keep their own column names'
  );
});

test('deleting an unused key topic slide renumbers the agenda on an --only agenda update', () => {
  const model = built(example());
  const row = (label) => findElement(model, 's02_tb').rows.find((r) => r[1].startsWith(label));
  const before = { topics: row('Key topics')[3], appendix: row('Appendix')[3] };
  apply(model, [{ deleteObject: { objectId: 'kt3_pg' } }]);
  update(model, example(), { only: ['agenda'] });
  const [a, b] = before.topics.split('–').map(Number);
  assert.equal(row('Key topics')[3], `${a}–${b - 1}`);
  const [x, y] = before.appendix.split('–').map(Number);
  assert.equal(row('Appendix')[3], `${x - 1}–${y - 1}`);
});

test('speaker notes carry every Jira key under a heading and keep the TPM text above it', () => {
  const model = built(example());
  const notes = (id) => findElement(model, `${id}_sn`).text;
  assert.equal(
    notes('s03_pg'),
    [
      'Reference',
      'Dates from Jira, Nov 3, 2026.',
      'No data or customer feedback yet: Supplier emissions intake.',
      'CSRD report builder: TPMO-1101',
      'Supplier emissions intake: TPMO-1102',
    ].join('\n')
  );
  assert.match(notes('bd_pg'), /\nISSB disclosures: TPMO-1103$/m);
  assert.match(notes('l1_01_pg'), /\nRegulatory reporting: TPMO-1001\n/);
  assert.ok(
    !findElement(model, 's03_tb')
      .rows.flat()
      .some((t) => /TPMO-/.test(t))
  );
  assert.ok(!/TPMO-/.test(findElement(model, 'l1_01_fc').text));
  findElement(model, 's03_pg_sn').text = `Open with the GA numbers.\n${notes('s03_pg')}`;
  const data = example();
  data.milestones.pop();
  const plan = update(model, data, { only: ['notes'] });
  assert.equal(plan.changes[0].ref, 's03_pg:notes');
  assert.equal(
    notes('s03_pg'),
    [
      'Open with the GA numbers.',
      'Reference',
      'Dates from Jira, Nov 3, 2026.',
      'CSRD report builder: TPMO-1101',
    ].join('\n')
  );
  findElement(model, 'dm_pg_sn').text = 'Ask Dana to demo.';
  update(model, data, { only: ['notes'] });
  assert.equal(
    notes('dm_pg'),
    'Ask Dana to demo.\nReference\nLeads confirm each candidate and presenter.'
  );
  const snap = snapshotOf(model);
  for (const slide of snap.slides) delete slide.slideProperties.notesPage.pageElements;
  const blind = build.buildUpdate(example(), snap, { only: ['notes'] });
  assert.deepEqual(blind.batches, []);
  assert.match(blind.skipped[0].reason, /read left out the speaker notes/);
});

test('--only limits an update to the named sections', () => {
  const model = built(example());
  const data = example();
  data.previous_actions[1].status = 'Done';
  data.demo_candidates[0].ready = 'Nov 20';
  assert.ok(build.UPDATE_SECTIONS.includes('previous_actions'));
  const plan = update(model, data, { only: ['previous_actions'] });
  assert.deepEqual(
    plan.changes.map((c) => c.ref),
    ['s04_tb:2:3']
  );
  assert.equal(cell(model, 'dm_tb', 1, 4), 'Now');
  assert.throws(
    () => build.buildUpdate(data, snapshotOf(model), { only: ['tables'] }),
    /unknown section tables/
  );
});

test('an update stops on a deck it did not build, a changed L1 list, or a missing revision', () => {
  const model = built(example());
  const data = example();
  data.initiatives.pop();
  assert.throws(
    () => build.buildUpdate(data, snapshotOf(model)),
    /appendix has 3 L1 slides and review.json has 2/
  );
  const swapped = example();
  swapped.initiatives.reverse();
  assert.throws(
    () => build.buildUpdate(swapped, snapshotOf(model)),
    /appendix slide 1 is not TPMO-1003/
  );
  const foreign = snapshotOf(model);
  foreign.slides = foreign.slides.filter((s) => s.objectId !== 's10_pg');
  assert.throws(() => build.buildUpdate(example(), foreign), /slide s10_pg is missing/);
  const noRevision = snapshotOf(model);
  delete noRevision.revisionId;
  assert.throws(() => build.buildUpdate(example(), noRevision), /revisionId is missing/);
});

test('update text swaps skip shapes they cannot rewrite safely', () => {
  const model = built(example());
  findElement(model, 'dm_su').text = 'Demo Candidates';
  findElement(model, 's04_su').text = 'Line one\nLine two';
  const plan = build.buildUpdate(example(), snapshotOf(model));
  assert.deepEqual(
    plan.skipped.map((s) => s.ref),
    ['s04_su', 'dm_su']
  );
  assert.ok(!plan.changes.some((c) => c.ref === 'dm_su' || c.ref === 's04_su'));
});

test('CLI update writes only batches with requests and the change list', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pillar-review-update-'));
  const log = console.log;
  const err = console.error;
  const out = [];
  console.log = (m) => out.push(m);
  console.error = (m) => out.push(m);
  try {
    const model = built(example());
    findElement(model, 'bd_tb').rows[2][2] = 'Edited by hand.';
    const snap = path.join(dir, 'deck.json');
    fs.writeFileSync(snap, JSON.stringify(snapshotOf(model, 'rev-9')));
    const args = ['--data', EXAMPLE, '--deck', snap, '--out-dir', dir];
    assert.equal(build.main(args), 0);
    let plan = JSON.parse(fs.readFileSync(path.join(dir, 'plan.json'), 'utf8'));
    assert.equal(plan.mode, 'update');
    assert.equal(plan.requiredRevisionId, 'rev-9');
    assert.deepEqual(
      plan.changes.map((c) => c.ref),
      ['bd_tb:2:2']
    );
    assert.deepEqual(
      plan.batches.map((b) => b.label),
      ['board roadmap table', 'row groups']
    );
    assert.equal(build.main([...args, '--keep', 'bd_tb:2:2,s03_tb:1:1']), 0);
    plan = JSON.parse(fs.readFileSync(path.join(dir, 'plan.json'), 'utf8'));
    assert.deepEqual(plan.batches, []);
    assert.match(out.join('\n'), /--keep s03_tb:1:1 matched nothing that differs/);
    assert.equal(build.main(['--data', EXAMPLE, '--keep', 'x', '--out-dir', dir]), 2);
    assert.equal(build.main([...args, '--keep', 'not a ref']), 2);
    assert.equal(build.main([...args, '--keep', 'bd_tb:2:2,bd_tb:9']), 0, 'a removed row ref');
  } finally {
    console.log = log;
    console.error = err;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function asksData() {
  const data = example();
  data.asks = {
    items: [
      {
        ask: 'Solution creation for NextGen Carbon',
        from: 'Sustainability',
        l2: 'TPMO-1579',
        ticket: 'OMR-478',
        need_by: '2026-11-20',
        state: 'no_children',
        verdict: 'unknown',
        cone_url: 'https://cone.example.com/exec#forecast/OMR-478',
      },
      {
        ask: 'Script IAM scopes',
        from: 'AI & Automation',
        l2: 'TPMO-1239',
        ticket: 'WADMIN-27156',
        need_by: '2026-10-31',
        state: 'delivered',
        verdict: 'delivered',
        delivered_on: '2026-10-30',
      },
      {
        ask: 'Request access for supporting docs',
        from: 'AI & Automation',
        l2: 'TPMO-1400',
        ticket: 'AS-6421',
        need_by: '2026-11-01',
        state: 'forecast',
        verdict: 'at_risk',
        needs_optimistic: true,
        forecast: { earliest: '2026-10-28', average: '2026-11-10', latest: '2026-12-01' },
        cone_url: 'https://cone.example.com/exec#forecast/AS-6421',
      },
      {
        ask: 'Projects-aware DPE/APE',
        from: 'Financial Reporting',
        l2: 'TPMO-1503',
        ticket: '',
        need_by: '2026-12-31',
        state: 'no_ticket',
        verdict: 'unknown',
      },
      {
        ask: 'Enhanced MCP integration',
        from: 'Financial Reporting',
        l2: 'TPMO-1432',
        ticket: 'TPMO-1999',
        need_by: '2027-03-31',
        state: 'forecast',
        verdict: 'on_track',
        forecast: { earliest: '2027-01-15', average: '2027-02-01', latest: '2027-03-01' },
        cone_url: 'https://cone.example.com/exec#forecast/TPMO-1999',
      },
      {
        ask: 'Left-nav nesting for Carbon',
        from: 'Financial Reporting',
        l2: 'TPMO-1584',
        ticket: 'TPMO-1584',
        need_by: '2026-12-01',
        state: 'forecast',
        verdict: 'at_risk',
        beyond_cone: true,
        forecast: { earliest: '2027-01-10', average: '2027-02-15', latest: '2027-04-01' },
        cone_url: 'https://cone.example.com/exec#forecast/TPMO-1584',
      },
    ],
    not_committed: [
      {
        ask: 'Agent identities and IAM permissions',
        from: 'AI & Automation',
        quarter: 'Q1 2027',
        status: 'Needs Scoping',
      },
    ],
  };
  return data;
}

test('asks are optional: a review without them builds the same deck as before', () => {
  const deck = build.buildDeck(example());
  assert.equal(deck.asks, null);
  assert.equal(
    deck.slides.some((s) => s.objectId === 'ak_pg'),
    false
  );
});

test('the asks slide copies the product review slide after key efforts and joins the agenda', () => {
  const deck = build.buildDeck(asksData());
  assert.deepEqual(deck.slides.map((s) => s.objectId).slice(0, 7), [
    's01_pg',
    's02_pg',
    's03_pg',
    'bd_pg',
    'sl_pg',
    'ak_pg',
    's04_pg',
  ]);
  const structure = requests(deck, 'structure: table rows and appendix slides');
  const copy = structure.find((r) => r.duplicateObject?.objectIds?.s10_pg === 'ak_pg');
  assert.equal(copy.duplicateObject.objectId, 's10_pg');
  assert.equal(copy.duplicateObject.objectIds.s10_tb, 'ak_tb');
  const move = structure.find((r) => r.updateSlidesPosition?.slideObjectIds[0] === 'ak_pg');
  assert.equal(move.updateSlidesPosition.insertionIndex, 5);
  const rows = structure
    .filter((r) => r.insertTableRows)
    .map((r) => [r.insertTableRows.tableObjectId, r.insertTableRows.number]);
  assert.deepEqual(rows[0], ['bd_tb', 1]);
  assert.deepEqual(
    rows.find(([id]) => id === 'ak_tb'),
    ['ak_tb', 5]
  );
  assert.deepEqual(
    rows.find(([id]) => id === 's02_tb'),
    ['s02_tb', 1]
  );
  assert.ok(
    structure.some((r) => r.deleteObject?.objectId === 'ak_nt'),
    'the gray note is deleted like the other copies'
  );
  const agenda = insertedText(requests(deck, 'agenda'), 's02_tb');
  const inserted = requests(deck, 'structure: table rows and appendix slides').filter(
    (r) => r.insertTableRows && r.insertTableRows.tableObjectId === 's02_tb'
  );
  assert.equal(
    inserted.reduce((n, r) => n + r.insertTableRows.number, 0),
    1
  );
  const at = agenda.indexOf('Board roadmap, key efforts and asks of Sustainability');
  assert.ok(at >= 0);
  assert.deepEqual(agenda.slice(at, at + 3), [
    'Board roadmap, key efforts and asks of Sustainability',
    '~10 min',
    '4–6',
  ]);
  const appendix = requests(deck, 'tokens on every slide').find(
    (r) => r.replaceAllText.containsText.text === '{{APPENDIX_SLIDES}}'
  );
  assert.equal(appendix.replaceAllText.replaceText, '14–17');
});

test('asks rows group by the asking pillar, most urgent pillar and ask first', () => {
  const reqs = requests(build.buildDeck(asksData()), 'asks table');
  assert.deepEqual(insertedText(reqs, 'ak_tb', 0), [
    'Asked by',
    'Ask',
    'Need by',
    'Forecast (cone)',
    'Status',
  ]);
  const rowsOf = (n) => insertedText(reqs, 'ak_tb', n);
  assert.deepEqual(rowsOf(1), [
    'Financial Reporting',
    'Left-nav nesting for Carbon',
    'Dec 1',
    'Avg Feb 15 · Opt Jan 10',
    'At risk · beyond cone',
  ]);
  assert.deepEqual(rowsOf(2), [
    'Projects-aware DPE/APE',
    'Dec 31',
    'No ticket yet',
    'Ticket missing',
  ]);
  assert.deepEqual(rowsOf(3), [
    'Enhanced MCP integration',
    'Mar 31',
    'Avg Feb 1 · Opt Jan 15',
    'On track',
  ]);
  assert.deepEqual(rowsOf(4), [
    'AI & Automation',
    'Request access for supporting docs',
    'Nov 1',
    'Avg Nov 10 · Opt Oct 28',
    'At risk · needs optimistic',
  ]);
  assert.deepEqual(rowsOf(5), ['Script IAM scopes', 'Oct 31', 'Done Oct 30', 'Delivered']);
  assert.deepEqual(rowsOf(6), [
    'Sustainability',
    'Solution creation for NextGen Carbon',
    'Nov 20',
    'No child tickets yet',
    'No child tickets',
  ]);
});

test('asks colour the status and the need-by day, and link the status to the cone', () => {
  const reqs = requests(build.buildDeck(asksData()), 'asks table');
  const style = (row, col) =>
    reqs.find(
      (r) =>
        r.updateTextStyle?.cellLocation?.rowIndex === row &&
        r.updateTextStyle.cellLocation.columnIndex === col
    ).updateTextStyle;
  const colour = (row, col) => style(row, col).style.foregroundColor.opaqueColor.themeColor;
  assert.equal(colour(1, 2), 'ACCENT5');
  assert.equal(style(1, 2).style.bold, true);
  assert.equal(colour(1, 4), 'ACCENT5');
  assert.equal(style(1, 4).style.link.url, 'https://cone.example.com/exec#forecast/TPMO-1584');
  assert.match(style(1, 4).fields, /,link$/);
  assert.equal(colour(2, 4), 'ACCENT5');
  assert.equal(style(2, 4).style.link, undefined);
  assert.equal(colour(3, 2), 'DARK2');
  assert.equal(style(3, 2).style.bold, false);
  assert.equal(colour(3, 4), 'ACCENT1');
  assert.equal(colour(4, 2), 'ACCENT2');
  assert.equal(colour(4, 4), 'ACCENT2');
  assert.equal(colour(5, 4), 'ACCENT3');
  assert.equal(colour(5, 2), 'DARK2');
  const widths = reqs
    .filter((r) => r.updateTableColumnProperties)
    .map((r) => r.updateTableColumnProperties.tableColumnProperties.columnWidth.magnitude);
  assert.equal(
    widths.reduce((a, b) => a + b, 0),
    8046720,
    'the columns keep the product review table width'
  );
});

test('the asks subtitle outlines asks that are logged but not committed', () => {
  const text = requests(build.buildDeck(asksData()), 'shorter slide text').map(
    (r) => r.replaceAllText
  );
  const onSlide = text.filter((r) => r.pageObjectIds[0] === 'ak_pg').map((r) => r.replaceText);
  assert.deepEqual(onSlide, [
    'Asks of Sustainability',
    'Committed asks from other pillars, against their need-by dates. 1 more logged, not committed.',
  ]);
});

test('the asks plan lists what needs attention, missing tickets, and uncommitted asks', () => {
  const deck = build.buildDeck(asksData());
  assert.equal(deck.asks.committed, 6);
  assert.deepEqual(deck.asks.byStatus, {
    'At risk · beyond cone': 1,
    'Ticket missing': 1,
    'On track': 1,
    'At risk · needs optimistic': 1,
    Delivered: 1,
    'No child tickets': 1,
  });
  assert.deepEqual(
    deck.asks.needAttention.map((a) => [a.ask, a.beyondCone, a.needsOptimistic]),
    [
      ['Left-nav nesting for Carbon', true, false],
      ['Request access for supporting docs', false, true],
    ]
  );
  assert.deepEqual(deck.asks.missingTickets, [
    { ask: 'Projects-aware DPE/APE', from: 'Financial Reporting', needBy: '2026-12-31' },
  ]);
  assert.deepEqual(deck.asks.notCommitted, [
    {
      ask: 'Agent identities and IAM permissions',
      from: 'AI & Automation',
      quarter: 'Q1 2027',
      status: 'Needs Scoping',
    },
  ]);
});

test('the speaker notes name each ask with its keys, the missing tickets, and uncommitted asks', () => {
  const model = built(asksData());
  const notes = findElement(model, 'ak_pg_sn').text;
  assert.match(notes, /^Reference\n/m);
  assert.match(notes, /Request access for supporting docs \(AI & Automation\): TPMO-1400, AS-6421/);
  assert.match(notes, /Projects-aware DPE\/APE \(Financial Reporting\): TPMO-1503\n/);
  assert.match(notes, /No dependency ticket yet: Projects-aware DPE\/APE\./);
  assert.match(
    notes,
    /Logged, not committed: Agent identities and IAM permissions \(AI & Automation, Q1 2027, Needs Scoping\)/
  );
});

test('the pre-read goes out the business day before the review', () => {
  const plan = (date) => {
    const data = example();
    data.review_date = date;
    data.previous_review_date = '2026-10-01';
    data.jira_as_of = '2026-11-02';
    data.milestones = [];
    return build.buildDeck(data).preRead;
  };
  assert.deepEqual(plan('2026-11-25'), {
    sendBy: '2026-11-24',
    sendByLabel: 'Tuesday, November 24, 2026',
  });
  assert.equal(plan('2026-11-23').sendBy, '2026-11-20', 'a Monday review: the Friday before');
  assert.equal(plan('2026-11-22').sendBy, '2026-11-20', 'a Sunday date skips the weekend too');
});

test('asks validation names each problem', () => {
  const data = asksData();
  const items = data.asks.items;
  items[0].ask = 'TPMO-1579 carbon';
  items[1].l2 = 'carbon';
  items[2].state = 'late';
  items[3].ticket = 'TPMO-1';
  items[4].verdict = '';
  items[5].need_by = '';
  items[5].cone_url = 'http://cone.example.com';
  items[5].forecast = { earliest: 'soon', average: '2026-12-01', latest: '' };
  const errors = errorsFor(data);
  assert.match(errors, /asks\.items\[0\]\.ask: no Jira keys on the slide/);
  assert.match(errors, /asks\.items\[1\]\.l2: expected the Jira key of the asking L2/);
  assert.match(errors, /asks\.items\[2\]\.state: one of forecast, delivered/);
  assert.match(errors, /asks\.items\[3\]\.ticket: must be "" when state is no_ticket/);
  assert.match(errors, /asks\.items\[4\]\.verdict: required when need_by is set/);
  assert.match(errors, /asks\.items\[5\]\.verdict: must be "" when need_by is empty/);
  assert.match(errors, /asks\.items\[5\]\.cone_url: expected an https link/);
  assert.match(errors, /asks\.items\[5\]\.forecast\.earliest: expected a YYYY-MM-DD date/);
});

test('asks validation limits rows, requires a forecast day, and checks the uncommitted list', () => {
  const data = asksData();
  data.asks.items = Array.from({ length: build.ASK_MAX_ROWS + 1 }, () => ({
    ...data.asks.items[2],
    forecast: {},
  }));
  data.asks.not_committed = [{ ask: '', from: 'AI & Automation', quarter: 'Q1 2027 and later' }];
  const errors = errorsFor(data);
  assert.match(errors, /asks\.items: at most 8 rows fit/);
  assert.match(errors, /asks\.items\[0\]\.forecast\.average: required: the verdict compares it/);
  assert.match(errors, /asks\.not_committed\[0\]\.ask: required/);
  assert.match(errors, /asks\.not_committed\[0\]\.quarter: longer than 12 characters/);

  const missing = asksData();
  missing.asks = {};
  assert.match(errorsFor(missing), /asks\.items: expected at least one committed ask/);
  const wrongShape = asksData();
  wrongShape.asks = [];
  assert.match(errorsFor(wrongShape), /asks: expected an object with items/);
  const noTicket = asksData();
  noTicket.asks.items[0].ticket = '';
  assert.match(errorsFor(noTicket), /asks\.items\[0\]\.ticket: required unless state is no_ticket/);
});

test('orderAsks puts the most urgent pillar first and keeps ties in review order', () => {
  const rows = build.orderAsks(asksData().asks.items);
  assert.deepEqual(
    rows.map((r) => r.ask),
    [
      'Left-nav nesting for Carbon',
      'Projects-aware DPE/APE',
      'Enhanced MCP integration',
      'Request access for supporting docs',
      'Script IAM scopes',
      'Solution creation for NextGen Carbon',
    ]
  );
  assert.deepEqual(
    rows.map((r) => r.solution),
    [
      'Financial Reporting',
      'Financial Reporting',
      'Financial Reporting',
      'AI & Automation',
      'AI & Automation',
      'Sustainability',
    ]
  );
  const days = build.orderAsks([
    { ask: 'b', from: 'X', need_by: '2026-12-02', verdict: 'at_risk', state: 'forecast' },
    { ask: 'a', from: 'X', need_by: '2026-12-01', verdict: 'at_risk', state: 'forecast' },
    { ask: 'n', from: 'X', need_by: '', verdict: '', state: 'forecast' },
  ]);
  assert.deepEqual(
    days.map((r) => r.ask),
    ['a', 'b', 'n']
  );
});

test('an update adds the asks slide to a deck built without it, then lands idempotent', () => {
  const model = built(example());
  const data = asksData();
  const plan = update(model, data, { only: ['asks', 'agenda'] });
  assert.ok(
    plan.changes.some((c) => c.ref === 'ak_pg' && /New slide after Key efforts/.test(c.after))
  );
  assert.equal(cell(model, 'ak_tb', 1, 4), 'At risk · beyond cone');
  assert.equal(cell(model, 'ak_tb', 6, 1), 'Solution creation for NextGen Carbon');
  assert.equal(plan.asks.committed, 6);
  const again = build.buildUpdate(data, snapshotOf(model), { only: ['asks', 'agenda'] });
  assert.deepEqual(again.changes, []);
});

test('an update rewrites a changed ask verdict and removes a delivered-and-dropped row', () => {
  const data = asksData();
  const model = built(data);
  const next = asksData();
  next.asks.items[2].verdict = 'on_track';
  next.asks.items[2].needs_optimistic = false;
  next.asks.items.splice(1, 1);
  const plan = update(model, next, { only: ['asks'] });
  const refs = plan.changes.map((c) => c.ref);
  assert.ok(refs.some((r) => r.startsWith('ak_tb:')));
  assert.equal(cell(model, 'ak_tb', 5, 4), 'On track');
  assert.equal(
    findElement(model, 'ak_tb').rows.length,
    6,
    'five asks and the header remain after one row is removed'
  );
  const slidesPlan = build.buildUpdate(next, snapshotOf(model), { only: ['asks'] });
  assert.deepEqual(slidesPlan.changes, []);
});

test('CLI writes the asks summary and the pre-read day into plan.json', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pillar-review-asks-'));
  const log = console.log;
  console.log = () => {};
  try {
    const data = path.join(dir, 'review.json');
    fs.writeFileSync(data, JSON.stringify(asksData()));
    assert.equal(build.main(['--data', data, '--out-dir', path.join(dir, 'new')]), 0);
    const plan = JSON.parse(fs.readFileSync(path.join(dir, 'new', 'plan.json'), 'utf8'));
    assert.equal(plan.asks.committed, 6);
    assert.equal(plan.asks.missingTickets[0].ask, 'Projects-aware DPE/APE');
    assert.equal(plan.preRead.sendBy, '2026-11-03');
    const plain = path.join(dir, 'plain.json');
    fs.writeFileSync(plain, JSON.stringify(example()));
    assert.equal(build.main(['--data', plain, '--out-dir', path.join(dir, 'plain')]), 0);
    const without = JSON.parse(fs.readFileSync(path.join(dir, 'plain', 'plan.json'), 'utf8'));
    assert.equal(without.asks, null);
    const model = built(asksData());
    const snap = path.join(dir, 'deck.json');
    fs.writeFileSync(snap, JSON.stringify(snapshotOf(model, 'rev-3')));
    assert.equal(
      build.main(['--data', data, '--deck', snap, '--out-dir', path.join(dir, 'up')]),
      0
    );
    const up = JSON.parse(fs.readFileSync(path.join(dir, 'up', 'plan.json'), 'utf8'));
    assert.equal(up.asks.committed, 6);
  } finally {
    console.log = log;
  }
});

test('an overdue ask reads Overdue whatever its verdict, but a delivered one does not', () => {
  const data = asksData();
  data.asks.items[0] = { ...data.asks.items[0], overdue: true };
  data.asks.items[1] = { ...data.asks.items[1], overdue: true };
  const deck = build.buildDeck(data);
  const reqs = requests(deck, 'asks table');
  const rows = [1, 2, 3, 4, 5, 6].map((n) => insertedText(reqs, 'ak_tb', n));
  const row = (ask) => rows.find((r) => r.includes(ask));
  assert.equal(row('Solution creation for NextGen Carbon').at(-1), 'Overdue');
  assert.equal(row('Script IAM scopes').at(-1), 'Delivered');
  const overdueAt = rows.findIndex((r) => r.includes('Solution creation for NextGen Carbon')) + 1;
  const needBy = reqs.find(
    (r) =>
      r.updateTextStyle?.cellLocation?.rowIndex === overdueAt &&
      r.updateTextStyle.cellLocation.columnIndex === 2
  ).updateTextStyle.style;
  assert.equal(needBy.foregroundColor.opaqueColor.themeColor, 'ACCENT5');
  assert.equal(needBy.bold, true);
  assert.equal(deck.asks.byStatus.Overdue, 1);
  assert.equal(deck.asks.byStatus.Delivered, 1);
  const attention = deck.asks.needAttention.map((a) => [a.ask, a.overdue]);
  assert.deepEqual(attention[0], ['Solution creation for NextGen Carbon', true]);
  assert.ok(!attention.some(([ask]) => ask === 'Script IAM scopes'));
});

test('a done ticket or a missing one is never Overdue, even with the flag set', () => {
  const data = asksData();
  data.asks.items[1] = { ...data.asks.items[1], verdict: 'unknown', overdue: true };
  data.asks.items[3] = { ...data.asks.items[3], need_by: '2026-10-01', overdue: true };
  const deck = build.buildDeck(data);
  const reqs = requests(deck, 'asks table');
  const rows = [1, 2, 3, 4, 5, 6].map((n) => insertedText(reqs, 'ak_tb', n));
  const at = (ask) => rows.findIndex((r) => r.includes(ask));
  assert.equal(rows[at('Script IAM scopes')].at(-1), 'Delivered');
  assert.equal(rows[at('Projects-aware DPE/APE')].at(-1), 'Ticket missing');
  const needBy = (ask) =>
    reqs.find(
      (r) =>
        r.updateTextStyle?.cellLocation?.rowIndex === at(ask) + 1 &&
        r.updateTextStyle.cellLocation.columnIndex === 2
    ).updateTextStyle.style;
  assert.equal(needBy('Projects-aware DPE/APE').foregroundColor.opaqueColor.themeColor, 'DARK2');
  assert.equal(needBy('Script IAM scopes').bold, false);
  const attention = deck.asks.needAttention.map((a) => a.ask);
  assert.ok(!attention.includes('Script IAM scopes'));
  assert.ok(!attention.includes('Projects-aware DPE/APE'));
});

test('a delivered-late ask the cone left in forecast state shows its done day', () => {
  const data = asksData();
  data.asks.items[4] = {
    ...data.asks.items[4],
    verdict: 'delivered_late',
    delivered_on: '2027-04-02',
  };
  const deck = build.buildDeck(data);
  const reqs = requests(deck, 'asks table');
  const rows = [1, 2, 3, 4, 5, 6].map((n) => insertedText(reqs, 'ak_tb', n));
  const late = rows.find((r) => r.includes('Enhanced MCP integration'));
  assert.ok(late.includes(`Done ${build.formatDate('2027-04-02', 'day')}`), late.join(' | '));
  assert.equal(late.at(-1), 'Delivered late');
});

test('an overdue ask reads Overdue in red, ranks with the asks out of reach, and is in the plan', () => {
  const data = asksData();
  data.asks.items[0] = {
    ...data.asks.items[0],
    state: 'no_children',
    verdict: 'at_risk',
    beyond_cone: true,
    overdue: true,
  };
  const deck = build.buildDeck(data);
  const reqs = requests(deck, 'asks table');
  const rows = [1, 2, 3, 4, 5, 6].map((n) => insertedText(reqs, 'ak_tb', n));
  assert.deepEqual(rows[0].at(-1), 'Overdue');
  assert.equal(rows[0][1], 'Solution creation for NextGen Carbon');
  const style = reqs.find(
    (r) =>
      r.updateTextStyle?.cellLocation?.rowIndex === 1 &&
      r.updateTextStyle.cellLocation.columnIndex === 4
  ).updateTextStyle.style;
  assert.equal(style.foregroundColor.opaqueColor.themeColor, 'ACCENT5');
  assert.equal(deck.asks.needAttention[0].overdue, true);
  assert.deepEqual(deck.asks.needAttention.map((a) => a.ask).slice(0, 2), [
    'Solution creation for NextGen Carbon',
    'Left-nav nesting for Carbon',
  ]);
  const flag = asksData();
  flag.asks.items[0].overdue = 'yes';
  assert.match(errorsFor(flag), /asks\.items\[0\]\.overdue: expected true or false/);
});

function reviewJsonDoc() {
  return fs.readFileSync(path.join(__dirname, '..', 'references', 'review_json.md'), 'utf8');
}

test('the asks status list in review_json.md matches every status the slide can show', () => {
  const sentence = reviewJsonDoc().match(/and the status as (.+?)\. Each `not_committed/);
  assert.ok(sentence, 'review_json.md has no "the status as ..." list for asks');
  const documented = sentence[1].split(/, or |, /);
  const base = asksData().asks.items[0];
  const forecast = { earliest: '2026-11-01', average: '2026-11-10', latest: '2026-11-15' };
  const cases = [
    { ...base, state: 'no_ticket', ticket: '', verdict: 'unknown' },
    { ...base, state: 'not_found', ticket: '', verdict: 'unknown' },
    { ...base, state: 'delivered', verdict: 'delivered_late', delivered_on: '2026-11-25' },
    { ...base, state: 'forecast', verdict: 'on_track', forecast },
    { ...base, state: 'forecast', verdict: 'at_risk', forecast },
    { ...base, state: 'forecast', verdict: 'at_risk', forecast, needs_optimistic: true },
    { ...base, state: 'forecast', verdict: 'at_risk', forecast, beyond_cone: true },
    { ...base, state: 'forecast', verdict: 'at_risk', forecast, overdue: true },
    { ...base, state: 'delivered', verdict: 'delivered', delivered_on: '2026-11-10' },
    { ...base, state: 'no_children', verdict: 'unknown' },
    { ...base, state: 'no_history', verdict: 'unknown' },
    { ...base, state: 'not_epic', verdict: 'unknown' },
    { ...base, state: 'forecast', need_by: '', verdict: '' },
  ];
  const labels = cases.map((item) => {
    const data = asksData();
    data.asks.items = [item];
    return insertedText(requests(build.buildDeck(data), 'asks table'), 'ak_tb', 1).at(-1);
  });
  assert.equal(new Set(labels).size, cases.length, `each case shows its own label: ${labels}`);
  const sorted = (list) => [...new Set(list)].sort();
  assert.deepEqual(sorted(labels), sorted(build.ASK_STATUS_LABELS), 'a case per askStatus label');
  assert.deepEqual(sorted(documented), sorted(labels), 'review_json.md lists each label once');
  assert.equal(documented.length, labels.length, 'review_json.md lists each label once');
});

test('askStatus takes every label from an ASK_STATUS entry, so ASK_STATUS_LABELS stays the whole list', () => {
  const source = fs.readFileSync(
    path.join(__dirname, '..', 'scripts', 'build_requests.js'),
    'utf8'
  );
  const start = source.indexOf('function askStatus(it) {');
  const end = source.indexOf('function askForecast(', start);
  assert.ok(start > 0 && end > start, 'askStatus is no longer found in build_requests.js');
  const body = source.slice(start, end);
  const returns = body.match(/return \[[^\n]*\];/g) || [];
  assert.ok(returns.length > 0, 'askStatus has no return [label, colour]');
  for (const line of returns) {
    const label = line.slice('return ['.length).replace(/, '[A-Z0-9]+'\];$/, '');
    assert.match(
      label,
      /^(ASK_STATUS\.\w+|parseDate\(it\.need_by\) \? ASK_STATUS\.\w+ : ASK_STATUS\.\w+)$/,
      `askStatus returns a label that is not an ASK_STATUS entry: ${line}`
    );
  }
  const literals = body.match(/'[^'\n]*'|"[^"\n]*"/g) || [];
  for (const label of build.ASK_STATUS_LABELS) {
    assert.ok(!literals.includes(`'${label}'`), `askStatus holds the bare label '${label}'`);
  }
  const used = new Set(body.match(/ASK_STATUS\.\w+/g));
  assert.equal(used.size, build.ASK_STATUS_LABELS.length, 'every ASK_STATUS entry is used once');
});

test('an L1 with no vision, leads, or tagline prints the placeholders review_json.md names', () => {
  const doc = reviewJsonDoc();
  const vision = doc.match(/`vision` \(≤ \d+; empty prints "([^"]+)"\)/);
  const leads = doc.match(/`tpm` \(each ≤ \d+; empty prints `([^`]+)`\)/);
  const tagline = doc.match(/`tagline` \(≤ \d+; `""` leaves it blank\)/);
  assert.ok(vision && leads && tagline, 'review_json.md no longer names the L1 placeholders');
  const data = example();
  Object.assign(data.initiatives[0], {
    vision: '',
    pm: '',
    eng: '',
    uxd: '',
    tpm: '',
    tagline: '',
  });
  const tokens = tokenValues(data);
  assert.equal(tokens.on('l1_01_pg', 'L1_VISION'), vision[1]);
  for (const token of ['L1_PM', 'L1_ENG', 'L1_UXD', 'L1_TPM']) {
    assert.equal(tokens.on('l1_01_pg', token), leads[1], token);
  }
  assert.equal(tokens.on('l1_01_pg', 'L1_TAGLINE'), '');
});
