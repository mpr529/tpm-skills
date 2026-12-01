#!/usr/bin/env node
/**
 * Normalize Jira batch-get results into the capability data the deck generator reads.
 *
 *   extract_jira.ts --initiative-key TPMO-44 --generated 2026-11-03 [--prior-date 2026-10-20] \
 *       [--fields fields.json] [--out extract.json] RESULT.json [RESULT.json ...]
 *
 * Each RESULT.json is the output of a `jira_batch_get_issues` call (the saved tool-result file,
 * or the same JSON written to disk) for the initiative or its L2 epics. Fetch with the changelog
 * expanded (`expand: "changelog"`). The initiative's `Contents` links (inward issue is an Epic)
 * define the L2 list and its order.
 *
 * Prints nothing on success except the output path. Exit codes: 2 bad input, 3 initiative or
 * epics missing from the inputs (the message lists the keys to fetch), 1 anything else.
 *
 * Output keys:
 *   jira_base_url the Jira host taken from the initiative's `self` URL, or null
 *   initiative    key, title, status, rag, assignee, status_update, leads, risks
 *   capabilities  one per L2 in Jira link order (key, name, status, rag, em, pm, roles, eap, ga,
 *                 update, status_update, blockers, risks, shared, moves). eap and ga are the Jira
 *                 fields, else a day in the description section of the same name. roles is a
 *                 list of {role, name} in the order PM, EM, Eng, UX, TPM; unknown roles are left
 *                 out. co is the Customer Zero date from the description: ISO date, `YYYY-Qn`,
 *                 `N/A`, `TBD` or null.
 *   baseline_date prior review date, else generated minus 14 days
 *   signals       em_load, role_load, quarter_clusters, green_with_written_risk, stale_updates,
 *                 passed_dates, provisional_language, moves
 */
import {
  type Dict,
  Failure,
  type ParserSpec,
  asText,
  compareText,
  errorText,
  get,
  hashable,
  isDict,
  item,
  list,
  parseArgs,
  pyLen,
  pySlice,
  pyStr,
  readJson,
  repr,
  runMain,
  sortedText,
  splitLines,
  argText,
  argTexts,
  truthy,
  writeJsonFile,
} from './cli.ts';
import { addDays, strptimeYmd, ymd } from './dates.ts';

export const DEFAULT_FIELDS: Readonly<Dict> = {
  status_update: 'customfield_24320',
  rag: 'customfield_37121',
  em: 'customfield_39720',
  pm: 'customfield_39721',
  eap: 'customfield_39724',
  ga: 'customfield_39725',
  ux_designer: 'customfield_26220',
  ux_researcher: 'customfield_39722',
};
// Display names the Jira changelog uses for the fields whose moves we report. Override with
// --fields (keys eap_name, ga_name, rag_names, status_name) if a site names them differently.
export const DEFAULT_CHANGELOG_NAMES: Readonly<Dict> = {
  eap_name: 'EAP Date',
  ga_name: 'GA Date',
  rag_names: ['Program Status', 'Program Status RAG'],
  status_name: 'status',
};
const ROLE_ORDER = ['PM', 'EM', 'Eng', 'UX', 'TPM'];
const LOAD_ROLES = ['EM', 'Eng', 'UX'];
const EMPTY_SECTION = new Set([
  '',
  '-',
  'none',
  'n/a',
  'na',
  'tbd',
  'tbh',
  'none recorded',
  'none recorded.',
]);
const STALE_DAYS = 14;
const DEFAULT_BASELINE_DAYS = 14;
const ISO_DATE_LEN = 10;
const TWO_DIGIT_YEAR_LIMIT = 100;
const STRPTIME_YEAR_PIVOT = 68;
const CENTURY_2000 = 2000;
const CENTURY_1900 = 1900;
const FREE_TEXT_DATE_MAX_CHARS = 24;
const MONTHS_PER_QUARTER = 3;
const MAX_GROUP_LINE_PARTS = 3;
const EXIT_MISSING_INPUT = 3;
const OPEN_DONE = new Set(['Done', 'Closed']);

const PROG = 'extract_jira.ts';
const USAGE = `usage: ${PROG} [-h] --initiative-key INITIATIVE_KEY --generated
                       GENERATED [--prior-date PRIOR_DATE] [--fields FIELDS]
                       [--out OUT]
                       results [results ...]
`;
const SPEC: ParserSpec = {
  prog: PROG,
  usage: USAGE,
  help: `${USAGE}
positional arguments:
  results

options:
  -h, --help            show this help message and exit
  --initiative-key INITIATIVE_KEY
  --generated GENERATED
                        review generation date, YYYY-MM-DD
  --prior-date PRIOR_DATE
                        date of the previous review deck, YYYY-MM-DD
  --fields FIELDS       JSON file mapping status_update, rag, em, pm, eap, ga,
                        ux_designer, ux_researcher to field ids
  --out OUT
`,
  positional: 'results',
  options: [
    { flag: '--initiative-key', kind: 'value', required: true },
    { flag: '--generated', kind: 'value', required: true },
    { flag: '--prior-date', kind: 'value' },
    { flag: '--fields', kind: 'value' },
    { flag: '--out', kind: 'value' },
  ],
};

export interface Role {
  role: string;
  name: unknown;
}

export interface Move {
  date: string;
  field: unknown;
  from: unknown;
  to: unknown;
}

