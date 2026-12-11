#!/usr/bin/env node
/**
 * Write the live data file the deck builder reads from saved Jira batch-get results.
 *
 *   extract_live_data.ts --list-keys
 *       prints every Jira key assets/initiatives.json needs, comma-separated, to fetch
 *   extract_live_data.ts [--status-field ID] [--link-type NAME] --out tpmo_live_data.json RESULT.json...
 *       writes { "issues": { KEY: { status, statusUpdate, epics } } } for those keys
 *
 * Each RESULT.json is a `jira_batch_get_issues` result fetched with `status`, `issuelinks` and the
 * Status Update field: the saved tool-result file, or the same JSON written to disk unchanged.
 * MCP text blocks holding that JSON are read too. An initiative's epics are its `issuelinks` of
 * the composition type (default `Contents`) whose `inwardIssue` is an Epic.
 *
 * Exit codes: 0 written, 2 bad input, 3 keys missing from the inputs (the message lists them, to
 * fetch and pass in the next run).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const PROG = 'extract_live_data';
const USAGE = `usage: node scripts/extract_live_data.ts --list-keys
       node scripts/extract_live_data.ts [--status-field ID] [--link-type NAME] --out <file> <result.json>...`;
export const DEFAULT_STATUS_FIELD = 'customfield_24320';
export const DEFAULT_LINK_TYPE = 'Contents';
const CURATED_PATH = join(import.meta.dirname, '../assets/initiatives.json');
const EXIT_INPUT = 2;
const EXIT_MISSING = 3;

type Dict = Record<string, unknown>;
const isDict = (v: unknown): v is Dict => !!v && typeof v === 'object' && !Array.isArray(v);
const asList = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const dig = (v: unknown, ...path: string[]): unknown =>
  path.reduce<unknown>((cur, k) => (isDict(cur) ? cur[k] : undefined), v);

class InputError extends Error {}

export interface LiveEpic {
  name: string;
  status: string;
}

export interface LiveIssue {
  status: string;
  statusUpdate: string | null;
  epics: LiveEpic[];
}

/** Every key the curated file reads live data from: each detailsKey and epicsKey, else key. */
export function curatedKeys(curated: unknown): string[] {
  const keys: string[] = [];
  for (const group of asList(dig(curated, 'groups'))) {
    for (const init of asList(dig(group, 'initiatives'))) {
      for (const field of ['detailsKey', 'epicsKey']) {
        const key = dig(init, field) || dig(init, 'key');
        if (typeof key === 'string' && key && !keys.includes(key)) keys.push(key);
      }
    }
  }
  return keys;
}

/**
 * The issues in one saved result: `results[].data` of a batch get, `issues[]` of a search, a bare
 * issue or list of issues, or MCP text blocks whose text is one of those. Linked issues inside an
 * issue are never collected.
 */
export function issuesIn(value: unknown): Dict[] {
  if (typeof value === 'string') {
    const s = value.trim();
    if (!s.startsWith('{') && !s.startsWith('[')) return [];
    try {
      return issuesIn(JSON.parse(s));
    } catch {
      return [];
    }
  }
  if (Array.isArray(value)) return value.flatMap(issuesIn);
  if (!isDict(value)) return [];
  if (typeof value['key'] === 'string' && isDict(value['fields'])) return [value];
  if (Array.isArray(value['results']))
    return value['results'].flatMap((r) => issuesIn(isDict(r) ? r['data'] : null));
  if (Array.isArray(value['issues'])) return value['issues'].flatMap(issuesIn);
  if (typeof value['text'] === 'string') return issuesIn(value['text']);
  if (Array.isArray(value['content'])) return issuesIn(value['content']);
  return [];
}

function statusUpdateOf(fields: Dict, statusField: string, key: string): string | null {
  const raw = fields[statusField];
  if (raw === undefined || raw === null) return null;
  if (typeof raw === 'string') return raw;
  throw new InputError(
    `${key}.fields.${statusField} is not text; check the Status Update field id (--status-field)`
  );
}

export function epicsOf(fields: Dict, linkType: string): LiveEpic[] {
  const epics: LiveEpic[] = [];
  for (const link of asList(fields['issuelinks'])) {
    if (dig(link, 'type', 'name') !== linkType) continue;
    const inward = dig(link, 'inwardIssue');
    if (dig(inward, 'fields', 'issuetype', 'name') !== 'Epic') continue;
    const name = dig(inward, 'fields', 'summary');
    const status = dig(inward, 'fields', 'status', 'name');
    epics.push({
      name: typeof name === 'string' && name.trim() ? name : String(dig(inward, 'key') ?? ''),
      status: typeof status === 'string' ? status : '',
    });
  }
  return epics;
}

