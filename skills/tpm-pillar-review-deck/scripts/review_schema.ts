import type { KtFieldToken } from './deck_constants.ts';
import type { CellLocation, Dimension, TextRange } from './slides_api.ts';

export const USAGE = [
  'Usage: node scripts/build_requests.ts --data <review.json> --out-dir <dir>',
  '         [--deck <snapshot.json> [--keep <ref,...>] [--only <section,...>]]',
].join('\n');

export const FONT = 'Inter';
export const SMALL_PT = 8;
export const BODY_PT = 8.5;
export const MAX_ROWS = 6;
// Milestone rows are one or two lines with no pending marker, so seven fit.
export const TABLE_MAX_ROWS: Partial<Record<TableKey, number>> = { milestones: 7 };
export const MAX_CAPS = 11;
export const KT_COUNT = 3;
export const FIXED_SLIDES = 11;
export const AGENDA_TEMPLATE_ROWS = 7;

export const LIMITS = {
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

export interface ThemeColor {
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
export type Cell = Run[];
export type Row = Cell[];

// A key topic card (Where we are, Options, Ask) fits about 15 lines of 40 characters at 9 pt (the
// live deck's cards wrap near 40); the cap is lower so each card reads in a glance. Each point is a
// phrase on its own line, and a line may wrap once at most: longer is a sentence.
export const CARD_LINE_CHARS = 40;
export const CARD_MAX_LINES = 9;
export const CARD_POINT_LINES = 2;
export type KtKey = 'horizon' | 'owner' | 'related' | 'context' | 'options' | 'ask';
export type KtToken = 'KT_TITLE' | KtFieldToken;
interface KtField {
  key: KtKey;
  max?: number;
  card?: boolean;
}
export const KT_FIELDS: readonly (readonly [KtFieldToken, KtField])[] = [
  ['KT_HORIZON', { key: 'horizon', max: LIMITS.ktHorizon }],
  ['KT_OWNER', { key: 'owner', max: LIMITS.ktOwner }],
  ['KT_RELATED', { key: 'related', max: LIMITS.ktRelated }],
  ['KT_CONTEXT', { key: 'context', card: true }],
  ['KT_OPTIONS', { key: 'options', card: true }],
  ['KT_ASK', { key: 'ask', card: true }],
];

export const ASK_STATUS = {
  ticketMissing: 'Ticket missing',
  ticketNotFound: 'Ticket not found',
  cancelled: 'Cancelled',
  deliveredLate: 'Delivered late',
  delivered: 'Delivered',
  overdue: 'Overdue',
  onTrack: 'On track',
  atRiskBeyondCone: 'At risk · beyond cone',
  atRiskNeedsOptimistic: 'At risk · needs optimistic',
  atRisk: 'At risk',
  noChildren: 'No child tickets',
  noVelocity: 'No velocity yet',
  unknown: 'Unknown',
  noNeedBy: 'No need-by date',
} as const;
export const ASK_STATUS_LABELS: readonly string[] = Object.values(ASK_STATUS);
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

export const TABLES = {
  milestones: 's03_tb',
  previous_actions: 's04_tb',
  product_reviews: 's10_tb',
  demo_candidates: 'dm_tb',
} as const;
export type TableKey = keyof typeof TABLES;
export const TABLE_KEYS: readonly TableKey[] = [
  'milestones',
  'previous_actions',
  'product_reviews',
  'demo_candidates',
];

export const L1_PAGE = 's13_pg';

// The board roadmap check is a copy of the product review slide, placed after the milestones.
export const BOARD_PAGE = 'bd_pg';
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
export const BOARD_IDS = copyIds('bd');
export const BOARD_STATUS: Record<BoardStatus, string> = {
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
export const BOARD_HEADER = [
  'Initiative/Use Case (L1)',
  'Current representation',
  '',
  'Status',
  'Action',
];
export interface Merge {
  column: number;
  span: number;
}
export const BOARD_HEADER_MERGE: Merge = { column: 1, span: 2 };
// What plan.json calls each board column, since the merged header names two of them at once.
export const BOARD_COLUMN_NAMES = [
  'Initiative/Use Case (L1)',
  'Board item',
  'Board says',
  'Status',
  'Action',
];
export const COPY_COLUMN_WIDTHS = [1463040, 2103120, 1005840, 2194560, 1280160];
// Seven two-line rows fit above the footer once the gray note is gone.
export const BOARD_MAX_ROWS = 7;
export const ROW_GAP = 19050;
export const GROUP_GAP = 57150;

export const SOLUTION_PAGE = 'sl_pg';
export const SOLUTION_IDS = copyIds('sl');
export const SOLUTION_HEADER = [
  'Initiative/Use Case (L1)',
  'Capability (L2)',
  'Status',
  'Now',
  'Next',
];
export const MILESTONE_HEADER = [
  'Initiative/Use Case (L1)',
  'Capability (L2)',
  'Stage gate',
  'Date',
  'Remarks + Data/Metrics + Feedback',
] as const;
export const MILESTONE_COLUMN_WIDTHS = [1463040, 2103120, 1005840, 640080, 2834640];
export const HEALTH_ORDER: Record<Health, number> = {
  delayed: 0,
  at_risk: 1,
  on_track: 2,
  not_in_delivery: 3,
  done: 4,
};
export const SOLUTION_MAX_ROWS = 8;
export const HEALTH_LABELS: Record<Health, string> = {
  on_track: 'On track',
  at_risk: 'At risk',
  delayed: 'Delayed',
  not_in_delivery: 'Not started',
  done: 'Shipped',
};
export const COPIED_PAGES = [BOARD_PAGE, SOLUTION_PAGE];

export const ASKS_PAGE = 'ak_pg';
export const ASKS_IDS = copyIds('ak');
export const ASK_HEADER = ['Asked by', 'Ask', 'Need by', 'Forecast (cone)', 'Status'];
export const ASK_COLUMN_WIDTHS = [1188720, 2286000, 960120, 1737360, 1874520];
export const ASK_MAX_ROWS = 8;
export const ASK_STATES = [
  'forecast',
  'delivered',
  'no_children',
  'no_history',
  'not_epic',
  'not_found',
  'cancelled',
  'no_ticket',
] as const;
export const ASK_VERDICTS = [
  '',
  'on_track',
  'at_risk',
  'delivered',
  'delivered_late',
  'unknown',
] as const;
export const ASK_RANK = {
  beyond_cone: 0,
  delivered_late: 1,
  at_risk: 2,
  missing: 3,
  unknown: 4,
  on_track: 5,
  delivered: 6,
};
export const ASK_HTTPS = /^https:\/\/[^\s]+$/;
export const JIRA_KEY_IN_TEXT = /\b[A-Z][A-Z0-9]+-\d+\b/;

export const FOOTNOTES = ['s03_nt', 's04_nt', 's10_nt', 'dm_nt', 's11_nt'];
export const NOTES_HEADING = 'Reference';

export const SHORT_TEXT: readonly (readonly [string, string, string])[] = [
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
export const APPENDIX_NOTE =
  'One slide per L1 initiative with its L2 capabilities, from Jira as of {{JIRA_AS_OF}}.';
export const L1_EYEBROW_KEY = '  |  {{L1_KEY}}';
export const L1_EYEBROW = '{{PILLAR_UPPER}}  |  INITIATIVES';
export const KT_SWAPS: readonly (readonly [string, string])[] = [
  ['  Pillar key topic', ''],
  ['Time Horizon: ', 'When: '],
  ['Related L2: ', 'Supports: '],
];
export const L1_ELEMENTS = [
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

export type DeckToken = keyof TokenValues | 'KEY_TOPIC_LIST' | 'APPENDIX_SLIDES';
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
export type L1Token =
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

export const EMPTY_ROW: Record<TableKey, string> = {
  milestones: 'No stage gates reached since the previous review',
  previous_actions: 'No open actions from the previous review',
  product_reviews: 'No product reviews since the previous review',
  demo_candidates: 'No demo candidates this review',
};

export const MONTHS = [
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
export const WEEKDAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];
export const KEY_RE = /^[A-Z][A-Z0-9]+-\d+$/;

export type TokenValues = {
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
