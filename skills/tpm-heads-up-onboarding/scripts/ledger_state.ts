#!/usr/bin/env node
/**
 * Step 2 of tpm-heads-up-onboarding: from the saved `Ledgers` and `Jira cache` tabs, work out where
 * one key stands, or (path F) where every initiative of one person stands, so the main agent never
 * reads the whole Jira cache tab.
 *
 *   ledger_state.ts --ledgers ledgers.json --jira-cache cache.json (--key TPMO-9001 | --assignee "Full Name")
 *
 * For `--key`: the key's type, name, Jira assignee and state (references/onboarding_paths.md,
 * Reading the state, first match wins), each capability of an initiative with its ledger state,
 * the initiative of a capability, and the tickets to read for the elevated-risks check (step 4).
 * For `--assignee`: the initiatives that person is assigned (exact name first, then through their
 * capabilities, then a partial name), each with its state and its capabilities missing a ledger.
 * `DEMO-` keys and initiatives Done in Jira are left out of `--assignee`. A capability belongs to an
 * initiative when its comma-separated `l1_keys` holds that key exactly. Names only, never email.
 *
 * Exit codes: 0 printed, 2 bad input.
 */
import { type Row, InputError, flags, one, readTab, requireColumns, run } from './sheet_rows.ts';

const PROG = 'ledger_state.ts';
const USAGE =
  'usage: node scripts/ledger_state.ts --ledgers <ledgers.json> --jira-cache <cache.json> (--key <KEY> | --assignee "<Full Name>")';
const KEY = /^[A-Z][A-Z0-9]*-\d+$/;
const DEMO = 'DEMO-';
export const STATES = [
  'Archived',
  'Enrolled, Done in Jira',
  'Enrolled',
  'Done in Jira',
  'Missing ledger',
  'Not enrolled',
  'Not found',
] as const;

type State = (typeof STATES)[number];

export interface Tabs {
  ledgers: Map<string, Row>;
  cache: Map<string, Row>;
}

function get(row: Row | undefined, column: string): string {
  return (row?.[column] ?? '').trim();
}

export function parentsOf(row: Row | undefined): string[] {
  return get(row, 'l1_keys')
    .split(',')
    .map((k) => k.trim())
    .filter((k) => k !== '');
}

function isEnrolled(key: string, tabs: Tabs): boolean {
  const ledger = tabs.ledgers.get(key);
  return ledger !== undefined && get(ledger, 'link_state') !== 'Archived';
}

/** The state of a key, checked in the documented order; the first that matches wins. */
export function stateOf(key: string, tabs: Tabs): State {
  const ledger = tabs.ledgers.get(key);
  if (ledger && get(ledger, 'link_state') === 'Archived') return 'Archived';
  if (ledger && get(ledger, 'jira_status') === 'Done') return 'Enrolled, Done in Jira';
  if (ledger) return 'Enrolled';
  const row = tabs.cache.get(key);
  if (!row) return 'Not found';
  const capability = get(row, 'type') === 'Capability';
  if (capability && get(row, 'status_category') === 'Done') return 'Done in Jira';
  if (capability && parentsOf(row).some((k) => isEnrolled(k, tabs))) return 'Missing ledger';
  return 'Not enrolled';
}

/** Capabilities of an initiative: Jira cache rows whose `l1_keys` holds it, plus its L2 ledgers. */
export function capabilitiesOf(initiative: string, tabs: Tabs): string[] {
  const fromCache = [...tabs.cache.values()]
    .filter((r) => get(r, 'type') === 'Capability' && parentsOf(r).includes(initiative))
    .map((r) => get(r, 'key'));
  const fromLedgers = [...tabs.ledgers.values()]
    .filter((r) => get(r, 'ledger_type') === 'L2' && get(r, 'l1_key') === initiative)
    .map((r) => get(r, 'ledger_key'));
  return [...new Set([...fromCache, ...fromLedgers])].sort();
}

function nameOf(key: string, tabs: Tabs): string {
  return get(tabs.cache.get(key), 'name') || get(tabs.ledgers.get(key), 'name');
}

function assigneeOf(key: string, tabs: Tabs): string {
  return get(tabs.cache.get(key), 'assignee_name') || get(tabs.ledgers.get(key), 'assignee_name');
}

function typeOf(key: string, tabs: Tabs): string {
  const type = get(tabs.cache.get(key), 'type');
  if (type) return type;
  return get(tabs.ledgers.get(key), 'ledger_type') === 'L2' ? 'Capability' : 'Initiative';
}

function line(key: string, tabs: Tabs): string {
  const assignee = assigneeOf(key, tabs) || '(no assignee in Jira)';
  return `${key} · ${typeOf(key, tabs)} · ${nameOf(key, tabs)} · ${assignee} · ${stateOf(key, tabs)}`;
}

/** Tickets for the elevated-risks check: the initiative and its capabilities not Done in Jira. */
export function ticketsFor(initiative: string, tabs: Tabs): string[] {
  const done = (k: string) => get(tabs.cache.get(k), 'status_category') === 'Done';
  return [initiative, ...capabilitiesOf(initiative, tabs).filter((k) => !done(k))];
}

