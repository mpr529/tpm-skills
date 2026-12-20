import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { defined } from '../../../scripts/assert-defined.ts';
import { isArrayOf, isRecord, readJson } from '../../../scripts/test-json.ts';

const SCRIPT = join(import.meta.dirname, '..', 'scripts', 'finalize_deck.ts');
const TODO = { red: 1.0, green: 0.945098039, blue: 0.749019608 };
const FOOTER =
  'TPMO-1 Initiative Review · Generated 2026-11-09 · Yellow items are for the initiative ' +
  'leads to confirm · Italic text is drafted from Jira';

type Json = { [key: string]: unknown };
type Request = { [key: string]: Json };
const isRequests = (value: unknown): value is Request[] => isArrayOf(isRecord)(value);

function text(value: string) {
  return { textElements: [{ textRun: { content: `${value}\n` } }] };
}

function shape({
  oid,
  value,
  fill = false,
  dash = false,
}: {
  oid: string;
  value: string;
  fill?: boolean;
  dash?: boolean;
}) {
  const props: Json = {};
  if (fill) props['shapeBackgroundFill'] = { solidFill: { color: { rgbColor: TODO } } };
  if (dash) props['outline'] = { dashStyle: 'DASH' };
  return {
    objectId: oid,
    size: { width: { magnitude: 1000, unit: 'EMU' }, height: { magnitude: 1000, unit: 'EMU' } },
    transform: { scaleX: 1, scaleY: 1, translateX: 0, translateY: 0, unit: 'EMU' },
    shape: { shapeProperties: props, text: text(value) },
  };
}

function cell({ value, fill = false }: { value: string; fill?: boolean }) {
  const props: Json = {};
  if (fill) props['tableCellBackgroundFill'] = { solidFill: { color: { rgbColor: TODO } } };
  return { text: text(value), tableCellProperties: props };
}

interface Deck {
  title?: string;
  slides: { objectId: string; pageElements: Json[] }[];
}

function deck(): Deck {
  return {
    slides: [
      {
        objectId: 's1',
        pageElements: [
          shape({ oid: 'footer1', value: FOOTER }),
          shape({
            oid: 'intro-note',
            value: 'TO DO  Before you send: clear the yellow from each item you confirm.',
            fill: true,
            dash: true,
          }),
        ],
      },
      {
        objectId: 's2',
        pageElements: [
          shape({ oid: 'footer2', value: FOOTER }),
          shape({ oid: 'label', value: 'Draft from Jira · confirm or delete' }),
          shape({
            oid: 'empty-box',
            value: 'TO DO  [The one or two things that worry you most]',
            fill: true,
            dash: true,
          }),
          shape({
            oid: 'written-box',
            value: 'We lack a UX owner for the shell.',
            fill: true,
            dash: true,
          }),
          shape({ oid: 'confirmed', value: 'TO DO  confirm or delete\n• A draft the lead kept' }),
          shape({ oid: 'draft', value: 'TO DO  confirm or delete\n• Still yellow', fill: true }),
          shape({ oid: 'retyped', value: '[Leads: still has brackets]' }),
          {
            objectId: 'tbl',
            table: {
              tableRows: [
                {
                  tableCells: [
                    cell({ value: 'Type' }),
                    cell({ value: 'Likely focus · draft from Jira' }),
                  ],
                },
                {
                  tableCells: [
                    cell({ value: 'Decision' }),
                    cell({ value: 'Pick a pilot', fill: true }),
                  ],
                },
                { tableCells: [cell({ value: 'Check-in' }), cell({ value: 'Confirmed row' })] },
              ],
            },
          },
        ],
      },
    ],
  };
}

