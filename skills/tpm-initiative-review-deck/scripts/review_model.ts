const REF_NAME_MAX = 24;
const MAX_REF_LINES = 3;
// Cut at the last space only when it keeps most of the text.
const TRIM_AT_SPACE_MIN = 0.6;
export const USAGE =
  'Usage: node scripts/slides_requests.ts --extract <extract.json> --authored <review.json> [--asks <asks.json>] [--heads-up <heads_up.json>] --out-dir <dir>';

export const FONT = 'Roboto';
export const C = {
  background: 'FCF4E8',
  paper: 'FFFFFF',
  steel: '333333',
  blue: '0074E8',
  purple: '8C4CBD',
  green: '66CC66',
  orange: 'FBAD17',
  red: 'C0392B',
  done: '1F7A3D',
  todo: 'FFF1BF',
  zebra: 'EEEEEE',
};
export const ACCENTS = [C.green, C.blue, C.orange, C.purple];
export const TYPE_CHIP_FILL: Readonly<Record<string, string>> = {
  Decision: C.purple,
  'Check-in': C.blue,
  Customer: C.green,
  Delivery: C.steel,
};
export const TODO_TAG = 'TO DO';
export const INTRO_TODO =
  'Before you send: fill the brackets and edit or delete any draft you do not want. Then ask your AI agent to finalize the deck with the tpm-initiative-review-deck skill; it clears the yellow.';

export const TAGS = ['CAPACITY', 'DATE SLIP', 'DEPENDENCY', 'DECISION', 'EXTERNAL', 'SCOPE'];
export const DIRECTIONS = [
  'Date Pushed Out',
  'Date Pulled In',
  'Milestone Delivered',
  'Watch',
  'Scope Changed',
];
export const FOCUS_TYPES = ['Decision', 'Check-in', 'Customer', 'Delivery'];
export const OUTCOMES = ['Done', 'Partial', 'Not done', 'Dropped', '[Confirm]'];
export const COMING_TAGS = ['RISK', 'DEMO'];
export const DRAFT_KEYS = ['concerns', 'questions', 'help', 'fyi'];
export const LEAD_ROWS = [
  {
    key: 'concerns',
    label: 'Biggest concerns right now',
    placeholder: '[The one or two things that worry you most, in your own words]',
  },
  {
    key: 'questions',
    label: 'Questions we can\u2019t answer yet',
    placeholder:
      '[A question someone could ask that we can\u2019t answer confidently today. Example: "Who owns the pilot product decision, and by when?"]',
  },
  {
    key: 'help',
    label: 'What we need from pillar leads',
    placeholder: '[A decision, introduction or unblock, and by when]',
  },
  { key: 'fyi', label: 'FYI, no action needed', placeholder: '[What pillar leads should know]' },
];

export const MAX_ATTENTION_PER_SLIDE = 6;
export const MAX_ATTENTION_WITH_HEADS_UP = 5;
export const MAX_REST_PER_SLIDE = 5;
export const MAX_NOTE_CHARS = 130;
export const MAX_NEXT = 6;
export const MAX_PRIOR = 6;
export const MAX_THEMES = 5;
export const MAX_MOVES = 3;
export const SUBTITLE_MAX = 240;
export const MAX_COMING_ITEMS = 6;
export const NAME_MAX = 46;
export const DRAFT_LINE_MAX = 70;
export const MAX_STATUS_ITEMS = 3;
export const GROUP_LINE_MAX = 45;
export const MAX_GROUP_LINES = 2;
const MAX_ASK_ROWS = 6;
export const ASK_TEXT_MAX = 70;
export const ASK_POINT_MAX = 70;
export const ASK_RED = ['NOT COMMITTED', 'DEFERRED', 'PAST NEED-BY'];
export const ASK_ORANGE = ['FLAGGED', 'NOT STARTED', 'NOT COMMITTED YET', 'RE-CONFIRM'];
export const KEY_LIST = /\bTPMO-\d+(?:(?:,\s*(?:and\s+)?|\s+and\s+|\s*\/\s*)\d+\b(?![-/]\d))*/g;
export const LIST_NUMBER = /(TPMO-)?(\d+)/g;
export const SLIPPED_MAX = 130;
export const GROUP_LABEL_MAX = 40;
export const GROUP_LABEL_LINE = 34;
export const GROUP_DESCRIPTION_MAX = 120;
// Heights Google Slides draws on the status slide, in authored inches, measured on rendered decks.
// Slides pads every cell and never draws a row shorter than its text plus that padding, so
// planning shorter rows only hides the overflow. Every group cell holds two lines (the name and
// the L2 count), a long name three; "Not started" wraps in its column, so the header is two lines.
export const STATUS_TABLE_TOP = 2.02;
export const STATUS_TABLE_GAP = 0.12;
const STATUS_BOTTOM = 6.85;
export const GROUP_HEAD_H = 0.53;
export const GROUP_ROW_H = 0.58;
export const GROUP_ROW_LONG_H = 0.72;
const MOVES_HEADING_H = 0.33;
export const MOVES_HEAD_H = 0.42;
export const MOVES_ROW_H = 0.44;

