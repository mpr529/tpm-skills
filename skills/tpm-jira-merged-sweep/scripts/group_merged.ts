#!/usr/bin/env node
/**
 * Sort Jira tickets stuck in Merged into the four groups of references/merged_groups.md, so the
 * Merged-to-Done proposal (Group A) and the owner lists (Groups B, C and D) are built the same way
 * every run. SKILL.md Instructions step 3 runs it on the saved search result.
 *
 *   group_merged.ts <issues.json> [--today YYYY-MM-DD] [--min-age-days N] [--remerged KEY,KEY]
 *                   [--release-dates dates.json]
 *
 * The input is a Jira search result (`{"issues": [...]}`) or a bare array of issues, each with
 * `key` and `fields.summary`, `fields.status.name`, `fields.fixVersions` (`name`, `released`,
 * `releaseDate`, `id`), `fields.updated` and optionally `fields.assignee.displayName`. Tickets not in
 * Merged, or updated more recently than the minimum age, are skipped and counted. A ticket whose
 * `updated` is missing or not a date counts as too recent: the age guard fails closed.
 *
 * A released Fix Version only proves the ticket shipped if the ticket did not reach Merged again
 * after that release (reopened, fixed again, old Fix Version left on). The search result carries no
 * status history, so each Group A candidate gets a `remergeChecks` query, and the tickets that query
 * returns are passed back with `--remerged` and go to Group D.
 *
 * Versions Rosie creates are released in Jira with no `releaseDate`. Each such version is listed in
 * `missingReleaseDates`; the skill reads its tagged date from rmconsole and passes the dates back
 * with `--release-dates`, a JSON object from version id or name to YYYY-MM-DD. A released version
 * with no date in either place cannot be checked, so its ticket goes to Group D.
 *
 * Prints JSON: `{ groupA, groupB, groupC, groupD, remergeChecks, missingReleaseDates, skipped }`.
 * Exit codes: 0 done; 2 bad input.
 */
import { readFileSync } from 'node:fs';

const USAGE =
  'usage: node $SK/scripts/group_merged.ts <issues.json> [--today YYYY-MM-DD] [--min-age-days N] [--remerged KEY,KEY] [--release-dates dates.json]';
export const EXIT_OK = 0;
export const EXIT_INPUT = 2;
export const MERGED = 'Merged';
export const DEFAULT_MIN_AGE_DAYS = 14;
const MS_PER_DAY = 86_400_000;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_DATE_LENGTH = 10;
const JSON_INDENT = 2;
const ISSUE_KEY = /^[A-Z][A-Z0-9]+-\d+$/;

export interface FixVersion {
  id?: string;
  name?: string;
  released?: boolean;
  releaseDate?: string | null;
}

export interface Issue {
  key?: string;
  fields?: {
    summary?: string;
    status?: { name?: string };
    fixVersions?: FixVersion[];
    updated?: string;
    assignee?: { displayName?: string } | null;
  };
}

export interface Row {
  key: string;
  summary: string;
  assignee: string;
  versions: string[];
  /** Group D only: the Fix Versions that have not shipped. */
  unreleased?: string[];
  /** Group D only: why a ticket whose versions all shipped still needs the owner. */
  reason?: string;
}

export interface GroupOptions {
  minAgeDays?: number;
  /** Tickets a `remergeChecks` query returned: they reached Merged again after a release. */
  remerged?: ReadonlySet<string>;
  /** Release days for versions Jira has no `releaseDate` for, keyed by version id or name. */
  releaseDates?: ReadonlyMap<string, string>;
}

/** A released version with no Jira `releaseDate` and no entry in `releaseDates`. */
export interface MissingReleaseDate {
  id: string;
  name: string;
}

/** One query per earliest release day; it returns the tickets that reached Merged again after it. */
export interface RemergeCheck {
  releasedOn: string;
  keys: string[];
  jql: string;
}

export interface Groups {
  groupA: Row[];
  groupB: Row[];
  groupC: Row[];
  groupD: Row[];
  remergeChecks: RemergeCheck[];
  missingReleaseDates: MissingReleaseDate[];
  skipped: { notMerged: number; tooRecent: number };
}

