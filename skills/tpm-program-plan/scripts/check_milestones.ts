#!/usr/bin/env node
/**
 * Check the §6 milestone table and the §6a Monday CSV of a program plan before the plan is shown
 * (references/plan_checks.md). Quality rules 4 and 8 feed a Monday import, so every problem here
 * would break or corrupt that import.
 *
 *   check_milestones.ts [--plan plan.md] [--csv milestones.csv]
 *
 * With --plan, reads the §6 table (the first Markdown table whose header has M-ID, Milestone and
 * Depends on columns) and, when --csv is not given, the first fenced block in the plan whose first
 * line starts with `Name,`. With --csv, reads that file as the §6a CSV. When both a table and a
 * CSV are found, the CSV must carry one row per §6 milestone with the same values.
 *
 * Prints one line per problem, then a summary line. Exit codes: 0 clean, 1 problems found,
 * 2 bad input (no file, no table and no CSV).
 */
import { readFileSync } from 'node:fs';

const USAGE = 'usage: node scripts/check_milestones.ts [--plan <plan.md>] [--csv <milestones.csv>]';
const EXIT_PROBLEMS = 1;
const EXIT_INPUT = 2;
export const CSV_HEADER = [
  'Name',
  'M-ID',
  'Target date',
  'Owner email',
  'Success criteria',
  'Depends on',
  'Critical path',
  'Status',
];
export const STATUS_LABELS = ['Not started', 'On track', 'At risk', 'Done', 'Missed'];
const M_ID = /^M(\d{2,})$/;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const NO_DEPENDENCY = new Set(['', '—', '–', '-', 'none', 'None']);
const TBD = /^\[?TBD\b/i;
const MIN_PLAN_COLUMNS = ['M-ID', 'Milestone', 'Depends on'];

export interface Milestone {
  where: string;
  id: string;
  name: string;
  date: string;
  depends: string[];
  dependsRaw: string;
  critical: string;
  status?: string;
}

export interface Problem {
  where: string;
  detail: string;
}

class InputError extends Error {}

function cells(line: string): string[] {
  const inner = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return inner.split('|').map((c) => c.trim());
}

function plain(cell: string): string {
  return cell.replace(/\*\*|__|`/g, '').trim();
}

function isRule(line: string): boolean {
  return /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/.test(line);
}

function columnIndex(header: string[], name: string): number {
  return header.findIndex((h) => h.toLowerCase().startsWith(name.toLowerCase()));
}

function splitDepends(raw: string): string[] {
  const text = plain(raw);
  if (NO_DEPENDENCY.has(text)) return [];
  return text
    .split(/[,;]/)
    .map((d) => d.trim())
    .filter((d) => d !== '');
}

/** The §6 milestone table of a plan, or undefined when the plan has none. */
export function planMilestones(markdown: string): Milestone[] | undefined {
  const lines = markdown.split(/\r?\n/);
  for (let i = 0; i + 1 < lines.length; i++) {
    const line = lines[i] ?? '';
    if (!line.trim().startsWith('|') || !isRule(lines[i + 1] ?? '')) continue;
    const header = cells(line).map(plain);
    if (MIN_PLAN_COLUMNS.some((name) => columnIndex(header, name) < 0)) continue;
    const at = {
      id: columnIndex(header, 'M-ID'),
      name: header.findIndex((h) => h.toLowerCase() === 'milestone'),
      date: columnIndex(header, 'Target date'),
      depends: columnIndex(header, 'Depends on'),
      critical: columnIndex(header, 'Critical path'),
    };
    const rows: Milestone[] = [];
    for (let j = i + 2; j < lines.length && (lines[j] ?? '').trim().startsWith('|'); j++) {
      const row = cells(lines[j] ?? '');
      const get = (index: number): string => (index < 0 ? '' : plain(row[index] ?? ''));
      const dependsRaw = at.depends < 0 ? '' : (row[at.depends] ?? '');
      rows.push({
        where: `§6 line ${j + 1}`,
        id: get(at.id),
        name: get(at.name),
        date: get(at.date),
        depends: splitDepends(dependsRaw),
        dependsRaw: plain(dependsRaw),
        critical: get(at.critical),
      });
    }
    return rows;
  }
  return undefined;
}

/** The first fenced block of a plan whose first line starts with `Name,`. */
export function planCsv(markdown: string): string | undefined {
  const blocks = markdown.matchAll(/^(\s*)(```|~~~)[^\n]*\n(?<body>[\s\S]*?)^\1\2\s*$/gm);
  for (const block of blocks) {
    const body = block.groups?.['body'] ?? '';
    if (body.trimStart().startsWith('Name,')) return body.trimStart();
  }
  return undefined;
}

