// Calendar dates as ISO `YYYY-MM-DD` strings, with the day arithmetic and parsers of Python's
// `datetime` module. No JavaScript `Date`: it maps years 0-99 to the 1900s and works in local time.

const MAX_ORDINAL = 3652059;

export function isLeap(year: number): boolean {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

export function daysInMonth(year: number, month: number): number {
  if (month === 2) return isLeap(year) ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

export function isoText({
  year,
  month,
  day,
}: {
  year: number;
  month: number;
  day: number;
}): string {
  const pad = (n: number, width: number) => String(n).padStart(width, '0');
  return `${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}`;
}

/** Python `date(year, month, day).isoformat()`, or null where Python raised ValueError. */
export function ymd({
  year,
  month,
  day,
}: {
  year: number;
  month: number;
  day: number;
}): string | null {
  if (!Number.isInteger(year) || year < 1 || year > 9999) return null;
  if (!Number.isInteger(month) || month < 1 || month > 12) return null;
  if (!Number.isInteger(day) || day < 1 || day > daysInMonth(year, month)) return null;
  return isoText({ year, month, day });
}

export function parts(iso: string): [number, number, number] {
  return [Number(iso.slice(0, 4)), Number(iso.slice(5, 7)), Number(iso.slice(8, 10))];
}

/** Python `date.toordinal()`: 0001-01-01 is day 1. */
export function toOrdinal(iso: string): number {
  const [year, month, day] = parts(iso);
  const y = year - 1;
  let days = y * 365 + Math.floor(y / 4) - Math.floor(y / 100) + Math.floor(y / 400);
  for (let m = 1; m < month; m++) days += daysInMonth(year, m);
  return days + day;
}

/** Python `date.fromordinal()`; outside year 1-9999 Python raised OverflowError. */
export function fromOrdinal(ordinal: number): string {
  if (ordinal < 1 || ordinal > MAX_ORDINAL) throw new RangeError('date value out of range');
  let n = ordinal - 1;
  const n400 = Math.floor(n / 146097);
  n %= 146097;
  const n100 = Math.floor(n / 36524);
  n %= 36524;
  const n4 = Math.floor(n / 1461);
  n %= 1461;
  const n1 = Math.floor(n / 365);
  n %= 365;
  const year = n400 * 400 + n100 * 100 + n4 * 4 + n1 + 1;
  if (n1 === 4 || n100 === 4) return isoText({ year: year - 1, month: 12, day: 31 });
  let month = 1;
  while (n >= daysInMonth(year, month)) n -= daysInMonth(year, month++);
  return isoText({ year, month, day: n + 1 });
}

/** `date + timedelta(days=n)`. */
export function addDays(iso: string, days: number): string {
  if (Math.abs(days) > 999999999) {
    throw new RangeError(`days=${days}; must have magnitude <= 999999999`);
  }
  return fromOrdinal(toOrdinal(iso) + days);
}

/** `(a - b).days`. */
export function daysBetween(a: string, b: string): number {
  return toOrdinal(a) - toOrdinal(b);
}

/** Python `datetime.strptime(text, "%Y-%m-%d").date().isoformat()`, or null on ValueError. */
export function strptimeYmd(text: string): string | null {
  const m = text.match(/^(\d{4})-(1[0-2]|0[1-9]|[1-9])-(3[01]|[12]\d|0[1-9]|[1-9]| [1-9])/);
  if (!m || m[0].length !== text.length) return null;
  return ymd({ year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) });
}

// The ISO parsers below follow CPython 3.12's C implementation, which reads the UTF-8 bytes.

function byteAt(bytes: Uint8Array, i: number): number {
  return i >= 0 && i < bytes.length ? (bytes[i] ?? 0) : 0;
}

function isDigit(byte: number): boolean {
  return byte >= 0x30 && byte <= 0x39;
}

/** Read `count` ASCII digits at `pos`; null if any is not a digit. */
function digits(bytes: Uint8Array, pos: number, count: number): [number, number] | null {
  let value = 0;
  for (let i = 0; i < count; i++) {
    const b = byteAt(bytes, pos + i);
    if (!isDigit(b)) return null;
    value = value * 10 + (b - 0x30);
  }
  return [value, pos + count];
}

function isoWeekday(year: number, week: number, day: number): [number, number, number] | null {
  if (year < 1 || year > 9999) return null;
  if (week <= 0 || week >= 53) {
    const first = (toOrdinal(isoText({ year, month: 1, day: 1 })) + 6) % 7;
    if (!(week === 53 && (first === 3 || (first === 2 && isLeap(year))))) return null;
  }
  if (day <= 0 || day >= 8) return null;
  const jan4 = toOrdinal(isoText({ year, month: 1, day: 4 }));
  const week1Monday = jan4 - ((jan4 + 6) % 7);
  const ordinal = week1Monday + (week - 1) * 7 + day - 1;
  if (ordinal < 1 || ordinal > MAX_ORDINAL) return null;
  return parts(fromOrdinal(ordinal));
}

/** CPython `parse_isoformat_date`: year, month, day (not yet range-checked), or null. */
function isoDateParts(bytes: Uint8Array, len: number): [number, number, number] | null {
  const year = digits(bytes, 0, 4);
  if (!year) return null;
  let p = year[1];
  const sep = byteAt(bytes, p) === 0x2d;
  if (sep) p++;
  if (byteAt(bytes, p) === 0x57) {
    const week = digits(bytes, p + 1, 2);
    if (!week) return null;
    p = week[1];
    let day = 1;
    if (p < len) {
      if (sep && byteAt(bytes, p++) !== 0x2d) return null;
      const d = digits(bytes, p, 1);
      if (!d) return null;
      day = d[0];
    }
    const out = isoWeekday(year[0], week[0], day);
    return out;
  }
  const month = digits(bytes, p, 2);
  if (!month) return null;
  p = month[1];
  if (sep && byteAt(bytes, p++) !== 0x2d) return null;
  const day = digits(bytes, p, 2);
  if (!day) return null;
  return [year[0], month[0], day[0]];
}

/** Python 3.12 `date.fromisoformat(text).isoformat()`, or null where it raised ValueError. */
export function fromIsoDate(text: string): string | null {
  const bytes = Buffer.from(text, 'utf8');
  if (![7, 8, 10].includes(bytes.length) || /[\ud800-\udfff]/.test(text)) return null;
  const found = isoDateParts(bytes, bytes.length);
  return found ? ymd({ year: found[0], month: found[1], day: found[2] }) : null;
}

function separatorAt(bytes: Uint8Array): number {
  const len = bytes.length;
  if (len === 7) return 7;
  if (byteAt(bytes, 4) === 0x2d) {
    if (byteAt(bytes, 5) !== 0x57) return 10;
    if (len > 8 && byteAt(bytes, 8) === 0x2d) {
      if (len === 9) return -1;
      return len > 10 && isDigit(byteAt(bytes, 10)) ? 8 : 10;
    }
    return 8;
  }
  if (byteAt(bytes, 4) !== 0x57) return 8;
  let idx = 7;
  while (idx < len && isDigit(byteAt(bytes, idx))) idx++;
  if (idx < 9) return idx;
  return idx % 2 === 0 ? 7 : 8;
}

interface Clock {
  values: [number, number, number];
  micro: number;
  rv: number;
}

/** CPython `parse_hh_mm_ss_ff` over bytes [start, end). */
function clock(bytes: Uint8Array, start: number, end: number): Clock | number {
  const values: [number, number, number] = [0, 0, 0];
  let p = start;
  let hasSep = true;
  for (let i = 0; i < 3; i++) {
    const d = digits(bytes, p, 2);
    if (!d) return -3;
    values[i] = d[0];
    p = d[1];
    const c = byteAt(bytes, p++);
    if (i === 0) hasSep = c === 0x3a;
    if (p >= end) return { values, micro: 0, rv: c !== 0 ? 1 : 0 };
    if (hasSep && c === 0x3a) continue;
    if (c === 0x2e || c === 0x2c) break;
    if (!hasSep) p--;
    else return -4;
  }
  const toParse = Math.min(6, end - p);
  const d = digits(bytes, p, toParse);
  if (!d) return -3;
  let micro = d[0];
  p = d[1];
  if (toParse > 0 && toParse < 6) micro *= 10 ** (6 - toParse);
  while (isDigit(byteAt(bytes, p))) p++;
  return { values, micro, rv: byteAt(bytes, p) !== 0 ? 1 : 0 };
}

export interface IsoDateTime {
  date: string;
  hour: number;
  minute: number;
  second: number;
  /** Seconds east of UTC from an explicit offset or `Z`; null for a naive timestamp. */
  offsetSeconds: number | null;
}

/** The wall-clock fields and UTC offset of Python 3.12 `datetime.fromisoformat(text)`, or null on ValueError. */
export function fromIsoDateTime(text: string): IsoDateTime | null {
  const chars = [...text];
  if (chars.length < 7) return null;
  for (const pos of [7, 8, 10]) {
    if (pos > chars.length) break;
    if ((chars[pos]?.codePointAt(0) ?? 0) > 127) {
      chars[pos] = 'T';
      break;
    }
  }
  const clean = chars.join('');
  if (/[\ud800-\udfff]/.test(clean)) return null;
  const bytes = Buffer.from(clean, 'utf8');
  const sep = separatorAt(bytes);
  if (sep < 0) return null;
  const found = isoDateParts(bytes, sep);
  if (!found) return null;
  let hour = 0;
  let minute = 0;
  let second = 0;
  let offsetSeconds: number | null = null;
  if (bytes.length > sep) {
    const start = sep + 1;
    const end = bytes.length;
    let tz = start;
    do {
      const b = byteAt(bytes, tz);
      if (b === 0x5a || b === 0x2b || b === 0x2d) break;
    } while (++tz < end);
    const time = clock(bytes, start, tz);
    if (typeof time === 'number') return null;
    [hour, minute, second] = time.values;
    if (tz === end) {
      if (time.rv === 1) return null;
    } else if (byteAt(bytes, tz) === 0x5a) {
      if (byteAt(bytes, tz + 1) !== 0) return null;
      offsetSeconds = 0;
    } else {
      const sign = byteAt(bytes, tz) === 0x2d ? -1 : 1;
      const offset = clock(bytes, tz + 1, end);
      if (typeof offset === 'number' || offset.rv) return null;
      const [h, m, s] = offset.values;
      const micros = sign * ((h * 3600 + m * 60 + s) * 1e6 + offset.micro);
      if (micros <= -86400e6 || micros >= 86400e6) return null;
      offsetSeconds = sign * (h * 3600 + m * 60 + s);
    }
  }
  const date = ymd({ year: found[0], month: found[1], day: found[2] });
  if (!date || hour > 23 || minute > 59 || second > 59) return null;
  return { date, hour, minute, second, offsetSeconds };
}

/** Python `date.today()`: the local calendar date. */
export function localToday(): string {
  const now = new Date();
  return isoText({ year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() });
}

/** Today's date in UTC shifted by `hours`, as Python's `(datetime.now(timezone.utc) + timedelta(hours=...)).date()`. */
export function utcToday(hours = 0): string {
  const now = new Date(Date.now() + hours * 3600e3);
  return isoText({
    year: now.getUTCFullYear(),
    month: now.getUTCMonth() + 1,
    day: now.getUTCDate(),
  });
}
