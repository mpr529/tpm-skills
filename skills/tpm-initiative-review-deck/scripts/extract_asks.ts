#!/usr/bin/env node
/**
 * Pick out the cross-team asks that touch one initiative, and flag the ones that are slipping.
 *
 *   extract_asks.ts --extract extract.json --asks asks_tab.json [--pillar "Data Foundation"] \
 *       [--teams "Fact Repo,Data Modeling & Extensibility"] [--label df-ask] \
 *       [--jira RESULT.json ...] [--sheet-url URL] [--soon-days 45] [--out asks.json]
 *   extract_asks.ts --extract extract.json --asks asks_tab.json [--pillar ...] --list-tickets
 *
 * --asks is the Google Sheets `get_values` result for the `Asks` tab of the P&T Pillar to Pillar
 * Asks List, read by sheet name (an object whose `values` list starts with the header row).
 * Columns are found by header name. --extract is the output of extract_jira.ts; it gives the
 * initiative key, its L2 keys and the generation date. Each --jira file is a
 * `jira_batch_get_issues` or `jira_search_issues` result for the dependency tickets and, with
 * --label, for the issues carrying that label.
 *
 * --list-tickets prints {"keys": [...], "jql": "..."}: the dependency tickets to fetch and the JQL
 * for the label, then exits.
 *
 * Direction comes from the pillar: an ask the initiative's pillar makes for one of its L2s is
 * "we need"; an ask made of the pillar that names one of its L2s, one of its L2s as the dependency
 * ticket, or one of the --teams is "asked of us". Flags are fixed rules (see FLAGS); a flag in
 * SLIPPING marks the ask as one the leads should bring a talking point for.
 *
 * Exit codes: 2 bad input, 1 anything else.
 */
import {
  type Dict,
  Failure,
  KeyError,
  type ParserSpec,
  asText,
  compareText,
  errorText,
  argFlag,
  get,
  argInt,
  isDict,
  item,
  list,
  orDict,
  orList,
  parseArgs,
  pyJson,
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
import { addDays, fromIsoDate, localToday, ymd } from './dates.ts';

export const FLAGS: Readonly<Record<string, string>> = {
  'NOT COMMITTED': 'The list says the dependent pillar declined or deprioritized it.',
  DEFERRED: 'The list says it moved to a later quarter.',
  FLAGGED: 'The list says it is up for leadership review.',
  'PAST NEED-BY':
    'The need-by date has passed, the ask is not Completed and its ticket is not Done.',
  'NOT STARTED': 'Committed, its ticket is still To Do, and the need-by date is close.',
  'NOT COMMITTED YET': 'New, Needs Scoping or In Discussion, and the need-by date is close.',
  'RE-CONFIRM': 'Previously Committed: the list asks for it to be confirmed again this cycle.',
  'DONE IN JIRA': 'Its ticket is Done, but the list does not say Completed.',
  'NOT LINKED': 'Committed, but there is no dependency ticket or the list says it is not linked.',
  'NO NEED-BY': 'No need-by date on the list.',
  'OWNER UNCLEAR': 'The list names another pillar, but Jira has the L2 under this initiative.',
  'NOT ON LIST': 'Jira carries the ask label, but the asks list has no row for it.',
};
export const SLIPPING = [
  'NOT COMMITTED',
  'DEFERRED',
  'PAST NEED-BY',
  'FLAGGED',
  'NOT STARTED',
  'NOT COMMITTED YET',
  'RE-CONFIRM',
];
const SKIP_STATUSES = new Set(['not an ask - intra-pillar']);
// Bracketed, so the slide shows it as a yellow box for the leads and finalize leaves it in place.
export const NO_NEED_TEXT = '[Dependency not written on the list]';
const OPEN_UNCOMMITTED = new Set(['new', 'needs scoping', 'in discussion']);
const PRIORITY_ORDER: ReadonlyMap<string, number> = new Map([
  ['high', 0],
  ['medium', 1],
  ['low', 2],
]);
const MONTH_NAMES = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
];
const MONTH_ABBREV_LEN = 3;
const MONTHS: ReadonlyMap<string, number> = new Map([
  ...MONTH_NAMES.flatMap((name, index): [string, number][] => [
    [name, index + 1],
    [name.slice(0, MONTH_ABBREV_LEN), index + 1],
  ]),
  ['sept', 9],
]);
const TWO_DIGIT_YEAR_LIMIT = 100;
const TWO_DIGIT_YEAR_PIVOT = 70;
const CENTURY_2000 = 2000;
const CENTURY_1900 = 1900;
const UNRANKED_PRIORITY = 3;
const DEFAULT_SOON_DAYS = 45;

