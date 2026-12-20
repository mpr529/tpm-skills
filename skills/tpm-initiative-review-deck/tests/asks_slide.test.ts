import assert from 'node:assert/strict';
import * as childProcess from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { test } from 'node:test';

import { defined } from '../../../scripts/assert-defined.ts';
import { isRecord, isUnknown, parseJson, readJson } from '../../../scripts/test-json.ts';
import { httpsLink, mergeInputs } from '../scripts/merge_inputs.ts';
import { type Ask, type Asks, trimText } from '../scripts/review_model.ts';
import { rgbColor } from '../scripts/slides_api.ts';
import type { RgbColor, Slide } from '../scripts/slides_api.ts';
import { buildDeck } from '../scripts/slides_requests.ts';
import { assertReviewData, validate } from '../scripts/validate.ts';

const AUTHOR_IN_PER_EMU = 13.33 / 9144000;

const FIXTURES = path.join(import.meta.dirname, 'fixtures');
const EXTRACT = path.join(import.meta.dirname, '../scripts/extract_jira.ts');
const PALETTE = new Set([
  'FCF4E8',
  'FFFFFF',
  '333333',
  '0074E8',
  '8C4CBD',
  '66CC66',
  'FBAD17',
  'C0392B',
  '1F7A3D',
  'FFF1BF',
]);

function extract(): unknown {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asks-'));
  const out = path.join(dir, 'extract.json');
  const run = childProcess.spawnSync(
    process.execPath,
    [
      EXTRACT,
      '--initiative-key',
      'TPMO-9001',
      '--generated',
      '2026-11-03',
      '--out',
      out,
      path.join(FIXTURES, 'jira_initiative.json'),
      path.join(FIXTURES, 'jira_epics.json'),
    ],
    { encoding: 'utf8' }
  );
  assert.equal(run.status, 0, run.stderr);
  return parseJson(fs.readFileSync(out, 'utf8'), isUnknown, 'extract.json');
}

function authored(): Record<string, unknown> {
  return readJson(path.join(FIXTURES, 'authored.json'), isRecord, 'authored.json');
}

function ask(id: string, over: Partial<Ask> = {}): Ask {
  return {
    id,
    row: Number(id.slice(1)) || null,
    direction: 'in',
    status: 'Committed',
    asking_pillar: 'Sustainability',
    l2: 'TPMO-5001',
    l2_name: 'Carbon BI',
    need: 'Cube support for the new Carbon data model so BI can read it',
    need_by: '2026-12-31',
    need_by_text: null,
    team: 'Cube',
    dependent_pillar: 'Data Foundation',
    ticket: 'CUBE-11',
    ticket_status: 'New',
    flags: [],
    needs_point: false,
    ...over,
  };
}

function asksFile(rows: Ask[], over: Partial<Asks> = {}): Asks {
  const file = {
    source: 'P&T Pillar to Pillar Asks List',
    sheet_url: 'https://docs.google.com/spreadsheets/d/example/edit',
    read_on: '2026-11-03',
    initiative_key: 'TPMO-9001',
    pillar: 'Data Foundation',
    teams: ['Cube'],
    label: 'df-ask',
    outbound: rows.filter((r) => r.direction === 'out'),
    inbound: rows.filter((r) => r.direction === 'in'),
    counts: { completed: 1, other_inbound: 3 },
    label_not_on_list: [{ key: 'SUS-651', summary: 'CRR', status: 'New' }],
    ...over,
  };
  return file;
}

const FLAGGED = ask('A4', { flags: ['NOT STARTED'], needs_point: true });
const WE_NEED = ask('A9', {
  direction: 'out',
  asking_pillar: 'Data Foundation',
  team: 'Auth & Administration',
  dependent_pillar: 'Frameworks',
  ticket: 'WADMIN-1',
  ticket_status: 'In Progress',
  status: 'Not Committed',
  flags: ['NOT COMMITTED'],
  needs_point: true,
});
const HYGIENE = ask('A31', { ticket: 'DPLT-9', ticket_status: 'Closed', flags: ['DONE IN JIRA'] });
const POINTS = {
  A4: 'Cube has not started; confirm a start or Carbon BI slips to Q1',
  A9: 'Auth to recommit, or we drop agent permissions from Q1',
};

function data(asks?: Asks, patch: Record<string, unknown> = {}): Record<string, unknown> {
  const ids = new Set(
    asks ? [...asks.outbound, ...asks.inbound].map((x) => x.id) : Object.keys(POINTS)
  );
  const points = Object.fromEntries(Object.entries(POINTS).filter(([id]) => ids.has(id)));
  const merged = mergeInputs({
    extract: extract(),
    authored: { ...authored(), ask_points: points, ...patch },
  });
  if (asks !== undefined) merged['asks'] = asks;
  merged['jira_base_url'] = merged['jira_base_url'] || 'https://jira.example.com';
  return merged;
}

