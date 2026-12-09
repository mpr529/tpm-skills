#!/usr/bin/env node
/**
 * Compute scan checks 1–7 of references/scan_checks.md from saved Jira search results, so the
 * same links and dates give the same flags every run. SKILL.md Task 1 step 4 runs it; the agent
 * fetches the data, this script computes the flags, and the agent adds judgment and owners.
 *
 *   check_hierarchy.ts --epics <file> [--parents <file>] [--children <file>]
 *     [--changelog <file>] [--exceptions <file>] [--today YYYY-MM-DD] [--format json|markdown]
 *
 * Each input file is a Jira search result (`{"issues": [...]}`) or a bare array of issues.
 * - `--epics`: the scanned epics, open and recently resolved, with `summary, status,
 *   resolution, resolutiondate, updated, issuetype, assignee, issuelinks`.
 * - `--parents`: the TPMO and container issues above them, with `issuetype, issuelinks`, so
 *   chains resolve past the first hop.
 * - `--children`: tickets with `summary, status, resolution, updated, customfield_13721`.
 * - `--changelog`: tickets with no epic, fetched with `expand=changelog`.
 * - `--exceptions`: `[{"key": "ABC-1", "check": 5}]`; a missing `check` suppresses every check.
 *
 * Prints JSON `{ flags, chains, noTpmoChain, skipped }`, or the flag table with `--format
 * markdown`. Exit codes: 0 done; 2 bad input.
 */
import { readFileSync } from 'node:fs';

const USAGE =
  'usage: node scripts/check_hierarchy.ts --epics <file> [--parents <file>] [--children <file>] [--changelog <file>] [--exceptions <file>] [--today YYYY-MM-DD] [--format json|markdown]';
export const EXIT_OK = 0;
export const EXIT_INPUT = 2;
export const INITIATIVE_PROJECT = 'TPMO';
export const INITIATIVE_TYPE = 'Initiative';
export const KTLO_KEY = 'TPMO-817';
export const CONTENTS = 'Contents';
export const CONTENTS_ID = '10071';
export const EPIC_LINK_FIELD = 'customfield_13721';
export const CHECK_COUNTED_TWICE = 1;
export const CHECK_NOT_L2 = 2;
export const CHECK_KTLO_AND_INITIATIVE = 3;
export const CHECK_SIBLINGS_SPLIT = 4;
export const CHECK_CLOSED_WITH_OPEN = 5;
export const CHECK_LOST_EPIC = 6;
export const CHECK_STALE = 7;
export const MAX_HOPS = 8;
export const CLOSED_WINDOW_DAYS = 35;
export const STALE_EPIC_DAYS = 60;
export const STALE_CHILD_DAYS = 90;
export const INACTIVE = 'Inactive';
export const NOT_L2_TYPES = ['Bug', 'Story', 'Task'];
export const UNSTARTED = ['Backlog', 'New'];
const DECEMBER = 11;
const MS_PER_DAY = 86_400_000;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const JSON_INDENT = 2;
const ISO_DATE_LENGTH = 10;
const YEAR_BUCKET = /\b20\d\d\b|🪣/u;
const BUCKET_YEAR = /\b20\d\d\b/gu;
const MILESTONE_SUFFIX =
  /\s*(?::\s*prod(?:_mvp)?|[-:(]?\s*\bM\d+\b\)?|[-:(]?\s*\bPhase\s+\d+\b\)?)\s*$/i;
const FLAG_COLUMNS = "| # | Check | Ticket | What's wrong | Suggested action | Owner | Status |";
const FLAG_RULE = '| --- | --- | --- | --- | --- | --- | --- |';

export interface Link {
  id?: string;
  type?: { id?: string; name?: string };
  outwardIssue?: Issue;
  inwardIssue?: Issue;
}

export interface Issue {
  key?: string;
  fields?: {
    summary?: string;
    status?: { name?: string; statusCategory?: { key?: string } };
    resolution?: { name?: string } | null;
    resolutiondate?: string | null;
    updated?: string;
    issuetype?: { name?: string };
    assignee?: { displayName?: string } | null;
    issuelinks?: Link[];
    [EPIC_LINK_FIELD]?: string | null;
  };
  changelog?: { histories?: History[] };
}

export interface History {
  created?: string;
  items?: {
    field?: string;
    fromString?: string | null;
    from?: string | null;
    toString?: string | null;
    to?: string | null;
  }[];
}

