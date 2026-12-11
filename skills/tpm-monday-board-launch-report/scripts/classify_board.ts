#!/usr/bin/env node
/**
 * Classify the saved pages of a Monday launch board into the per-assignee report (Steps 4-5 of
 * SKILL.md; rules in references/classification.md).
 *
 *   classify_board.ts --info board_info.json --pages <dir> --today YYYY-MM-DD
 *     --parent-status <col> --parent-owner <col> [--parent-timeline <col>]
 *     --parent-active <label>... --parent-terminal <label>...
 *     [--sub-status <col> --sub-owner <col> [--sub-timeline <col>] [--sub-date <col>]
 *      --sub-active <label>... --sub-terminal <label>...]
 *     [--only in-progress|past-due|upcoming] [--note <text>]... [--board-name <name>]
 *     [--board-url <url>] --out report.md
 *
 * Column ids and status labels come from the saved get_board_info result and are passed in; each
 * one must appear in that file, so an invented id or label fails before anything is classified.
 * Every *.json file in --pages is one saved get_board_items_page result, read in name order.
 *
 * Exit codes: 2 bad input.
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const USAGE =
  'usage: node scripts/classify_board.ts --info <board_info.json> --pages <dir> --today <YYYY-MM-DD> --parent-status <col> --parent-owner <col> [--parent-timeline <col>] --parent-active <label>... --parent-terminal <label>... [--sub-status <col> --sub-owner <col> [--sub-timeline <col>] [--sub-date <col>] --sub-active <label>... --sub-terminal <label>...] [--only in-progress|past-due|upcoming] [--note <text>]... [--board-name <name>] [--board-url <url>] --out <report.md>';
const EXIT_INPUT = 2;
const ISO_DATE = /\d{4}-\d{2}-\d{2}/g;
const ISO_DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const DAYS_PER_WEEK = 7;
const MS_PER_DAY = 86_400_000;
const ISO_DATE_LENGTH = 10;
const INTRO = (board: string): string =>
  `HI! This is a list of your items from the **${board}** Monday Board. Please follow these links and provide updates for each item. Thank you!`;
const UNASSIGNED = 'Unassigned';
const SECTIONS = ['in-progress', 'past-due', 'upcoming'] as const;
type Section = (typeof SECTIONS)[number];
const SECTION_TITLE: Record<Section, string> = {
  'in-progress': 'In progress',
  'past-due': 'Past due',
  upcoming: 'Upcoming',
};
const SINGLE = new Set([
  '--info',
  '--pages',
  '--today',
  '--parent-status',
  '--parent-owner',
  '--parent-timeline',
  '--sub-status',
  '--sub-owner',
  '--sub-timeline',
  '--sub-date',
  '--only',
  '--board-name',
  '--board-url',
  '--out',
]);
const REPEATED = new Set([
  '--parent-active',
  '--parent-terminal',
  '--sub-active',
  '--sub-terminal',
  '--note',
]);

type Dict = Record<string, unknown>;
const isDict = (v: unknown): v is Dict => !!v && typeof v === 'object' && !Array.isArray(v);

export class InputError extends Error {}

export interface Columns {
  status: string;
  owner: string;
  timeline?: string;
  date?: string;
  active: string[];
  terminal: string[];
}

export interface Options {
  today: string;
  parent: Columns;
  sub?: Columns;
  only?: Section;
  notes: string[];
  boardName: string;
  boardUrl?: string;
}

export interface Item {
  id: string;
  name: string;
  url?: string;
  cells: Map<string, unknown>;
  children: Item[];
}

export interface Row {
  id: string;
  title: string;
  url?: string;
  parent?: { title: string; url?: string };
  owners: string[];
  section: Section;
  note: string;
  dates: string;
}

export interface Report {
  markdown: string;
  rows: Row[];
  counts: {
    items: number;
    listed: number;
    terminalParents: number;
    terminalRows: number;
    containers: number;
  };
  warnings: string[];
}

/** Normalizes a label for matching: case, surrounding space and curly apostrophes do not count. */
export function norm(label: string): string {
  return label.trim().toLowerCase().replaceAll('’', "'");
}

function parseMaybeJson(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const t = value.trim();
  if (!t.startsWith('{') && !t.startsWith('[')) return value;
  try {
    return JSON.parse(t) as unknown;
  } catch {
    return value;
  }
}