/**
 * Rows of RFC 4180 CSV. A quote opens a field only at its start, `""` inside quotes is one quote;
 * a stray quote or an unclosed field is a quoting problem, reported with its line.
 */
export function parseCsv(text: string): { rows: string[][]; problems: Problem[] } {
  const rows: string[][] = [];
  const problems: Problem[] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  let wasQuoted = false;
  let line = 1;
  const endField = (): void => {
    row.push(field);
    field = '';
    wasQuoted = false;
  };
  for (let i = 0; i < text.length; i++) {
    const char = text[i] ?? '';
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (char === '"') {
        quoted = false;
        wasQuoted = true;
      } else {
        if (char === '\n') line++;
        field += char;
      }
      continue;
    }
    if (char === '"' && field === '' && !wasQuoted) {
      quoted = true;
    } else if (char === '"') {
      problems.push({
        where: `CSV line ${line}`,
        detail:
          'a double quote inside a field that is not quoted, or an undoubled quote; wrap the field in double quotes and double any quote inside it',
      });
    } else if (char === ',') {
      endField();
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i++;
      endField();
      if (row.some((c) => c !== '') || row.length > 1) rows.push(row);
      row = [];
      line++;
    } else if (wasQuoted) {
      problems.push({
        where: `CSV line ${line}`,
        detail: 'text after the closing quote of a field',
      });
      wasQuoted = false;
      field += char;
    } else {
      field += char;
    }
  }
  if (quoted)
    problems.push({ where: `CSV line ${line}`, detail: 'a quoted field is never closed' });
  if (field !== '' || row.length) {
    endField();
    rows.push(row);
  }
  return { rows, problems };
}

function realDate(text: string): boolean {
  const m = text.match(ISO_DATE);
  if (!m) return false;
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(text);
}

export function csvMilestones(text: string): { rows: Milestone[]; problems: Problem[] } {
  const { rows, problems } = parseCsv(text);
  const header = rows[0];
  if (!header || header.join(',') !== CSV_HEADER.join(',')) {
    problems.push({
      where: 'CSV header',
      detail: `header must be exactly ${CSV_HEADER.join(',')}`,
    });
    return { rows: [], problems };
  }
  const out: Milestone[] = [];
  for (const [offset, row] of rows.slice(1).entries()) {
    const where = `CSV row ${offset + 1}`;
    if (row.length !== CSV_HEADER.length) {
      problems.push({
        where,
        detail: `${row.length} fields, expected ${CSV_HEADER.length}; a field with a comma must be in double quotes`,
      });
      continue;
    }
    const [name, id, date, , , depends, critical, status] = row.map((c) => c.trim());
    if (!name) problems.push({ where, detail: 'empty Name' });
    if (date && !realDate(date))
      problems.push({
        where,
        detail: `Target date ${JSON.stringify(date)} is not a YYYY-MM-DD date; leave it empty when TBD`,
      });
    if (depends && NO_DEPENDENCY.has(depends))
      problems.push({
        where,
        detail: `Depends on ${JSON.stringify(depends)}: leave it empty when there is no dependency`,
      });
    if (!STATUS_LABELS.includes(status ?? ''))
      problems.push({
        where,
        detail: `Status ${JSON.stringify(status)} is not one of ${STATUS_LABELS.join(', ')}`,
      });
    out.push({
      where,
      id: id ?? '',
      name: name ?? '',
      date: date ?? '',
      depends: splitDepends(depends ?? ''),
      dependsRaw: depends ?? '',
      critical: critical ?? '',
      status,
    });
  }
  return { rows: out, problems };
}

