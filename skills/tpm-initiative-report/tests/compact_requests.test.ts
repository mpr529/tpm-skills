// compactRequests must make the batches smaller without changing what Slides draws. These tests
// replay every table cell fill before and after compaction on the sample decks and require the
// same final cell properties, the same colors, and every other request unchanged and in order.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { isArrayOf, isRecord, readJson } from '../../../scripts/test-json.ts';
import { compactRequests } from '../scripts/compact_requests.ts';
import type { SlidesRequest } from '../scripts/slides_api.ts';
import * as sr from '../scripts/slides_requests.ts';
import type { Curated, LiveData } from '../scripts/slides_requests.ts';

const FIXTURES = join(import.meta.dirname, 'fixtures');
const LIVE = join(FIXTURES, 'live_data_sample.json');
const ASSETS = Object.fromEntries(sr.ASSET_FILES.map((f) => [f, `https://assets.example/${f}`]));

const groups = (curatedPath: string): sr.Group[] => {
  const curated = sr.readJson(curatedPath, 'curated data') as Curated;
  const live = sr.readJson(LIVE, 'live data') as LiveData;
  assert.deepEqual(sr.validateCurated(curated), []);
  assert.deepEqual(sr.validateLiveData(live, curated), []);
  return sr.buildGroups(curated, live);
};

// The shipped curated set (32 slides) and the small snapshot fixture, each with brand images.
const DECKS: [string, () => sr.Group[]][] = [
  ['shipped initiatives', () => groups(sr.CURATED_PATH)],
  ['snapshot fixture', () => groups(join(FIXTURES, 'curated_sample.json'))],
];

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
const nameOf = (r: SlidesRequest): string => Object.keys(r)[0] ?? '';

const byteOf = (v: number): string =>
  Math.round(v * 255)
    .toString(16)
    .padStart(2, '0');

// Every number under an rgbColor becomes its hex byte, so a rounded color equals the original.
function colorsAsBytes(value: Json, inColor = false): Json {
  if (Array.isArray(value)) return value.map((v) => colorsAsBytes(v, inColor));
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, colorsAsBytes(v, inColor || k === 'rgbColor')])
    );
  }
  return inColor && typeof value === 'number' ? byteOf(value) : value;
}

function pick(obj: Json, path: string): Json {
  let cur: Json = obj;
  for (const part of path.split('.')) {
    if (!cur || typeof cur !== 'object' || Array.isArray(cur)) return null;
    cur = cur[part] ?? null;
  }
  return cur;
}

// Final properties of every cell of every table, from replaying the cell-fill requests.
function cellState(requests: SlidesRequest[]): Map<string, string> {
  const tables = new Map<string, { rows: number; cols: number }>();
  const state = new Map<string, Record<string, string>>();
  for (const r of requests) {
    if (r.createTable) {
      const t = r.createTable as unknown as { objectId: string; rows: number; columns: number };
      tables.set(t.objectId, { rows: t.rows, cols: t.columns });
    }
    const u = r.updateTableCellProperties as unknown as
      | {
          objectId: string;
          tableRange?: {
            location: { rowIndex: number; columnIndex: number };
            rowSpan: number;
            columnSpan: number;
          };
          tableCellProperties: Json;
          fields: string;
        }
      | undefined;
    if (!u) continue;
    const size = tables.get(u.objectId);
    assert.ok(size, `cell fill on unknown table ${u.objectId}`);
    const range = u.tableRange ?? {
      location: { rowIndex: 0, columnIndex: 0 },
      rowSpan: size.rows,
      columnSpan: size.cols,
    };
    for (let row = range.location.rowIndex; row < range.location.rowIndex + range.rowSpan; row++) {
      for (
        let col = range.location.columnIndex;
        col < range.location.columnIndex + range.columnSpan;
        col++
      ) {
        const key = `${u.objectId}:${row}:${col}`;
        const cell = state.get(key) ?? {};
        for (const field of u.fields.split(',')) {
          cell[field] = JSON.stringify(colorsAsBytes(pick(u.tableCellProperties, field)));
        }
        state.set(key, cell);
      }
    }
  }
  return new Map([...state].map(([k, v]) => [k, JSON.stringify(Object.entries(v).sort())]));
}

describe('compactRequests on the sample decks', () => {
  for (const [name, data] of DECKS) {
    test(`${name}: same cells, same requests otherwise, and fewer bytes`, () => {
      const { deck } = sr.buildDeck(data(), ASSETS);
      let before = 0;
      let after = 0;
      for (const slide of deck.slides) {
        const raw = slide.requests;
        const small = compactRequests(raw);
        before += JSON.stringify(raw).length;
        after += JSON.stringify(small).length;
        assert.deepEqual(cellState(small), cellState(raw), `${slide.id} cell properties`);
        const others = (rs: SlidesRequest[]) =>
          rs
            .filter((r) => nameOf(r) !== 'updateTableCellProperties')
            .map((r) => colorsAsBytes(r as Json));
        assert.deepEqual(others(small), others(raw), `${slide.id} other requests`);
        assert.ok(small.length <= raw.length);
      }
      assert.ok(after < before, `compaction saves bytes (${before} -> ${after})`);
    });
  }
});

