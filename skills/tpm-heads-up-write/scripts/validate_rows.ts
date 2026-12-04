#!/usr/bin/env node
/**
 * Step 7 of tpm-heads-up-write: check the planned inbox rows before the plan is shown and again
 * right before `append_values`, so nothing is sent that Heads Up would hide or refuse.
 *
 *   validate_rows.ts --rows planned.json [--drafts drafts.json] [--fixes] [--today YYYY-MM-DD]
 *
 * `planned.json` is the exact `values` to append: a JSON list of rows (or `{"values": [...]}`),
 * each a list of 19 strings in the header order of references/draft_columns.md. `--drafts` is
 * the saved `Drafts!A:W` read; a new row's `draft_id` must not be on it. With `--fixes` the rows
 * are corrected copies of drafts already in the inbox: each `draft_id` must be on it instead,
 * and `proposed_at` keeps its original date.
 *
 * The allowed values, headers and limits below are this script's own copy of
 * references/draft_columns.md; tests/validate_rows.test.ts fails when the two differ.
 *
 * Prints `OK: …` (exit 0) or one line per problem (exit 1). Exit 2 means bad input.
 */
import {
  InputError,
  flags,
  isoDay,
  one,
  readJsonFile,
  readTab,
  requireColumns,
  run,
  todayFrom,
} from './sheet_rows.ts';

const PROG = 'validate_rows.ts';
const USAGE =
  'usage: node scripts/validate_rows.ts --rows <planned.json> [--drafts <drafts.json>] [--fixes] [--today YYYY-MM-DD]';
const EXIT_PROBLEMS = 1;

export const HEADERS = [
  'draft_id',
  'target',
  'title',
  'description',
  'impact',
  'source',
  'severity',
  'likelihood',
  'owners',
  'next_step_or_outcome',
  'status',
  'close_reason',
  'materialized',
  'raised_to_l1',
  'links',
  'proposed_by',
  'proposed_at',
  'reason',
  'withdrawn',
] as const;

export const ALLOWED: Readonly<Record<string, readonly string[]>> = {
  impact: ['Timeline', 'Customer', 'Cost'],
  source: [
    'Technical',
    'People & Capacity',
    'Dependency',
    'Security & Compliance',
    'Decisions & Alignment',
    'Customer & Market',
  ],
  severity: ['Minor', 'Moderate', 'Major', 'Critical'],
  likelihood: ['Unlikely', 'Possible', 'Likely', 'Almost certain'],
  status: ['Open', 'Responding', 'Monitoring', 'Closed'],
  close_reason: [
    'Mitigated',
    'Avoided',
    'Expired',
    'Resolved',
    'Transferred or escalated',
    'Impact accepted (re-baselined)',
    'No longer relevant or duplicate',
  ],
};
export const FLAGS = ['TRUE', 'FALSE'] as const;
export const LIMITS = {
  title: 80,
  reason: 300,
  description: 2000,
  next_step_or_outcome: 2000,
  linkText: 40,
} as const;
export const NEW_RISK_REQUIRED = ['title', 'description', 'impact', 'source'] as const;
const CHANGEABLE = HEADERS.slice(HEADERS.indexOf('title'), HEADERS.indexOf('links') + 1);
const DRAFT_ID = /^D-(\d{4})(\d{2})(\d{2})-[a-z0-9]{4}$/;
const RISK_ID = /^R-\d+$/;
const LEDGER_KEY = /^[A-Z][A-Z0-9]*-\d+$/;
const EMAIL = /^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/;

type Draft = Record<(typeof HEADERS)[number], string>;

function chars(text: string): number {
  return [...text].length;
}