export interface Exception {
  key: string;
  check?: number;
}

export interface Chain {
  key: string;
  initiative: string | null;
  l2: string | null;
  ktlo: boolean;
  reason: 'resolved' | 'no-link' | 'dead-end' | 'cycle' | 'too-deep';
}

export interface Flag {
  check: number;
  key: string;
  summary: string;
  wrong: string;
  action: string;
  owner: string;
}

export interface Result {
  flags: Flag[];
  chains: Chain[];
  noTpmoChain: string[];
  skipped: { inactive: number; exceptions: number; yearBuckets: number };
}

export interface Inputs {
  epics: Issue[];
  parents?: Issue[];
  children?: Issue[];
  changelog?: Issue[];
  exceptions?: Exception[];
  today: Date;
}

class InputError extends Error {}

const project = (key: string) => key.split('-')[0] ?? '';
const typeOf = (issue: Issue | undefined) => issue?.fields?.issuetype?.name ?? '';
const summaryOf = (issue: Issue | undefined) => issue?.fields?.summary ?? '';
const isResolved = (issue: Issue) => !!issue.fields?.resolution;
const isInactive = (issue: Issue) => issue.fields?.status?.name === INACTIVE;
const ownerOf = (issue: Issue) => issue.fields?.assignee?.displayName ?? 'unassigned';
const daysBetween = (from: string, today: Date) =>
  (today.getTime() - new Date(from).getTime()) / MS_PER_DAY;
const isInitiative = (key: string, type: string) =>
  project(key) === INITIATIVE_PROJECT && type === INITIATIVE_TYPE;

function isContents(link: Link): boolean {
  return link.type?.name === CONTENTS || link.type?.id === CONTENTS_ID;
}

/** Upward `Contents` parents of every known issue, from the child side of each link. */
export function parentGraph(issues: Issue[]): {
  parents: Map<string, string[]>;
  types: Map<string, string>;
} {
  const parents = new Map<string, string[]>();
  const types = new Map<string, string>();
  for (const issue of issues) {
    if (!issue.key) continue;
    types.set(issue.key, typeOf(issue) || types.get(issue.key) || '');
    const ups = (issue.fields?.issuelinks ?? []).filter(
      (l) => isContents(l) && l.outwardIssue?.key
    );
    for (const link of ups) {
      const up = link.outwardIssue as Issue;
      if (typeOf(up) && !types.get(up.key ?? '')) types.set(up.key ?? '', typeOf(up));
    }
    parents.set(
      issue.key,
      ups.map((l) => l.outwardIssue?.key ?? '')
    );
  }
  return { parents, types };
}

type Graph = ReturnType<typeof parentGraph>;

interface Walk {
  hops: number;
  visiting: Set<string>;
}

const START: Walk = { hops: 0, visiting: new Set<string>() };

/** Walk one chain upward; the first parent that resolves wins, at most MAX_HOPS hops. */
export function resolveChain(key: string, graph: Graph, walk: Walk = START): Chain {
  const { hops, visiting } = walk;
  const none = (reason: Chain['reason']): Chain => ({
    key,
    initiative: null,
    l2: null,
    ktlo: false,
    reason,
  });
  if (visiting.has(key)) return none('cycle');
  if (isInitiative(key, graph.types.get(key) ?? '') || key === KTLO_KEY) {
    return { key, initiative: key, l2: null, ktlo: key === KTLO_KEY, reason: 'resolved' };
  }
  if (hops >= MAX_HOPS) return none('too-deep');
  const ups = graph.parents.get(key);
  if (ups === undefined) return none('dead-end');
  if (ups.length === 0) return none(hops === 0 ? 'no-link' : 'dead-end');
  const next = new Set(visiting).add(key);
  let failure: Chain | undefined;
  for (const up of ups) {
    const chain = resolveChain(up, graph, { hops: hops + 1, visiting: next });
    if (chain.initiative) return { ...chain, key, l2: chain.l2 ?? key };
    failure ??= chain;
  }
  return none(failure?.reason ?? 'dead-end');
}

function flag(num: number, issue: Issue, ...[wrong, action]: [string, string]): Flag {
  return {
    check: num,
    key: issue.key ?? '',
    summary: summaryOf(issue),
    wrong,
    action,
    owner: ownerOf(issue),
  };
}

