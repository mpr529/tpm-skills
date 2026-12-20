/**
 * Shared helpers for the Heads Up skills' scripts: read a saved Google Sheets `get_values` result
 * into rows keyed by header, work out the state of a key from the Ledgers and Jira cache rows, show
 * a person by name instead of email, and count days in America/Chicago. Node built-ins only;
 * nothing here calls the network.
 *
 * tpm-heads-up-read, tpm-heads-up-write and tpm-heads-up-onboarding each ship an identical copy of
 * this file in `scripts/sheet_rows.ts` (a skill never reads another skill's files at run time).
 * Edit the tpm-heads-up-read copy, then run `pnpm run sync:copies`.
 */
import { readFileSync } from 'node:fs';
import { parseArgs, type ParseArgsConfig } from 'node:util';

/** One row of a tab, keyed by the header cell in row 1. A missing trailing cell reads as ''. */
export type Row = Record<string, string>;

export interface Tab {
  header: string[];
  rows: Row[];
  /** Rows received, header and blank rows included, across every block. */
  received: number;
}

/** Bad input: the script prints `<prog>: <message>` and exits 2. */
export class InputError extends Error {}

const EXIT_INPUT = 2;
const UNWRAP_DEPTH = 4;
const MS_PER_DAY = 86_400_000;
const CHICAGO = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Chicago',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function readJsonFile(path: string, what: string): unknown {
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch (error) {
    throw new InputError(
      `cannot read ${what} ${path}: ${error instanceof Error ? error.message : String(error)}`
    );
  }
  try {
    return JSON.parse(text) as unknown;
  } catch (error) {
    throw new InputError(
      `${what} ${path} is not JSON: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

/** A tool result saved as text: `[{"type":"text","text":"{…}"}]`, or a bare JSON string. */
function textPayload(data: unknown): unknown {
  if (typeof data === 'string') {
    try {
      return JSON.parse(data) as unknown;
    } catch {
      return data;
    }
  }
  if (
    Array.isArray(data) &&
    data.length > 0 &&
    data.every((d): d is Record<string, unknown> => isRecord(d) && 'text' in d)
  ) {
    return textPayload(data.map((d) => String(d['text'])).join(''));
  }
  return data;
}

/**
 * The rows of a `get_values` result: an object with a `values` list (inside a `content` or
 * `result` wrapper or not), the same saved as tool-result text, or a bare list of rows.
 */
export function valuesOf(data: unknown, what: string): unknown[][] {
  let value = data;
  for (let depth = 0; depth < UNWRAP_DEPTH; depth++) {
    value = textPayload(value);
    if (!isRecord(value)) break;
    value = value['values'] ?? value['content'] ?? value['result'] ?? value;
    if (Array.isArray(value) && value.every((row) => Array.isArray(row))) break;
  }
  if (!Array.isArray(value) || !value.every((row) => Array.isArray(row))) {
    throw new InputError(
      `${what} is not a get_values result: expected a \`values\` list of rows, header first`
    );
  }
  return value as unknown[][];
}

export function cellText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  return String(value);
}

/**
 * Every row of one tab. Several files are blocks of the same tab: the first holds the header;
 * a later block may repeat it or leave it out. Blank rows are skipped.
 */
export function readTab(paths: string[], what: string): Tab {
  if (paths.length === 0) throw new InputError(`no file given for ${what}`);
  let header: string[] | null = null;
  const rows: Row[] = [];
  let received = 0;
  for (const path of paths) {
    let values = valuesOf(readJsonFile(path, what), `${what} ${path}`);
    received += values.length;
    const first = (values[0] ?? []).map((h) => cellText(h).trim());
    if (header === null) {
      if (first.length === 0) throw new InputError(`${what} ${path} has no header row`);
      header = first;
      values = values.slice(1);
    } else if (first.join('\u0000') === header.join('\u0000')) {
      values = values.slice(1);
    }
    for (const raw of values) {
      const cells = raw.map(cellText);
      if (cells.every((c) => c.trim() === '')) continue;
      const row: Row = {};
      header.forEach((name, i) => {
        row[name] = cells[i] ?? '';
      });
      rows.push(row);
    }
  }
  return { header: header ?? [], rows, received };
}

export function requireColumns({
  tab,
  columns,
  what,
}: {
  tab: Tab;
  columns: string[];
  what: string;
}): void {
  const missing = columns.filter((c) => !tab.header.includes(c));
  if (missing.length > 0) {
    throw new InputError(`${what} is missing column(s): ${missing.join(', ')}`);
  }
}

function capitalize(word: string): string {
  return word
    .replace(/\d+$/, '')
    .split('-')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join('-');
}

/** `jordan.avery@example.com` → "Jordan Avery" (the heads-up-names-from-email rule). */
export function nameFromEmail(email: string): string {
  const local = email.trim().split('@')[0] ?? '';
  return local
    .split(/[._]/)
    .map(capitalize)
    .filter((w) => w !== '')
    .join(' ');
}

/** A person as shown in chat: a name for an email, anything else as written. */
export function personName(value: string): string {
  const text = value.trim();
  return /^[^\s@]+@[^\s@]+$/.test(text) ? nameFromEmail(text) : text;
}