export interface Capability {
  key: unknown;
  name: string;
  status: unknown;
  rag: unknown;
  labels: string[] | null;
  em: unknown;
  pm: unknown;
  roles: Role[];
  assignee: unknown;
  co: string | null;
  eap: string | null;
  ga: string | null;
  update: string | null;
  status_update: string;
  blockers: string;
  risks: string;
  shared: unknown[];
  moves: Move[];
}

export interface Group {
  jira_label: string;
  label: string;
  description: string;
  keys: unknown[];
}

export interface Seen {
  items: number;
  matched: number;
  suspect: number;
}

/** A value Python's `datetime.strptime` refused. */
class ValueError extends Error {
  override name = 'ValueError';
}

/** `description or ""`, which Python then searched as text. */
function descText(description: unknown): string {
  return truthy(description) ? asText(description, 'search') : '';
}

/** The text at `pos` reads `name`, ignoring case (`re.escape(name)` under `re.I`). */
function namedAt(textValue: string, pos: number, name: string): boolean {
  return textValue.slice(pos, pos + name.length).toLowerCase() === name.toLowerCase();
}

/** Where each `h2.` heading's name starts. */
function headingStarts(desc: string): number[] {
  return [...desc.matchAll(/h2\.\s*/gi)].map((m) => (m.index ?? 0) + m[0].length);
}

/** Python `value in container` for the changelog names, which --fields may override. */
function contains(container: unknown, value: unknown): boolean {
  if (Array.isArray(container)) return container.some((x) => x === value);
  if (typeof container === 'string' && typeof value === 'string') return container.includes(value);
  if (isDict(container) && typeof value === 'string') return Object.hasOwn(container, value);
  if (isDict(container)) return false;
  throw new TypeError(`argument of type '${typeof container}' is not iterable`);
}

/** Python `fields.get(fid)`, where `fid` came from --fields and may not be a string. */
function fieldGet(fields: unknown, fid: unknown): unknown {
  if (typeof fid === 'string') return get({ obj: fields, key: fid });
  get({ obj: fields, key: '' });
  hashable(fid);
  return null;
}

/** The scheme and host of an issue's `self` URL, so slides can link keys without a hardcoded host. */
export function jiraBaseUrl(issue: unknown): string | null {
  const self = get({ obj: truthy(issue) ? issue : {}, key: 'self' });
  const m = asText(truthy(self) ? self : '', 'match').match(/^(https?:\/\/[^/\s]+)\//);
  return m ? (m[1] ?? null) : null;
}

/** `datetime.strptime(value[:10], "%Y-%m-%d").date()`, None for an empty value. */
export function parseIso(value: unknown): string | null {
  if (!truthy(value)) return null;
  const iso = strptimeYmd(pySlice(asText(value, '__getitem__'), 0, ISO_DATE_LEN));
  if (iso === null)
    throw new ValueError(`time data ${repr(value)} does not match format '%Y-%m-%d'`);
  return iso;
}

const MONTH_ABBR =
  /^(3[01]|[12]\d|0[1-9]|[1-9]| [1-9])\/(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\//i;
const ABBR_MONTHS = [
  'jan',
  'feb',
  'mar',
  'apr',
  'may',
  'jun',
  'jul',
  'aug',
  'sep',
  'oct',
  'nov',
  'dec',
];

/** `datetime.strptime(text, "%d/%b/%y")` or `"%d/%b/%Y"` in the C locale. */
function dayMonthYear(textValue: string, fullYear: boolean): string | null {
  const head = textValue.match(MONTH_ABBR);
  if (!head) return null;
  const rest = textValue.slice(head[0].length);
  const year = fullYear ? rest.match(/^\d{4}$/) : rest.match(/^\d{2}$/);
  if (!year) return null;
  let y = Number(year[0]);
  if (!fullYear) y += y <= STRPTIME_YEAR_PIVOT ? CENTURY_2000 : CENTURY_1900;
  const month = ABBR_MONTHS.indexOf((head[2] ?? '').toLowerCase()) + 1;
  return ymd({ year: y, month, day: Number(head[1]) });
}

/** Jira renders date field values in the changelog as 31/Dec/26; blank means cleared. */
export function parseChangelogDate(value: unknown): unknown {
  if (!truthy(value)) return null;
  const stripped = asText(value).trim();
  return (
    dayMonthYear(stripped, false) ?? dayMonthYear(stripped, true) ?? strptimeYmd(stripped) ?? value
  );
}

/** The bracketed date at the start of a Status Update, [10/28/26] or [11/02/2026]. */
export function statusUpdateDate(textValue: string): string | null {
  const m = textValue.match(/^\s*\[(\d{1,2})\/(\d{1,2})\/(\d{2,4})\]/);
  if (!m) return null;
  const [, month, day, rawYear] = m;
  let year = Number(rawYear);
  if (year < TWO_DIGIT_YEAR_LIMIT) year += CENTURY_2000;
  return ymd({ year, month: Number(month), day: Number(day) });
}

/** Collapse a description section; placeholders and heading-only text count as empty. */
export function cleanSection(textValue: string): string {
  let t = textValue.replace(/h2\.\s*Elevated Risks & Issues/gi, '');
  t = t.replace(/\s+/g, ' ').trim();
  t = t.replace(/^[*\-•]\s*/, '').trim();
  return EMPTY_SECTION.has(t.toLowerCase()) ? '' : t;
}

/** The raw text under `h2. <name>` (trailing text allowed) or a `{panel:title=<name>}` block. */
export function sectionText(description: unknown, name: string): string {
  const desc = descText(description);
  for (const at of headingStarts(desc)) {
    if (!namedAt(desc, at, name)) continue;
    const tail = desc.slice(at + name.length).match(/^[^\n]*([\s\S]*?)(?=\nh2\.|$)/i);
    return tail?.[1] ?? '';
  }
  for (const m of desc.matchAll(/\{panel:title=/gi)) {
    const at = (m.index ?? 0) + m[0].length;
    if (!namedAt(desc, at, name)) continue;
    const tail = desc.slice(at + name.length).match(/^[^}]*\}([\s\S]*?)\{panel\}/i);
    if (tail) return tail[1] ?? '';
  }
  return '';
}

export function section(description: unknown, name: string): string {
  return cleanSection(sectionText(description, name));
}

/** Turn `[~first.last]` mentions into `First Last`; other text is left as written. */
export function humanizeMentions<T>(textValue: T): T | string {
  if (typeof textValue !== 'string' || !textValue) return textValue;
  return textValue.replace(/\[~([^\]]+)\]/g, (_, inner: string) =>
    inner
      .trim()
      .split(/[._]+/)
      .filter(Boolean)
      .map((p) => {
        const [first = '', ...rest] = [...p];
        return first.toUpperCase() + rest.join('');
      })
      .join(' ')
  );
}