/** Checks 1–3: parents of one open epic. */
export function linkFlags(epic: Issue, graph: Graph): Flag[] {
  const key = epic.key ?? '';
  const ups = graph.parents.get(key) ?? [];
  const typed = ups.map((up) => ({ up, type: graph.types.get(up) ?? '' }));
  const tpmo = typed.filter((p) => project(p.up) === INITIATIVE_PROJECT);
  const containers = typed.filter((p) => project(p.up) !== INITIATIVE_PROJECT);
  const out: Flag[] = [];
  const product = tpmo.filter((p) => !resolveChain(p.up, graph).ktlo);
  if (product.length > 1) {
    out.push(
      flag(
        CHECK_COUNTED_TWICE,
        epic,
        `Counted under two L2s: ${product.map((p) => p.up).join(', ')}`,
        'Keep one link'
      )
    );
  }
  const reaching = containers.filter((p) => resolveChain(p.up, graph).initiative);
  if (tpmo.length > 0 && reaching.length > 0) {
    out.push(
      flag(
        CHECK_COUNTED_TWICE,
        epic,
        `Counted via ${reaching[0]?.up} and directly`,
        'Keep one link; change the container link to Related'
      )
    );
  }
  for (const p of typed.filter((t) => NOT_L2_TYPES.includes(t.type))) {
    out.push(
      flag(
        CHECK_NOT_L2,
        epic,
        `Linked up to a ${p.type} (${p.up})`,
        'Link under the right L2 instead'
      )
    );
  }
  for (const p of tpmo.filter((t) => isInitiative(t.up, t.type) && t.up !== KTLO_KEY)) {
    out.push(
      flag(
        CHECK_NOT_L2,
        epic,
        `Linked directly to the Initiative ${p.up} (the Gap Finder's Capability group)`,
        'Link under the right L2 instead'
      )
    );
  }
  const chains = ups.map((up) => resolveChain(up, graph));
  const ktlo = chains.some((c) => c.ktlo);
  const initiative = chains.find((c) => c.initiative && !c.ktlo);
  if (ktlo && initiative) {
    out.push(
      flag(
        CHECK_KTLO_AND_INITIATIVE,
        epic,
        `Linked to both ${initiative.initiative} and KTLO; the Gap Finder counts it as unclassified`,
        'Keep one link'
      )
    );
  }
  return out;
}

/** Check 4: epics whose summaries differ only by a milestone suffix, reaching different L2s. */
export function siblingFlags(epics: Issue[], chains: Map<string, Chain>): Flag[] {
  const groups = new Map<string, Issue[]>();
  for (const epic of epics) {
    const stem = summaryOf(epic).replace(MILESTONE_SUFFIX, '').trim().toLowerCase();
    if (!stem || stem === summaryOf(epic).trim().toLowerCase()) continue;
    groups.set(stem, [...(groups.get(stem) ?? []), epic]);
  }
  const out: Flag[] = [];
  for (const members of groups.values()) {
    const placed = members.filter((m) => chains.get(m.key ?? '')?.l2);
    const l2s = new Set(placed.map((m) => chains.get(m.key ?? '')?.l2));
    if (l2s.size < 2) continue;
    const where = placed.map((m) => `${m.key} is under ${chains.get(m.key ?? '')?.l2}`).join('; ');
    for (const m of placed)
      out.push(flag(CHECK_SIBLINGS_SPLIT, m, where, 'Confirm which L2 is right; move one'));
  }
  return out;
}

function childrenByEpic(children: Issue[]): Map<string, Issue[]> {
  const by = new Map<string, Issue[]>();
  for (const child of children.filter((c) => !isResolved(c))) {
    const epic = child.fields?.[EPIC_LINK_FIELD];
    if (epic) by.set(epic, [...(by.get(epic) ?? []), child]);
  }
  return by;
}

function statusCounts(children: Issue[]): string {
  const counts = new Map<string, number>();
  for (const c of children) {
    const status = c.fields?.status?.name ?? 'Unknown';
    counts.set(status, (counts.get(status) ?? 0) + 1);
  }
  return [...counts].map(([s, n]) => `${n} ${s}`).join(', ');
}

