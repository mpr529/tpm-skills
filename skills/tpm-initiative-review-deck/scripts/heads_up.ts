#!/usr/bin/env node
/**
 * Pick the Heads Up risks that belong in an initiative review deck.
 *
 * Heads Up is the Initiative Risk Ledger. Its Risks and Ledgers tabs are read through the Sheets
 * MCP (`get_values`, whole tab by name) and saved unchanged; this script only selects and ranks.
 * See HELP for the input, the rules (the same as tpm-heads-up-read's), the output and exit codes.
 */
import {
  Failure,
  type ParserSpec,
  asText,
  compareText,
  errorText,
  get,
  hashable,
  KeyError,
  isDict,
  parseArgs,
  pyLen,
  pySlice,
  pyStr,
  readJson,
  repr,
  runMain,
  sortedText,
  argText,
  argTexts,
  truthy,
  writeJsonFile,
} from './cli.ts';
import {
  addDays,
  daysBetween,
  fromIsoDate,
  fromIsoDateTime,
  fromOrdinal,
  isoText,
  parts,
  toOrdinal,
} from './dates.ts';

const MAX_L1_SHOWN = 5;
const NEXT_STEP_MAX = 100;
const TITLE_MAX = 90;
export const PRIORITY: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  Critical: {
    Unlikely: 'Medium',
    Possible: 'High',
    Likely: 'High',
    'Almost certain': 'High',
  },
  Major: {
    Unlikely: 'Low',
    Possible: 'Medium',
    Likely: 'High',
    'Almost certain': 'High',
  },
  Moderate: {
    Unlikely: 'Low',
    Possible: 'Low',
    Likely: 'Medium',
    'Almost certain': 'Medium',
  },
  Minor: { Unlikely: 'Low', Possible: 'Low', Likely: 'Low', 'Almost certain': 'Low' },
};
const RANK_UNRATED = 3;
const PRIORITY_RANK: Readonly<Record<string, number>> = {
  High: 0,
  Medium: 1,
  Low: 2,
  Unrated: RANK_UNRATED,
};
const STALE_DAYS_HIGH = 7;
const STALE_DAYS_MEDIUM = 14;
const STALE_DAYS_LOW = 30;
export const STALE_DAYS_UNRATED = 7;
export const STALE_DAYS: Readonly<Record<string, number>> = {
  High: STALE_DAYS_HIGH,
  Medium: STALE_DAYS_MEDIUM,
  Low: STALE_DAYS_LOW,
  Unrated: STALE_DAYS_UNRATED,
};
// America/Chicago without a tz database: CST is UTC-6, CDT is UTC-5, and since 2007 daylight time
// runs from 2:00 local on the second Sunday in March to 2:00 local on the first Sunday in November.
const SECONDS_PER_HOUR = 3600;
const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_DAY = 86400;
const CST_OFFSET_SECONDS = -6 * SECONDS_PER_HOUR;
const CDT_OFFSET_SECONDS = -5 * SECONDS_PER_HOUR;
const DST_START_MONTH = 3;
const DST_END_MONTH = 11;
const DST_CHANGE_HOUR = 2;
const DAYS_PER_WEEK = 7;
const SUNDAY = 6;
const SECOND_SUNDAY = 2;
const FIRST_SUNDAY = 1;
const MS_PER_SECOND = 1000;

