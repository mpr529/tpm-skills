#!/usr/bin/env node
/**
 * Group the issues of a saved sprint search into swim lanes, one lane per epic.
 *
 *   group_lanes.ts --epic-field <epic-link-field-id> PAGE.json [PAGE.json ...]
 *
 * Each PAGE.json is one saved `jira_search_issues` result: an object with an `issues` array, or
 * the array itself. The rules are in references/jira_lanes.md: an issue's lane is its Epic Link,
 * else its parent's (through a sub-task's parent story, or the parent itself when that is an
 * epic), and an issue with no epic is skipped. Epics in the result are lanes, not tickets.
 *
 * Prints one tab-separated line per lane, `<epic key>\t<ticket count>`, most tickets first (ties
 * keep first-seen order), then `skipped (no epic)\t<n>\t<keys>` and
 * `unresolved parent\t<n>\t<keys>`, the sub-tasks whose parent story is not in the result.
 *
 * Exit codes: 0 done, 2 bad input.
 */
import { readFileSync } from 'node:fs';

const USAGE =
  'usage: node scripts/group_lanes.ts --epic-field <field-id> <page.json> [<page.json> ...]';
const EXIT_INPUT = 2;

type Dict = Record<string, unknown>;
const isDict = (v: unknown): v is Dict => !!v && typeof v === 'object' && !Array.isArray(v);

class InputError extends Error {}

export interface Issue {
  key: string;
  fields: Dict;
}

export interface Lanes {
  lanes: [string, number][];
  skipped: string[];
  unresolvedParent: string[];
}

function asIssue(v: unknown, where: string): Issue {
  if (!isDict(v) || typeof v['key'] !== 'string') throw new InputError(`${where} has no key`);
  return { key: v['key'], fields: isDict(v['fields']) ? v['fields'] : {} };
}

/** The issues of one saved page: `{issues: [...]}`, or the list itself. */
export function pageIssues(value: unknown, where: string): Issue[] {
  const list = isDict(value) ? value['issues'] : value;
  if (!Array.isArray(list)) throw new InputError(`${where} holds no issues list`);
  return list.map((v, i) => asIssue(v, `${where} issue ${i + 1}`));
}

const issueType = (fields: Dict): unknown => {
  const type = fields['issuetype'];
  return isDict(type) ? type['name'] : undefined;
};

const isEpic = (fields: Dict | undefined): boolean => !!fields && issueType(fields) === 'Epic';

function epicLinkOf(fields: Dict, epicField: string): string | null {
  const v = fields[epicField];
  if (typeof v === 'string' && v) return v;
  if (isDict(v) && typeof v['key'] === 'string' && v['key']) return v['key'];
  return null;
}

export function groupLanes(issues: Issue[], epicField: string): Lanes {
  const byKey = new Map(issues.map((i) => [i.key, i]));
  const counts = new Map<string, number>();
  const skipped: string[] = [];
  const unresolvedParent: string[] = [];
  for (const issue of issues) {
    if (isEpic(issue.fields)) continue;
    let epic = epicLinkOf(issue.fields, epicField);
    const parentRef = isDict(issue.fields['parent']) ? issue.fields['parent'] : null;
    const parentKey = parentRef && typeof parentRef['key'] === 'string' ? parentRef['key'] : null;
    const inResult = parentKey ? byKey.get(parentKey) : undefined;
    const parentFields =
      inResult?.fields ??
      (parentRef && isDict(parentRef['fields']) ? parentRef['fields'] : undefined);
    if (!epic && parentKey) {
      if (isEpic(parentFields)) epic = parentKey;
      else if (inResult) epic = epicLinkOf(inResult.fields, epicField);
      else {
        unresolvedParent.push(`${issue.key}:${parentKey}`);
        continue;
      }
    }
    if (!epic) {
      skipped.push(issue.key);
      continue;
    }
    counts.set(epic, (counts.get(epic) ?? 0) + 1);
  }
  return { lanes: [...counts].sort((a, b) => b[1] - a[1]), skipped, unresolvedParent };
}

export function format({ lanes, skipped, unresolvedParent }: Lanes): string {
  return [
    ...lanes.map(([epic, n]) => `${epic}\t${n}`),
    `skipped (no epic)\t${skipped.length}\t${skipped.join(' ')}`,
    `unresolved parent\t${unresolvedParent.length}\t${unresolvedParent.join(' ')}`,
    '',
  ].join('\n');
}

function readPage(path: string): Issue[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path, 'utf8'));
  } catch (e) {
    const reason = e instanceof Error ? e.message : String(e);
    throw new InputError(`cannot read ${path}: ${reason}`);
  }
  return pageIssues(parsed, path);
}

export function main(argv: string[]): number {
  let epicField = '';
  const files: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] ?? '';
    if (arg === '--epic-field') epicField = argv[++i] ?? '';
    else if (arg === '--help' || arg === '-h') {
      process.stdout.write(`${USAGE}\n`);
      return 0;
    } else if (arg.startsWith('--')) {
      console.error(`group_lanes: unknown argument ${arg}\n${USAGE}`);
      return EXIT_INPUT;
    } else files.push(arg);
  }
  if (!epicField || !files.length) {
    console.error(USAGE);
    return EXIT_INPUT;
  }
  try {
    const issues = files.flatMap(readPage);
    process.stdout.write(format(groupLanes(issues, epicField)));
    return 0;
  } catch (e) {
    if (e instanceof InputError) {
      console.error(`group_lanes: ${e.message}`);
      return EXIT_INPUT;
    }
    throw e;
  }
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2));