/** An `owners` cell (comma-separated) as names. */
export function ownerNames(cell: string): string[] {
  return cell
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part !== '')
    .map(personName);
}

/** The America/Chicago calendar date of a timestamp or `YYYY-MM-DD` day, or null if neither. */
export function chicagoDate(stamp: string): string | null {
  const text = stamp.trim();
  if (text === '') return null;
  if (ISO_DAY.test(text)) return isoDay(text) === null ? null : text;
  if (!/^\d{4}-\d{2}-\d{2}T/.test(text)) return null;
  const time = Date.parse(text);
  return Number.isNaN(time) ? null : CHICAGO.format(new Date(time));
}

export function chicagoToday(now: Date = new Date()): string {
  return CHICAGO.format(now);
}

/** Days since 1970-01-01 for a real `YYYY-MM-DD` date, or null (February 30 is not one). */
export function isoDay(text: string): number | null {
  const match = text.match(ISO_DAY);
  if (!match) return null;
  const [year, month, day] = match.slice(1).map(Number) as [number, number, number];
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1) return null;
  return date.getUTCDate() === day ? date.getTime() / MS_PER_DAY : null;
}

/** Whole calendar days from `earlier` to `later`, both `YYYY-MM-DD`. */
export function daysBetween({ later, earlier }: { later: string; earlier: string }): number {
  const a = isoDay(later);
  const b = isoDay(earlier);
  if (a === null || b === null) throw new InputError(`not a date: ${a === null ? later : earlier}`);
  return a - b;
}

/** `--today` if given (checked), else today in America/Chicago. */
export function todayFrom(value: string | undefined): string {
  if (value === undefined) return chicagoToday();
  if (isoDay(value) === null) throw new InputError('--today must be a real date, YYYY-MM-DD');
  return value;
}

/** The states of a key, in the order they are checked (the first that matches wins). */
export const KEY_STATES = [
  'Archived',
  'Enrolled, Done in Jira',
  'Enrolled',
  'Done in Jira',
  'Missing ledger',
  'Not enrolled',
  'Not found',
] as const;

export type KeyState = (typeof KEY_STATES)[number];

function field(row: Row | undefined, column: string): string {
  return (row?.[column] ?? '').trim();
}

/** A Jira cache row's `l1_keys`, split on commas. */
export function l1KeysOf(row: Row | undefined): string[] {
  return field(row, 'l1_keys')
    .split(',')
    .map((k) => k.trim())
    .filter((k) => k !== '');
}

/**
 * The state of a key from the Ledgers rows (by `ledger_key`) and the Jira cache rows (by `key`),
 * in the order of KEY_STATES. One copy for ledger_state.ts and query_risks.ts, so they never drift.
 */
export function keyState({
  key,
  ledgers,
  cache,
}: {
  key: string;
  ledgers: Map<string, Row>;
  cache: Map<string, Row>;
}): KeyState {
  const enrolled = (k: string) => {
    const ledger = ledgers.get(k);
    return ledger !== undefined && field(ledger, 'link_state') !== 'Archived';
  };
  const ledger = ledgers.get(key);
  if (ledger && field(ledger, 'link_state') === 'Archived') return 'Archived';
  if (ledger && field(ledger, 'jira_status') === 'Done') return 'Enrolled, Done in Jira';
  if (ledger) return 'Enrolled';
  const row = cache.get(key);
  if (!row) return 'Not found';
  if (field(row, 'type') !== 'Capability') return 'Not enrolled';
  if (field(row, 'status_category') === 'Done') return 'Done in Jira';
  return l1KeysOf(row).some(enrolled) ? 'Missing ledger' : 'Not enrolled';
}

/** Text on one line, cut to `limit` characters with an ellipsis. */
export function short(text: string, limit: number): string {
  const line = text.replace(/\s+/g, ' ').trim();
  const chars = [...line];
  return chars.length <= limit
    ? line
    : `${chars
        .slice(0, limit - 1)
        .join('')
        .trimEnd()}…`;
}

export type Flags = Record<string, string | boolean | (string | boolean)[] | undefined>;

/** Parse flags with node:util, turning its errors into input errors that show the usage. */
export function flags({
  argv,
  options,
  usage,
}: {
  argv: string[];
  options: NonNullable<ParseArgsConfig['options']>;
  usage: string;
}): Flags {
  try {
    return parseArgs({ args: argv, options, strict: true, allowPositionals: false }).values;
  } catch (error) {
    throw new InputError(`${error instanceof Error ? error.message : String(error)}\n${usage}`);
  }
}

/** A string flag's value, or undefined. */
export function one(values: Flags, name: string): string | undefined {
  const value = values[name];
  return typeof value === 'string' ? value : undefined;
}

/** A repeatable string flag's values, in order. */
export function many(values: Flags, name: string): string[] {
  const value = values[name];
  if (Array.isArray(value)) return value.filter((v): v is string => typeof v === 'string');
  return typeof value === 'string' ? [value] : [];
}

/** Run a script's main, printing an input error as `<prog>: <message>` with exit code 2. */
export function run(prog: string, main: () => number): number {
  try {
    return main();
  } catch (error) {
    if (error instanceof InputError) {
      process.stderr.write(`${prog}: ${error.message}\n`);
      return EXIT_INPUT;
    }
    throw error;
  }
}
