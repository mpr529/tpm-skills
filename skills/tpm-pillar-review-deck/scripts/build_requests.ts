import { mkdirSync, readFileSync } from 'node:fs';

import { resolveOutDir, writeOutputFile } from './slides_api.ts';
import type { CellLocation, Dimension, TextRange } from './slides_api.ts';

const USAGE = [
  'Usage: node scripts/build_requests.ts --data <review.json> --out-dir <dir>',
  '         [--deck <snapshot.json> [--keep <ref,...>] [--only <section,...>]]',
].join('\n');

const FONT = 'Inter';
export const MAX_ROWS = 6;
// Milestone rows are one or two lines with no pending marker, so seven fit.
const TABLE_MAX_ROWS: Partial<Record<TableKey, number>> = { milestones: 7 };
export const MAX_CAPS = 11;
export const KT_COUNT = 3;
const FIXED_SLIDES = 11;
const AGENDA_TEMPLATE_ROWS = 7;

const LIMITS = {
  l2: 60,
  milestoneText: 220,
  action: 160,
  outcome: 160,
  why: 160,
  tagline: 90,
  vision: 250,
  northStar: 120,
  capName: 32,
  capStatus: 30,
  person: 80,
  l1Name: 80,
  leadership: 100,
  gate: 28,
  owner: 36,
  due: 28,
  presenter: 40,
  demoMilestone: 28,
  ready: 24,
  // 46-character titles fit one line in the first live deck.
  ktTitle: 48,
  ktHorizon: 40,
  ktOwner: 60,
  ktRelated: 70,
  ktSource: 160,
  boardUpdate: 40,
  // Board rows are two lines tall (status and next sit under), so an item may wrap once.
  boardItem: 50,
  boardSaid: 16,
  // Now and Next are one-line phrases an executive reads at a glance.
  boardNow: 36,
  boardNext: 18,
  // A use case name and the key efforts' Now and Next may wrap once.
  solution: 24,
  effort: 34,
  effortNow: 60,
  effortNext: 40,
  // Asks: the ask itself may wrap once; the asking pillar and the status share a narrow column.
  ask: 44,
  askNote: 40,
  askQuarter: 12,
  askStatus: 24,
};

// ── review.json, once `validate` accepts it (references/review_json.md) ──

export type Health = 'on_track' | 'at_risk' | 'delayed' | 'not_in_delivery' | 'done';
export type ActionStatus = 'Done' | 'In progress' | 'Blocked' | 'Dropped';
export type BoardStatus = 'On Track' | 'At Risk' | 'Critical';
export type BoardCall =
  | 'Ships this month'
  | 'Redirect'
  | 'Move up'
  | 'Hold'
  | 'Dependency'
  | 'Add'
  | 'Shipped'
  | 'On plan';
export type AskState = (typeof ASK_STATES)[number];
export type AskVerdict = (typeof ASK_VERDICTS)[number];

export interface Leads {
  pm: string;
  eng: string;
  ux: string;
  tpm: string;
}
export interface Milestone {
  l2: string;
  key: string;
  gate: string;
  date: string;
  remarks: string;
  evidence: string;
  solution?: string | null;
}
export interface PreviousAction {
  action: string;
  owner: string;
  due: string;
  status: ActionStatus;
}
export interface ProductReview {
  l2: string;
  gate: string;
  presenter: string;
  outcome: string;
  date: string;
}
export interface DemoCandidate {
  l2: string;
  milestone: string;
  presenter: string;
  why: string;
  ready: string;
}
export interface KeyTopic {
  title: string;
  source: string;
  horizon?: string | null;
  owner?: string | null;
  related?: string | null;
  context?: string | null;
  options?: string | null;
  ask?: string | null;
}
export interface BoardItem {
  solution: string;
  item: string;
  key?: string | null;
  l2s?: string[] | null;
  said?: string | null;
  status?: BoardStatus | '' | null;
  now: string;
  next: string;
  call: BoardCall;
}
export interface Board {
  update: string;
  items: BoardItem[];
}
export interface Effort {
  solution: string;
  effort: string;
  l2s: string[];
  health: Health;
  now: string;
  next?: string | null;
}
export interface Forecast {
  earliest?: string | null;
  average?: string | null;
  latest?: string | null;
}
export interface Ask {
  ask: string;
  from: string;
  note?: string | null;
  l2: string;
  ticket?: string | null;
  state: AskState;
  verdict?: AskVerdict | null;
  need_by?: string | null;
  due?: string | null;
  delivered_on?: string | null;
  forecast?: Forecast | null;
  needs_optimistic?: boolean | null;
  beyond_cone?: boolean | null;
  overdue?: boolean | null;
  cone_url?: string | null;
}
export interface NotCommitted {
  ask: string;
  from: string;
  quarter?: string | null;
  status?: string | null;
}
export interface Asks {
  items: Ask[];
  not_committed?: NotCommitted[] | null;
}
export interface Group {
  name: string;
  l2s: string[];
}
export interface Capability {
  key: string;
  name: string;
  status: string;
  health: Health;
}
export interface Excluded {
  key: string;
  name: string;
  owner: string;
}
export interface Initiative {
  key: string;
  name: string;
  tagline?: string | null;
  vision?: string | null;
  north_star?: string | null;
  pm?: string | null;
  eng?: string | null;
  uxd?: string | null;
  tpm?: string | null;
  capabilities: Capability[];
  excluded?: Excluded[] | null;
}
export interface Review {
  pillar: string;
  quarter: string;
  review_date: string;
  previous_review_date: string;
  jira_as_of: string;
  leads: Leads;
  leadership: string;
  milestones: Milestone[];
  previous_actions: PreviousAction[];
  product_reviews: ProductReview[];
  demo_candidates: DemoCandidate[];
  key_topics?: KeyTopic[] | null;
  board?: Board | null;
  solutions?: Effort[] | null;
  asks?: Asks | null;
  groups?: Group[] | null;
  initiatives: Initiative[];
}

// ── Slides API requests this builder writes ──

interface ThemeColor {
  opaqueColor: { themeColor: string };
}
export interface ThemeTextStyle {
  fontFamily?: string;
  bold?: boolean;
  italic?: boolean;
  foregroundColor?: ThemeColor;
  fontSize?: Dimension;
  link?: { url: string };
}
export interface TextTarget {
  objectId: string;
  cellLocation?: CellLocation;
}
export interface TableRange {
  location: CellLocation;
  rowSpan: number;
  columnSpan: number;
}
export interface ReplaceAllText {
  containsText: { text: string; matchCase: boolean };
  replaceText: string;
  pageObjectIds?: string[];
}
/** One Google Slides `batchUpdate` request: exactly one of these keys is set. */
export interface DeckRequest {
  deleteText?: TextTarget & { textRange: TextRange };
  insertText?: TextTarget & { insertionIndex: number; text: string };
  updateTextStyle?: TextTarget & { textRange: TextRange; style: ThemeTextStyle; fields: string };
  replaceAllText?: ReplaceAllText;
  duplicateObject?: { objectId: string; objectIds: Record<string, string> };
  updateSlidesPosition?: { slideObjectIds: string[]; insertionIndex: number };
  insertTableRows?: {
    tableObjectId: string;
    cellLocation: CellLocation;
    insertBelow: boolean;
    number: number;
  };
  insertTableColumns?: {
    tableObjectId: string;
    cellLocation: CellLocation;
    insertRight: boolean;
    number: number;
  };
  deleteObject?: { objectId: string };
  deleteTableRow?: { tableObjectId: string; cellLocation: CellLocation };
  mergeTableCells?: { objectId: string; tableRange: TableRange };
  updateTableBorderProperties?: {
    objectId: string;
    tableRange: TableRange;
    borderPosition: 'TOP';
    tableBorderProperties: { weight: Dimension };
    fields: string;
  };
  updateTableColumnProperties?: {
    objectId: string;
    columnIndices: number[];
    tableColumnProperties: { columnWidth: Dimension };
    fields: string;
  };
}

/** A styled run of text in a shape or table cell. */
export interface Run {
  text: string;
  color: string;
  bold: boolean;
  size: number;
  link?: string;
}
type Cell = Run[];
type Row = Cell[];

// A key topic card (Where we are, Options, Ask) fits about 15 lines of 40 characters at 9 pt (the
// live deck's cards wrap near 40); the cap is lower so each card reads in a glance. Each point is a
// phrase on its own line, and a line may wrap once at most: longer is a sentence.
const CARD_LINE_CHARS = 40;
const CARD_MAX_LINES = 9;
const CARD_POINT_LINES = 2;
type KtKey = 'horizon' | 'owner' | 'related' | 'context' | 'options' | 'ask';
type KtFieldToken =
  | 'KT_HORIZON'
  | 'KT_OWNER'
  | 'KT_RELATED'
  | 'KT_CONTEXT'
  | 'KT_OPTIONS'
  | 'KT_ASK';
type KtToken = 'KT_TITLE' | KtFieldToken;
interface KtField {
  key: KtKey;
  max?: number;
  card?: boolean;
}
const KT_FIELDS: readonly (readonly [KtFieldToken, KtField])[] = [
  ['KT_HORIZON', { key: 'horizon', max: LIMITS.ktHorizon }],
  ['KT_OWNER', { key: 'owner', max: LIMITS.ktOwner }],
  ['KT_RELATED', { key: 'related', max: LIMITS.ktRelated }],
  ['KT_CONTEXT', { key: 'context', card: true }],
  ['KT_OPTIONS', { key: 'options', card: true }],
  ['KT_ASK', { key: 'ask', card: true }],
];

export const ACTION_STATUS: Record<ActionStatus, string> = {
  Done: 'ACCENT3',
  'In progress': 'ACCENT1',
  Blocked: 'ACCENT5',
  Dropped: 'ACCENT6',
};

export const HEALTH: Record<Health, string> = {
  on_track: 'ACCENT1',
  at_risk: 'ACCENT2',
  delayed: 'ACCENT5',
  not_in_delivery: 'ACCENT6',
  done: 'ACCENT3',
};

const TABLES = {
  milestones: 's03_tb',
  previous_actions: 's04_tb',
  product_reviews: 's10_tb',
  demo_candidates: 'dm_tb',
} as const;
type TableKey = keyof typeof TABLES;
const TABLE_KEYS: readonly TableKey[] = [
  'milestones',
  'previous_actions',
  'product_reviews',
  'demo_candidates',
];

export const TEMPLATE_PAGES = [
  's01_pg',
  's02_pg',
  's03_pg',
  's04_pg',
  'kt1_pg',
  'kt2_pg',
  'kt3_pg',
  's10_pg',
  'dm_pg',
  's11_pg',
  's12_pg',
  's13_pg',
];
const L1_PAGE = 's13_pg';

// The board roadmap check is a copy of the product review slide, placed after the milestones.
const BOARD_PAGE = 'bd_pg';
/** The new ids of a copy of the product review slide, by the id each copies. */
interface CopyIds {
  s10_pg: string;
  s10_eb: string;
  s10_ti: string;
  s10_su: string;
  s10_tb: string;
  s10_nt: string;
  s10_ft: string;
}
function copyIds(prefix: string): CopyIds {
  return {
    s10_pg: `${prefix}_pg`,
    s10_eb: `${prefix}_eb`,
    s10_ti: `${prefix}_ti`,
    s10_su: `${prefix}_su`,
    s10_tb: `${prefix}_tb`,
    s10_nt: `${prefix}_nt`,
    s10_ft: `${prefix}_ft`,
  };
}
const BOARD_IDS = copyIds('bd');
const BOARD_STATUS: Record<BoardStatus, string> = {
  'On Track': 'ACCENT1',
  'At Risk': 'ACCENT2',
  Critical: 'ACCENT5',
};
export const BOARD_CALLS: Record<BoardCall, { color: string; bold: boolean }> = {
  'Ships this month': { color: 'ACCENT1', bold: true },
  Redirect: { color: 'ACCENT2', bold: true },
  'Move up': { color: 'ACCENT1', bold: true },
  Hold: { color: 'ACCENT5', bold: true },
  Dependency: { color: 'ACCENT5', bold: true },
  Add: { color: 'ACCENT4', bold: true },
  Shipped: { color: 'ACCENT3', bold: true },
  'On plan': { color: 'LIGHT2', bold: false },
};
// The board and key effort slides share one layout: solution, item, status, now, and call or next,
// in the same column widths (EMU, summing to the product review table's 8.8 in), so they read as a
// pair. The board's Next is a short line under the call. One header, Current representation, spans
// the board item and what the board says: together they are how the board deck shows the work today.
const BOARD_HEADER = ['Initiative/Use Case (L1)', 'Current representation', '', 'Status', 'Action'];
interface Merge {
  column: number;
  span: number;
}
const BOARD_HEADER_MERGE: Merge = { column: 1, span: 2 };
// What plan.json calls each board column, since the merged header names two of them at once.
const BOARD_COLUMN_NAMES = [
  'Initiative/Use Case (L1)',
  'Board item',
  'Board says',
  'Status',
  'Action',
];
const COPY_COLUMN_WIDTHS = [1463040, 2103120, 1005840, 2194560, 1280160];
const BOARD_COLUMN_WIDTHS = COPY_COLUMN_WIDTHS;
// Seven two-line rows fit above the footer once the gray note is gone.
const BOARD_MAX_ROWS = 7;
// The border above a row: thin inside a solution, a wider gap where the next solution starts.
const ROW_GAP = 19050;
const GROUP_GAP = 57150;

// Key efforts by solution: a second copy of the product review slide, after the board slide. Rows
// group the pillar's L2s into capability-level efforts under the solution each one serves.
const SOLUTION_PAGE = 'sl_pg';
const SOLUTION_IDS = copyIds('sl');
const SOLUTION_HEADER = ['Initiative/Use Case (L1)', 'Capability (L2)', 'Status', 'Now', 'Next'];
// The milestones table mirrors the pair: use case first, then the L2, over the same 8.8 in.
const MILESTONE_HEADER = [
  'Initiative/Use Case (L1)',
  'Capability (L2)',
  'Stage gate',
  'Date',
  'Remarks + Data/Metrics + Feedback',
] as const;
const MILESTONE_COLUMN_WIDTHS = [1463040, 2103120, 1005840, 640080, 2834640];
// Key efforts read from the most urgent down: at risk, then in progress, then not started.
const HEALTH_ORDER: Record<Health, number> = {
  delayed: 0,
  at_risk: 1,
  on_track: 2,
  not_in_delivery: 3,
  done: 4,
};
const SOLUTION_COLUMN_WIDTHS = COPY_COLUMN_WIDTHS;
// One-line rows, with the note gone, fit eight.
const SOLUTION_MAX_ROWS = 8;
const HEALTH_LABELS: Record<Health, string> = {
  on_track: 'On track',
  at_risk: 'At risk',
  delayed: 'Delayed',
  not_in_delivery: 'Not started',
  done: 'Shipped',
};
const COPIED_PAGES = [BOARD_PAGE, SOLUTION_PAGE];

// Asks of the pillar: a third copy of the product review slide, after key efforts. One row per
// committed ask other pillars logged with this pillar, with the cone's verdict against the need-by
// day. Rows group by the asking pillar, like key efforts group by use case.
const ASKS_PAGE = 'ak_pg';
const ASKS_IDS = copyIds('ak');
const ASK_HEADER = ['Asked by', 'Ask', 'Need by', 'Forecast (cone)', 'Status'];
// Status carries the verdict and how far it is from the need-by day, so it gets the room.
const ASK_COLUMN_WIDTHS = [1188720, 2286000, 960120, 1737360, 1874520];
// One-line rows, with the note gone, fit eight.
export const ASK_MAX_ROWS = 8;
const ASK_STATES = [
  'forecast',
  'delivered',
  'no_children',
  'no_history',
  'not_epic',
  'not_found',
  'no_ticket',
] as const;
const ASK_VERDICTS = ['', 'on_track', 'at_risk', 'delivered', 'delivered_late', 'unknown'] as const;
// Asks read from the most urgent down: out of reach, then at risk, then no ticket, then unknown.
const ASK_RANK = {
  beyond_cone: 0,
  delivered_late: 1,
  at_risk: 2,
  missing: 3,
  unknown: 4,
  on_track: 5,
  delivered: 6,
};
const ASK_HTTPS = /^https:\/\/[^\s]+$/;
const JIRA_KEY_IN_TEXT = /\b[A-Z][A-Z0-9]+-\d+\b/;

// The gray note under each table and each appendix source line are deleted; what they said, and
// every Jira key, goes in the speaker notes under this heading line. Text above the heading is
// the TPM's and is never touched.
const FOOTNOTES = ['s03_nt', 's04_nt', 's10_nt', 'dm_nt', 's11_nt'];
const NOTES_HEADING = 'Reference';

// Text shapes the builder owns outside the tables: [shape id, template text, shorter text].
// New decks swap the template text for the shorter text, page by page, before the tokens; an
// update rewrites the whole shape when its text differs. Keep in step with
// references/template_contract.md: a template edit that changes one of these strings turns its
// swap into a no-op.
const SHORT_TEXT: readonly (readonly [string, string, string])[] = [
  ['s03_ti', 'Milestones Achieved since Previous Review', 'Shipped Since Last Review'],
  [
    's03_su',
    'Stage gates and releases reached since {{PREV_REVIEW_DATE}}',
    'Gates reached since {{PREV_REVIEW_DATE}}, and the evidence behind each',
  ],
  ['s04_ti', 'Action Items from Previous Review', "Last Review's Actions"],
  [
    's04_su',
    'Closing the loop on commitments from the last review.',
    'Where each commitment stands.',
  ],
  ['s10_ti', 'Product Review Rollup', 'Product Reviews'],
  [
    's10_su',
    'Product reviews since the previous review: stage gate, decision sought, and outcome.',
    'Since {{PREV_REVIEW_DATE}}: the gate, the decision, the outcome.',
  ],
  ['dm_ti', 'Demo Candidates for All P&T Product Reveals', 'Demo Candidates'],
  [
    'dm_su',
    'Recent launches and reviewed work worth showing all of P&T, with a presenter and a ready date.',
    'Worth showing at All P&T Product Reveals.',
  ],
  ['s11_ti', 'Actions & Next Steps from Current Review', "Today's Actions"],
  [
    's11_su',
    'Actions and decisions from today’s discussion, with an owner and a due date for each.',
    'An owner and a due date for each.',
  ],
];
// Kept as the template has it; an update refreshes its Jira date.
const APPENDIX_NOTE =
  'One slide per L1 initiative with its L2 capabilities, from Jira as of {{JIRA_AS_OF}}.';
