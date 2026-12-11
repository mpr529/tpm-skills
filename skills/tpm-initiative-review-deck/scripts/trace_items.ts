#!/usr/bin/env node
/**
 * Put every drafted sentence in the authored file next to the Jira facts it may draw on, for the
 * trace check in Step 7 (references/trace_check.md).
 *
 *   trace_items.ts --extract extract.json --authored review.json [--asks asks.json]
 *                  [--heads-up heads_up.json] [--prior prior_rows.json] --out trace.json
 *
 * Writes {"initiative", "signals", "groups"?, "items": [{"id", "path", "text", "keys"}], "facts": {KEY: record},
 * "asks"?, "heads_up"?, "prior_rows"?}. An item is one string in the authored file that a reader
 * sees: `path` is where it sits (for example `why.TPMO-9101.text`), `keys` the Jira keys it is
 * about, from the text itself, its `why` or `key` entry, its theme `refs`, or a bare number that
 * matches a ticket of this deck. `facts` holds the extract record of the initiative and of every
 * capability, by key, so the checker looks up each item's keys first and reads one file.
 * Bracketed placeholders for the leads and fixed labels (tags, types, directions) are left out.
 *
 * Exit codes: 2 bad input.
 */
import { readFileSync, writeFileSync } from 'node:fs';

const USAGE =
  'usage: node scripts/trace_items.ts --extract <extract.json> --authored <review.json> [--asks <asks.json>] [--heads-up <heads_up.json>] [--prior <prior_rows.json>] --out <trace.json>';
const EXIT_INPUT = 2;
const KEY = /\b[A-Z][A-Z0-9]+-\d+\b/g;
// Fixed vocabularies and ids, not sentences: nothing to trace. `heads_up` holds risk ids and
// `outcome` one of Done, Partial, Not done, Dropped or [Confirm]; the `happened` text beside an
// outcome is the claim the checker reads.
const SKIP = new Set([
  'tags',
  'type',
  'direction',
  'label',
  'refs',
  'key',
  'id',
  'carried',
  'heads_up',
  'outcome',
]);
const PLACEHOLDER = /^\s*\[[^\]]*\]\s*$/;
const OTHER_GROUP = 'Other';

type Dict = Record<string, unknown>;
const isDict = (v: unknown): v is Dict => !!v && typeof v === 'object' && !Array.isArray(v);

export interface Item {
  id: number;
  path: string;
  text: string;
  keys: string[];
}

function keysNear(obj: Dict): string[] {
  const out: string[] = [];
  for (const field of ['key', 'refs', 'epic']) {
    const v = obj[field];
    for (const s of Array.isArray(v) ? v : [v])
      if (typeof s === 'string') out.push(...(s.match(KEY) ?? []));
  }
  return out;
}

export function itemsOf(authored: unknown): Item[] {
  const items: Item[] = [];
  const walk = (value: unknown, path: string[], context: string[]): void => {
    if (typeof value === 'string') {
      if (!value.trim() || PLACEHOLDER.test(value)) return;
      const keys = new Set([...context, ...(value.match(KEY) ?? [])]);
      items.push({
        id: items.length + 1,
        path: path.join('.'),
        text: value,
        keys: [...keys].sort(),
      });
      return;
    }
    if (Array.isArray(value)) {
      value.forEach((v, i) =>
        walk(v, [...path.slice(0, -1), `${path[path.length - 1] ?? ''}[${i}]`], context)
      );
      return;
    }
    if (!isDict(value)) return;
    const here = [...context, ...keysNear(value)];
    for (const [k, v] of Object.entries(value)) {
      if (SKIP.has(k)) continue;
      // short_names maps a key to its display name; the name is checked against that key.
      const own = (k.match(KEY) ?? []).filter((m) => m === k);
      walk(v, [...path, k], [...here, ...own]);
    }
  };
  walk(authored, [], []);
  return items;
}

function readJson(path: string, what: string): unknown {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as unknown;
  } catch (e) {
    throw new InputError(
      `cannot read ${what} ${path}: ${e instanceof Error ? e.message : String(e)}`
    );
  }
}

class InputError extends Error {}