function idNumber(id: string): number {
  return Number(id.match(M_ID)?.[1] ?? Number.NaN);
}

function findCycle(byId: Map<string, Milestone>): string[] | undefined {
  const state = new Map<string, 'open' | 'done'>();
  const stack: string[] = [];
  const visit = (id: string): string[] | undefined => {
    if (state.get(id) === 'done') return undefined;
    if (state.get(id) === 'open') return [...stack.slice(stack.indexOf(id)), id];
    state.set(id, 'open');
    stack.push(id);
    for (const dep of byId.get(id)?.depends ?? []) {
      const cycle = byId.has(dep) ? visit(dep) : undefined;
      if (cycle) return cycle;
    }
    stack.pop();
    state.set(id, 'done');
    return undefined;
  };
  for (const id of byId.keys()) {
    const cycle = visit(id);
    if (cycle) return cycle;
  }
  return undefined;
}

/** Rules that hold for the §6 table and for the CSV alike. */
export function milestoneProblems(rows: Milestone[], label: string): Problem[] {
  const problems: Problem[] = [];
  const byId = new Map<string, Milestone>();
  let previous = -1;
  let latest: { id: string; date: string } | undefined;
  for (const m of rows) {
    if (!M_ID.test(m.id)) {
      problems.push({ where: m.where, detail: `M-ID ${JSON.stringify(m.id)} is not M01, M02, …` });
      continue;
    }
    if (byId.has(m.id)) problems.push({ where: m.where, detail: `M-ID ${m.id} is used twice` });
    else {
      byId.set(m.id, m);
      if (idNumber(m.id) <= previous)
        problems.push({
          where: m.where,
          detail: `${m.id} is out of order; list M-IDs in ascending order`,
        });
    }
    previous = Math.max(previous, idNumber(m.id));
    if (realDate(m.date)) {
      if (latest && m.date < latest.date)
        problems.push({
          where: m.where,
          detail: `${m.id} (${m.date}) is dated before ${latest.id} (${latest.date}), which is listed above it; list milestones in ascending date order`,
        });
      else latest = { id: m.id, date: m.date };
    }
    if (!m.name) problems.push({ where: m.where, detail: `${m.id} has no milestone name` });
    if (m.critical !== 'Y' && m.critical !== 'N')
      problems.push({
        where: m.where,
        detail: `${m.id} Critical path ${JSON.stringify(m.critical)} must be Y or N`,
      });
    if (m.date && !realDate(m.date) && !TBD.test(m.date))
      problems.push({
        where: m.where,
        detail: `${m.id} Target date ${JSON.stringify(m.date)} is not a YYYY-MM-DD date or TBD`,
      });
  }
  for (const m of byId.values()) {
    for (const dep of m.depends) {
      const target = byId.get(dep);
      if (dep === m.id) problems.push({ where: m.where, detail: `${m.id} depends on itself` });
      else if (!target)
        problems.push({
          where: m.where,
          detail: `${m.id} depends on ${JSON.stringify(dep)}, which is not an M-ID in ${label}`,
        });
      else if (realDate(m.date) && realDate(target.date) && m.date < target.date)
        problems.push({
          where: m.where,
          detail: `${m.id} (${m.date}) is dated before ${dep} (${target.date}), which it depends on`,
        });
    }
  }
  const cycle = findCycle(byId);
  if (cycle) problems.push({ where: label, detail: `dependency cycle ${cycle.join(' → ')}` });
  return problems;
}