// The appendix eyebrow without the L1 key, which moves to the speaker notes.
const L1_EYEBROW_KEY = '  |  {{L1_KEY}}';
const L1_EYEBROW = '{{PILLAR_UPPER}}  |  INITIATIVES';
const KT_SWAPS: readonly (readonly [string, string])[] = [
  ['  Pillar key topic', ''],
  ['Time Horizon: ', 'When: '],
  ['Related L2: ', 'Supports: '],
];
const L1_ELEMENTS = [
  'eb',
  'ti',
  'ld',
  'ds',
  'pp',
  'al',
  'ns',
  'th',
  'h1',
  'h2',
  'h3',
  'bg',
  'fc',
  'ac',
  'sc',
  'lg',
  'src',
  'ft',
];

type DeckToken = keyof TokenValues | 'KEY_TOPIC_LIST' | 'APPENDIX_SLIDES';
export const DECK_TOKENS: readonly DeckToken[] = [
  'PILLAR_UPPER',
  'PILLAR',
  'REVIEW_DATE_LONG',
  'REVIEW_DATE_SHORT',
  'SESSION_DATE',
  'PREV_REVIEW_DATE',
  'JIRA_AS_OF',
  'QUARTER',
  'PM_LEAD',
  'ENG_LEAD',
  'UX_LEAD',
  'TPM_LEAD',
  'LEADERSHIP',
  'KEY_TOPIC_LIST',
  'APPENDIX_SLIDES',
];
export const KT_TOKENS: readonly KtToken[] = [
  'KT_TITLE',
  'KT_HORIZON',
  'KT_OWNER',
  'KT_RELATED',
  'KT_CONTEXT',
  'KT_OPTIONS',
  'KT_ASK',
];
type L1Token =
  | 'L1_KEY'
  | 'L1_NAME'
  | 'L1_TAGLINE'
  | 'L1_VISION'
  | 'L1_PM'
  | 'L1_ENG'
  | 'L1_UXD'
  | 'L1_TPM'
  | 'L1_NORTH_STAR'
  | 'L1_ALLOC';
export const L1_TOKENS: readonly L1Token[] = [
  'L1_KEY',
  'L1_NAME',
  'L1_TAGLINE',
  'L1_VISION',
  'L1_PM',
  'L1_ENG',
  'L1_UXD',
  'L1_TPM',
  'L1_NORTH_STAR',
  'L1_ALLOC',
];

const KT_PLACEHOLDERS: { list: string } & Record<KtFieldToken, string> = {
  list: '[Key topic titles]',
  KT_HORIZON: '[Now / next quarter / next year]',
  KT_OWNER: '[Owner]',
  KT_RELATED: '[Solution or launch it supports]',
  KT_CONTEXT: '[Where we are: what changed and why it needs senior leadership now]',
  KT_OPTIONS: '[Options considered, recommended option first]',
  KT_ASK: '[The decision or support needed from senior leadership]',
};

const EMPTY_ROW: Record<TableKey, string> = {
  milestones: 'No stage gates reached since the previous review',
  previous_actions: 'No open actions from the previous review',
  product_reviews: 'No product reviews since the previous review',
  demo_candidates: 'No demo candidates this review',
};

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const KEY_RE = /^[A-Z][A-Z0-9]+-\d+$/;

function isText(v: unknown): v is string {
  return typeof v === 'string' && v.trim() !== '';
}

