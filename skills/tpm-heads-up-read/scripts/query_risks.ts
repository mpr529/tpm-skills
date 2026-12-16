#!/usr/bin/env node
/**
 * Answer a Heads Up question from the saved tabs: the counts and the most urgent risks in a scope,
 * computed by references/computed_rules.md (Priority, update due, no next step, raised to L1,
 * order) with today in America/Chicago.
 *
 *   query_risks.ts --ledgers ledgers.json --risks risks.json [--risks block2.json ...]
 *                  [--jira-cache cache.json] --app-url URL
 *                  (--initiative KEY ... [--all-capabilities] | --capability KEY ... |
 *                   --risk R-0042 ... | --company)
 *                  [--only open|raised|materialized|update-due|no-next-step|high ...]
 *                  [--include-demo] [--limit 10] [--today YYYY-MM-DD]
 *
 * An initiative's scope is the app's L1 view (its own risks plus its open capability risks raised
 * to L1) unless `--all-capabilities` asks for every risk whose `l1_key` is the initiative.
 * Soft-deleted risks, risks on an archived or missing ledger and `DEMO-` keys are left out (and
 * counted under `left_out`). A key in the scope with no live ledger is reported under `no_ledger`
 * by its state; for several initiatives or company-wide, everything in the Jira cache with no
 * ledger is listed. An open risk whose `last_updated` is blank or not a date cannot be checked for
 * update due, so it sorts last in its group and its ID is listed under `undated`, also under
 * `--only update-due` (which hides it from `risks`), where the other `--only` filters still apply. People are shown
 * by name, never email.
 *
 * Prints one JSON object. Exit codes: 0 answered, 2 bad input.
 */
import {
  type Flags,
  type Row,
  InputError,
  chicagoDate,
  daysBetween,
  flags,
  keyState,
  many,
  one,
  ownerNames,
  readTab,
  requireColumns,
  run,
  short,
  todayFrom,
} from './sheet_rows.ts';

const PROG = 'query_risks.ts';
const USAGE =
  'usage: node scripts/query_risks.ts --ledgers <ledgers.json> --risks <risks.json> [--risks <block.json> ...] [--jira-cache <cache.json>] --app-url <APP_URL> (--initiative <KEY> ... [--all-capabilities] | --capability <KEY> ... | --risk <R-ID> ... | --company) [--only <filter> ...] [--include-demo] [--limit N] [--today YYYY-MM-DD]';
const DEFAULT_LIMIT = 10;
const TEXT_CHARS = 160;
const LIST_CAP = 20;

/** Severity -> likelihood -> priority: the Priority table of references/computed_rules.md. */
export const PRIORITY: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  Critical: { Unlikely: 'Medium', Possible: 'High', Likely: 'High', 'Almost certain': 'High' },
  Major: { Unlikely: 'Low', Possible: 'Medium', Likely: 'High', 'Almost certain': 'High' },
  Moderate: { Unlikely: 'Low', Possible: 'Low', Likely: 'Medium', 'Almost certain': 'Medium' },
  Minor: { Unlikely: 'Low', Possible: 'Low', Likely: 'Low', 'Almost certain': 'Low' },
};
/** Days since `last_updated` after which a risk is update due, by Priority. */
export const STALE_DAYS: Readonly<Record<string, number>> = {
  High: 7,
  Medium: 14,
  Low: 30,
  Unrated: 7,
};
export const PRIORITY_ORDER = ['High', 'Medium', 'Low', 'Unrated'] as const;
export const FILTERS = [
  'open',
  'raised',
  'materialized',
  'update-due',
  'no-next-step',
  'high',
] as const;
const KEY = /^[A-Z][A-Z0-9]*-\d+$/;
const RISK_ID = /^R-\d+$/;
const DEMO = 'DEMO-';

type Filter = (typeof FILTERS)[number];

export interface Scope {
  kind: 'initiative' | 'capability' | 'risk' | 'company';
  keys: string[];
  allCapabilities: boolean;
}

export interface Shaped {
  id: string;
  link: string;
  ledger: string;
  title: string;
  status: string;
  priority: string;
  open: boolean;
  materialized: boolean;
  raised: boolean;
  materialized_days?: number;
  raised_days?: number;
  impact: string;
  source: string;
  owners: string[];
  description: string;
  next_step?: string;
  outcome?: string;
  update_due: boolean;
  days_over?: number;
  last_updated: string;
}

interface NoLedger {
  key: string;
  name: string;
  state: string;
}

function get(row: Row, column: string): string {
  return (row[column] ?? '').trim();
}

function isTrue(value: string): boolean {
  return value.toUpperCase() === 'TRUE';
}