export const SW = 13.33;
export const SH = 7.5;
export const MX = 0.6;

export type Dict = { [key: string]: unknown };
export type Tone = 'green' | 'yellow' | 'red' | 'none';

export interface Role {
  role: string;
  name: string;
}

/** One L2 as the deck sees it: the extract's fields, each present (null when the extract has none). */
export interface Capability {
  key: string;
  name: string;
  status: string;
  rag: string | null;
  em: unknown;
  roles: Role[] | null;
  co: string | null;
  eap: string | null;
  ga: string | null;
  update: string | null;
  status_update: string | null;
}

export interface Initiative {
  key: string;
  title: string;
  subtitle: string;
  rag?: string | null;
  [key: string]: unknown;
}

export interface Theme {
  title: string;
  evidence: string;
  question?: string;
  mitigation?: string;
  refs?: string[] | string;
  heads_up?: unknown[];
}

export interface StatusBullet {
  label: string;
  text: string | string[];
}

export interface GroupStatus {
  landing?: string | string[];
  watch?: string | string[];
}

export interface Why {
  tags: string[];
  text: string;
  heads_up?: unknown[];
}

export interface Move {
  epic: string;
  change: string;
  when: string;
  direction: string;
}

export interface FocusRow {
  type: string;
  when: string;
  text: string;
  who: string;
  carried?: number | null;
}

export interface ComingItem {
  when: string;
  text: string;
  key: string;
  tags?: string[];
}

export interface ComingColumn {
  month: string;
  items: ComingItem[];
}

export interface PriorRow {
  type: string;
  outcome: string;
  focus: string;
  happened: string;
}

export interface Prior {
  date: string;
  rows: PriorRow[];
}

/** A group in the authored file (`groups`), for an L1 without Review Deck Groups. */
export interface AuthoredGroup {
  label: string;
  keys: string[];
}

/** A Review Deck Group from the L1, as extract_jira.ts wrote it. */
export interface ReviewGroup {
  label: string;
  description: string;
  keys: string[];
}

export interface Ask {
  id: string;
  need: string;
  flags: string[];
  needs_point: boolean;
  direction?: string;
  ticket?: string | null;
  ticket_status?: string | null;
  need_missing?: boolean;
  row?: number | null;
  l2?: string | null;
  l2_name?: string | null;
  status?: string | null;
  asking_pillar?: string | null;
  team?: string | null;
  dependent_pillar?: string | null;
  need_by?: string | null;
  need_by_text?: string | null;
}

/** The output of extract_asks.ts. */
export interface Asks {
  initiative_key: string;
  outbound: Ask[];
  inbound: Ask[];
  pillar?: string;
  source?: string;
  sheet_url?: string | null;
  read_on?: string;
  label?: string | null;
  label_not_on_list?: { key: string }[];
  counts?: { completed?: number; other_inbound?: number };
}

export interface HeadsUpRisk {
  id: string;
  key: string;
  title: string;
  status: string;
  priority: string;
  materialized: boolean;
  raised: boolean;
  next_step: string;
  update_due: boolean;
  link: string;
}

export interface HeadsUpCapability {
  open: number;
  high: number;
  raised: number;
  link: string;
}

/** The output of heads_up.ts. */
export interface HeadsUp {
  l1_key: string;
  enrolled: boolean;
  l1_link: string;
  counts?: { open?: number; raised?: number; materialized?: number; high?: number };
  l1_view: HeadsUpRisk[];
  l1_more: number;
  by_l2: Record<string, HeadsUpCapability>;
  open_risks?: { id: unknown; link?: string }[];
}

export interface SignalMove {
  key: string;
  field: string;
  to?: string | null;
}

