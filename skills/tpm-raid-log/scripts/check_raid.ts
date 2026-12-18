#!/usr/bin/env node
/**
 * Mechanical checks over a RAID log saved as JSON in the shape of references/raid_references.md
 * (JSON log for check_raid.ts), for Task 2 triage, the Task 1 self-check and the Task 5 counts.
 *
 *   check_raid.ts --log raid.json --today YYYY-MM-DD [--out report.json]
 *
 * Writes {"today", "counts", "findings": [{"id", "check", "field"?, "detail"}]} to --out or stdout.
 * Checks: missing_owner, missing_date, tbd, bad_value, priority_mismatch, p1_unflagged, stale,
 * assumption_overdue. Judgment calls (a team name as owner, a vague mitigation, a risk that has
 * already happened) stay with the agent.
 *
 * Exit codes: 0 report written (findings or not), 2 bad input.
 */
import { readFileSync, writeFileSync } from 'node:fs';

const USAGE =
  'usage: node scripts/check_raid.ts --log <raid.json> --today <YYYY-MM-DD> [--out <report.json>]';
const EXIT_INPUT = 2;
export const STALE_DAYS = 14;
const MS_PER_DAY = 86_400_000;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const TBD = /\bTBD\b/i;
const LEVELS = ['Low', 'Medium', 'High'] as const;

/** Probability -> Impact -> priority; the Risk Priority Matrix in references/raid_references.md. */
export const PRIORITY_MATRIX: Record<string, Record<string, string>> = {
  High: { Low: 'P2', Medium: 'P2', High: 'P1' },
  Medium: { Low: 'P3', Medium: 'P2', High: 'P2' },
  Low: { Low: 'P3', Medium: 'P3', High: 'P2' },
};

const CATEGORIES = new Set([
  'Schedule',
  'Scope',
  'Resource',
  'Technical',
  'Dependency',
  'Compliance',
]);
const PRIORITIES = new Set(['P1', 'P2', 'P3']);
const CLOSED_STATUSES = new Set(['Resolved', 'Accepted']);
const LEVEL_VALUES = new Set<string>(LEVELS);
const RISK_STATUSES = new Set(['Open', 'In progress', 'Resolved', 'Accepted']);
const ASSUMPTION_STATUSES = new Set(['Unvalidated', 'Confirmed', 'Invalidated']);

type Dict = Record<string, unknown>;
const isDict = (v: unknown): v is Dict => !!v && typeof v === 'object' && !Array.isArray(v);

export interface Finding {
  id: string;
  check: string;
  field?: string;
  detail: string;
}

class InputError extends Error {}

const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const blank = (v: unknown): boolean => text(v) === '' && !(Array.isArray(v) && v.length);

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / MS_PER_DAY);
}

function validDate(v: string): boolean {
  return ISO_DATE.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));
}

/** The matrix priority for a probability and impact, or undefined when either is not Low/Medium/High. */
export function derivedPriority(probability: unknown, impact: unknown): string | undefined {
  return PRIORITY_MATRIX[text(probability)]?.[text(impact)];
}

function tbdFields(entry: Dict, id: string, out: Finding[]): void {
  for (const [field, value] of Object.entries(entry)) {
    const values = Array.isArray(value) ? value : [value];
    if (values.some((v) => TBD.test(text(v))))
      out.push({ id, check: 'tbd', field, detail: `${field} is "TBD"; give a concrete value` });
  }
}

function dateField({
  entry,
  id,
  field,
  required,
  out,
}: {
  entry: Dict;
  id: string;
  field: string;
  required: boolean;
  out: Finding[];
}): string | undefined {
  const value = text(entry[field]);
  if (!value) {
    if (required) out.push({ id, check: 'missing_date', field, detail: `no ${field}` });
    return undefined;
  }
  if (TBD.test(value)) return undefined;
  if (!validDate(value)) {
    out.push({
      id,
      check: 'bad_value',
      field,
      detail: `${field} "${value}" is not a YYYY-MM-DD date`,
    });
    return undefined;
  }
  return value;
}