function texts(slide: Slide): string {
  return slide.requests
    .filter((r) => r.insertText)
    .map((r) => defined(r.insertText).text)
    .join('\n');
}

function build(d: Record<string, unknown>) {
  assertReviewData(d, (errors) => assert.fail(errors.join('\n')));
  const { deck, slideTitles } = buildDeck(d);
  return { deck, slideTitles };
}

test('without an asks file the deck has no asks slide and names three pre-read sections', () => {
  const { deck, slideTitles } = build(data(undefined, { ask_points: undefined }));
  assert.ok(!slideTitles.includes('Cross-team asks'));
  assert.match(texts(defined(deck.slides[0])), /Read the three pre-read sections/);
});

test('the asks slide follows the risks slide as a pre-read and is listed on the how-to slide', () => {
  const { deck, slideTitles } = build(data(asksFile([HYGIENE, FLAGGED, WE_NEED])));
  const i = slideTitles.indexOf('Cross-team asks');
  assert.equal(slideTitles[i - 1], 'Risks that span capabilities');
  assert.equal(slideTitles[i + 1], 'Concerns, asks and FYIs');
  const intro = texts(defined(deck.slides[0]));
  assert.match(intro, /Read the four pre-read sections/);
  assert.match(intro, /Cross-team asks/);
  assert.match(texts(defined(deck.slides[i])), /PRE-READ - before the review/);
});