const PROG = 'heads_up.ts';
const USAGE = `usage: ${PROG} [-h] --l1-key L1_KEY --app-url APP_URL --ledgers LEDGERS
                   [LEDGERS ...] --risks RISKS [RISKS ...] [--today TODAY]
                   --out OUT
`;
const SPEC: ParserSpec = {
  prog: PROG,
  usage: USAGE,
  help: `${USAGE}
Pick the Heads Up risks that belong in an initiative review deck.

Heads Up is the Initiative Risk Ledger. Its Risks and Ledgers tabs are read through the Sheets
MCP (\`get_values\`, whole tab by name) and saved unchanged; this script only selects and ranks.

Input: the Ledgers tab and the Risks tab, each as the \`get_values\` result (an object with a
\`values\` list, with or without a \`content\` wrapper) or a bare list of rows. Row 1 is the header.
A tab read in blocks is passed as several files after one \`--risks\` (or \`--ledgers\`): the first
has the header; later blocks may repeat it or leave it out. Dates must be ISO 8601 (exit 2 if not).

What it keeps, using the same rules as tpm-heads-up-read:
  - risks of this L1 (\`l1_key\`) that are not Closed and not soft-deleted
  - on a ledger that is not Archived
  - the L1 view: the initiative's own risks plus its open L2 risks raised to L1
  - by capability: every other open risk, per L2, for the capability health slides
Order is the app's: Materialized, then Raised to L1, then Priority (High, Medium, Low,
Unrated), then \`last_updated\` oldest first.

Output (--out): JSON with \`enrolled\`, \`l1_link\`, \`counts\`, \`l1_view\` (shown risks, \`l1_more\` for
the rest) and \`by_l2\` (\`open\`, \`high\`, \`raised\`, \`link\`) and \`open_risks\` (every kept
risk in brief, so findings drawn from Jira can be matched to a ledger risk). When the L1 has no
non-archived L1 row on the Ledgers tab, \`enrolled\` is false and nothing else is selected.

Exit codes: 0 written, 2 bad input.

Usage: ${PROG} --l1-key TPMO-1 --app-url URL --ledgers ledgers.json
                   --risks risks.json [more.json ...] [--today YYYY-MM-DD] --out heads_up.json

options:
  -h, --help            show this help message and exit
  --l1-key L1_KEY
  --app-url APP_URL     the Heads Up app URL, ending in /exec
  --ledgers LEDGERS [LEDGERS ...]
                        get_values result(s) for the Ledgers tab
  --risks RISKS [RISKS ...]
                        get_values result(s), Risks tab
  --today TODAY         YYYY-MM-DD (default: today in America/Chicago)
  --out OUT
`,
  options: [
    { flag: '--l1-key', kind: 'value', required: true },
    { flag: '--app-url', kind: 'value', required: true },
    { flag: '--ledgers', kind: 'some', required: true },
    { flag: '--risks', kind: 'some', required: true },
    { flag: '--today', kind: 'value' },
    { flag: '--out', kind: 'value', required: true },
  ],
};

/** One row of a tab, keyed by its header cell. */
export type SheetRow = Map<string, unknown>;

export interface HeadsUp {
  l1_key: string;
  enrolled: boolean;
  l1_link: string;
  counts: { open: number; raised: number; materialized: number; high: number };
  l1_view: ShapedRisk[];
  l1_more: number;
  by_l2: Map<unknown, { open: number; high: number; raised: number; link: string }>;
  open_risks: Pick<
    ShapedRisk,
    'id' | 'key' | 'title' | 'status' | 'priority' | 'raised' | 'update_due' | 'link'
  >[];
}

export interface ShapedRisk {
  id: unknown;
  key: unknown;
  title: string;
  status: unknown;
  priority: string;
  materialized: boolean;
  raised: boolean;
  next_step: string;
  update_due: boolean;
  last_updated: unknown;
  link: string;
}

function readValues(path: string, what: string): unknown[] {
  let data: unknown;
  try {
    data = readJson(path);
  } catch (err) {
    throw new Failure(2, `cannot read ${what} ${path}: ${errorText(err)}`);
  }
  if (isDict(data)) {
    data = get({ obj: data, key: 'content', fallback: data });
    data = isDict(data) ? get({ obj: data, key: 'values' }) : data;
  }
  if (!Array.isArray(data) || !data.length || !Array.isArray(data[0])) {
    throw new Failure(
      2,
      `${what} must be a get_values result: a \`values\` list with a header row first`
    );
  }
  return data;
}

/** `row[i] if i < len(row) else ""` for a row of any JSON type. */
function rowCell(row: unknown, i: number): unknown {
  if (Array.isArray(row)) return i < row.length ? row[i] : '';
  if (typeof row === 'string') return [...row][i] ?? '';
  throw new TypeError(`object of type '${typeof row}' has no len()`);
}

/**
 * Rows of one tab. Several files are blocks of one tab: the first has the header, later blocks
 * may repeat it or leave it out.
 */