function isList(v: unknown): v is unknown[] {
  return Array.isArray(v);
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export function parseDate(iso: unknown): Date | null {
  if (typeof iso !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const [y = 0, m = 0, d = 0] = iso.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return date;
}

export function formatDate(iso: string, form: 'long' | 'short' | 'day' | 'title'): string {
  const date = parseDate(iso);
  if (!date) throw new Error(`not a YYYY-MM-DD date: ${iso}`);
  const y = date.getUTCFullYear();
  const m = date.getUTCMonth();
  const d = date.getUTCDate();
  const month = MONTHS[m] ?? '';
  const mon = month.slice(0, 3);
  switch (form) {
    case 'long':
      return `${WEEKDAYS[date.getUTCDay()]}, ${month} ${d}, ${y}`;
    case 'short':
      return `${mon} ${d}, ${y}`;
    case 'day':
      return `${mon} ${d}`;
    case 'title':
      return `${m + 1}-${d}-${String(y).slice(2)}`;
    default: {
      const _exhaustive: never = form;
      void _exhaustive;
      return iso;
    }
  }
}

export function gateStyle(gate: string): { color: string; bold: boolean } {
  const g = gate.trim().toLowerCase();
  if (g === 'ga') return { color: 'ACCENT1', bold: true };
  if (['c0', 'customer zero', 'eap', 'beta'].includes(g)) return { color: 'ACCENT4', bold: true };
  return { color: 'LIGHT2', bold: false };
}

function truncate(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
}

function normalizeInlineText(text: string): string {
  return text.trim().replace(/\s+/g, ' ');
}

function or(value: unknown, fallback: string): string {
  return isText(value) ? value.trim() : fallback;
}

// Wrapped-line count for a key topic card. Slides wraps at spaces, so words fill each line up to
// CARD_LINE_CHARS; a word longer than a line breaks across lines. Each paragraph takes one line.
function wrappedLines(line: string, width: number): number {
  let lines = 1;
  let used = 0;
  for (const word of line.trim().split(/\s+/).filter(Boolean)) {
    if (used && used + 1 + word.length > width) {
      lines += 1;
      used = 0;
    }
    if (word.length > width) {
      lines += Math.ceil(word.length / width) - (used ? 0 : 1);
      used = word.length % width || width;
      continue;
    }
    used += (used ? 1 : 0) + word.length;
  }
  return lines;
}

export function cardLines(text: string): number {
  return text
    .trim()
    .split('\n')
    .reduce((n, line) => n + wrappedLines(line, CARD_LINE_CHARS), 0);
}

// ── Validation ──

/** What `validate` reads before it knows the shape: every field may be anything. */
type Unchecked<T> = { readonly [K in keyof T]?: unknown };
type Fields = { readonly [key: string]: unknown };
type Need = (cond: unknown, where: string, msg: string) => void;
// oxlint-disable-next-line eslint/max-params -- validator callback shape, called once per field in tight loops
type Check = (obj: unknown, key: string, where: string, max?: number) => void;

/** A review.json value read as an object: a falsy value is null, any other non-object has no fields. */
function unchecked<T>(v: unknown): Unchecked<T> | null {
  if (typeof v === 'object' && v !== null) return v;
  return v ? {} : null;
}

function field(v: unknown, key: string): unknown {
  return unchecked<Fields>(v)?.[key];
}

function isKeyOf<T extends object>(obj: T, v: unknown): v is keyof T {
  return typeof v === 'string' && Object.hasOwn(obj, v);
}

function oneOf<T>(list: readonly T[], v: unknown): v is T {
  return list.some((item) => item === v);
}

// A review.json value read as a Jira key, the way RegExp#test reads any value: as its string.
function matchesKey(v: unknown): boolean {
  return KEY_RE.test(String(v));
}

// Rows of one solution sit together, so the slide can name each solution once.
function checkGrouped({
  rows,
  where,
  need,
}: {
  rows: readonly unknown[];
  where: string;
  need: Need;
}): void {
  const seen = new Set<string>();
  let previous: string | null = null;
  rows.forEach((r, i) => {
    const solution = field(r, 'solution');
    if (!isText(solution)) return;
    const name = solution.trim();
    need(
      name === previous || !seen.has(name),
      `${where}[${i}].solution`,
      "keep a solution's rows together"
    );
    seen.add(name);
    previous = name;
  });
}

// Every L2 a board row covers: its key, plus any others the row names.
function boardKeys(it: BoardItem): string[] {
  return [...(isText(it.key) ? [it.key] : []), ...(Array.isArray(it.l2s) ? it.l2s : [])];
}

// The same, read from a row `validate` has not checked yet.
function uncheckedBoardKeys(v: unknown): unknown[] {
  const it = unchecked<BoardItem>(v);
  return [...(it && isText(it.key) ? [it.key] : []), ...(it && isList(it.l2s) ? it.l2s : [])];
}

function checkNoKeys({
  obj,
  keys,
  where,
  need,
}: {
  obj: unknown;
  keys: readonly string[];
  where: string;
  need: Need;
}): void {
  for (const key of keys) {
    const value = field(obj, key);
    if (isText(value)) {
      need(!JIRA_KEY_IN_TEXT.test(value), `${where}.${key}`, 'no Jira keys on the slide');
    }
  }
}

// The committed asks of the pillar and the asks logged but not committed (outlined in a line).
function validateAsks(
  asks: unknown,
  { need, text, optional }: { need: Need; text: Check; optional: Check }
): void {
  need(
    asks && typeof asks === 'object' && !Array.isArray(asks),
    'asks',
    'expected an object with items (leave it out when there is nothing)'
  );
  const a = unchecked<Asks>(asks);
  const items = a && isList(a.items) ? a.items : [];
  need(
    items.length > 0,
    'asks.items',
    'expected at least one committed ask (with none, leave `asks` out; the logged, not committed asks go in a key topic or the speaker notes by hand)'
  );
  need(
    items.length <= ASK_MAX_ROWS,
    'asks.items',
    `at most ${ASK_MAX_ROWS} rows fit; merge the asks of one pillar into one row`
  );
  const day = (obj: unknown, key: string, where: string) => {
    const o = unchecked<Fields>(obj);
    const value = o?.[key];
    need(
      o && (value == null || value === '' || parseDate(value)),
      `${where}.${key}`,
      'expected a YYYY-MM-DD date, or ""'
    );
  };
  items.forEach((value, i) => {
    const it = unchecked<Ask>(value);
    const where = `asks.items[${i}]`;
    text(it, 'ask', where, LIMITS.ask);
    text(it, 'from', where, LIMITS.solution);
    optional(it, 'note', where, LIMITS.askNote);
    checkNoKeys({ obj: it, keys: ['ask', 'from', 'note'], where, need });
    need(it && matchesKey(it.l2 || ''), `${where}.l2`, 'expected the Jira key of the asking L2');
    need(
      it && (it.ticket == null || it.ticket === '' || matchesKey(it.ticket)),
      `${where}.ticket`,
      'expected the dependency ticket key, or "" when the ask has none yet'
    );
    need(it && oneOf(ASK_STATES, it.state), `${where}.state`, `one of ${ASK_STATES.join(', ')}`);
    need(
      it && oneOf(ASK_VERDICTS, it.verdict == null ? '' : it.verdict),
      `${where}.verdict`,
      `one of ${ASK_VERDICTS.filter(Boolean).join(', ')}, or "" with no need_by`
    );
    day(it, 'need_by', where);
    day(it, 'due', where);
    day(it, 'delivered_on', where);
    if (it && it.state === 'no_ticket') {
      need(!it.ticket, `${where}.ticket`, 'must be "" when state is no_ticket');
    }
    if (it && it.state !== 'no_ticket' && it.state !== 'not_found') {
      need(!!it.ticket, `${where}.ticket`, 'required unless state is no_ticket or not_found');
    }
    // A verdict is a comparison with the need-by day, so each needs the other.
    if (it && oneOf(ASK_VERDICTS, it.verdict == null ? '' : it.verdict)) {
      const verdict = it.verdict || '';
      need(
        !(parseDate(it.need_by) && verdict === ''),
        `${where}.verdict`,
        'required when need_by is set: judge the ask against it'
      );
      need(
        !(!parseDate(it.need_by) && verdict !== ''),
        `${where}.verdict`,
        'must be "" when need_by is empty'
      );
    }
    if (it && it.forecast != null) {
      need(
        typeof it.forecast === 'object' && !Array.isArray(it.forecast),
        `${where}.forecast`,
        'expected earliest, average, and latest days'
      );
      for (const k of ['earliest', 'average', 'latest']) day(it.forecast, k, `${where}.forecast`);
    }
    if (it && (it.verdict === 'on_track' || it.verdict === 'at_risk') && it.state === 'forecast') {
      need(
        it.forecast && parseDate(field(it.forecast, 'average')),
        `${where}.forecast.average`,
        'required: the verdict compares it with need_by'
      );
    }
    for (const flag of ['needs_optimistic', 'beyond_cone', 'overdue'] as const) {
      need(
        it && (it[flag] == null || typeof it[flag] === 'boolean'),
        `${where}.${flag}`,
        'expected true or false'
      );
    }
    need(
      it && (it.cone_url == null || it.cone_url === '' || ASK_HTTPS.test(String(it.cone_url))),
      `${where}.cone_url`,
      'expected an https link to the cone, or ""'
    );
  });
  if (a && a.not_committed != null) {
    need(isList(a.not_committed), 'asks.not_committed', 'expected a list');
    (isList(a.not_committed) ? a.not_committed : []).forEach((n, i) => {
      const where = `asks.not_committed[${i}]`;
      text(n, 'ask', where, LIMITS.ask);
      text(n, 'from', where, LIMITS.solution);
      checkNoKeys({ obj: n, keys: ['ask', 'from'], where, need });
      optional(n, 'quarter', where, LIMITS.askQuarter);
      optional(n, 'status', where, LIMITS.askStatus);
    });
  }
}

export function validate(input: unknown): string[] {
  const errors: string[] = [];
  const need: Need = (cond, where, msg) => {
    if (!cond) errors.push(`${where}: ${msg}`);
  };
  // oxlint-disable-next-line eslint/max-params -- implements the positional Check shape above
  const text: Check = (obj, key, where, max) => {
    const value = field(obj, key);
    need(isText(value), `${where}.${key}`, 'required');
    if (isText(value) && max) {
      need(value.trim().length <= max, `${where}.${key}`, `longer than ${max} characters`);
    }
  };
  // oxlint-disable-next-line eslint/max-params -- implements the positional Check shape above
  const optional: Check = (obj, key, where, max) => {
    const value = field(obj, key);
    if (value != null) {
      need(typeof value === 'string', `${where}.${key}`, 'must be a string');
      if (isText(value) && max) {
        need(value.trim().length <= max, `${where}.${key}`, `longer than ${max} characters`);
      }
    }
  };
  const date = (obj: unknown, key: string, where: string) => {
    need(parseDate(field(obj, key)), `${where}.${key}`, 'expected a YYYY-MM-DD date');
  };

  if (!input || typeof input !== 'object') return ['review.json: expected a JSON object'];
  const data: Unchecked<Review> = input;
  const list = (key: TableKey): unknown[] => {
    const value = data[key];
    need(isList(value), key, 'expected a list (use [] when there is nothing)');
    if (isList(value)) {
      const max = TABLE_MAX_ROWS[key] || MAX_ROWS;
      need(value.length <= max, key, `at most ${max} rows fit; merge or drop rows`);
    }
    return isList(value) ? value : [];
  };

  text(data, 'pillar', 'review');
  text(data, 'quarter', 'review');
  date(data, 'review_date', 'review');
  date(data, 'previous_review_date', 'review');
  date(data, 'jira_as_of', 'review');
  const review = parseDate(data.review_date);
  const previous = parseDate(data.previous_review_date);
  if (review && previous) {
    need(previous < review, 'review.previous_review_date', 'must be before review_date');
  }
  need(data.leads && typeof data.leads === 'object', 'review.leads', 'required');
  for (const role of ['pm', 'eng', 'ux', 'tpm']) {
    text(data.leads, role, 'review.leads', LIMITS.person);
  }
  text(data, 'leadership', 'review', LIMITS.leadership);
  const inWindow = (obj: unknown, where: string) => {
    date(obj, 'date', where);
    const d = parseDate(field(obj, 'date'));
    if (d && review && previous) {
      need(
        d >= previous && d <= review,
        `${where}.date`,
        'must fall on or after the previous review and on or before this one'
      );
    }
  };

  list('milestones').forEach((value, i) => {
    const m = unchecked<Milestone>(value);
    const where = `milestones[${i}]`;
    text(m, 'l2', where, LIMITS.l2);
    optional(m, 'solution', where, LIMITS.solution);
    checkNoKeys({ obj: m, keys: ['solution'], where, need });
    need(m && matchesKey(m.key || ''), `${where}.key`, 'expected a Jira key such as TPMO-123');
    text(m, 'gate', where, LIMITS.gate);
    inWindow(m, where);
    need(m && typeof m.remarks === 'string', `${where}.remarks`, 'required (may be "")');
    need(
      m && typeof m.evidence === 'string',
      `${where}.evidence`,
      'required (use "" when pending)'
    );
    if (m && typeof m.remarks === 'string' && typeof m.evidence === 'string') {
      need(isText(m.remarks) || isText(m.evidence), where, 'needs remarks or evidence');
      const len = m.remarks.trim().length + m.evidence.trim().length;
      need(
        len <= LIMITS.milestoneText,
        where,
        `remarks + evidence longer than ${LIMITS.milestoneText} characters`
      );
    }
  });

  list('previous_actions').forEach((value, i) => {
    const a = unchecked<PreviousAction>(value);
    const where = `previous_actions[${i}]`;
    text(a, 'action', where, LIMITS.action);
    text(a, 'owner', where, LIMITS.owner);
    text(a, 'due', where, LIMITS.due);
    need(
      a && isKeyOf(ACTION_STATUS, a.status),
      `${where}.status`,
      `one of ${Object.keys(ACTION_STATUS).join(', ')}`
    );
  });

  list('product_reviews').forEach((r, i) => {
    const where = `product_reviews[${i}]`;
    text(r, 'l2', where, LIMITS.l2);
    text(r, 'gate', where, LIMITS.gate);
    text(r, 'presenter', where, LIMITS.presenter);
    text(r, 'outcome', where, LIMITS.outcome);
    inWindow(r, where);
  });

  list('demo_candidates').forEach((c, i) => {
    const where = `demo_candidates[${i}]`;
    text(c, 'l2', where, LIMITS.l2);
    text(c, 'milestone', where, LIMITS.demoMilestone);
    text(c, 'presenter', where, LIMITS.presenter);
    text(c, 'why', where, LIMITS.why);
    text(c, 'ready', where, LIMITS.ready);
  });

  if (data.key_topics != null) {
    need(isList(data.key_topics), 'key_topics', 'expected a list (use [] when there is nothing)');
  }
  const topics = isList(data.key_topics) ? data.key_topics : [];
  need(topics.length <= KT_COUNT, 'key_topics', `at most ${KT_COUNT} key topic slides; drop one`);
  topics.forEach((value, i) => {
    const t = unchecked<KeyTopic>(value);
    const where = `key_topics[${i}]`;
    text(t, 'title', where, LIMITS.ktTitle);
    if (t && isText(t.related)) {
      need(
        !JIRA_KEY_IN_TEXT.test(t.related),
        `${where}.related`,
        'name the solution or launch it supports, without a Jira key'
      );
    }
    text(t, 'source', where, LIMITS.ktSource);
    for (const [, f] of KT_FIELDS) {
      const v = t?.[f.key];
      if (f.max) {
        optional(t, f.key, where, f.max);
      } else if (t && v != null) {
        need(typeof v === 'string', `${where}.${f.key}`, 'must be a string');
        if (isText(v)) {
          need(
            cardLines(v) <= CARD_MAX_LINES,
            `${where}.${f.key}`,
            `about ${CARD_MAX_LINES} lines of ${CARD_LINE_CHARS} characters fit; shorten it`
          );
          need(
            v.split('\n').every((line) => cardLines(line) <= CARD_POINT_LINES),
            `${where}.${f.key}`,
            `a point runs past ${CARD_POINT_LINES} lines; write a phrase, one point per line`
          );
        }
      }
    }
  });

  if (data.board != null) {
    const b = data.board;
    need(
      typeof b === 'object' && !Array.isArray(b),
      'board',
      'expected an object with update and items (leave it out when there is nothing)'
    );
    text(b, 'update', 'board', LIMITS.boardUpdate);
    const board = unchecked<Board>(b);
    const items = board && isList(board.items) ? board.items : [];
    need(
      board && isList(board.items) && items.length > 0,
      'board.items',
      'expected at least one item'
    );
    need(
      items.length <= BOARD_MAX_ROWS,
      'board.items',
      `at most ${BOARD_MAX_ROWS} rows fit; combine tiles of one L2 into one row`
    );
    items.forEach((value, i) => {
      const it = unchecked<BoardItem>(value);
      const where = `board.items[${i}]`;
      text(it, 'solution', where, LIMITS.solution);
      text(it, 'item', where, LIMITS.boardItem);
      checkNoKeys({ obj: it, keys: ['solution', 'item', 'now', 'next'], where, need });
      need(
        it && (it.key == null || it.key === '' || matchesKey(it.key)),
        `${where}.key`,
        'expected a Jira key such as TPMO-123, or ""'
      );
      need(
        it && (it.l2s == null || (isList(it.l2s) && it.l2s.every((k) => matchesKey(k)))),
        `${where}.l2s`,
        'expected the Jira keys of the other L2s in this row'
      );
      // An Add row has nothing on the board deck; its cell stays empty.
      if (it && it.call === 'Add') optional(it, 'said', where, LIMITS.boardSaid);
      else text(it, 'said', where, LIMITS.boardSaid);
      need(
        it && (it.status == null || it.status === '' || isKeyOf(BOARD_STATUS, it.status)),
        `${where}.status`,
        `one of ${Object.keys(BOARD_STATUS).join(', ')}, or ""`
      );
      text(it, 'now', where, LIMITS.boardNow);
      text(it, 'next', where, LIMITS.boardNext);
      need(
        it && isKeyOf(BOARD_CALLS, it.call),
        `${where}.call`,
        `one of ${Object.keys(BOARD_CALLS).join(', ')}`
      );
    });
    checkGrouped({ rows: items, where: 'board.items', need });
  }

  if (data.solutions != null) {
    const rows = isList(data.solutions) ? data.solutions : [];
    need(
      rows.length > 0,
      'solutions',
      'expected a list of key efforts (leave it out when there is nothing)'
    );
    need(
      rows.length <= SOLUTION_MAX_ROWS,
      'solutions',
      `at most ${SOLUTION_MAX_ROWS} rows fit; group L2s into fewer efforts`
    );
    // The board slide already shows its items; this slide is for everything else.
    const boardItems = field(data.board, 'items');
    const onBoardSlide = new Set(
      (data.board && isList(boardItems) ? boardItems : []).flatMap(uncheckedBoardKeys)
    );
    rows.forEach((value, i) => {
      const r = unchecked<Effort>(value);
      const where = `solutions[${i}]`;
      text(r, 'solution', where, LIMITS.solution);
      text(r, 'effort', where, LIMITS.effort);
      text(r, 'now', where, LIMITS.effortNow);
      optional(r, 'next', where, LIMITS.effortNext);
      need(
        r && isList(r.l2s) && r.l2s.length > 0 && r.l2s.every((k) => matchesKey(k)),
        `${where}.l2s`,
        'expected the Jira keys of the L2s in this effort'
      );
      const onBoard = r && isList(r.l2s) ? r.l2s.filter((k) => onBoardSlide.has(k)) : [];
      need(
        onBoard.length === 0,
        `${where}.l2s`,
        `${onBoard.join(', ')} is on the board slide already; list only work the board deck does not show`
      );
      need(
        r && isKeyOf(HEALTH, r.health),
        `${where}.health`,
        `one of ${Object.keys(HEALTH).join(', ')}`
      );
      checkNoKeys({ obj: r, keys: ['solution', 'effort', 'now', 'next'], where, need });
    });
  }

  if (data.asks != null) validateAsks(data.asks, { need, text, optional });

  // Groups name what the work drives, in one order for both slides, and hold every L2 and ask.
  if (data.groups != null) {
    const groups = isList(data.groups) ? data.groups : [];
    need(groups.length > 0, 'groups', 'expected a list (leave it out when there is nothing)');
    const at = new Map<string, number>();
    const home = new Map<unknown, number>();
    groups.forEach((value, i) => {
      const g = unchecked<Group>(value);
      const where = `groups[${i}]`;
      text(g, 'name', where, LIMITS.solution);
      checkNoKeys({ obj: g, keys: ['name'], where, need });
      if (g && isText(g.name)) {
        need(!at.has(g.name.trim()), `${where}.name`, 'used by another group');
        at.set(g.name.trim(), i);
      }
      const keys = g && isList(g.l2s) ? g.l2s : [];
      need(
        keys.length > 0 && keys.every((k) => matchesKey(k)),
        `${where}.l2s`,
        'expected the Jira keys of the L2s and asks in this group'
      );
      for (const k of keys) {
        need(!home.has(k), `${where}.l2s`, `${k} is in another group too`);
        if (!home.has(k)) home.set(k, i);
      }
    });
    const follow = ({
      rows,
      where,
      keysOf,
      ordered,
    }: {
      rows: readonly unknown[];
      where: string;
      keysOf: (r: unknown) => unknown[];
      ordered: boolean;
    }) => {
      let last = -1;
      rows.forEach((r, i) => {
        const solution = field(r, 'solution');
        if (!isText(solution)) return;
        const g = at.get(solution.trim());
        need(g !== undefined, `${where}[${i}].solution`, 'expected the name of a group');
        if (g === undefined) return;
        if (ordered) need(g >= last, `${where}[${i}].solution`, 'list rows in the order of groups');
        last = Math.max(last, g);
        for (const k of keysOf(r)) {
          const h = home.get(k);
          need(
            h === g,
            `${where}[${i}]`,
            h !== undefined ? `${k} is in group ${field(groups[h], 'name')}` : `${k} is in no group`
          );
        }
      });
    };
    const boardItems = field(data.board, 'items');
    if (data.board && isList(boardItems)) {
      follow({ rows: boardItems, where: 'board.items', keysOf: uncheckedBoardKeys, ordered: true });
    }
    if (isList(data.solutions)) {
      follow({
        rows: data.solutions,
        where: 'solutions',
        keysOf: (r) => {
          const l2s = field(r, 'l2s');
          return isList(l2s) ? l2s : [];
        },
        ordered: false,
      });
    }
  }

  const initiatives = data.initiatives;
  need(isList(initiatives) && initiatives.length > 0, 'initiatives', 'expected at least one L1');
  (isList(initiatives) ? initiatives : []).forEach((value, i) => {
    const l1 = unchecked<Initiative>(value);
    const where = `initiatives[${i}]`;
    need(l1 && matchesKey(l1.key || ''), `${where}.key`, 'expected a Jira key such as TPMO-123');
    text(l1, 'name', where, LIMITS.l1Name);
    optional(l1, 'tagline', where, LIMITS.tagline);
    optional(l1, 'vision', where, LIMITS.vision);
    optional(l1, 'north_star', where, LIMITS.northStar);
    for (const role of ['pm', 'eng', 'uxd', 'tpm']) optional(l1, role, where, LIMITS.person);
    need(l1 && isList(l1.capabilities), `${where}.capabilities`, 'expected a list');
    // L2s Jira links to the L1 that another pillar's teams own: off the slides, named in the notes.
    if (l1 && l1.excluded != null) {
      need(isList(l1.excluded), `${where}.excluded`, 'expected a list');
      (isList(l1.excluded) ? l1.excluded : []).forEach((xv, j) => {
        const x = unchecked<Excluded>(xv);
        const xw = `${where}.excluded[${j}]`;
        need(x && matchesKey(x.key || ''), `${xw}.key`, 'expected a Jira key such as TPMO-123');
        text(x, 'name', xw, LIMITS.capName);
        text(x, 'owner', xw, LIMITS.person);
      });
    }
    (l1 && isList(l1.capabilities) ? l1.capabilities : []).forEach((cv, j) => {
      const c = unchecked<Capability>(cv);
      const cw = `${where}.capabilities[${j}]`;
      need(c && matchesKey(c.key || ''), `${cw}.key`, 'expected a Jira key such as TPMO-123');
      text(c, 'name', cw);
      if (c && isText(c.name)) {
        need(
          normalizeInlineText(c.name).length <= LIMITS.capName,
          `${cw}.name`,
          `longer than ${LIMITS.capName} characters; use the short name the team uses`
        );
      }
      text(c, 'status', cw, LIMITS.capStatus);
      need(
        c && isKeyOf(HEALTH, c.health),
        `${cw}.health`,
        `one of ${Object.keys(HEALTH).join(', ')}`
      );
    });
  });

  return errors;
}

function color(themeColor: string): ThemeColor {
  return { opaqueColor: { themeColor } };
}

function styleReq({
  target,
  start,
  end,
  span,
}: {
  target: TextTarget;
  start: number;
  end: number;
  span: Run;
}): DeckRequest {
  const style: ThemeTextStyle = {
    fontFamily: FONT,
    bold: span.bold,
    italic: false,
    foregroundColor: color(span.color),
    fontSize: { magnitude: span.size, unit: 'PT' },
  };
  let fields = 'fontFamily,bold,italic,foregroundColor,fontSize';
  // A linked run keeps its colour; the link opens the cone for that ask.
  if (span.link) {
    style.link = { url: span.link };
    fields += ',link';
  }
  return {
    updateTextStyle: {
      ...target,
      textRange: { type: 'FIXED_RANGE', startIndex: start, endIndex: end },
      style,
      fields,
    },
  };
}

// Writes styled runs into a shape or table cell. `clear` deletes the existing text first;
// a cell added by insertTableRows is empty and must not be cleared.
function writeRuns({
  target,
  runs,
  clear,
}: {
  target: TextTarget;
  runs: readonly Run[];
  clear: boolean;
}): DeckRequest[] {
  const reqs: DeckRequest[] = [];
  if (clear) reqs.push({ deleteText: { ...target, textRange: { type: 'ALL' } } });
  const full = runs.map((r) => r.text).join('');
  if (full === '') return reqs;
  reqs.push({ insertText: { ...target, insertionIndex: 0, text: full } });
  let i = 0;
  for (const span of runs) {
    const j = i + span.text.length;
    if (j > i) reqs.push(styleReq({ target, start: i, end: j, span }));
    i = j;
  }
  return reqs;
}

// Re-sets only the link on each linked run. The deck read carries text, not links, so a cell whose
// text is unchanged cannot show that its cone link moved; writing the same link again is harmless.
function relinkRequests(target: TextTarget, runs: readonly Run[]): DeckRequest[] {
  const reqs: DeckRequest[] = [];
  let i = 0;
  for (const span of runs) {
    const j = i + span.text.length;
    if (span.link && j > i) {
      reqs.push({
        updateTextStyle: {
          ...target,
          textRange: { type: 'FIXED_RANGE', startIndex: i, endIndex: j },
          style: { link: { url: span.link } },
          fields: 'link',
        },
      });
    }
    i = j;
  }
  return reqs;
}

function replace({
  token,
  value,
  pageObjectIds,
}: {
  token: string;
  value: string;
  pageObjectIds?: string[];
}): DeckRequest {
  const replaceAllText: ReplaceAllText = {
    containsText: { text: `{{${token}}}`, matchCase: true },
    replaceText: value,
  };
  if (pageObjectIds) replaceAllText.pageObjectIds = pageObjectIds;
  return { replaceAllText };
}

function run({
  text,
  colorName,
  bold,
  size,
  link,
}: {
  text: string;
  colorName: string;
  bold: boolean;
  size: number;
  link?: string;
}): Run {
  return link
    ? { text, color: colorName, bold, size, link }
    : { text, color: colorName, bold, size };
}

/** A table row that names its use case or asking pillar in the first column. */
interface Grouped {
  solution: string;
}
type MilestoneRow = Milestone & { solution: string; at: number };
type AskRow = Ask & { solution: string; at: number };

function milestoneRow(m: MilestoneRow, i: number, items: readonly MilestoneRow[]): Row {
  const gate = gateStyle(m.gate);
  const body: Cell = [];
  if (isText(m.remarks))
    body.push(run({ text: m.remarks.trim(), colorName: 'DARK2', bold: false, size: 8 }));
  const sep = body.length ? '\n' : '';
  if (isText(m.evidence))
    body.push(run({ text: sep + m.evidence.trim(), colorName: 'DARK2', bold: false, size: 8 }));
  return [
    solutionCell({ items, i, size: 8 }),
    [run({ text: m.l2.trim(), colorName: 'DARK2', bold: true, size: 8 })],
    [run({ text: m.gate.trim(), colorName: gate.color, bold: gate.bold, size: 8 })],
    [run({ text: formatDate(m.date, 'day'), colorName: 'DARK2', bold: true, size: 8 })],
    body,
  ];
}

function actionRow(a: PreviousAction): Row {
  return [
    [run({ text: a.action.trim(), colorName: 'DARK2', bold: false, size: 8 })],
    [run({ text: a.owner.trim(), colorName: 'DARK2', bold: false, size: 8 })],
    [run({ text: a.due.trim(), colorName: 'DARK2', bold: false, size: 8 })],
    [run({ text: a.status, colorName: ACTION_STATUS[a.status], bold: true, size: 8 })],
  ];
}

function reviewRow(r: ProductReview): Row {
  return [
    [run({ text: r.l2.trim(), colorName: 'DARK2', bold: true, size: 8.5 })],
    [run({ text: r.gate.trim(), colorName: 'DARK2', bold: false, size: 8.5 })],
    [run({ text: r.presenter.trim(), colorName: 'DARK2', bold: false, size: 8.5 })],
    [run({ text: r.outcome.trim(), colorName: 'DARK2', bold: false, size: 8.5 })],
    [run({ text: formatDate(r.date, 'day'), colorName: 'DARK2', bold: false, size: 8.5 })],
  ];
}

function demoRow(c: DemoCandidate): Row {
  const gate = gateStyle(c.milestone);
  return [
    [run({ text: c.l2.trim(), colorName: 'DARK2', bold: true, size: 8.5 })],
    [run({ text: c.milestone.trim(), colorName: gate.color, bold: gate.bold, size: 8.5 })],
    [run({ text: c.presenter.trim(), colorName: 'DARK2', bold: false, size: 8.5 })],
    [run({ text: c.why.trim(), colorName: 'DARK2', bold: false, size: 8.5 })],
    [run({ text: c.ready.trim(), colorName: 'DARK2', bold: false, size: 8.5 })],
  ];
}

// Key effort rows by urgency: each use case's rows stay together, use cases ordered by their most
// urgent row (ties keep the order of `groups`, then of review.json), and rows within one the same way.
function orderEfforts(rows: readonly Effort[], groups: readonly Group[] | null | undefined) {
  const names = (groups || []).map((g) => g.name.trim());
  const blocks = new Map<string, Effort[]>();
  for (const r of rows) {
    const name = r.solution.trim();
    let block = blocks.get(name);
    if (!block) {
      block = [];
      blocks.set(name, block);
    }
    block.push(r);
  }
  const rank = (r: Effort) => HEALTH_ORDER[r.health];
  return [...blocks]
    .map(([name, list], i) => ({
      at: names.includes(name) ? names.indexOf(name) : names.length + i,
      top: Math.min(...list.map(rank)),
      rows: [...list].sort((a, b) => rank(a) - rank(b)),
    }))
    .sort((a, b) => a.top - b.top || a.at - b.at)
    .flatMap((b) => b.rows);
}

// A solution is named on its first row only, so its rows read as one group.
function startsGroup(items: readonly Grouped[], i: number): boolean {
  return i === 0 || items[i - 1]?.solution.trim() !== items[i]?.solution.trim();
}

function solutionCell({
  items,
  i,
  size = 8.5,
}: {
  items: readonly Grouped[];
  i: number;
  size?: number;
}): Cell {
  const name = items[i]?.solution.trim() ?? '';
  return startsGroup(items, i) && name
    ? [run({ text: name, colorName: 'DARK2', bold: true, size })]
    : [];
}

// Each milestone's use case (its own `solution`, else its key's group, else the pillar L1 it is
// under), with use cases in the order of `groups` and each one's launches newest first.
function orderMilestones(data: Review): MilestoneRow[] {
  const home = new Map<string, string>();
  for (const l1 of data.initiatives) {
    for (const c of l1.capabilities) if (!home.has(c.key)) home.set(c.key, l1.name.trim());
  }
  for (const g of data.groups || []) for (const k of g.l2s) home.set(k, g.name.trim());
  const names = (data.groups || []).map((g) => g.name.trim());
  const rows = data.milestones.map((m, at) => ({
    ...m,
    solution: isText(m.solution) ? m.solution.trim() : home.get(m.key) || '',
    at,
  }));
  const first = new Map<string, number>();
  for (const r of rows) if (!first.has(r.solution)) first.set(r.solution, first.size);
  const rank = (name: string) =>
    names.includes(name) ? names.indexOf(name) : names.length + (first.get(name) ?? 0);
  return rows.sort(
    (a, b) => rank(a.solution) - rank(b.solution) || b.date.localeCompare(a.date) || a.at - b.at
  );
}

function milestoneRequests(rows: readonly Row[]): DeckRequest[] {
  const target = (r: number, c: number): TextTarget => ({
    objectId: 's03_tb',
    cellLocation: { rowIndex: r, columnIndex: c },
  });
  const reqs = widthRequests('s03_tb', MILESTONE_COLUMN_WIDTHS);
  // The use case column is inserted empty, so only the template's own cells are cleared.
  headerRuns(MILESTONE_HEADER).forEach((runs, c) =>
    reqs.push(...writeRuns({ target: target(0, c), runs, clear: c > 0 }))
  );
  rows.forEach((cells, r) => {
    cells.forEach((runs, c) =>
      reqs.push(...writeRuns({ target: target(r + 1, c), runs, clear: r === 0 && c > 0 }))
    );
  });
  return reqs;
}

// The Jira key stays in review.json for the mapping; executives read the board's name only.
function boardRows(items: readonly BoardItem[]): Row[] {
  return items.map((it, i) => {
    const call = BOARD_CALLS[it.call];
    const said = isText(it.said)
      ? [run({ text: it.said.trim(), colorName: 'DARK2', bold: false, size: 8.5 })]
      : [];
    if (it.status) {
      const nl = said.length ? '\n' : '';
      said.push(
        run({
          text: `${nl}${it.status}`,
          colorName: BOARD_STATUS[it.status],
          bold: true,
          size: 8.5,
        })
      );
    }
    return [
      solutionCell({ items, i }),
      [run({ text: it.item.trim(), colorName: 'DARK2', bold: false, size: 8.5 })],
      said,
      [run({ text: it.now.trim(), colorName: 'DARK2', bold: false, size: 8.5 })],
      [
        run({ text: it.call, colorName: call.color, bold: call.bold, size: 8.5 }),
        run({ text: `\n${it.next.trim()}`, colorName: 'DARK2', bold: false, size: 8.5 }),
      ],
    ];
  });
}

function solutionRows(items: readonly Effort[]): Row[] {
  return items.map((it, i) => [
    solutionCell({ items, i }),
    [run({ text: it.effort.trim(), colorName: 'DARK2', bold: false, size: 8.5 })],
    [run({ text: HEALTH_LABELS[it.health], colorName: HEALTH[it.health], bold: true, size: 8.5 })],
    [run({ text: it.now.trim(), colorName: 'DARK2', bold: false, size: 8.5 })],
    isText(it.next)
      ? [run({ text: it.next.trim(), colorName: 'DARK2', bold: false, size: 8.5 })]
      : [],
  ]);
}

// Status text, colour, and the forecast cell for an ask. The forecast always names the average day
// and, when it has one, the optimistic day, because the verdict is the average against the need-by.
// Delivered, on time or late: the cone's verdict says so, or Jira has the ticket done.
function askDelivered(it: Ask): boolean {
  return it.verdict === 'delivered' || it.verdict === 'delivered_late' || it.state === 'delivered';
}

// The need-by day has passed and the ask is not delivered. The cone sets `overdue` whatever the
// verdict, so an epic with no child tickets past its day is Overdue too, not Unknown. An ask with
// no ticket, or one Jira did not return, says so instead.
function askOverdue(it: Ask): boolean {
  return (
    it.overdue === true &&
    it.state !== 'no_ticket' &&
    it.state !== 'not_found' &&
    !askDelivered(it) &&
    Boolean(parseDate(it.need_by))
  );
}

function askStatus(it: Ask): [string, string] {
  const verdict = it.verdict || '';
  if (it.state === 'no_ticket') return ['Ticket missing', 'ACCENT5'];
  if (it.state === 'not_found') return ['Ticket not found', 'ACCENT5'];
  if (verdict === 'delivered_late') return ['Delivered late', 'ACCENT5'];
  if (askDelivered(it)) return ['Delivered', 'ACCENT3'];
  if (askOverdue(it)) return ['Overdue', 'ACCENT5'];
  if (verdict === 'on_track') return ['On track', 'ACCENT1'];
  if (verdict === 'at_risk') {
    if (it.beyond_cone) return ['At risk · beyond cone', 'ACCENT5'];
    if (it.needs_optimistic) return ['At risk · needs optimistic', 'ACCENT2'];
    return ['At risk', 'ACCENT2'];
  }
  if (it.state === 'no_children') return ['No child tickets', 'ACCENT6'];
  if (it.state === 'no_history') return ['No velocity yet', 'ACCENT6'];
  return [parseDate(it.need_by) ? 'Unknown' : 'No need-by date', 'ACCENT6'];
}

function askForecast(it: Ask): string {
  if (isText(it.note)) return it.note.trim();
  const f: Forecast = it.forecast || {};
  // A delivered ask shows its done day whatever state the cone reported.
  if (askDelivered(it)) {
    return isText(it.delivered_on) && parseDate(it.delivered_on)
      ? `Done ${formatDate(it.delivered_on, 'day')}`
      : 'Done';
  }
  if (it.state === 'forecast' && isText(f.average) && parseDate(f.average)) {
    const opt =
      isText(f.earliest) && parseDate(f.earliest) ? ` · Opt ${formatDate(f.earliest, 'day')}` : '';
    return `Avg ${formatDate(f.average, 'day')}${opt}`;
  }
  if (it.state === 'not_epic') {
    return isText(it.due) && parseDate(it.due) ? `Due ${formatDate(it.due, 'day')}` : 'No due date';
  }
  if (it.state === 'no_children') return 'No child tickets yet';
  if (it.state === 'no_history') return 'No done tickets yet';
  if (it.state === 'no_ticket') return 'No ticket yet';
  if (it.state === 'not_found') return 'Jira did not return it';
  return '—';
}

// The urgency of an ask: out of reach even optimistically, then at risk, then no ticket to forecast
// from, then unknown, then on track, then delivered.
function askRank(it: Ask): number {
  if (it.state === 'no_ticket' || it.state === 'not_found') return ASK_RANK.missing;
  if (askOverdue(it)) return ASK_RANK.beyond_cone;
  if (it.verdict === 'at_risk') return it.beyond_cone ? ASK_RANK.beyond_cone : ASK_RANK.at_risk;
  if (it.verdict === 'delivered_late') return ASK_RANK.delivered_late;
  if (askDelivered(it)) return ASK_RANK.delivered;
  if (it.verdict === 'on_track') return ASK_RANK.on_track;
  return ASK_RANK.unknown;
}

// Asks grouped by the pillar that asked, the most urgent pillar first and each pillar's asks by
// urgency and then need-by day; ties keep the order of review.json. Each row's `solution` is its
// asking pillar, so the first column and the group borders work as on the key efforts slide.
export function orderAsks(items: readonly Ask[]): AskRow[] {
  const blocks = new Map<string, AskRow[]>();
  items.forEach((it, at) => {
    const name = it.from.trim();
    let block = blocks.get(name);
    if (!block) {
      block = [];
      blocks.set(name, block);
    }
    block.push({ ...it, solution: name, at });
  });
  const byDay = (a: Ask, b: Ask) => (a.need_by || '9999').localeCompare(b.need_by || '9999');
  return [...blocks.values()]
    .map((rows, i) => {
      const sorted = [...rows].sort(
        (a, b) => askRank(a) - askRank(b) || byDay(a, b) || a.at - b.at
      );
      return { i, top: Math.min(...sorted.map(askRank)), rows: sorted };
    })
    .sort((a, b) => a.top - b.top || a.i - b.i)
    .flatMap((b) => b.rows);
}

// The need-by day stands out in amber when the average day is after it (only the optimistic day
// reaches it), and in red when even that day misses it.
function askNeedBy(it: Ask): Cell {
  if (!isText(it.need_by) || !parseDate(it.need_by))
    return [run({ text: '—', colorName: 'LIGHT2', bold: false, size: 8.5 })];
  const overdue = askOverdue(it);
  const late = overdue || it.verdict === 'at_risk' || it.verdict === 'delivered_late';
  const tone = it.beyond_cone || overdue || it.verdict === 'delivered_late' ? 'ACCENT5' : 'ACCENT2';
  return [
    run({
      text: formatDate(it.need_by, 'day'),
      colorName: late ? tone : 'DARK2',
      bold: late,
      size: 8.5,
    }),
  ];
}

function askRows(items: readonly AskRow[]): Row[] {
  return items.map((it, i) => {
    const [label, tone] = askStatus(it);
    const link = isText(it.cone_url) ? it.cone_url.trim() : '';
    return [
      solutionCell({ items, i }),
      [run({ text: it.ask.trim(), colorName: 'DARK2', bold: false, size: 8.5 })],
      askNeedBy(it),
      [run({ text: askForecast(it), colorName: 'DARK2', bold: false, size: 8.5 })],
      [run({ text: label, colorName: tone, bold: true, size: 8.5, link })],
    ];
  });
}

// A wider gap above the first row of each solution after the first, so groups stand apart.
function groupBorderRequests(tableId: string, items: readonly Grouped[]): DeckRequest[] {
  return items.slice(1).map((_it, j) => ({
    updateTableBorderProperties: {
      objectId: tableId,
      tableRange: { location: { rowIndex: j + 2, columnIndex: 0 }, rowSpan: 1, columnSpan: 5 },
      borderPosition: 'TOP',
      tableBorderProperties: {
        weight: { magnitude: startsGroup(items, j + 1) ? GROUP_GAP : ROW_GAP, unit: 'EMU' },
      },
      fields: 'weight',
    },
  }));
}

function widthRequests(tableId: string, widths: readonly number[]): DeckRequest[] {
  return widths.map((magnitude, c) => ({
    updateTableColumnProperties: {
      objectId: tableId,
      columnIndices: [c],
      tableColumnProperties: { columnWidth: { magnitude, unit: 'EMU' } },
      fields: 'columnWidth',
    },
  }));
}

function headerRuns(labels: readonly string[]): Cell[] {
  return labels.map((label) =>
    label ? [run({ text: label, colorName: 'DARK2', bold: true, size: 8.5 })] : []
  );
}

function mergeHeaderRequest(tableId: string, merge: Merge): DeckRequest {
  return {
    mergeTableCells: {
      objectId: tableId,
      tableRange: {
        location: { rowIndex: 0, columnIndex: merge.column },
        rowSpan: 1,
        columnSpan: merge.span,
      },
    },
  };
}

// A table on a copy of the product review slide: new widths, a new header, then the rows. A merged
// header cell's neighbours are emptied first, because merging keeps the text of every cell.
function copiedTableRequests({
  tableId,
  header,
  widths,
  body,
  merge,
}: {
  tableId: string;
  header: readonly string[];
  widths: readonly number[];
  body: readonly Row[];
  merge?: Merge;
}): DeckRequest[] {
  const reqs = widthRequests(tableId, widths);
  headerRuns(header).forEach((runs, c) => {
    const target = { objectId: tableId, cellLocation: { rowIndex: 0, columnIndex: c } };
    reqs.push(...writeRuns({ target, runs, clear: true }));
  });
  if (merge) reqs.push(mergeHeaderRequest(tableId, merge));
  body.forEach((cells, r) => {
    cells.forEach((runs, c) => {
      const target = { objectId: tableId, cellLocation: { rowIndex: r + 1, columnIndex: c } };
      reqs.push(...writeRuns({ target, runs, clear: r === 0 }));
    });
  });
  return reqs;
}

function boardRequests(items: readonly BoardItem[]): DeckRequest[] {
  return copiedTableRequests({
    tableId: 'bd_tb',
    header: BOARD_HEADER,
    widths: BOARD_COLUMN_WIDTHS,
    body: boardRows(items),
    merge: BOARD_HEADER_MERGE,
  });
}

/** One agenda line: what is discussed, how long, and on which slides. */
type AgendaRow = [label: string, time: string, slides: string];
export interface SlideEntry {
  number: number;
  objectId: string;
  label: string;
}

// The agenda is rewritten from the slide list, so numbering stays right when the board slide is in.
function agendaCells(rows: readonly AgendaRow[]): Row[] {
  return rows.map(([label, time, slides], r) => [
    [run({ text: String(r + 1), colorName: 'ACCENT1', bold: true, size: 11 })],
    [run({ text: label, colorName: 'DARK2', bold: true, size: 11 })],
    [run({ text: time, colorName: 'DARK2', bold: false, size: 11 })],
    [run({ text: slides, colorName: 'DARK2', bold: false, size: 11 })],
  ]);
}

function agendaRequests(rows: readonly AgendaRow[], templateRows: number): DeckRequest[] {
  const reqs: DeckRequest[] = [];
  agendaCells(rows).forEach((cells, r) => {
    cells.forEach((runs, c) => {
      const target = { objectId: 's02_tb', cellLocation: { rowIndex: r + 1, columnIndex: c } };
      reqs.push(...writeRuns({ target, runs, clear: r < templateRows }));
    });
  });
  return reqs;
}

// Agenda rows from the slide list: short name, time, and slide numbers.
function agendaRows({
  slides,
  keyTopicCount,
  pillar = '',
}: {
  slides: readonly SlideEntry[];
  keyTopicCount: number;
  pillar?: string;
}): AgendaRow[] {
  const at = (page: string) => {
    const slide = slides.find((sl) => sl.objectId === page);
    return slide ? slide.number : null;
  };
  const span = (list: readonly SlideEntry[]) => {
    const a = list[0]?.number;
    const b = list.at(-1)?.number;
    return a === b ? String(a) : `${a}–${b}`;
  };
  const kts = slides.filter((sl) => /^kt\d_pg$/.test(sl.objectId));
  const appendix = slides.filter(
    (sl) => sl.objectId === 's12_pg' || /^l1_\d{2}_pg$/.test(sl.objectId)
  );
  const rows: AgendaRow[] = [['Shipped since last review', '~10 min', String(at('s03_pg'))]];
  // The agenda table fits eight rows, so the copied slides (board, key efforts, asks) share one
  // row whenever two or more are present; one alone keeps its own row.
  const copies = slides.filter((sl) => [...COPIED_PAGES, ASKS_PAGE].includes(sl.objectId));
  const asksName = pillar ? `asks of ${pillar}` : 'asks';
  if (copies.length >= 2) {
    const has = (page: string) => copies.some((sl) => sl.objectId === page);
    const parts = [
      has(BOARD_PAGE) ? 'board roadmap' : '',
      has(SOLUTION_PAGE) ? 'key efforts' : '',
      has(ASKS_PAGE) ? asksName : '',
    ].filter(Boolean);
    const label = `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;
    rows.push([label.charAt(0).toUpperCase() + label.slice(1), '~10 min', span(copies)]);
  } else if (at(BOARD_PAGE)) rows.push(['Board roadmap check', '~10 min', String(at(BOARD_PAGE))]);
  else if (at(SOLUTION_PAGE)) {
    rows.push(['Key efforts by solution', '~5 min', String(at(SOLUTION_PAGE))]);
  } else if (at(ASKS_PAGE)) {
    rows.push([pillar ? `Asks of ${pillar}` : 'Asks', '~5 min', String(at(ASKS_PAGE))]);
  }
  rows.push(["Last review's actions", '~5 min', String(at('s04_pg'))]);
  if (kts.length) {
    const label = keyTopicCount ? `Key topics (${keyTopicCount})` : 'Key topics';
    rows.push([label, '~30 min', span(kts)]);
  }
  rows.push(
    ['Product reviews', '~5 min', String(at('s10_pg'))],
    ['Demo candidates', '~5 min', String(at('dm_pg'))],
    ["Today's actions", '~5 min', String(at('s11_pg'))],
    ['Appendix: L1/L2 hierarchy', 'Reference', span(appendix)]
  );
  return rows;
}

function pageOf(shapeId: string): string {
  return `${shapeId.slice(0, shapeId.lastIndexOf('_'))}_pg`;
}

function templateText(id: string): string {
  const row = SHORT_TEXT.find(([shapeId]) => shapeId === id);
  if (!row) throw new Error(`no template text for ${id}`);
  return row[1];
}

interface OwnedText {
  id: string;
  template: string;
  short: string;
  page: string;
}

// Every owned text shape with its template text and the text the builder writes there.
function ownedText({
  data,
  hasBoard,
  hasSolutions,
  hasAsks,
  l1Pages,
}: {
  data: Review;
  hasBoard: boolean;
  hasSolutions: boolean;
  hasAsks: boolean;
  l1Pages: readonly string[];
}): OwnedText[] {
  const list = SHORT_TEXT.map(([id, template, short]) => ({ id, template, short }));
  if (hasBoard && data.board) {
    list.push(
      { id: 'bd_ti', template: templateText('s10_ti'), short: 'Board Roadmap Check' },
      {
        id: 'bd_su',
        template: templateText('s10_su'),
        short: `Pillar work represented on the ${data.board.update.trim()}.`,
      }
    );
  }
  if (hasSolutions) {
    list.push(
      { id: 'sl_ti', template: templateText('s10_ti'), short: 'Key Efforts by Solution' },
      {
        id: 'sl_su',
        template: templateText('s10_su'),
        short: `Pillar work the ${data.board ? data.board.update.trim() : 'board deck'} doesn't show.`,
      }
    );
  }
  if (hasAsks && data.asks) {
    const more = (data.asks.not_committed || []).length;
    list.push(
      { id: 'ak_ti', template: templateText('s10_ti'), short: `Asks of ${data.pillar.trim()}` },
      {
        id: 'ak_su',
        template: templateText('s10_su'),
        short: `Committed asks from other pillars, against their need-by dates.${
          more ? ` ${more} more logged, not committed.` : ''
        }`,
      }
    );
  }
  list.push({ id: 's12_su', template: APPENDIX_NOTE, short: APPENDIX_NOTE });
  for (const page of l1Pages) {
    list.push({ id: page.replace(/_pg$/, '_eb'), template: L1_EYEBROW, short: L1_EYEBROW });
  }
  return list.map((t) => ({ ...t, page: pageOf(t.id) }));
}