/** The extract and the authored file merged by `mergeInputs`, which `validate` then checks. */
export interface ReviewData {
  initiative: Initiative;
  generated: string;
  baseline_date: string;
  capabilities: Capability[];
  key_names: Record<string, string>;
  jira_base_url: string | null;
  short_names?: Record<string, string>;
  themes: Theme[];
  status_bullets: StatusBullet[];
  group_status?: Record<string, GroupStatus> | null;
  lead_drafts?: Record<string, string[]> | null;
  why: Record<string, Why>;
  status_notes: Record<string, string>;
  moves: Move[];
  next: FocusRow[];
  coming: ComingColumn[];
  coming_title?: string;
  notes?: { next?: string; coming?: string };
  prior?: Prior | null;
  groups?: AuthoredGroup[] | null;
  review_groups: ReviewGroup[] | null;
  signals: { moves?: SignalMove[] } | null;
  heads_up: HeadsUp | null;
  asks?: Asks | null;
  ask_points?: Record<string, string> | null;
  ask_short?: Record<string, string>;
}

export const isText = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';
export const isIso = (v: unknown): v is string =>
  typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
export const isDict = (v: unknown): v is Dict => Boolean(v) && typeof v === 'object';
export const isDictList = (v: unknown): v is Dict[] => Array.isArray(v) && v.every(isDict);

export function fmtDate(iso: unknown): string {
  if (!isIso(iso)) return '–';
  const [y = '', m, d] = iso.split('-');
  return `${Number(m)}/${Number(d)}/${y.slice(2)}`;
}

export function fmtCo(co: unknown): string {
  if (isIso(co)) return fmtDate(co);
  if (!isText(co)) return '–';
  const q = co.match(/^(\d{4})-Q([1-4])$/);
  return q ? `Q${q[2]} ${q[1]}` : co.trim();
}

export function fmtMonthDay(iso: unknown): string {
  if (!isIso(iso)) return '–';
  const [, m, d] = iso.split('-');
  return `${Number(m)}/${Number(d)}`;
}

export function ragClass(rag: unknown): Tone {
  if (!isText(rag)) return 'none';
  if (/^on track/i.test(rag)) return 'green';
  if (/^at risk/i.test(rag)) return 'yellow';
  if (/^critical/i.test(rag)) return 'red';
  return 'none';
}

export const isDone = (c: Capability): boolean => c.status === 'Done' || c.status === 'Closed';

export function attentionCapabilities(caps: Capability[]): Capability[] {
  const open = caps.filter((c) => !isDone(c));
  const red = open.filter((c) => ragClass(c.rag) === 'red');
  const yellow = open.filter((c) => ragClass(c.rag) === 'yellow');
  return [...red, ...yellow];
}

export function restCapabilities(caps: Capability[]): Capability[] {
  const flagged = new Set(attentionCapabilities(caps).map((c) => c.key));
  const rest = caps.filter((c) => !flagged.has(c.key));
  return [
    ...rest.filter((c) => c.status === 'In Progress'),
    ...rest.filter((c) => c.status !== 'In Progress' && !isDone(c)),
    ...rest.filter(isDone),
  ];
}

export interface HealthCounts {
  green: number;
  yellow: number;
  red: number;
  notStarted: number;
  done: number;
  noHealth: number;
}

export function healthCounts(caps: Capability[]): HealthCounts {
  const inProgress = caps.filter((c) => c.status === 'In Progress');
  return {
    green: inProgress.filter((c) => ragClass(c.rag) === 'green').length,
    yellow: inProgress.filter((c) => ragClass(c.rag) === 'yellow').length,
    red: caps.filter((c) => !isDone(c) && ragClass(c.rag) === 'red').length,
    notStarted: caps.filter(
      (c) => !isDone(c) && c.status !== 'In Progress' && ragClass(c.rag) !== 'red'
    ).length,
    done: caps.filter(isDone).length,
    noHealth: inProgress.filter((c) => ragClass(c.rag) === 'none').length,
  };
}

export function pillFor(
  initiative: { rag?: unknown },
  caps: Capability[]
): { text: string; tone: Tone } | null {
  const own = ragClass(initiative.rag);
  const words: Record<Exclude<Tone, 'none'>, string> = {
    green: 'On Track',
    yellow: 'At Risk',
    red: 'Critical',
  };
  if (own !== 'none') return { text: words[own], tone: own };
  const inProgress = caps.filter((c) => c.status === 'In Progress');
  const worst = inProgress.some((c) => ragClass(c.rag) === 'red')
    ? 'red'
    : inProgress.some((c) => ragClass(c.rag) === 'yellow')
      ? 'yellow'
      : inProgress.some((c) => ragClass(c.rag) === 'green')
        ? 'green'
        : 'none';
  if (worst === 'none') return null;
  return { text: `${words[worst]} (computed)`, tone: worst };
}

