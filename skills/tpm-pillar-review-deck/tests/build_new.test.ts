import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { buildDeck } from '../scripts/build_new.ts';
import { buildUpdate } from '../scripts/build_update.ts';
import {
  type BoardCall,
  DECK_TOKENS,
  KT_TOKENS,
  L1_TOKENS,
  MAX_CAPS,
  type Review,
  type TextTarget,
} from '../scripts/review_schema.ts';
import { cardLines, gateStyle } from '../scripts/text_utils.ts';
import {
  allRequests,
  appendixListLineCounts,
  at,
  bodies,
  columnWidths,
  errorsFor,
  example,
  insertedText,
  manyCaps,
  must,
  requests,
  SKILL,
  styleAt,
  themeColor,
} from './build_fixtures.ts';
import {
  borderWeights,
  built,
  findShape,
  findTable,
  snapshotOf,
  tokenRequests,
  tokenValues,
  update,
} from './deck_model.ts';

test('example review builds a deck titled by pillar and date', () => {
  const deck = buildDeck(example());
  assert.equal(deck.title, 'Sustainability Pillar Review 11-4-26');
  assert.equal(deck.slides.length, 16);
  assert.deepEqual(
    deck.slides.slice(-3).map((s) => s.objectId),
    ['l1_01_pg', 'l1_02_pg', 'l1_03_pg']
  );
});

test('a shared L2 is listed on its pillar slide and the other-pillar slide', () => {
  const reqs = requests(buildDeck(example()), 'appendix L2 lists');
  const text = (id: string) => insertedText({ reqs, objectId: id }).join('');
  assert.match(text('l1_01_fc'), /CSRD report builder/);
  assert.match(text('l1_03_fc'), /CSRD report builder/);
  assert.match(text('l1_03_fc'), /Accessibility paydown/);
  assert.doesNotMatch(text('l1_03_fc'), /ISSB disclosures/);
});

test('structure batch adds rows, duplicates one slide per L1 in order, then drops the prototype', () => {
  const data = example();
  data.milestones.push({ ...at(data.milestones, 0), key: 'TPMO-1199' });
  const reqs = requests(buildDeck(data), 'structure: table rows and appendix slides');
  const inserts = bodies(reqs, 'insertTableRows');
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
  const l1Dups = bodies(reqs, 'duplicateObject').filter((r) => r.objectId === 's13_pg');
  const dups = l1Dups.map((r) => r.objectIds['s13_pg']);
  assert.deepEqual(dups, ['l1_03_pg', 'l1_02_pg', 'l1_01_pg']);
  const deletes = reqs.slice(reqs.findIndex((r) => r.deleteObject));
  assert.deepEqual(
    deletes.map((r) => must(r.deleteObject, 'deleteObject').objectId),
    ['s13_pg', 's03_nt', 's04_nt', 's10_nt', 'dm_nt', 's11_nt', 'bd_nt', 'sl_nt'].concat([
      'l1_01_src',
      'l1_02_src',
      'l1_03_src',
    ])
  );
  const ids = at(l1Dups, 0).objectIds;
  assert.equal(ids['s13_fc'], 'l1_03_fc');
  assert.equal(ids['s13_ac'], 'l1_03_ac');
  assert.equal(Object.keys(ids).length, 19);
});

test('the product review slide is copied before its table grows, and borders go in the last batch', () => {
  const data = example();
  data.product_reviews.push({ ...at(data.product_reviews, 0) }, { ...at(data.product_reviews, 0) });
  const deck = buildDeck(data);
  const reqs = requests(deck, 'structure: table rows and appendix slides');
  const copies = reqs
    .map((r, i) => (r.duplicateObject?.objectId === 's10_pg' ? i : -1))
    .filter((i) => i >= 0);
  const grow = reqs.findIndex((r) => r.insertTableRows?.tableObjectId === 's10_tb');
  assert.equal(copies.length, 2);
  assert.ok(grow > Math.max(...copies), 'bd_pg and sl_pg must copy the one-row s10_tb');
  const last = must(deck.batches.at(-1), 'last batch');
  assert.equal(last.label, 'row groups');
  assert.ok(last.requests.length > 0);
  assert.ok(last.requests.every((r) => r.updateTableBorderProperties));
  const earlier = deck.batches.slice(0, -1).flatMap((b) => b.requests);
  assert.ok(!earlier.some((r) => r.updateTableBorderProperties));
});