/**
 * Leads sit under a heading as `h2. Product Manager` then the name on the next line.
 *
 * Pass several heading names to accept more than one; the first one that has a value wins.
 */
export function personSection(description: unknown, ...names: string[]): string | null {
  const desc = descText(description);
  for (const name of names) {
    for (const at of headingStarts(desc)) {
      if (!namedAt(desc, at, name)) continue;
      const tail = desc.slice(at + name.length).match(/^\s*\n+\s*([^\n]+)/);
      if (!tail) continue;
      const line = (tail[1] ?? '').trim();
      if (!/^h\d\./.test(line)) return line;
      break;
    }
  }
  return null;
}

/** Names under any of the headings. Placeholders are dropped; `[~user]` mentions become names. */
export function personNames(description: unknown, ...headings: string[]): string[] {
  const names: string[] = [];
  for (const heading of headings) {
    const raw = personSection(description, heading);
    if (EMPTY_SECTION.has((raw ?? '').trim().toLowerCase())) continue;
    for (const piece of (raw ?? '').split(/\s*(?:\/|,|;|&| and )\s*/)) {
      const part = (humanizeMentions(piece) || '').trim();
      if (!EMPTY_SECTION.has(part.toLowerCase()) && !names.includes(part)) names.push(part);
    }
  }
  return names;
}

function joinNames(values: unknown[]): string {
  return values.map((v) => asText(v, 'join')).join(' / ');
}

/**
 * Who is on a capability. Jira fields win; description headings fill the gaps.
 *
 * The TPM is the assignee; the `TPM Lead` section is read only when the ticket has none.
 */
export function buildRoles({ f, ids, desc }: { f: unknown; ids: Dict; desc: unknown }): Role[] {
  const pmField = display(fieldGet(f, ids['pm']));
  const pm = truthy(pmField) ? pmField : (personNames(desc, 'Product Manager')[0] ?? null);
  const uxFields = ['ux_designer', 'ux_researcher']
    .map((k) => display(fieldGet(f, ids[k])))
    .filter(truthy);
  const uxAll = uxFields.length
    ? uxFields
    : personNames(desc, 'UXD Lead', 'UXR Lead', 'UX Designer');
  const ux: unknown[] = [];
  for (const name of uxAll) if (!ux.includes(hashable(name))) ux.push(name);
  const eng = personNames(desc, 'Engineering Lead');
  const assignee = display(get({ obj: f, key: 'assignee' }));
  const tpm = truthy(assignee) ? assignee : (personNames(desc, 'TPM Lead')[0] ?? null);
  const found: Dict = {
    PM: pm,
    EM: display(fieldGet(f, ids['em'])),
    Eng: joinNames(eng) || null,
    UX: joinNames(ux) || null,
    TPM: tpm,
  };
  return ROLE_ORDER.filter((r) => truthy(found[r])).map((r) => ({ role: r, name: found[r] }));
}

// Headings the current L1 and L2 templates replaced: (retired, current, role it filled).
const RETIRED_HEADINGS: Record<'L1' | 'L2', [string, string, string][]> = {
  L1: [
    ['PMO Lead', 'TPM Lead', 'pmo'],
    ['UX Lead', 'UXD Lead', 'ux'],
    ['Product Manager', 'Product Lead', 'product'],
  ],
  L2: [
    ['PMO Lead', 'TPM Lead', 'TPM'],
    ['UX Lead', 'UXD Lead', 'UX'],
    ['Product Lead', 'Product Manager', 'PM'],
  ],
};

/**
 * A warning for each retired heading that has a name while its role came out blank.
 *
 * `filled` is the set of roles that have a value. The retired heading is not read, so the
 * TPM has to rename it for the name to reach the deck.
 */
function retiredHeadingWarnings({
  key,
  desc,
  level,
  filled,
}: {
  key: unknown;
  desc: unknown;
  level: 'L1' | 'L2';
  filled: Set<string>;
}): string[] {
  const warnings: string[] = [];
  for (const [old, current, role] of RETIRED_HEADINGS[level]) {
    if (!filled.has(role) && personNames(desc, old).length) {
      warnings.push(
        `${pyStr(key)} has a name under the retired \`${old}\` heading, which is not read; ` +
          `rename it to \`${current}\` in Jira`
      );
    }
  }
  return warnings;
}

