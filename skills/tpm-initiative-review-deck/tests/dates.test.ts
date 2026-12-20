import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  addDays,
  daysBetween,
  daysInMonth,
  fromIsoDate,
  fromIsoDateTime,
  fromOrdinal,
  isLeap,
  strptimeYmd,
  toOrdinal,
  utcToday,
  ymd,
} from '../scripts/dates.ts';

describe('calendar', () => {
  test('leap years follow the 4, 100 and 400 rule', () => {
    assert.deepEqual([1900, 2000, 2024, 2026, 2028, 2100].map(isLeap), [
      false,
      true,
      true,
      false,
      true,
      false,
    ]);
    assert.equal(daysInMonth(2028, 2), 29);
    assert.equal(daysInMonth(2027, 2), 28);
    assert.equal(daysInMonth(2026, 4), 30);
    assert.equal(daysInMonth(2026, 12), 31);
  });

  test('ymd refuses a day past the end of the month', () => {
    assert.equal(ymd({ year: 2028, month: 2, day: 29 }), '2028-02-29');
    assert.equal(ymd({ year: 2027, month: 2, day: 29 }), null);
    assert.equal(ymd({ year: 2026, month: 4, day: 31 }), null);
    assert.equal(ymd({ year: 2026, month: 13, day: 1 }), null);
    assert.equal(ymd({ year: 0, month: 1, day: 1 }), null);
  });

  test('ordinals match Python date.toordinal', () => {
    assert.equal(toOrdinal('0001-01-01'), 1);
    assert.equal(toOrdinal('2026-11-18'), 739938);
    assert.equal(fromOrdinal(739938), '2026-11-18');
    assert.equal(fromOrdinal(toOrdinal('9999-12-31')), '9999-12-31');
    assert.throws(() => fromOrdinal(0), RangeError);
  });

  test('adding days crosses a leap day, a month end and a year end', () => {
    assert.equal(addDays('2028-02-28', 1), '2028-02-29');
    assert.equal(addDays('2028-02-29', 1), '2028-03-01');
    assert.equal(addDays('2027-02-28', 1), '2027-03-01');
    assert.equal(addDays('2026-01-31', 1), '2026-02-01');
    assert.equal(addDays('2026-04-30', 1), '2026-05-01');
    assert.equal(addDays('2026-12-31', 1), '2027-01-01');
    assert.equal(addDays('2027-01-01', -1), '2026-12-31');
    assert.equal(addDays('2028-03-01', -1), '2028-02-29');
    assert.equal(addDays('2026-11-03', -14), '2026-10-20');
  });

  test('days between counts the leap day', () => {
    assert.equal(daysBetween('2028-03-01', '2028-02-01'), 29);
    assert.equal(daysBetween('2027-03-01', '2027-02-01'), 28);
    assert.equal(daysBetween('2027-01-01', '2026-01-01'), 365);
    assert.equal(daysBetween('2029-01-01', '2028-01-01'), 366);
    assert.equal(daysBetween('2026-01-01', '2026-01-02'), -1);
  });
});

describe('parsers', () => {
  test('strptime accepts unpadded parts and refuses impossible days', () => {
    assert.equal(strptimeYmd('2026-11-18'), '2026-11-18');
    assert.equal(strptimeYmd('2026-1-5'), '2026-01-05');
    assert.equal(strptimeYmd('2028-02-29'), '2028-02-29');
    assert.equal(strptimeYmd('2027-02-29'), null);
    assert.equal(strptimeYmd('2026-11-18x'), null);
    assert.equal(strptimeYmd('11/18/2026'), null);
  });

  test('fromisoformat dates follow Python 3.12', () => {
    assert.equal(fromIsoDate('2026-11-18'), '2026-11-18');
    assert.equal(fromIsoDate('20261118'), '2026-11-18');
    assert.equal(fromIsoDate('2026-W47-3'), '2026-11-18');
    assert.equal(fromIsoDate('2026-W53-1'), '2026-12-28');
    assert.equal(fromIsoDate('2027-W53-1'), null);
    assert.equal(fromIsoDate('2026-W00-1'), null);
    assert.equal(fromIsoDate('2026-W47-8'), null);
    assert.equal(fromIsoDate('2028-02-29'), '2028-02-29');
    assert.equal(fromIsoDate('2027-02-29'), null);
    assert.equal(fromIsoDate('2026-1-5'), null);
    assert.equal(fromIsoDate('2026-11-18T00:00'), null);
  });

  test('fromisoformat datetimes keep the wall clock fields and the UTC offset', () => {
    assert.deepEqual(fromIsoDateTime('2026-11-18T05:59:59Z'), {
      date: '2026-11-18',
      hour: 5,
      minute: 59,
      second: 59,
      offsetSeconds: 0,
    });
    assert.deepEqual(fromIsoDateTime('2028-02-29T23:00:00+00:00'), {
      date: '2028-02-29',
      hour: 23,
      minute: 0,
      second: 0,
      offsetSeconds: 0,
    });
    assert.deepEqual(fromIsoDateTime('2026-11-18T05:00:00-06:00'), {
      date: '2026-11-18',
      hour: 5,
      minute: 0,
      second: 0,
      offsetSeconds: -21600,
    });
    assert.deepEqual(fromIsoDateTime('2026-11-18T05:30:15+05:30'), {
      date: '2026-11-18',
      hour: 5,
      minute: 30,
      second: 15,
      offsetSeconds: 19800,
    });
    assert.deepEqual(fromIsoDateTime('2026-11-18'), {
      date: '2026-11-18',
      hour: 0,
      minute: 0,
      second: 0,
      offsetSeconds: null,
    });
    assert.equal(fromIsoDateTime('2027-02-29T00:00:00Z'), null);
    assert.equal(fromIsoDateTime('2026-11-18T24:00:00'), null);
    assert.equal(fromIsoDateTime('Nov 18 2026'), null);
  });

  test('utc today is an ISO date', () => {
    assert.match(utcToday(), /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(daysBetween(utcToday(24), utcToday()), 1);
  });
});