export function chunk<T>(list: T[], size: number): T[][] {
  const pages = Math.max(1, Math.ceil(list.length / size));
  const per = Math.ceil(list.length / pages);
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += per) out.push(list.slice(i, i + per));
  return out.length ? out : [[]];
}

export type RestRow =
  | { kind: 'label'; label: string }
  | { kind: 'cap'; cap: Capability; group?: string };

export function restRows({
  caps,
  groups,
  size,
}: {
  caps: Capability[];
  groups: { label: string; keys: string[] }[] | null | undefined;
  size: number;
}): RestRow[][] {
  const rest = restCapabilities(caps);
  let rows: RestRow[];
  if (!Array.isArray(groups) || !groups.length)
    rows = rest.map((cap): RestRow => ({ kind: 'cap', cap }));
  else {
    rows = [];
    const placed = new Set<string>();
    groups.forEach((g) => {
      const members = rest.filter((c) => g.keys.includes(c.key));
      if (!members.length) return;
      rows.push({ kind: 'label', label: g.label });
      members.forEach((cap) => {
        placed.add(cap.key);
        rows.push({ kind: 'cap', cap, group: g.label });
      });
    });
    const other = rest.filter((c) => !placed.has(c.key));
    if (other.length) {
      rows.push({ kind: 'label', label: 'Other' });
      other.forEach((cap) => rows.push({ kind: 'cap', cap, group: 'Other' }));
    }
  }
  if (!rows.length) return [];
  const pages = chunk(rows, Array.isArray(groups) && groups.length ? size - 1 : size);
  for (let i = 0; i < pages.length - 1; i += 1) {
    const page = pages[i] ?? [];
    const next = pages[i + 1] ?? [];
    while (page.length > 1 && page[page.length - 1]?.kind === 'label') {
      const moved = page.pop();
      if (moved) next.unshift(moved);
    }
  }
  return pages.map((page): RestRow[] => {
    const first = page[0];
    return first?.kind === 'cap' && first.group
      ? [{ kind: 'label', label: `${first.group} (continued)` }, ...page]
      : page;
  });
}

export const OTHER_GROUP = 'Other';
const OTHER_GROUP_NOTE = 'Capabilities that carry none of the group labels.';

export function groupMembers<C extends { key?: unknown }>(
  caps: C[],
  reviewGroups: { label: string; description?: string; keys: readonly unknown[] }[]
): { label: string; description: string; caps: C[] }[] {
  const placed = new Set<unknown>();
  const out = reviewGroups.map((g) => {
    g.keys.forEach((k) => placed.add(k));
    return {
      label: g.label,
      description: g.description || '',
      caps: caps.filter((c) => g.keys.some((k) => k === c.key)),
    };
  });
  const other = caps.filter((c) => !placed.has(c.key));
  if (other.length) out.push({ label: OTHER_GROUP, description: OTHER_GROUP_NOTE, caps: other });
  return out.filter((g) => g.caps.length);
}

export interface GroupPage {
  label: string;
  description: string;
  continued: boolean;
  rows: Capability[];
}

export function groupPages({
  caps,
  reviewGroups,
  size,
}: {
  caps: Capability[];
  reviewGroups: ReviewGroup[];
  size: number;
}): GroupPage[] {
  const rest = new Set(restCapabilities(caps).map((c) => c.key));
  const order = restCapabilities(caps).map((c) => c.key);
  const pages: GroupPage[] = [];
  groupMembers(caps, reviewGroups).forEach((g) => {
    const members = g.caps
      .filter((c) => rest.has(c.key))
      .sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
    if (!members.length) return;
    chunk(members, size).forEach((rows, i) =>
      pages.push({ label: g.label, description: g.description, continued: i > 0, rows })
    );
  });
  return pages;
}

export function groupHealth(
  caps: Capability[],
  reviewGroups: ReviewGroup[]
): { label: string; total: number; counts: HealthCounts }[] {
  return groupMembers(caps, reviewGroups).map((g) => ({
    label: g.label,
    total: g.caps.length,
    counts: healthCounts(g.caps),
  }));
}

