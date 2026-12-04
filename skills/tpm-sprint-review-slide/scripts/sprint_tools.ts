#!/usr/bin/env node
/**
 * Parse Jira MCP search results for the tpm-sprint-review-slide skill.
 *
 *   sprint_tools.ts sprints  [--sprint-field ID] <result.json>...
 *       distinct sprints found in the Sprint field
 *   sprint_tools.ts summarize [--epic-field ID] [--points-field ID] <result.json>...
 *       sprint tickets grouped by epic, with done counts
 *
 * Each file is a saved jira_search_issues result ({"issues": [...]}), a plain list of issues, or
 * MCP text blocks whose text is one of those.
 * Field ids default to the TPM Jira site's; pass the ids jira_get_fields returns on other sites.
 */
import { readFileSync } from 'node:fs';

export const DEFAULT_FIELDS = {
  sprint: 'customfield_12020',
  epic: 'customfield_13721',
  points: 'customfield_10214',
} as const;

// Jira Server serialises sprints as "Sprint@hash[key=value,...]" with keys in this order.
const SPRINT_KEYS = [
  'activatedDate',
  'autoStartStop',
  'completeDate',
  'endDate',
  'goal',
  'id',
  'incompleteIssuesDestinationId',
  'name',
  'rapidViewId',
  'sequence',
  'startDate',
  'state',
  'synced',
];

const PROG = 'sprint_tools.ts';
const USAGE = `usage: ${PROG} [-h] [--sprint-field SPRINT_FIELD]
                       [--epic-field EPIC_FIELD] [--points-field POINTS_FIELD]
                       {sprints,summarize} files [files ...]
`;
const HELP = `${USAGE}
Parse saved Jira search results for a sprint review.

positional arguments:
  {sprints,summarize}
  files

options:
  -h, --help            show this help message and exit
  --sprint-field SPRINT_FIELD
  --epic-field EPIC_FIELD
  --points-field POINTS_FIELD
`;
const COMMANDS = ['sprints', 'summarize'] as const;
const VALUE_OPTIONS = {
  '--sprint-field': 'sprintField',
  '--epic-field': 'epicField',
  '--points-field': 'pointsField',
} as const;
const LONG_OPTIONS = ['--help', ...Object.keys(VALUE_OPTIONS)];

export type Command = (typeof COMMANDS)[number];
type ValueOption = keyof typeof VALUE_OPTIONS;

function isCommand(token: string): token is Command {
  return COMMANDS.some((command) => command === token);
}

function isValueOption(option: string): option is ValueOption {
  return Object.hasOwn(VALUE_OPTIONS, option);
}

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export interface Args {
  command: Command;
  files: string[];
  sprintField: string;
  epicField: string;
  pointsField: string;
}

/** A command-line mistake: exit 2 with the usage text, as argparse does. */
export class UsageError extends Error {}
/** A result file the helper cannot read: exit 1. */
export class InputError extends Error {}

interface IssueRef {
  key?: unknown;
  fields?: Fields | null;
}
export interface Fields {
  [field: string]: unknown;
  issuetype?: { name?: string | null } | null;
  status?: { name?: string | null; statusCategory?: { key?: string | null } | null } | null;
  summary?: string | null;
  parent?: IssueRef | null;
}
export interface Issue {
  key: unknown;
  fields: Fields;
}

/** A sprint as Jira Cloud and newer MCPs return it. */
interface SprintObject {
  id?: string | number | null;
  name?: string | null;
  state?: string | null;
  boardId?: string | number | null;
  rapidViewId?: string | number | null;
  goal?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  completeDate?: string | null;
}

export interface Sprint {
  id: string | null;
  name: string | null;
  state: string | null;
  board: string | null;
  goal: string;
  start: string | null;
  end: string | null;
  complete: string | null;
}
export interface SprintRow extends Sprint {
  issues: number;
}

type Bucket = 'done' | 'in_progress' | 'to_do';
export interface Ticket {
  key: unknown;
  type: string | null;
  status: string | null;
  bucket: Bucket;
  points: unknown;
  summary: string;
}
export interface EpicGroup {
  epic: unknown;
  total: number;
  done: number;
  in_progress: number;
  to_do: number;
  points_total: number;
  points_done: number;
  pointed: number;
  tickets: Ticket[];
}
export interface Summary {
  tickets: number;
  done: number;
  epics: EpicGroup[];
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

/** A Jira issue as far as this helper reads it: a `key` and an object of `fields`. */
function isIssue(row: unknown): row is Issue {
  return isObject(row) && 'key' in row && isObject(row['fields']);
}

function readJson(path: string): unknown {
  let text;
  try {
    text = readFileSync(path, 'utf8');
  } catch (err) {
    throw new InputError(`sprint_tools: cannot read ${path}: ${messageOf(err)}`);
  }
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed;
  } catch (err) {
    throw new InputError(`sprint_tools: ${path} is not valid JSON: ${messageOf(err)}`);
  }
}

