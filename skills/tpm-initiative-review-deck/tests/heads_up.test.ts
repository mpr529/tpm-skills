import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';

import { hasFields, isArrayOf, isRecord, isUnknown, readJson } from '../../../scripts/test-json.ts';
import { fromIsoDateTime, toOrdinal } from '../scripts/dates.ts';
import {
  STALE_DAYS,
  STALE_DAYS_UNRATED,
  chicagoDate,
  chicagoOffsetSeconds,
  priorityOf,
  select,
} from '../scripts/heads_up.ts';
import type { SheetRow } from '../scripts/heads_up.ts';

const HERE = import.meta.dirname;
const SCRIPT = join(HERE, '..', 'scripts', 'heads_up.ts');
const LEDGERS = join(HERE, 'fixtures', 'heads_up_ledgers.json');
const RISKS = join(HERE, 'fixtures', 'heads_up_risks.json');
const APP = 'https://app.example.com/exec';

const TMP = mkdtempSync(join(tmpdir(), 'heads-up-'));
after(() => rmSync(TMP, { recursive: true, force: true }));
let written = 0;

function tempJson(payload: unknown): string {
  written += 1;
  const file = join(TMP, `input-${written}.json`);
  writeFileSync(file, JSON.stringify(payload));
  return file;
}

interface Risk {
  id: string;
  key: string;
  priority: string;
  raised: boolean;
  update_due: boolean;
  link: string;
  [key: string]: unknown;
}
const isOutput = (value: unknown): value is Output =>
  isRecord(value) && typeof value['enrolled'] === 'boolean' && isRecord(value['counts']);

interface Output {
  enrolled: boolean;
  l1_link: string;
  counts: Record<string, number>;
  l1_view: Risk[];
  l1_more: number;
  by_l2: Record<string, Record<string, unknown>>;
  open_risks: Risk[];
}

interface RunOptions {
  key?: string;
  ledgers?: string | string[];
  risks?: string | string[];
  extra?: string[];
  today?: string | null;
}

function run({
  key = 'TPMO-9001',
  ledgers = LEDGERS,
  risks = RISKS,
  extra = [],
  today = '2026-11-18',
}: RunOptions = {}): { status: number | null; stderr: string; data: Output } {
  written += 1;
  const out = join(TMP, `hu-${written}.json`);
  const proc = spawnSync(
    process.execPath,
    [
      SCRIPT,
      '--l1-key',
      key,
      '--app-url',
      APP,
      '--ledgers',
      ...(typeof ledgers === 'string' ? [ledgers] : ledgers),
      '--risks',
      ...(typeof risks === 'string' ? [risks] : risks),
      ...(today ? ['--today', today] : []),
      '--out',
      out,
      ...extra,
    ],
    { encoding: 'utf8' }
  );
  const data = existsSync(out) ? readJson(out, isOutput, 'heads_up output') : null;
  return { status: proc.status, stderr: proc.stderr, data: data as Output };
}

function riskValues(): unknown[][] {
  return readJson(
    RISKS,
    hasFields<{ values: unknown[][] }>({ values: isArrayOf(isArrayOf(isUnknown)) }),
    'risks sheet'
  ).values;
}