function swapReq({ page, from, to }: { page: string; from: string; to: string }): {
  replaceAllText: ReplaceAllText;
} {
  return {
    replaceAllText: {
      containsText: { text: from, matchCase: true },
      replaceText: to,
      pageObjectIds: [page],
    },
  };
}

function conciseRequests({
  data,
  hasBoard,
  hasSolutions,
  hasAsks,
  l1Pages,
}: {
  data: Review;
  hasBoard: boolean;
  hasSolutions: boolean;
  hasAsks: boolean;
  l1Pages: readonly string[];
}): DeckRequest[] {
  const reqs: DeckRequest[] = [];
  for (const t of ownedText({ data, hasBoard, hasSolutions, hasAsks, l1Pages: [] })) {
    if (t.template !== t.short) reqs.push(swapReq({ page: t.page, from: t.template, to: t.short }));
  }
  for (const page of l1Pages) reqs.push(swapReq({ page, from: L1_EYEBROW_KEY, to: '' }));
  for (let n = 1; n <= KT_COUNT; n++) {
    for (const [from, to] of KT_SWAPS) reqs.push(swapReq({ page: `kt${n}_pg`, from, to }));
  }
  return reqs;
}

// The speaker notes block for each slide: the sources the gray notes used to name, then every
// Jira key behind the slide, one "name: key" line each.
function notesBlocks(data: Review, pageIds: readonly string[]): Map<string, string> {
  const values = tokenValues(data);
  const asOf = values.JIRA_AS_OF;
  const lines = (...rows: string[]) => [NOTES_HEADING, ...rows.filter(isText)].join('\n');
  const keyed = (name: string, keys: readonly string[]) => `${name.trim()}: ${keys.join(', ')}`;
  const shipped = orderMilestones(data);
  const owed = shipped.filter((m) => !isText(m.evidence)).map((m) => m.l2.trim());
  const blocks = new Map<string, string>();
  blocks.set(
    's03_pg',
    lines(
      `Dates from Jira, ${asOf}.`,
      owed.length ? `No data or customer feedback yet: ${owed.join(', ')}.` : '',
      ...shipped.map((m) => keyed(m.l2, [m.key]))
    )
  );
  const board = data.board;
  if (board) {
    blocks.set(
      BOARD_PAGE,
      lines(
        `Current representation from the ${board.update.trim()}; Status from Jira and the prep meetings; Action is the call and the line for the next board update.`,
        ...board.items.map((it) =>
          boardKeys(it).length
            ? keyed(it.item, boardKeys(it))
            : `${it.item.trim()}: another team's item, no pillar L2`
        )
      )
    );
  }
  if (data.solutions) {
    const shown = new Set([
      ...data.solutions.flatMap((r) => r.l2s),
      ...(board ? board.items.flatMap(boardKeys) : []),
    ]);
    const hidden = (data.groups || [])
      .map((g) => ({ name: g.name, keys: g.l2s.filter((k) => !shown.has(k)) }))
      .filter((g) => g.keys.length);
    blocks.set(
      SOLUTION_PAGE,
      lines(
        `Status from Jira, ${asOf}.`,
        ...orderEfforts(data.solutions, data.groups).map((r) => keyed(r.effort, r.l2s)),
        hidden.length ? 'Not on the board or key efforts slides:' : '',
        ...hidden.map((g) => keyed(g.name, g.keys))
      )
    );
  }
  if (data.asks) {
    const items = orderAsks(data.asks.items);
    const missing = items.filter((r) => r.state === 'no_ticket').map((r) => r.ask.trim());
    blocks.set(
      ASKS_PAGE,
      lines(
        `Asks from the P&T Pillar to Pillar Asks List; need-by days from that sheet, dates and status from Jira (${asOf}), forecast from the Cone of Probability. On track means the cone's average day is on or before the need-by day.`,
        ...items.map((r) =>
          keyed(`${r.ask} (${r.from.trim()})`, [r.l2, ...(r.ticket ? [r.ticket] : [])])
        ),
        missing.length ? `No dependency ticket yet: ${missing.join(', ')}.` : '',
        ...(data.asks.not_committed || []).map((n) =>
          [
            `Logged, not committed: ${n.ask.trim()} (${n.from.trim()}`,
            isText(n.quarter) ? `, ${n.quarter.trim()}` : '',
            isText(n.status) ? `, ${n.status.trim()}` : '',
            ')',
          ].join('')
        )
      )
    );
  }
  if (data.previous_actions.length) {
    blocks.set('s04_pg', lines(`From the ${values.PREV_REVIEW_DATE} review's actions slide.`));
  }
  blocks.set('s10_pg', lines('From the Product Review Sign-Up Sheet, all tabs.'));
  blocks.set('dm_pg', lines('Leads confirm each candidate and presenter.'));
  blocks.set(
    's11_pg',
    lines(
      `The next review starts from this list. Session ID: ${values.PILLAR} ${values.SESSION_DATE}.`
    )
  );
  data.initiatives.forEach((l1, i) => {
    blocks.set(
      l1Ids(i).page,
      lines(
        `Health and C0/EAP/GA dates from Jira (${asOf}). C0 = Customer Zero, EAP = early access, GA = general availability.`,
        keyed(l1.name, [l1.key]),
        ...l1.capabilities.map((c) => keyed(c.name, [c.key])),
        (l1.excluded || []).length ? 'Linked to this L1 in Jira but owned by another pillar:' : '',
        ...(l1.excluded || []).map((x) => `${keyed(x.name, [x.key])} (${x.owner.trim()})`)
      )
    );
  });
  return new Map([...blocks].filter(([id]) => pageIds.includes(id)));
}