/** A saved MCP result may be the JSON itself or a `content` list holding it as text. */
export function unwrap(raw: unknown): unknown {
  const value = parseMaybeJson(raw);
  if (isDict(value) && Array.isArray(value['content'])) {
    for (const part of value['content'] as unknown[]) {
      if (isDict(part) && typeof part['text'] === 'string') return unwrap(part['text']);
    }
  }
  return value;
}

function strings(value: unknown, out: Set<string>): void {
  const v = parseMaybeJson(value);
  if (typeof v === 'string') {
    out.add(norm(v));
    return;
  }
  if (Array.isArray(v)) v.forEach((x) => strings(x, out));
  else if (isDict(v)) Object.values(v).forEach((x) => strings(x, out));
}

function findBoard(value: unknown): Dict | undefined {
  if (Array.isArray(value)) {
    for (const v of value) {
      const found = findBoard(v);
      if (found) return found;
    }
    return undefined;
  }
  if (!isDict(value)) return undefined;
  if (Array.isArray(value['columns'])) return value;
  for (const v of Object.values(value)) {
    const found = findBoard(v);
    if (found) return found;
  }
  return undefined;
}

export interface BoardInfo {
  name?: string;
  url?: string;
  columnIds: Set<string>;
  labels: Set<string>;
}

export function readBoardInfo(raw: unknown): BoardInfo {
  const info = unwrap(raw);
  const board = findBoard(info);
  if (!board)
    throw new InputError(
      'board info has no columns list; save the get_board_info result unchanged'
    );
  const columnIds = new Set<string>();
  const collect = (cols: unknown): void => {
    if (!Array.isArray(cols)) return;
    for (const c of cols) if (isDict(c) && typeof c['id'] === 'string') columnIds.add(c['id']);
  };
  collect(board['columns']);
  collect(board['subItemColumns']);
  collect(board['sub_item_columns']);
  const labels = new Set<string>();
  strings(info, labels);
  return {
    name: typeof board['name'] === 'string' ? board['name'] : undefined,
    url: typeof board['url'] === 'string' ? board['url'] : undefined,
    columnIds,
    labels,
  };
}

function cellsOf(item: Dict): Map<string, unknown> {
  const cells = new Map<string, unknown>();
  const raw = item['column_values'] ?? item['columnValues'] ?? item['columns'];
  if (Array.isArray(raw)) {
    for (const c of raw) if (isDict(c) && typeof c['id'] === 'string') cells.set(c['id'], c);
  } else if (isDict(raw)) {
    for (const [k, v] of Object.entries(raw)) cells.set(k, v);
  }
  return cells;
}

function toItem(raw: Dict): Item {
  const subs = raw['subitems'] ?? raw['subItems'] ?? raw['sub_items'];
  return {
    id: String(raw['id']),
    name: typeof raw['name'] === 'string' ? raw['name'] : String(raw['id']),
    url: typeof raw['url'] === 'string' ? raw['url'] : undefined,
    cells: cellsOf(raw),
    children: Array.isArray(subs) ? subs.filter(isDict).map(toItem) : [],
  };
}

function itemsList(page: unknown): Dict[] {
  const value = unwrap(page);
  if (Array.isArray(value)) return value.filter(isDict);
  if (!isDict(value)) return [];
  if (Array.isArray(value['items'])) return (value['items'] as unknown[]).filter(isDict);
  for (const v of Object.values(value)) {
    const found = itemsList(v);
    if (found.length) return found;
  }
  return [];
}

/**
 * Joins the saved pages into one tree of top-level items, without repeats. Subitems may come
 * nested under `subitems`, or flat with `parent_item_id` (multi-level boards).
 */
export function readItems(pages: unknown[]): Item[] {
  const byId = new Map<string, Item>();
  const parentOf = new Map<string, string>();
  const order: string[] = [];
  for (const page of pages) {
    for (const raw of itemsList(page)) {
      const id = String(raw['id']);
      if (raw['id'] === undefined || byId.has(id)) continue;
      byId.set(id, toItem(raw));
      order.push(id);
      const parent = raw['parent_item_id'] ?? raw['parentItemId'];
      if (parent !== undefined && parent !== null && parent !== '')
        parentOf.set(id, String(parent));
    }
  }
  const roots: Item[] = [];
  for (const id of order) {
    const item = byId.get(id);
    if (!item) continue;
    const parent = byId.get(parentOf.get(id) ?? '');
    if (!parent) {
      roots.push(item);
      continue;
    }
    if (!parent.children.some((c) => c.id === id)) parent.children.push(item);
  }
  return roots;
}