function run({
  deckJson,
  args = [],
  wrap = true,
}: {
  deckJson: unknown;
  args?: string[];
  wrap?: boolean;
}) {
  const dir = mkdtempSync(join(tmpdir(), 'finalize-'));
  try {
    const path = join(dir, 'deck.json');
    const out = join(dir, 'cleanup.json');
    writeFileSync(path, JSON.stringify(wrap ? { content: deckJson } : deckJson));
    const proc = spawnSync(process.execPath, [SCRIPT, '--deck', path, '--out', out, ...args], {
      encoding: 'utf8',
    });
    const requests = existsSync(out) ? readJson(out, isRequests, 'requests.json') : null;
    return { proc, requests: requests as Request[] };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function swaps(requests: Request[]): Record<string, unknown> {
  return Object.fromEntries(
    requests
      .filter((r) => 'replaceAllText' in r)
      .map((r) => {
        const replace = r['replaceAllText'] as {
          containsText: { text: string };
          replaceText: string;
        };
        return [replace.containsText.text, replace.replaceText];
      })
  );
}

const pick = (requests: Request[], kind: string) =>
  requests.filter((r) => kind in r).map((r) => r[kind] as Json);

function cellsWhere(requests: Request[]): [number, number][] {
  return pick(requests, 'updateTableCellProperties').map((c) => {
    const location = (c['tableRange'] as { location: { rowIndex: number; columnIndex: number } })
      .location;
    return [location.rowIndex, location.columnIndex];
  });
}

const deleted = (requests: Request[]) => pick(requests, 'deleteObject').map((d) => d['objectId']);

// Applies cleanup requests the way Slides would, for the fields finalize reads back.
function applyCleanup(input: Deck, requests: Request[]): Deck {
  const out = structuredClone(input);
  const gone = new Set(deleted(requests));
  const white = new Set(
    pick(requests, 'updateShapeProperties')
      .filter((u) => String(u['fields']).startsWith('shapeBackgroundFill'))
      .map((u) => u['objectId'])
  );
  const swapsList = pick(requests, 'replaceAllText').map((r) => {
    const replace = r as { containsText: { text: string }; replaceText: string };
    return [replace.containsText.text, replace.replaceText] as const;
  });
  const swapText = (block: unknown): void => {
    if (!isRecord(block) || !Array.isArray(block['textElements'])) return;
    for (const el of block['textElements']) {
      const runEl = isRecord(el) ? el['textRun'] : null;
      if (!isRecord(runEl) || typeof runEl['content'] !== 'string') continue;
      let content = runEl['content'];
      for (const [from, to] of swapsList) content = content.split(from).join(to);
      runEl['content'] = content;
    }
  };
  for (const slide of out.slides) {
    slide.pageElements = slide.pageElements.filter((el) => !gone.has(el['objectId']));
    for (const el of slide.pageElements) {
      const shapeEl = el['shape'];
      if (isRecord(shapeEl)) {
        swapText(shapeEl['text']);
        if (white.has(el['objectId']) && isRecord(shapeEl['shapeProperties'])) {
          shapeEl['shapeProperties']['shapeBackgroundFill'] = {
            solidFill: { color: { rgbColor: { red: 1, green: 1, blue: 1 } } },
          };
        }
      }
      const table = el['table'];
      if (!isRecord(table) || !Array.isArray(table['tableRows'])) continue;
      table['tableRows'].forEach((row: unknown, r: number) => {
        if (!isRecord(row) || !Array.isArray(row['tableCells'])) return;
        row['tableCells'].forEach((c: unknown, col: number) => {
          if (!isRecord(c)) return;
          swapText(c['text']);
          const cleared = cellsWhere(requests).some(([rr, cc]) => rr === r && cc === col);
          if (cleared) c['tableCellProperties'] = {};
        });
      });
    }
  }
  return out;
}

describe('FinalizeDeckTest', () => {
  test('unanswered brackets stay yellow and unfilled in the report', () => {
    const { requests } = run({ deckJson: deck() });
    const touched = new Set(pick(requests, 'updateShapeProperties').map((f) => f['objectId']));
    assert.ok(!touched.has('empty-box'));
  });

  test('clears the yellow by default and keeps every box', () => {
    const { proc, requests } = run({ deckJson: deck() });
    assert.equal(proc.status, 0, proc.stderr);
    const fills = pick(requests, 'updateShapeProperties');
    assert.deepEqual([...new Set(fills.map((f) => f['objectId']))].sort(), [
      'draft',
      'written-box',
    ]);
    const outlined = fills
      .filter((f) => String(f['fields']).includes('outline'))
      .map((f) => f['objectId']);
    assert.deepEqual(outlined, ['written-box']);
    assert.deepEqual(cellsWhere(requests), [[1, 1]]);
  });

  test('deletes only the intro note', () => {
    assert.deepEqual(deleted(run({ deckJson: deck() }).requests), ['intro-note']);
  });

  test('drops the tags and leaves the text', () => {
    const { requests } = run({ deckJson: deck() });
    const s = swaps(requests);
    assert.equal(s['TO DO  confirm or delete\n'], '');
    assert.equal(s['TO DO  '], '');
    const order = Object.keys(s);
    assert.ok(order.indexOf('TO DO  confirm or delete\n') < order.indexOf('TO DO  '));
    assert.ok(!requests.some((r) => 'deleteText' in r || 'insertText' in r));
  });

  test('replaces template wording once each across the deck', () => {
    const s = swaps(run({ deckJson: deck() }).requests);
    assert.equal(
      s[
        ' · Yellow items are for the initiative leads to confirm · Italic text is drafted from Jira'
      ],
      ''
    );
    assert.equal(s['Draft from Jira · confirm or delete'], 'From Jira');
    assert.equal(s['Likely focus · draft from Jira'], 'Likely focus');
    assert.ok(!('Question to raise · draft' in s));
  });

  test('clears the asks slide talking points and their column label', () => {
    const d = deck();
    d.slides.push({
      objectId: 's2',
      pageElements: [
        {
          objectId: 'asks',
          table: {
            tableRows: [
              { tableCells: [cell({ value: 'Ask' }), cell({ value: 'Talking point · draft' })] },
              {
                tableCells: [
                  cell({ value: 'CUBE-11 Cube support' }),
                  cell({ value: 'Bring a start date', fill: true }),
                ],
              },
            ],
          },
        },
      ],
    });
    const { proc, requests } = run({ deckJson: d });
    assert.equal(proc.status, 0, proc.stderr);
    assert.equal(swaps(requests)['Talking point · draft'], 'Talking point');
    const cleared = pick(requests, 'updateTableCellProperties').map((c) => c['objectId']);
    assert.ok(cleared.includes('asks'));
  });

  test('reports what was uncertain in two lists', () => {
    const out = run({ deckJson: deck() }).proc.stdout;
    assert.ok(out.includes('Cleared without a sign-off'));
    assert.ok(out.includes('slide 2: Still yellow'));
    assert.ok(out.includes('Pick a pilot'));
    assert.ok(out.includes('Left for a lead'));
    assert.ok(out.includes('[The one or two things'));
    assert.ok(out.includes('[Leads: still has brackets]'));
    assert.ok(!out.includes('We lack a UX owner'));
  });

  test('bracketed text is never deleted', () => {
    const gone = new Set(deleted(run({ deckJson: deck() }).requests));
    assert.ok(!gone.has('empty-box') && !gone.has('retyped'));
  });

  test('strict exits 3 while bracketed text remains', () => {
    assert.equal(run({ deckJson: deck(), args: ['--strict'] }).proc.status, 3);
  });

  test('a finished deck has nothing to report and passes strict', () => {
    const done: Deck = {
      slides: [
        {
          objectId: 's1',
          pageElements: [
            shape({ oid: 't', value: 'Concerns, asks and FYIs' }),
            shape({ oid: 'f', value: 'TPMO-1 Initiative Review · Generated 2026-11-09' }),
          ],
        },
      ],
    };
    const { proc, requests } = run({ deckJson: done, args: ['--strict'] });
    assert.equal(proc.status, 0, proc.stderr);
    assert.deepEqual(requests, []);
  });

  // Finalize's sub-agent reads the deck again after sending cleanup.json and runs --strict: a
  // cleanup that fully landed counts no item and no intro note, and lists only the brackets.
  test('a fresh read after the cleanup counts nothing left but the brackets', () => {
    const before = deck();
    const { requests } = run({ deckJson: before });
    const after = applyCleanup(before, requests);
    const { proc, requests: again } = run({ deckJson: after, args: ['--strict'] });
    assert.equal(proc.status, 3, proc.stderr);
    const lines = proc.stdout.split('\n');
    assert.equal(
      lines[0],
      'Cleared the yellow on 0 item(s), dropped the TO DO tags, deleted 0 intro note(s).'
    );
    assert.ok(!proc.stdout.includes('Cleared without a sign-off'));
    assert.ok(lines.includes('Left for a lead (bracketed text, still yellow):'));
    assert.deepEqual(pick(again, 'deleteObject'), []);
    assert.deepEqual(pick(again, 'updateShapeProperties'), []);
  });

  test('deletes the intro note even if its tag was removed', () => {
    const d = deck();
    defined(d.slides[0]).pageElements[1] = shape({
      oid: 'intro-note',
      value: 'Before you send: fill the brackets.',
      fill: true,
    });
    assert.deepEqual(deleted(run({ deckJson: d }).requests), ['intro-note']);
  });

  test('refuses a deck that is not an initiative review', () => {
    const other = {
      slides: [{ objectId: 's1', pageElements: [shape({ oid: 't', value: 'Quarterly plan' })] }],
    };
    const { proc, requests } = run({ deckJson: other });
    assert.equal(proc.status, 4);
    assert.equal(requests, null);
    assert.ok(proc.stderr.includes('does not look like an initiative review deck'));
    const forced = run({ deckJson: other, args: ['--force'] }).proc;
    assert.equal(forced.status, 0, forced.stderr);
  });

  test('refuses a deck whose title is not a review title', () => {
    const d = deck();
    d.title = 'Quarterly plan';
    assert.equal(run({ deckJson: d }).proc.status, 4);
    d.title = 'TPMO-1 Initiative Review 2026-11-09';
    const { proc } = run({ deckJson: d });
    assert.equal(proc.status, 0, proc.stderr);
  });

  test('a heads up gap cell stays yellow and is left for a lead', () => {
    const d = deck();
    const table = defined(defined(d.slides[1]).pageElements.at(-1))['table'] as {
      tableRows: unknown[];
    };
    table.tableRows.push({
      tableCells: [
        cell({ value: 'TPMO-9 Capability' }),
        cell({
          value:
            'AT RISK · EXTERNAL\nVendor is late.\nTO DO  [Not in Heads Up yet: log it there, or delete this reason]',
          fill: true,
        }),
      ],
    });
    const { proc, requests } = run({ deckJson: d });
    assert.equal(proc.status, 0, proc.stderr);
    assert.ok(!cellsWhere(requests).some(([r, c]) => r === 3 && c === 1));
    assert.ok(proc.stdout.includes('[Not in Heads Up yet'));
    assert.equal(run({ deckJson: d, args: ['--strict'] }).proc.status, 3);
  });

  test('accepts a deck without the content wrapper', () => {
    const { proc } = run({ deckJson: deck(), args: [], wrap: false });
    assert.equal(proc.status, 0, proc.stderr);
  });

  test('rejects input with no slides', () => {
    const { proc } = run({ deckJson: { nothing: [] } });
    assert.equal(proc.status, 2);
    assert.ok(proc.stderr.includes('no slides'));
  });

  test('a cleared box goes white with the full colour written as 1.0', () => {
    const { requests } = run({ deckJson: deck() });
    const fill = pick(requests, 'updateShapeProperties').find((f) => f['objectId'] === 'draft');
    assert.deepEqual(fill?.['shapeProperties'], {
      shapeBackgroundFill: { solidFill: { color: { rgbColor: { red: 1, green: 1, blue: 1 } } } },
    });
    const dir = mkdtempSync(join(tmpdir(), 'finalize-raw-'));
    try {
      const path = join(dir, 'deck.json');
      const out = join(dir, 'cleanup.json');
      writeFileSync(path, JSON.stringify(deck()));
      spawnSync(process.execPath, [SCRIPT, '--deck', path, '--out', out], { encoding: 'utf8' });
      assert.ok(readFileSync(out, 'utf8').includes('"red": 1.0'));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