export function buildTrace(
  extract: unknown,
  authored: unknown,
  extras: { asks?: unknown; headsUp?: unknown; prior?: unknown } = {}
): Dict & { items: Item[]; facts: Dict } {
  if (!isDict(extract) || !Array.isArray(extract['capabilities'])) {
    throw new InputError(
      'extract has no capabilities list; pass the extract.json that extract_jira.ts wrote'
    );
  }
  if (!isDict(authored)) throw new InputError('authored file is not a JSON object');
  const records = new Map<string, unknown>();
  const initiative = extract['initiative'];
  if (isDict(initiative) && typeof initiative['key'] === 'string')
    records.set(initiative['key'], initiative);
  for (const c of extract['capabilities'] as unknown[]) {
    if (isDict(c) && typeof c['key'] === 'string') records.set(c['key'], c);
  }
  const items = itemsOf(authored);
  // A group_status line names no key; it is about the capabilities in its group, which the L1
  // sets in extract.groups. Capabilities in no group form the Other row.
  const groups = Array.isArray(extract['groups']) ? (extract['groups'] as unknown[]) : [];
  const members = new Map<string, string[]>();
  for (const g of groups) {
    if (isDict(g) && typeof g['label'] === 'string' && Array.isArray(g['keys']))
      members.set(
        g['label'],
        g['keys'].filter((k): k is string => typeof k === 'string')
      );
  }
  const initiativeKey = isDict(initiative) ? initiative['key'] : undefined;
  if (members.size) {
    const grouped = new Set([...members.values()].flat());
    members.set(
      OTHER_GROUP,
      [...records.keys()].filter((k) => k !== initiativeKey && !grouped.has(k))
    );
  }
  for (const item of items) {
    for (const [label, keys] of members) {
      if (item.path.startsWith(`group_status.${label}.`)) item.keys = [...item.keys, ...keys];
    }
  }
  // A short list after a key ("TPMO-9101, 9103") or a bare number ("staffing for 9101") names a
  // ticket of this deck when the number matches one.
  const byNumber = new Map<string, string>();
  for (const k of records.keys()) byNumber.set(k.slice(k.lastIndexOf('-') + 1), k);
  for (const item of items) {
    const found = new Set(item.keys);
    for (const n of item.text.match(/(?<![A-Z0-9]-)\b\d{3,}\b/g) ?? []) {
      const k = byNumber.get(n);
      if (k) found.add(k);
    }
    item.keys = [...found].sort();
  }
  // Every record, not only the keyed ones: a status bullet or a lead draft names no key but may
  // still restate a date or a status from any capability.
  const facts: Dict = Object.fromEntries(records);
  const out: Dict & { items: Item[]; facts: Dict } = {
    initiative,
    generated: extract['generated'],
    baseline_date: extract['baseline_date'],
    signals: extract['signals'],
    ...(groups.length ? { groups } : {}),
    items,
    facts,
  };
  if (extras.asks !== undefined) out['asks'] = extras.asks;
  if (extras.headsUp !== undefined) out['heads_up'] = extras.headsUp;
  if (extras.prior !== undefined) out['prior_rows'] = extras.prior;
  return out;
}

export function main(argv: string[]): number {
  const flags: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] ?? '';
    if (a === '--help' || a === '-h') {
      console.log(USAGE);
      return 0;
    }
    if (!['--extract', '--authored', '--asks', '--heads-up', '--prior', '--out'].includes(a)) {
      console.error(`trace_items: unknown argument ${a}\n${USAGE}`);
      return EXIT_INPUT;
    }
    flags[a] = argv[++i] ?? '';
  }
  if (!flags['--extract'] || !flags['--authored'] || !flags['--out']) {
    console.error(USAGE);
    return EXIT_INPUT;
  }
  try {
    const opt = (flag: string, what: string) =>
      flags[flag] ? readJson(flags[flag], what) : undefined;
    const trace = buildTrace(
      readJson(flags['--extract'], 'extract'),
      readJson(flags['--authored'], 'authored file'),
      {
        asks: opt('--asks', 'asks file'),
        headsUp: opt('--heads-up', 'Heads Up file'),
        prior: opt('--prior', 'prior rows'),
      }
    );
    writeFileSync(flags['--out'], `${JSON.stringify(trace, null, 1)}\n`);
    const items = trace.items;
    const unkeyed = items.filter((i) => !i.keys.length).length;
    console.log(
      `trace_items: ${items.length} items (${unkeyed} without a Jira key), ${Object.keys(trace.facts).length} fact records, wrote ${flags['--out']}`
    );
    return 0;
  } catch (e) {
    if (e instanceof InputError) {
      console.error(`trace_items: ${e.message}`);
      return EXIT_INPUT;
    }
    throw e;
  }
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2));