function display(value: unknown): unknown {
  return isDict(value) ? get({ obj: value, key: 'displayName' }) : value;
}

function fieldValue(fields: unknown, fid: unknown): unknown {
  const value = fieldGet(fields, fid);
  if (isDict(value)) {
    const v = get({ obj: value, key: 'value' });
    return truthy(v) ? v : get({ obj: value, key: 'displayName' });
  }
  return value;
}

function loadIssues(paths: string[]): Map<unknown, unknown> {
  const issues = new Map<unknown, unknown>();
  for (const path of paths) {
    let payload: unknown;
    try {
      payload = readJson(path);
    } catch (err) {
      throw new Failure(2, `cannot read ${path}: ${errorText(err)}`);
    }
    for (const result of list(get({ obj: payload, key: 'results', fallback: [] }))) {
      const data = isDict(result) ? get({ obj: result, key: 'data' }) : null;
      if (truthy(data) && truthy(get({ obj: data, key: 'key' })))
        issues.set(hashable(item(data, 'key')), data);
    }
  }
  return issues;
}

function hasKey(value: unknown, key: string): boolean {
  return isDict(value) && Object.hasOwn(value, key);
}

function l2Keys(initiative: unknown): unknown[] {
  const keys: unknown[] = [];
  for (const link of list(
    get({ obj: item(initiative, 'fields'), key: 'issuelinks', fallback: [] })
  )) {
    if (
      get({ obj: get({ obj: link, key: 'type', fallback: {} }), key: 'name' }) !== 'Contents' ||
      !hasKey(link, 'inwardIssue')
    ) {
      continue;
    }
    const issue = item(link, 'inwardIssue');
    if (
      get({
        obj: get({
          obj: get({ obj: issue, key: 'fields', fallback: {} }),
          key: 'issuetype',
          fallback: {},
        }),
        key: 'name',
      }) === 'Epic'
    ) {
      keys.push(item(issue, 'key'));
    }
  }
  return keys;
}

/** Date, RAG and status changes recorded after the baseline. */
export function movesSince({
  issue,
  baseline,
  namesIn = null,
  seen = null,
}: {
  issue: unknown;
  baseline: string;
  namesIn?: Dict | null;
  seen?: Seen | null;
}): Move[] {
  const names = namesIn !== null && truthy(namesIn) ? namesIn : DEFAULT_CHANGELOG_NAMES;
  const dateNames = [names['eap_name'], names['ga_name']];
  const out: Move[] = [];
  const changelog = get({ obj: issue, key: 'changelog' });
  for (const history of list(
    get({ obj: truthy(changelog) ? changelog : {}, key: 'histories', fallback: [] })
  )) {
    const when = pySlice(asText(item(history, 'created'), '__getitem__'), 0, ISO_DATE_LEN);
    if (compareText(when, baseline) < 0) continue;
    for (const change of list(item(history, 'items'))) {
      const name = get({ obj: change, key: 'field' });
      if (seen !== null) {
        seen.items += 1;
        if (
          dateNames.includes(name) ||
          contains(names['rag_names'], name) ||
          name === names['status_name']
        ) {
          seen.matched += 1;
        } else if (/date|status|rag|health/i.test(asText(truthy(name) ? name : '', 'search'))) {
          seen.suspect += 1;
        }
      }
      if (dateNames.includes(name)) {
        out.push({
          date: when,
          field: name,
          from: parseChangelogDate(get({ obj: change, key: 'fromString' })),
          to: parseChangelogDate(get({ obj: change, key: 'toString' })),
        });
      } else if (contains(names['rag_names'], name) || name === names['status_name']) {
        out.push({
          date: when,
          field: name !== names['status_name'] ? 'RAG' : 'Status',
          from: get({ obj: change, key: 'fromString' }),
          to: get({ obj: change, key: 'toString' }),
        });
      }
    }
  }
  return out;
}

/**
 * Customer Zero (CO) date from its description heading, normalised.
 *
 * Returns an ISO date, a quarter such as `2026-Q4`, short free text, or None when the section
 * is blank or still the unfilled template placeholder. `N/A` and `TBD` are kept as written so the
 * deck can tell "not applicable" from "not yet set".
 */
export function customerZero(description: unknown): string | null {
  const m = descText(description).match(
    /(?:h\d\.\s*|\*)Customer Zero(?: Date)?\*?[^\n]*\n+\s*([^\n]+)/i
  );
  const raw = m ? (m[1] ?? '').replace(/[*_]/g, '').trim() : '';
  if (!raw || raw.startsWith('[') || /^h\d\./.test(raw)) return null;
  const word = raw.toLowerCase().replace(/\.+$/, '');
  if (['n/a', 'na', 'none', 'none recorded', '-'].includes(word)) return 'N/A';
  if (['tbd', 'tbh'].includes(word)) return 'TBD';
  const iso = raw.match(/^(\d{4})-(\d{2})-(\d{2})\b/);
  if (iso) return iso[0];
  const mdy = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})\b/);
  if (mdy) {
    const [, moText, dyText, yrText] = mdy;
    const [mo, dy, yr] = [Number(moText), Number(dyText), Number(yrText)];
    return ymd({ year: yr < TWO_DIGIT_YEAR_LIMIT ? yr + CENTURY_2000 : yr, month: mo, day: dy });
  }
  let q = raw.match(/^(\d{4})\s*-?\s*Q([1-4])\b/i);
  if (q) return `${q[1]}-Q${q[2]}`;
  q = raw.match(/^Q([1-4])\s*-?\s*(\d{4})\b/i);
  if (q) return `${q[2]}-Q${q[1]}`;
  return pySlice(raw, 0, FREE_TEXT_DATE_MAX_CHARS);
}