/** Check 5: a recently resolved epic with open tickets. */
export function closedFlag(epic: Issue, open: Issue[], today: Date): Flag | null {
  const resolved = epic.fields?.resolutiondate;
  if (!resolved || open.length === 0) return null;
  if (daysBetween(resolved, today) > CLOSED_WINDOW_DAYS) return null;
  const status = epic.fields?.status?.name ?? 'closed';
  return flag(
    CHECK_CLOSED_WITH_OPEN,
    epic,
    `Closed ${resolved.slice(0, ISO_DATE_LENGTH)} as ${status} with ${open.length} open tickets (${statusCounts(open)})`,
    'Move the tickets to a live epic, or close them'
  );
}

/** Check 7: an open epic untouched for STALE_EPIC_DAYS. */
export function staleFlag(epic: Issue, open: Issue[], today: Date): Flag | null {
  const updated = epic.fields?.updated;
  if (!updated || daysBetween(updated, today) < STALE_EPIC_DAYS) return null;
  if (open.length === 0) return flag(CHECK_STALE, epic, 'No open tickets', 'Close as Done?');
  const idle = open.every(
    (c) =>
      UNSTARTED.includes(c.fields?.status?.name ?? '') &&
      daysBetween(c.fields?.updated ?? '', today) >= STALE_CHILD_DAYS
  );
  if (!idle) return null;
  return flag(
    CHECK_STALE,
    epic,
    `All ${open.length} open tickets untouched ${STALE_CHILD_DAYS}+ days`,
    'Park it? (tpm-jira-park-epic)'
  );
}

/**
 * Check 7, December only: a year bucket for this year or an earlier one is still open. Flag it
 * whatever its activity, so it is closed before next year's bucket is cloned from it. A 🪣
 * bucket with no year counts as this year's. Returns null for a later year's bucket.
 */
export function yearBucketFlag(epic: Issue, open: Issue[], today: Date): Flag | null {
  const thisYear = today.getUTCFullYear();
  const years = [...summaryOf(epic).matchAll(BUCKET_YEAR)].map((m) => Number(m[0]));
  const year = years.length ? Math.max(...years) : thisYear;
  if (year > thisYear) return null;
  return flag(
    CHECK_STALE,
    epic,
    `Year bucket still open in December with ${open.length} open tickets`,
    `Close before cloning the ${thisYear + 1} bucket`
  );
}

/** Check 6: the last Epic Link change on a ticket with no epic cleared it. */
export function lostFlag(ticket: Issue, resolvedEpics: Set<string>): Flag | null {
  if (ticket.fields?.[EPIC_LINK_FIELD] || isResolved(ticket)) return null;
  const changes = (ticket.changelog?.histories ?? []).flatMap((h) =>
    (h.items ?? [])
      .filter((i) => i.field === 'Epic Link')
      .map((i) => ({
        when: h.created ?? '',
        from: i.fromString ?? i.from ?? '',
        to: i.toString ?? i.to ?? '',
      }))
  );
  const last = changes.sort((a, b) => a.when.localeCompare(b.when)).at(-1);
  if (!last?.from || last.to) return null;
  const closed = resolvedEpics.has(last.from) ? ' (that epic is now closed)' : '';
  return flag(
    CHECK_LOST_EPIC,
    ticket,
    `Lost its epic ${last.from} on ${last.when.slice(0, ISO_DATE_LENGTH)}${closed}`,
    'Re-home under the best-guess epic'
  );
}

function suppressed(f: Flag, exceptions: Exception[]): boolean {
  return exceptions.some((e) => e.key === f.key && (e.check === undefined || e.check === f.check));
}