class InputError extends Error {}

function row(issue: Issue, versions: FixVersion[]): Row {
  return {
    key: issue.key ?? '',
    summary: issue.fields?.summary ?? '',
    assignee: issue.fields?.assignee?.displayName ?? 'Unassigned',
    versions: versions.map((v) => v.name ?? ''),
  };
}

/** Days since `updated`, or NaN when it is missing or not a date. */
function ageDays(updated: string | undefined, today: Date): number {
  if (!updated) return Number.NaN;
  return (today.getTime() - new Date(updated).getTime()) / MS_PER_DAY;
}

/** A real calendar date in YYYY-MM-DD form (rejects 2026-13-45 and 2026-02-31). */
export function parseDay(value: string): Date | null {
  if (!ISO_DATE.test(value)) return null;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, ISO_DATE_LENGTH) === value
    ? d
    : null;
}

/** The version's release day: Jira's `releaseDate`, else the supplied date, else null. */
function releaseDay(v: FixVersion, releaseDates: ReadonlyMap<string, string>): string | null {
  if (v.releaseDate && parseDay(v.releaseDate)) return v.releaseDate;
  const supplied = (v.id && releaseDates.get(v.id)) || (v.name && releaseDates.get(v.name));
  return supplied && parseDay(supplied) ? supplied : null;
}

function nextDay(day: string): string {
  const d = parseDay(day);
  if (!d) throw new Error(`not a date: ${day}`);
  return new Date(d.getTime() + MS_PER_DAY).toISOString().slice(0, ISO_DATE_LENGTH);
}

/** Group A tickets keyed by their earliest release day, each with the query that finds re-merges. */
function remergeChecks(groupA: Row[], earliest: Map<string, string>): RemergeCheck[] {
  const byDay = new Map<string, string[]>();
  for (const r of groupA) {
    const day = earliest.get(r.key) ?? '';
    byDay.set(day, [...(byDay.get(day) ?? []), r.key]);
  }
  return [...byDay.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([releasedOn, keys]) => ({
      releasedOn,
      keys,
      jql: `key in (${keys.join(', ')}) AND status changed to Merged after "${nextDay(releasedOn)}"`,
    }));
}

/**
 * Group A: every Fix Version released, each with a release day, and the ticket not passed in
 * `remerged`. Group B: Fix Versions, none released. Group C: none. Group D: some released and some
 * not, or all released but unproven (no release day, or Merged again after a release), so the owner
 * confirms whether the work is done.
 */
export function group(
  issues: Issue[],
  today: Date,
  {
    minAgeDays = DEFAULT_MIN_AGE_DAYS,
    remerged = new Set<string>(),
    releaseDates = new Map<string, string>(),
  }: GroupOptions = {}
): Groups {
  const out: Groups = {
    groupA: [],
    groupB: [],
    groupC: [],
    groupD: [],
    remergeChecks: [],
    missingReleaseDates: [],
    skipped: { notMerged: 0, tooRecent: 0 },
  };
  const earliest = new Map<string, string>();
  const missing = new Map<string, MissingReleaseDate>();
  for (const issue of issues) {
    if (issue.fields?.status?.name !== MERGED) {
      out.skipped.notMerged += 1;
      continue;
    }
    const age = ageDays(issue.fields.updated, today);
    if (!(age >= minAgeDays)) {
      out.skipped.tooRecent += 1;
      continue;
    }
    const versions = issue.fields.fixVersions ?? [];
    const released = versions.filter((v) => v.released === true);
    const unreleased = versions.filter((v) => v.released !== true);
    if (versions.length === 0) out.groupC.push(row(issue, []));
    else if (released.length === 0) out.groupB.push(row(issue, versions));
    else if (unreleased.length > 0)
      out.groupD.push({ ...row(issue, versions), unreleased: unreleased.map((v) => v.name ?? '') });
    else {
      const days = released.map((v) => releaseDay(v, releaseDates));
      const key = issue.key ?? '';
      if (days.some((d) => d === null)) {
        for (const v of released.filter((_, i) => days[i] === null)) {
          const id = v.id ?? '';
          const name = v.name ?? '';
          missing.set(id || name, { id, name });
        }
        out.groupD.push({
          ...row(issue, released),
          reason: 'a released Fix Version has no release date in Jira or in the supplied dates',
        });
      } else if (remerged.has(key))
        out.groupD.push({
          ...row(issue, released),
          reason: 'moved to Merged again after a release',
        });
      else {
        out.groupA.push(row(issue, released));
        earliest.set(key, (days as string[]).sort()[0] ?? '');
      }
    }
  }
  out.remergeChecks = remergeChecks(out.groupA, earliest);
  out.missingReleaseDates = [...missing.values()].sort((a, b) => a.name.localeCompare(b.name));
  return out;
}