export const COLUMNS: Readonly<Record<string, string[]>> = {
  quarter: ['quarter'],
  status: ['ask status'],
  asking_pillar: ['asking pillar'],
  l1: ['initiative l1 jira key'],
  l2: ['capability l2 jira key'],
  l2_name: ['capability l2 name'],
  need: ['dependency (what we need)', 'dependency'],
  why: ['why / impact', 'why'],
  need_by: ['need-by (date)', 'need-by', 'need by'],
  priority: ['priority'],
  team: ['dependent team'],
  dependent_pillar: ['dependent pillar'],
  product_lead: ['pillar product lead'],
  ticket: ['dependency ticket (team l3 epic)', 'dependency ticket'],
  linked: ['linked in jira?', 'linked in jira'],
};
const REQUIRED = [
  'status',
  'asking_pillar',
  'l1',
  'l2',
  'need',
  'need_by',
  'team',
  'dependent_pillar',
  'ticket',
];

const PROG = 'extract_asks.ts';
const USAGE = `usage: ${PROG} [-h] --extract EXTRACT --asks ASKS [--pillar PILLAR]
                       [--teams TEAMS] [--label LABEL] [--jira [JIRA ...]]
                       [--sheet-url SHEET_URL] [--soon-days SOON_DAYS]
                       [--today TODAY] [--list-tickets] [--out OUT]
`;
const SPEC: ParserSpec = {
  prog: PROG,
  usage: USAGE,
  help: `${USAGE}
options:
  -h, --help            show this help message and exit
  --extract EXTRACT
  --asks ASKS
  --pillar PILLAR
  --teams TEAMS
  --label LABEL
  --jira [JIRA ...]
  --sheet-url SHEET_URL
  --soon-days SOON_DAYS
  --today TODAY         YYYY-MM-DD; defaults to the extract's generation date
  --list-tickets
  --out OUT
`,
  options: [
    { flag: '--extract', kind: 'value', required: true },
    { flag: '--asks', kind: 'value', required: true },
    { flag: '--pillar', kind: 'value' },
    { flag: '--teams', kind: 'value' },
    { flag: '--label', kind: 'value' },
    { flag: '--jira', kind: 'many' },
    { flag: '--sheet-url', kind: 'value' },
    { flag: '--soon-days', kind: 'value', int: true },
    { flag: '--today', kind: 'value' },
    { flag: '--list-tickets', kind: 'flag' },
    { flag: '--out', kind: 'value' },
  ],
};

/** One row of the Asks tab: the cells it has, by field, and its sheet row number. */
export interface AskRow {
  cells: Record<string, string>;
  row: number;
}

export interface JiraIssue {
  summary: unknown;
  status: unknown;
  done: boolean;
  todo: boolean;
  labels: string[];
  links: string[];
}

export interface Ask {
  id: string | null;
  row: number | null;
  direction: string;
  quarter: string;
  status: string;
  asking_pillar: string;
  l1: string;
  l2: string;
  l2_name: string;
  need: unknown;
  need_missing: boolean;
  why: string;
  need_by: string | null;
  need_by_text: string | null;
  priority: string;
  team: string;
  dependent_pillar: string;
  product_lead: string;
  ticket: string | null;
  ticket_status: unknown;
  flags: string[];
  needs_point: boolean;
}