/** Run checks 1–7 over the inputs. */
export function check(inputs: Inputs): Result {
  const { epics, today } = inputs;
  const graph = parentGraph([...(inputs.parents ?? []), ...epics]);
  const open = epics.filter((e) => !isResolved(e));
  const chains = new Map(open.map((e) => [e.key ?? '', resolveChain(e.key ?? '', graph)]));
  const kids = childrenByEpic(inputs.children ?? []);
  const skipped = { inactive: 0, exceptions: 0, yearBuckets: 0 };
  const raw: Flag[] = [...open.flatMap((e) => linkFlags(e, graph)), ...siblingFlags(open, chains)];
  for (const epic of epics) {
    if (isInactive(epic)) {
      skipped.inactive += 1;
      continue;
    }
    const mine = kids.get(epic.key ?? '') ?? [];
    const closed = isResolved(epic) ? closedFlag(epic, mine, today) : null;
    if (closed) raw.push(closed);
    if (isResolved(epic) || !inputs.children) continue;
    if (YEAR_BUCKET.test(summaryOf(epic))) {
      if (today.getUTCMonth() !== DECEMBER) {
        skipped.yearBuckets += 1;
        continue;
      }
      const bucket = yearBucketFlag(epic, mine, today);
      if (bucket) {
        raw.push(bucket);
        continue;
      }
    }
    const stale = staleFlag(epic, mine, today);
    if (stale) raw.push(stale);
  }
  const resolvedEpics = new Set(epics.filter(isResolved).map((e) => e.key ?? ''));
  for (const ticket of inputs.changelog ?? []) {
    const lost = lostFlag(ticket, resolvedEpics);
    if (lost) raw.push(lost);
  }
  const flags = raw.filter((f) => !suppressed(f, inputs.exceptions ?? []));
  skipped.exceptions = raw.length - flags.length;
  flags.sort((a, b) => a.check - b.check || a.key.localeCompare(b.key));
  const list = [...chains.values()];
  return {
    flags,
    chains: list,
    noTpmoChain: list.filter((c) => !c.initiative).map((c) => c.key),
    skipped,
  };
}

const cell = (text: string) => text.replaceAll('|', '\\|');

/** The flag table in the SKILL.md Quality rules format; Status starts as New. */
export function markdown(result: Result): string {
  const rows = result.flags.map(
    (f, i) =>
      `| ${i + 1} | ${f.check} | ${cell(`${f.key} (${f.summary})`)} | ${cell(f.wrong)} | ${cell(f.action)} | ${cell(f.owner)} | New |`
  );
  return [FLAG_COLUMNS, FLAG_RULE, ...rows].join('\n');
}

function readIssues(path: string): Issue[] {
  const data: unknown = JSON.parse(readFileSync(path, 'utf8'));
  const issues = Array.isArray(data) ? data : (data as { issues?: unknown }).issues;
  if (!Array.isArray(issues))
    throw new InputError(`${path}: expected {"issues": [...]} or an array`);
  return issues as Issue[];
}

function readExceptions(path: string): Exception[] {
  const data: unknown = JSON.parse(readFileSync(path, 'utf8'));
  if (!Array.isArray(data)) throw new InputError(`${path}: expected an array of {"key", "check"}`);
  return data as Exception[];
}

function parseArgs(argv: string[]): { inputs: Inputs; format: string } {
  const opts = new Map<string, string>();
  for (let i = 0; i < argv.length; i += 2) {
    const name = argv[i] ?? '';
    const value = argv[i + 1];
    if (!name.startsWith('--') || value === undefined) throw new InputError(USAGE);
    opts.set(name.slice(2), value);
  }
  const epics = opts.get('epics');
  if (!epics) throw new InputError(USAGE);
  const today = opts.get('today') ?? new Date().toISOString().slice(0, ISO_DATE_LENGTH);
  if (!ISO_DATE.test(today)) throw new InputError(`--today must be YYYY-MM-DD, got ${today}`);
  const format = opts.get('format') ?? 'json';
  if (format !== 'json' && format !== 'markdown')
    throw new InputError(`--format must be json or markdown`);
  const optional = (name: string) =>
    opts.has(name) ? readIssues(opts.get(name) ?? '') : undefined;
  const exceptions = opts.has('exceptions')
    ? readExceptions(opts.get('exceptions') ?? '')
    : undefined;
  const inputs: Inputs = { epics: readIssues(epics), today: new Date(`${today}T00:00:00Z`) };
  for (const [name, value] of [
    ['parents', optional('parents')],
    ['children', optional('children')],
    ['changelog', optional('changelog')],
  ] as const) {
    if (value) inputs[name] = value;
  }
  if (exceptions) inputs.exceptions = exceptions;
  return { inputs, format };
}

export function main(argv: string[]): number {
  try {
    const { inputs, format } = parseArgs(argv);
    const result = check(inputs);
    console.log(
      format === 'markdown' ? markdown(result) : JSON.stringify(result, null, JSON_INDENT)
    );
    return EXIT_OK;
  } catch (error) {
    if (
      !(error instanceof InputError) &&
      !(error instanceof SyntaxError) &&
      !(error as { code?: string }).code
    )
      throw error;
    console.error(`check_hierarchy: ${(error as Error).message}`);
    return EXIT_INPUT;
  }
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2));