describe('HeadsUpTest', () => {
  test('counts only open live risks of this initiative', () => {
    const { data: d } = run();
    assert.ok(d.enrolled);
    assert.deepEqual(d.counts, { open: 11, raised: 1, materialized: 1, high: 3 });
  });

  test('l1 view is own plus raised in app order and capped', () => {
    const { data: d } = run();
    const ids = d.l1_view.map((r) => r.id);
    assert.deepEqual(ids.slice(0, 2), ['R-0102', 'R-0101']);
    assert.equal(ids.length, 5);
    assert.equal(d.l1_more, 2);
    assert.ok(d.l1_view[0]?.raised);
    assert.ok(!ids.includes('R-0103'));
  });

  test('capability risks are counted per l2 with a link', () => {
    const { data: d } = run();
    const dr = d.by_l2['TPMO-9101'] ?? {};
    assert.deepEqual([dr['open'], dr['high'], dr['raised']], [4, 1, 1]);
    assert.equal(dr['link'], `${APP}?l2=TPMO-9101`);
    assert.deepEqual(Object.keys(dr).sort(), ['high', 'link', 'open', 'raised']);
    assert.equal(d.by_l2['TPMO-9102']?.['open'], 1);
  });

  test('skips closed deleted archived and other initiatives', () => {
    const { data: d } = run();
    const ids = new Set(d.open_risks.map((r) => r.id));
    for (const id of ['R-0105', 'R-0106', 'R-0107', 'R-0109']) assert.ok(!ids.has(id), id);
    assert.ok(!('TPMO-9199' in d.by_l2));
  });

  test('priority comes from severity and likelihood', () => {
    const { data: d } = run();
    const byId = Object.fromEntries(d.open_risks.map((r) => [r.id, r]));
    assert.equal(byId['R-0101']?.priority, 'High');
    assert.equal(byId['R-0102']?.priority, 'Medium');
    assert.equal(byId['R-0111']?.priority, 'Low');
    assert.equal(byId['R-0108']?.priority, 'Unrated');
  });

  test('stale risks are marked update due', () => {
    const { data: d } = run();
    const byId = Object.fromEntries(d.open_risks.map((r) => [r.id, r]));
    assert.equal(byId['R-0110']?.update_due, true);
    assert.equal(byId['R-0102']?.update_due, false);
  });

  test('output has only what the deck reads', () => {
    const { data: d } = run();
    assert.deepEqual(Object.keys(d).sort(), [
      'by_l2',
      'counts',
      'enrolled',
      'l1_key',
      'l1_link',
      'l1_more',
      'l1_view',
      'open_risks',
    ]);
    assert.ok(!('owners' in (d.l1_view[0] ?? {})));
  });

  test('open risks lists every kept risk for matching', () => {
    const { data: d } = run();
    const ids = d.open_risks.map((r) => r.id);
    assert.equal(ids.length, d.counts['open']);
    assert.ok(ids.includes('R-0103'));
    assert.ok(!ids.includes('R-0105'));
    assert.deepEqual(Object.keys(d.open_risks[0] ?? {}).sort(), [
      'id',
      'key',
      'link',
      'priority',
      'raised',
      'status',
      'title',
      'update_due',
    ]);
  });

  test('links use the app url', () => {
    const { data: d } = run();
    assert.equal(d.l1_link, `${APP}?l1=TPMO-9001`);
    assert.equal(d.l1_view[0]?.link, `${APP}?risk=R-0102`);
  });

  test('an initiative without an active ledger is not enrolled', () => {
    for (const key of ['TPMO-9100', 'TPMO-1']) {
      const { status, stderr, data: d } = run({ key });
      assert.equal(status, 0, stderr);
      assert.equal(d.enrolled, false);
      assert.deepEqual(d.l1_view, []);
      assert.deepEqual(d.by_l2, {});
    }
  });

  test('rejects a bad key url and missing columns', () => {
    assert.equal(run({ key: 'not a key' }).status, 2);
    assert.notEqual(run({ extra: ['--app-url', 'http://x'] }).status, 0);
    const proc = run({
      risks: tempJson({
        values: [
          ['a', 'b'],
          ['1', '2'],
        ],
      }),
    });
    assert.equal(proc.status, 2);
    assert.ok(proc.stderr.includes('missing columns'));
  });

  test('a tab read in blocks is joined', () => {
    const values = riskValues();
    const [header, ...rows] = values;
    const files = [
      tempJson({ values: [header, ...rows.slice(0, 5)] }),
      tempJson({ values: rows.slice(5) }),
    ];
    const { status, stderr, data: d } = run({ risks: files });
    assert.equal(status, 0, stderr);
    assert.equal(d.counts['open'], 11);
  });

  test('a missing flag or priority column is refused', () => {
    const values = riskValues();
    for (const drop of ['raised_to_l1', 'severity', 'title']) {
      const col = (values[0] ?? []).indexOf(drop);
      const cut = values.map((row) => row.filter((_, i) => i !== col));
      const proc = run({ risks: tempJson({ values: cut }) });
      assert.equal(proc.status, 2, drop);
      assert.ok(proc.stderr.includes(drop), drop);
    }
  });

  test('an unparseable last updated is refused', () => {
    const values = riskValues();
    const col = (values[0] ?? []).indexOf('last_updated');
    (values[1] ?? [])[col] = '11/17/2026 14:03:00';
    const proc = run({ risks: tempJson({ values }) });
    assert.equal(proc.status, 2);
    assert.ok(proc.stderr.includes('not an ISO 8601'));
  });

  test('today defaults without a flag', () => {
    const { status, stderr, data: d } = run({ today: null });
    assert.equal(status, 0, stderr);
    assert.ok(d.enrolled);
  });

  test('accepts a content wrapper and a bare list', () => {
    const values = riskValues();
    for (const payload of [{ content: { values } }, values]) {
      const { status, stderr, data: d } = run({ risks: tempJson(payload) });
      assert.equal(status, 0, stderr);
      assert.equal(d.counts['open'], 11);
    }
  });
});