function ownerField({
  entry,
  id,
  field,
  out,
}: {
  entry: Dict;
  id: string;
  field: string;
  out: Finding[];
}): void {
  if (blank(entry[field]))
    out.push({ id, check: 'missing_owner', field, detail: `no ${field}; name an individual` });
}

function staleCheck({
  entry,
  id,
  today,
  out,
}: {
  entry: Dict;
  id: string;
  today: string;
  out: Finding[];
}): void {
  const updated = dateField({ entry, id, field: 'last_updated', required: true, out });
  if (updated && daysBetween(updated, today) >= STALE_DAYS)
    out.push({
      id,
      check: 'stale',
      field: 'last_updated',
      detail: `open and not updated for ${daysBetween(updated, today)} days (since ${updated})`,
    });
}

function checkRiskOrIssue({
  entry,
  kind,
  today,
  out,
}: {
  entry: Dict;
  kind: 'risk' | 'issue';
  today: string;
  out: Finding[];
}): string | undefined {
  const id = text(entry['id']) || `(unnamed ${kind})`;
  const status = text(entry['status']);
  if (!RISK_STATUSES.has(status))
    out.push({
      id,
      check: 'bad_value',
      field: 'status',
      detail: `status "${status}" is not Open, In progress, Resolved or Accepted`,
    });
  const open = !CLOSED_STATUSES.has(status);
  ownerField({ entry, id, field: 'owner', out });
  if (open) dateField({ entry, id, field: 'target_date', required: true, out });
  if (!CATEGORIES.has(text(entry['category'])))
    out.push({
      id,
      check: 'bad_value',
      field: 'category',
      detail: `category "${text(entry['category'])}" must be ${[...CATEGORIES].join(', ')}`,
    });
  let priority = text(entry['priority']);
  if (kind === 'risk') {
    const derived = derivedPriority(entry['probability'], entry['impact']);
    if (!derived) {
      out.push({
        id,
        check: 'bad_value',
        field: 'probability',
        detail: `probability "${text(entry['probability'])}" and impact "${text(entry['impact'])}" must each be ${LEVELS.join(', ')}`,
      });
    } else if (derived !== priority) {
      out.push({
        id,
        check: 'priority_mismatch',
        field: 'priority',
        detail: `${text(entry['probability'])} probability x ${text(entry['impact'])} impact is ${derived}, not ${priority || 'blank'}`,
      });
      priority = derived;
    }
  } else {
    if (!LEVEL_VALUES.has(text(entry['impact'])))
      out.push({
        id,
        check: 'bad_value',
        field: 'impact',
        detail: `impact "${text(entry['impact'])}" must be ${LEVELS.join(', ')}`,
      });
    if (!PRIORITIES.has(priority))
      out.push({
        id,
        check: 'bad_value',
        field: 'priority',
        detail: `priority "${priority}" must be P1, P2 or P3`,
      });
  }
  const plan = kind === 'risk' ? 'mitigation' : 'resolution';
  const noPlan = blank(entry[plan]) || TBD.test(text(entry[plan]));
  if (open && priority === 'P1' && noPlan && text(entry['escalation']) !== 'Yes')
    out.push({
      id,
      check: 'p1_unflagged',
      field: 'escalation',
      detail: `P1 with no ${plan} plan must have escalation Yes`,
    });
  if (open) staleCheck({ entry, id, today, out });
  tbdFields(entry, id, out);
  return open ? priority : undefined;
}

function checkAssumption(entry: Dict, today: string, out: Finding[]): string {
  const id = text(entry['id']) || '(unnamed assumption)';
  const status = text(entry['status']);
  if (!ASSUMPTION_STATUSES.has(status))
    out.push({
      id,
      check: 'bad_value',
      field: 'status',
      detail: `status "${status}" is not Unvalidated, Confirmed or Invalidated`,
    });
  ownerField({ entry, id, field: 'owner', out });
  const open = status === 'Unvalidated';
  const due = dateField({ entry, id, field: 'validation_date', required: open, out });
  if (open && due && due < today)
    out.push({
      id,
      check: 'assumption_overdue',
      field: 'validation_date',
      detail: `still Unvalidated ${daysBetween(due, today)} days after its validation date ${due}`,
    });
  if (open && text(entry['last_updated'])) staleCheck({ entry, id, today, out });
  tbdFields(entry, id, out);
  return status;
}