// How many moves fit under the group table on the status slide: an empty list still draws one row.
export function movesThatFit(groupLabels: string[]): number {
  const groups = groupLabels.reduce(
    (h, l) => h + (l.length > GROUP_LABEL_LINE ? GROUP_ROW_LONG_H : GROUP_ROW_H),
    GROUP_HEAD_H
  );
  const free = STATUS_BOTTOM - STATUS_TABLE_TOP - groups - STATUS_TABLE_GAP;
  let n = MAX_MOVES;
  while (n > 0 && MOVES_HEADING_H + MOVES_HEAD_H + MOVES_ROW_H * Math.max(1, n) > free) n--;
  return n;
}

export function capabilityName(
  cap: { key: string; name: string },
  shortNames?: Record<string, string> | null
): string {
  const name = shortNames?.[cap.key] || cap.name.replace(/ \(capability\)\s*$/, '');
  return name.length > NAME_MAX ? `${name.slice(0, NAME_MAX - 1)}…` : name;
}

export const KEY_TOKEN = /\{(TPMO-\d+)\}/g;
export const BARE_KEY = /(?<!\()\bTPMO-\d+\b(?!\))/;
export const JIRA_KEY = /^TPMO-\d+$/;

export function keyNames(
  caps: { key: string; name?: unknown }[] | null | undefined,
  shortNames: unknown
): Record<string, string> {
  const names: Record<string, string> = {};
  (caps || []).forEach((c) => {
    const n = String(c.name || '').replace(/ \(capability\)\s*$/, '');
    if (n && n.length <= NAME_MAX) names[c.key] = n;
  });
  Object.entries(isDict(shortNames) ? shortNames : {}).forEach(([k, v]) => {
    if (isText(v)) names[k] = v.trim();
  });
  return names;
}

export function expandKeys<T>(text: T, names: Record<string, string>): T | string {
  if (typeof text !== 'string') return text;
  const seen = new Set<string>();
  return text.replace(KEY_TOKEN, (token: string, key: string) => {
    if (!names[key]) return token;
    if (seen.has(key)) return names[key];
    seen.add(key);
    return `${names[key]} (${key})`;
  });
}

export function refLines(refs: unknown, names: Record<string, string>): string[] {
  if (!Array.isArray(refs)) return [String(refs)];
  const label = (k: string) => {
    const n = names[k] || k;
    const short = n.length > REF_NAME_MAX ? `${n.slice(0, REF_NAME_MAX - 1)}…` : n;
    return `${short} · ${k.replace(/^TPMO-/, '')}`;
  };
  if (refs.length <= MAX_REF_LINES) return refs.map(label);
  return [...refs.slice(0, 2).map(label), `+${refs.length - 2} more`];
}

export function trimText(t: unknown, max: number): string {
  const s = String(t || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  const kept = space > max * TRIM_AT_SPACE_MIN ? cut.slice(0, space) : cut;
  return `${kept.replace(/[\s,;:.\u2013-]+$/, '')}\u2026`;
}

export function shownAsks(asks: { outbound?: Ask[]; inbound?: Ask[] } | null | undefined): {
  shown: Ask[];
  hidden: Ask[];
} {
  const all = [...(asks?.outbound || []), ...(asks?.inbound || [])];
  const ordered = [...all.filter((x) => x.needs_point), ...all.filter((x) => !x.needs_point)];
  return { shown: ordered.slice(0, MAX_ASK_ROWS), hidden: ordered.slice(MAX_ASK_ROWS) };
}

export function carriedSuffix(n: number | null | undefined): string {
  if (!n) return '';
  return n > 1 ? `  [Carried over ${n}x]` : '  [Carried over]';
}

export function fileBaseName(initiative: { key: string }, generated: string): string {
  return `${initiative.key} Initiative Review ${generated}`;
}

export const isString = (v: unknown): v is string => typeof v === 'string';
export const listOf = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
export const isArr = (v: unknown): v is unknown[] => Array.isArray(v);
export const dictOf = (v: unknown): Dict => (isDict(v) ? v : {});
export const lengthOrUndefined = (v: unknown): number | undefined =>
  !v ? 0 : isString(v) || isArr(v) ? v.length : undefined;
export const lengthOf = (v: unknown): number => (isString(v) || isArr(v) ? v.length : 0);
export const linesOf = (v: unknown): unknown[] => (isArr(v) ? v : [v]);
export const oneOf = (list: readonly string[], v: unknown): boolean => list.some((x) => x === v);