export function priorityOf(severity: string, likelihood: string): string {
  return PRIORITY[severity.trim()]?.[likelihood.trim()] ?? 'Unrated';
}

function since(stamp: string, today: string): number | undefined {
  const day = chicagoDate(stamp);
  return day === null ? undefined : daysBetween({ later: today, earlier: day });
}

function withPrior({
  days,
  prior,
}: {
  days: number | undefined;
  prior: string;
}): number | undefined {
  if (days === undefined) return undefined;
  const extra = Number(prior);
  return prior !== '' && Number.isFinite(extra) ? days + extra : days;
}

export function shape(risk: Row, { today, appUrl }: { today: string; appUrl: string }): Shaped {
  const status = get(risk, 'status');
  const open = status !== 'Closed';
  const priority = priorityOf(get(risk, 'severity'), get(risk, 'likelihood'));
  const tracker = get(risk, 'tracker_key');
  const materialized = open && isTrue(get(risk, 'materialized'));
  const raised = open && isTrue(get(risk, 'raised_to_l1')) && tracker !== get(risk, 'l1_key');
  const updated = since(get(risk, 'last_updated'), today);
  const over = updated === undefined ? undefined : updated - (STALE_DAYS[priority] ?? 0);
  const next = short(get(risk, 'next_step_or_outcome'), TEXT_CHARS);
  const shaped: Shaped = {
    id: get(risk, 'risk_id'),
    link: `${appUrl}?risk=${get(risk, 'risk_id')}`,
    ledger: tracker,
    title: get(risk, 'title'),
    status,
    priority,
    open,
    materialized,
    raised,
    impact: get(risk, 'impact'),
    source: get(risk, 'source'),
    owners: ownerNames(get(risk, 'owners')),
    description: short(get(risk, 'description'), TEXT_CHARS),
    update_due: open && over !== undefined && over > 0,
    last_updated: get(risk, 'last_updated'),
  };
  if (open) shaped.next_step = next || 'none';
  else shaped.outcome = next;
  if (shaped.update_due) shaped.days_over = over;
  if (materialized) {
    const days = since(get(risk, 'materialized_on'), today);
    shaped.materialized_days = withPrior({ days, prior: get(risk, 'materialized_days_prior') });
  }
  if (raised) {
    const days = since(get(risk, 'raised_on'), today);
    shaped.raised_days = withPrior({ days, prior: get(risk, 'raised_days_prior') });
  }
  return shaped;
}

function timeOf(value: string): number {
  const time = Date.parse(value);
  return Number.isNaN(time) ? Number.POSITIVE_INFINITY : time;
}

/** The app's order: Materialized, Raised to L1, Priority, then `last_updated` oldest first. */
export function compareRisks(a: Shaped, b: Shaped): number {
  const rank = (r: Shaped) => PRIORITY_ORDER.findIndex((p) => p === r.priority);
  return (
    Number(b.materialized) - Number(a.materialized) ||
    Number(b.raised) - Number(a.raised) ||
    rank(a) - rank(b) ||
    timeOf(a.last_updated) - timeOf(b.last_updated)
  );
}

function inScope({ risk, row, scope }: { risk: Shaped; row: Row; scope: Scope }): boolean {
  const l1 = get(row, 'l1_key');
  if (scope.kind === 'company') return true;
  if (scope.kind === 'risk') return scope.keys.includes(risk.id);
  if (scope.kind === 'capability') return scope.keys.includes(risk.ledger);
  if (scope.allCapabilities) return scope.keys.includes(l1);
  return scope.keys.includes(risk.ledger) || (risk.raised && scope.keys.includes(l1));
}

function passes(risk: Shaped, only: Filter[]): boolean {
  const checks: Record<Filter, boolean> = {
    open: risk.open,
    raised: risk.raised,
    materialized: risk.materialized,
    'update-due': risk.update_due,
    'no-next-step': risk.open && risk.next_step === 'none',
    high: risk.open && risk.priority === 'High',
  };
  return only.every((f) => checks[f]);
}

function isDemo(row: Row): boolean {
  return [get(row, 'tracker_key'), get(row, 'l1_key')].some((k) => k.startsWith(DEMO));
}

/** The state of a key with no live ledger (null when it has one), from sheet_rows.ts keyState. */
export function stateOf({
  key,
  ledgers,
  cache,
}: {
  key: string;
  ledgers: Map<string, Row>;
  cache: Map<string, Row> | null;
}): string | null {
  const ledger = ledgers.get(key);
  if (ledger && get(ledger, 'link_state') !== 'Archived') return null;
  if (cache === null) {
    return ledger ? 'Archived' : 'No ledger (read the Jira cache tab for its state)';
  }
  return keyState({ key, ledgers, cache });
}

