// Identical in tpm-heads-up-read, tpm-heads-up-write and tpm-heads-up-onboarding, like the
// scripts/sheet_rows.ts it tests. Change all three together.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';

import {
  InputError,
  chicagoDate,
  chicagoToday,
  daysBetween,
  isoDay,
  nameFromEmail,
  ownerNames,
  personName,
  readTab,
  short,
  todayFrom,
  valuesOf,
} from '../scripts/sheet_rows.ts';

const TMP = mkdtempSync(join(tmpdir(), 'sheet-rows-'));
after(() => rmSync(TMP, { recursive: true, force: true }));
let written = 0;

function saved(payload: unknown): string {
  written += 1;
  const file = join(TMP, `tab-${written}.json`);
  writeFileSync(file, typeof payload === 'string' ? payload : JSON.stringify(payload));
  return file;
}

const HEADER = ['risk_id', 'tracker_key', 'deleted_on'];

describe('reading a saved get_values result', () => {
  test('accepts the plain, wrapped and tool-text shapes', () => {
    const values = [HEADER, ['R-1', 'TPMO-1']];
    const text = JSON.stringify({ range: 'Risks', values });
    for (const shape of [
      { values },
      { content: { values } },
      [{ type: 'text', text }],
      { content: [{ type: 'text', text }] },
      values,
    ]) {
      assert.deepEqual(valuesOf(shape, 'tab'), values);
    }
    assert.throws(() => valuesOf({ rows: [] }, 'tab'), InputError);
    assert.throws(() => valuesOf('not json', 'tab'), InputError);
  });

  test('rows are keyed by header and a short row reads blank', () => {
    const tab = readTab([saved({ values: [HEADER, ['R-1', 'TPMO-1'], [], ['', ' ']] })], 'tab');
    assert.deepEqual(tab.rows, [{ risk_id: 'R-1', tracker_key: 'TPMO-1', deleted_on: '' }]);
    assert.equal(tab.received, 4);
  });

  test('blocks of one tab join, with or without a repeated header', () => {
    const first = saved({ values: [HEADER, ['R-1', 'TPMO-1']] });
    const repeated = saved({ values: [HEADER, ['R-2', 'TPMO-2']] });
    const bare = saved({ values: [['R-3', 'TPMO-3', '2026-11-02T00:00:00Z']] });
    const ids = readTab([first, repeated, bare], 'tab').rows.map((r) => r['risk_id']);
    assert.deepEqual(ids, ['R-1', 'R-2', 'R-3']);
  });

  test('booleans and numbers become sheet text', () => {
    const tab = readTab(
      [
        saved({
          values: [
            ['a', 'b', 'c'],
            [true, 7, null],
          ],
        }),
      ],
      'tab'
    );
    assert.deepEqual(tab.rows[0], { a: 'TRUE', b: '7', c: '' });
  });

  test('a missing or broken file is an input error', () => {
    assert.throws(() => readTab([join(TMP, 'missing.json')], 'tab'), InputError);
    assert.throws(() => readTab([saved('{nope')], 'tab'), InputError);
    assert.throws(() => readTab([], 'tab'), InputError);
  });
});

describe('names from email', () => {
  test('the documented examples', () => {
    assert.equal(nameFromEmail('jordan.avery@example.com'), 'Jordan Avery');
    assert.equal(nameFromEmail('kaylen.williams-henry@example.com'), 'Kaylen Williams-Henry');
    assert.equal(nameFromEmail('jdoe2@example.com'), 'Jdoe');
    assert.equal(nameFromEmail('sam_rivera@example.com'), 'Sam Rivera');
  });

  test('free text stays as written and owners split on commas', () => {
    assert.equal(personName('Vendor rep'), 'Vendor rep');
    assert.deepEqual(ownerNames('jordan.avery@example.com, Platform team'), [
      'Jordan Avery',
      'Platform team',
    ]);
    assert.deepEqual(ownerNames(''), []);
  });
});

describe('dates in America/Chicago', () => {
  test('a late UTC evening is still the day before in Chicago', () => {
    assert.equal(chicagoDate('2026-11-03T04:30:00.000Z'), '2026-11-02');
    assert.equal(chicagoDate('2026-07-01T04:30:00Z'), '2026-06-30');
    assert.equal(chicagoDate('2026-07-01T05:30:00Z'), '2026-07-01');
    assert.equal(chicagoDate('2026-11-02'), '2026-11-02');
    assert.equal(chicagoDate(''), null);
    assert.equal(chicagoDate('11/02/2026'), null);
  });

  test('today is a Chicago calendar date', () => {
    assert.equal(chicagoToday(new Date('2026-12-05T03:00:00Z')), '2026-12-04');
    assert.equal(todayFrom('2026-12-04'), '2026-12-04');
    assert.throws(() => todayFrom('2026-02-30'), InputError);
  });

  test('whole calendar days between two dates', () => {
    assert.equal(daysBetween({ later: '2026-03-09', earlier: '2026-03-07' }), 2);
    assert.equal(daysBetween({ later: '2026-11-16', earlier: '2026-11-02' }), 14);
    assert.equal(isoDay('2026-02-30'), null);
  });

  test('short text keeps one line and marks the cut', () => {
    assert.equal(short('a\n b', 10), 'a b');
    assert.equal(short('abcdefghij', 5), 'abcd…');
  });
});