export function liveIssue(issue: Dict, statusField: string, linkType: string): LiveIssue {
  const key = String(issue['key']);
  const fields = isDict(issue['fields']) ? issue['fields'] : {};
  const status = dig(fields, 'status', 'name');
  if (typeof status !== 'string' || !status.trim())
    throw new InputError(`${key} has no status; fetch it with the status field`);
  if (!Array.isArray(fields['issuelinks']))
    throw new InputError(`${key} has no issuelinks; fetch it with the issuelinks field`);
  return {
    status,
    statusUpdate: statusUpdateOf(fields, statusField, key),
    epics: epicsOf(fields, linkType),
  };
}

export function extract({
  results,
  keys,
  statusField = DEFAULT_STATUS_FIELD,
  linkType = DEFAULT_LINK_TYPE,
}: {
  results: unknown[];
  keys: string[];
  statusField?: string;
  linkType?: string;
}): { issues: Record<string, LiveIssue>; missing: string[] } {
  const byKey = new Map<string, Dict>();
  for (const result of results) {
    for (const issue of issuesIn(result)) byKey.set(String(issue['key']), issue);
  }
  const issues: Record<string, LiveIssue> = {};
  const missing: string[] = [];
  for (const key of keys) {
    const issue = byKey.get(key);
    if (issue) issues[key] = liveIssue(issue, statusField, linkType);
    else missing.push(key);
  }
  return { issues, missing };
}

function readJson(path: string, what: string): unknown {
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch (e) {
    throw new InputError(
      `cannot read ${what} ${path}: ${e instanceof Error ? e.message : String(e)}`
    );
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    // A saved tool result can be the JSON text itself with leading or trailing prose; issuesIn
    // finds no issues in prose, so the missing-keys check reports it.
    return text;
  }
}

interface Args {
  listKeys: boolean;
  statusField: string;
  linkType: string;
  out: string;
  files: string[];
}

export function parseArgs(argv: string[]): Args {
  const args: Args = {
    listKeys: false,
    statusField: DEFAULT_STATUS_FIELD,
    linkType: DEFAULT_LINK_TYPE,
    out: '',
    files: [],
  };
  const value = (i: number, flag: string): string => {
    const next = argv[i + 1];
    if (!next || next.startsWith('--')) throw new InputError(`${flag} needs a value\n${USAGE}`);
    return next;
  };
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i] ?? '';
    if (token === '--list-keys') args.listKeys = true;
    else if (token === '--status-field') args.statusField = value(i++, token);
    else if (token === '--link-type') args.linkType = value(i++, token);
    else if (token === '--out') args.out = value(i++, token);
    else if (token.startsWith('-')) throw new InputError(`unknown argument ${token}\n${USAGE}`);
    else args.files.push(token);
  }
  if (!args.listKeys && (!args.out || !args.files.length)) throw new InputError(USAGE);
  return args;
}

export function main(argv: string[]): number {
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log(USAGE);
    return 0;
  }
  try {
    const args = parseArgs(argv);
    const keys = curatedKeys(readJson(CURATED_PATH, 'curated data'));
    if (!keys.length) throw new InputError(`${CURATED_PATH} lists no initiatives`);
    if (args.listKeys) {
      console.log(keys.join(','));
      return 0;
    }
    const results = args.files.map((f) => readJson(f, 'Jira result'));
    const { issues, missing } = extract({ ...args, results, keys });
    if (missing.length) {
      console.error(
        `${PROG}: ${missing.length} keys are not in the inputs; fetch them with jira_batch_get_issues and pass every result file: ${missing.join(',')}`
      );
      return EXIT_MISSING;
    }
    writeFileSync(args.out, `${JSON.stringify({ issues }, null, 2)}\n`);
    const epicCount = Object.values(issues).reduce((n, i) => n + i.epics.length, 0);
    console.log(`${PROG}: wrote ${args.out}: ${keys.length} issues, ${epicCount} epics`);
    return 0;
  } catch (e) {
    if (e instanceof InputError) {
      console.error(`${PROG}: ${e.message}`);
      return EXIT_INPUT;
    }
    throw e;
  }
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2));