function candidates({ scope, cache }: { scope: Scope; cache: Map<string, Row> | null }): string[] {
  if (scope.kind === 'risk') return [];
  if (scope.kind === 'capability' || (scope.keys.length === 1 && scope.kind === 'initiative')) {
    return scope.keys;
  }
  if (cache === null) return scope.keys;
  const rows = [...cache.values()].filter((r) => !get(r, 'key').startsWith(DEMO));
  if (scope.kind === 'company') return rows.map((r) => get(r, 'key'));
  const linked = rows.filter((r) =>
    get(r, 'l1_keys')
      .split(',')
      .some((k) => scope.keys.includes(k.trim()))
  );
  return [...scope.keys, ...linked.map((r) => get(r, 'key'))];
}

function noLedger({
  scope,
  ledgers,
  cache,
}: {
  scope: Scope;
  ledgers: Map<string, Row>;
  cache: Map<string, Row> | null;
}): { listed: NoLedger[]; total: Record<string, number> } {
  const found: NoLedger[] = [];
  for (const key of new Set(candidates({ scope, cache }))) {
    const state = stateOf({ key, ledgers, cache });
    const name = get(cache?.get(key) ?? ledgers.get(key) ?? {}, 'name');
    if (state !== null) found.push({ key, name, state });
  }
  const total: Record<string, number> = {};
  for (const item of found) total[item.state] = (total[item.state] ?? 0) + 1;
  const listed = Object.keys(total).flatMap((state) =>
    found.filter((f) => f.state === state).slice(0, LIST_CAP)
  );
  return { listed, total };
}

function describeScope(scope: Scope): string {
  if (scope.kind === 'company') return 'company-wide';
  if (scope.kind !== 'initiative') return `${scope.kind} ${scope.keys.join(', ')}`;
  const view = scope.allCapabilities
    ? 'every risk whose l1_key is the initiative'
    : 'L1 view: its own risks plus its open capability risks raised to L1';
  return `initiative ${scope.keys.join(', ')} (${view})`;
}

export function query({
  ledgers,
  risks,
  cache,
  options,
}: {
  ledgers: Row[];
  risks: Row[];
  cache: Row[] | null;
  options: {
    scope: Scope;
    only: Filter[];
    includeDemo: boolean;
    limit: number;
    today: string;
    appUrl: string;
  };
}): Record<string, unknown> {
  const { scope, today } = options;
  const byKey = new Map(ledgers.map((r) => [get(r, 'ledger_key'), r]));
  const cacheByKey = cache === null ? null : new Map(cache.map((r) => [get(r, 'key'), r]));
  const live = (key: string) => stateOf({ key, ledgers: byKey, cache: null }) === null;
  const demoAsked = scope.keys.some((k) => k.startsWith(DEMO)) || options.includeDemo;
  const leftOut = { deleted: 0, archived_or_no_ledger: 0, demo: 0 };
  const kept: Shaped[] = [];
  for (const row of risks) {
    const risk = shape(row, { today, appUrl: options.appUrl });
    if (!inScope({ risk, row, scope })) continue;
    if (get(row, 'deleted_on') !== '') leftOut.deleted += 1;
    else if (!live(risk.ledger)) leftOut.archived_or_no_ledger += 1;
    else if (isDemo(row) && !demoAsked) leftOut.demo += 1;
    else kept.push(risk);
  }
  const matched = kept.filter((r) => passes(r, options.only)).sort(compareRisks);
  const open = matched.filter((r) => r.open);
  const withoutDueFilter = options.only.filter((f) => f !== 'update-due');
  const undated = kept
    .filter((r) => r.open && passes(r, withoutDueFilter) && chicagoDate(r.last_updated) === null)
    .map((r) => r.id);
  return {
    scope: describeScope(scope),
    today,
    filters: options.only,
    left_out: leftOut,
    counts: {
      matched: matched.length,
      open: open.length,
      raised_to_l1: open.filter((r) => r.raised).length,
      materialized: open.filter((r) => r.materialized).length,
      high: open.filter((r) => r.priority === 'High').length,
      update_due: open.filter((r) => r.update_due).length,
      no_next_step: open.filter((r) => r.next_step === 'none').length,
    },
    shown: Math.min(options.limit, matched.length),
    risks: matched.slice(0, options.limit).map(({ open: _o, last_updated: _l, ...rest }) => rest),
    no_ledger: noLedger({ scope, ledgers: byKey, cache: cacheByKey }),
    undated,
    ...(scope.kind === 'risk' ? { not_on_risks_tab: missingIds(scope.keys, risks) } : {}),
  };
}

function missingIds(ids: string[], risks: Row[]): string[] {
  const present = new Set(risks.map((r) => get(r, 'risk_id')));
  return ids.filter((id) => !present.has(id));
}