describe('compactRequests rules', () => {
  const fill = (row: number, col: number, hex: string): SlidesRequest =>
    ({
      updateTableCellProperties: {
        objectId: 't',
        tableRange: {
          location: { rowIndex: row, columnIndex: col },
          rowSpan: 1,
          columnSpan: 1,
        },
        tableCellProperties: {
          tableCellBackgroundFill: { solidFill: { color: { rgbColor: { red: Number(hex) } } } },
        },
        fields: 'tableCellBackgroundFill.solidFill.color',
      },
    }) as unknown as SlidesRequest;
  const table = { createTable: { objectId: 't', rows: 3, columns: 3 } } as unknown as SlidesRequest;
  const ranges = (rs: SlidesRequest[]) =>
    rs
      .map(
        (r) =>
          (r.updateTableCellProperties as unknown as { tableRange?: Json } | undefined)?.tableRange
      )
      .filter(Boolean);

  test('a row of equal fills becomes one request, and equal rows stack into a rectangle', () => {
    const out = compactRequests([
      table,
      fill(0, 0, '1'),
      fill(0, 1, '1'),
      fill(1, 0, '1'),
      fill(1, 1, '1'),
    ]);
    assert.deepEqual(ranges(out), [
      { location: { rowIndex: 0, columnIndex: 0 }, rowSpan: 2, columnSpan: 2 },
    ]);
  });

  test('a fill is not joined past an overlapping fill that must stay after it', () => {
    // (0,1) is set to 0 then to 1; joining the second (0,1) into (0,0) would leave it 0.
    const raw = [table, fill(0, 0, '1'), fill(0, 1, '0'), fill(0, 1, '1')];
    assert.deepEqual(cellState(compactRequests(raw)), cellState(raw));
    assert.equal(compactRequests(raw).length, raw.length);
  });

  test('fills that do not form a rectangle stay apart', () => {
    const out = compactRequests([table, fill(0, 0, '1'), fill(1, 1, '1')]);
    assert.equal(ranges(out).length, 2);
  });

  test('colors keep their hex value with 3 decimals', () => {
    for (const hex of [
      'FCF4E8',
      'FFF1BF',
      '0074E8',
      '8C4CBD',
      '66CC66',
      'FBAD17',
      'C0392B',
      '1F7A3D',
      '333333',
    ]) {
      const req = {
        updateShapeProperties: {
          objectId: 's',
          shapeProperties: {
            shapeBackgroundFill: { solidFill: { color: { rgbColor: rgbOf(hex) } } },
          },
          fields: 'shapeBackgroundFill.solidFill.color',
        },
      } as unknown as SlidesRequest;
      const [out] = compactRequests([req]);
      const c = (out as unknown as { updateShapeProperties: { shapeProperties: Json } })
        .updateShapeProperties.shapeProperties;
      const rgb = pick(c, 'shapeBackgroundFill.solidFill.color.rgbColor') as Record<string, number>;
      const back = ['red', 'green', 'blue']
        .map((k) => byteOf(rgb[k] ?? 0))
        .join('')
        .toUpperCase();
      assert.equal(back, hex);
      for (const v of Object.values(rgb)) assert.ok((String(v).split('.')[1]?.length ?? 0) <= 3);
    }
  });
});

function rgbOf(hex: string): Record<string, number> {
  const out: Record<string, number> = {};
  (['red', 'green', 'blue'] as const).forEach((k, i) => {
    const byte = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    if (byte) out[k] = Number((byte / 255).toPrecision(9));
  });
  return out;
}

// Moves each slide as Slides does: insertionIndex is read against the order before the move.
function applyOrder(deck: string[], ids: string[]): string[] {
  const out = [...deck];
  for (const r of sr.orderRequests(ids)) {
    const { slideObjectIds, insertionIndex } = r.updateSlidesPosition;
    const id = slideObjectIds[0] ?? '';
    const without = out.filter((x) => x !== id);
    const before = out.slice(0, insertionIndex).filter((x) => x !== id).length;
    without.splice(before, 0, id);
    out.splice(0, out.length, ...without);
  }
  return out;
}

function permutations(items: string[]): string[][] {
  if (items.length <= 1) return [items];
  return items.flatMap((x, i) =>
    permutations([...items.slice(0, i), ...items.slice(i + 1)]).map((rest) => [x, ...rest])
  );
}

describe('orderRequests', () => {
  test('every arrival order of the batches ends in plan order, starting slide last', () => {
    const ids = ['report01', 'report02', 'report03', 'report04', 'report05'];
    const orders = permutations(ids);
    assert.equal(orders.length, 120);
    for (const arrived of orders) {
      assert.deepEqual(applyOrder(['start', ...arrived], ids), [...ids, 'start'], arrived.join());
    }
  });

  test('writeBatches writes order.json for every plan slide and names it in plan.json', (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'report-order-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const plan = sr.writeBatches({ groups: groups(sr.CURATED_PATH), outDir: dir, assets: ASSETS });
    assert.equal(plan.order, 'order.json');
    const ids = plan.slides.map((slide) => slide.objectId);
    const order = readJson(join(dir, 'order.json'), isArrayOf(isRecord), 'order.json');
    assert.deepEqual(order, sr.orderRequests(ids));
    assert.equal(ids.length, plan.slideCount);
    const shuffled = [...ids].reverse();
    assert.deepEqual(applyOrder(['start', ...shuffled], ids), [...ids, 'start']);
  });
});
