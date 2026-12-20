import assert from 'node:assert/strict';
import { test } from 'node:test';

import { buildDeck } from '../scripts/build_new.ts';
import { buildUpdate } from '../scripts/build_update.ts';
import { preReadPlan } from '../scripts/deck_plans.ts';
import { ASK_MAX_ROWS } from '../scripts/review_schema.ts';
import { orderAsks } from '../scripts/table_rows.ts';
import { formatDate } from '../scripts/text_utils.ts';
import {
  at,
  bodies,
  columnWidths,
  errorsFor,
  example,
  insertedText,
  must,
  requests,
  styleAt,
  themeColor,
} from './build_fixtures.ts';
import {
  askRows,
  asksData,
  built,
  cell,
  findShape,
  findTable,
  snapshotOf,
  tokenRequests,
  update,
} from './deck_model.ts';

test('asks are optional: a review without them builds the same deck as before', () => {
  const deck = buildDeck(example());
  assert.equal(deck.asks, null);
  assert.equal(
    deck.slides.some((s) => s.objectId === 'ak_pg'),
    false
  );
});

test('the asks slide copies the product review slide after key efforts and joins the agenda', () => {
  const deck = buildDeck(asksData());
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
  const reqs = requests(buildDeck(asksData()), 'asks table');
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
  const reqs = requests(buildDeck(asksData()), 'asks table');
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
  const text = requests(buildDeck(asksData()), 'shorter slide text').map((r) =>
    must(r.replaceAllText, 'replaceAllText')
  );
  const onSlide = text.filter((r) => r.pageObjectIds?.[0] === 'ak_pg').map((r) => r.replaceText);
  assert.deepEqual(onSlide, [
    'Asks of Sustainability',
    'Committed asks from other pillars, against their need-by dates. 1 more logged, not committed.',
  ]);
});

test('the asks plan lists what needs attention, missing tickets, and uncommitted asks', () => {
  const asks = must(buildDeck(asksData()).asks, 'asks plan');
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
    return buildDeck(data).preRead;
  };
  assert.deepEqual(plan('2026-11-25'), {
    sendBy: '2026-11-24',
    sendByLabel: 'Tuesday, November 24, 2026',
  });
  assert.equal(plan('2026-11-23').sendBy, '2026-11-20', 'a Monday review: the Friday before');
  assert.equal(plan('2026-11-22').sendBy, '2026-11-20', 'a Sunday date skips the weekend too');
  assert.throws(() => preReadPlan('11/25/2026'), /not a YYYY-MM-DD date: 11\/25\/2026/);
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
  data.asks.items = Array.from({ length: ASK_MAX_ROWS + 1 }, () => ({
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
  const rows = orderAsks(asksData().asks.items);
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
  const days = orderAsks([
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
  const again = buildUpdate({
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
  const slidesPlan = buildUpdate({
    input: next,
    snapshot: snapshotOf(model),
    options: { only: ['asks'] },
  });
  assert.deepEqual(slidesPlan.changes, []);
});

test('an overdue ask reads Overdue whatever its verdict, but a delivered one does not', () => {
  const data = asksData();
  const items = data.asks.items;
  items[0] = { ...at(items, 0), overdue: true };
  items[1] = { ...at(items, 1), overdue: true };
  const deck = buildDeck(data);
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
  const deck = buildDeck(data);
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
  const deck = buildDeck(data);
  const rows = askRows(requests(deck, 'asks table'));
  const late = must(rows.find((r) => r.includes('Enhanced MCP integration')));
  assert.ok(late.includes(`Done ${formatDate('2027-04-02', 'day')}`), late.join(' | '));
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
  const deck = buildDeck(data);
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

export interface GoldenRun {
  name: string;
  args: string[];
  status: number;
  stdout: string;
  stderr: string;
}
