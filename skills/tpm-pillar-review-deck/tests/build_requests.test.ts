import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { TestContext } from 'node:test';

import {
  hasFields,
  isArrayOf,
  isNumber,
  isRecord,
  isString,
  isUnknown,
  readJson,
} from '../../../scripts/test-json.ts';
import * as build from '../scripts/build_requests.ts';
import type {
  Ask,
  AskPlan,
  Board,
  BoardCall,
  Capability,
  DeckRequest,
  Effort,
  Group,
  KeyTopic,
  NotCommitted,
  Review,
  Snapshot,
  SnapshotCell,
  SnapshotText,
  TextTarget,
  ThemeTextStyle,
  UpdateDeck,
  UpdateOptions,
} from '../scripts/build_requests.ts';

const SKILL = join(import.meta.dirname, '..');
const EXAMPLE = join(SKILL, 'assets', 'example_review.json');
const SCRIPT = join(SKILL, 'scripts', 'build_requests.ts');
const GOLDEN = join(SKILL, 'tests', 'fixtures', 'golden');

/** The example review, which fills every optional block but the asks. */
type Example = Review & {
  key_topics: KeyTopic[];
  board: Board;
  solutions: Effort[];
  groups: Group[];
};
type WithAsks = Example & { asks: { items: Ask[]; not_committed: NotCommitted[] } };

const isExample = (value: unknown): value is Example =>
  isRecord(value) &&
  Array.isArray(value['initiatives']) &&
  Array.isArray(value['key_topics']) &&
  isRecord(value['board']) &&
  Array.isArray(value['solutions']) &&
  Array.isArray(value['groups']);

function example(): Example {
  return readJson(EXAMPLE, isExample, 'example review.json');
}

/** Item `i` of a list the test knows is long enough. */
function at<T>(list: readonly T[] | null | undefined, i: number): T {
  const item = list?.[i];
  assert.ok(item !== undefined, `no item ${i}`);
  return item;
}

function must<T>(value: T | null | undefined, what = 'value'): T {
  assert.ok(value !== undefined && value !== null, `missing ${what}`);
  return value;
}

function tmpDir(t: TestContext, prefix = 'pillar-review-'): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** Collects what `main` prints, for the length of the test. */
function captureConsole(t: TestContext): string[] {
  const out: string[] = [];
  const push = (m: unknown) => {
    out.push(String(m));
  };
  t.mock.method(process.stdout, 'write', (m: unknown) => {
    out.push(String(m).replace(/\n$/, ''));
    return true;
  });
  t.mock.method(console, 'error', push);
  return out;
}

interface PlanJson {
  mode?: string;
  requiredRevisionId?: string;
  changes: { ref: string }[];
  batches: { file: string; label: string; requests: number }[];
  asks: AskPlan | null;
  preRead: { sendBy: string };
}

const isPlanJson = (value: unknown): value is PlanJson =>
  isRecord(value) &&
  isArrayOf(
    hasFields<{ file: string; label: string; requests: number }>({
      file: isString,
      label: isString,
      requests: isNumber,
    })
  )(value['batches']);

function readPlan(dir: string): PlanJson {
  return readJson(join(dir, 'plan.json'), isPlanJson, 'plan.json');
}

type Kind = keyof DeckRequest;

/** The bodies of every request of one kind, in order. */
function bodies<K extends Kind>(
  reqs: readonly DeckRequest[],
  kind: K
): NonNullable<DeckRequest[K]>[] {
  return reqs.flatMap((r) => {
    const body = r[kind];
    return body ? [body] : [];
  });
}

function requests(
  deck: { batches: readonly { label: string; requests: DeckRequest[] }[] },
  label: string
) {
  return must(
    deck.batches.find((b) => b.label === label),
    label
  ).requests;
}

function allRequests(deck: { batches: readonly { requests: DeckRequest[] }[] }): DeckRequest[] {
  return deck.batches.flatMap((b) => b.requests);
}

function insertedText({
  reqs,
  objectId,
  row,
}: {
  reqs: readonly DeckRequest[];
  objectId: string;
  row?: number;
}): string[] {
  return bodies(reqs, 'insertText')
    .filter((r) => r.objectId === objectId)
    .filter((r) => row === undefined || r.cellLocation?.rowIndex === row)
    .map((r) => r.text);
}

/** The text style a table batch sets on one cell. */
function styleAt({ reqs, row, col }: { reqs: readonly DeckRequest[]; row: number; col: number }) {
  return must(
    bodies(reqs, 'updateTextStyle').find(
      (r) => r.cellLocation?.rowIndex === row && r.cellLocation.columnIndex === col
    ),
    `style on ${row},${col}`
  );
}

function themeColor(style: ThemeTextStyle): string | undefined {
  return style.foregroundColor?.opaqueColor.themeColor;
}

function columnWidths(reqs: readonly DeckRequest[]): number[] {
  return bodies(reqs, 'updateTableColumnProperties').map(
    (r) => r.tableColumnProperties.columnWidth.magnitude
  );
}

function errorsFor(data: unknown): string {
  return build.validate(data).join('\n');
}

function manyCaps(n: number, { firstName }: { firstName?: string } = {}): Capability[] {
  return Array.from({ length: n }, (_, i) => ({
    key: `TPMO-${2000 + i}`,
    name: firstName !== undefined && i === 0 ? firstName : `Capability ${i}`,
    status: 'Planned',
    health: 'on_track',
  }));
}

function appendixListLineCounts(reqs: readonly DeckRequest[], objectIdPrefix: string): number[] {
  return ['fc', 'ac', 'sc'].map(
    (suffix) =>
      at(insertedText({ reqs, objectId: `${objectIdPrefix}_${suffix}` }), 0).split('\n').length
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
  const text = (id: string) => insertedText({ reqs, objectId: id }).join('');
  assert.match(text('l1_01_fc'), /CSRD report builder/);
  assert.match(text('l1_03_fc'), /CSRD report builder/);
  assert.match(text('l1_03_fc'), /Accessibility paydown/);
  assert.doesNotMatch(text('l1_03_fc'), /ISSB disclosures/);
});