function normal(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

function choiceProblems(row: Draft): string[] {
  const problems: string[] = [];
  for (const [name, offered] of Object.entries(ALLOWED)) {
    const value = row[name as keyof Draft];
    if (value.trim() !== '' && !offered.some((o) => normal(o) === normal(value))) {
      problems.push(`${name} "${value}" is not allowed (${offered.join(', ')})`);
    }
  }
  for (const name of ['materialized', 'raised_to_l1'] as const) {
    if (!['', ...FLAGS].includes(row[name])) problems.push(`${name} must be TRUE, FALSE or blank`);
  }
  return problems;
}

function linkProblems(links: string): string[] {
  for (const line of links.split(/\r\n|\n|\r/)) {
    if (line.trim() === '') continue;
    const bar = line.indexOf('|');
    const display = (bar === -1 ? line : line.slice(0, bar)).trim();
    const url = bar === -1 ? '' : line.slice(bar + 1).trim();
    if (display === '' || !url.startsWith('https://') || chars(display) > LIMITS.linkText) {
      return [`each link is "display text (at most ${LIMITS.linkText} characters) | https://…"`];
    }
  }
  return [];
}

function lengthProblems(row: Draft): string[] {
  const problems: string[] = [];
  for (const name of ['title', 'reason', 'description', 'next_step_or_outcome'] as const) {
    if (chars(row[name]) > LIMITS[name]) {
      problems.push(`${name} is ${chars(row[name])} characters (at most ${LIMITS[name]})`);
    }
  }
  return problems;
}

function shapeProblems(row: Draft): string[] {
  const problems: string[] = [];
  const target = row.target.trim();
  if (RISK_ID.test(target)) {
    if (!CHANGEABLE.some((name) => row[name].trim() !== '')) {
      problems.push('a change must fill at least one field');
    }
  } else if (LEDGER_KEY.test(target)) {
    for (const name of NEW_RISK_REQUIRED) {
      if (row[name].trim() === '') problems.push(`a new risk needs ${name}`);
    }
  } else {
    problems.push('target must be a ledger key (TPMO-9002) or a risk ID (R-0042)');
  }
  const closed = normal(row.status) === 'closed';
  if (closed && (row.close_reason.trim() === '' || row.next_step_or_outcome.trim() === '')) {
    problems.push('Closed needs a close_reason and an outcome in next_step_or_outcome');
  }
  if (closed && (row.materialized === 'TRUE' || row.raised_to_l1 === 'TRUE')) {
    problems.push('a closed risk has to be reopened before it is raised or materialized');
  }
  if (row.materialized === 'TRUE' && !['', 'almost certain'].includes(normal(row.likelihood))) {
    problems.push('a materialized risk locks likelihood at Almost certain');
  }
  return problems;
}

function idProblems(row: Draft): string[] {
  const match = row.draft_id.match(DRAFT_ID);
  if (!match) return ['draft_id must be D-YYYYMMDD-xxxx (4 lowercase letters or digits)'];
  return isoDay(match.slice(1).join('-')) === null ? ['draft_id date is not a real date'] : [];
}

/**
 * Sheets can read a cell that starts with = + - or @ as a formula. A hyphen then a space is a plain
 * bullet and is allowed; `-1` and `-SUM(1)` are not.
 */
function startsLikeFormula(cell: string): boolean {
  return /^(?:[=+@]|-(?!\s))/.test(cell);
}

/** Everything wrong with one row, read on its own. */
export function rowProblems(row: Draft, { today, fix }: { today: string; fix: boolean }): string[] {
  const problems = [...idProblems(row), ...choiceProblems(row)];
  if (Object.values(row).some(startsLikeFormula)) {
    problems.push('a cell starts with =, +, @ or a - not followed by a space; rephrase it');
  }
  if (!EMAIL.test(row.proposed_by.trim())) problems.push('proposed_by must be a work email');
  if (isoDay(row.proposed_at) === null) problems.push('proposed_at must be YYYY-MM-DD');
  else if (!fix && row.proposed_at !== today) {
    problems.push(`proposed_at must be today in America/Chicago (${today})`);
  }
  if (row.withdrawn !== '') problems.push('withdrawn must be blank');
  return [...problems, ...shapeProblems(row), ...linkProblems(row.links), ...lengthProblems(row)];
}

/** A row as the 19 named cells, or the reason it is not one. */
export function asDraft(raw: unknown): Draft | string {
  if (!Array.isArray(raw)) return 'is not a list of cells';
  if (raw.length !== HEADERS.length) {
    return `has ${raw.length} values; it must have exactly ${HEADERS.length}, never padded`;
  }
  if (!raw.every((cell) => typeof cell === 'string')) return 'has a cell that is not text';
  return Object.fromEntries(HEADERS.map((name, i) => [name, raw[i] as string])) as Draft;
}

export function validate({
  rows,
  existingIds,
  options,
}: {
  rows: unknown[];
  existingIds: Set<string>;
  options: { today: string; fix: boolean };
}): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  rows.forEach((raw, i) => {
    const draft = asDraft(raw);
    if (typeof draft === 'string') {
      problems.push(`row ${i + 1} ${draft}`);
      return;
    }
    const label = `row ${i + 1} (${draft.draft_id || 'no draft_id'})`;
    const found = [...rowProblems(draft, options)];
    if (seen.has(draft.draft_id)) found.push('draft_id is used twice in this batch');
    seen.add(draft.draft_id);
    if (!options.fix && existingIds.has(draft.draft_id)) {
      found.push('draft_id is already on the Drafts tab; pick 4 other characters');
    }
    if (options.fix && !existingIds.has(draft.draft_id)) {
      found.push('draft_id is not on the Drafts tab, so there is nothing to fix');
    }
    problems.push(...found.map((p) => `${label}: ${p}`));
  });
  return problems;
}

function plannedRows(path: string): unknown[] {
  const data = readJsonFile(path, 'the planned rows');
  const rows =
    typeof data === 'object' && data !== null && !Array.isArray(data)
      ? (data as Record<string, unknown>)['values']
      : data;
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new InputError(`${path} must be a non-empty list of rows, or {"values": [...]}`);
  }
  return rows;
}

export function main(argv: string[]): number {
  return run(PROG, () => {
    const values = flags({
      argv,
      usage: USAGE,
      options: {
        rows: { type: 'string' },
        drafts: { type: 'string' },
        fixes: { type: 'boolean' },
        today: { type: 'string' },
      },
    });
    const rowsPath = one(values, 'rows');
    if (rowsPath === undefined) throw new InputError(`--rows is required\n${USAGE}`);
    const fix = values['fixes'] === true;
    const draftsPath = one(values, 'drafts');
    if (fix && draftsPath === undefined) throw new InputError('--fixes needs --drafts');
    const existingIds = new Set<string>();
    if (draftsPath !== undefined) {
      const drafts = readTab([draftsPath], 'the Drafts tab');
      requireColumns({ tab: drafts, columns: ['draft_id'], what: 'the Drafts tab' });
      for (const row of drafts.rows) existingIds.add((row['draft_id'] ?? '').trim());
    }
    const rows = plannedRows(rowsPath);
    const problems = validate({
      rows,
      existingIds,
      options: { today: todayFrom(one(values, 'today')), fix },
    });
    if (problems.length > 0) {
      process.stdout.write(`${problems.join('\n')}\n`);
      return EXIT_PROBLEMS;
    }
    const checked = draftsPath === undefined ? 'unique in this batch' : 'unique on the Drafts tab';
    process.stdout.write(
      `OK: ${rows.length} row(s), ${HEADERS.length} text values each, draft_id ${checked}.\n`
    );
    return 0;
  });
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2));