function checkDecision(entry: Dict, out: Finding[]): void {
  const id = text(entry['id']) || '(unnamed decision)';
  ownerField({ entry, id, field: 'made_by', out });
  dateField({ entry, id, field: 'date', required: true, out });
  tbdFields(entry, id, out);
}

function list(log: Dict, key: string): Dict[] {
  const value = log[key] ?? [];
  if (!Array.isArray(value) || !value.every(isDict))
    throw new InputError(`"${key}" must be a list of objects`);
  return value;
}

export function checkRaid(log: unknown, today: string): Dict & { findings: Finding[] } {
  if (!isDict(log)) throw new InputError('the log is not a JSON object');
  if (!validDate(today)) throw new InputError(`--today "${today}" is not a YYYY-MM-DD date`);
  const findings: Finding[] = [];
  const risks = list(log, 'risks');
  const issues = list(log, 'issues');
  const assumptions = list(log, 'assumptions');
  const decisions = list(log, 'decisions');
  const byPriority: Record<string, number> = { P1: 0, P2: 0, P3: 0 };
  let openRisks = 0;
  for (const r of risks) {
    const p = checkRiskOrIssue({ entry: r, kind: 'risk', today, out: findings });
    if (p === undefined) continue;
    openRisks += 1;
    if (p in byPriority) byPriority[p] = (byPriority[p] ?? 0) + 1;
  }
  const openIssues = issues.filter(
    (i) => checkRiskOrIssue({ entry: i, kind: 'issue', today, out: findings }) !== undefined
  ).length;
  const statuses = assumptions.map((a) => checkAssumption(a, today, findings));
  for (const d of decisions) checkDecision(d, findings);
  const riskIds = new Set(risks.map((r) => text(r['id'])).filter(Boolean));
  const materialized = issues.filter((i) => riskIds.has(text(i['from_risk']))).length;
  const count = (s: string): number => statuses.filter((x) => x === s).length;
  return {
    today,
    counts: {
      risks: { logged: risks.length, open: openRisks, open_by_priority: byPriority },
      issues: { logged: issues.length, open: openIssues, from_risks: materialized },
      assumptions: {
        logged: assumptions.length,
        unvalidated: count('Unvalidated'),
        confirmed: count('Confirmed'),
        invalidated: count('Invalidated'),
      },
      decisions: { logged: decisions.length },
      escalated: [...risks, ...issues].filter((e) => text(e['escalation']) === 'Yes').length,
    },
    findings,
  };
}

function parseFlags(argv: string[]): Record<string, string> {
  const flags: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] ?? '';
    if (!['--log', '--today', '--out'].includes(a)) throw new InputError(`unknown argument ${a}`);
    flags[a] = argv[++i] ?? '';
  }
  if (!flags['--log'] || !flags['--today']) throw new InputError('--log and --today are required');
  return flags;
}

export function main(argv: string[]): number {
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log(USAGE);
    return 0;
  }
  try {
    const flags = parseFlags(argv);
    const path = flags['--log'] ?? '';
    let log: unknown;
    try {
      log = JSON.parse(readFileSync(path, 'utf8')) as unknown;
    } catch (e) {
      throw new InputError(
        `cannot read the log ${path}: ${e instanceof Error ? e.message : String(e)}`
      );
    }
    const report = checkRaid(log, flags['--today'] ?? '');
    const json = `${JSON.stringify(report, null, 1)}\n`;
    if (flags['--out']) writeFileSync(flags['--out'], json);
    else process.stdout.write(json);
    console.error(`check_raid: ${report.findings.length} findings`);
    return 0;
  } catch (e) {
    if (e instanceof InputError) {
      console.error(`check_raid: ${e.message}\n${USAGE}`);
      return EXIT_INPUT;
    }
    throw e;
  }
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2));