// Where the builder's block starts in a slide's notes, or -1.
function notesStart(text: string): number {
  let at = 0;
  for (const line of text.split('\n')) {
    if (line === NOTES_HEADING) return at;
    at += line.length + 1;
  }
  return -1;
}

interface TableRowTypes {
  milestones: MilestoneRow;
  previous_actions: PreviousAction;
  product_reviews: ProductReview;
  demo_candidates: DemoCandidate;
}
interface RowBuilder<T> {
  build: (row: T, i: number, items: readonly T[]) => Row;
  cols: number;
  size: number;
  emptyCol?: number;
}
const ROW_BUILDERS: { [K in TableKey]: RowBuilder<TableRowTypes[K]> } = {
  milestones: { build: milestoneRow, cols: 5, size: 8, emptyCol: 1 },
  previous_actions: { build: actionRow, cols: 4, size: 8 },
  product_reviews: { build: reviewRow, cols: 5, size: 8.5 },
  demo_candidates: { build: demoRow, cols: 5, size: 8.5 },
};

function tableRows<K extends TableKey>(key: K, items: readonly TableRowTypes[K][]): Row[] {
  const { build, cols, size, emptyCol = 0 }: RowBuilder<TableRowTypes[K]> = ROW_BUILDERS[key];
  if (items.length === 0) {
    const row: Row = [];
    for (let c = 0; c < cols; c++) {
      if (c < emptyCol) row.push([]);
      else
        row.push([
          run({
            text: c === emptyCol ? EMPTY_ROW[key] : '—',
            colorName: 'LIGHT2',
            bold: false,
            size,
          }),
        ]);
    }
    return [row];
  }
  return items.map((it, i) => build(it, i, items));
}

function tableRequests<K extends TableKey>(
  key: K,
  items: readonly TableRowTypes[K][]
): DeckRequest[] {
  const tableObjectId = TABLES[key];
  const reqs: DeckRequest[] = [];
  tableRows(key, items).forEach((cells, r) => {
    cells.forEach((runs, c) => {
      const target = { objectId: tableObjectId, cellLocation: { rowIndex: r + 1, columnIndex: c } };
      reqs.push(...writeRuns({ target, runs, clear: r === 0 }));
    });
  });
  return reqs;
}

function l1Ids(index: number): { prefix: string; page: string; ids: Record<string, string> } {
  const prefix = `l1_${String(index + 1).padStart(2, '0')}`;
  const ids: Record<string, string> = { [L1_PAGE]: `${prefix}_pg` };
  for (const el of L1_ELEMENTS) ids[`s13_${el}`] = `${prefix}_${el}`;
  return { prefix, page: `${prefix}_pg`, ids };
}

function capabilityLists(caps: readonly Capability[]): { fc: Run[]; sc: Run[]; ac: Run[] } {
  if (caps.length === 0) {
    return {
      fc: [
        run({
          text: 'No L2 capabilities linked in Jira',
          colorName: 'LIGHT2',
          bold: false,
          size: 8,
        }),
      ],
      sc: [run({ text: '—', colorName: 'LIGHT2', bold: false, size: 8 })],
      ac: [run({ text: '—', colorName: 'LIGHT2', bold: false, size: 8 })],
    };
  }
  const shown = caps.length > MAX_CAPS ? caps.slice(0, MAX_CAPS - 1) : caps;
  const fc: Run[] = [];
  const sc: Run[] = [];
  const ac: Run[] = [];
  shown.forEach((c, i) => {
    const nl = i ? '\n' : '';
    fc.push(
      run({ text: `${nl}${normalizeInlineText(c.name)}`, colorName: 'DARK2', bold: false, size: 8 })
    );
    sc.push(run({ text: `${nl}● `, colorName: HEALTH[c.health], bold: false, size: 8 }));
    sc.push(
      run({
        text: truncate(c.status.trim(), LIMITS.capStatus),
        colorName: 'DARK2',
        bold: false,
        size: 8,
      })
    );
    ac.push(run({ text: `${nl}—%`, colorName: 'DARK2', bold: false, size: 8 }));
  });
  if (caps.length > shown.length) {
    fc.push(
      run({
        text: `\n+${caps.length - shown.length} more L2s in Jira`,
        colorName: 'LIGHT2',
        bold: false,
        size: 8,
      })
    );
    sc.push(run({ text: '\n ', colorName: 'LIGHT2', bold: false, size: 8 }));
    ac.push(run({ text: '\n ', colorName: 'LIGHT2', bold: false, size: 8 }));
  }
  return { fc, sc, ac };
}

// The allocation the deck shows beside each L2 name. A name listed twice, or a column whose
// line count differs from the name list, cannot be paired and carries nothing.
function typedAllocations(names: string, allocations: string): Map<string, string> {
  const nameLines = names.split('\n');
  const allocLines = allocations.split('\n');
  const typed = new Map<string, string>();
  if (nameLines.length !== allocLines.length) return typed;
  const repeated = new Set(nameLines.filter((n, i) => nameLines.indexOf(n) !== i));
  nameLines.forEach((n, i) => {
    const alloc = allocLines[i];
    if (!repeated.has(n) && alloc !== undefined) typed.set(n, alloc);
  });
  return typed;
}

// The allocation column for a name list: each name keeps the text typed beside it, and a
// name new to the list gets the builder's placeholder.
function allocationRuns({
  names,
  typed,
  builtNames,
  builtRuns,
}: {
  names: readonly string[];
  typed: ReadonlyMap<string, string>;
  builtNames: readonly string[];
  builtRuns: readonly Run[];
}): Run[] {
  const lines = runLines(builtRuns);
  return names.map((n, i) => {
    const built = lines[builtNames.indexOf(n)];
    const text = typed.get(n) ?? (built ? built.text : '—%');
    return run({
      text: `${i ? '\n' : ''}${text}`,
      colorName: built ? built.color : 'DARK2',
      bold: false,
      size: 8,
    });
  });
}

// One entry per line of a one-run-per-line list, without the leading line break.
function runLines(runs: readonly Run[]): Run[] {
  return runs.map((r) => ({ ...r, text: r.text.replace(/^\n/, '') }));
}

export interface GroupPlan {
  name: string;
  board: string[];
  keyEfforts: string[];
  notShown: string[];
}

// Each group with its rows on the board and key efforts slides, and the keys neither shows.
function groupPlan(data: Review): GroupPlan[] {
  return (data.groups || []).map((g) => {
    const name = g.name.trim();
    const board = data.board ? data.board.items.filter((it) => it.solution.trim() === name) : [];
    const efforts = (data.solutions || []).filter((r) => r.solution.trim() === name);
    const shown = new Set([...board.flatMap(boardKeys), ...efforts.flatMap((r) => r.l2s)]);
    return {
      name,
      board: board.map((it) => it.item.trim()),
      keyEfforts: efforts.map((r) => r.effort.trim()),
      notShown: g.l2s.filter((k) => !shown.has(k)),
    };
  });
}

export interface KeyTopicPlan {
  slide: string;
  title: string;
  source: string;
  prompts: KtKey[];
}

function keyTopicPlan(topics: readonly KeyTopic[]): KeyTopicPlan[] {
  return topics.map((t, i) => ({
    slide: `kt${i + 1}_pg`,
    title: t.title.trim(),
    source: t.source.trim(),
    prompts: KT_FIELDS.filter(([, f]) => !isText(t[f.key])).map(([, f]) => f.key),
  }));
}

type TokenValues = {
  PILLAR_UPPER: string;
  PILLAR: string;
  REVIEW_DATE_LONG: string;
  REVIEW_DATE_SHORT: string;
  SESSION_DATE: string;
  PREV_REVIEW_DATE: string;
  JIRA_AS_OF: string;
  QUARTER: string;
  PM_LEAD: string;
  ENG_LEAD: string;
  UX_LEAD: string;
  TPM_LEAD: string;
  LEADERSHIP: string;
};

function tokenValues(data: Review): TokenValues {
  return {
    PILLAR_UPPER: data.pillar.trim().toUpperCase(),
    PILLAR: data.pillar.trim(),
    REVIEW_DATE_LONG: formatDate(data.review_date, 'long'),
    REVIEW_DATE_SHORT: formatDate(data.review_date, 'short'),
    SESSION_DATE: data.review_date,
    PREV_REVIEW_DATE: formatDate(data.previous_review_date, 'short'),
    JIRA_AS_OF: formatDate(data.jira_as_of, 'short'),
    QUARTER: data.quarter.trim(),
    PM_LEAD: data.leads.pm.trim(),
    ENG_LEAD: data.leads.eng.trim(),
    UX_LEAD: data.leads.ux.trim(),
    TPM_LEAD: data.leads.tpm.trim(),
    LEADERSHIP: data.leadership.trim(),
  };
}

function fillTokens(text: string, values: { readonly [token: string]: string }): string {
  return text.replace(/\{\{([A-Z0-9_]+)\}\}/g, (m, name: string) => values[name] ?? m);
}

/** An error that carries every problem found, one line each. */
export type BuildError = Error & { errors: string[] };

function invalid(errors: string[]): BuildError {
  return Object.assign(new Error(errors.join('\n')), { errors });
}

function errorLines(err: unknown): string[] {
  if (err instanceof Error && 'errors' in err && isList(err.errors)) return err.errors.map(String);
  return [errorMessage(err)];
}

export interface AskPlan {
  committed: number;
  byStatus: Record<string, number>;
  needAttention: {
    ask: string;
    from: string;
    needBy: string;
    verdict: AskVerdict | null | undefined;
    needsOptimistic: boolean;
    beyondCone: boolean;
    overdue: boolean;
  }[];
  missingTickets: { ask: string; from: string; needBy: string }[];
  notCommitted: { ask: string; from: string; quarter: string; status: string }[];
}