const isTextBlock = (value: unknown): value is { type: 'text'; text: string } =>
  isObject(value) && value['type'] === 'text' && typeof value['text'] === 'string';

/** A tool result saved as MCP content blocks holds the result JSON as the blocks' text. */
function unwrapTextBlocks(data: unknown, path: string): unknown {
  if (!Array.isArray(data) || !data.length || !data.every(isTextBlock)) return data;
  try {
    const parsed: unknown = JSON.parse(data.map((block) => block.text).join(''));
    return parsed;
  } catch (err) {
    throw new InputError(`sprint_tools: ${path}: the text blocks hold no JSON: ${messageOf(err)}`);
  }
}

/** Issues from every file, deduplicated by key: a later page's copy replaces an earlier one in place. */
export function loadIssues(paths: string[]): Issue[] {
  const issues = new Map<unknown, Issue>();
  for (const path of paths) {
    const data = unwrapTextBlocks(readJson(path), path);
    const rows = isObject(data) ? (data['issues'] ?? []) : data;
    if (!Array.isArray(rows)) {
      throw new InputError(
        `sprint_tools: ${path}: no issues list; save the raw jira_search_issues result`
      );
    }
    rows.forEach((row: unknown, n) => {
      if (!isIssue(row)) {
        throw new InputError(
          `sprint_tools: ${path}: issue ${n} has no key or fields; save the raw ` +
            'jira_search_issues result'
        );
      }
      issues.set(row.key, row);
    });
  }
  return [...issues.values()];
}

const sprintId = (value: unknown): string | null =>
  value === null || value === undefined ? null : String(value);

/** Python's `str.rfind(sub, start, end)`: the last `sub` that lies wholly inside `[start, end)`. */
// oxlint-disable-next-line eslint/max-params -- mirrors Python's str.rfind(sub, start, end), which it replaces
function rfind(text: string, sub: string, start: number, end: number): number {
  const at = end - sub.length < 0 ? -1 : text.lastIndexOf(sub, end - sub.length);
  return at >= start ? at : -1;
}

export function parseSprint(raw: unknown): Sprint {
  if (isObject(raw)) {
    const s = raw as SprintObject;
    return {
      id: sprintId(s.id),
      name: s.name ?? null,
      state: String(s.state || '').toUpperCase(),
      board: String(s.boardId || s.rapidViewId || ''),
      goal: s.goal || '',
      start: s.startDate ?? null,
      end: s.endDate ?? null,
      complete: s.completeDate ?? null,
    };
  }
  const text = String(raw);
  const body = text.slice(text.indexOf('[') + 1, text.lastIndexOf(']'));
  const split = SPRINT_KEYS.indexOf('goal') + 1;
  // Keys up to the goal are read from the front and the rest from the back, so a goal that
  // contains ",id=" or ",name=" stays whole.
  const found: [string, number, number][] = [];
  let pos = 0;
  for (const key of SPRINT_KEYS.slice(0, split)) {
    const atStart = pos === 0 && body.startsWith(`${key}=`);
    const start = atStart ? 0 : body.indexOf(`,${key}=`, pos);
    if (start < 0) continue;
    const end = start + key.length + (atStart ? 1 : 2);
    found.push([key, start, end]);
    pos = end;
  }
  const tail: [string, number, number][] = [];
  let limit = body.length;
  for (const key of SPRINT_KEYS.slice(split).reverse()) {
    const start = rfind(body, `,${key}=`, pos, limit);
    if (start >= 0) {
      tail.push([key, start, start + key.length + 2]);
      limit = start;
    }
  }
  found.push(...tail.reverse());
  const vals = new Map<string, string | null>();
  found.forEach(([key, , start], i) => {
    const end = found[i + 1]?.[1] ?? body.length;
    const val = body.slice(start, end);
    vals.set(key, val === '<null>' ? null : val);
  });
  return {
    id: vals.get('id') ?? null,
    name: vals.get('name') ?? null,
    state: vals.get('state') ?? null,
    board: vals.get('rapidViewId') ?? null,
    goal: (vals.get('goal') || '').trim(),
    start: vals.get('startDate') ?? null,
    end: vals.get('endDate') ?? null,
    complete: vals.get('completeDate') ?? null,
  };
}