function cell(row: AskRow, field: string): string {
  return row.cells[field] ?? '';
}

export function norm(s: unknown): string {
  return pyStr(truthy(s) ? s : '')
    .replace(/\s+/g, ' ')
    .trim();
}

function low(s: unknown): string {
  return norm(s).toLowerCase();
}

function upper(value: unknown): string {
  return asText(value, 'upper').toUpperCase();
}

function loadJson(path: string, label: string): unknown {
  try {
    return readJson(path);
  } catch (err) {
    throw new Failure(2, `cannot read ${label} file ${path}: ${errorText(err)}`);
  }
}

/** `raw[i] if i < len(raw) else ""` for a row of any JSON type. */
function rowCell(raw: unknown, i: number): unknown {
  if (Array.isArray(raw)) return i < raw.length ? raw[i] : '';
  if (typeof raw === 'string') return [...raw][i] ?? '';
  if (isDict(raw)) {
    if (i < Object.keys(raw).length) throw new KeyError(String(i));
    return '';
  }
  throw new TypeError(`object of type '${raw === null ? 'NoneType' : typeof raw}' has no len()`);
}

export function readAsks(path: string): AskRow[] {
  const payload = loadJson(path, '--asks');
  const values = isDict(payload) ? get({ obj: payload, key: 'values' }) : payload;
  const headerRow: unknown = Array.isArray(values) ? values[0] : undefined;
  if (!Array.isArray(values) || !values.length || !Array.isArray(headerRow)) {
    throw new Failure(2, `--asks file ${path} has no header row in \`values\``);
  }
  const header = headerRow.map(low);
  const index = new Map<string, number>();
  for (const [field, names] of Object.entries(COLUMNS)) {
    const at = names.find((name) => header.includes(name));
    if (at !== undefined) index.set(field, header.indexOf(at));
  }
  const missing = REQUIRED.filter((f) => !index.has(f));
  if (missing.length) {
    const wanted = missing.map((f) => COLUMNS[f]?.[0] ?? f).join(', ');
    throw new Failure(2, `--asks tab is missing columns: ${wanted}`);
  }
  const rows: AskRow[] = [];
  values.slice(1).forEach((raw, n) => {
    const cells: Record<string, string> = {};
    for (const [field, i] of index) cells[field] = norm(rowCell(raw, i));
    if (Object.values(cells).some(Boolean)) rows.push({ cells, row: n + 2 });
  });
  return rows;
}

/** ISO, US M/D/YYYY or M/D/YY, or 'Nov 15, 2026'. Anything else is not a date. */
export function parseDate(textValue: unknown): string | null {
  const s = norm(textValue);
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) {
    const [, isoYear, isoMonth, isoDay] = m;
    return ymd({ year: Number(isoYear), month: Number(isoMonth), day: Number(isoDay) });
  }
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/);
  if (m) {
    const [, usMonth, usDay, rawYear] = m;
    let year = Number(rawYear);
    if (year < TWO_DIGIT_YEAR_LIMIT) {
      year += year < TWO_DIGIT_YEAR_PIVOT ? CENTURY_2000 : CENTURY_1900;
    }
    return ymd({ year, month: Number(usMonth), day: Number(usDay) });
  }
  m = s.match(/^([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})$/);
  if (m) {
    const [, monthName, namedDay, namedYear] = m;
    const month = MONTHS.get((monthName ?? '').toLowerCase());
    if (month) return ymd({ year: Number(namedYear), month, day: Number(namedDay) });
  }
  return null;
}

export function needByWarning(textValue: unknown, parsed: string | null): string | null {
  const s = norm(textValue);
  if (parsed || !s || low(s) === 'asap' || /^q[1-4](?:\s+\d{4})?$/.test(low(s))) return null;
  return `need-by ${repr(s)} is not a date, so the date flags were not applied`;
}