/** The text Monday shows for a cell: `text`, `label`, `display_value`, or the people's names. */
export function cellText(raw: unknown): string {
  const v = parseMaybeJson(raw);
  if (typeof v === 'string') return v;
  if (typeof v === 'number') return String(v);
  if (Array.isArray(v)) return v.map(cellText).filter(Boolean).join(', ');
  if (!isDict(v)) return '';
  for (const k of ['text', 'label', 'display_value', 'name']) {
    if (typeof v[k] === 'string' && v[k]) return v[k];
  }
  const people = v['persons_and_teams'] ?? v['personsAndTeams'];
  if (Array.isArray(people)) return cellText(people);
  return isDict(v['label']) ? cellText(v['label']) : '';
}

/** ISO start and end of a timeline or date cell; a single date is both. */
export function cellDates(raw: unknown): { start?: string; end?: string } {
  const v = parseMaybeJson(raw);
  if (isDict(v)) {
    const inner = parseMaybeJson(v['value']);
    for (const src of [v, isDict(inner) ? inner : {}]) {
      const from = src['from'] ?? src['start'];
      const to = src['to'] ?? src['end'];
      if (typeof from === 'string' && typeof to === 'string') return { start: from, end: to };
      if (typeof src['date'] === 'string' && src['date'])
        return { start: src['date'], end: src['date'] };
    }
  }
  const found = cellText(v).match(ISO_DATE) ?? [];
  const [first, second] = found;
  return first ? { start: first, end: second ?? first } : {};
}

export function weekOf(today: string): { start: string; end: string } {
  const day = new Date(`${today}T00:00:00Z`);
  const back = (day.getUTCDay() + DAYS_PER_WEEK - 1) % DAYS_PER_WEEK;
  const start = new Date(day.getTime() - back * MS_PER_DAY);
  const end = new Date(start.getTime() + (DAYS_PER_WEEK - 1) * MS_PER_DAY);
  const iso = (d: Date): string => d.toISOString().slice(0, ISO_DATE_LENGTH);
  return { start: iso(start), end: iso(end) };
}

function owners(text: string): string[] {
  const names = text
    .split(',')
    .map((n) => n.trim())
    .filter(Boolean);
  return names.length ? names : [UNASSIGNED];
}

interface Classified {
  section: Section;
  note: string;
}

/** Hierarchy and section rules for one row that is not terminal. */
export function classify(
  dates: { start?: string; end?: string; kind: 'timeline' | 'date' | 'none' },
  active: boolean,
  today: string
): Classified | undefined {
  const week = weekOf(today);
  const overdue = !!dates.end && dates.end < today;
  const overdueNote = dates.kind === 'timeline' ? 'timeline overdue' : 'target completion overdue';
  if (active) return { section: 'in-progress', note: overdue ? overdueNote : '' };
  if (overdue) return { section: 'past-due', note: '' };
  const startsThisWeek = !!dates.start && dates.start >= week.start && dates.start <= week.end;
  if (startsThisWeek && !!dates.end && dates.end >= today) return { section: 'upcoming', note: '' };
  return undefined;
}

function rowDates(
  item: Item,
  cols: Columns
): { start?: string; end?: string; kind: 'timeline' | 'date' | 'none' } {
  const timeline = cols.timeline ? cellDates(item.cells.get(cols.timeline)) : {};
  if (timeline.end) return { ...timeline, kind: 'timeline' };
  const date = cols.date ? cellDates(item.cells.get(cols.date)) : {};
  if (date.end) return { ...date, kind: 'date' };
  return { kind: 'none' };
}

function sortKey(name: string): string {
  if (name === UNASSIGNED) return '￿';
  const parts = name.trim().split(/\s+/);
  return `${(parts[parts.length - 1] ?? '').toLowerCase()} ${name.toLowerCase()}`;
}

function bullet(row: Row, duplicate: boolean): string {
  const link = row.url ? `[${row.title}](${row.url})` : `${row.title} (no URL)`;
  const parts = [row.note ? `_${row.note}_` : '', row.dates].filter(Boolean);
  if (duplicate && row.parent) {
    const p = row.parent.url ? `[${row.parent.title}](${row.parent.url})` : row.parent.title;
    parts.unshift(`_Subitem under ${p}_`);
  }
  return `- ${link}${parts.length ? ` — ${parts.join(', ')}` : ''}`;
}