/** Python's `int(value)` for a sprint id, or 0 when it is not a whole number. */
function numericId(value: string | null): number {
  if (value === null || !/^\s*[+-]?\d+(?:_\d+)*\s*$/.test(value)) return 0;
  return Number(value.trim().replaceAll('_', ''));
}

const UNKNOWN_STATE_RANK = 3;
const SUMMARY_MAX_CHARS = 90;
const LONG_OPTION_MIN_LEN = 3;
const STATE_ORDER = new Map<string | null, number>([
  ['ACTIVE', 0],
  ['CLOSED', 1],
  ['FUTURE', 2],
]);

/** Distinct sprints in the Sprint field: active first, then closed, then future; newest first. */
export function sprints(paths: string[], sprintField: string = DEFAULT_FIELDS.sprint): SprintRow[] {
  const byId = new Map<string | null, SprintRow>();
  for (const issue of loadIssues(paths)) {
    const raw = issue.fields[sprintField];
    for (const item of Array.isArray(raw) ? raw : []) {
      const s = parseSprint(item);
      const entry = byId.get(s.id) ?? { ...s, issues: 0 };
      byId.set(s.id, entry);
      entry.issues += 1;
    }
  }
  const order = (s: SprintRow) => STATE_ORDER.get(s.state) ?? UNKNOWN_STATE_RANK;
  return [...byId.values()].sort(
    (a, b) => order(a) - order(b) || numericId(b.id) - numericId(a.id)
  );
}

function isEpic(issue: IssueRef): boolean {
  return issue.fields?.issuetype?.name === 'Epic';
}

function statusBucket(fields: Fields): Bucket {
  const cat = fields.status?.statusCategory?.key;
  if (cat === 'done') return 'done';
  if (cat === 'indeterminate') return 'in_progress';
  return 'to_do';
}

function epicOf({
  issue,
  byKey,
  epicField,
}: {
  issue: Issue;
  byKey: Map<unknown, Issue>;
  epicField: string;
}): unknown {
  const f = issue.fields;
  if (isEpic(issue)) return issue.key;
  if (f[epicField]) return f[epicField];
  const parent = f.parent || {};
  if (!parent.key) return 'no-epic';
  // Jira Cloud and next-gen projects link a ticket to its epic through parent, not Epic Link.
  if (isEpic(byKey.get(parent.key) || parent)) return parent.key;
  const parentIssue = byKey.get(parent.key);
  if (parentIssue) {
    const pf = parentIssue.fields;
    if (pf[epicField]) return pf[epicField];
    const grand = pf.parent || {};
    if (grand.key && isEpic(byKey.get(grand.key) || grand)) return grand.key;
  }
  return `parent:${String(parent.key)}`;
}

/** Sprint tickets grouped by epic, largest group first, with status and point tallies. */
export function summarize({
  paths,
  epicField = DEFAULT_FIELDS.epic,
  pointsField = DEFAULT_FIELDS.points,
}: {
  paths: string[];
  epicField?: string;
  pointsField?: string;
}): Summary {
  const issues = loadIssues(paths);
  const byKey = new Map(issues.map((issue) => [issue.key, issue]));
  const groups = new Map<unknown, EpicGroup>();
  for (const issue of issues) {
    const f = issue.fields;
    const issuetype = f.issuetype || {};
    const itype = 'name' in issuetype ? (issuetype.name ?? null) : '';
    const epic = epicOf({ issue, byKey, epicField });
    const g = groups.get(epic) ?? {
      epic,
      total: 0,
      done: 0,
      in_progress: 0,
      to_do: 0,
      points_total: 0,
      points_done: 0,
      pointed: 0,
      tickets: [],
    };
    groups.set(epic, g);
    const bucket = statusBucket(f);
    const pts = f[pointsField];
    g.total += 1;
    g[bucket] += 1;
    if (typeof pts === 'number') {
      g.pointed += 1;
      g.points_total += pts;
      if (bucket === 'done') g.points_done += pts;
    }
    g.tickets.push({
      key: issue.key,
      type: itype,
      status: f.status?.name ?? null,
      bucket,
      points: pts ?? null,
      // Code points, not UTF-16 units, so an emoji is never cut in half.
      summary: Array.from(String(f.summary || ''))
        .slice(0, SUMMARY_MAX_CHARS)
        .join(''),
    });
  }
  const rows = [...groups.values()].sort((a, b) => b.total - a.total);
  return { tickets: issues.length, done: rows.reduce((sum, g) => sum + g.done, 0), epics: rows };
}

