#!/usr/bin/env node
/**
 * Choose which skill the scheduled verify-maintain run maintains.
 *
 *   node automations/verify-maintain/pick.ts [--date YYYY-MM-DD] [--skip tpm-a,tpm-b]
 *     [--open-branches-file <path>] [--target tpm-a]
 *
 * The skills are the `skills/*` folders that have a SKILL.md, sorted by name. A run takes the one
 * at (weekdays since 1970-01-01 UTC) modulo the count, so consecutive Monday to Friday runs walk
 * the whole list and every skill comes round again after one run per skill, with no state to keep.
 * A Saturday or Sunday run takes the next Monday's skill. Without `--date`, the day is today's
 * date in America/Chicago (the team's calendar), not UTC, so a Friday evening run is still Friday.
 * `--skip` names skills that already have an open upkeep PR, and `--open-branches-file` derives that
 * list from a file of branch names, one per line (`cursor/test-upkeep-<skill>-<YYYYMMDD>`): the pick
 * moves on to the next skill so open PRs do not pile up on one. `--target` overrides the rotation
 * for a manual run. Prints one JSON line, and exits 1 when nothing can be picked.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const DAY_MS = 24 * 60 * 60 * 1000;
const ROTATION_TIME_ZONE = 'America/Chicago';
const OPEN_BRANCH = /^cursor\/test-upkeep-([a-z0-9-]+)-\d{8}$/;

/** The calendar date (YYYY-MM-DD) in the rotation's time zone. */
export function rotationDate(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: ROTATION_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/** Every skill folder that has a SKILL.md, sorted by name. */
export function listSkills(root: string): string[] {
  const dir = join(root, 'skills');
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(dir, entry.name, 'SKILL.md')))
    .map((entry) => entry.name)
    .sort();
}

/**
 * Monday to Friday days since 1970-01-01 for a `YYYY-MM-DD` UTC date. 1970-01-01 was a Thursday,
 * so `days + 3` counts from a Monday. Saturday and Sunday share the next Monday's number.
 */
export function weekdayOrdinal(date: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new Error(`--date must be YYYY-MM-DD, got "${date}"`);
  }
  const ms = Date.parse(`${date}T00:00:00Z`);
  if (Number.isNaN(ms)) throw new Error(`--date is not a real date: "${date}"`);
  const days = Math.floor(ms / DAY_MS) + 3;
  return Math.floor(days / 7) * 5 + Math.min(days % 7, 5);
}

/** The skills that already have an open upkeep branch, from branch names. */
export function skippedByBranches(skills: string[], branches: string[]): string[] {
  const open = new Set(branches.map((branch) => branch.match(OPEN_BRANCH)?.[1]));
  return skills.filter((skill) => open.has(skill));
}

export interface Pick {
  skill: string;
  index: number;
  count: number;
  reason: 'target' | 'rotation';
  skipped: string[];
}

export interface PickOptions {
  date: string;
  skip?: string[];
  target?: string | undefined;
}

export function pickSkill(skills: string[], { date, skip = [], target }: PickOptions): Pick {
  if (skills.length === 0) throw new Error('No skills under skills/.');
  if (target) {
    if (!skills.includes(target)) {
      throw new Error(`--target ${target} is not one of: ${skills.join(', ')}`);
    }
    return {
      skill: target,
      index: skills.indexOf(target),
      count: skills.length,
      reason: 'target',
      skipped: [],
    };
  }
  const skipSet = new Set(skip);
  const skipped: string[] = [];
  const start = weekdayOrdinal(date) % skills.length;
  for (let step = 0; step < skills.length; step += 1) {
    const index = (start + step) % skills.length;
    const skill = skills[index];
    if (skill === undefined) continue;
    if (skipSet.has(skill)) {
      skipped.push(skill);
      continue;
    }
    return { skill, index, count: skills.length, reason: 'rotation', skipped };
  }
  throw new Error(`Every skill already has an open upkeep PR: ${[...skipSet].join(', ')}`);
}

function flag(argv: string[], name: string): string | undefined {
  const at = argv.indexOf(name);
  return at >= 0 ? argv[at + 1] : undefined;
}

function list(argv: string[], name: string): string[] {
  return (flag(argv, name) ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

/**
 * Branch names come from open pull requests, which anyone with push access can name, so nothing
 * outside the upkeep-branch shape is accepted or echoed back raw.
 */
export function readOpenBranches(path: string): string[] {
  const names = readFileSync(path, 'utf8')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  for (const name of names) {
    if (!OPEN_BRANCH.test(name)) {
      throw new Error(
        `${path} has a branch name that is not a cursor/test-upkeep-* name: ${JSON.stringify(name.slice(0, 80))}`
      );
    }
  }
  return names;
}

export function main(argv: string[], root: string, now: Date = new Date()): string {
  const skills = listSkills(root);
  const branchesFile = flag(argv, '--open-branches-file');
  const pick = pickSkill(skills, {
    date: flag(argv, '--date') ?? rotationDate(now),
    skip: [
      ...list(argv, '--skip'),
      ...skippedByBranches(skills, branchesFile ? readOpenBranches(branchesFile) : []),
    ],
    target: flag(argv, '--target'),
  });
  return `${JSON.stringify(pick)}\n`;
}

if (import.meta.main) {
  try {
    process.stdout.write(main(process.argv.slice(2), join(import.meta.dirname, '..', '..')));
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}