export function buildReport(roots: Item[], opt: Options): Report {
  const counts = { items: 0, listed: 0, terminalParents: 0, terminalRows: 0, containers: 0 };
  const warnings: string[] = [];
  const rows: Row[] = [];
  const url = (item: Item): string | undefined =>
    item.url ?? (opt.boardUrl ? `${opt.boardUrl.replace(/\/$/, '')}/pulses/${item.id}` : undefined);
  const visit = (item: Item, cols: Columns, parent: Item | undefined): void => {
    counts.items += 1;
    const status = norm(cellText(item.cells.get(cols.status)));
    const terminal = cols.terminal.some((l) => norm(l) === status);
    if (item.children.length) {
      if (terminal) {
        counts.terminalParents += 1;
        counts.items += countAll(item.children);
        return;
      }
      counts.containers += 1;
      const subCols = opt.sub;
      if (!subCols)
        throw new InputError(`item ${item.id} has subitems; pass the --sub-* columns and labels`);
      item.children.forEach((c) => visit(c, subCols, item));
      return;
    }
    if (terminal) {
      counts.terminalRows += 1;
      return;
    }
    const dates = rowDates(item, cols);
    const result = classify(
      dates,
      cols.active.some((l) => norm(l) === status),
      opt.today
    );
    if (!result) return;
    if (opt.only && result.section !== opt.only) return;
    const link = url(item);
    if (!link)
      warnings.push(`item ${item.id} (${item.name}) has no URL and no board URL to build one`);
    rows.push({
      id: item.id,
      title: item.name,
      url: link,
      parent: parent ? { title: parent.name, url: url(parent) } : undefined,
      owners: owners(cellText(item.cells.get(cols.owner))),
      section: result.section,
      note: result.note,
      dates:
        dates.start && dates.end && dates.start !== dates.end
          ? `${dates.start} to ${dates.end}`
          : (dates.end ?? ''),
    });
  };
  roots.forEach((r) => visit(r, opt.parent, undefined));
  counts.listed = rows.length;
  return { markdown: render(rows, opt), rows, counts, warnings };
}

function countAll(items: Item[]): number {
  return items.reduce((n, i) => n + 1 + countAll(i.children), 0);
}

export function render(rows: Row[], opt: Options): string {
  const week = weekOf(opt.today);
  const titles = new Map<string, number>();
  for (const r of rows) titles.set(r.title, (titles.get(r.title) ?? 0) + 1);
  const people = new Map<string, Row[]>();
  for (const r of rows) for (const o of r.owners) people.set(o, [...(people.get(o) ?? []), r]);
  const board = opt.boardUrl ? `[${opt.boardName}](${opt.boardUrl})` : opt.boardName;
  const out = [
    `# ${opt.boardName}: launch board report`,
    '',
    `Board: ${board}`,
    '',
    `Today: ${opt.today}. Week window: ${week.start} (Monday) to ${week.end} (Sunday).`,
  ];
  const sections = opt.only ? [opt.only] : [...SECTIONS];
  const names = [...people.keys()].sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
  for (const name of names) {
    const mine = people.get(name) ?? [];
    out.push('', `### ${name}`, '', INTRO(opt.boardName));
    for (const s of sections) {
      const list = mine.filter((r) => r.section === s);
      out.push('', `**${SECTION_TITLE[s]}**`, '');
      out.push(
        ...(list.length ? list.map((r) => bullet(r, (titles.get(r.title) ?? 0) > 1)) : ['*none*'])
      );
    }
  }
  if (!names.length) out.push('', 'No assignee has items in these sections.');
  if (opt.notes.length) out.push('', '---', '', ...opt.notes.map((n) => `- ${n}`));
  return `${out.join('\n')}\n`;
}

function readJson(path: string, what: string): unknown {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as unknown;
  } catch (e) {
    throw new InputError(`cannot read ${what} ${path}: ${(e as Error).message}`);
  }
}

export function parseArgs(argv: string[]): Map<string, string[]> {
  const flags = new Map<string, string[]>();
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] ?? '';
    const value = argv[i + 1];
    if (!SINGLE.has(a) && !REPEATED.has(a)) throw new InputError(`unknown argument ${a}`);
    if (value === undefined) throw new InputError(`${a} needs a value`);
    if (SINGLE.has(a) && flags.has(a)) throw new InputError(`${a} given twice`);
    flags.set(a, [...(flags.get(a) ?? []), value]);
    i += 1;
  }
  return flags;
}