function requireDay(textValue: string, label: string): string {
  const day = fromIsoDate(norm(textValue));
  if (day === null) throw new Failure(2, `${label} must be YYYY-MM-DD, got ${repr(textValue)}`);
  return day;
}

/** Map key -> {summary, status, done, labels, links} from batch-get or search results. */
export function jiraIssues(paths: string[]): Map<string, JiraIssue> {
  const out = new Map<string, JiraIssue>();
  for (const path of paths) {
    let payload = loadJson(path, '--jira');
    const first: unknown = Array.isArray(payload) ? payload[0] : undefined;
    if (isDict(first) && Object.hasOwn(first, 'text')) {
      payload = JSON.parse(asText(item(first, 'text'), 'decode'));
    }
    const items: unknown[] = [];
    if (isDict(payload)) {
      for (const r of list(orList(get({ obj: payload, key: 'results', fallback: [] })))) {
        if (truthy(get({ obj: r, key: 'success' })) && truthy(get({ obj: r, key: 'data' })))
          items.push(item(r, 'data'));
      }
      items.push(...list(orList(get({ obj: payload, key: 'issues', fallback: [] }))));
    }
    for (const issue of items) {
      const f = orDict(get({ obj: issue, key: 'fields' }));
      const status = orDict(get({ obj: f, key: 'status' }));
      const cat = get({
        obj: orDict(get({ obj: status, key: 'statusCategory' })),
        key: 'key',
        fallback: '',
      });
      const links: string[] = [];
      for (const link of list(orList(get({ obj: f, key: 'issuelinks' })))) {
        const outward = get({ obj: link, key: 'outwardIssue' });
        const inward = get({ obj: link, key: 'inwardIssue' });
        const other = truthy(outward) ? outward : truthy(inward) ? inward : {};
        if (truthy(get({ obj: other, key: 'key' }))) links.push(upper(item(other, 'key')));
      }
      const summary = get({ obj: f, key: 'summary' });
      const name = get({ obj: status, key: 'name' });
      out.set(upper(item(issue, 'key')), {
        summary: truthy(summary) ? summary : '',
        status: truthy(name) ? name : '',
        done: cat === 'done',
        todo: cat === 'new',
        labels: list(orList(get({ obj: f, key: 'labels' }))).map(pyStr),
        links,
      });
    }
  }
  return out;
}

export function ticketKey(textValue: unknown): string | null {
  const m = norm(textValue)
    .toUpperCase()
    .match(/\b[A-Z][A-Z0-9]+-\d+\b/);
  return m ? m[0] : null;
}

function teamParts(textValue: string): Set<string> {
  return new Set(textValue.split(/[,/;]/).map(low).filter(Boolean));
}

/** Return 'out', 'in' or None, and whether the dependent pillar disagrees with Jira. */
function classify({
  row,
  key,
  l2s,
  pillar,
  teams,
}: {
  row: AskRow;
  key: string;
  l2s: Set<string>;
  pillar: string;
  teams: Set<string>;
}): [string | null, boolean] {
  const l1 = cell(row, 'l1').toUpperCase();
  const l2 = cell(row, 'l2').toUpperCase();
  const ticket = ticketKey(cell(row, 'ticket'));
  const ours = l1 === key || l2s.has(l2);
  const asking = low(cell(row, 'asking_pillar')) === pillar;
  const dependent = low(cell(row, 'dependent_pillar')) === pillar;
  const elsewhere = Boolean(low(cell(row, 'dependent_pillar'))) && !dependent;
  if (asking && ours) return ['out', false];
  if (ticket && (l2s.has(ticket) || ticket === key)) return ['in', elsewhere];
  if (dependent && (l2s.has(l2) || [...teamParts(cell(row, 'team'))].some((t) => teams.has(t)))) {
    return ['in', false];
  }
  if (l2s.has(l2) && !asking) return ['in', elsewhere];
  return [null, false];
}