const MONTHS: ReadonlyMap<string, number> = new Map(
  [
    ['jan', 'january'],
    ['feb', 'february'],
    ['mar', 'march'],
    ['apr', 'april'],
    ['may'],
    ['jun', 'june'],
    ['jul', 'july'],
    ['aug', 'august'],
    ['sep', 'sept', 'september'],
    ['oct', 'october'],
    ['nov', 'november'],
    ['dec', 'december'],
  ].flatMap((names, i) => names.map((name): [string, number] => [name, i + 1]))
);

// Any full date in a line, used to spot a line that holds more than one.
const ANY_DATE =
  /\d{4}-\d{1,2}-\d{1,2}|\d{1,2}\/\d{1,2}\/\d{4}|[A-Za-z]{3,9}\.?\s+\d{1,2}(?:st|nd|rd|th)?,?\s+\d{4}/g;
// Jira strikethrough, `-old text-`, bounded by spaces or the line ends.
const STRUCK = /(?<!\S)-(?=\S)[^\n]*?(?<=\S)-(?!\S)/g;

/**
 * An EAP or GA date written in its description section, as an ISO date, else None.
 *
 * Read when the Jira field is empty, from the heading line (`h2. EAP Date: 2026-11-15`), then
 * the heading section or a panel of that name; the first line that starts with a date wins, and
 * text after the date (`2026-11-15 (moved from Oct)`) is ignored. Struck-through text
 * (`-2026-10-01- 2026-11-15`) is dropped first. A line that still holds two dates, such as
 * `2026-10-01 (slipped to 2026-11-15)`, is skipped rather than guessing which one is current.
 * Takes `2026-11-15`, `11/15/2026` and `Nov 15, 2026`. A quarter, Yes, No, TBD, a month with no
 * day, or a day with no year is not a full date, so it returns None rather than guessing the year.
 */
export function milestoneFromDescription(description: unknown, heading: string): string | null {
  const desc = descText(description);
  const lines: string[] = [];
  for (const at of headingStarts(desc)) {
    if (!namedAt(desc, at, heading)) continue;
    lines.push(desc.slice(at + heading.length).match(/^[ \t]*[:\-–—]?([^\n]*)/)?.[1] ?? '');
    break;
  }
  for (const line of [...lines, ...splitLines(sectionText(desc, heading))]) {
    const bare = line.replace(/^\s*[-•]\s+/, '');
    const t = bare.replace(/[*_]/g, '').replace(STRUCK, '').trim().replace(/\.+$/, '');
    if ((t.match(ANY_DATE) ?? []).length > 1) continue;
    const iso = dateFromText(t);
    if (iso) return iso;
  }
  return null;
}

/** A full date at the start of `raw`, as ISO, else None. Text after the date is ignored. */
export function dateFromText(raw: string): string | null {
  const iso = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?!\d)/);
  if (iso) {
    const [, isoYear, isoMonth, isoDay] = iso;
    return ymd({ year: Number(isoYear), month: Number(isoMonth), day: Number(isoDay) });
  }
  const mdy = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?!\d)/);
  if (mdy) {
    const [, usMonth, usDay, usYear] = mdy;
    return ymd({ year: Number(usYear), month: Number(usMonth), day: Number(usDay) });
  }
  const named = raw.match(/^([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})(?!\d)/);
  const month = named ? MONTHS.get((named[1] ?? '').toLowerCase()) : undefined;
  if (named && month) {
    const [, , namedDay, namedYear] = named;
    return ymd({ year: Number(namedYear), month, day: Number(namedDay) });
  }
  return null;
}

/** A Jira date field as an ISO date, or None when it is empty, not text, or not a date. */
export function dateField(fields: unknown, fid: unknown): string | null {
  const value = fieldValue(fields, fid);
  if (typeof value !== 'string') return null;
  const stripped = value.trim();
  if (!stripped) return null;
  try {
    return parseIso(stripped);
  } catch (err) {
    if (err instanceof ValueError) return null;
    throw err;
  }
}

const GROUPS_HEADING = 'Review Deck Groups';
export const MAX_GROUPS = 6;
export const MAX_GROUP_HEADING = 40;
export const MAX_GROUP_DESCRIPTION = 120;
const RESERVED_GROUP = 'Other';
const LABEL_RE = /^[^\s|]+$/;
const GROUPS_SECTION_RE = /h[1-6]\.\s*Review Deck Groups[^\n]*([\s\S]*?)(?=\nh[1-6]\.|$)/i;
const GROUPS_PANEL_RE = /\{panel:title=Review Deck Groups[^}]*\}([\s\S]*?)\{panel\}/i;

/** The text under a Review Deck Groups heading (any level, h1. to h6.) or panel, or None. */
function groupsSection(description: unknown): string | null {
  const desc = descText(description);
  const m = desc.match(GROUPS_SECTION_RE) ?? desc.match(GROUPS_PANEL_RE);
  return m ? (m[1] ?? '') : null;
}