/** Python's `repr()` of a string, which argparse puts in its invalid-choice message. */
function pyRepr(value: string): string {
  if (value.includes("'") && !value.includes('"')) return `"${value}"`;
  return `'${value.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`;
}

/** argparse treats these as option flags; anything else is a positional argument. */
function looksLikeOption(token: string): boolean {
  if (!token.startsWith('-') || token === '-') return false;
  if (/^-\d+$|^-\d*\.\d+$/.test(token)) return false;
  return token.startsWith('--') || !token.includes(' ');
}

/** The long option `name` names exactly, or the only one it abbreviates (argparse `allow_abbrev`). */
function resolveOption(name: string): string | undefined {
  if (LONG_OPTIONS.includes(name)) return name;
  if (!name.startsWith('--') || name.length < LONG_OPTION_MIN_LEN) return undefined;
  const matches = LONG_OPTIONS.filter((option) => option.startsWith(name));
  return matches.length === 1 ? matches[0] : undefined;
}

/** Parse the command line the way the Python helper's argparse did; `null` means `--help`. */
export function parseArgs(argv: string[]): Args | null {
  const args: {
    command: Command | undefined;
    files: string[];
    sprintField: string;
    epicField: string;
    pointsField: string;
  } = {
    command: undefined,
    files: [],
    sprintField: DEFAULT_FIELDS.sprint,
    epicField: DEFAULT_FIELDS.epic,
    pointsField: DEFAULT_FIELDS.points,
  };
  const unknown: string[] = [];
  let positionalOnly = false;
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i] ?? '';
    if (!positionalOnly && token === '--') {
      positionalOnly = true;
      continue;
    }
    if (positionalOnly || !looksLikeOption(token)) {
      if (args.command !== undefined) {
        args.files.push(token);
      } else if (isCommand(token)) {
        args.command = token;
      } else {
        const choices = COMMANDS.map(pyRepr).join(', ');
        throw new UsageError(
          `argument command: invalid choice: ${pyRepr(token)} (choose from ${choices})`
        );
      }
      continue;
    }
    const eq = token.startsWith('--') ? token.indexOf('=') : -1;
    const name = eq === -1 ? token : token.slice(0, eq);
    const inline = eq === -1 ? undefined : token.slice(eq + 1);
    const option = token === '-h' ? '--help' : resolveOption(name);
    if (option === '--help') {
      if (inline !== undefined) {
        throw new UsageError(`argument -h/--help: ignored explicit argument ${pyRepr(inline)}`);
      }
      return null;
    }
    if (option === undefined) {
      unknown.push(token);
      continue;
    }
    const value = inline ?? argv[i + 1];
    if (value === undefined || (inline === undefined && looksLikeOption(value))) {
      throw new UsageError(`argument ${option}: expected one argument`);
    }
    if (inline === undefined) i++;
    if (isValueOption(option)) args[VALUE_OPTIONS[option]] = value;
  }
  if (args.command === undefined) {
    throw new UsageError('the following arguments are required: command, files');
  }
  if (args.files.length === 0) {
    throw new UsageError('the following arguments are required: files');
  }
  if (unknown.length) throw new UsageError(`unrecognized arguments: ${unknown.join(' ')}`);
  return { ...args, command: args.command };
}

/** Run the helper; returns the exit code (0, 1 for an unreadable result, 2 for bad usage). */
export function main(argv: string[]): number {
  try {
    const args = parseArgs(argv);
    if (args === null) {
      process.stdout.write(HELP);
      return 0;
    }
    const result =
      args.command === 'sprints'
        ? sprints(args.files, args.sprintField)
        : summarize({
            paths: args.files,
            epicField: args.epicField,
            pointsField: args.pointsField,
          });
    process.stdout.write(`${JSON.stringify(result, null, 1)}\n`);
    return 0;
  } catch (err) {
    if (err instanceof UsageError) {
      process.stderr.write(`${USAGE}${PROG}: error: ${err.message}\n`);
      return 2;
    }
    if (err instanceof InputError) {
      process.stderr.write(`${err.message}\n`);
      return 1;
    }
    throw err;
  }
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2));