test('structure batch adds rows, duplicates one slide per L1 in order, then drops the prototype', () => {
  const data = example();
  data.milestones.push({ ...at(data.milestones, 0), key: 'TPMO-1199' });
  const reqs = requests(build.buildDeck(data), 'structure: table rows and appendix slides');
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
  const deck = build.buildDeck(data);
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
  const swaps = bodies(
    requests(build.buildDeck(example()), 'shorter slide text'),
    'replaceAllText'
  ).map((r) => ({
    page: at(r.pageObjectIds, 0),
    from: r.containsText.text,
    to: r.replaceText,
  }));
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

function tokenRequests(data: Review) {
  return requests(build.buildDeck(data), 'tokens on every slide').map((r) =>
    must(r.replaceAllText, 'replaceAllText')
  );
}

test('every template token is replaced, with per-slide tokens scoped to their page', () => {
  const reqs = tokenRequests(example());
  const tokens = new Set(reqs.map((r) => r.containsText.text.slice(2, -2)));
  assert.deepEqual(
    [...tokens].sort(),
    [...build.DECK_TOKENS, ...build.KT_TOKENS, ...build.L1_TOKENS].sort()
  );
  for (const r of reqs) {
    const token = r.containsText.text.slice(2, -2);
    assert.equal(Boolean(r.pageObjectIds), !build.DECK_TOKENS.some((t) => t === token), token);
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

function tokenValues(data: Review) {
  const reqs = tokenRequests(data);
  return {
    on: (page: string, token: string) =>
      must(
        reqs.find((r) => r.pageObjectIds?.[0] === page && r.containsText.text === `{{${token}}}`),
        `${token} on ${page}`
      ).replaceText,
    list: must(reqs.find((r) => r.containsText.text === '{{KEY_TOPIC_LIST}}')).replaceText,
  };
}

test('without key topics, every key topic slide gets the bracketed prompts', () => {
  const none: Review = example();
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
  data.key_topics.push({ ...at(data.key_topics, 0), title: 'Second topic', options: 'A, then B' });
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
  const deck = build.buildDeck(example());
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
  const deck = build.buildDeck(data);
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
  const agenda = requests(build.buildDeck(example()), 'agenda');
  const row = (n: number) => insertedText({ reqs: agenda, objectId: 's02_tb', row: n });
  assert.deepEqual(row(1), ['1', 'Shipped since last review', '~10 min', '3']);
  assert.deepEqual(row(2), ['2', 'Board roadmap and key efforts', '~10 min', '4–5']);
  assert.deepEqual(row(3), ['3', "Last review's actions", '~5 min', '6']);
  assert.deepEqual(row(4), ['4', 'Key topics (1)', '~30 min', '7–9']);
  assert.deepEqual(row(8), ['8', 'Appendix: L1/L2 hierarchy', 'Reference', '13–16']);
  const boardOnly: Review = example();
  delete boardOnly.solutions;
  const only = requests(build.buildDeck(boardOnly), 'agenda');
  assert.deepEqual(insertedText({ reqs: only, objectId: 's02_tb', row: 2 }), [
    '2',
    'Board roadmap check',
    '~10 min',
    '4',
  ]);
  const solutionsOnly: Review = example();
  delete solutionsOnly.board;
  const sol = requests(build.buildDeck(solutionsOnly), 'agenda');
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
  const deck = build.buildDeck(example());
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
    const reqs = requests(build.buildDeck(data), 'board roadmap table');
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
  const deck = build.buildDeck(data);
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

function borderWeights(reqs: readonly DeckRequest[], objectId: string): number[] {
  return reqs
    .map((r) => must(r.updateTableBorderProperties, 'updateTableBorderProperties'))
    .filter((r) => r.objectId === objectId)
    .map((r) => r.tableBorderProperties.weight.magnitude);
}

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
  const reqs = requests(build.buildDeck(data), 'key efforts table');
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
  const borders = borderWeights(requests(build.buildDeck(data), 'row groups'), 'sl_tb');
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
  assert.deepEqual(at(build.buildDeck(wide).groups, 1).notShown, []);
  at(wide.solutions, 0).l2s = ['TPMO-1106'];
  assert.match(errorsFor(wide), /TPMO-1106 is on the board slide already/);
  const notes = build.buildUpdate({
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
  const reqs = requests(build.buildDeck(data), 'board roadmap table');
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
  assert.equal(build.cardLines('short'), 1);
  assert.equal(build.cardLines('x'.repeat(40)), 1);
  assert.equal(build.cardLines('x'.repeat(41)), 2);
  // Slides wraps at spaces: 20 four-letter words (99 characters) need three 40-character lines.
  assert.equal(build.cardLines(Array.from({ length: 20 }, () => 'word').join(' ')), 3);
  assert.equal(build.cardLines(`${'a'.repeat(39)} bb`), 2, 'a word that does not fit moves down');
  assert.equal(build.cardLines('• one\n• two\n\n• three'), 4);
});

test('a milestone without evidence shows only its remarks; the notes say what is owed', () => {
  const reqs = requests(build.buildDeck(example()), 'milestones table');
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
  const reqs = requests(build.buildDeck(example()), 'milestones table');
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
  const deck = build.buildDeck(data);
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
  assert.deepEqual(
    build.buildUpdate({ input: example(), snapshot: snapshotOf(model) }).changes,
    []
  );
});

test('gate and status styles follow the template color map', () => {
  assert.deepEqual(build.gateStyle('GA'), { color: 'ACCENT1', bold: true });
  assert.deepEqual(build.gateStyle('Customer Zero'), { color: 'ACCENT4', bold: true });
  assert.deepEqual(build.gateStyle('eap'), { color: 'ACCENT4', bold: true });
  assert.deepEqual(build.gateStyle('Discovery'), { color: 'LIGHT2', bold: false });
  const reqs = requests(build.buildDeck(example()), 'previous actions table');
  const status = bodies(reqs, 'updateTextStyle')
    .filter((r) => r.cellLocation?.columnIndex === 3)
    .map((r) => themeColor(r.style));
  assert.deepEqual(status, ['ACCENT3', 'ACCENT1']);
});

test('empty tables get one "none" row instead of the template placeholder', () => {
  const data = example();
  data.milestones = [];
  data.product_reviews = [];
  const deck = build.buildDeck(data);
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
  const reqs = requests(build.buildDeck(data), 'appendix L2 lists');
  const fc = at(insertedText({ reqs, objectId: 'l1_01_fc' }), 0);
  const sc = at(insertedText({ reqs, objectId: 'l1_01_sc' }), 0);
  const lines = fc.split('\n');
  assert.equal(lines.length, build.MAX_CAPS);
  assert.equal(lines.at(-1), '+4 more L2s in Jira');
  assert.ok(at(lines, 0).endsWith('column.'), 'a name within the limit is not cut');
  assert.equal(sc.split('\n').length, build.MAX_CAPS);
});

test('an L1 with no L2s says so', () => {
  const data = example();
  at(data.initiatives, 1).capabilities = [];
  const reqs = requests(build.buildDeck(data), 'appendix L2 lists');
  assert.deepEqual(insertedText({ reqs, objectId: 'l1_02_fc' }), [
    'No L2 capabilities linked in Jira',
  ]);
  assert.deepEqual(insertedText({ reqs, objectId: 'l1_02_ac' }), ['—']);
});

test('appendix fc, ac, and sc stay line-aligned for empty, normal, and "+N more" lists', () => {
  const empty = example();
  at(empty.initiatives, 1).capabilities = [];
  const emptyReqs = requests(build.buildDeck(empty), 'appendix L2 lists');
  assert.deepEqual(appendixListLineCounts(emptyReqs, 'l1_02'), [1, 1, 1]);

  const normalReqs = requests(build.buildDeck(example()), 'appendix L2 lists');
  const normalCounts = appendixListLineCounts(normalReqs, 'l1_01');
  assert.equal(normalCounts[0], normalCounts[1]);
  assert.equal(normalCounts[1], normalCounts[2]);

  const many = example();
  at(many.initiatives, 0).capabilities = manyCaps(14);
  const manyReqs = requests(build.buildDeck(many), 'appendix L2 lists');
  assert.deepEqual(appendixListLineCounts(manyReqs, 'l1_01'), [
    build.MAX_CAPS,
    build.MAX_CAPS,
    build.MAX_CAPS,
  ]);
});

test('appendix allocation is a blank percent on each L1 and each shown L2', () => {
  const data = example();
  at(data.initiatives, 0).capabilities = manyCaps(14);
  const deck = build.buildDeck(data);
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
  assert.equal(lines.length, build.MAX_CAPS);
  assert.deepEqual(
    lines.slice(0, -1),
    Array.from({ length: build.MAX_CAPS - 1 }, () => '—%')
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
  for (const r of allRequests(build.buildDeck(data))) {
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

test('validation reports every problem with its path', () => {
  const data = example();
  at(data.milestones, 0).date = '2026-09-01';
  at(data.milestones, 1).key = 'not-a-key';
  Object.assign(at(data.previous_actions, 0), { status: 'Closed' });
  Object.assign(data, { key_topics: [{ title: 'No source given' }] });
  Object.assign(at(at(data.initiatives, 0).capabilities, 0), { health: 'green' });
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
  const candidate = at(data.demo_candidates, 0);
  data.demo_candidates = Array.from({ length: build.MAX_ROWS + 1 }, () => candidate);
  data.review_date = '2026-02-30';
  const errors = errorsFor(data);
  assert.match(errors, /demo_candidates: at most 6 rows/);
  const seven = example();
  const milestone = at(seven.milestones, 0);
  seven.milestones = Array.from({ length: 7 }, () => milestone);
  assert.equal(errorsFor(seven), '');
  seven.milestones.push(milestone);
  assert.match(errorsFor(seven), /milestones: at most 7 rows/);
  assert.match(errors, /review\.review_date: expected a YYYY-MM-DD date/);
  assert.equal(build.parseDate('2026-02-30'), null);
});

test('product reviews must fall inside the review window', () => {
  const data = example();
  const review = at(data.product_reviews, 0);
  review.date = '2025-01-01';
  assert.match(
    errorsFor(data),
    /product_reviews\[0\]\.date: must fall on or after the previous review and on or before this one/
  );
  review.date = data.review_date;
  assert.equal(errorsFor(data), '');
  review.date = data.previous_review_date;
  assert.equal(errorsFor(data), '');
});

test('L2 names longer than one appendix line and long visions are rejected', () => {
  const data = example();
  const l1 = at(data.initiatives, 0);
  at(l1.capabilities, 0).name = 'x'.repeat(33);
  l1.vision = 'x'.repeat(251);
  const errors = errorsFor(data);
  assert.match(
    errors,
    /initiatives\[0\]\.capabilities\[0\]\.name: longer than 32 characters; use the short name/
  );
  assert.match(errors, /initiatives\[0\]\.vision: longer than 250 characters/);
});

test('non-array capabilities collect every validation error', () => {
  const data = example();
  const l1 = at(data.initiatives, 0);
  Object.assign(l1, { capabilities: 'none' });
  l1.vision = 'x'.repeat(251);
  const errors = errorsFor(data);
  assert.match(errors, /initiatives\[0\]\.capabilities: expected a list/);
  assert.match(errors, /initiatives\[0\]\.vision: longer than 250 characters/);
  assert.doesNotMatch(errors, /forEach/);
});

test('table and title fields enforce length limits', () => {
  const data = example();
  data.leadership = 'x'.repeat(101);
  at(data.milestones, 0).gate = 'x'.repeat(29);
  at(data.previous_actions, 0).owner = 'x'.repeat(37);
  at(data.product_reviews, 0).presenter = 'x'.repeat(41);
  at(data.demo_candidates, 0).ready = 'x'.repeat(25);
  at(data.initiatives, 0).name = 'x'.repeat(81);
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
  const l1 = at(data.initiatives, 0);
  at(l1.capabilities, 0).name = 'x'.repeat(33);
  l1.vision = 'x'.repeat(251);
  const errors = errorsFor(data);
  assert.match(errors, /initiatives\[0\]\.capabilities\[0\]\.name: longer than 32 characters/);
  assert.match(errors, /initiatives\[0\]\.vision: longer than 250 characters/);
});

test('L1 lead names are checked for type and length', () => {
  const data = example();
  const l1 = at(data.initiatives, 0);
  Object.assign(l1, { pm: 42 });
  l1.tpm = 'x'.repeat(81);
  const errors = errorsFor(data);
  assert.match(errors, /initiatives\[0\]\.pm: must be a string/);
  assert.match(errors, /initiatives\[0\]\.tpm: longer than 80 characters/);
});

test('validation needs remarks or evidence on a milestone', () => {
  const data = example();
  at(data.milestones, 1).remarks = '';
  assert.match(errorsFor(data), /milestones\[1\]: needs remarks or evidence/);
});

test('date formats', () => {
  assert.equal(build.formatDate('2026-11-04', 'long'), 'Wednesday, November 4, 2026');
  assert.equal(build.formatDate('2026-11-04', 'short'), 'Nov 4, 2026');
  assert.equal(build.formatDate('2026-11-04', 'day'), 'Nov 4');
  assert.equal(build.formatDate('2026-11-04', 'title'), '11-4-26');
});

test('CLI writes plan.json and batch files, and exits 1 with readable errors on bad data', (t) => {
  const dir = tmpDir(t);
  const out = captureConsole(t);
  assert.equal(build.main(['--data', EXAMPLE, '--out-dir', dir]), 0);
  const plan = readPlan(dir);
  assert.equal(plan.batches.length, 12);
  for (const b of plan.batches) {
    const reqs = readJson(join(dir, b.file), isArrayOf(isUnknown), b.file);
    assert.equal(reqs.length, b.requests);
  }
  const bad = join(dir, 'bad.json');
  writeFileSync(bad, JSON.stringify({ ...example(), initiatives: [] }));
  out.length = 0;
  assert.equal(build.main(['--data', bad, '--out-dir', dir]), 1);
  assert.match(out.join('\n'), /^build_requests: initiatives: expected at least one L1/m);
  assert.equal(build.main(['--data', EXAMPLE]), 2);
  out.length = 0;
  assert.equal(build.main(['--data', EXAMPLE, '--out-dir', 'bad\0dir']), 1);
  assert.match(out.join('\n'), /^build_requests: --out-dir must be a non-empty directory path/m);
});

interface ModelShape {
  objectId: string;
  text: string;
}
interface ModelSpan {
  span?: number;
  covered?: boolean;
}
interface ModelTable {
  objectId: string;
  rows: string[][];
  widths: number[];
  spans?: Record<string, ModelSpan>;
  borders?: Record<number, number>;
}
type ModelElement = ModelShape | ModelTable;
interface ModelPage {
  objectId: string;
  elements: ModelElement[];
  notes?: ModelShape;
}
type Model = ModelPage[];

function shape(objectId: string, text: string): ModelShape {
  return { objectId, text };
}

function table({
  objectId,
  header,
  bodyRows,
}: {
  objectId: string;
  header: readonly string[];
  bodyRows: number;
}): ModelTable {
  const rows = [[...header], ...Array.from({ length: bodyRows }, () => header.map(() => '[Row]'))];
  return { objectId, rows, widths: header.map(() => 1000000) };
}

function tableSlide({
  prefix,
  title,
  subtitle,
  note,
  header,
  bodyRows = 1,
}: {
  prefix: string;
  title: string;
  subtitle: string;
  note: string;
  header: readonly string[];
  bodyRows?: number;
}): ModelPage {
  return {
    objectId: `${prefix}_pg`,
    elements: [
      shape(`${prefix}_eb`, '{{PILLAR_UPPER}} PILLAR REVIEW'),
      shape(`${prefix}_ti`, title),
      shape(`${prefix}_su`, subtitle),
      table({ objectId: `${prefix}_tb`, header, bodyRows }),
      shape(`${prefix}_nt`, note),
      shape(`${prefix}_ft`, '{{PILLAR}} Pillar Review  |  {{REVIEW_DATE_SHORT}}'),
    ],
  };
}

function templateModel(): Model {
  const tmpl = (id: string) =>
    must(
      SHORT.find(([shapeId]) => shapeId === id),
      id
    )[1];
  const note = (page: keyof typeof PREFIXES, id: string) => `${PREFIXES[page]}${tmpl(id)}`;
  const kt = (n: number): ModelPage => ({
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
  const l1Shapes: [suffix: string, text: string][] = [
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
  ];
  return [
    { objectId: 's01_pg', elements: [shape('s01_ti', '{{PILLAR}} Pillar Review')] },
    {
      objectId: 's02_pg',
      elements: [
        shape('s02_ti', 'Agenda'),
        table({ objectId: 's02_tb', header: ['#', 'Agenda item', 'Time', 'Slides'], bodyRows: 7 }),
      ],
    },
    tableSlide({
      prefix: 's03',
      title: tmpl('s03_ti'),
      subtitle: tmpl('s03_su'),
      note: note('s03_pg', 's03_nt'),
      header: ['L2', 'Gate', 'Date', 'Remarks'],
    }),
    tableSlide({
      prefix: 's04',
      title: tmpl('s04_ti'),
      subtitle: tmpl('s04_su'),
      note: `${PREFIXES.s04_pg}From the Actions slide of the {{PREV_REVIEW_DATE}} review. Each item is Done, In progress, Blocked, or Dropped. Discussion notes: [AI drafts after the meeting, only for topics discussed]`,
      header: ['Action', 'Owner', 'Due', 'Status'],
    }),
    kt(1),
    kt(2),
    kt(3),
    tableSlide({
      prefix: 's10',
      title: tmpl('s10_ti'),
      subtitle: tmpl('s10_su'),
      note: note('s10_pg', 's10_nt'),
      header: ['L2', 'Gate', 'Presenter', 'Outcome', 'Date'],
    }),
    tableSlide({
      prefix: 'dm',
      title: tmpl('dm_ti'),
      subtitle: tmpl('dm_su'),
      note: note('dm_pg', 'dm_nt'),
      header: ['L2', 'Milestone', 'Presenter', 'Why', 'Ready'],
    }),
    tableSlide({
      prefix: 's11',
      title: tmpl('s11_ti'),
      subtitle: tmpl('s11_su'),
      note: note('s11_pg', 's11_nt'),
      header: ['Action', 'Owner', 'Due', 'Status'],
      bodyRows: 5,
    }),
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
      elements: l1Shapes.map(([suffix, text]) => shape(`s13_${suffix}`, text)),
    },
  ];
}

const SHORT: readonly (readonly [string, string])[] = [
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

function isTable(el: ModelElement): el is ModelTable {
  return 'rows' in el;
}

function findElement(model: Model, objectId: string): ModelElement {
  for (const page of model) {
    const el = page.elements.find((e) => e.objectId === objectId);
    if (el) return el;
    if (page.notes && page.notes.objectId === objectId) return page.notes;
  }
  throw new Error(`no element ${objectId}`);
}

function findShape(model: Model, objectId: string): ModelShape {
  const el = findElement(model, objectId);
  assert.ok(!isTable(el), `${objectId} is a table`);
  return el;
}

function findTable(model: Model, objectId: string): ModelTable {
  const el = findElement(model, objectId);
  assert.ok(isTable(el), `${objectId} is not a table`);
  return el;
}

// Every slide has a speaker notes shape, with an id the API picks.
function withNotes(model: Model): Model {
  for (const page of model)
    page.notes = page.notes || { objectId: `${page.objectId}_sn`, text: '' };
  return model;
}

interface TextSlot {
  get(): string;
  set(text: string): void;
}

function textTarget(model: Model, req: TextTarget): TextSlot {
  const el = findElement(model, req.objectId);
  if (!req.cellLocation) {
    assert.ok(!isTable(el), `${req.objectId} is a table`);
    return {
      get: () => el.text,
      set: (t) => {
        el.text = t;
      },
    };
  }
  assert.ok(isTable(el), `${req.objectId} is not a table`);
  const { rowIndex, columnIndex } = req.cellLocation;
  const row = el.rows[rowIndex];
  assert.ok(row && columnIndex < row.length, `no cell ${rowIndex},${columnIndex}`);
  assert.ok(
    !el.spans?.[`${rowIndex}:${columnIndex}`]?.covered,
    `cell ${rowIndex},${columnIndex} of ${req.objectId} is inside a merged cell`
  );
  return {
    get: () => at(row, columnIndex),
    set: (t) => {
      row[columnIndex] = t;
    },
  };
}

function apply(model: Model, reqs: readonly DeckRequest[]): Model {
  for (const req of reqs) {
    if (req.duplicateObject) {
      const r = req.duplicateObject;
      const i = model.findIndex((p) => p.objectId === r.objectId);
      const id = (old: string) => {
        const mapped = r.objectIds[old];
        assert.ok(mapped, `duplicate of ${r.objectId} leaves ${old} unmapped`);
        return mapped;
      };
      const copy = structuredClone(at(model, i));
      copy.objectId = id(copy.objectId);
      for (const el of copy.elements) el.objectId = id(el.objectId);
      if (copy.notes) copy.notes.objectId = `${copy.objectId}_sn`;
      model.splice(i + 1, 0, copy);
    } else if (req.updateSlidesPosition) {
      const r = req.updateSlidesPosition;
      const slide = must(
        model.find((p) => p.objectId === r.slideObjectIds[0]),
        'slide to move'
      );
      const from = model.indexOf(slide);
      model.splice(from, 1);
      model.splice(from < r.insertionIndex ? r.insertionIndex - 1 : r.insertionIndex, 0, slide);
    } else if (req.deleteObject) {
      const r = req.deleteObject;
      const i = model.findIndex((p) => p.objectId === r.objectId);
      if (i >= 0) model.splice(i, 1);
      else {
        const page = model.find((p) => p.elements.some((e) => e.objectId === r.objectId));
        assert.ok(page, `no object ${r.objectId} to delete`);
        page.elements = page.elements.filter((e) => e.objectId !== r.objectId);
      }
    } else if (req.insertTableRows) {
      const r = req.insertTableRows;
      const el = findTable(model, r.tableObjectId);
      const blank = () => at(el.rows, 0).map(() => '');
      el.rows.splice(r.cellLocation.rowIndex + 1, 0, ...Array.from({ length: r.number }, blank));
    } else if (req.insertTableColumns) {
      const r = req.insertTableColumns;
      const el = findTable(model, r.tableObjectId);
      const index = r.cellLocation.columnIndex + (r.insertRight ? 1 : 0);
      for (const row of el.rows) {
        row.splice(index, 0, ...Array.from({ length: r.number }, () => ''));
      }
      el.widths.splice(index, 0, ...Array.from({ length: r.number }, () => 0));
    } else if (req.deleteTableRow) {
      const r = req.deleteTableRow;
      findTable(model, r.tableObjectId).rows.splice(r.cellLocation.rowIndex, 1);
    } else if (req.updateTableColumnProperties) {
      const r = req.updateTableColumnProperties;
      findTable(model, r.objectId).widths[at(r.columnIndices, 0)] =
        r.tableColumnProperties.columnWidth.magnitude;
    } else if (req.replaceAllText) {
      const r = req.replaceAllText;
      const pages = model.filter((p) => !r.pageObjectIds || r.pageObjectIds.includes(p.objectId));
      const swap = (t: string) => t.split(r.containsText.text).join(r.replaceText);
      for (const p of pages) {
        for (const el of p.elements) {
          if (isTable(el)) el.rows = el.rows.map((row) => row.map(swap));
          else el.text = swap(el.text);
        }
      }
    } else if (req.deleteText) {
      const r = req.deleteText;
      const t = textTarget(model, r);
      assert.notEqual(t.get(), '', `deleteText on empty ${r.objectId}`);
      if (r.textRange.type === 'FIXED_RANGE') {
        const startIndex = must(r.textRange.startIndex, 'startIndex');
        const endIndex = must(r.textRange.endIndex, 'endIndex');
        assert.ok(endIndex <= t.get().length, `deleteText past the end of ${r.objectId}`);
        t.set(t.get().slice(0, startIndex) + t.get().slice(endIndex));
      } else t.set('');
    } else if (req.insertText) {
      const r = req.insertText;
      const t = textTarget(model, r);
      const index = r.insertionIndex || 0;
      assert.ok(index <= t.get().length, `insertText past the end of ${r.objectId}`);
      t.set(t.get().slice(0, index) + r.text + t.get().slice(index));
    } else if (req.mergeTableCells) {
      // Slides keeps every merged cell's text, so the builder empties the covered ones first.
      const r = req.mergeTableCells;
      const el = findTable(model, r.objectId);
      const { rowIndex, columnIndex } = r.tableRange.location;
      const spans = el.spans || {};
      el.spans = spans;
      spans[`${rowIndex}:${columnIndex}`] = { span: r.tableRange.columnSpan };
      for (let k = 1; k < r.tableRange.columnSpan; k++) {
        assert.equal(
          at(el.rows, rowIndex)[columnIndex + k],
          '',
          'merging a cell that still has text'
        );
        spans[`${rowIndex}:${columnIndex + k}`] = { covered: true };
      }
    } else if (req.updateTableBorderProperties) {
      const r = req.updateTableBorderProperties;
      const el = findTable(model, r.objectId);
      const borders = el.borders || {};
      el.borders = borders;
      borders[r.tableRange.location.rowIndex] = r.tableBorderProperties.weight.magnitude;
    } else if (req.updateTextStyle) {
      const r = req.updateTextStyle;
      const t = textTarget(model, r);
      const endIndex = must(r.textRange.endIndex, 'endIndex');
      assert.ok(endIndex <= t.get().length, `style past the end of ${r.objectId}`);
    } else {
      throw new Error(`the stand-in does not handle ${Object.keys(req).join(', ')}`);
    }
  }
  return model;
}

function snapshotText(t: string): SnapshotText | undefined {
  return t === '' ? undefined : { textElements: [{}, { textRun: { content: `${t}\n` } }] };
}

function tableCells({
  el,
  row,
  r,
}: {
  el: ModelTable;
  row: readonly string[];
  r: number;
}): SnapshotCell[] {
  // The API leaves the cells a merge covers out of the row.
  return row.flatMap((t, c) => {
    const span = el.spans?.[`${r}:${c}`];
    if (span && span.covered) return [];
    return [
      {
        location: { rowIndex: r, columnIndex: c },
        columnSpan: span ? span.span : 1,
        ...(t ? { text: snapshotText(t) } : {}),
      },
    ];
  });
}

function snapshotOf(model: Model, revisionId = 'rev-1'): Snapshot {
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
                    shape: p.notes.text ? { text: snapshotText(p.notes.text) } : {},
                  },
                ],
              },
            },
          }
        : {}),
      pageElements: p.elements.map((el) =>
        isTable(el)
          ? {
              objectId: el.objectId,
              table: {
                rows: el.rows.length,
                columns: at(el.rows, 0).length,
                tableColumns: el.widths.map((magnitude) => ({
                  columnWidth: { magnitude, unit: 'EMU' },
                })),
                tableRows: el.rows.map((row, r) => ({ tableCells: tableCells({ el, row, r }) })),
              },
            }
          : { objectId: el.objectId, shape: el.text ? { text: snapshotText(el.text) } : {} }
      ),
    })),
  };
}

function built(data: Review, skip: readonly string[] = []): Model {
  const deck = build.buildDeck(data);
  const model = withNotes(templateModel());
  for (const b of deck.batches) if (!skip.includes(b.label)) apply(model, b.requests);
  if (!skip.includes('speaker notes')) {
    const notes = build.buildUpdate({
      input: data,
      snapshot: snapshotOf(model),
      options: { only: ['notes'] },
    });
    for (const b of notes.batches) apply(model, b.requests);
  }
  return model;
}

function update({
  model,
  data,
  options,
}: {
  model: Model;
  data: Review;
  options?: UpdateOptions;
}): UpdateDeck {
  const plan = build.buildUpdate({ input: data, snapshot: snapshotOf(model), options });
  for (const b of plan.batches) apply(model, b.requests);
  return plan;
}

function cell({
  model,
  tableId,
  row,
  col,
}: {
  model: Model;
  tableId: string;
  row: number;
  col: number;
}): string {
  return at(at(findTable(model, tableId).rows, row), col);
}

function changeOf(plan: UpdateDeck, ref: string) {
  return must(
    plan.changes.find((c) => c.ref === ref),
    `change ${ref}`
  );
}

test('an update against the deck it just built changes nothing', () => {
  const model = built(example());
  const plan = build.buildUpdate({ input: example(), snapshot: snapshotOf(model) });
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
  at(data.milestones, 1).evidence = 'Internal ESG team filed its first supplier batch.';
  data.product_reviews.push({
    ...at(data.product_reviews, 0),
    l2: 'ISSB disclosures',
    date: '2026-10-30',
  });
  data.demo_candidates = [];
  data.jira_as_of = '2026-11-04';
  at(at(data.initiatives, 0).capabilities, 1).status = 'EAP Feb 2027';
  const plan = update({ model, data });
  const refs = plan.changes.map((c) => c.ref);
  assert.ok(refs.includes('s03_tb:2:4'));
  assert.ok(refs.includes('s10_tb:2:0'));
  assert.ok(refs.includes('dm_tb:1:0'));
  assert.ok(refs.includes('s03_pg:notes') && refs.includes('s12_su'));
  assert.ok(refs.includes('l1_01_pg:notes'));
  assert.ok(refs.includes('l1_01_sc'));
  assert.ok(!refs.some((r) => r.startsWith('s04_tb') || r.startsWith('bd_tb')));
  const ms = changeOf(plan, 's03_tb:2:4');
  assert.equal(ms.where, 'Shipped since last review, row 2, Remarks + Data/Metrics + Feedback');
  assert.doesNotMatch(must(ms.before, 'before'), /pending/);
  assert.match(ms.after, /first supplier batch/);
  const structure = at(plan.batches, 0).requests;
  assert.deepEqual(
    structure.map((r) => Object.keys(r)[0]),
    ['insertTableRows']
  );
  assert.equal(cell({ model, tableId: 'dm_tb', row: 1, col: 0 }), 'No demo candidates this review');
  assert.match(findShape(model, 's03_pg_sn').text, /^Reference\nDates from Jira, Nov 4, 2026\./);
  assert.match(findShape(model, 'l1_01_sc').text, /EAP Feb 2027/);
  assert.deepEqual(build.buildUpdate({ input: data, snapshot: snapshotOf(model) }).changes, []);

  data.product_reviews.pop();
  const shrink = update({ model, data });
  assert.deepEqual(at(shrink.batches, 0).requests, [
    { deleteTableRow: { tableObjectId: 's10_tb', cellLocation: { rowIndex: 2, columnIndex: 0 } } },
  ]);
  assert.equal(at(shrink.changes, 0).where, 'Product reviews, row 2 removed');
  assert.equal(findTable(model, 's10_tb').rows.length, 2);
});

test('an update keeps each typed allocation percent beside its L2 when the list grows', () => {
  const model = built(example());
  findShape(model, 'l1_01_ac').text = '60%\n40%';
  assert.deepEqual(
    build.buildUpdate({ input: example(), snapshot: snapshotOf(model) }).changes,
    []
  );

  const data = example();
  at(data.initiatives, 0).capabilities.unshift({
    key: 'TPMO-1198',
    name: 'Taxonomy mapping',
    status: 'Planned',
    health: 'on_track',
  });
  const plan = update({ model, data, options: { only: ['appendix'] } });
  const alloc = changeOf(plan, 'l1_01_ac');
  assert.equal(alloc.before, '60%\n40%', 'the change list shows the column it rewrites');
  assert.equal(alloc.after, '—%\n60%\n40%');
  assert.equal(findShape(model, 'l1_01_ac').text, '—%\n60%\n40%');
  assert.equal(findShape(model, 'l1_01_fc').text.split('\n')[0], 'Taxonomy mapping');
  assert.deepEqual(update({ model, data, options: { only: ['appendix'] } }).changes, []);
});

test('typed allocation percents follow their L2 through a reorder and a swap of the same length', () => {
  const model = built(example());
  findShape(model, 'l1_01_ac').text = '60%\n40%';
  const [first, second] = findShape(model, 'l1_01_fc').text.split('\n');

  const reordered = example();
  at(reordered.initiatives, 0).capabilities.reverse();
  const moved = update({ model, data: reordered, options: { only: ['appendix'] } });
  assert.equal(findShape(model, 'l1_01_fc').text, `${second}\n${first}`);
  assert.equal(findShape(model, 'l1_01_ac').text, '40%\n60%');
  assert.equal(changeOf(moved, 'l1_01_ac').before, '60%\n40%');

  const swapped = example();
  const caps = at(swapped.initiatives, 0).capabilities;
  caps.reverse();
  caps[1] = {
    key: 'TPMO-1198',
    name: 'Taxonomy mapping',
    status: 'Planned',
    health: 'on_track',
  };
  update({ model, data: swapped, options: { only: ['appendix'] } });
  assert.equal(findShape(model, 'l1_01_fc').text, `${second}\nTaxonomy mapping`);
  assert.equal(findShape(model, 'l1_01_ac').text, '40%\n—%');
});

test('typed allocation percents stay aligned when an L1 lists more L2s than the slide holds', () => {
  const data = example();
  const caps: Capability[] = Array.from({ length: 12 }, (_, i) => ({
    key: `TPMO-${2000 + i}`,
    name: `Capability ${i + 1}`,
    status: 'In progress',
    health: 'on_track',
  }));
  at(data.initiatives, 0).capabilities = caps;
  const model = built(data);
  const typed = Array.from({ length: 10 }, (_, i) => `${i + 1}%`);
  findShape(model, 'l1_01_ac').text = [...typed, ' '].join('\n');
  assert.deepEqual(build.buildUpdate({ input: data, snapshot: snapshotOf(model) }).changes, []);

  at(data.initiatives, 0).capabilities = caps.slice(1);
  update({ model, data, options: { only: ['appendix'] } });
  const names = findShape(model, 'l1_01_fc').text.split('\n');
  const allocs = findShape(model, 'l1_01_ac').text.split('\n');
  assert.equal(names.length, 11);
  assert.equal(names[0], 'Capability 2');
  assert.deepEqual(allocs, [...typed.slice(1), '—%', '—%']);
  assert.equal(names[9], 'Capability 11');
});

test('an allocation column that no longer has one line per L2 is reset, and --keep leaves it', () => {
  const model = built(example());
  findShape(model, 'l1_01_ac').text = '60%';
  const plan = build.buildUpdate({ input: example(), snapshot: snapshotOf(model) });
  assert.deepEqual(
    plan.changes.map((c) => [c.ref, c.before, c.after]),
    [['l1_01_ac', '60%', '—%\n—%']]
  );
  const kept = update({ model, data: example(), options: { keep: ['l1_01_ac'] } });
  assert.deepEqual(kept.changes, []);
  assert.equal(findShape(model, 'l1_01_ac').text, '60%');
});

test('an update leaves a deck built from the template without an allocation column as it is', () => {
  const model = built(example());
  for (const page of model) {
    page.elements = page.elements.filter((el) => !/^l1_\d+_(ac|al|h3)$/.test(el.objectId));
  }
  const plan = build.buildUpdate({ input: example(), snapshot: snapshotOf(model) });
  assert.deepEqual(plan.changes, []);
  assert.ok(!plan.skipped.some((s) => s.ref.endsWith('_ac')));
});

test('hand edits show as changes with the deck text, and --keep leaves them', () => {
  const model = built(example());
  at(findTable(model, 'bd_tb').rows, 1)[3] = 'Report as shipped, with week-1 adoption.';
  findShape(model, 's10_su').text = 'Two reviews since the last session.';
  const plan = build.buildUpdate({ input: example(), snapshot: snapshotOf(model) });
  assert.deepEqual(
    plan.changes.map((c) => [c.ref, c.before]),
    [
      ['s10_su', 'Two reviews since the last session.'],
      ['bd_tb:1:3', 'Report as shipped, with week-1 adoption.'],
    ]
  );
  const kept = update({
    model,
    data: example(),
    options: { keep: ['bd_tb:1:3', 's10_su', 'bd_tb:9:9'] },
  });
  assert.deepEqual(kept.changes, []);
  assert.deepEqual(
    kept.kept.map((k) => k.ref),
    ['s10_su', 'bd_tb:1:3']
  );
  assert.deepEqual(kept.unusedKeep, ['bd_tb:9:9']);
  assert.equal(
    cell({ model, tableId: 'bd_tb', row: 1, col: 3 }),
    'Report as shipped, with week-1 adoption.'
  );
});

test('--keep leaves a row the review no longer has, and removes the others', () => {
  const model = built(example());
  const reviews = findTable(model, 's10_tb');
  const width = at(reviews.rows, 0).length;
  const handRow = (label: string) => [label, ...Array.from({ length: width - 1 }, () => '')];
  reviews.rows.push(handRow('Row to drop'), handRow('Row the TPM added'));
  const last = reviews.rows.length - 1;

  const plan = build.buildUpdate({ input: example(), snapshot: snapshotOf(model) });
  assert.deepEqual(
    plan.changes.map((c) => [c.ref, c.before, c.after]),
    [
      [`s10_tb:${last}`, 'Row the TPM added', ''],
      [`s10_tb:${last - 1}`, 'Row to drop', ''],
    ]
  );

  const kept = update({ model, data: example(), options: { keep: [`s10_tb:${last}`] } });
  assert.deepEqual(
    kept.kept.map((k) => [k.ref, k.deck]),
    [[`s10_tb:${last}`, 'Row the TPM added']]
  );
  assert.deepEqual(kept.unusedKeep, []);
  assert.deepEqual(at(kept.batches, 0).requests, [
    {
      deleteTableRow: {
        tableObjectId: 's10_tb',
        cellLocation: { rowIndex: last - 1, columnIndex: 0 },
      },
    },
  ]);
  assert.equal(reviews.rows.length, last);
  assert.equal(at(reviews.rows, last - 1)[0], 'Row the TPM added');
  assert.deepEqual(
    update({ model, data: example(), options: { keep: [`s10_tb:${last - 1}`] } }).changes,
    []
  );
});

test('an update adds the board and key effort slides to a deck built without them', () => {
  const noBoard: Review = example();
  delete noBoard.board;
  delete noBoard.solutions;
  const model = built(noBoard);
  assert.equal(findTable(model, 's02_tb').rows.length, 8);
  const plan = update({ model, data: example() });
  const structure = at(plan.batches, 0).requests;
  assert.deepEqual(structure.slice(0, 2), [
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
  assert.deepEqual(structure[3], {
    updateSlidesPosition: { slideObjectIds: ['sl_pg'], insertionIndex: 4 },
  });
  assert.equal(at(model, 3).objectId, 'bd_pg');
  assert.equal(at(model, 4).objectId, 'sl_pg');
  assert.equal(findShape(model, 'bd_ti').text, 'Board Roadmap Check');
  assert.equal(findShape(model, 'sl_ti').text, 'Key Efforts by Solution');
  assert.equal(cell({ model, tableId: 'bd_tb', row: 0, col: 4 }), 'Action');
  assert.equal(cell({ model, tableId: 'bd_tb', row: 0, col: 1 }), 'Current representation');
  assert.ok(
    findTable(model, 'bd_tb').spans?.['0:2']?.covered,
    'the header spans item and board says'
  );
  assert.equal(cell({ model, tableId: 'bd_tb', row: 2, col: 1 }), 'ISSB disclosures');
  assert.equal(findTable(model, 'bd_tb').borders?.[2], 19050, 'same solution: thin border');
  assert.deepEqual(
    findTable(model, 's02_tb')
      .rows.map((r) => r[1])
      .slice(1, 4),
    ['Shipped since last review', 'Board roadmap and key efforts', "Last review's actions"]
  );
  assert.equal(cell({ model, tableId: 's02_tb', row: 8, col: 3 }), '13–16');
  const fresh = built(example());
  assert.deepEqual(
    model.map((p) => p.objectId),
    fresh.map((p) => p.objectId)
  );
  assert.deepEqual(findTable(model, 'bd_tb').rows, findTable(fresh, 'bd_tb').rows);
  assert.deepEqual(
    plan.skipped.filter((s) => s.ref.endsWith(':notes')).map((s) => s.ref),
    ['bd_pg:notes', 'sl_pg:notes']
  );
  const second = update({ model, data: example() });
  assert.deepEqual(
    second.changes.map((c) => c.ref),
    ['bd_pg:notes', 'sl_pg:notes']
  );
  assert.equal(findShape(model, 'bd_pg_sn').text, findShape(fresh, 'bd_pg_sn').text);
  assert.deepEqual(
    build.buildUpdate({ input: example(), snapshot: snapshotOf(model) }).changes,
    []
  );
});

test('key topics: an update fills prompts, syncs the title and lines, never rewrites cards', () => {
  const data = example();
  const model = built(data);
  findShape(model, 'kt1_c0').text = 'WHERE WE ARE\n\nRewritten by the TPM.';
  const topic = at(data.key_topics, 0);
  topic.owner = 'Avery Lee and Jordan Park';
  topic.related = 'ISSB filers';
  topic.context = 'A newer draft.';
  data.key_topics.push({
    title: 'Double materiality rework',
    source: 'Written by the TPM',
    ask: 'Fund two engineers in Q1.',
  });
  const plan = update({ model, data });
  const change = (ref: string) => plan.changes.find((c) => c.ref === ref);
  assert.ok(change('kt2_pg:title') && change('kt2_pg:ask'));
  const owner = changeOf(plan, 'kt1_pg:owner');
  assert.deepEqual([owner.before, owner.after], ['Avery Lee', 'Avery Lee and Jordan Park']);
  assert.equal(
    changeOf(plan, 'kt1_pg:related').before,
    'ISSB filers on the regulatory reporting launch'
  );
  assert.equal(
    findShape(model, 'kt1_own').text,
    'Owner: Avery Lee and Jordan Park    Supports: ISSB filers'
  );
  assert.equal(findShape(model, 'kt1_c0').text, 'WHERE WE ARE\n\nRewritten by the TPM.');
  assert.deepEqual(
    plan.skipped.filter((s) => s.ref.startsWith('kt1')).map((s) => s.ref),
    ['kt1_pg:context']
  );
  assert.equal(findShape(model, 'kt2_ti').text, 'Double materiality rework');
  assert.equal(findShape(model, 'kt2_c2').text, 'ASK OF LEADERSHIP\n\nFund two engineers in Q1.');
  assert.equal(
    findShape(model, 'kt2_c1').text,
    'OPTIONS\n\n[Options considered, recommended option first]'
  );
  assert.equal(cell({ model, tableId: 's02_tb', row: 4, col: 1 }), 'Key topics (2)');
  assert.deepEqual(build.buildUpdate({ input: data, snapshot: snapshotOf(model) }).changes, []);
});

test('a slide the TPM added among the key topics counts as one in the agenda', () => {
  const model = built(example());
  const added: ModelPage = {
    objectId: 'added_pg',
    elements: [shape('added_ti', 'Design and research staffing')],
  };
  model.splice(model.findIndex((p) => p.objectId === 'kt1_pg') + 1, 0, added);
  const plan = update({ model, data: example() });
  assert.equal(cell({ model, tableId: 's02_tb', row: 4, col: 1 }), 'Key topics (2)');
  assert.equal(cell({ model, tableId: 's02_tb', row: 4, col: 3 }), '7–10');
  assert.equal(cell({ model, tableId: 's02_tb', row: 5, col: 3 }), '11');
  assert.ok(plan.slides.some((s) => s.label === 'Slide added in the deck (added_pg)'));
});

test('a deck built before the shorter text gets it from an update', () => {
  const model = built(example(), ['shorter slide text']);
  assert.equal(findShape(model, 's03_ti').text, 'Milestones Achieved since Previous Review');
  const plan = update({ model, data: example(), options: { only: ['text', 'appendix'] } });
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
    assert.equal(findShape(model, id).text, findShape(fresh, id).text, id);
  }
  assert.deepEqual(
    build.buildUpdate({ input: example(), snapshot: snapshotOf(model) }).changes,
    []
  );
});

test('an update deletes the gray notes an older deck has and drops the key from L1 eyebrows', () => {
  const model = built(example());
  const page = (id: string) =>
    must(
      model.find((p) => p.objectId === id),
      id
    );
  page('s03_pg').elements.push(shape('s03_nt', 'Dates from Jira, Nov 3, 2026.'));
  page('bd_pg').elements.push(shape('bd_nt', 'Board columns from the Oct BoD update.'));
  page('l1_01_pg').elements.push(shape('l1_01_src', 'Health and dates from Jira.'));
  findShape(model, 'l1_02_eb').text = 'SUSTAINABILITY  |  INITIATIVES  |  TPMO-1002';
  const kept = build.buildUpdate({
    input: example(),
    snapshot: snapshotOf(model),
    options: { keep: ['bd_nt'] },
  });
  assert.deepEqual(
    kept.kept.map((k) => k.ref),
    ['bd_nt']
  );
  const plan = update({ model, data: example() });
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
  assert.deepEqual(
    build.buildUpdate({ input: example(), snapshot: snapshotOf(model) }).changes,
    []
  );
});

test('an L2 another pillar builds is left off the slides and named in its L1 notes', () => {
  const data = example();
  const l1 = at(data.initiatives, 0);
  l1.excluded = [{ key: 'TPMO-1199', name: 'Managed Links', owner: 'R&P' }];
  assert.equal(errorsFor(data), '');
  const model = built(data);
  assert.ok(!/Managed Links/.test(findShape(model, 'l1_01_fc').text));
  assert.match(
    findShape(model, 'l1_01_pg_sn').text,
    /\nLinked to this L1 in Jira but owned by another pillar:\nManaged Links: TPMO-1199 \(R&P\)$/
  );
  Object.assign(l1, { excluded: [{ key: 'x', name: 'Managed Links' }] });
  const errors = errorsFor(data);
  assert.match(errors, /initiatives\[0\]\.excluded\[0\]\.key: expected a Jira key/);
  assert.match(errors, /initiatives\[0\]\.excluded\[0\]\.owner: required/);
});

test('an update merges an older board header, reads merged cells by column, and lands idempotent', () => {
  const model = built(example());
  const bd = findTable(model, 'bd_tb');
  delete bd.spans;
  bd.rows[0] = ['Initiative/Use Case (L1)', 'Board item', 'Board says', 'Now', 'Call'];
  const plan = update({ model, data: example(), options: { only: ['board'] } });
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
  assert.ok(findTable(model, 'bd_tb').spans?.['0:2']?.covered);
  const again = build.buildUpdate({
    input: example(),
    snapshot: snapshotOf(model),
    options: { only: ['board'] },
  });
  assert.deepEqual(again.changes, [], 'the merged header reads back as the builder wrote it');
  at(bd.rows, 2)[2] = 'GA · Feb';
  const edit = build.buildUpdate({
    input: example(),
    snapshot: snapshotOf(model),
    options: { only: ['board'] },
  });
  assert.deepEqual(
    edit.changes.map((c) => [c.ref, c.where]),
    [['bd_tb:2:2', 'Board roadmap check, row 2, Board says']],
    'body cells keep their own column names'
  );
});

test('deleting an unused key topic slide renumbers the agenda on an --only agenda update', () => {
  const model = built(example());
  const slides = (label: string) =>
    at(
      must(
        findTable(model, 's02_tb').rows.find((r) => at(r, 1).startsWith(label)),
        label
      ),
      3
    );
  const before = { topics: slides('Key topics'), appendix: slides('Appendix') };
  apply(model, [{ deleteObject: { objectId: 'kt3_pg' } }]);
  update({ model, data: example(), options: { only: ['agenda'] } });
  const [a, b] = before.topics.split('–').map(Number);
  assert.equal(slides('Key topics'), `${a}–${must(b) - 1}`);
  const [x, y] = before.appendix.split('–').map(Number);
  assert.equal(slides('Appendix'), `${must(x) - 1}–${must(y) - 1}`);
});

test('speaker notes carry every Jira key under a heading and keep the TPM text above it', () => {
  const model = built(example());
  const notes = (id: string) => findShape(model, `${id}_sn`).text;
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
    !findTable(model, 's03_tb')
      .rows.flat()
      .some((t) => /TPMO-/.test(t))
  );
  assert.ok(!/TPMO-/.test(findShape(model, 'l1_01_fc').text));
  findShape(model, 's03_pg_sn').text = `Open with the GA numbers.\n${notes('s03_pg')}`;
  const data = example();
  data.milestones.pop();
  const plan = update({ model, data, options: { only: ['notes'] } });
  assert.equal(at(plan.changes, 0).ref, 's03_pg:notes');
  assert.equal(
    notes('s03_pg'),
    [
      'Open with the GA numbers.',
      'Reference',
      'Dates from Jira, Nov 3, 2026.',
      'CSRD report builder: TPMO-1101',
    ].join('\n')
  );
  findShape(model, 'dm_pg_sn').text = 'Ask Dana to demo.';
  update({ model, data, options: { only: ['notes'] } });
  assert.equal(
    notes('dm_pg'),
    'Ask Dana to demo.\nReference\nLeads confirm each candidate and presenter.'
  );
  const snap = snapshotOf(model);
  for (const slide of snap.slides) {
    const notesPage = must(slide.slideProperties?.notesPage, 'notesPage');
    delete notesPage.pageElements;
  }
  const blind = build.buildUpdate({
    input: example(),
    snapshot: snap,
    options: { only: ['notes'] },
  });
  assert.deepEqual(blind.batches, []);
  assert.match(at(blind.skipped, 0).reason, /read left out the speaker notes/);
});

test('--only limits an update to the named sections', () => {
  const model = built(example());
  const data = example();
  at(data.previous_actions, 1).status = 'Done';
  at(data.demo_candidates, 0).ready = 'Nov 20';
  assert.ok(build.UPDATE_SECTIONS.includes('previous_actions'));
  const plan = update({ model, data, options: { only: ['previous_actions'] } });
  assert.deepEqual(
    plan.changes.map((c) => c.ref),
    ['s04_tb:2:3']
  );
  assert.equal(cell({ model, tableId: 'dm_tb', row: 1, col: 4 }), 'Now');
  assert.throws(
    () =>
      build.buildUpdate({
        input: data,
        snapshot: snapshotOf(model),
        options: { only: ['tables'] },
      }),
    /unknown section tables/
  );
});

test('an update stops on a deck it did not build, a changed L1 list, or a missing revision', () => {
  const model = built(example());
  const data = example();
  data.initiatives.pop();
  assert.throws(
    () => build.buildUpdate({ input: data, snapshot: snapshotOf(model) }),
    /appendix has 3 L1 slides and review.json has 2/
  );
  const swapped = example();
  swapped.initiatives.reverse();
  assert.throws(
    () => build.buildUpdate({ input: swapped, snapshot: snapshotOf(model) }),
    /appendix slide 1 is not TPMO-1003/
  );
  const foreign = snapshotOf(model);
  foreign.slides = foreign.slides.filter((s) => s.objectId !== 's10_pg');
  assert.throws(
    () => build.buildUpdate({ input: example(), snapshot: foreign }),
    /slide s10_pg is missing/
  );
  const noRevision = snapshotOf(model);
  delete noRevision.revisionId;
  assert.throws(
    () => build.buildUpdate({ input: example(), snapshot: noRevision }),
    /revisionId is missing/
  );
});

test('update text swaps skip shapes they cannot rewrite safely', () => {
  const model = built(example());
  findShape(model, 'dm_su').text = 'Demo Candidates';
  findShape(model, 's04_su').text = 'Line one\nLine two';
  const plan = build.buildUpdate({ input: example(), snapshot: snapshotOf(model) });
  assert.deepEqual(
    plan.skipped.map((s) => s.ref),
    ['s04_su', 'dm_su']
  );
  assert.ok(!plan.changes.some((c) => c.ref === 'dm_su' || c.ref === 's04_su'));
});

test('CLI update writes only batches with requests and the change list', (t) => {
  const dir = tmpDir(t, 'pillar-review-update-');
  const out = captureConsole(t);
  const model = built(example());
  at(findTable(model, 'bd_tb').rows, 2)[2] = 'Edited by hand.';
  const snap = join(dir, 'deck.json');
  writeFileSync(snap, JSON.stringify(snapshotOf(model, 'rev-9')));
  const args = ['--data', EXAMPLE, '--deck', snap, '--out-dir', dir];
  assert.equal(build.main(args), 0);
  let plan = readPlan(dir);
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
  plan = readPlan(dir);
  assert.deepEqual(plan.batches, []);
  assert.match(out.join('\n'), /--keep s03_tb:1:1 matched nothing that differs/);
  assert.equal(build.main(['--data', EXAMPLE, '--keep', 'x', '--out-dir', dir]), 2);
  assert.equal(build.main([...args, '--keep', 'not a ref']), 2);
  assert.equal(build.main([...args, '--keep', 'bd_tb:2:2,bd_tb:9']), 0, 'a removed row ref');
});

function asksData(): WithAsks {
  const asks: WithAsks['asks'] = {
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
  return { ...example(), asks };
}

function askRows(reqs: readonly DeckRequest[]): string[][] {
  return [1, 2, 3, 4, 5, 6].map((n) => insertedText({ reqs, objectId: 'ak_tb', row: n }));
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
  const copy = must(
    bodies(structure, 'duplicateObject').find((r) => r.objectIds['s10_pg'] === 'ak_pg'),
    'asks copy'
  );
  assert.equal(copy.objectId, 's10_pg');
  assert.equal(copy.objectIds['s10_tb'], 'ak_tb');
  const move = must(
    bodies(structure, 'updateSlidesPosition').find((r) => r.slideObjectIds[0] === 'ak_pg'),
    'asks move'
  );
  assert.equal(move.insertionIndex, 5);
  const rows = bodies(structure, 'insertTableRows').map((r) => [r.tableObjectId, r.number]);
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
  const agenda = insertedText({ reqs: requests(deck, 'agenda'), objectId: 's02_tb' });
  const inserted = bodies(
    requests(deck, 'structure: table rows and appendix slides'),
    'insertTableRows'
  ).filter((r) => r.tableObjectId === 's02_tb');
  assert.equal(
    inserted.reduce((n, r) => n + r.number, 0),
    1
  );
  const at0 = agenda.indexOf('Board roadmap, key efforts and asks of Sustainability');
  assert.ok(at0 >= 0);
  assert.deepEqual(agenda.slice(at0, at0 + 3), [
    'Board roadmap, key efforts and asks of Sustainability',
    '~10 min',
    '4–6',
  ]);
  const appendix = must(
    tokenRequests(asksData()).find((r) => r.containsText.text === '{{APPENDIX_SLIDES}}')
  );
  assert.equal(appendix.replaceText, '14–17');
});

test('asks rows group by the asking pillar, most urgent pillar and ask first', () => {
  const reqs = requests(build.buildDeck(asksData()), 'asks table');
  assert.deepEqual(insertedText({ reqs, objectId: 'ak_tb', row: 0 }), [
    'Asked by',
    'Ask',
    'Need by',
    'Forecast (cone)',
    'Status',
  ]);
  const rowsOf = (n: number) => insertedText({ reqs, objectId: 'ak_tb', row: n });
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
  const style = (row: number, col: number) => styleAt({ reqs, row, col });
  const colour = (row: number, col: number) => themeColor(style(row, col).style);
  assert.equal(colour(1, 2), 'ACCENT5');
  assert.equal(style(1, 2).style.bold, true);
  assert.equal(colour(1, 4), 'ACCENT5');
  assert.equal(style(1, 4).style.link?.url, 'https://cone.example.com/exec#forecast/TPMO-1584');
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
  assert.equal(
    columnWidths(reqs).reduce((a, b) => a + b, 0),
    8046720,
    'the columns keep the product review table width'
  );
});

test('the asks subtitle outlines asks that are logged but not committed', () => {
  const text = requests(build.buildDeck(asksData()), 'shorter slide text').map((r) =>
    must(r.replaceAllText, 'replaceAllText')
  );
  const onSlide = text.filter((r) => r.pageObjectIds?.[0] === 'ak_pg').map((r) => r.replaceText);
  assert.deepEqual(onSlide, [
    'Asks of Sustainability',
    'Committed asks from other pillars, against their need-by dates. 1 more logged, not committed.',
  ]);
});

test('the asks plan lists what needs attention, missing tickets, and uncommitted asks', () => {
  const asks = must(build.buildDeck(asksData()).asks, 'asks plan');
  assert.equal(asks.committed, 6);
  assert.deepEqual(asks.byStatus, {
    'At risk · beyond cone': 1,
    'Ticket missing': 1,
    'On track': 1,
    'At risk · needs optimistic': 1,
    Delivered: 1,
    'No child tickets': 1,
  });
  assert.deepEqual(
    asks.needAttention.map((a) => [a.ask, a.beyondCone, a.needsOptimistic]),
    [
      ['Left-nav nesting for Carbon', true, false],
      ['Request access for supporting docs', false, true],
    ]
  );
  assert.deepEqual(asks.missingTickets, [
    { ask: 'Projects-aware DPE/APE', from: 'Financial Reporting', needBy: '2026-12-31' },
  ]);
  assert.deepEqual(asks.notCommitted, [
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
  const notes = findShape(model, 'ak_pg_sn').text;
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
  const plan = (date: string) => {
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
  at(items, 0).ask = 'TPMO-1579 carbon';
  at(items, 1).l2 = 'carbon';
  Object.assign(at(items, 2), { state: 'late' });
  at(items, 3).ticket = 'TPMO-1';
  at(items, 4).verdict = '';
  const last = at(items, 5);
  last.need_by = '';
  last.cone_url = 'http://cone.example.com';
  last.forecast = { earliest: 'soon', average: '2026-12-01', latest: '' };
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
  const template = at(data.asks.items, 2);
  data.asks.items = Array.from({ length: build.ASK_MAX_ROWS + 1 }, () => ({
    ...template,
    forecast: {},
  }));
  data.asks.not_committed = [{ ask: '', from: 'AI & Automation', quarter: 'Q1 2027 and later' }];
  const errors = errorsFor(data);
  assert.match(errors, /asks\.items: at most 8 rows fit/);
  assert.match(errors, /asks\.items\[0\]\.forecast\.average: required: the verdict compares it/);
  assert.match(errors, /asks\.not_committed\[0\]\.ask: required/);
  assert.match(errors, /asks\.not_committed\[0\]\.quarter: longer than 12 characters/);

  const missing = asksData();
  Object.assign(missing, { asks: {} });
  assert.match(errorsFor(missing), /asks\.items: expected at least one committed ask/);
  const wrongShape = asksData();
  Object.assign(wrongShape, { asks: [] });
  assert.match(errorsFor(wrongShape), /asks: expected an object with items/);
  const noTicket = asksData();
  at(noTicket.asks.items, 0).ticket = '';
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
    {
      ask: 'b',
      from: 'X',
      l2: 'TPMO-1',
      need_by: '2026-12-02',
      verdict: 'at_risk',
      state: 'forecast',
    },
    {
      ask: 'a',
      from: 'X',
      l2: 'TPMO-1',
      need_by: '2026-12-01',
      verdict: 'at_risk',
      state: 'forecast',
    },
    { ask: 'n', from: 'X', l2: 'TPMO-1', need_by: '', verdict: '', state: 'forecast' },
  ]);
  assert.deepEqual(
    days.map((r) => r.ask),
    ['a', 'b', 'n']
  );
});

test('an update adds the asks slide to a deck built without it, then lands idempotent', () => {
  const model = built(example());
  const data = asksData();
  const plan = update({ model, data, options: { only: ['asks', 'agenda'] } });
  assert.ok(
    plan.changes.some((c) => c.ref === 'ak_pg' && /New slide after Key efforts/.test(c.after))
  );
  assert.equal(cell({ model, tableId: 'ak_tb', row: 1, col: 4 }), 'At risk · beyond cone');
  assert.equal(
    cell({ model, tableId: 'ak_tb', row: 6, col: 1 }),
    'Solution creation for NextGen Carbon'
  );
  assert.equal(must(plan.asks, 'asks plan').committed, 6);
  const again = build.buildUpdate({
    input: data,
    snapshot: snapshotOf(model),
    options: { only: ['asks', 'agenda'] },
  });
  assert.deepEqual(again.changes, []);
});

test('an update rewrites a changed ask verdict and removes a delivered-and-dropped row', () => {
  const data = asksData();
  const model = built(data);
  const next = asksData();
  const changed = at(next.asks.items, 2);
  changed.verdict = 'on_track';
  changed.needs_optimistic = false;
  next.asks.items.splice(1, 1);
  const plan = update({ model, data: next, options: { only: ['asks'] } });
  const refs = plan.changes.map((c) => c.ref);
  assert.ok(refs.some((r) => r.startsWith('ak_tb:')));
  assert.equal(cell({ model, tableId: 'ak_tb', row: 5, col: 4 }), 'On track');
  assert.equal(
    findTable(model, 'ak_tb').rows.length,
    6,
    'five asks and the header remain after one row is removed'
  );
  const slidesPlan = build.buildUpdate({
    input: next,
    snapshot: snapshotOf(model),
    options: { only: ['asks'] },
  });
  assert.deepEqual(slidesPlan.changes, []);
});

test('CLI writes the asks summary and the pre-read day into plan.json', (t) => {
  const dir = tmpDir(t, 'pillar-review-asks-');
  t.mock.method(process.stdout, 'write', () => true);
  const data = join(dir, 'review.json');
  writeFileSync(data, JSON.stringify(asksData()));
  assert.equal(build.main(['--data', data, '--out-dir', join(dir, 'new')]), 0);
  const plan = readPlan(join(dir, 'new'));
  const asks = must(plan.asks, 'asks plan');
  assert.equal(asks.committed, 6);
  assert.equal(at(asks.missingTickets, 0).ask, 'Projects-aware DPE/APE');
  assert.equal(plan.preRead.sendBy, '2026-11-03');
  const plain = join(dir, 'plain.json');
  writeFileSync(plain, JSON.stringify(example()));
  assert.equal(build.main(['--data', plain, '--out-dir', join(dir, 'plain')]), 0);
  assert.equal(readPlan(join(dir, 'plain')).asks, null);
  const model = built(asksData());
  const snap = join(dir, 'deck.json');
  writeFileSync(snap, JSON.stringify(snapshotOf(model, 'rev-3')));
  assert.equal(build.main(['--data', data, '--deck', snap, '--out-dir', join(dir, 'up')]), 0);
  assert.equal(must(readPlan(join(dir, 'up')).asks, 'asks plan').committed, 6);
});

test('an overdue ask reads Overdue whatever its verdict, but a delivered one does not', () => {
  const data = asksData();
  const items = data.asks.items;
  items[0] = { ...at(items, 0), overdue: true };
  items[1] = { ...at(items, 1), overdue: true };
  const deck = build.buildDeck(data);
  const reqs = requests(deck, 'asks table');
  const rows = askRows(reqs);
  const row = (ask: string) =>
    must(
      rows.find((r) => r.includes(ask)),
      ask
    );
  assert.equal(row('Solution creation for NextGen Carbon').at(-1), 'Overdue');
  assert.equal(row('Script IAM scopes').at(-1), 'Delivered');
  const overdueAt = rows.findIndex((r) => r.includes('Solution creation for NextGen Carbon')) + 1;
  const needBy = styleAt({ reqs, row: overdueAt, col: 2 }).style;
  assert.equal(themeColor(needBy), 'ACCENT5');
  assert.equal(needBy.bold, true);
  const asks = must(deck.asks, 'asks plan');
  assert.equal(asks.byStatus['Overdue'], 1);
  assert.equal(asks.byStatus['Delivered'], 1);
  const attention = asks.needAttention.map((a) => [a.ask, a.overdue]);
  assert.deepEqual(attention[0], ['Solution creation for NextGen Carbon', true]);
  assert.ok(!attention.some(([ask]) => ask === 'Script IAM scopes'));
});

test('a done ticket or a missing one is never Overdue, even with the flag set', () => {
  const data = asksData();
  const items = data.asks.items;
  items[1] = { ...at(items, 1), verdict: 'unknown', overdue: true };
  items[3] = { ...at(items, 3), need_by: '2026-10-01', overdue: true };
  const deck = build.buildDeck(data);
  const reqs = requests(deck, 'asks table');
  const rows = askRows(reqs);
  const rowOf = (ask: string) => rows.findIndex((r) => r.includes(ask));
  assert.equal(at(rows, rowOf('Script IAM scopes')).at(-1), 'Delivered');
  assert.equal(at(rows, rowOf('Projects-aware DPE/APE')).at(-1), 'Ticket missing');
  const needBy = (ask: string) => styleAt({ reqs, row: rowOf(ask) + 1, col: 2 }).style;
  assert.equal(themeColor(needBy('Projects-aware DPE/APE')), 'DARK2');
  assert.equal(needBy('Script IAM scopes').bold, false);
  const attention = must(deck.asks, 'asks plan').needAttention.map((a) => a.ask);
  assert.ok(!attention.includes('Script IAM scopes'));
  assert.ok(!attention.includes('Projects-aware DPE/APE'));
});

test('a delivered-late ask the cone left in forecast state shows its done day', () => {
  const data = asksData();
  data.asks.items[4] = {
    ...at(data.asks.items, 4),
    verdict: 'delivered_late',
    delivered_on: '2027-04-02',
  };
  const deck = build.buildDeck(data);
  const rows = askRows(requests(deck, 'asks table'));
  const late = must(rows.find((r) => r.includes('Enhanced MCP integration')));
  assert.ok(late.includes(`Done ${build.formatDate('2027-04-02', 'day')}`), late.join(' | '));
  assert.equal(late.at(-1), 'Delivered late');
});

test('an overdue ask reads Overdue in red, ranks with the asks out of reach, and is in the plan', () => {
  const data = asksData();
  data.asks.items[0] = {
    ...at(data.asks.items, 0),
    state: 'no_children',
    verdict: 'at_risk',
    beyond_cone: true,
    overdue: true,
  };
  const deck = build.buildDeck(data);
  const reqs = requests(deck, 'asks table');
  const rows = askRows(reqs);
  assert.deepEqual(at(rows, 0).at(-1), 'Overdue');
  assert.equal(at(rows, 0)[1], 'Solution creation for NextGen Carbon');
  assert.equal(themeColor(styleAt({ reqs, row: 1, col: 4 }).style), 'ACCENT5');
  const asks = must(deck.asks, 'asks plan');
  assert.equal(at(asks.needAttention, 0).overdue, true);
  assert.deepEqual(asks.needAttention.map((a) => a.ask).slice(0, 2), [
    'Solution creation for NextGen Carbon',
    'Left-nav nesting for Carbon',
  ]);
  const flag = asksData();
  Object.assign(at(flag.asks.items, 0), { overdue: 'yes' });
  assert.match(errorsFor(flag), /asks\.items\[0\]\.overdue: expected true or false/);
});

// ── The CLI as a process, against output recorded before the TypeScript port ──

interface GoldenRun {
  name: string;
  args: string[];
  status: number;
  stdout: string;
  stderr: string;
}

test('the CLI reproduces every recorded run byte for byte', (t) => {
  const runs = readJson(
    join(GOLDEN, 'cli.json'),
    isArrayOf(
      hasFields<GoldenRun>({
        name: isString,
        args: isArrayOf(isString),
        status: isNumber,
        stdout: isString,
        stderr: isString,
      })
    ),
    'cli.json'
  );
  assert.equal(runs.length, 25);
  for (const run of runs) {
    const out = join(tmpDir(t, 'pillar-golden-'), 'out');
    const args = run.args.map((a) => (a === '<out>' ? out : a));
    const result = spawnSync(process.execPath, [SCRIPT, ...args], { cwd: SKILL, encoding: 'utf8' });
    const scrub = (s: string) => s.split(out).join('<out>');
    assert.equal(result.status, run.status, run.name);
    assert.equal(scrub(result.stdout), run.stdout, run.name);
    assert.equal(scrub(result.stderr), run.stderr, run.name);
    const want = join(GOLDEN, run.name);
    if (!existsSync(want)) {
      assert.equal(existsSync(out), false, `${run.name} writes no output`);
      continue;
    }
    const files = readdirSync(want).sort();
    assert.deepEqual(readdirSync(out).sort(), files, run.name);
    for (const file of files) {
      assert.equal(
        readFileSync(join(out, file), 'utf8'),
        readFileSync(join(want, file), 'utf8'),
        `${run.name}/${file}`
      );
    }
  }
});

test('the usage text names the TypeScript script', () => {
  const result = spawnSync(process.execPath, [SCRIPT, '--help'], { cwd: SKILL, encoding: 'utf8' });
  assert.equal(result.status, 0);
  assert.match(result.stdout, /node scripts\/build_requests\.ts --data/);
  assert.doesNotMatch(result.stdout, /build_requests\.js/);

  function reviewJsonDoc(): string {
    return readFileSync(join(SKILL, 'references', 'review_json.md'), 'utf8');
  }

  test('the asks status list in review_json.md matches every status the slide can show', () => {
    const sentence = reviewJsonDoc().match(/and the status as (.+?)\. Each `not_committed/);
    assert.ok(sentence, 'review_json.md has no "the status as ..." list for asks');
    const documented = must(sentence[1]).split(/, or |, /);
    const base = at(asksData().asks.items, 0);
    const forecast = { earliest: '2026-11-01', average: '2026-11-10', latest: '2026-11-15' };
    const cases: Ask[] = [
      { ...base, state: 'no_ticket', ticket: '', verdict: 'unknown' },
      { ...base, state: 'not_found', ticket: '', verdict: 'unknown' },
      { ...base, state: 'cancelled', verdict: '' },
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
      const reqs = requests(build.buildDeck(data), 'asks table');
      return must(insertedText({ reqs, objectId: 'ak_tb', row: 1 }).at(-1));
    });
    assert.equal(new Set(labels).size, cases.length, `each case shows its own label: ${labels}`);
    const sorted = (list: readonly string[]) => [...new Set(list)].sort();
    assert.deepEqual(sorted(labels), sorted(build.ASK_STATUS_LABELS), 'a case per askStatus label');
    assert.deepEqual(sorted(documented), sorted(labels), 'review_json.md lists each label once');
    assert.equal(documented.length, labels.length, 'review_json.md lists each label once');
  });

  test('askStatus takes every label from an ASK_STATUS entry, so ASK_STATUS_LABELS stays the whole list', () => {
    const source = readFileSync(SCRIPT, 'utf8');
    const start = source.indexOf('function askStatus(it: Ask)');
    const end = source.indexOf('function askForecast(', start);
    assert.ok(start > 0 && end > start, 'askStatus is no longer found in build_requests.ts');
    const body = source.slice(start, end);
    const returns = body.match(/return \[[^\n]*\];/g) ?? [];
    assert.ok(returns.length > 0, 'askStatus has no return [label, colour]');
    for (const line of returns) {
      const label = line.slice('return ['.length).replace(/, '[A-Z0-9]+'\];$/, '');
      assert.match(
        label,
        /^(ASK_STATUS\.\w+|parseDate\(it\.need_by\) \? ASK_STATUS\.\w+ : ASK_STATUS\.\w+)$/,
        `askStatus returns a label that is not an ASK_STATUS entry: ${line}`
      );
    }
    const literals: string[] = body.match(/'[^'\n]*'|"[^"\n]*"/g) ?? [];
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
    Object.assign(at(data.initiatives, 0), {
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
});