export function loadRows(paths: string[], what: string): SheetRow[] {
  let header: string[] | null = null;
  const rows: SheetRow[] = [];
  for (const path of paths) {
    let data = readValues(path, what);
    const headerRow: unknown = data[0];
    const first = (Array.isArray(headerRow) ? headerRow : []).map((h) => pyStr(h).trim());
    if (header === null) {
      header = first;
      data = data.slice(1);
    } else if (first.length === header.length && first.every((h, i) => h === header?.[i])) {
      data = data.slice(1);
    }
    for (const row of data) {
      if (!truthy(row)) continue;
      const cells: SheetRow = new Map();
      header.forEach((h, i) => cells.set(h, rowCell(row, i)));
      rows.push(cells);
    }
  }
  return rows;
}

function requireColumns({
  rows,
  columns,
  what,
}: {
  rows: SheetRow[];
  columns: string[];
  what: string;
}): void {
  const [first] = rows;
  if (!first) return;
  const missing = columns.filter((c) => !first.has(c));
  if (missing.length) {
    throw new Failure(2, `${what} is missing columns: ${repr(sortedText(new Set(missing)))}`);
  }
}

function cell({
  row,
  column,
  fallback = null,
}: {
  row: SheetRow;
  column: string;
  fallback?: unknown;
}): unknown {
  return row.has(column) ? row.get(column) : fallback;
}

function required(row: SheetRow, column: string): unknown {
  if (!row.has(column)) throw new KeyError(repr(column));
  return row.get(column);
}

export function priorityOf(risk: SheetRow): string {
  const severity = hashable(cell({ row: risk, column: 'severity', fallback: '' }));
  const likelihood = hashable(cell({ row: risk, column: 'likelihood', fallback: '' }));
  const row =
    typeof severity === 'string' && Object.hasOwn(PRIORITY, severity)
      ? PRIORITY[severity]
      : undefined;
  if (!row || typeof likelihood !== 'string' || !Object.hasOwn(row, likelihood)) return 'Unrated';
  return row[likelihood] ?? 'Unrated';
}

function nthSunday({ year, month, nth }: { year: number; month: number; nth: number }): string {
  const first = isoText({ year, month, day: 1 });
  const weekday = (toOrdinal(first) - 1) % DAYS_PER_WEEK;
  const toSunday = (((SUNDAY - weekday) % DAYS_PER_WEEK) + DAYS_PER_WEEK) % DAYS_PER_WEEK;
  return addDays(first, toSunday + DAYS_PER_WEEK * (nth - 1));
}

/** America/Chicago's UTC offset in seconds at `utcSeconds` (seconds since 0001-01-01 UTC). */
export function chicagoOffsetSeconds(utcSeconds: number): number {
  const [year] = parts(fromOrdinal(Math.floor(utcSeconds / SECONDS_PER_DAY)));
  const change = DST_CHANGE_HOUR * SECONDS_PER_HOUR;
  const starts =
    toOrdinal(nthSunday({ year, month: DST_START_MONTH, nth: SECOND_SUNDAY })) * SECONDS_PER_DAY +
    change;
  const ends =
    toOrdinal(nthSunday({ year, month: DST_END_MONTH, nth: FIRST_SUNDAY })) * SECONDS_PER_DAY +
    change;
  // 2:00 local is 08:00 UTC in March (still CST) and 07:00 UTC in November (still CDT).
  return starts - CST_OFFSET_SECONDS <= utcSeconds && utcSeconds < ends - CDT_OFFSET_SECONDS
    ? CDT_OFFSET_SECONDS
    : CST_OFFSET_SECONDS;
}

/** The America/Chicago calendar date at `utcSeconds` (seconds since 0001-01-01 UTC). */
export function chicagoDateOf(utcSeconds: number): string {
  const local = utcSeconds + chicagoOffsetSeconds(utcSeconds);
  return fromOrdinal(Math.floor(local / SECONDS_PER_DAY));
}