test('the shorter-text swaps match the template strings in references/template_contract.md', () => {
  const contract = readFileSync(join(SKILL, 'references', 'template_contract.md'), 'utf8');
  const section = contract.slice(contract.indexOf('## Shorter slide text'));
  const rows = section
    .split('\n')
    .filter((line) => /^\| `[a-z0-9_]+_pg`/.test(line))
    .map((line) => line.split(' | ').map((part) => part.replace(/^\| /, '').replace(/ \|$/, '')));
  const swaps = bodies(requests(buildDeck(example()), 'shorter slide text'), 'replaceAllText').map(
    (r) => ({
      page: at(r.pageObjectIds, 0),
      from: r.containsText.text,
      to: r.replaceText,
    })
  );
  const titles = rows.filter(([page]) => /^`(s03|s04|s10|dm|s11)_pg`$/.test(page ?? ''));
  assert.equal(titles.length, 5);
  for (const [page, template, short] of titles) {
    const id = (page ?? '').replaceAll('`', '');
    assert.ok(
      swaps.some((s) => s.page === id && s.from === template && s.to === short),
      `${id}: no swap of "${template}" to "${short}"`
    );
  }
  const keyTopics = must(
    rows.find(([page]) => (page ?? '').startsWith('`kt1_pg`')),
    'kt1_pg row'
  );
  const codes = (text: string): string[] => [...text.matchAll(/`([^`]+)`/g)].map((m) => m[1] ?? '');
  const from = codes(keyTopics[1] ?? '');
  const to = (keyTopics[2] ?? '')
    .split(', ')
    .map((part) => (part === 'removed' ? '' : (codes(part)[0] ?? '')));
  for (const page of ['kt1_pg', 'kt2_pg', 'kt3_pg']) {
    assert.deepEqual(
      swaps.filter((s) => s.page === page).map((s) => [s.from, s.to]),
      from.map((text, i) => [text, to[i]])
    );
  }
});

test('every template token is replaced, with per-slide tokens scoped to their page', () => {
  const reqs = tokenRequests(example());
  const tokens = new Set(reqs.map((r) => r.containsText.text.slice(2, -2)));
  assert.deepEqual([...tokens].sort(), [...DECK_TOKENS, ...KT_TOKENS, ...L1_TOKENS].sort());
  for (const r of reqs) {
    const token = r.containsText.text.slice(2, -2);
    assert.equal(Boolean(r.pageObjectIds), !DECK_TOKENS.some((t) => t === token), token);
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
  const appendix = must(reqs.find((r) => r.containsText.text === '{{APPENDIX_SLIDES}}'));
  assert.equal(appendix.replaceText, '13–16', 'the board and key effort slides move it down two');
});

test('without key topics, every key topic slide gets the bracketed prompts', () => {
  const none: Review = example();
  delete none.key_topics;
  const empty = { ...example(), key_topics: [] };
  for (const data of [none, empty]) {
    const { on, list } = tokenValues(data);
    for (const n of [1, 2, 3]) {
      assert.equal(on(`kt${n}_pg`, 'KT_TITLE'), `[Key topic ${n}]`);
      for (const token of KT_TOKENS) assert.match(on(`kt${n}_pg`, token), /^\[.*\]$/, token);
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
    for (const token of KT_TOKENS) assert.match(on(`kt${n}_pg`, token), /^\[.*\]$/, token);
  }
  assert.equal(list, 'ISSB disclosures EAP needs a data partner');
});

test('key topic titles fill the agenda in order, and the plan lists each topic with its source', () => {
  const data = example();
  data.key_topics.push({ ...at(data.key_topics, 0), title: 'Second topic', options: 'A, then B' });
  const deck = buildDeck(data);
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
  assert.match(at(deck.keyTopics, 0).source, /Initiative Review transcript/);
});

test('key topics are checked for count, required fields, and fit', () => {
  const data = example();
  const topic = at(data.key_topics, 0);
  Object.assign(data, {
    key_topics: [
      { ...topic, title: 'x'.repeat(49) },
      { ...topic, source: '' },
      { ...topic, context: 'word '.repeat(120) },
      { ...topic, ask: 7 },
    ],
  });
  const errors = errorsFor(data);
  assert.match(errors, /key_topics: at most 3 key topic slides/);
  assert.match(errors, /key_topics\[0\]\.title: longer than 48 characters/);
  assert.match(errors, /key_topics\[1\]\.source: required/);
  assert.match(errors, /key_topics\[2\]\.context: about 9 lines of 40 characters fit/);
  assert.match(errors, /key_topics\[2\]\.context: a point runs past 2 lines/);
  assert.match(errors, /key_topics\[3\]\.ask: must be a string/);
  Object.assign(data, { key_topics: 'not a list' });
  assert.match(errorsFor(data), /key_topics: expected a list/);
});

test('the board roadmap check copies the product review slide and lands after the milestones', () => {
  const deck = buildDeck(example());
  assert.deepEqual(
    deck.slides.slice(0, 6).map((s) => s.objectId),
    ['s01_pg', 's02_pg', 's03_pg', 'bd_pg', 'sl_pg', 's04_pg']
  );
  const structure = requests(deck, 'structure: table rows and appendix slides');
  const copy = must(at(structure, 0).duplicateObject, 'duplicateObject');
  assert.equal(copy.objectId, 's10_pg');
  assert.equal(copy.objectIds['s10_tb'], 'bd_tb');
  assert.deepEqual(structure[1], {
    updateSlidesPosition: { slideObjectIds: ['bd_pg'], insertionIndex: 3 },
  });
  const firstProductRowInsert = structure.findIndex(
    (r) => r.insertTableRows?.tableObjectId === 's10_tb'
  );
  assert.ok(firstProductRowInsert === -1 || firstProductRowInsert > 0, 'copy before rows go in');
  const reqs = requests(deck, 'board roadmap table');
  const widths = columnWidths(reqs);
  assert.equal(widths.length, 5);
  const total = widths.reduce((n, w) => n + w, 0);
  assert.equal(total, 8046720, 'the copied table keeps its overall width');
  assert.deepEqual(insertedText({ reqs, objectId: 'bd_tb', row: 0 }), [
    'Initiative/Use Case (L1)',
    'Current representation',
    'Status',
    'Action',
  ]);
  const clear = reqs.findIndex(
    (r) =>
      r.deleteText?.objectId === 'bd_tb' &&
      r.deleteText.cellLocation?.rowIndex === 0 &&
      r.deleteText.cellLocation.columnIndex === 2
  );
  const merge = reqs.findIndex((r) => r.mergeTableCells);
  assert.ok(clear >= 0 && merge > clear, 'the covered header cell is emptied before the merge');
  assert.deepEqual(must(at(reqs, merge).mergeTableCells).tableRange, {
    location: { rowIndex: 0, columnIndex: 1 },
    rowSpan: 1,
    columnSpan: 2,
  });
  assert.equal(insertedText({ reqs, objectId: 'bd_tb', row: 1 })[0], 'Regulatory reporting');
  const [item, said, now, call] = insertedText({ reqs, objectId: 'bd_tb', row: 2 });
  assert.equal(item, 'ISSB disclosures', 'no Jira key, and the solution prints once');
  assert.equal(said, 'EAP · Jan\nOn Track');
  assert.equal(now, 'Needs a data license by Dec 1');
  assert.equal(call, 'Redirect\nShow At Risk', 'the next board line sits under the call');
  assert.equal(themeColor(styleAt({ reqs, row: 2, col: 4 }).style), 'ACCENT2');
  const text = requests(deck, 'shorter slide text')
    .map((r) => must(r.replaceAllText, 'replaceAllText'))
    .filter((r) => r.pageObjectIds?.includes('bd_pg'));
  assert.ok(text.some((r) => r.replaceText === 'Board Roadmap Check'));
  assert.ok(text.some((r) => /Oct BoD update/.test(r.replaceText)));
});

test('without board or key effort blocks there is no copy slide and the agenda keeps seven rows', () => {
  const data: Review = example();
  delete data.board;
  delete data.solutions;
  const deck = buildDeck(data);
  assert.ok(!deck.slides.some((s) => s.objectId === 'bd_pg'));
  assert.ok(!deck.batches.some((b) => b.label === 'board roadmap table'));
  const agenda = requests(deck, 'agenda');
  const rows = new Set(
    bodies(agenda, 'insertText').map((r) => must(r.cellLocation, 'cellLocation').rowIndex)
  );
  assert.deepEqual(
    [...rows].sort((a, b) => a - b),
    [1, 2, 3, 4, 5, 6, 7]
  );
  const appendix = insertedText({ reqs: agenda, objectId: 's02_tb', row: 7 });
  assert.deepEqual(appendix, ['7', 'Appendix: L1/L2 hierarchy', 'Reference', '11–14']);
});

test('the agenda is rewritten from the slide list, with short names and slide numbers', () => {
  const agenda = requests(buildDeck(example()), 'agenda');
  const row = (n: number) => insertedText({ reqs: agenda, objectId: 's02_tb', row: n });
  assert.deepEqual(row(1), ['1', 'Shipped since last review', '~10 min', '3']);
  assert.deepEqual(row(2), ['2', 'Board roadmap and key efforts', '~10 min', '4–5']);
  assert.deepEqual(row(3), ['3', "Last review's actions", '~5 min', '6']);
  assert.deepEqual(row(4), ['4', 'Key topics (1)', '~30 min', '7–9']);
  assert.deepEqual(row(8), ['8', 'Appendix: L1/L2 hierarchy', 'Reference', '13–16']);
  const boardOnly: Review = example();
  delete boardOnly.solutions;
  const only = requests(buildDeck(boardOnly), 'agenda');
  assert.deepEqual(insertedText({ reqs: only, objectId: 's02_tb', row: 2 }), [
    '2',
    'Board roadmap check',
    '~10 min',
    '4',
  ]);
  const solutionsOnly: Review = example();
  delete solutionsOnly.board;
  const sol = requests(buildDeck(solutionsOnly), 'agenda');
  assert.deepEqual(insertedText({ reqs: sol, objectId: 's02_tb', row: 2 }), [
    '2',
    'Key efforts by solution',
    '~5 min',
    '4',
  ]);
  const cleared = bodies(agenda, 'deleteText').map((r) => r.cellLocation?.rowIndex);
  assert.ok(!cleared.includes(8), 'the inserted row is empty and is not cleared');
});

test('long template titles are swapped for short ones, page by page, before the tokens', () => {
  const deck = buildDeck(example());
  const labels = deck.batches.map((b) => b.label);
  assert.ok(labels.indexOf('shorter slide text') < labels.indexOf('tokens on every slide'));
  const swaps = requests(deck, 'shorter slide text').map((r) => must(r.replaceAllText));
  for (const r of swaps) assert.equal(r.pageObjectIds?.length, 1, r.containsText.text);
  const to = (from: string) =>
    must(
      swaps.find((r) => r.containsText.text === from),
      from
    ).replaceText;
  assert.equal(to('Milestones Achieved since Previous Review'), 'Shipped Since Last Review');
  assert.equal(to('Demo Candidates for All P&T Product Reveals'), 'Demo Candidates');
  assert.equal(to('  |  {{L1_KEY}}'), '');
  assert.ok(!swaps.some((r) => r.containsText.text.startsWith('Section 1')));
  const keyTopicSuffix = swaps.filter((r) => r.containsText.text === '  Pillar key topic');
  assert.equal(keyTopicSuffix.length, 3);
});

test('Move up and Hold calls are bold green and bold red', () => {
  const calls: [BoardCall, string][] = [
    ['Move up', 'ACCENT1'],
    ['Hold', 'ACCENT5'],
  ];
  for (const [call, color] of calls) {
    const data = example();
    at(data.board.items, 1).call = call;
    assert.equal(errorsFor(data), '');
    const reqs = requests(buildDeck(data), 'board roadmap table');
    assert.equal(insertedText({ reqs, objectId: 'bd_tb', row: 2 })[3], `${call}\nShow At Risk`);
    const style = styleAt({ reqs, row: 2, col: 4 }).style;
    assert.equal(themeColor(style), color, call);
    assert.equal(style.bold, true);
  }
});

test('key efforts by solution: grouped rows, status colors, and wider gaps between solutions', () => {
  const data = example();
  at(data.groups, 0).l2s.push('TPMO-1105');
  data.solutions.splice(1, 0, {
    solution: 'Regulatory reporting',
    effort: 'Taxonomy refresh',
    l2s: ['TPMO-1105'],
    health: 'not_in_delivery',
    now: 'Waiting on the 2027 taxonomy',
    next: 'Start Q1',
  });
  const deck = buildDeck(data);
  const reqs = requests(deck, 'key efforts table');
  assert.deepEqual(insertedText({ reqs, objectId: 'sl_tb', row: 0 }), [
    'Initiative/Use Case (L1)',
    'Capability (L2)',
    'Status',
    'Now',
    'Next',
  ]);
  assert.deepEqual(insertedText({ reqs, objectId: 'sl_tb', row: 1 }), [
    'Regulatory reporting',
    'Double materiality rework',
    'Delayed',
    'Sizing under way',
    'Estimate Nov 18',
  ]);
  assert.deepEqual(insertedText({ reqs, objectId: 'sl_tb', row: 2 }), [
    'Taxonomy refresh',
    'Not started',
    'Waiting on the 2027 taxonomy',
    'Start Q1',
  ]);
  assert.equal(insertedText({ reqs, objectId: 'sl_tb', row: 3 })[0], 'Carbon accounting');
  const cleared = bodies(reqs, 'deleteText').map((r) => must(r.cellLocation, 'cellLocation'));
  assert.ok(
    cleared.every((c) => c.rowIndex <= 1),
    'only the copied row is cleared'
  );
  assert.equal(themeColor(styleAt({ reqs, row: 1, col: 2 }).style), 'ACCENT5');
  const widths = columnWidths(reqs);
  const board = columnWidths(requests(deck, 'board roadmap table'));
  assert.deepEqual(widths, board, 'the two slides share column widths');
  assert.equal(
    widths.reduce((n, w) => n + w, 0),
    8046720
  );
  const borders = requests(deck, 'row groups')
    .map((r) => must(r.updateTableBorderProperties, 'updateTableBorderProperties'))
    .filter((r) => r.objectId === 'sl_tb')
    .map((r) => [r.tableRange.location.rowIndex, r.tableBorderProperties.weight.magnitude]);
  assert.deepEqual(borders, [
    [2, 19050],
    [3, 57150],
  ]);
  const text = requests(deck, 'shorter slide text')
    .map((r) => must(r.replaceAllText, 'replaceAllText'))
    .filter((r) => r.pageObjectIds?.includes('sl_pg'));
  assert.ok(text.some((r) => r.replaceText === 'Key Efforts by Solution'));
});

test('key efforts are checked for count, grouping, health, and Jira keys in the text', () => {
  const data = example();
  data.solutions.push({ ...at(data.solutions, 0), effort: 'TPMO-1105 rework', l2s: [] });
  data.solutions.push(...Array.from({ length: 6 }, () => ({ ...at(data.solutions, 1) })));
  Object.assign(at(data.solutions, 1), { health: 'green' });
  const errors = errorsFor(data);
  assert.match(errors, /solutions: at most 8 rows fit/);
  assert.match(errors, /solutions\[1\]\.health: one of on_track/);
  assert.match(errors, /solutions\[2\]\.l2s: expected the Jira keys/);
  assert.match(errors, /solutions\[2\]\.effort: no Jira keys on the slide/);
  const overlap = example();
  at(overlap.solutions, 0).l2s = ['TPMO-1103'];
  assert.match(errorsFor(overlap), /solutions\[0\]\.l2s: TPMO-1103 is on the board slide already/);
});

test('key efforts run from at risk to on track to not started, use cases kept together', () => {
  const data = example();
  data.groups.push({ name: 'Platform', l2s: ['TPMO-1201', 'TPMO-1202'] });
  data.solutions = [
    { ...at(data.solutions, 1), effort: 'Supplier intake', health: 'not_in_delivery' },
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
    { ...at(data.solutions, 0), health: 'on_track' },
  ];
  assert.equal(errorsFor(data), '');
  const reqs = requests(buildDeck(data), 'key efforts table');
  const rows = [1, 2, 3, 4].map((r) => insertedText({ reqs, objectId: 'sl_tb', row: r }));
  assert.deepEqual(
    rows.map((r) => r.slice(0, 3)),
    [
      ['Platform', 'Key rotation', 'At risk'],
      ['Ingestion', 'On track', 'Live in staging'],
      ['Regulatory reporting', 'Double materiality rework', 'On track'],
      ['Carbon accounting', 'Supplier intake', 'Not started'],
    ]
  );
  assert.equal(at(rows, 1).length, 3, 'an empty Next leaves its cell empty');
  const borders = borderWeights(requests(buildDeck(data), 'row groups'), 'sl_tb');
  assert.deepEqual(borders, [19050, 57150, 57150]);
});

test('groups hold every key once and set one row order for both slides', () => {
  assert.deepEqual(buildDeck(example()).groups, [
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
  at(data.groups, 1).l2s.push('TPMO-1101');
  data.groups.push({ name: 'TPMO-9 work', l2s: [] });
  at(data.solutions, 0).solution = 'Carbon accounting';
  at(data.solutions, 1).solution = 'Regulatory reporting';
  at(data.board.items, 1).solution = 'Disclosures';
  const errors = errorsFor(data);
  assert.match(errors, /groups\[1\]\.l2s: TPMO-1101 is in another group too/);
  assert.match(errors, /groups\[2\]\.name: no Jira keys on the slide/);
  assert.match(errors, /groups\[2\]\.l2s: expected the Jira keys/);
  assert.match(errors, /board\.items\[1\]\.solution: expected the name of a group/);
  assert.match(errors, /solutions\[0\]: TPMO-1104 is in group Regulatory reporting/);
  assert.doesNotMatch(errors, /solutions\[1\]\.solution/);
  const wide = example();
  at(wide.board.items, 0).l2s = ['TPMO-1106'];
  at(wide.groups, 0).l2s.push('TPMO-1106');
  at(wide.groups, 1).l2s.pop();
  assert.equal(errorsFor(wide), '');
  assert.deepEqual(at(buildDeck(wide).groups, 1).notShown, []);
  at(wide.solutions, 0).l2s = ['TPMO-1106'];
  assert.match(errorsFor(wide), /TPMO-1106 is on the board slide already/);
  const notes = buildUpdate({
    input: example(),
    snapshot: snapshotOf(built(example())),
    options: { only: ['notes'] },
  });
  assert.deepEqual(notes.changes, []);
  const model = built(example());
  assert.match(
    findShape(model, 'sl_pg_sn').text,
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
  const reqs = requests(buildDeck(data), 'board roadmap table');
  const said = reqs.filter((r) => {
    const target = r.insertText ?? r.deleteText;
    return target?.cellLocation?.rowIndex === 3 && target.cellLocation.columnIndex === 2;
  });
  assert.deepEqual(said, [], 'an inserted, empty cell gets no requests');
  at(data.board.items, 2).call = 'Redirect';
  assert.match(errorsFor(data), /board\.items\[2\]\.said: required/);
  const keyed = example();
  at(keyed.key_topics, 0).related = 'TPMO-1103 ISSB disclosures';
  assert.match(errorsFor(keyed), /key_topics\[0\]\.related: name the solution or launch/);
});

test('board items are checked for count, calls, status, and length', () => {
  const data = example();
  const item = at(data.board.items, 0);
  Object.assign(data.board, {
    items: [
      { ...item, call: 'Maybe' },
      { ...item, status: 'Green' },
      { ...item, now: 'x'.repeat(37), next: 'TPMO-1 slips' },
      { ...item, key: 'not-a-key', solution: 'Carbon accounting' },
      item,
      item,
      item,
      item,
    ],
  });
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
  assert.equal(cardLines('short'), 1);
  assert.equal(cardLines('x'.repeat(40)), 1);
  assert.equal(cardLines('x'.repeat(41)), 2);
  // Slides wraps at spaces: 20 four-letter words (99 characters) need three 40-character lines.
  assert.equal(cardLines(Array.from({ length: 20 }, () => 'word').join(' ')), 3);
  assert.equal(cardLines(`${'a'.repeat(39)} bb`), 2, 'a word that does not fit moves down');
  assert.equal(cardLines('• one\n• two\n\n• three'), 4);
});

test('a milestone without evidence shows only its remarks; the notes say what is owed', () => {
  const reqs = requests(buildDeck(example()), 'milestones table');
  const [withData, pending] = [1, 2].map((row) =>
    must(
      bodies(reqs, 'insertText').find(
        (r) => r.cellLocation?.rowIndex === row && r.cellLocation.columnIndex === 4
      ),
      `row ${row} remarks`
    )
  );
  assert.match(must(withData).text, /42 tenants/);
  assert.doesNotMatch(must(pending).text, /pending|\n/);
  assert.ok(!bodies(reqs, 'updateTextStyle').some((r) => themeColor(r.style) === 'ACCENT2'));
  const notes = findShape(built(example()), 's03_pg_sn').text;
  assert.match(notes, /\nNo data or customer feedback yet: Supplier emissions intake\.\n/);
});

test('only the template row is cleared; inserted rows are written into empty cells', () => {
  const reqs = requests(buildDeck(example()), 'milestones table');
  const cleared = bodies(reqs, 'deleteText').map((r) => must(r.cellLocation).rowIndex);
  assert.deepEqual(cleared, [0, 0, 0, 0, 1, 1, 1, 1]);
  assert.equal(insertedText({ reqs, objectId: 's03_tb', row: 2 }).length, 5);
});

test('the milestones table leads with the use case, grouped like the board and key efforts', () => {
  const data = example();
  data.milestones.push({
    ...at(data.milestones, 0),
    l2: 'Taxonomy pack',
    key: 'TPMO-1104',
    date: '2026-10-30',
  });
  data.milestones.push({
    ...at(data.milestones, 1),
    l2: 'Partner feed',
    key: 'TPMO-1999',
    solution: 'Partners',
  });
  const deck = buildDeck(data);
  const structure = requests(deck, 'structure: table rows and appendix slides');
  assert.ok(structure.some((r) => r.insertTableColumns?.tableObjectId === 's03_tb'));
  const reqs = requests(deck, 'milestones table');
  assert.deepEqual(insertedText({ reqs, objectId: 's03_tb', row: 0 }), [
    'Initiative/Use Case (L1)',
    'Capability (L2)',
    'Stage gate',
    'Date',
    'Remarks + Data/Metrics + Feedback',
  ]);
  assert.deepEqual(
    [1, 2, 3, 4].map((r) => insertedText({ reqs, objectId: 's03_tb', row: r }).slice(0, 2)),
    [
      ['Regulatory reporting', 'Taxonomy pack'],
      ['CSRD report builder', 'GA'],
      ['Carbon accounting', 'Supplier emissions intake'],
      ['Partners', 'Partner feed'],
    ]
  );
  const widths = columnWidths(reqs);
  assert.equal(
    widths.reduce((n, w) => n + w, 0),
    8046720
  );
  assert.equal(widths[0], 1463040, 'the use case column matches the board and key efforts');
  assert.deepEqual(borderWeights(requests(deck, 'row groups'), 's03_tb'), [19050, 57150, 57150]);
});

test('an update adds the use case column to a deck built without it', () => {
  const model = built(example());
  const milestones = findTable(model, 's03_tb');
  milestones.rows = milestones.rows.map((r) => r.slice(1));
  milestones.widths = milestones.widths.slice(1);
  const plan = update({ model, data: example() });
  assert.ok(plan.changes.some((c) => c.ref === 's03_tb:column'));
  assert.ok(at(plan.batches, 0).requests.some((r) => r.insertTableColumns));
  assert.deepEqual(findTable(model, 's03_tb').rows, findTable(built(example()), 's03_tb').rows);
  assert.deepEqual(buildUpdate({ input: example(), snapshot: snapshotOf(model) }).changes, []);
});

test('gate and status styles follow the template color map', () => {
  assert.deepEqual(gateStyle('GA'), { color: 'ACCENT1', bold: true });
  assert.deepEqual(gateStyle('Customer Zero'), { color: 'ACCENT4', bold: true });
  assert.deepEqual(gateStyle('eap'), { color: 'ACCENT4', bold: true });
  assert.deepEqual(gateStyle('Discovery'), { color: 'LIGHT2', bold: false });
  const reqs = requests(buildDeck(example()), 'previous actions table');
  const status = bodies(reqs, 'updateTextStyle')
    .filter((r) => r.cellLocation?.columnIndex === 3)
    .map((r) => themeColor(r.style));
  assert.deepEqual(status, ['ACCENT3', 'ACCENT1']);
});

test('empty tables get one "none" row instead of the template placeholder', () => {
  const data = example();
  data.milestones = [];
  data.product_reviews = [];
  const deck = buildDeck(data);
  assert.deepEqual(
    insertedText({ reqs: requests(deck, 'milestones table'), objectId: 's03_tb', row: 1 }),
    ['No stage gates reached since the previous review', '—', '—', '—']
  );
  assert.equal(
    insertedText({ reqs: requests(deck, 'product review table'), objectId: 's10_tb' })[0],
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
  at(data.initiatives, 0).capabilities = manyCaps(14, {
    firstName: 'A short name that fills column.',
  });
  const reqs = requests(buildDeck(data), 'appendix L2 lists');
  const fc = at(insertedText({ reqs, objectId: 'l1_01_fc' }), 0);
  const sc = at(insertedText({ reqs, objectId: 'l1_01_sc' }), 0);
  const lines = fc.split('\n');
  assert.equal(lines.length, MAX_CAPS);
  assert.equal(lines.at(-1), '+4 more L2s in Jira');
  assert.ok(at(lines, 0).endsWith('column.'), 'a name within the limit is not cut');
  assert.equal(sc.split('\n').length, MAX_CAPS);
});

test('an L1 with no L2s says so', () => {
  const data = example();
  at(data.initiatives, 1).capabilities = [];
  const reqs = requests(buildDeck(data), 'appendix L2 lists');
  assert.deepEqual(insertedText({ reqs, objectId: 'l1_02_fc' }), [
    'No L2 capabilities linked in Jira',
  ]);
  assert.deepEqual(insertedText({ reqs, objectId: 'l1_02_ac' }), ['—']);
});

test('appendix fc, ac, and sc stay line-aligned for empty, normal, and "+N more" lists', () => {
  const empty = example();
  at(empty.initiatives, 1).capabilities = [];
  const emptyReqs = requests(buildDeck(empty), 'appendix L2 lists');
  assert.deepEqual(appendixListLineCounts(emptyReqs, 'l1_02'), [1, 1, 1]);

  const normalReqs = requests(buildDeck(example()), 'appendix L2 lists');
  const normalCounts = appendixListLineCounts(normalReqs, 'l1_01');
  assert.equal(normalCounts[0], normalCounts[1]);
  assert.equal(normalCounts[1], normalCounts[2]);

  const many = example();
  at(many.initiatives, 0).capabilities = manyCaps(14);
  const manyReqs = requests(buildDeck(many), 'appendix L2 lists');
  assert.deepEqual(appendixListLineCounts(manyReqs, 'l1_01'), [MAX_CAPS, MAX_CAPS, MAX_CAPS]);
});

test('appendix allocation is a blank percent on each L1 and each shown L2', () => {
  const data = example();
  at(data.initiatives, 0).capabilities = manyCaps(14);
  const deck = buildDeck(data);
  const alloc = requests(deck, 'tokens on every slide')
    .map((r) => must(r.replaceAllText, 'replaceAllText'))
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
  const shown = at(insertedText({ reqs: lists, objectId: 'l1_01_ac' }), 0);
  const lines = shown.split('\n');
  assert.equal(lines.length, MAX_CAPS);
  assert.deepEqual(
    lines.slice(0, -1),
    Array.from({ length: MAX_CAPS - 1 }, () => '—%')
  );
  assert.equal(lines.at(-1), ' ');
  const ids = must(
    bodies(requests(deck, 'structure: table rows and appendix slides'), 'duplicateObject').find(
      (r) => r.objectId === 's13_pg'
    )
  ).objectIds;
  assert.equal(ids['s13_ac'], 'l1_03_ac');
  assert.equal(ids['s13_h3'], 'l1_03_h3');
  assert.equal(ids['s13_al'], 'l1_03_al');
});

test('every style range sits inside the text inserted for its target', () => {
  const data = example();
  at(data.initiatives, 0).capabilities.push({
    key: 'TPMO-1999',
    name: 'Ünïcode — “quotes” 🌍',
    status: 'Planned',
    health: 'delayed',
  });
  const lengths = new Map<string, number>();
  const keyOf = (r: TextTarget) => JSON.stringify([r.objectId, r.cellLocation ?? null]);
  for (const r of allRequests(buildDeck(data))) {
    if (r.insertText) lengths.set(keyOf(r.insertText), r.insertText.text.length);
    if (r.updateTextStyle) {
      const startIndex = must(r.updateTextStyle.textRange.startIndex, 'startIndex');
      const endIndex = must(r.updateTextStyle.textRange.endIndex, 'endIndex');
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