describe('Heads Up dates', () => {
  test('a timestamp before 06:00 UTC is the previous day in Chicago', () => {
    assert.equal(chicagoDate('2026-11-17T05:59:59.999Z'), '2026-11-16');
    assert.equal(chicagoDate('2026-11-17T06:00:00Z'), '2026-11-17');
  });

  test('the shift crosses a leap day, a month end and a year end', () => {
    assert.equal(chicagoDate('2028-03-01T03:00:00Z'), '2028-02-29');
    assert.equal(chicagoDate('2027-03-01T03:00:00Z'), '2027-02-28');
    assert.equal(chicagoDate('2026-12-01T05:00:00Z'), '2026-11-30');
    assert.equal(chicagoDate('2027-01-01T05:00:00Z'), '2026-12-31');
  });

  test('summer timestamps use central daylight time', () => {
    // 05:30 UTC is 00:30 CDT on July 10, but 23:30 CST on January 9.
    assert.equal(chicagoDate('2026-07-10T05:30:00Z'), '2026-07-10');
    assert.equal(chicagoDate('2026-01-10T05:30:00Z'), '2026-01-09');
  });

  test('daylight time starts and ends at two in the morning local', () => {
    const cases: [string, number][] = [
      ['2026-03-08T07:59:00Z', -6], // 01:59 CST, second Sunday in March
      ['2026-03-08T08:00:00Z', -5], // 03:00 CDT
      ['2026-11-01T06:59:00Z', -5], // 01:59 CDT, first Sunday in November
      ['2026-11-01T07:00:00Z', -6], // 01:00 CST
    ];
    for (const [stamp, hours] of cases) {
      const parsed = fromIsoDateTime(stamp);
      assert.ok(parsed !== null, `${stamp} parses`);
      const utc =
        toOrdinal(parsed.date) * 86400 + parsed.hour * 3600 + parsed.minute * 60 + parsed.second;
      assert.equal(chicagoOffsetSeconds(utc), hours * 3600, stamp);
    }
  });

  test('other offsets and naive timestamps are handled', () => {
    assert.equal(chicagoDate('2026-07-10T00:30:00-05:00'), '2026-07-10');
    assert.equal(chicagoDate('2026-07-10T05:30:00'), '2026-07-10');
    assert.equal(chicagoDate('2026-11-17T05:00:00+05:30'), '2026-11-16');
    assert.equal(chicagoDate('2026-11-17'), '2026-11-16');
  });

  test('unrated has its own stale threshold', () => {
    assert.equal(STALE_DAYS['Unrated'], STALE_DAYS_UNRATED);
  });

  test('a timestamp that is not ISO 8601 has no date', () => {
    assert.equal(chicagoDate('11/17/2026 14:03:00'), null);
    assert.equal(chicagoDate('2026-02-30T10:00:00Z'), null);
    assert.equal(chicagoDate(''), null);
  });

  const risk = (cells: Record<string, string>): SheetRow =>
    new Map<string, unknown>(
      Object.entries({
        risk_id: 'R-1',
        tracker_key: 'TPMO-9101',
        l1_key: 'TPMO-9001',
        title: 'A risk',
        severity: 'Critical',
        likelihood: 'Likely',
        next_step_or_outcome: '',
        status: 'Open',
        materialized: 'FALSE',
        raised_to_l1: 'FALSE',
        last_updated: '2026-11-11T12:00:00Z',
        deleted_on: '',
        ...cells,
      })
    );
  const ledgers: SheetRow[] = [
    new Map([
      ['ledger_key', 'TPMO-9001'],
      ['ledger_type', 'L1'],
      ['link_state', 'Active'],
    ]),
    new Map([
      ['ledger_key', 'TPMO-9101'],
      ['ledger_type', 'L2'],
      ['link_state', 'Active'],
    ]),
  ];
  const due = ({
    lastUpdated,
    today,
    severity = 'Critical',
  }: {
    lastUpdated: string;
    today: string;
    severity?: string;
  }) =>
    select({
      ledgers,
      risks: [risk({ last_updated: lastUpdated, severity })],
      l1Key: 'TPMO-9001',
      appUrl: APP,
      today,
    }).open_risks[0]?.update_due;

  test('a High risk is due an update after 7 days, counted across a leap day', () => {
    assert.equal(STALE_DAYS['High'], 7);
    assert.equal(due({ lastUpdated: '2028-02-23T12:00:00Z', today: '2028-03-01' }), false);
    assert.equal(due({ lastUpdated: '2028-02-23T12:00:00Z', today: '2028-03-02' }), true);
    assert.equal(due({ lastUpdated: '2027-02-22T12:00:00Z', today: '2027-03-01' }), false);
    assert.equal(due({ lastUpdated: '2027-02-22T12:00:00Z', today: '2027-03-02' }), true);
  });

  test('a Low risk is due an update after 30 days, counted across a month end', () => {
    assert.equal(priorityOf(risk({ severity: 'Minor' })), 'Low');
    assert.equal(
      due({ lastUpdated: '2026-10-31T12:00:00Z', today: '2026-11-30', severity: 'Minor' }),
      false
    );
    assert.equal(
      due({ lastUpdated: '2026-10-31T12:00:00Z', today: '2026-12-01', severity: 'Minor' }),
      true
    );
  });
});