/** The calendar date of a timestamp in America/Chicago; a timestamp with no offset is UTC. */
export function chicagoDate(timestamp: unknown): string | null {
  const stamp = fromIsoDateTime(asText(timestamp, 'replace').replaceAll('Z', '+00:00'));
  if (stamp === null) return null;
  const wallClock =
    toOrdinal(stamp.date) * SECONDS_PER_DAY +
    stamp.hour * SECONDS_PER_HOUR +
    stamp.minute * SECONDS_PER_MINUTE +
    stamp.second;
  return chicagoDateOf(wallClock - (stamp.offsetSeconds ?? 0));
}

function chicagoToday(): string {
  const epochSeconds = Math.floor(Date.now() / MS_PER_SECOND);
  return chicagoDateOf(toOrdinal('1970-01-01') * SECONDS_PER_DAY + epochSeconds);
}

export function trim(value: unknown, limit: number): string {
  const one = pyStr(truthy(value) ? value : '')
    .replace(/\s+/g, ' ')
    .trim();
  return pyLen(one) <= limit ? one : `${pySlice(one, 0, limit - 1).trimEnd()}…`;
}

function compareRisks(a: ShapedRisk, b: ShapedRisk): number {
  const rank = (r: ShapedRisk) => PRIORITY_RANK[r.priority] ?? RANK_UNRATED;
  return (
    Number(!a.materialized) - Number(!b.materialized) ||
    Number(!a.raised) - Number(!b.raised) ||
    rank(a) - rank(b) ||
    compareText(asText(a.last_updated, '__lt__'), asText(b.last_updated, '__lt__'))
  );
}

function shape({
  raw,
  appUrl,
  today,
  l1Key,
}: {
  raw: SheetRow;
  appUrl: string;
  today: string;
  l1Key: string;
}): ShapedRisk {
  const prio = priorityOf(raw);
  const updated = chicagoDate(cell({ row: raw, column: 'last_updated', fallback: '' }));
  if (updated === null) {
    throw new Failure(
      2,
      `${pyStr(required(raw, 'risk_id'))} has last_updated ${repr(cell({ row: raw, column: 'last_updated' }))}, which is not an ` +
        'ISO 8601 timestamp such as 2026-11-17T16:09:25.736Z; read the tab with its ' +
        'values unformatted'
    );
  }
  const stale = daysBetween(today, updated) > (STALE_DAYS[prio] ?? STALE_DAYS_UNRATED);
  const isL1 = required(raw, 'tracker_key') === l1Key;
  return {
    id: required(raw, 'risk_id'),
    key: required(raw, 'tracker_key'),
    title: trim(cell({ row: raw, column: 'title' }), TITLE_MAX),
    status: cell({ row: raw, column: 'status', fallback: '' }),
    priority: prio,
    materialized: cell({ row: raw, column: 'materialized' }) === 'TRUE',
    raised: cell({ row: raw, column: 'raised_to_l1' }) === 'TRUE' && !isL1,
    next_step: trim(cell({ row: raw, column: 'next_step_or_outcome' }), NEXT_STEP_MAX),
    update_due: stale,
    last_updated: cell({ row: raw, column: 'last_updated', fallback: '' }),
    link: `${appUrl}?risk=${pyStr(required(raw, 'risk_id'))}`,
  };
}