function askRecord(over: Partial<Ask>): Ask {
  return {
    id: null,
    row: null,
    direction: 'in',
    quarter: '',
    status: '–',
    asking_pillar: '',
    l1: '',
    l2: '',
    l2_name: '',
    need: '',
    need_missing: false,
    why: '',
    need_by: null,
    need_by_text: null,
    priority: '',
    team: '',
    dependent_pillar: '',
    product_lead: '',
    ticket: null,
    ticket_status: null,
    flags: [],
    needs_point: false,
    ...over,
  };
}

function flagsFor({
  row,
  needBy,
  ticket,
  issue,
  today,
  soon,
}: {
  row: AskRow;
  needBy: string | null;
  ticket: string | null;
  issue: JiraIssue | null;
  today: string;
  soon: number;
}): string[] {
  const status = low(cell(row, 'status'));
  const flags: string[] = [];
  const soonDue = needBy !== null && compareText(needBy, addDays(today, soon)) <= 0;
  const done = Boolean(issue?.done);
  if (status === 'not committed') flags.push('NOT COMMITTED');
  if (status === 'deferred') flags.push('DEFERRED');
  if (status === 'flagged') flags.push('FLAGGED');
  if (needBy !== null && compareText(needBy, today) < 0 && status !== 'completed' && !done) {
    flags.push('PAST NEED-BY');
  }
  if (status === 'committed' && issue?.todo && soonDue) {
    flags.push('NOT STARTED');
  }
  if (OPEN_UNCOMMITTED.has(status) && soonDue) flags.push('NOT COMMITTED YET');
  if (status === 'previously committed') flags.push('RE-CONFIRM');
  if (done && status !== 'completed') flags.push('DONE IN JIRA');
  if (status === 'committed' && (!ticket || low(cell(row, 'linked')) === 'no')) {
    flags.push('NOT LINKED');
  }
  if (needBy === null && !norm(cell(row, 'need_by')) && status !== 'completed') {
    flags.push('NO NEED-BY');
  }
  return flags;
}

function orderKey(a: Ask): [number, number, string, number, number] {
  const ranks = a.flags.map((f) => SLIPPING.indexOf(f)).filter((i) => i >= 0);
  return [
    a.needs_point ? 0 : 1,
    ranks.length ? Math.min(...ranks) : SLIPPING.length,
    a.need_by ?? '9999-12-31',
    PRIORITY_ORDER.get(low(a.priority)) ?? UNRANKED_PRIORITY,
    a.row ?? 0,
  ];
}

function compareAsks(a: Ask, b: Ask): number {
  const x = orderKey(a);
  const y = orderKey(b);
  const [needsA, slipA, needByA, priorityA, rowA] = x;
  const [needsB, slipB, needByB, priorityB, rowB] = y;
  return (
    needsA - needsB ||
    slipA - slipB ||
    compareText(needByA, needByB) ||
    priorityA - priorityB ||
    rowA - rowB
  );
}