function isIssue(value: unknown): value is Issue {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function issuesFrom(data: unknown): Issue[] {
  const issues: unknown =
    data !== null && typeof data === 'object' && 'issues' in data ? data.issues : data;
  if (!Array.isArray(issues))
    throw new InputError('input is neither a Jira search result nor an array of issues');
  const bad = issues.findIndex((i) => !isIssue(i));
  if (bad !== -1) throw new InputError(`issues[${bad}] is not an object`);
  return issues.filter(isIssue);
}

interface Args {
  input: string;
  today: Date;
  minAgeDays: number;
  remerged: Set<string>;
  releaseDates: string | null;
}

/** `{ "<version id or name>": "YYYY-MM-DD" }`; throws InputError on any other shape. */
export function parseReleaseDates(data: unknown): Map<string, string> {
  if (data === null || typeof data !== 'object' || Array.isArray(data))
    throw new InputError('release dates must be a JSON object of version id or name to YYYY-MM-DD');
  const out = new Map<string, string>();
  for (const [k, v] of Object.entries(data)) {
    if (k.trim() === '' || typeof v !== 'string' || !parseDay(v))
      throw new InputError(`release date for "${k}" is not YYYY-MM-DD`);
    out.set(k, v);
  }
  return out;
}

function readJson(path: string): unknown {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    throw new InputError(`cannot read JSON from ${path}`);
  }
}

function parseKeys(value: string): Set<string> | null {
  const keys = value.split(',').map((k) => k.trim());
  return keys.every((k) => ISSUE_KEY.test(k)) ? new Set(keys) : null;
}

export function parseArgs(argv: string[]): Args {
  const [input, ...rest] = argv;
  if (input === undefined || input.startsWith('--')) throw new InputError(USAGE);
  let today = new Date();
  let minAgeDays = DEFAULT_MIN_AGE_DAYS;
  let remerged = new Set<string>();
  let releaseDates: string | null = null;
  for (let i = 0; i < rest.length; i += 2) {
    const flag = rest[i];
    const value = rest[i + 1];
    if (value === undefined) throw new InputError(USAGE);
    const day = flag === '--today' ? parseDay(value) : null;
    const keys = flag === '--remerged' ? parseKeys(value) : null;
    if (day) today = day;
    else if (keys) remerged = keys;
    else if (flag === '--release-dates' && !value.startsWith('--')) releaseDates = value;
    else if (flag === '--min-age-days' && /^\d+$/.test(value)) minAgeDays = Number(value);
    else throw new InputError(USAGE);
  }
  return { input, today, minAgeDays, remerged, releaseDates };
}

export function main(argv: string[]): number {
  try {
    const args = parseArgs(argv);
    const issues = issuesFrom(readJson(args.input));
    const releaseDates = args.releaseDates
      ? parseReleaseDates(readJson(args.releaseDates))
      : new Map<string, string>();
    const { today, minAgeDays, remerged } = args;
    console.log(
      JSON.stringify(
        group(issues, today, { minAgeDays, remerged, releaseDates }),
        null,
        JSON_INDENT
      )
    );
    return EXIT_OK;
  } catch (error) {
    if (error instanceof InputError) {
      console.error(`group_merged: ${error.message}`);
      return EXIT_INPUT;
    }
    throw error;
  }
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2));