test('flagged asks come first, each with a yellow italic talking point, and the leads get a prompt', () => {
  const d = data(asksFile([HYGIENE, FLAGGED, WE_NEED]));
  const { deck, slideTitles } = build(d);
  const slide = defined(deck.slides[slideTitles.indexOf('Cross-team asks')]);
  const body = texts(slide);
  assert.ok(body.indexOf('WADMIN-1') < body.indexOf('CUBE-11'), 'we-need flagged row first');
  assert.ok(body.indexOf('CUBE-11') < body.indexOf('DPLT-9'), 'hygiene row last');
  [
    'NOT STARTED',
    'NOT COMMITTED',
    'DONE IN JIRA',
    'Talking point · draft',
    'List row 4',
    'Jira: New',
  ].forEach((t) => assert.ok(body.includes(t), `slide shows ${t}`));
  assert.ok(body.includes(POINTS.A4));
  assert.match(body, /\[Leads: for each red or orange ask/);
  const todo = JSON.stringify(rgbColor('FFF1BF'));
  const yellow = slide.requests.filter(
    (r) =>
      r.updateTableCellProperties &&
      r.updateTableCellProperties.tableRange &&
      JSON.stringify(
        r.updateTableCellProperties.tableCellProperties.tableCellBackgroundFill.solidFill.color
          .rgbColor
      ) === todo
  );
  assert.equal(yellow.length, 2, 'two talking-point cells are yellow');
  const italic = slide.requests.filter(
    (r) => r.updateTextStyle && r.updateTextStyle.style.italic && r.updateTextStyle.cellLocation
  );
  assert.equal(italic.length, 2, 'only the two drafted talking points are italic');
  const links = slide.requests.filter((r) => r.updateTextStyle && r.updateTextStyle.style.link);
  assert.ok(
    links.some((r) =>
      defined(defined(r.updateTextStyle).style.link).url.endsWith('/browse/CUBE-11')
    )
  );
  assert.ok(
    links.some((r) =>
      defined(defined(r.updateTextStyle).style.link).url.includes('docs.google.com')
    )
  );
});

test('the footnote counts completed, other and label-only asks', () => {
  const { deck, slideTitles } = build(data(asksFile([FLAGGED])));
  const body = texts(defined(deck.slides[slideTitles.indexOf('Cross-team asks')]));
  assert.match(body, /1 completed left out\./);
  assert.match(body, /3 other open asks of Data Foundation are not tied to this initiative\./);
  assert.match(body, /df-ask in Jira but not on the list: SUS-651\./);
});

test('more than six asks show six rows and count the rest', () => {
  const rows = Array.from({ length: 10 }, (_, i) => ask(`A${10 + i}`));
  const { deck, slideTitles } = build(data(asksFile(rows), { ask_points: {} }));
  const body = texts(defined(deck.slides[slideTitles.indexOf('Cross-team asks')]));
  assert.ok(body.includes('List row 15'));
  assert.ok(!body.includes('List row 16'));
  assert.match(body, /\+4 more on the list\./);
});

test('no asks shows a plain statement instead of an empty table', () => {
  const { deck, slideTitles } = build(data(asksFile([]), { ask_points: {} }));
  const body = texts(defined(deck.slides[slideTitles.indexOf('Cross-team asks')]));
  assert.match(body, /No open asks on the P&T Pillar to Pillar Asks List touch TPMO-9001/);
  assert.ok(!/\[Leads: for each red/.test(body));
});

test('a flagged ask without a talking point, or a point for an unknown ask, is refused', () => {
  const missing = validate(data(asksFile([FLAGGED]), { ask_points: {} }));
  assert.ok(missing.some((e) => e.includes('ask_points.A4 is required (NOT STARTED)')));
  const unknown = validate(data(asksFile([FLAGGED]), { ask_points: { ...POINTS, A99: 'x' } }));
  assert.ok(unknown.some((e) => e.includes('ask_points.A99 is not an ask')));
  const long = validate(data(asksFile([FLAGGED]), { ask_points: { A4: 'x'.repeat(71) } }));
  assert.ok(long.some((e) => e.includes('keep it to 70')));
  const wrongKey = validate(data(asksFile([FLAGGED], { initiative_key: 'TPMO-1' })));
  assert.ok(wrongKey.some((e) => e.includes('asks is for TPMO-1, not TPMO-9001')));
  const noFile = validate(data(undefined));
  assert.ok(noFile.some((e) => e.includes('ask_points needs the asks file')));
});

test('a short label replaces the trimmed ask text and is held to 70 characters', () => {
  const d = data(asksFile([FLAGGED]), { ask_short: { A4: 'Cube support for Carbon BI' } });
  const { deck, slideTitles } = build(d);
  const slide = defined(deck.slides[slideTitles.indexOf('Cross-team asks')]);
  assert.match(texts(slide), /Cube support for Carbon BI/);
  const tooLong = validate(data(asksFile([FLAGGED]), { ask_short: { A4: 'y'.repeat(71) } }));
  assert.ok(tooLong.some((e) => e.includes('ask_short.A4 must be 1–70 characters')));
  assert.equal(trimText('alpha beta gamma delta epsilon', 20), 'alpha beta gamma…');
  assert.equal(trimText('short enough', 20), 'short enough');
});

test('an ask with a blank Dependency and no ticket shows a yellow bracketed box', () => {
  const blank = ask('A7', {
    ticket: null,
    ticket_status: null,
    need: '[Dependency not written on the list]',
    need_missing: true,
  });
  const { deck, slideTitles } = build(data(asksFile([blank])));
  const slide = defined(deck.slides[slideTitles.indexOf('Cross-team asks')]);
  assert.match(texts(slide), /\[Dependency not written on the list\]/);
  const todo = JSON.stringify(rgbColor('FFF1BF'));
  const yellow = slide.requests.filter(
    (r) =>
      r.updateTableCellProperties &&
      JSON.stringify(
        r.updateTableCellProperties.tableCellProperties.tableCellBackgroundFill.solidFill.color
          .rgbColor
      ) === todo
  );
  assert.equal(yellow.length, 1, 'only the blank ask cell is yellow');
  assert.equal(
    defined(defined(defined(yellow[0]).updateTableCellProperties).tableRange).location.columnIndex,
    1
  );
  const named = build(data(asksFile([blank]), { ask_short: { A7: 'Cube support for Carbon BI' } }));
  const namedSlide = defined(named.deck.slides[named.slideTitles.indexOf('Cross-team asks')]);
  assert.ok(
    !namedSlide.requests.some(
      (r) =>
        r.updateTableCellProperties &&
        JSON.stringify(
          r.updateTableCellProperties.tableCellProperties.tableCellBackgroundFill.solidFill.color
            .rgbColor
        ) === todo
    ),
    'a short label written by the agent clears the yellow'
  );
});

function yellowCells(slide: Slide) {
  const todo = JSON.stringify(rgbColor('FFF1BF'));
  return slide.requests.filter(
    (r) =>
      r.updateTableCellProperties &&
      JSON.stringify(
        r.updateTableCellProperties.tableCellProperties.tableCellBackgroundFill.solidFill.color
          .rgbColor
      ) === todo
  );
}

test('a blank Dependency with an unfetched ticket starts its cell with the bracket', () => {
  const blank = ask('A8', { need: '[Dependency not written on the list]', need_missing: true });
  const { deck, slideTitles } = build(data(asksFile([blank])));
  const slide = defined(deck.slides[slideTitles.indexOf('Cross-team asks')]);
  const body = texts(slide);
  const cell = body.slice(body.indexOf('[Dependency not written on the list]'));
  assert.ok(cell.startsWith('[Dependency not written on the list]  CUBE-11'), cell.slice(0, 60));
  assert.equal(yellowCells(slide).length, 1);
  const links = slide.requests.filter((r) => r.updateTextStyle && r.updateTextStyle.style.link);
  assert.ok(
    links.some((r) =>
      defined(defined(r.updateTextStyle).style.link).url.endsWith('/browse/CUBE-11')
    )
  );
});

test('list text that happens to start with a bracket is not a placeholder', () => {
  const real = ask('A6', { need: '[Carbon] BI read access' });
  const { deck, slideTitles } = build(data(asksFile([real])));
  const slide = defined(deck.slides[slideTitles.indexOf('Cross-team asks')]);
  assert.match(texts(slide), /CUBE-11 {2}\[Carbon\] BI read access/);
  assert.equal(yellowCells(slide).length, 0);
});

test('the asks slide stays on the page and inside the Workiva palette', () => {
  const rows = Array.from({ length: 6 }, (_, i) =>
    ask(`A${20 + i}`, { flags: ['NOT STARTED', 'NOT LINKED', 'OWNER UNCLEAR'], needs_point: true })
  );
  const points = Object.fromEntries(rows.map((r) => [r.id, 'p'.repeat(70)]));
  const { deck, slideTitles } = build(data(asksFile(rows), { ask_points: points }));
  assert.deepEqual(deck.lint().errors, []);
  const slide = defined(deck.slides[slideTitles.indexOf('Cross-team asks')]);
  const hex = (c: RgbColor) =>
    [c.red, c.green, c.blue]
      .map((v) =>
        Math.round((v || 0) * 255)
          .toString(16)
          .padStart(2, '0')
      )
      .join('')
      .toUpperCase();
  const colors = new Set<string>();
  JSON.stringify(slide.requests, (k: string, v: unknown) => {
    if (k === 'rgbColor') colors.add(hex(v as RgbColor));
    return v;
  });
  assert.deepEqual(
    [...colors].filter((c) => !PALETTE.has(c)),
    []
  );
  const lint = deck.lint();
  const tableWarnings = lint.warnings.filter((w) => w.includes('-tbl'));
  assert.deepEqual(tableWarnings, [], 'nothing overlaps the table');
  const table = defined(slide.elements.find((el) => el.kind === 'table'));
  const tableBottom = (table.y + table.h) * AUTHOR_IN_PER_EMU;
  const below = slide.elements
    .filter((el) => el.kind === 'text')
    .map((el) => ({
      top: defined(el.box).y * AUTHOR_IN_PER_EMU,
      bottom: (defined(el.box).y + defined(el.box).h) * AUTHOR_IN_PER_EMU,
    }))
    .filter((b) => b.top > tableBottom && b.top < 6.8)
    .sort((a, b) => a.top - b.top);
  assert.equal(below.length, 2, 'the leads prompt and the note sit under the table');
  assert.ok(defined(below[0]).bottom <= defined(below[1]).top, 'the leads prompt clears the note');
  assert.ok(tableBottom <= 5.4, `six rows end at ${tableBottom} in`);
  const grown = 1.3 + 0.34 + 6 * 0.7;
  assert.ok(
    defined(below[0]).top >= grown,
    `the prompt stays under rows that grow to 0.7in (table ${grown}, prompt ${defined(below[0]).top})`
  );
});

test('a sheet link needs https and no trailing punctuation', () => {
  const linksOf = (url: string) => {
    const { deck, slideTitles } = build(data(asksFile([FLAGGED], { sheet_url: url })));
    const slide = defined(deck.slides[slideTitles.indexOf('Cross-team asks')]);
    return slide.requests
      .filter((r) => r.updateTextStyle && r.updateTextStyle.style.link)
      .map((r) => defined(defined(r.updateTextStyle).style.link).url);
  };
  assert.ok(
    linksOf('https://docs.google.com/spreadsheets/d/example/edit').some((u) =>
      u.includes('docs.google.com')
    )
  );
  assert.ok(!linksOf('notes').some((u) => u === 'notes'));
  assert.ok(
    !linksOf('https://docs.google.com/spreadsheets/d/example/edit.').some((u) => u.endsWith('.'))
  );
  assert.equal(
    httpsLink('https://docs.google.com/spreadsheets/d/example/edit'),
    'https://docs.google.com/spreadsheets/d/example/edit'
  );
  assert.equal(httpsLink('https://docs.google.com/spreadsheets/d/example/edit.'), null);
  assert.equal(httpsLink('http://docs.google.com/spreadsheets/d/example/edit'), null);
});