export function summarize({
  extract,
  rows,
  issues,
  pillar,
  teams,
  label,
  today,
  soon,
  sheetUrl,
}: {
  extract: unknown;
  rows: AskRow[];
  issues: Map<string, JiraIssue>;
  pillar: string;
  teams: string[];
  label: string | null;
  today: string;
  soon: number;
  sheetUrl: string | null;
}): Dict {
  const key = upper(item(item(extract, 'initiative'), 'key'));
  const l2s = new Set(
    list(get({ obj: extract, key: 'capabilities', fallback: [] })).map((c) => upper(item(c, 'key')))
  );
  const pillarL = low(pillar);
  const teamsL = new Set(teams.map(low));
  const asks: Record<'out' | 'in', Ask[]> = { out: [], in: [] };
  let completed = 0;
  const otherIn: AskRow[] = [];
  const warnings: string[] = [];
  const listedTickets = new Set<string>();
  for (const row of rows) {
    const status = low(cell(row, 'status'));
    const t = ticketKey(cell(row, 'ticket'));
    if (t) listedTickets.add(t);
    if (SKIP_STATUSES.has(status)) continue;
    if (
      pillarL &&
      low(cell(row, 'asking_pillar')) === pillarL &&
      low(cell(row, 'dependent_pillar')) === pillarL
    ) {
      continue;
    }
    const [direction, mismatch] = classify({ row, key, l2s, pillar: pillarL, teams: teamsL });
    if (direction === null) {
      if (low(cell(row, 'dependent_pillar')) === pillarL && status !== 'completed') {
        otherIn.push(row);
      }
      continue;
    }
    if (status === 'completed') {
      completed += 1;
      continue;
    }
    const needBy = parseDate(cell(row, 'need_by'));
    const warning = needByWarning(cell(row, 'need_by'), needBy);
    if (warning) warnings.push(`row ${row.row} ${warning}`);
    const issue = t ? (issues.get(t) ?? null) : null;
    const summary = issue ? issue.summary : '';
    const need = cell(row, 'need') || (truthy(summary) ? summary : NO_NEED_TEXT);
    if (!cell(row, 'need')) {
      warnings.push(`row ${row.row} has no Dependency text; the slide shows ${repr(need)}`);
    }
    const flags = flagsFor({ row, needBy, ticket: t, issue, today, soon });
    if (mismatch) flags.push('OWNER UNCLEAR');
    asks[direction === 'out' ? 'out' : 'in'].push(
      askRecord({
        id: `A${row.row}`,
        row: row.row,
        direction,
        quarter: cell(row, 'quarter'),
        status: cell(row, 'status') || '–',
        asking_pillar: cell(row, 'asking_pillar'),
        l1: cell(row, 'l1').toUpperCase(),
        l2: cell(row, 'l2').toUpperCase(),
        l2_name: cell(row, 'l2_name'),
        need,
        need_missing: !cell(row, 'need') && !truthy(summary),
        why: cell(row, 'why'),
        need_by: needBy,
        need_by_text: needBy ? null : cell(row, 'need_by') || null,
        priority: cell(row, 'priority'),
        team: cell(row, 'team'),
        dependent_pillar: cell(row, 'dependent_pillar'),
        product_lead: cell(row, 'product_lead'),
        ticket: t,
        ticket_status: issue ? issue.status : null,
        flags,
        needs_point: flags.some((f) => SLIPPING.includes(f)),
      })
    );
  }

  const labelOnly: Dict[] = [];
  if (label) {
    const ours = new Set([...l2s, key]);
    for (const k of sortedText(issues.keys())) {
      const issue = issues.get(k);
      if (!issue || !issue.labels.includes(label) || listedTickets.has(k)) continue;
      const linked = sortedText(new Set(issue.links.filter((x) => ours.has(x))));
      if (!linked.length) {
        labelOnly.push({ key: k, summary: issue.summary, status: issue.status });
        continue;
      }
      asks.in.push(
        askRecord({
          id: k,
          direction: 'in',
          status: 'Not on list',
          l2: linked[0] ?? '',
          need: truthy(issue.summary) ? issue.summary : NO_NEED_TEXT,
          need_missing: !truthy(issue.summary),
          dependent_pillar: pillar,
          ticket: k,
          ticket_status: issue.status,
          flags: ['NOT ON LIST'],
        })
      );
    }
  }
  asks.out.sort(compareAsks);
  asks.in.sort(compareAsks);
  const every = [...asks.out, ...asks.in];
  return {
    source: 'P&T Pillar to Pillar Asks List',
    sheet_url: sheetUrl,
    read_on: today,
    initiative_key: key,
    pillar,
    teams: sortedText(teams),
    label,
    soon_days: soon,
    outbound: asks.out,
    inbound: asks.in,
    counts: {
      outbound: asks.out.length,
      inbound: asks.in.length,
      needs_point: every.filter((a) => a.needs_point).length,
      completed,
      other_inbound: otherIn.length,
    },
    other_inbound_teams: sortedText(new Set(otherIn.map((r) => cell(r, 'team')).filter(Boolean))),
    label_not_on_list: labelOnly,
    flag_meanings: Object.fromEntries(
      sortedText(new Set(every.flatMap((a) => a.flags))).map((f) => [f, FLAGS[f]])
    ),
    warnings,
  };
}