// What the report and the pre-read message need to say about the asks slide: where each verdict
// landed, which asks need the TPM's attention, and which have no dependency ticket yet.
function askPlan(rows: readonly AskRow[], notCommitted: readonly NotCommitted[]): AskPlan {
  const byStatus: Record<string, number> = {};
  for (const r of rows) {
    const [label] = askStatus(r);
    byStatus[label] = (byStatus[label] || 0) + 1;
  }
  const brief = (r: Ask) => ({ ask: r.ask.trim(), from: r.from.trim(), needBy: r.need_by || '' });
  return {
    committed: rows.length,
    byStatus,
    needAttention: rows
      .filter((r) => askOverdue(r) || r.verdict === 'at_risk' || r.verdict === 'delivered_late')
      .map((r) => ({
        ...brief(r),
        verdict: r.verdict,
        needsOptimistic: Boolean(r.needs_optimistic),
        beyondCone: Boolean(r.beyond_cone),
        overdue: askOverdue(r),
      })),
    missingTickets: rows.filter((r) => r.state === 'no_ticket').map(brief),
    notCommitted: notCommitted.map((n) => ({
      ask: n.ask.trim(),
      from: n.from.trim(),
      quarter: isText(n.quarter) ? n.quarter.trim() : '',
      status: isText(n.status) ? n.status.trim() : '',
    })),
  };
}

// The pre-read is the deck itself, sent the business day before the review (weekends only; the
// builder does not know the company holidays).
function preReadPlan(reviewDate: string): { sendBy: string; sendByLabel: string } {
  const day = parseDate(reviewDate);
  if (!day) throw new Error(`not a YYYY-MM-DD date: ${reviewDate}`);
  do {
    day.setUTCDate(day.getUTCDate() - 1);
  } while (day.getUTCDay() === 0 || day.getUTCDay() === 6);
  const sendBy = day.toISOString().slice(0, 10);
  return { sendBy, sendByLabel: formatDate(sendBy, 'long') };
}

export interface Batch {
  label: string;
  pages: string[];
  requests: DeckRequest[];
}

/** What `buildDeck` returns: the batches for a new deck and what plan.json says about them. */
export interface NewDeck {
  title: string;
  templatePages: string[];
  slides: SlideEntry[];
  keyTopics: KeyTopicPlan[];
  groups: GroupPlan[];
  asks: AskPlan | null;
  preRead: { sendBy: string; sendByLabel: string };
  followUp: string;
  batches: Batch[];
}

function assertReview(input: unknown): asserts input is Review {
  const errors = validate(input);
  if (errors.length) throw invalid(errors);
}

export function buildDeck(input: unknown): NewDeck {
  assertReview(input);
  const data = input;

  const l1s = data.initiatives.map((l1, i) => ({ ...l1, ...l1Ids(i) }));
  const topics = data.key_topics || [];
  const board = data.board ? data.board.items : null;
  const solutions = data.solutions ? orderEfforts(data.solutions, data.groups) : null;
  const asks = data.asks ? orderAsks(data.asks.items) : null;
  const milestones = orderMilestones(data);
  const fixedSlides = FIXED_SLIDES + (board ? 1 : 0) + (solutions ? 1 : 0) + (asks ? 1 : 0);
  const lastSlide = fixedSlides + l1s.length;
  // Batch 1: structure. Duplicates land right after the original, so add them last-first.
  // The board and key effort slides are copied before any row goes into the product review
  // table they copy, then moved after the milestones in that order.
  const structure: DeckRequest[] = [];
  const copies = [
    { rows: board, pageId: BOARD_PAGE, objectIds: BOARD_IDS, tableObjectId: 'bd_tb' },
    { rows: solutions, pageId: SOLUTION_PAGE, objectIds: SOLUTION_IDS, tableObjectId: 'sl_tb' },
    { rows: asks, pageId: ASKS_PAGE, objectIds: ASKS_IDS, tableObjectId: 'ak_tb' },
  ].flatMap(({ rows, ...copy }) => (rows ? [{ rows, ...copy }] : []));
  copies.forEach(({ rows, pageId, objectIds, tableObjectId }, i) => {
    structure.push({ duplicateObject: { objectId: 's10_pg', objectIds: { ...objectIds } } });
    structure.push({ updateSlidesPosition: { slideObjectIds: [pageId], insertionIndex: 3 + i } });
    if (rows.length > 1) {
      structure.push({
        insertTableRows: {
          tableObjectId,
          cellLocation: { rowIndex: 1, columnIndex: 0 },
          insertBelow: true,
          number: rows.length - 1,
        },
      });
    }
  });
  // The board, key efforts, and asks slides share one agenda row when two or more are present.
  const agendaExtra = board || solutions || asks ? 1 : 0;
  if (agendaExtra) {
    structure.push({
      insertTableRows: {
        tableObjectId: 's02_tb',
        cellLocation: { rowIndex: AGENDA_TEMPLATE_ROWS, columnIndex: 0 },
        insertBelow: true,
        number: agendaExtra,
      },
    });
  }
  structure.push({
    insertTableColumns: {
      tableObjectId: 's03_tb',
      cellLocation: { rowIndex: 0, columnIndex: 0 },
      insertRight: false,
      number: 1,
    },
  });
  for (const key of TABLE_KEYS) {
    const tableObjectId = TABLES[key];
    const n = Math.max(1, data[key].length);
    if (n > 1) {
      structure.push({
        insertTableRows: {
          tableObjectId,
          cellLocation: { rowIndex: 1, columnIndex: 0 },
          insertBelow: true,
          number: n - 1,
        },
      });
    }
  }
  for (const l1 of [...l1s].reverse()) {
    structure.push({ duplicateObject: { objectId: L1_PAGE, objectIds: l1.ids } });
  }
  structure.push({ deleteObject: { objectId: L1_PAGE } });
  // The gray notes go after the copies are made, so every copy loses its note too.
  const footnotes = [
    ...FOOTNOTES,
    ...copies.map(({ objectIds }) => objectIds.s10_nt),
    ...l1s.map((l1) => `${l1.prefix}_src`),
  ];
  for (const objectId of footnotes) structure.push({ deleteObject: { objectId } });

  const deck: Record<DeckToken, string> = {
    ...tokenValues(data),
    KEY_TOPIC_LIST: topics.length
      ? topics.map((t) => t.title.trim()).join('; ')
      : KT_PLACEHOLDERS.list,
    APPENDIX_SLIDES: `${fixedSlides}–${lastSlide}`,
  };
  const tokens = DECK_TOKENS.map((t) => replace({ token: t, value: deck[t] }));
  for (let n = 1; n <= KT_COUNT; n++) {
    const topic = topics[n - 1];
    const values: Record<KtToken, string> = { ...KT_PLACEHOLDERS, KT_TITLE: `[Key topic ${n}]` };
    if (topic) {
      values.KT_TITLE = topic.title.trim();
      for (const [token, f] of KT_FIELDS) {
        values[token] = or(topic[f.key], KT_PLACEHOLDERS[token]);
      }
    }
    for (const token of KT_TOKENS)
      tokens.push(replace({ token, value: values[token], pageObjectIds: [`kt${n}_pg`] }));
  }
  for (const l1 of l1s) {
    const values: Record<L1Token, string> = {
      L1_KEY: l1.key,
      L1_NAME: truncate(l1.name.trim(), LIMITS.l1Name),
      L1_TAGLINE: truncate(or(l1.tagline, ''), LIMITS.tagline),
      L1_VISION: truncate(or(l1.vision, 'Vision not documented in Jira.'), LIMITS.vision),
      L1_PM: or(l1.pm, '—'),
      L1_ENG: or(l1.eng, '—'),
      L1_UXD: or(l1.uxd, '—'),
      L1_TPM: or(l1.tpm, '—'),
      L1_NORTH_STAR: truncate(or(l1.north_star, 'Not documented in Jira.'), LIMITS.northStar),
      L1_ALLOC: '—%',
    };
    for (const token of L1_TOKENS)
      tokens.push(replace({ token, value: values[token], pageObjectIds: [l1.page] }));
  }

  const appendix: DeckRequest[] = [];
  for (const l1 of l1s) {
    const lists = capabilityLists(l1.capabilities);
    appendix.push(
      ...writeRuns({ target: { objectId: `${l1.prefix}_fc` }, runs: lists.fc, clear: true })
    );
    appendix.push(
      ...writeRuns({ target: { objectId: `${l1.prefix}_ac` }, runs: lists.ac, clear: true })
    );
    appendix.push(
      ...writeRuns({ target: { objectId: `${l1.prefix}_sc` }, runs: lists.sc, clear: true })
    );
  }

  const pages: (readonly [string, string])[] = [
    ['s01_pg', 'Title'],
    ['s02_pg', 'Agenda'],
    ['s03_pg', 'Shipped since last review'],
    ...(board ? [[BOARD_PAGE, 'Board roadmap check'] as const] : []),
    ...(solutions ? [[SOLUTION_PAGE, 'Key efforts by solution'] as const] : []),
    ...(asks ? [[ASKS_PAGE, `Asks of ${data.pillar.trim()}`] as const] : []),
    ['s04_pg', "Last review's actions"],
    ...Array.from({ length: KT_COUNT }, (_, i) => i + 1).map((n) => {
      const topic = topics[n - 1];
      return [
        `kt${n}_pg`,
        topic
          ? `Key topic ${n}: ${topic.title.trim()}`
          : `Key topic ${n} (placeholder for the TPM)`,
      ] as const;
    }),
    ['s10_pg', 'Product reviews'],
    ['dm_pg', 'Demo candidates'],
    ['s11_pg', "Today's actions"],
    ['s12_pg', 'Appendix divider'],
    ...l1s.map((l1) => [l1.page, `Appendix: ${l1.key} ${l1.name.trim()}`] as const),
  ];
  const slides = pages.map(([objectId, label], i) => ({ number: i + 1, objectId, label }));

  const agenda = agendaRows({ slides, keyTopicCount: topics.length, pillar: data.pillar.trim() });

  const batches: Batch[] = [
    { label: 'structure: table rows and appendix slides', pages: [], requests: structure },
    {
      label: 'shorter slide text',
      pages: [],
      requests: conciseRequests({
        data,
        hasBoard: Boolean(board),
        hasSolutions: Boolean(solutions),
        hasAsks: Boolean(asks),
        l1Pages: l1s.map((l1) => l1.page),
      }),
    },
    { label: 'tokens on every slide', pages: [], requests: tokens },
    {
      label: 'agenda',
      pages: ['s02_pg'],
      requests: agendaRequests(agenda, AGENDA_TEMPLATE_ROWS),
    },
    {
      label: 'milestones table',
      pages: ['s03_pg'],
      requests: milestoneRequests(tableRows('milestones', milestones)),
    },
    ...(board
      ? [{ label: 'board roadmap table', pages: [BOARD_PAGE], requests: boardRequests(board) }]
      : []),
    ...(solutions
      ? [
          {
            label: 'key efforts table',
            pages: [SOLUTION_PAGE],
            requests: copiedTableRequests({
              tableId: 'sl_tb',
              header: SOLUTION_HEADER,
              widths: SOLUTION_COLUMN_WIDTHS,
              body: solutionRows(solutions),
            }),
          },
        ]
      : []),
    ...(asks
      ? [
          {
            label: 'asks table',
            pages: [ASKS_PAGE],
            requests: copiedTableRequests({
              tableId: 'ak_tb',
              header: ASK_HEADER,
              widths: ASK_COLUMN_WIDTHS,
              body: askRows(asks),
            }),
          },
        ]
      : []),
    {
      label: 'previous actions table',
      pages: ['s04_pg'],
      requests: tableRequests('previous_actions', data.previous_actions),
    },
    {
      label: 'product review table',
      pages: ['s10_pg'],
      requests: tableRequests('product_reviews', data.product_reviews),
    },
    {
      label: 'demo candidates table',
      pages: ['dm_pg'],
      requests: tableRequests('demo_candidates', data.demo_candidates),
    },
    { label: 'appendix L2 lists', pages: l1s.map((l1) => l1.page), requests: appendix },
  ];
  // Border weights go last, in their own batch, so text never waits on them.
  const groups = [
    ...groupBorderRequests('s03_tb', milestones),
    ...(board ? groupBorderRequests('bd_tb', board) : []),
    ...(solutions ? groupBorderRequests('sl_tb', solutions) : []),
    ...(asks ? groupBorderRequests('ak_tb', asks) : []),
  ];
  if (groups.length) {
    batches.push({
      label: 'row groups',
      pages: [
        's03_pg',
        ...(board ? [BOARD_PAGE] : []),
        ...(solutions ? [SOLUTION_PAGE] : []),
        ...(asks ? [ASKS_PAGE] : []),
      ],
      requests: groups,
    });
  }

  return {
    title: `${data.pillar.trim()} Pillar Review ${formatDate(data.review_date, 'title')}`,
    templatePages: TEMPLATE_PAGES,
    slides,
    keyTopics: keyTopicPlan(topics),
    groups: groupPlan(data),
    asks: asks ? askPlan(asks, data.asks?.not_committed || []) : null,
    preRead: preReadPlan(data.review_date),
    followUp:
      'Read the deck and run update mode with --only notes to fill the speaker notes: a new deck has no notes ids until it exists.',
    batches,
  };
}

// ── Update mode: refresh a deck the skill already built, in place ──
//
// The agent reads the deck with read_presentation and saves the result as the snapshot. The
// builder compares the snapshot's text with review.json and writes only what differs, so the
// TPM's other edits stay. Every overwrite is listed in plan.json `changes` for the TPM to approve;
// refs passed in `keep` are left as they are. Text is compared, not styles.

export type Section =
  | 'text'
  | 'agenda'
  | 'milestones'
  | 'board'
  | 'solutions'
  | 'asks'
  | 'previous_actions'
  | 'key_topics'
  | 'product_reviews'
  | 'demo_candidates'
  | 'appendix'
  | 'notes';
export const UPDATE_SECTIONS: readonly Section[] = [
  'text',
  'agenda',
  'milestones',
  'board',
  'solutions',
  'asks',
  'previous_actions',
  'key_topics',
  'product_reviews',
  'demo_candidates',
  'appendix',
  'notes',
];
const UPDATE_PAGES = ['s02_pg', 's03_pg', 's04_pg', 's10_pg', 'dm_pg', 's11_pg', 's12_pg'];
const SLIDE_LABELS: Record<string, string> = {
  s01_pg: 'Title',
  s02_pg: 'Agenda',
  s03_pg: 'Shipped since last review',
  [BOARD_PAGE]: 'Board roadmap check',
  [SOLUTION_PAGE]: 'Key efforts by solution',
  [ASKS_PAGE]: 'Asks of the pillar',
  s04_pg: "Last review's actions",
  s10_pg: 'Product reviews',
  dm_pg: 'Demo candidates',
  s11_pg: "Today's actions",
  s12_pg: 'Appendix divider',
};
const SHAPE_NAMES: Record<string, string> = {
  eb: 'eyebrow',
  ti: 'title',
  su: 'subtitle',
  nt: 'note',
  src: 'source line',
  fc: 'L2 list',
  sc: 'status list',
};
// Column widths come back from the API rounded, so a few EMU either way is a match.
const WIDTH_TOLERANCE = 1000;

// ── The read_presentation result the agent saves as the deck snapshot (references/slides_flow.md) ──

export interface SnapshotText {
  textElements?: { textRun?: { content?: string }; autoText?: { content?: string } }[];
}
export interface SnapshotCell {
  location?: { rowIndex?: number; columnIndex?: number };
  columnSpan?: number;
  text?: SnapshotText;
}
export interface SnapshotElement {
  objectId: string;
  shape?: { text?: SnapshotText };
  table?: {
    rows?: number;
    columns?: number;
    tableRows?: { tableCells?: SnapshotCell[] }[];
    tableColumns?: { columnWidth?: { magnitude?: number; unit?: string } }[];
  };
}
export interface SnapshotSlide {
  objectId: string;
  pageElements?: SnapshotElement[];
  slideProperties?: {
    notesPage?: {
      notesProperties?: { speakerNotesObjectId?: string };
      pageElements?: SnapshotElement[];
    };
  };
}
export interface Snapshot {
  presentationId?: string;
  revisionId?: string;
  title?: string;
  slides: SnapshotSlide[];
}

/** The deck as the update compares it: each page's shape text and table cells. */
interface TableModel {
  rows: string[][];
  covered?: Set<string>;
  widths: number[];
}
interface PageModel {
  id: string;
  shapes: Map<string, string>;
  tables: Map<string, TableModel>;
  notes: { id: string; text: string | null } | null;
}
interface DeckModel {
  title: string | null;
  presentationId: string | null;
  revisionId: string;
  pages: PageModel[];
}

function textOf(text: SnapshotText | undefined): string {
  const els = (text && text.textElements) || [];
  const all = els
    .map((e) => (e.textRun ? e.textRun.content : e.autoText ? e.autoText.content : ''))
    .join('');
  return all.endsWith('\n') ? all.slice(0, -1) : all;
}

function cellText(runs: readonly Run[]): string {
  return runs.map((r) => r.text).join('');
}

function isSnapshot(input: unknown): input is Snapshot {
  return !!input && typeof input === 'object' && isList(field(input, 'slides'));
}