/** The CSV must carry one row per §6 milestone, in the same order, with the same values. */
export function crossProblems(plan: Milestone[], csv: Milestone[]): Problem[] {
  const problems: Problem[] = [];
  if (plan.length !== csv.length)
    problems.push({
      where: 'CSV',
      detail: `${csv.length} data rows for ${plan.length} milestones in §6; write one row per milestone`,
    });
  const csvById = new Map(csv.map((m) => [m.id, m]));
  for (const m of plan) {
    const row = csvById.get(m.id);
    if (!row) {
      problems.push({ where: 'CSV', detail: `${m.id} from §6 has no CSV row` });
      continue;
    }
    const planDate = TBD.test(m.date) ? '' : m.date;
    const pairs: [string, string, string][] = [
      ['Name', m.name, row.name],
      ['Target date', planDate, row.date],
      ['Depends on', m.depends.join(','), row.depends.join(',')],
      ['Critical path', m.critical, row.critical],
    ];
    for (const [field, want, got] of pairs) {
      if (want !== got)
        problems.push({
          where: row.where,
          detail: `${m.id} ${field} is ${JSON.stringify(got)} in the CSV and ${JSON.stringify(want)} in §6`,
        });
    }
  }
  const planIds = new Set(plan.map((m) => m.id));
  for (const row of csv) {
    if (!planIds.has(row.id))
      problems.push({ where: row.where, detail: `${row.id} is not a milestone in §6` });
  }
  return problems;
}

function readText(path: string): string {
  try {
    return readFileSync(path, 'utf8');
  } catch (e) {
    throw new InputError(`cannot read ${path}: ${e instanceof Error ? e.message : String(e)}`);
  }
}

export function check(input: { plan?: string; csv?: string }): {
  problems: Problem[];
  milestones: number;
  csvRows: number;
} {
  const table = input.plan === undefined ? undefined : planMilestones(input.plan);
  const csvText = input.csv ?? (input.plan === undefined ? undefined : planCsv(input.plan));
  if (!table && csvText === undefined) {
    throw new InputError(
      'found no §6 milestone table (M-ID, Milestone, Depends on columns) and no §6a CSV'
    );
  }
  const problems: Problem[] = [];
  if (table) problems.push(...milestoneProblems(table, '§6'));
  let csvRows = 0;
  if (csvText !== undefined) {
    const parsed = csvMilestones(csvText);
    csvRows = parsed.rows.length;
    problems.push(...parsed.problems, ...milestoneProblems(parsed.rows, 'the CSV'));
    if (table) problems.push(...crossProblems(table, parsed.rows));
  }
  return { problems, milestones: table?.length ?? 0, csvRows };
}

export function main(argv: string[]): number {
  const flags: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] ?? '';
    if (a === '--help' || a === '-h') {
      console.log(USAGE);
      return 0;
    }
    if (a !== '--plan' && a !== '--csv') {
      console.error(`check_milestones: unknown argument ${a}\n${USAGE}`);
      return EXIT_INPUT;
    }
    flags[a] = argv[++i] ?? '';
  }
  if (!flags['--plan'] && !flags['--csv']) {
    console.error(USAGE);
    return EXIT_INPUT;
  }
  try {
    const result = check({
      plan: flags['--plan'] ? readText(flags['--plan']) : undefined,
      csv: flags['--csv'] ? readText(flags['--csv']) : undefined,
    });
    for (const p of result.problems) console.log(`check_milestones: ${p.where}: ${p.detail}`);
    const summary = `${result.milestones} milestones in §6, ${result.csvRows} CSV rows`;
    if (result.problems.length) {
      console.log(`check_milestones: ${result.problems.length} problems (${summary})`);
      return EXIT_PROBLEMS;
    }
    console.log(`check_milestones: OK (${summary})`);
    return 0;
  } catch (e) {
    if (e instanceof InputError) {
      console.error(`check_milestones: ${e.message}`);
      return EXIT_INPUT;
    }
    throw e;
  }
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2));