function columns(
  flags: Map<string, string[]>,
  prefix: string,
  info: BoardInfo
): Columns | undefined {
  const one = (k: string): string | undefined => flags.get(`--${prefix}-${k}`)?.[0];
  const status = one('status');
  const owner = one('owner');
  if (!status && !owner) return undefined;
  if (!status || !owner)
    throw new InputError(`--${prefix}-status and --${prefix}-owner go together`);
  const cols: Columns = {
    status,
    owner,
    timeline: one('timeline'),
    date: one('date'),
    active: flags.get(`--${prefix}-active`) ?? [],
    terminal: flags.get(`--${prefix}-terminal`) ?? [],
  };
  if (!cols.active.length || !cols.terminal.length)
    throw new InputError(`pass at least one --${prefix}-active and one --${prefix}-terminal label`);
  for (const id of [cols.status, cols.owner, cols.timeline, cols.date]) {
    if (id && !info.columnIds.has(id))
      throw new InputError(`column id ${id} is not in the board info`);
  }
  for (const label of [...cols.active, ...cols.terminal]) {
    if (!info.labels.has(norm(label)))
      throw new InputError(`status label "${label}" is not in the board info`);
  }
  return cols;
}

export function optionsFrom(flags: Map<string, string[]>, info: BoardInfo): Options {
  const today = flags.get('--today')?.[0] ?? '';
  if (!ISO_DATE_ONLY.test(today) || Number.isNaN(Date.parse(today)))
    throw new InputError('--today must be an ISO date (YYYY-MM-DD)');
  const parent = columns(flags, 'parent', info);
  if (!parent) throw new InputError('--parent-status and --parent-owner are required');
  const onlyFlag = flags.get('--only')?.[0];
  const only = SECTIONS.find((s) => s === onlyFlag);
  if (onlyFlag !== undefined && only === undefined)
    throw new InputError(`--only must be one of ${SECTIONS.join(', ')}`);
  const boardName = flags.get('--board-name')?.[0] ?? info.name;
  if (!boardName) throw new InputError('board info has no name; pass --board-name');
  return {
    today,
    parent,
    sub: columns(flags, 'sub', info),
    only,
    notes: flags.get('--note') ?? [],
    boardName,
    boardUrl: flags.get('--board-url')?.[0] ?? info.url,
  };
}

export function main(argv: string[]): number {
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log(USAGE);
    return 0;
  }
  try {
    const flags = parseArgs(argv);
    for (const k of ['--info', '--pages', '--today', '--out']) {
      if (!flags.has(k)) throw new InputError(`${k} is required`);
    }
    const info = readBoardInfo(readJson(flags.get('--info')?.[0] ?? '', 'board info'));
    const opt = optionsFrom(flags, info);
    const dir = flags.get('--pages')?.[0] ?? '';
    let files: string[];
    try {
      files = readdirSync(dir)
        .filter((f) => f.endsWith('.json'))
        .sort();
    } catch (e) {
      throw new InputError(`cannot read pages folder ${dir}: ${(e as Error).message}`);
    }
    if (!files.length) throw new InputError(`no saved page files (*.json) in ${dir}`);
    const roots = readItems(files.map((f) => readJson(join(dir, f), 'page')));
    if (!roots.length) throw new InputError(`the saved pages in ${dir} hold no items`);
    const report = buildReport(roots, opt);
    writeFileSync(flags.get('--out')?.[0] ?? '', report.markdown);
    for (const w of report.warnings) console.error(`classify_board: warning: ${w}`);
    const c = report.counts;
    const assignees = new Set(report.rows.flatMap((r) => r.owners)).size;
    console.log(
      `classify_board: ${files.length} pages, ${c.items} items, ${c.listed} listed for ${assignees} assignees; left out: ${c.terminalParents} terminal parents with their subitems, ${c.terminalRows} terminal rows, ${c.containers} container parents; wrote ${flags.get('--out')?.[0]}`
    );
    return 0;
  } catch (e) {
    if (e instanceof InputError) {
      console.error(`classify_board: ${e.message}\n${USAGE}`);
      return EXIT_INPUT;
    }
    throw e;
  }
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2));