function readSnapshot(input: unknown): DeckModel {
  if (!isSnapshot(input)) {
    throw invalid(['deck: expected the read_presentation result, with slides']);
  }
  const snapshot = input;
  if (!isText(snapshot.revisionId)) {
    throw invalid(['deck: revisionId is missing; read the deck with the fields in slides_flow.md']);
  }
  const pages = snapshot.slides.map((slide) => {
    const shapes = new Map<string, string>();
    const tables = new Map<string, TableModel>();
    for (const el of slide.pageElements || []) {
      const table = el.table;
      if (table) {
        // A merged cell hides the cells it covers: the API leaves them out of the row, so each
        // cell goes to its own column and the covered ones are recorded, empty.
        const covered = new Set<string>();
        const rows = (table.tableRows || []).map((row, r) => {
          const cells = row.tableCells || [];
          if (!cells.every((cell) => cell.location)) return cells.map((cell) => textOf(cell.text));
          const out = Array.from({ length: table.columns || cells.length }, () => '');
          for (const cell of cells) {
            const c = cell.location?.columnIndex || 0;
            out[c] = textOf(cell.text);
            for (let k = 1; k < (cell.columnSpan || 1); k++) covered.add(`${r}:${c + k}`);
          }
          return out;
        });
        tables.set(el.objectId, {
          rows,
          covered,
          widths: (table.tableColumns || []).map((c) => c.columnWidth?.magnitude || 0),
        });
      } else if (el.shape) {
        shapes.set(el.objectId, textOf(el.shape.text));
      }
    }
    // Speaker notes: null text means the read left them out, so they are not written.
    const np = slide.slideProperties?.notesPage;
    const notesId = np?.notesProperties?.speakerNotesObjectId;
    let notes: PageModel['notes'] = null;
    if (notesId) {
      const el = Array.isArray(np?.pageElements)
        ? np.pageElements.find((e) => e.objectId === notesId)
        : null;
      notes = { id: notesId, text: el ? textOf(el.shape?.text) : null };
    }
    return { id: slide.objectId, shapes, tables, notes };
  });
  return {
    title: isText(snapshot.title) ? snapshot.title : null,
    presentationId: isText(snapshot.presentationId) ? snapshot.presentationId : null,
    revisionId: snapshot.revisionId,
    pages,
  };
}

function pageStrings(page: PageModel): string[] {
  return [...page.shapes.values(), ...[...page.tables.values()].flatMap((t) => t.rows.flat())];
}

function count(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1;
}

// Mirrors a replaceAllText on the page so later steps compare against what the deck will hold.
function applySwap({ page, from, to }: { page: PageModel; from: string; to: string }): void {
  for (const [id, text] of page.shapes) page.shapes.set(id, text.split(from).join(to));
  for (const table of page.tables.values()) {
    table.rows = table.rows.map((row) => row.map((text) => text.split(from).join(to)));
  }
}

function moveSlide({
  pages,
  slide,
  insertionIndex,
}: {
  pages: PageModel[];
  slide: PageModel;
  insertionIndex: number;
}): void {
  const from = pages.indexOf(slide);
  pages.splice(from, 1);
  pages.splice(from < insertionIndex ? insertionIndex - 1 : insertionIndex, 0, slide);
}

function copyPage(page: PageModel, ids: Readonly<Record<string, string>>): PageModel {
  const id = (old: string) => ids[old] || old;
  return {
    id: id(page.id),
    notes: null,
    shapes: new Map([...page.shapes].map(([k, v]) => [id(k), v])),
    tables: new Map(
      [...page.tables].map(([k, t]) => [
        id(k),
        { rows: t.rows.map((r) => [...r]), widths: [...t.widths] },
      ])
    ),
  };
}

export interface UpdateOptions {
  keep?: readonly string[];
  only?: readonly string[] | null;
}
export interface Change {
  ref: string;
  slide?: number;
  where: string;
  before?: string;
  after: string;
}
export interface Kept {
  ref: string;
  slide?: number;
  where: string;
  deck?: string;
  review?: string;
}
export interface Skipped {
  ref: string;
  slide?: number;
  where: string;
  reason: string;
}

/** What `buildUpdate` returns: the batches that bring a built deck in line with review.json. */
export interface UpdateDeck {
  mode: 'update';
  title: string;
  presentationId: string | null;
  requiredRevisionId: string;
  slides: SlideEntry[];
  keyTopics: KeyTopicPlan[];
  groups: GroupPlan[];
  asks: AskPlan | null;
  changes: Change[];
  kept: Kept[];
  skipped: Skipped[];
  unusedKeep: string[];
  batches: Batch[];
}

interface TableOptions {
  header?: Cell[];
  widths?: readonly number[];
  merge?: Merge | null;
  names?: readonly string[] | null;
}

export function buildUpdate({
  input,
  snapshot,
  options = {},
}: {
  input: unknown;
  snapshot: unknown;
  options?: UpdateOptions;
}): UpdateDeck {
  assertReview(input);
  const data = input;
  const only: readonly string[] = options.only || UPDATE_SECTIONS;
  const unknown = only.filter((s) => !UPDATE_SECTIONS.some((section) => section === s));
  if (unknown.length) throw invalid([`only: unknown section ${unknown.join(', ')}`]);
  const want = (section: Section) => only.includes(section);
  const keep = new Set(options.keep || []);
  const used = new Set<string>();
  const deck = readSnapshot(snapshot);
  const page = (id: string) => deck.pages.find((p) => p.id === id);

  const problems: string[] = [];
  for (const id of UPDATE_PAGES) {
    if (!page(id)) problems.push(`deck: slide ${id} is missing; update a deck this skill built`);
  }
  const l1Pages = deck.pages.filter((p) => /^l1_\d{2}_pg$/.test(p.id));
  if (l1Pages.length !== data.initiatives.length) {
    problems.push(
      `deck: the appendix has ${l1Pages.length} L1 slides and review.json has ${data.initiatives.length}; build a new deck to change the L1 list`
    );
  } else {
    data.initiatives.forEach((l1, i) => {
      const p = l1Pages[i];
      if (!p) return;
      const eyebrow = p.shapes.get(p.id.replace(/_pg$/, '_eb')) || '';
      const title = p.shapes.get(p.id.replace(/_pg$/, '_ti')) || '';
      if (p.id !== l1Ids(i).page || !(eyebrow.includes(l1.key) || title === l1.name.trim())) {
        problems.push(`deck: appendix slide ${i + 1} is not ${l1.key}; keep the deck's L1 order`);
      }
    });
  }
  if (problems.length) throw invalid(problems);

  const changes: Change[] = [];
  const kept: Kept[] = [];
  const skipped: Skipped[] = [];
  const structure: DeckRequest[] = [];
  const out: Record<Section, DeckRequest[]> = {
    text: [],
    agenda: [],
    milestones: [],
    board: [],
    solutions: [],
    asks: [],
    previous_actions: [],
    key_topics: [],
    product_reviews: [],
    demo_candidates: [],
    appendix: [],
    notes: [],
  };
  const topics = data.key_topics || [];
  const board = data.board && want('board') ? data.board.items : null;
  const solutions =
    data.solutions && want('solutions') ? orderEfforts(data.solutions, data.groups) : null;
  const asks = data.asks && want('asks') ? orderAsks(data.asks.items) : null;

  // A missing board, key efforts, or asks slide is copied from the product review slide and moved
  // after the milestones (and the slides before it, for the later ones).
  const ensureCopy = ({
    rows,
    pageId,
    copyOf,
    name,
    after,
    section,
  }: {
    rows: readonly unknown[] | null;
    pageId: string;
    copyOf: Readonly<Record<string, string>>;
    name: string;
    after: readonly string[];
    section: Section;
  }) => {
    const source = page('s10_pg');
    const anchor = after.map((id) => page(id)).find((p) => p !== undefined);
    if (rows && source && anchor && !page(pageId)) {
      const objectIds = Object.fromEntries(
        Object.entries(copyOf).filter(
          ([old]) => old === 's10_pg' || source.shapes.has(old) || source.tables.has(old)
        )
      );
      const copy = copyPage(source, objectIds);
      deck.pages.splice(deck.pages.indexOf(source) + 1, 0, copy);
      const at = deck.pages.indexOf(anchor) + 1;
      structure.push({ duplicateObject: { objectId: 's10_pg', objectIds } });
      structure.push({ updateSlidesPosition: { slideObjectIds: [pageId], insertionIndex: at } });
      moveSlide({ pages: deck.pages, slide: copy, insertionIndex: at });
      changes.push({
        ref: pageId,
        slide: deck.pages.indexOf(copy) + 1,
        where: name,
        before: '',
        after: `New slide after ${SLIDE_LABELS[anchor.id]}`,
      });
    } else if (!rows && page(pageId) && want(section)) {
      skipped.push({
        ref: pageId,
        where: name,
        reason: 'review.json has nothing for this slide; it is left as it is',
      });
    }
  };
  ensureCopy({
    rows: board,
    pageId: BOARD_PAGE,
    copyOf: { ...BOARD_IDS },
    name: 'Board roadmap check',
    after: ['s03_pg'],
    section: 'board',
  });
  ensureCopy({
    rows: solutions,
    pageId: SOLUTION_PAGE,
    copyOf: { ...SOLUTION_IDS },
    name: 'Key efforts by solution',
    after: [BOARD_PAGE, 's03_pg'],
    section: 'solutions',
  });
  ensureCopy({
    rows: asks,
    pageId: ASKS_PAGE,
    copyOf: { ...ASKS_IDS },
    name: `Asks of ${data.pillar.trim()}`,
    after: [SOLUTION_PAGE, BOARD_PAGE, 's03_pg'],
    section: 'asks',
  });

  const number = (id: string) => deck.pages.findIndex((p) => p.id === id) + 1;
  const label = (id: string) => {
    const known = SLIDE_LABELS[id];
    if (known) return known;
    const kt = id.match(/^kt(\d)_pg$/);
    if (kt) return `Key topic ${kt[1]}`;
    const l1 = id.match(/^l1_(\d{2})_pg$/);
    if (l1) return `Appendix: ${data.initiatives[Number(l1[1]) - 1]?.key}`;
    return `Slide added in the deck (${id})`;
  };
  const shapeWhere = (pageId: string, id: string) => {
    const suffix = id.slice(id.lastIndexOf('_') + 1);
    return `${label(pageId)}, ${SHAPE_NAMES[suffix] || id}`;
  };
  const isKept = (ref: string, entry: Omit<Kept, 'ref'>) => {
    if (!keep.has(ref)) return false;
    used.add(ref);
    kept.push({ ref, ...entry });
    return true;
  };

  // A whole text shape, rewritten through replaceAllText so it keeps its style.
  const syncText = ({
    section,
    pageId,
    id,
    expected,
  }: {
    section: Section;
    pageId: string;
    id: string;
    expected: string;
  }) => {
    const p = page(pageId);
    if (!p) return;
    const where = shapeWhere(pageId, id);
    const before = p.shapes.get(id);
    if (before === undefined) {
      skipped.push({ ref: id, slide: number(pageId), where, reason: 'not on the slide' });
      return;
    }
    const current = before;
    const reqs: { replaceAllText: ReplaceAllText }[] = [];
    if (current !== expected) {
      if (current === '' || current.includes('\n')) {
        skipped.push({
          ref: id,
          slide: number(pageId),
          where,
          reason: 'the deck text is empty or has several paragraphs; edit it in the deck',
        });
        return;
      }
      if (count(pageStrings(p).join('\u0000'), current) > 1) {
        skipped.push({
          ref: id,
          slide: number(pageId),
          where,
          reason: 'the same text appears elsewhere on the slide; edit it in the deck',
        });
        return;
      }
      reqs.push(swapReq({ page: pageId, from: current, to: expected }));
    }
    if (!reqs.length) return;
    if (isKept(id, { slide: number(pageId), where, deck: before, review: expected })) return;
    changes.push({ ref: id, slide: number(pageId), where, before, after: expected });
    for (const r of reqs) {
      out[section].push(r);
      applySwap({
        page: p,
        from: r.replaceAllText.containsText.text,
        to: r.replaceAllText.replaceText,
      });
    }
  };

  // A styled shape (the appendix L2 lists), cleared and rewritten.
  const syncRuns = ({
    section,
    pageId,
    id,
    runs,
  }: {
    section: Section;
    pageId: string;
    id: string;
    runs: readonly Run[];
  }) => {
    const p = page(pageId);
    const current = p?.shapes.get(id);
    const next = cellText(runs);
    const where = shapeWhere(pageId, id);
    if (!p || current === undefined) {
      skipped.push({ ref: id, slide: number(pageId), where, reason: 'not on the slide' });
      return;
    }
    if (current === next) return;
    if (isKept(id, { slide: number(pageId), where, deck: current, review: next })) return;
    changes.push({ ref: id, slide: number(pageId), where, before: current, after: next });
    out[section].push(...writeRuns({ target: { objectId: id }, runs, clear: current !== '' }));
    p.shapes.set(id, next);
  };

  // A table: rows added or removed at the bottom, then each cell that differs rewritten.
  const syncTable = ({
    section,
    pageId,
    tableId,
    body,
    opts = {},
  }: {
    section: Section;
    pageId: string;
    tableId: string;
    body: readonly Row[];
    opts?: TableOptions;
  }) => {
    const p = page(pageId);
    const table = p && p.tables.get(tableId);
    if (!table) {
      problems.push(`deck: table ${tableId} is missing from ${pageId}`);
      return;
    }
    const cols = (body[0] ?? []).length;
    const headerRow = table.rows[0] ?? [];
    if (headerRow.length !== cols) {
      problems.push(`deck: ${tableId} has ${headerRow.length} columns; expected ${cols}`);
      return;
    }
    const slide = number(pageId);
    const names = opts.names || (opts.header ? opts.header.map(cellText) : headerRow);
    const have = table.rows.length - 1;
    if (body.length > have) {
      structure.push({
        insertTableRows: {
          tableObjectId: tableId,
          cellLocation: { rowIndex: have, columnIndex: 0 },
          insertBelow: true,
          number: body.length - have,
        },
      });
      for (let r = have; r < body.length; r++) {
        table.rows.push(Array.from({ length: cols }, () => ''));
      }
    }
    for (let r = have; r > body.length; r--) {
      const ref = `${tableId}:${r}`;
      const where = `${label(pageId)}, row ${r} removed`;
      const before = (table.rows[r] ?? []).filter(Boolean).join(' | ');
      if (isKept(ref, { slide, where, deck: before, review: '' })) continue;
      structure.push({
        deleteTableRow: { tableObjectId: tableId, cellLocation: { rowIndex: r, columnIndex: 0 } },
      });
      changes.push({ ref, slide, where, before, after: '' });
      table.rows.splice(r, 1);
    }
    const widths = opts.widths;
    if (widths) {
      const off = widths.some((w, c) => Math.abs((table.widths[c] || 0) - w) > WIDTH_TOLERANCE);
      const ref = `${tableId}:widths`;
      const entry = { slide, where: `${label(pageId)}, column widths` };
      if (off && !isKept(ref, { ...entry, deck: table.widths.join(', ') })) {
        changes.push({
          ref,
          ...entry,
          before: table.widths.join(', '),
          after: widths.join(', '),
        });
        widths.forEach((magnitude, c) => {
          out[section].push({
            updateTableColumnProperties: {
              objectId: tableId,
              columnIndices: [c],
              tableColumnProperties: { columnWidth: { magnitude, unit: 'EMU' } },
              fields: 'columnWidth',
            },
          });
        });
        table.widths = [...widths];
      }
    }
    const write = ({ r, c, runs }: { r: number; c: number; runs: readonly Run[] }) => {
      if (table.covered && table.covered.has(`${r}:${c}`)) return;
      const row = table.rows[r];
      const current = row?.[c];
      const next = cellText(runs);
      if (current === next) {
        out[section].push(
          ...relinkRequests(
            { objectId: tableId, cellLocation: { rowIndex: r, columnIndex: c } },
            runs
          )
        );
        return;
      }
      const ref = `${tableId}:${r}:${c}`;
      const where = `${label(pageId)}, ${r ? `row ${r}` : 'header'}, ${names[c]}`;
      if (isKept(ref, { slide, where, deck: current, review: next })) return;
      changes.push({ ref, slide, where, before: current, after: next });
      const target = { objectId: tableId, cellLocation: { rowIndex: r, columnIndex: c } };
      out[section].push(...writeRuns({ target, runs, clear: current !== '' }));
      if (row) row[c] = next;
    };
    if (opts.header) opts.header.forEach((runs, c) => write({ r: 0, c, runs }));
    const m = opts.merge;
    if (m && !(table.covered && table.covered.has(`0:${m.column + 1}`))) {
      const ref = `${tableId}:merge`;
      const entry = {
        slide,
        where: `${label(pageId)}, header, ${names[m.column]} spans ${m.span}`,
      };
      if (!isKept(ref, { ...entry, deck: 'separate cells' })) {
        changes.push({ ref, ...entry, before: 'separate cells', after: 'one merged cell' });
        out[section].push(mergeHeaderRequest(tableId, m));
        table.covered = table.covered || new Set();
        for (let k = 1; k < m.span; k++) table.covered.add(`0:${m.column + k}`);
      }
    }
    body.forEach((cells, i) => cells.forEach((runs, c) => write({ r: i + 1, c, runs })));
  };

  const values = tokenValues(data);
  const hasBoard = Boolean(data.board && page(BOARD_PAGE));
  const hasSolutions = Boolean(data.solutions && page(SOLUTION_PAGE));
  const hasAsks = Boolean(data.asks && page(ASKS_PAGE));
  // The gray notes and appendix source lines are deleted; their text is in the speaker notes.
  const footnotes = [
    ...FOOTNOTES,
    BOARD_IDS.s10_nt,
    SOLUTION_IDS.s10_nt,
    ASKS_IDS.s10_nt,
    ...l1Pages.map((p) => p.id.replace(/_pg$/, '_src')),
  ];
  for (const id of footnotes) {
    const section = id.startsWith('l1_') ? 'appendix' : 'text';
    const p = page(pageOf(id));
    const before = p?.shapes.get(id);
    if (!want(section) || !p || before === undefined) continue;
    const slide = number(p.id);
    const where = shapeWhere(p.id, id);
    if (isKept(id, { slide, where, deck: before, review: '' })) continue;
    changes.push({ ref: id, slide, where, before, after: '' });
    out[section].push({ deleteObject: { objectId: id } });
    p.shapes.delete(id);
  }
  for (const t of ownedText({
    data,
    hasBoard,
    hasSolutions,
    hasAsks,
    l1Pages: l1Pages.map((p) => p.id),
  })) {
    const section = t.id === 's12_su' || t.id.startsWith('l1_') ? 'appendix' : 'text';
    if (!want(section)) continue;
    syncText({ section, pageId: t.page, id: t.id, expected: fillTokens(t.short, values) });
  }

  for (let n = 1; n <= KT_COUNT; n++) {
    const pageId = `kt${n}_pg`;
    const p = page(pageId);
    const topic = topics[n - 1];
    if (p && want('text')) {
      for (const [from, to] of KT_SWAPS) {
        if (!pageStrings(p).some((t) => t.includes(from))) continue;
        out.text.push(swapReq({ page: pageId, from, to }));
        applySwap({ page: p, from, to });
        changes.push({
          ref: pageId,
          slide: number(pageId),
          where: `Key topic ${n}, label`,
          before: from,
          after: to,
        });
      }
    }
    if (!topic || !want('key_topics')) continue;
    if (!p) {
      skipped.push({ ref: pageId, where: `Key topic ${n}`, reason: 'the slide was deleted' });
      continue;
    }
    const slide = number(pageId);
    // The title and the When, Owner, and Supports lines are the builder's: a prompt is filled and
    // other text that differs from review.json is listed as a change. The three cards are the
    // TPM's: only a prompt is filled there.
    const lines: Partial<Record<'title' | KtKey, () => string | undefined>> = {
      title: () => p.shapes.get(`kt${n}_ti`),
      horizon: () => (p.shapes.get(`kt${n}_su`) || '').match(/^(?:When|Time Horizon): (.*)$/)?.[1],
      owner: () =>
        (p.shapes.get(`kt${n}_own`) || '').match(
          /^Owner: (.*?) {2,}(?:Related L2|Supports): /
        )?.[1],
      related: () =>
        (p.shapes.get(`kt${n}_own`) || '').match(/ {2,}(?:Related L2|Supports): (.*)$/)?.[1],
    };
    const fields: [key: 'title' | KtKey, prompt: string, value: string | null | undefined][] = [
      ['title', `[Key topic ${n}]`, topic.title],
      ...KT_FIELDS.map(([token, f]): [KtKey, string, string | null | undefined] => [
        f.key,
        KT_PLACEHOLDERS[token],
        topic[f.key],
      ]),
    ];
    for (const [key, prompt, value] of fields) {
      if (!isText(value)) continue;
      const ref = `${pageId}:${key}`;
      const where = `Key topic ${n}, ${key}`;
      const text = value.trim();
      const strings = pageStrings(p);
      const read = lines[key];
      const current = read ? read() : null;
      let from: string | null = null;
      if (strings.some((t) => t.includes(prompt))) from = prompt;
      else if (read && isText(current) && current !== text) {
        if (current.includes('\n') || count(strings.join('\u0000'), current) > 1) {
          skipped.push({
            ref,
            slide,
            where,
            reason: 'the deck text has several paragraphs or appears twice; edit it in the deck',
          });
          continue;
        }
        from = current;
      } else if (!read && !strings.some((t) => t.includes(text))) {
        skipped.push({
          ref,
          slide,
          where,
          reason: 'the card already has other text; edit it in the deck',
        });
      }
      if (!from) continue;
      if (isKept(ref, { slide, where, deck: from, review: text })) continue;
      changes.push({ ref, slide, where, before: from, after: text });
      out.key_topics.push(swapReq({ page: pageId, from, to: text }));
      applySwap({ page: p, from, to: text });
    }
  }

  const slides = deck.pages.map((p, i) => ({ number: i + 1, objectId: p.id, label: label(p.id) }));
  if (want('agenda')) {
    // A slide the TPM added between key topics is a key topic too.
    const kts = slides.filter((sl) => /^kt\d_pg$/.test(sl.objectId));
    const firstKt = kts[0];
    const lastKt = kts.at(-1);
    const span = firstKt && lastKt ? slides.slice(firstKt.number - 1, lastKt.number) : [];
    const filled = span.filter((sl) => {
      const kt = sl.objectId.match(/^kt(\d)_pg$/);
      if (!kt) return true;
      const title = page(sl.objectId)?.shapes.get(`kt${kt[1]}_ti`);
      return isText(title) && !title.startsWith('[Key topic');
    }).length;
    syncTable({
      section: 'agenda',
      pageId: 's02_pg',
      tableId: 's02_tb',
      body: agendaCells(agendaRows({ slides, keyTopicCount: filled, pillar: data.pillar.trim() })),
    });
  }
  const reviewTable = (key: Exclude<TableKey, 'milestones'>): Row[] => {
    if (key === 'previous_actions') return tableRows(key, data.previous_actions);
    if (key === 'product_reviews') return tableRows(key, data.product_reviews);
    return tableRows(key, data.demo_candidates);
  };
  for (const key of TABLE_KEYS) {
    const pageId = pageOf(TABLES[key]);
    if (key !== 'milestones' && want(key)) {
      syncTable({ section: key, pageId, tableId: TABLES[key], body: reviewTable(key) });
    }
  }
  // Row group borders are rewritten whenever a table's text or rows change.
  const groups: DeckRequest[] = [];
  const syncGrouped = ({
    section,
    pageId,
    tableId,
    rows,
    items,
    header,
    widths = COPY_COLUMN_WIDTHS,
    merge = null,
    names = null,
  }: {
    section: Section;
    pageId: string;
    tableId: string;
    rows: readonly Row[];
    items: readonly Grouped[];
    header: readonly string[];
    widths?: readonly number[];
    merge?: Merge | null;
    names?: readonly string[] | null;
  }) => {
    const before = changes.length;
    syncTable({
      section,
      pageId,
      tableId,
      body: rows,
      opts: { header: headerRuns(header), widths, merge, names },
    });
    const touched = changes
      .slice(before)
      .some((c) => c.ref.startsWith(`${tableId}:`) && !c.ref.endsWith(':widths'));
    if (touched) groups.push(...groupBorderRequests(tableId, items));
  };
  if (want('milestones')) {
    // A deck built before the use case column gets it, inserted on the left.
    const table = page('s03_pg')?.tables.get('s03_tb');
    if (table && table.rows[0]?.length === MILESTONE_HEADER.length - 1) {
      structure.push({
        insertTableColumns: {
          tableObjectId: 's03_tb',
          cellLocation: { rowIndex: 0, columnIndex: 0 },
          insertRight: false,
          number: 1,
        },
      });
      for (const row of table.rows) row.unshift('');
      table.widths.unshift(0);
      changes.push({
        ref: 's03_tb:column',
        slide: number('s03_pg'),
        where: `${label('s03_pg')}, new first column`,
        before: '',
        after: MILESTONE_HEADER[0],
      });
    }
    const milestones = orderMilestones(data);
    syncGrouped({
      section: 'milestones',
      pageId: 's03_pg',
      tableId: 's03_tb',
      rows: tableRows('milestones', milestones),
      items: milestones,
      header: MILESTONE_HEADER,
      widths: MILESTONE_COLUMN_WIDTHS,
    });
  }
  if (board) {
    syncGrouped({
      section: 'board',
      pageId: BOARD_PAGE,
      tableId: 'bd_tb',
      rows: boardRows(board),
      items: board,
      header: BOARD_HEADER,
      widths: BOARD_COLUMN_WIDTHS,
      merge: BOARD_HEADER_MERGE,
      names: BOARD_COLUMN_NAMES,
    });
  }
  if (solutions) {
    syncGrouped({
      section: 'solutions',
      pageId: SOLUTION_PAGE,
      tableId: 'sl_tb',
      rows: solutionRows(solutions),
      items: solutions,
      header: SOLUTION_HEADER,
    });
  }
  if (asks) {
    syncGrouped({
      section: 'asks',
      pageId: ASKS_PAGE,
      tableId: 'ak_tb',
      rows: askRows(asks),
      items: asks,
      header: ASK_HEADER,
      widths: ASK_COLUMN_WIDTHS,
    });
  }
  if (want('appendix')) {
    data.initiatives.forEach((l1, i) => {
      const { prefix, page: pageId } = l1Ids(i);
      const lists = capabilityLists(l1.capabilities);
      const p = page(pageId);
      if (!p) return;
      const shapes = p.shapes;
      const namesBefore = shapes.get(`${prefix}_fc`);
      syncRuns({ section: 'appendix', pageId, id: `${prefix}_fc`, runs: lists.fc });
      syncRuns({ section: 'appendix', pageId, id: `${prefix}_sc`, runs: lists.sc });
      const alloc = shapes.get(`${prefix}_ac`);
      if (alloc !== undefined && namesBefore !== undefined) {
        const typed = typedAllocations(namesBefore, alloc);
        const namesNow = (shapes.get(`${prefix}_fc`) ?? '').split('\n');
        syncRuns({
          section: 'appendix',
          pageId,
          id: `${prefix}_ac`,
          runs: allocationRuns({
            names: namesNow,
            typed,
            builtNames: cellText(lists.fc).split('\n'),
            builtRuns: lists.ac,
          }),
        });
      }
    });
  }
  // Speaker notes: the builder's block runs from its heading line to the end; text above is kept.
  if (want('notes')) {
    for (const [pageId, block] of notesBlocks(
      data,
      deck.pages.map((p) => p.id)
    )) {
      const p = page(pageId);
      if (!p) continue;
      const ref = `${pageId}:notes`;
      const slide = number(pageId);
      const where = `${label(pageId)}, speaker notes`;
      if (!p.notes || p.notes.text === null) {
        const reason = p.notes
          ? 'the read left out the speaker notes; read the deck with the fields in slides_flow.md'
          : 'the slide is new; run the update again after this one to fill its notes';
        skipped.push({ ref, slide, where, reason });
        continue;
      }
      const text = p.notes.text;
      const start = notesStart(text);
      const before = start < 0 ? '' : text.slice(start);
      if (before === block) continue;
      if (isKept(ref, { slide, where, deck: before, review: block })) continue;
      changes.push({ ref, slide, where, before, after: block });
      const objectId = p.notes.id;
      if (start >= 0) {
        out.notes.push({
          deleteText: {
            objectId,
            textRange: { type: 'FIXED_RANGE', startIndex: start, endIndex: text.length },
          },
        });
        out.notes.push({ insertText: { objectId, insertionIndex: start, text: block } });
        p.notes.text = text.slice(0, start) + block;
      } else {
        const add = text ? `\n${block}` : block;
        out.notes.push({ insertText: { objectId, insertionIndex: text.length, text: add } });
        p.notes.text = text + add;
      }
    }
  }
  if (problems.length) throw invalid(problems);

  const batches = [
    { label: 'structure: board and key effort slides, table rows', pages: [], requests: structure },
    { label: 'shorter slide text', pages: [], requests: out.text },
    { label: 'agenda', pages: ['s02_pg'], requests: out.agenda },
    { label: 'milestones table', pages: ['s03_pg'], requests: out.milestones },
    { label: 'board roadmap table', pages: [BOARD_PAGE], requests: out.board },
    { label: 'key efforts table', pages: [SOLUTION_PAGE], requests: out.solutions },
    { label: 'asks table', pages: [ASKS_PAGE], requests: out.asks },
    { label: 'previous actions table', pages: ['s04_pg'], requests: out.previous_actions },
    { label: 'key topic prompts', pages: [], requests: out.key_topics },
    { label: 'product review table', pages: ['s10_pg'], requests: out.product_reviews },
    { label: 'demo candidates table', pages: ['dm_pg'], requests: out.demo_candidates },
    { label: 'appendix', pages: l1Pages.map((p) => p.id), requests: out.appendix },
    { label: 'speaker notes', pages: [], requests: out.notes },
    {
      label: 'row groups',
      pages: ['s03_pg', BOARD_PAGE, SOLUTION_PAGE, ASKS_PAGE],
      requests: groups,
    },
  ].filter((b) => b.requests.length);

  return {
    mode: 'update',
    title:
      deck.title || `${data.pillar.trim()} Pillar Review ${formatDate(data.review_date, 'title')}`,
    presentationId: deck.presentationId,
    requiredRevisionId: deck.revisionId,
    slides,
    keyTopics: keyTopicPlan(topics),
    groups: groupPlan(data),
    asks: asks ? askPlan(asks, data.asks?.not_committed || []) : null,
    changes,
    kept,
    skipped,
    unusedKeep: [...keep].filter((ref) => !used.has(ref)),
    batches,
  };
}