export function describeKey(key: string, tabs: Tabs): string[] {
  const lines = [line(key, tabs)];
  if (stateOf(key, tabs) === 'Not found') return lines;
  const initiatives =
    typeOf(key, tabs) === 'Capability'
      ? [...new Set([...parentsOf(tabs.cache.get(key)), get(tabs.ledgers.get(key), 'l1_key')])]
          .filter((k) => k !== '' && k !== key)
          .sort()
      : [key];
  for (const initiative of initiatives) {
    if (initiative !== key) lines.push(`Initiative: ${line(initiative, tabs)}`);
    const caps = capabilitiesOf(initiative, tabs);
    lines.push(
      `Capabilities of ${initiative}: ${caps.length}`,
      ...caps.map((c) => `  ${line(c, tabs)}`)
    );
    lines.push(`Tickets for the elevated-risks check: ${ticketsFor(initiative, tabs).join(', ')}`);
  }
  return lines;
}

function initiativeRows(tabs: Tabs): Row[] {
  return [...tabs.cache.values()].filter(
    (r) =>
      get(r, 'type') === 'Initiative' &&
      !get(r, 'key').startsWith(DEMO) &&
      get(r, 'status_category') !== 'Done'
  );
}

function matching({ rows, name, exact }: { rows: Row[]; name: string; exact: boolean }): Row[] {
  const want = name.trim().toLowerCase();
  return rows.filter((r) => {
    const have = get(r, 'assignee_name').toLowerCase();
    return have !== '' && (exact ? have === want : have.includes(want));
  });
}

function summary(initiative: string, tabs: Tabs): string {
  const missing = capabilitiesOf(initiative, tabs).filter(
    (c) => stateOf(c, tabs) === 'Missing ledger'
  );
  return `${initiative} · ${nameOf(initiative, tabs)} · ${stateOf(initiative, tabs)} · missing a ledger: ${missing.join(', ') || 'none'}`;
}

/** Path F: the initiatives one person covers. */
export function describeAssignee(name: string, tabs: Tabs): string[] {
  const initiatives = initiativeRows(tabs);
  const live = new Set(initiatives.map((r) => get(r, 'key')));
  const exact = matching({ rows: initiatives, name, exact: true });
  if (exact.length > 0) {
    return [
      `Initiatives assigned to ${name}: ${exact.length}`,
      ...exact.map((r) => summary(get(r, 'key'), tabs)),
    ];
  }
  const capabilities = [...tabs.cache.values()].filter((r) => get(r, 'type') === 'Capability');
  const viaCaps = [
    ...new Set(matching({ rows: capabilities, name, exact: true }).flatMap(parentsOf)),
  ].filter((k) => live.has(k));
  if (viaCaps.length > 0) {
    return [
      `No initiative is assigned to ${name}; found through their capabilities: ${viaCaps.length}`,
      ...viaCaps.sort().map((k) => summary(k, tabs)),
    ];
  }
  const partial = matching({ rows: initiatives, name, exact: false });
  const names = [...new Set(partial.map((r) => get(r, 'assignee_name')))].sort();
  if (names.length > 1) return [`"${name}" matches several people; ask which: ${names.join('; ')}`];
  if (names.length === 1) {
    return [
      `Initiatives assigned to ${names[0]} (partial name "${name}"): ${partial.length}`,
      ...partial.map((r) => summary(get(r, 'key'), tabs)),
    ];
  }
  return [
    `No initiative or capability is assigned to "${name}"; ask for the keys of the initiatives they cover.`,
  ];
}

export function loadTabs({ ledgers, cache }: { ledgers: Row[]; cache: Row[] }): Tabs {
  return {
    ledgers: new Map(ledgers.map((r) => [get(r, 'ledger_key'), r])),
    cache: new Map(cache.map((r) => [get(r, 'key'), r])),
  };
}

export function main(argv: string[]): number {
  return run(PROG, () => {
    const values = flags({
      argv,
      usage: USAGE,
      options: {
        ledgers: { type: 'string' },
        'jira-cache': { type: 'string' },
        key: { type: 'string' },
        assignee: { type: 'string' },
      },
    });
    const ledgersPath = one(values, 'ledgers');
    const cachePath = one(values, 'jira-cache');
    const key = one(values, 'key');
    const assignee = one(values, 'assignee');
    if (ledgersPath === undefined || cachePath === undefined) {
      throw new InputError(`--ledgers and --jira-cache are required\n${USAGE}`);
    }
    if ((key === undefined) === (assignee === undefined)) {
      throw new InputError(`give exactly one of --key or --assignee\n${USAGE}`);
    }
    if (key !== undefined && !KEY.test(key)) throw new InputError(`--key ${key} is not a Jira key`);
    if (assignee !== undefined && assignee.trim() === '')
      throw new InputError('--assignee is empty');
    const ledgers = readTab([ledgersPath], 'the Ledgers tab');
    requireColumns({
      tab: ledgers,
      columns: [
        'ledger_key',
        'ledger_type',
        'name',
        'assignee_name',
        'l1_key',
        'link_state',
        'jira_status',
      ],
      what: 'the Ledgers tab',
    });
    const cache = readTab([cachePath], 'the Jira cache tab');
    requireColumns({
      tab: cache,
      columns: ['key', 'type', 'name', 'status_category', 'assignee_name', 'l1_keys'],
      what: 'the Jira cache tab',
    });
    const tabs = loadTabs({ ledgers: ledgers.rows, cache: cache.rows });
    const lines =
      key !== undefined ? describeKey(key, tabs) : describeAssignee(assignee ?? '', tabs);
    process.stdout.write(`${lines.join('\n')}\n`);
    return 0;
  });
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2));