function capped({
  textValue,
  limit,
  what,
  warnings,
}: {
  textValue: string;
  limit: number;
  what: string;
  warnings: string[];
}): string {
  const length = pyLen(textValue);
  if (length <= limit) return textValue;
  warnings.push(
    `\`${GROUPS_HEADING}\` ${what} is ${length} characters; shortened to ${limit}: ${textValue}`
  );
  return `${pySlice(textValue, 0, limit - 1).trimEnd()}…`;
}

/**
 * Groups the L1 opts into under a Review Deck Groups heading or panel, or None without one.
 *
 * Each bullet is `<jira label> | <heading> | <one-line description>`; the description is optional.
 * An L2 joins the first listed group whose label it carries. Returns (groups, warnings).
 */
export function reviewGroups(
  description: unknown,
  caps: Pick<Capability, 'key' | 'labels'>[]
): [Group[] | null, string[]] {
  const sectionBody = groupsSection(description);
  if (sectionBody === null) {
    if (/Review Deck Groups/i.test(descText(description))) {
      return [
        null,
        [
          `the L1 mentions ${GROUPS_HEADING} but not as a heading (\`h2. ${GROUPS_HEADING}\`) ` +
            'or panel, so the deck is not grouped',
        ],
      ];
    }
    return [null, []];
  }
  const warnings: string[] = [];
  const groups: Group[] = [];
  const seen = new Set<string>();
  const seenHeadings = new Set<string>();
  for (const raw of splitLines(sectionBody)) {
    const line = raw.replace(/^\s*[*\-•#]+\s*/, '').trim();
    if (!line) continue;
    const pieces = line.split('|').map((p) => p.trim());
    const label = pieces[0] ?? '';
    let heading = pieces[1] ?? '';
    if (!LABEL_RE.test(label) || !heading || pieces.length > MAX_GROUP_LINE_PARTS) {
      warnings.push(
        `\`${GROUPS_HEADING}\` line not read (write \`* <label> | <heading> | <description>\`): ${line}`
      );
      continue;
    }
    if (seen.has(label.toLowerCase())) {
      warnings.push(`\`${GROUPS_HEADING}\` lists the label ${label} twice; the first is used`);
      continue;
    }
    heading = capped({
      textValue: heading,
      limit: MAX_GROUP_HEADING,
      what: `heading for ${label}`,
      warnings,
    });
    if (heading.toLowerCase() === RESERVED_GROUP.toLowerCase()) {
      warnings.push(
        `\`${GROUPS_HEADING}\` heading ${repr(heading)} for ${label} is reserved for L2s with no ` +
          'group label; the line is not read'
      );
      continue;
    }
    if (seenHeadings.has(heading.toLowerCase())) {
      warnings.push(
        `\`${GROUPS_HEADING}\` uses the heading ${repr(heading)} twice; the line for ${label} is not read`
      );
      continue;
    }
    if (groups.length === MAX_GROUPS) {
      warnings.push(
        `\`${GROUPS_HEADING}\` has more than ${MAX_GROUPS} groups; ${label} and later lines are not read`
      );
      break;
    }
    seen.add(label.toLowerCase());
    seenHeadings.add(heading.toLowerCase());
    groups.push({
      jira_label: label,
      label: heading,
      description: capped({
        textValue: pieces[2] ?? '',
        limit: MAX_GROUP_DESCRIPTION,
        what: `description for ${label}`,
        warnings,
      }),
      keys: [],
    });
  }
  if (!groups.length) {
    warnings.push(`\`${GROUPS_HEADING}\` has no readable lines; the deck is not grouped`);
    return [null, warnings];
  }
  if (caps.length && caps.every((cap) => cap.labels === null)) {
    warnings.push(
      'no L2 in the input has a `labels` field, so no L2 can join a group; ' +
        'fetch the issues again with `labels` in the fields'
    );
    return [groups, warnings];
  }
  for (const cap of caps) {
    const own = new Set((cap.labels ?? []).map((lab) => lab.toLowerCase()));
    const hits = groups.filter((g) => own.has(g.jira_label.toLowerCase()));
    const [first] = hits;
    if (!first) continue;
    first.keys.push(cap.key);
    if (hits.length > 1) {
      warnings.push(
        `${pyStr(cap.key)} carries labels for more than one group ` +
          `(${hits.map((g) => g.jira_label).join(', ')}); it shows under ${first.label}`
      );
    }
  }
  for (const g of groups) {
    if (!g.keys.length) {
      warnings.push(`no L2 carries the label ${g.jira_label}, so ${g.label} is empty`);
    }
  }
  return [groups, warnings];
}

export function buildCapability({
  issue,
  ids,
  baseline,
  names = null,
  seen = null,
}: {
  issue: unknown;
  ids: Dict;
  baseline: string;
  names?: Dict | null;
  seen?: Seen | null;
}): Capability {
  const f = item(issue, 'fields');
  const update = fieldValue(f, ids['status_update']);
  const updateText = asText(truthy(update) ? update : '').trim();
  const desc = get({ obj: f, key: 'description' });
  const labels = get({ obj: f, key: 'labels' });
  const eap = dateField(f, ids['eap']);
  const ga = dateField(f, ids['ga']);
  return {
    key: item(issue, 'key'),
    name: asText(item(f, 'summary')).trim(),
    status: item(item(f, 'status'), 'name'),
    rag: fieldValue(f, ids['rag']),
    labels: Array.isArray(labels)
      ? labels.filter((lab): lab is string => typeof lab === 'string')
      : null,
    em: display(fieldGet(f, ids['em'])),
    pm: display(fieldGet(f, ids['pm'])),
    roles: buildRoles({ f, ids, desc }),
    assignee: display(get({ obj: f, key: 'assignee' })),
    co: customerZero(desc),
    eap: eap ?? milestoneFromDescription(desc, 'EAP Date'),
    ga: ga ?? milestoneFromDescription(desc, 'GA Date'),
    update: statusUpdateDate(updateText),
    status_update: updateText,
    blockers: section(desc, 'Blockers'),
    risks: section(desc, 'Elevated Risks'),
    shared: list(get({ obj: f, key: 'issuelinks', fallback: [] }))
      .filter(
        (link) =>
          get({ obj: get({ obj: link, key: 'type', fallback: {} }), key: 'name' }) === 'Contents' &&
          hasKey(link, 'outwardIssue')
      )
      .map((link) => item(item(link, 'outwardIssue'), 'key')),
    moves: movesSince({ issue, baseline, namesIn: names, seen }),
  };
}

export function quarter(iso: string | null): string | null {
  const d = parseIso(iso);
  if (d === null) return null;
  const [year, month] = d.split('-').map(Number) as [number, number];
  return `${year} Q${Math.floor((month - 1) / MONTHS_PER_QUARTER) + 1}`;
}

function byCount<V>(entries: Map<unknown, V>, count: (v: V) => number): Map<unknown, V> {
  return new Map([...entries].sort((a, b) => count(b[1]) - count(a[1])));
}

export function computeSignals(caps: Capability[], generated: string): Dict {
  const openCaps = caps.filter((c) => !(typeof c.status === 'string' && OPEN_DONE.has(c.status)));
  const inProgress = caps.filter((c) => c.status === 'In Progress');
  const load = new Map<unknown, { open: number; at_risk: number; keys: unknown[] }>();
  for (const c of openCaps) {
    if (!truthy(c.em)) continue;
    const key = hashable(c.em);
    const entry = load.get(key) ?? { open: 0, at_risk: 0, keys: [] };
    load.set(key, entry);
    entry.open += 1;
    entry.keys.push(c.key);
    if (truthy(c.rag)) {
      const rag = asText(c.rag, 'startswith');
      if (rag.startsWith('At Risk') || rag.startsWith('Critical')) entry.at_risk += 1;
    }
  }
  const roleLoad = new Map(LOAD_ROLES.map((r) => [r, new Map<unknown, unknown[]>()]));
  for (const c of openCaps) {
    for (const entry of c.roles) {
      const byName = roleLoad.get(entry.role);
      if (!byName) continue;
      for (const name of asText(entry.name, 'split').split(' / ')) {
        byName.set(name, [...(byName.get(name) ?? []), c.key]);
      }
    }
  }
  const clusters = new Map<
    string,
    { capabilities: number; not_started: number; keys: unknown[] }
  >();
  for (const c of openCaps) {
    const quarters = new Set([c.eap, c.ga].map(quarter).filter((q): q is string => q !== null));
    for (const q of sortedText(quarters)) {
      const entry = clusters.get(q) ?? { capabilities: 0, not_started: 0, keys: [] };
      clusters.set(q, entry);
      entry.capabilities += 1;
      entry.not_started += c.status === 'Not Started' ? 1 : 0;
      entry.keys.push(c.key);
    }
  }
  const staleCutoff = addDays(generated, -STALE_DAYS);
  const moves = caps.flatMap((c) => c.moves.map((m) => ({ key: c.key, ...m })));
  return {
    em_load: byCount(load, (v) => v.open),
    role_load: new Map(
      [...roleLoad].map(([r, v]) => [
        r,
        new Map([...byCount(v, (k) => k.length)].map(([n, k]) => [n, { open: k.length, keys: k }])),
      ])
    ),
    quarter_clusters: new Map([...clusters].sort((a, b) => compareText(a[0], b[0]))),
    green_with_written_risk: inProgress
      .filter(
        (c) => asText(truthy(c.rag) ? c.rag : '', 'startswith').startsWith('On Track') && c.risks
      )
      .map((c) => c.key),
    stale_updates: inProgress
      .filter((c) => !c.update || compareText(c.update, staleCutoff) < 0)
      .map((c) => c.key),
    passed_dates: inProgress.flatMap((c) =>
      (['eap', 'ga'] as const)
        .filter((f) => {
          const d = c[f];
          return d !== null && d !== '' && compareText(d, generated) < 0;
        })
        .map((f) => ({ key: c.key, field: f, date: c[f] }))
    ),
    provisional_language: inProgress
      .filter((c) =>
        /provisional|needs? confirm|to confirm|dates? (are )?not firm/i.test(c.status_update)
      )
      .map((c) => c.key),
    moves,
  };
}

function readFields(path: string): Dict {
  let overrides: unknown;
  try {
    overrides = readJson(path);
  } catch (err) {
    throw new Failure(2, `cannot read --fields: ${errorText(err)}`);
  }
  const known = new Set([...Object.keys(DEFAULT_FIELDS), ...Object.keys(DEFAULT_CHANGELOG_NAMES)]);
  const unknown = isDict(overrides)
    ? sortedText(Object.keys(overrides).filter((k) => !known.has(k)))
    : [];
  if (!isDict(overrides) || unknown.length) {
    throw new Failure(
      2,
      `--fields keys not recognized: ${unknown.length ? repr(unknown) : 'the file must be a JSON object'}; ` +
        `known keys: ${repr(sortedText(known))}`
    );
  }
  return overrides;
}

export function main(argv: string[]): number {
  return runMain('extract_jira', SPEC, () => {
    const args = parseArgs(SPEC, argv);
    if (args === null) {
      process.stdout.write(SPEC.help);
      return 0;
    }
    const initiativeKey = argText(args, '--initiative-key') ?? '';
    const priorText = argText(args, '--prior-date');
    let generated: string | null;
    let prior: string | null;
    try {
      generated = parseIso(argText(args, '--generated'));
      prior = priorText ? parseIso(priorText) : null;
    } catch (err) {
      if (err instanceof ValueError) {
        throw new Failure(2, '--generated and --prior-date must be YYYY-MM-DD');
      }
      throw err;
    }
    const noDate = () =>
      new TypeError("unsupported operand type(s) for -: 'NoneType' and 'datetime.timedelta'");
    if (prior === null && generated === null) throw noDate();
    const baseline = prior ?? addDays(generated ?? '', -DEFAULT_BASELINE_DAYS);
    const ids: Dict = { ...DEFAULT_FIELDS };
    const fieldsPath = argText(args, '--fields');
    if (fieldsPath) Object.assign(ids, readFields(fieldsPath));

    const issues = loadIssues(argTexts(args, 'results'));
    const initiative = issues.get(initiativeKey);
    if (!truthy(initiative)) {
      throw new Failure(
        EXIT_MISSING_INPUT,
        `${initiativeKey} is not in the inputs; fetch it with jira_batch_get_issues`
      );
    }
    const kind = get({
      obj: get({ obj: item(initiative, 'fields'), key: 'issuetype', fallback: {} }),
      key: 'name',
    });
    if (kind !== 'Initiative') {
      throw new Failure(2, `${initiativeKey} is a ${pyStr(kind)}, not an Initiative`);
    }

    const keys = l2Keys(initiative);
    const missing = keys.filter((k) => !issues.has(k));
    if (missing.length) {
      throw new Failure(
        EXIT_MISSING_INPUT,
        'L2 epics missing from the inputs; fetch with expand=changelog: ' +
          missing.map((k) => asText(k, 'join')).join(' ')
      );
    }

    const f = item(initiative, 'fields');
    const desc = get({ obj: f, key: 'description' });
    const names: Dict = { ...DEFAULT_CHANGELOG_NAMES };
    for (const [k, v] of Object.entries(ids))
      if (Object.hasOwn(DEFAULT_CHANGELOG_NAMES, k)) names[k] = v;
    if (typeof names['rag_names'] === 'string') names['rag_names'] = [names['rag_names']];
    const seen: Seen = { items: 0, matched: 0, suspect: 0 };
    const caps = keys.map((k) =>
      buildCapability({ issue: issues.get(k), ids, baseline, names, seen })
    );
    const assignee = display(get({ obj: f, key: 'assignee' }));
    const leads: Dict = {
      pmo: truthy(assignee) ? assignee : humanizeMentions(personSection(desc, 'TPM Lead')),
      product: humanizeMentions(personSection(desc, 'Product Lead')),
      engineering: humanizeMentions(personSection(desc, 'Engineering Lead')),
      ux: humanizeMentions(personSection(desc, 'UXD Lead')),
    };
    const filled = new Set(Object.keys(leads).filter((k) => truthy(leads[k])));
    let retired = retiredHeadingWarnings({
      key: item(initiative, 'key'),
      desc,
      level: 'L1',
      filled,
    });
    for (const cap of caps) {
      retired = retired.concat(
        retiredHeadingWarnings({
          key: cap.key,
          desc: get({ obj: item(issues.get(cap.key), 'fields'), key: 'description' }),
          level: 'L2',
          filled: new Set(cap.roles.map((r) => r.role)),
        })
      );
    }
    const [groups, groupWarnings] = reviewGroups(desc, caps);
    retired = retired.concat(groupWarnings);
    for (const line of new Set(retired)) {
      process.stderr.write(`extract_jira: warning: ${line}\n`);
    }
    if (seen.suspect && !seen.matched) {
      process.stderr.write(
        'extract_jira: warning: changelog entries since the baseline look like date, health or status fields but match none of the ' +
          'field names for EAP, GA, health or status; moves may be missing. Pass the display ' +
          'names with --fields (eap_name, ga_name, rag_names, status_name).\n'
      );
    }
    const status = fieldValue(f, ids['status_update']);
    const initiativeOut = {
      key: item(initiative, 'key'),
      title: asText(item(f, 'summary')).trim(),
      status: item(item(f, 'status'), 'name'),
      rag: fieldValue(f, ids['rag']),
      assignee,
      status_update: asText(truthy(status) ? status : '').trim(),
      leads,
      risks: section(desc, 'Elevated Risks & Issues'),
    };
    const jiraBase = jiraBaseUrl(initiative);
    if (generated === null) throw new TypeError("'NoneType' object has no attribute 'isoformat'");
    const out = {
      initiative: initiativeOut,
      jira_base_url: jiraBase,
      generated,
      baseline_date: baseline,
      capabilities: caps,
      groups,
      signals: computeSignals(caps, generated),
    };
    const outPath = argText(args, '--out') ?? 'extract.json';
    writeJsonFile({ path: outPath, value: out });
    process.stdout.write(`${outPath}\n`);
    return 0;
  });
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2));