interface BatchFile {
  file: string;
  label: string;
  pages: string[];
  requests: number;
}
type NewPlan = Omit<NewDeck, 'batches'> & { batches: BatchFile[] };
type UpdatePlan = Omit<UpdateDeck, 'batches'> & { batches: BatchFile[] };

function writeOutput(deck: NewDeck | UpdateDeck, outDir: string): NewPlan | UpdatePlan {
  const root = resolveOutDir(outDir);
  mkdirSync(root, { recursive: true });
  const files = deck.batches.map((b, i) => {
    const file = `batch-${String(i + 1).padStart(2, '0')}.json`;
    writeOutputFile({ root, name: file, body: JSON.stringify(b.requests) });
    return { file, label: b.label, pages: b.pages, requests: b.requests.length };
  });
  const plan: NewPlan | UpdatePlan =
    'mode' in deck
      ? {
          mode: 'update',
          title: deck.title,
          presentationId: deck.presentationId,
          requiredRevisionId: deck.requiredRevisionId,
          slides: deck.slides,
          keyTopics: deck.keyTopics,
          groups: deck.groups,
          asks: deck.asks,
          changes: deck.changes,
          kept: deck.kept,
          skipped: deck.skipped,
          unusedKeep: deck.unusedKeep,
          batches: files,
        }
      : {
          title: deck.title,
          templatePages: deck.templatePages,
          slides: deck.slides,
          keyTopics: deck.keyTopics,
          groups: deck.groups,
          asks: deck.asks,
          preRead: deck.preRead,
          followUp: deck.followUp,
          batches: files,
        };
  writeOutputFile({ root, name: 'plan.json', body: `${JSON.stringify(plan, null, 2)}\n` });
  return plan;
}

const KEEP_REF = /^[a-z0-9_]+(:\d+(:\d+)?|:widths|:[a-z]+)?$/;

function splitList(value: unknown, flag: string): string[] {
  if (typeof value !== 'string' || value.trim() === '') throw new Error(`${flag} needs a value`);
  return value
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);
}

interface Args {
  keep: string[];
  only: string[] | null;
  data?: string;
  outDir?: string;
  deck?: string;
  help?: boolean;
}

function parseArgs(argv: readonly string[]): Args {
  const args: Args = { keep: [], only: null };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--data') args.data = argv[++i];
    else if (argv[i] === '--out-dir') args.outDir = argv[++i];
    else if (argv[i] === '--deck') args.deck = argv[++i];
    else if (argv[i] === '--keep') args.keep.push(...splitList(argv[++i], '--keep'));
    else if (argv[i] === '--only')
      args.only = [...(args.only || []), ...splitList(argv[++i], '--only')];
    else if (argv[i] === '--help' || argv[i] === '-h') args.help = true;
    else throw new Error(`unknown argument: ${argv[i]}`);
  }
  const bad = args.keep.filter((ref) => !KEEP_REF.test(ref));
  if (bad.length) throw new Error(`--keep: not a ref from plan.json changes: ${bad.join(', ')}`);
  if (!args.deck && (args.keep.length || args.only)) {
    throw new Error('--keep and --only need --deck');
  }
  return args;
}

export function main(argv: readonly string[]): number {
  let args: Args;
  try {
    args = parseArgs(argv);
  } catch (err) {
    console.error(`build_requests: ${errorMessage(err)}\n${USAGE}`);
    return 2;
  }
  if (args.help) {
    process.stdout.write(USAGE + '\n');
    return 0;
  }
  if (!args.data || !args.outDir) {
    console.error(USAGE);
    return 2;
  }
  let data: unknown;
  try {
    data = JSON.parse(readFileSync(args.data, 'utf8'));
  } catch (err) {
    console.error(`build_requests: cannot read ${args.data}: ${errorMessage(err)}`);
    return 1;
  }
  let snapshot: unknown;
  if (args.deck) {
    try {
      snapshot = JSON.parse(readFileSync(args.deck, 'utf8'));
    } catch (err) {
      console.error(`build_requests: cannot read ${args.deck}: ${errorMessage(err)}`);
      return 1;
    }
  }
  let deck: NewDeck | UpdateDeck;
  try {
    deck = snapshot
      ? buildUpdate({ input: data, snapshot, options: { keep: args.keep, only: args.only } })
      : buildDeck(data);
  } catch (err) {
    for (const line of errorLines(err)) console.error(`build_requests: ${line}`);
    return 1;
  }
  let plan: NewPlan | UpdatePlan;
  try {
    plan = writeOutput(deck, args.outDir);
  } catch (err) {
    console.error(`build_requests: ${errorMessage(err)}`);
    return 1;
  }
  if ('mode' in plan) {
    process.stdout.write(
      `${plan.title}: ${plan.changes.length} changes, ${plan.kept.length} kept, ${plan.skipped.length} skipped, ${plan.batches.length} batches in ${args.outDir}\n`
    );
    for (const ref of plan.unusedKeep) {
      process.stdout.write(`build_requests: --keep ${ref} matched nothing that differs\n`);
    }
    return 0;
  }
  process.stdout.write(
    `${plan.title}: ${plan.slides.length} slides, ${plan.batches.length} batches in ${args.outDir}\n`
  );
  return 0;
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2));