function scopeFrom(values: Flags): Scope {
  const pick = (name: string) => many(values, name);
  const kinds = [
    ['initiative', pick('initiative')],
    ['capability', pick('capability')],
    ['risk', pick('risk')],
  ] as const;
  const given = kinds.filter(([, keys]) => keys.length > 0);
  const company = values['company'] === true;
  if (given.length + Number(company) !== 1) {
    throw new InputError(
      `give exactly one scope: --initiative, --capability, --risk or --company\n${USAGE}`
    );
  }
  if (company) return { kind: 'company', keys: [], allCapabilities: false };
  const [kind, keys] = given[0] ?? ['initiative', []];
  const pattern = kind === 'risk' ? RISK_ID : KEY;
  const bad = keys.filter((k) => !pattern.test(k));
  if (bad.length > 0) throw new InputError(`--${kind} ${bad.join(', ')} is not a valid key`);
  const allCapabilities = values['all-capabilities'] === true;
  if (allCapabilities && kind !== 'initiative') {
    throw new InputError('--all-capabilities goes with --initiative');
  }
  return { kind, keys: [...keys], allCapabilities };
}

function filtersFrom(values: string[]): Filter[] {
  const filters: Filter[] = [];
  const bad: string[] = [];
  for (const v of values) {
    const filter = FILTERS.find((f) => f === v);
    if (filter === undefined) bad.push(v);
    else filters.push(filter);
  }
  if (bad.length > 0) throw new InputError(`--only ${bad.join(', ')}: use ${FILTERS.join(', ')}`);
  return filters;
}

/** Valid JSON, compact for an agent to read: one line per top-level field and one per risk. */
export function render(answer: Record<string, unknown>): string {
  const { risks, ...head } = answer;
  const fields = Object.entries(head).map(
    ([k, v]) => ` ${JSON.stringify(k)}: ${JSON.stringify(v)}`
  );
  const list = (Array.isArray(risks) ? risks : []).map((r) => `  ${JSON.stringify(r)}`);
  return `{\n${[...fields, ` "risks": [\n${list.join(',\n')}\n ]`].join(',\n')}\n}\n`;
}

export function main(argv: string[]): number {
  return run(PROG, () => {
    const values = flags({
      argv,
      usage: USAGE,
      options: {
        ledgers: { type: 'string' },
        risks: { type: 'string', multiple: true },
        'jira-cache': { type: 'string' },
        'app-url': { type: 'string' },
        initiative: { type: 'string', multiple: true },
        capability: { type: 'string', multiple: true },
        risk: { type: 'string', multiple: true },
        company: { type: 'boolean' },
        'all-capabilities': { type: 'boolean' },
        only: { type: 'string', multiple: true },
        'include-demo': { type: 'boolean' },
        limit: { type: 'string' },
        today: { type: 'string' },
      },
    });
    const ledgersPath = one(values, 'ledgers');
    const appUrl = one(values, 'app-url') ?? '';
    if (ledgersPath === undefined || many(values, 'risks').length === 0) {
      throw new InputError(`--ledgers and --risks are required\n${USAGE}`);
    }
    if (!/^https:\/\/[^\s?#]+$/.test(appUrl)) {
      throw new InputError('--app-url must be the https APP_URL, without a query string');
    }
    const limit = Number(one(values, 'limit') ?? DEFAULT_LIMIT);
    if (!Number.isInteger(limit) || limit < 1)
      throw new InputError('--limit must be a whole number');
    const scope = scopeFrom(values);
    const ledgers = readTab([ledgersPath], 'the Ledgers tab');
    requireColumns({
      tab: ledgers,
      columns: ['ledger_key', 'link_state'],
      what: 'the Ledgers tab',
    });
    const risks = readTab(many(values, 'risks'), 'the Risks tab');
    requireColumns({
      tab: risks,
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
    const cachePath = one(values, 'jira-cache');
    const cache = cachePath === undefined ? null : readTab([cachePath], 'the Jira cache tab');
    if (cache) {
      requireColumns({
        tab: cache,
        columns: ['key', 'type', 'status_category', 'l1_keys'],
        what: 'the Jira cache tab',
      });
    }
    const answer = query({
      ledgers: ledgers.rows,
      risks: risks.rows,
      cache: cache?.rows ?? null,
      options: {
        scope,
        only: filtersFrom(many(values, 'only')),
        includeDemo: values['include-demo'] === true,
        limit,
        today: todayFrom(one(values, 'today')),
        appUrl,
      },
    });
    process.stdout.write(render({ risks_tab_rows: risks.received, ...answer }));
    return 0;
  });
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2));