export function select({
  ledgers,
  risks,
  l1Key,
  appUrl,
  today,
}: {
  ledgers: SheetRow[];
  risks: SheetRow[];
  l1Key: string;
  appUrl: string;
  today: string;
}): HeadsUp {
  const own = ledgers.filter(
    (r) =>
      cell({ row: r, column: 'ledger_key' }) === l1Key &&
      cell({ row: r, column: 'ledger_type' }) === 'L1'
  );
  const enrolled = own.some((r) => cell({ row: r, column: 'link_state' }) !== 'Archived');
  const out: HeadsUp = {
    l1_key: l1Key,
    enrolled,
    l1_link: `${appUrl}?l1=${l1Key}`,
    counts: { open: 0, raised: 0, materialized: 0, high: 0 },
    l1_view: [],
    l1_more: 0,
    by_l2: new Map(),
    open_risks: [],
  };
  if (!enrolled) return out;
  const live = new Set(
    ledgers
      .filter((r) => cell({ row: r, column: 'link_state' }) !== 'Archived')
      .map((r) => hashable(required(r, 'ledger_key')))
  );
  const shaped = risks
    .filter(
      (r) =>
        cell({ row: r, column: 'l1_key' }) === l1Key &&
        !truthy(cell({ row: r, column: 'deleted_on' })) &&
        cell({ row: r, column: 'status' }) !== 'Closed' &&
        live.has(hashable(cell({ row: r, column: 'tracker_key' })))
    )
    .map((r) => shape({ raw: r, appUrl, today, l1Key }));
  shaped.sort(compareRisks);
  const l1View = shaped.filter((r) => r.key === l1Key || r.raised);
  out.counts = {
    open: shaped.length,
    raised: shaped.filter((r) => r.raised).length,
    materialized: shaped.filter((r) => r.materialized).length,
    high: shaped.filter((r) => r.priority === 'High').length,
  };
  out.open_risks = shaped.map((r) => ({
    id: r.id,
    key: r.key,
    title: r.title,
    status: r.status,
    priority: r.priority,
    raised: r.raised,
    update_due: r.update_due,
    link: r.link,
  }));
  out.l1_view = l1View.slice(0, MAX_L1_SHOWN);
  out.l1_more = Math.max(0, l1View.length - MAX_L1_SHOWN);
  const byL2 = out.by_l2;
  for (const risk of shaped) {
    if (risk.key === l1Key) continue;
    const key = hashable(risk.key);
    const entry = byL2.get(key) ?? {
      open: 0,
      high: 0,
      raised: 0,
      link: `${appUrl}?l2=${pyStr(risk.key)}`,
    };
    byL2.set(key, entry);
    entry.open += 1;
    entry.high += risk.priority === 'High' ? 1 : 0;
    entry.raised += risk.raised ? 1 : 0;
  }
  return out;
}

export function main(argv: string[]): number {
  return runMain('heads_up', SPEC, () => {
    const args = parseArgs(SPEC, argv);
    if (args === null) {
      process.stdout.write(SPEC.help);
      return 0;
    }
    const l1Key = argText(args, '--l1-key') ?? '';
    const appUrl = argText(args, '--app-url') ?? '';
    if (!/^[A-Z][A-Z0-9]*-\d+$/.test(l1Key)) {
      throw new Failure(2, `--l1-key ${repr(l1Key)} is not a Jira key`);
    }
    if (!/^https:\/\/[^\s?#]+$/.test(appUrl)) {
      throw new Failure(2, '--app-url must be an https URL without a query string');
    }
    const todayArg = argText(args, '--today');
    const today = todayArg ? fromIsoDate(todayArg) : chicagoToday();
    if (today === null) throw new Failure(2, '--today must be YYYY-MM-DD');

    const ledgers = loadRows(argTexts(args, '--ledgers'), 'ledgers');
    const risks = loadRows(argTexts(args, '--risks'), 'risks');
    requireColumns({
      rows: ledgers,
      columns: ['ledger_key', 'ledger_type', 'link_state'],
      what: 'the Ledgers tab',
    });
    requireColumns({
      rows: risks,
      columns: [
        'risk_id',
        'tracker_key',
        'l1_key',
        'title',
        'severity',
        'likelihood',
        'next_step_or_outcome',
        'status',
        'materialized',
        'raised_to_l1',
        'last_updated',
        'deleted_on',
      ],
      what: 'the Risks tab',
    });
    const result = select({ ledgers, risks, l1Key, appUrl, today });
    const outPath = argText(args, '--out') ?? '';
    writeJsonFile({ path: outPath, value: result, trailingNewline: true });
    const c = result.counts;
    if (!result.enrolled) {
      process.stdout.write(`${l1Key} is not enrolled in Heads Up; no risks selected.\n`);
    } else {
      process.stdout.write(
        `${l1Key}: ${c.open} open risk(s), ${c.raised} raised to L1, ` +
          `${c.materialized} materialized, ${c.high} High; ` +
          `${result.l1_view.length} on the L1 view (+${result.l1_more} more), ` +
          `${result.by_l2.size} capability ledger(s) with risks.\n`
      );
    }
    process.stdout.write(`${outPath}\n`);
    return 0;
  });
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2));