function inferPillar(rows: AskRow[], key: string): string | null {
  const found = new Set(
    rows
      .filter((r) => cell(r, 'l1').toUpperCase() === key && norm(cell(r, 'asking_pillar')))
      .map((r) => norm(cell(r, 'asking_pillar')))
  );
  return found.size === 1 ? ([...found][0] ?? null) : null;
}

export function main(argv: string[]): number {
  return runMain('extract_asks', SPEC, () => {
    const args = parseArgs(SPEC, argv);
    if (args === null) {
      process.stdout.write(SPEC.help);
      return 0;
    }
    const extract = loadJson(argText(args, '--extract') ?? '', '--extract');
    if (
      !isDict(extract) ||
      !truthy(get({ obj: orDict(get({ obj: extract, key: 'initiative' })), key: 'key' }))
    ) {
      throw new Failure(2, '--extract must be the output of extract_jira.ts');
    }
    const key = upper(item(item(extract, 'initiative'), 'key'));
    const rows = readAsks(argText(args, '--asks') ?? '');
    const pillar = argText(args, '--pillar') || inferPillar(rows, key);
    if (!pillar)
      throw new Failure(2, `cannot tell which pillar ${key} is in from the list; pass --pillar`);
    const teams = (argText(args, '--teams') ?? '')
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    const labelArg = argText(args, '--label');
    const label = labelArg ? labelArg.trim() : null;
    if (label && !/^[A-Za-z0-9_.-]+$/.test(label)) {
      throw new Failure(2, '--label must be a single Jira label');
    }

    if (argFlag(args, '--list-tickets')) {
      const l2s = new Set(
        list(get({ obj: extract, key: 'capabilities', fallback: [] })).map((c) =>
          upper(item(c, 'key'))
        )
      );
      const teamsL = new Set(teams.map(low));
      const keys = new Set<string>();
      for (const r of rows) {
        const [direction] = classify({ row: r, key, l2s, pillar: low(pillar), teams: teamsL });
        const t = ticketKey(cell(r, 'ticket'));
        if (direction && t) keys.add(t);
      }
      const jql = label ? `labels = "${label}"` : null;
      process.stdout.write(`${pyJson({ keys: sortedText(keys), jql })}\n`);
      return 0;
    }

    const todayArg = argText(args, '--today');
    const generated = get({ obj: extract, key: 'generated' });
    const rawToday = todayArg || (truthy(generated) ? generated : localToday());
    const today = requireDay(pyStr(rawToday), todayArg ? '--today' : 'generated');
    const issues = jiraIssues(argTexts(args, '--jira'));
    const out = summarize({
      extract,
      rows,
      issues,
      pillar,
      teams,
      label,
      today,
      soon: argInt({ args, name: '--soon-days', fallback: DEFAULT_SOON_DAYS }),
      sheetUrl: argText(args, '--sheet-url') ?? null,
    });
    for (const warning of list(out['warnings'])) {
      process.stderr.write(`extract_asks: warning: ${pyStr(warning)}\n`);
    }
    const outPath = argText(args, '--out') ?? 'asks.json';
    writeJsonFile({ path: outPath, value: out });
    process.stdout.write(`${outPath}\n`);
    return 0;
  });
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2));
