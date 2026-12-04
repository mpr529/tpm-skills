import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { errorText } from './cli.ts';
import { compactRequests } from './compact_requests.ts';
import { createDeck, rgbColor } from './slides_api.ts';
import type {
  Align,
  Deck,
  Dimension,
  ElementProperties,
  RunOptions,
  ShapeProperties,
  Slide,
  SlidesRequest,
  TextOptions,
  TextStyle,
  Valign,
} from './slides_api.ts';

const USAGE =
  'Usage: node scripts/slides_requests.ts --extract <extract.json> --authored <review.json> [--asks <asks.json>] [--heads-up <heads_up.json>] --out-dir <dir>';

const FONT = 'Roboto';
const C = {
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
const ACCENTS = [C.green, C.blue, C.orange, C.purple];
const TYPE_CHIP_FILL: Readonly<Record<string, string>> = {
  Decision: C.purple,
  'Check-in': C.blue,
  Customer: C.green,
  Delivery: C.steel,
};
const TODO_TAG = 'TO DO';
const INTRO_TODO =
  'Before you send: fill the brackets and edit or delete any draft you do not want. Then ask your AI agent to finalize the deck with the tpm-initiative-review-deck skill; it clears the yellow.';

const TAGS = ['CAPACITY', 'DATE SLIP', 'DEPENDENCY', 'DECISION', 'EXTERNAL', 'SCOPE'];
const DIRECTIONS = [
  'Date Pushed Out',
  'Date Pulled In',
  'Milestone Delivered',
  'Watch',
  'Scope Changed',
];
const FOCUS_TYPES = ['Decision', 'Check-in', 'Customer', 'Delivery'];
const OUTCOMES = ['Done', 'Partial', 'Not done', 'Dropped', '[Confirm]'];
const COMING_TAGS = ['RISK', 'DEMO'];
const DRAFT_KEYS = ['concerns', 'questions', 'help', 'fyi'];
const LEAD_ROWS = [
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

const MAX_ATTENTION_PER_SLIDE = 6;
const MAX_ATTENTION_WITH_HEADS_UP = 5;
const MAX_REST_PER_SLIDE = 5;
const MAX_NOTE_CHARS = 130;
const MAX_NEXT = 6;
const MAX_PRIOR = 6;
const MAX_THEMES = 5;
const MAX_MOVES = 3;
const SUBTITLE_MAX = 240;
const MAX_COMING_ITEMS = 6;
const NAME_MAX = 46;
const DRAFT_LINE_MAX = 70;
const MAX_STATUS_ITEMS = 3;
const GROUP_LINE_MAX = 45;
const MAX_GROUP_LINES = 2;
const MAX_ASK_ROWS = 6;
const ASK_TEXT_MAX = 70;
const ASK_POINT_MAX = 70;
const ASK_RED = ['NOT COMMITTED', 'DEFERRED', 'PAST NEED-BY'];
const ASK_ORANGE = ['FLAGGED', 'NOT STARTED', 'NOT COMMITTED YET', 'RE-CONFIRM'];
const KEY_LIST = /\bTPMO-\d+(?:(?:,\s*(?:and\s+)?|\s+and\s+|\s*\/\s*)\d+\b(?![-/]\d))*/g;
const LIST_NUMBER = /(TPMO-)?(\d+)/g;
const SLIPPED_MAX = 130;
const GROUP_LABEL_MAX = 40;
const GROUP_LABEL_LINE = 34;
const GROUP_DESCRIPTION_MAX = 120;
// Heights Google Slides draws on the status slide, in authored inches, measured on rendered decks.
// Slides pads every cell and never draws a row shorter than its text plus that padding, so
// planning shorter rows only hides the overflow. Every group cell holds two lines (the name and
// the L2 count), a long name three; "Not started" wraps in its column, so the header is two lines.
const STATUS_TABLE_TOP = 2.02;
const STATUS_TABLE_GAP = 0.12;
const STATUS_BOTTOM = 6.85;
const GROUP_HEAD_H = 0.53;
const GROUP_ROW_H = 0.58;
const GROUP_ROW_LONG_H = 0.72;
const MOVES_HEADING_H = 0.33;
const MOVES_HEAD_H = 0.42;
const MOVES_ROW_H = 0.44;

const SW = 13.33;
const SH = 7.5;
const MX = 0.6;

type Dict = { [key: string]: unknown };
type Tone = 'green' | 'yellow' | 'red' | 'none';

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

const isText = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';
const isIso = (v: unknown): v is string =>
  typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
const isDict = (v: unknown): v is Dict => Boolean(v) && typeof v === 'object';
const isDictList = (v: unknown): v is Dict[] => Array.isArray(v) && v.every(isDict);

function fmtDate(iso: unknown): string {
  if (!isIso(iso)) return '–';
  const [y = '', m, d] = iso.split('-');
  return `${Number(m)}/${Number(d)}/${y.slice(2)}`;
}

function fmtCo(co: unknown): string {
  if (isIso(co)) return fmtDate(co);
  if (!isText(co)) return '–';
  const q = co.match(/^(\d{4})-Q([1-4])$/);
  return q ? `Q${q[2]} ${q[1]}` : co.trim();
}

function fmtMonthDay(iso: unknown): string {
  if (!isIso(iso)) return '–';
  const [, m, d] = iso.split('-');
  return `${Number(m)}/${Number(d)}`;
}

function ragClass(rag: unknown): Tone {
  if (!isText(rag)) return 'none';
  if (/^on track/i.test(rag)) return 'green';
  if (/^at risk/i.test(rag)) return 'yellow';
  if (/^critical/i.test(rag)) return 'red';
  return 'none';
}

const isDone = (c: Capability): boolean => c.status === 'Done' || c.status === 'Closed';

function attentionCapabilities(caps: Capability[]): Capability[] {
  const open = caps.filter((c) => !isDone(c));
  const red = open.filter((c) => ragClass(c.rag) === 'red');
  const yellow = open.filter((c) => ragClass(c.rag) === 'yellow');
  return [...red, ...yellow];
}

function restCapabilities(caps: Capability[]): Capability[] {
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

function healthCounts(caps: Capability[]): HealthCounts {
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

function pillFor(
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

function chunk<T>(list: T[], size: number): T[][] {
  const pages = Math.max(1, Math.ceil(list.length / size));
  const per = Math.ceil(list.length / pages);
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += per) out.push(list.slice(i, i + per));
  return out.length ? out : [[]];
}

export type RestRow =
  | { kind: 'label'; label: string }
  | { kind: 'cap'; cap: Capability; group?: string };

function restRows({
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

const OTHER_GROUP = 'Other';
const OTHER_GROUP_NOTE = 'Capabilities that carry none of the group labels.';

function groupMembers<C extends { key?: unknown }>(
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

function groupPages({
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

function groupHealth(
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

function capabilityName(
  cap: { key: string; name: string },
  shortNames?: Record<string, string> | null
): string {
  const name = shortNames?.[cap.key] || cap.name.replace(/ \(capability\)\s*$/, '');
  return name.length > NAME_MAX ? `${name.slice(0, NAME_MAX - 1)}…` : name;
}

const KEY_TOKEN = /\{(TPMO-\d+)\}/g;
const BARE_KEY = /(?<!\()\bTPMO-\d+\b(?!\))/;
const JIRA_KEY = /^TPMO-\d+$/;

function keyNames(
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

function expandKeys<T>(text: T, names: Record<string, string>): T | string {
  if (typeof text !== 'string') return text;
  const seen = new Set<string>();
  return text.replace(KEY_TOKEN, (token: string, key: string) => {
    if (!names[key]) return token;
    if (seen.has(key)) return names[key];
    seen.add(key);
    return `${names[key]} (${key})`;
  });
}

function refLines(refs: unknown, names: Record<string, string>): string[] {
  if (!Array.isArray(refs)) return [String(refs)];
  const label = (k: string) => {
    const n = names[k] || k;
    const short = n.length > 24 ? `${n.slice(0, 23)}…` : n;
    return `${short} · ${k.replace(/^TPMO-/, '')}`;
  };
  if (refs.length <= 3) return refs.map(label);
  return [...refs.slice(0, 2).map(label), `+${refs.length - 2} more`];
}

function trimText(t: unknown, max: number): string {
  const s = String(t || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  const kept = space > max * 0.6 ? cut.slice(0, space) : cut;
  return `${kept.replace(/[\s,;:.\u2013-]+$/, '')}\u2026`;
}

function shownAsks(asks: { outbound?: Ask[]; inbound?: Ask[] } | null | undefined): {
  shown: Ask[];
  hidden: Ask[];
} {
  const all = [...(asks?.outbound || []), ...(asks?.inbound || [])];
  const ordered = [...all.filter((x) => x.needs_point), ...all.filter((x) => !x.needs_point)];
  return { shown: ordered.slice(0, MAX_ASK_ROWS), hidden: ordered.slice(MAX_ASK_ROWS) };
}

function carriedSuffix(n: number | null | undefined): string {
  if (!n) return '';
  return n > 1 ? `  [Carried over ${n}x]` : '  [Carried over]';
}

function fileBaseName(initiative: { key: string }, generated: string): string {
  return `${initiative.key} Initiative Review ${generated}`;
}

const isString = (v: unknown): v is string => typeof v === 'string';
const listOf = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const isArr = (v: unknown): v is unknown[] => Array.isArray(v);
const dictOf = (v: unknown): Dict => (isDict(v) ? v : {});
const lengthOrUndefined = (v: unknown): number | undefined =>
  !v ? 0 : isString(v) || isArr(v) ? v.length : undefined;
const lengthOf = (v: unknown): number => (isString(v) || isArr(v) ? v.length : 0);
const linesOf = (v: unknown): unknown[] => (isArr(v) ? v : [v]);
const oneOf = (list: readonly string[], v: unknown): boolean => list.some((x) => x === v);

/** What is wrong with one capability, each as `field message`; `seen` collects the keys already used. */
function capabilityProblems(c: unknown, seen: Set<string>): string[] {
  const d = dictOf(c);
  const out: string[] = [];
  const key = d['key'];
  if (!isText(key)) out.push('key is required');
  else if (seen.has(key)) out.push(`key ${key} is duplicated`);
  else seen.add(key);
  if (!isText(d['name'])) out.push('name is required');
  if (!isText(d['status'])) out.push('status is required');
  for (const f of ['eap', 'ga', 'update']) {
    if (d[f] != null && !isIso(d[f])) out.push(`${f} must be YYYY-MM-DD or null`);
  }
  if (d['co'] != null && !isString(d['co'])) out.push('co must be text or null');
  return out;
}

/** A capability as far as `validate` checks one; the other fields are read through helpers that take any value. */
const isCapability = (c: unknown): c is Capability =>
  isDict(c) && capabilityProblems(c, new Set()).length === 0;

const isAsk = (x: unknown): x is Ask =>
  isDict(x) &&
  isText(x['id']) &&
  isText(x['need']) &&
  isArr(x['flags']) &&
  typeof x['needs_point'] === 'boolean';

/** Every problem `data` has as review data; empty when it is a `ReviewData`. */
function validate(data: unknown): string[] {
  if (!isDict(data)) return ['slides_requests: data file must hold a JSON object'];
  const errors: string[] = [];
  const err = (msg: string) => errors.push(`slides_requests: ${msg}`);
  const iniRaw = data['initiative'];
  const ini = dictOf(iniRaw);
  const hu = data['heads_up'];
  const huView = dictOf(hu);
  const matching = Boolean(hu && huView['enrolled']);
  if (hu) {
    const key = ini['key'];
    if (huView['l1_key'] !== key)
      err(`heads_up.l1_key ${huView['l1_key']} is not this initiative (${key})`);
    if (typeof huView['enrolled'] !== 'boolean') err('heads_up.enrolled must be true or false');
    else if (huView['enrolled']) {
      if (!isArr(huView['l1_view'])) err('heads_up.l1_view must be an array');
      const byL2 = huView['by_l2'];
      if (!byL2 || typeof byL2 !== 'object') err('heads_up.by_l2 must be an object');
      if (!/^https:\/\//.test(String(huView['l1_link'] || '')))
        err('heads_up.l1_link must be an https link');
    }
  }
  const openIds = new Set(matching ? listOf(huView['open_risks']).map((r) => dictOf(r)['id']) : []);
  const checkMatches = (label: string, value: unknown) => {
    if (matching) {
      if (!isArr(value))
        err(
          `${label}.heads_up is required with Heads Up data: list the ids of the open Heads Up risks it matches, or [] when none does`
        );
      else
        value.forEach((id) => {
          if (!openIds.has(id))
            err(
              `${label}.heads_up ${JSON.stringify(id)} is not an open Heads Up risk of this initiative`
            );
        });
    } else if (value !== undefined && !hu)
      err(`${label}.heads_up needs --heads-up data: pass the heads_up.json from heads_up.ts`);
  };
  // oxlint-disable-next-line eslint/max-params -- a type predicate narrows its first parameter, so it stays positional
  const list = (v: unknown, label: string, min: number, max: number): v is unknown[] => {
    if (!isArr(v)) {
      err(`${label} must be an array`);
      return false;
    }
    if (v.length < min || v.length > max) {
      err(`${label} needs ${min}–${max} entries, got ${v.length}`);
    }
    return true;
  };

  if (!iniRaw || typeof iniRaw !== 'object') err('initiative is required');
  else {
    if (!/^[A-Z][A-Z0-9]+-\d+$/.test(String(ini['key'] || '')))
      err(`initiative.key must be a Jira key, got ${JSON.stringify(ini['key'])}`);
    if (!isText(ini['title'])) err('initiative.title is required');
    const subtitle = ini['subtitle'];
    if (!isText(subtitle)) err('initiative.subtitle is required');
    else if (subtitle.length > SUBTITLE_MAX)
      err(
        `initiative.subtitle is ${subtitle.length} characters; the limit is ${SUBTITLE_MAX} so it fits on two lines`
      );
  }
  if (!isIso(data['generated'])) err('generated must be YYYY-MM-DD');
  if (!isIso(data['baseline_date'])) err('baseline_date must be YYYY-MM-DD');

  const caps = data['capabilities'];
  if (list(caps, 'capabilities', 1, 60)) {
    const seen = new Set<string>();
    const before = errors.length;
    caps.forEach((c, i) => {
      capabilityProblems(c, seen).forEach((problem) => err(`capabilities[${i}].${problem}`));
    });
    if (errors.length === before && caps.every(isCapability)) {
      const notes = dictOf(data['status_notes']);
      Object.entries(data['status_notes'] || {}).forEach(([k, v]) => {
        if (!seen.has(k)) err(`status_notes.${k} is not a capability in this review`);
        else if (!isText(v) || v.length > MAX_NOTE_CHARS)
          err(`status_notes.${k} must be text of at most ${MAX_NOTE_CHARS} characters`);
      });
      restCapabilities(caps).forEach((c) => {
        if (
          ragClass(c.rag) === 'green' &&
          !isDone(c) &&
          isText(c.status_update) &&
          !isText(notes[c.key])
        )
          err(`status_notes.${c.key} is required because ${c.key} is On Track`);
      });
      const whys = dictOf(data['why']);
      attentionCapabilities(caps).forEach((c) => {
        const w = whys[c.key];
        const view = dictOf(w);
        const tags = view['tags'];
        if (!w || !isArr(tags) || tags.length === 0 || !isText(view['text'])) {
          err(`why.${c.key} needs tags and text because ${c.key} is ${c.rag}`);
        } else if (tags.some((t) => !oneOf(TAGS, t))) {
          err(`why.${c.key}.tags must come from ${TAGS.join(', ')}`);
        }
        if (w) checkMatches(`why.${c.key}`, view['heads_up']);
      });
    }
  }
  const capDicts = isArr(caps) ? caps.filter(isDict) : [];

  const reviewGroups = data['review_groups'];
  const bullets = data['status_bullets'];
  if (isArr(reviewGroups)) {
    if (!isArr(bullets)) err('status_bullets is required');
    else {
      const b = bullets[0];
      const items = b ? linesOf(dictOf(b)['text']) : [];
      if (bullets.length !== 1 || dictOf(b)['label'] !== 'Slipped')
        err(
          'status_bullets needs exactly one Slipped entry when the L1 defines review groups; Landing and Watch go in group_status'
        );
      else if (items.length === 0 || !items.every(isText))
        err('status_bullets[0] needs text (one line, or a list of lines)');
      else if (items.length > MAX_STATUS_ITEMS)
        err(`status_bullets[0].text has ${items.length} lines; the limit is ${MAX_STATUS_ITEMS}`);
      else if (items.join('  ·  ').length > SLIPPED_MAX)
        err(
          `status_bullets[0].text is ${items.join('  ·  ').length} characters joined; the Slipped line holds ${SLIPPED_MAX}`
        );
    }
    reviewGroups.forEach((g, i) => {
      const view = dictOf(g);
      const label = view['label'];
      if (!isText(label) || label.length > GROUP_LABEL_MAX)
        err(
          `review group ${i + 1} heading must be 1 to ${GROUP_LABEL_MAX} characters; rerun extract_jira.ts, which shortens it`
        );
      if (lengthOf(view['description']) > GROUP_DESCRIPTION_MAX)
        err(
          `review group ${i + 1} description is over ${GROUP_DESCRIPTION_MAX} characters; rerun extract_jira.ts, which shortens it`
        );
      if (!isArr(view['keys']))
        err(`review group ${i + 1} keys must be a list of capability keys; rerun extract_jira.ts`);
    });
    const labels = new Set<unknown>(
      reviewGroups.map((g) => dictOf(g)['label']).concat(OTHER_GROUP)
    );
    const rowLabels = groupMembers(
      capDicts,
      reviewGroups.map((g) => {
        const view = dictOf(g);
        return { label: String(view['label']), keys: listOf(view['keys']) };
      })
    ).map((g) => g.label);
    const shown = rowLabels.filter((l) => l !== OTHER_GROUP);
    // The group table also has a row for Other when some capabilities are in no group.
    const roomFor = movesThatFit(rowLabels);
    const moves = data['moves'];
    const moveCount = isArr(moves) ? moves.length : 0;
    // The Moved table always draws at least one row ("Nothing moved in this window"), so no
    // room at all is an error even with no moves.
    if (roomFor === 0)
      err(
        `${rowLabels.length} group rows fill the status slide and leave no room for the Moved table; the L1 defines too many groups for one slide`
      );
    else if (moveCount > roomFor)
      err(
        `moves has ${moveCount} entries, but under ${rowLabels.length} group rows the status slide has room for ${roomFor}; keep the most important and put the rest in the Slipped line`
      );
    const gs = data['group_status'];
    if (!isDict(gs) || isArr(gs)) err('group_status is required when the L1 defines review groups');
    else {
      shown.forEach((l) => {
        if (!gs[l]) err(`group_status needs an entry for ${l}`);
      });
      Object.entries(gs).forEach(([l, v]) => {
        if (!labels.has(l)) err(`group_status has ${l}, which is not a review group`);
        else if (!isDict(v)) err(`group_status.${l} needs landing and watch`);
        else
          ['landing', 'watch'].forEach((f) => {
            const items = linesOf(v[f]);
            if (!items.length || !items.every(isText))
              err(`group_status.${l}.${f} needs text (one line, or a list of lines; "–" for none)`);
            else if (items.length > MAX_GROUP_LINES)
              err(
                `group_status.${l}.${f} has ${items.length} lines; the limit is ${MAX_GROUP_LINES}`
              );
            else
              items.forEach((t, j) => {
                if (t.length > GROUP_LINE_MAX)
                  err(
                    `group_status.${l}.${f}[${j}] is ${t.length} characters; the limit is ${GROUP_LINE_MAX}`
                  );
              });
          });
      });
    }
  } else if (data['group_status'] != null) {
    err('group_status is only used when the L1 defines review groups');
  }
  if (!isArr(reviewGroups) && list(bullets, 'status_bullets', 3, 3)) {
    bullets.forEach((b, i) => {
      const view = dictOf(b);
      const items = linesOf(view['text']);
      if (!isText(view['label']) || items.length === 0 || !items.every(isText))
        err(`status_bullets[${i}] needs a label and text (one line, or a list of lines)`);
      else if (items.length > MAX_STATUS_ITEMS)
        err(
          `status_bullets[${i}].text has ${items.length} lines; the limit is ${MAX_STATUS_ITEMS}`
        );
    });
  }
  const groups = data['groups'];
  if (groups != null && isArr(reviewGroups)) {
    err(
      'groups come from the Review Deck Groups section on the L1 for this initiative; leave groups out of the authored file'
    );
  } else if (groups != null) {
    if (!isArr(groups)) err('groups must be an array');
    else {
      const capKeys = new Set(capDicts.map((c) => c['key']));
      const grouped = new Set<unknown>();
      groups.forEach((g, i) => {
        const view = dictOf(g);
        if (!isText(view['label'])) err(`groups[${i}].label is required`);
        const keys = view['keys'];
        if (!isArr(keys) || keys.length === 0)
          err(`groups[${i}].keys needs at least one capability key`);
        else
          keys.forEach((k) => {
            if (!capKeys.has(k))
              err(`groups[${i}].keys has ${k}, which is not a capability in this review`);
            else if (grouped.has(k))
              err(`groups[${i}].keys has ${k}, which is already in another group`);
            else grouped.add(k);
          });
      });
    }
  }
  const extracted = listOf(dictOf(data['signals'])['moves'])
    .map(dictOf)
    .filter(
      (m) =>
        m['field'] !== 'Status' &&
        (m['field'] !== 'RAG' || ['yellow', 'red'].includes(ragClass(m['to'])))
    );
  const moves = data['moves'];
  if (lengthOrUndefined(moves) === 0 && extracted.length > 0) {
    err(
      `moves is empty but the extract lists ${extracted.length} change(s) since the baseline (for example ${extracted[0]?.['key']} ${extracted[0]?.['field']}); add them to moves, or the slide will wrongly say nothing moved`
    );
  }
  if (list(moves, 'moves', 0, MAX_MOVES)) {
    moves.forEach((m, i) => {
      const view = dictOf(m);
      if (!isText(view['epic']) || !isText(view['change']) || !isText(view['when']))
        err(`moves[${i}] needs epic, change and when`);
      if (!oneOf(DIRECTIONS, view['direction']))
        err(`moves[${i}].direction must be one of ${DIRECTIONS.join(', ')}`);
    });
  }
  const themes = data['themes'];
  if (list(themes, 'themes', 1, MAX_THEMES)) {
    const names = dictOf(data['key_names']);
    themes.forEach((t, i) => {
      const view = dictOf(t);
      checkMatches(`themes[${i}]`, view['heads_up']);
      ['title', 'evidence'].forEach((f) => {
        if (!isText(view[f])) err(`themes[${i}].${f} is required`);
      });
      if (!isText(view['question']) && !isText(view['mitigation']))
        err(`themes[${i}] needs a mitigation, a question, or both`);
      const refs = view['refs'];
      if (isArr(refs)) {
        if (refs.length === 0) err(`themes[${i}].refs is required`);
        refs.forEach((k) => {
          if (!JIRA_KEY.test(String(k)))
            err(`themes[${i}].refs entry ${JSON.stringify(k)} is not a Jira key`);
          else if (!names[String(k)])
            err(`themes[${i}].refs has no name for ${k}; add short_names.${k}`);
        });
      } else if (!isText(refs)) err(`themes[${i}].refs is required`);
      ['evidence', 'question', 'mitigation'].forEach((f) => {
        const value = view[f];
        const m = isText(value) && value.match(BARE_KEY);
        if (m)
          err(
            `themes[${i}].${f} shows ${m[0]} without a name; write {${m[0]}} so it reads Name (${m[0]})`
          );
      });
    });
  }
  const tokenFields: [string, unknown][] = [
    ...listOf(themes).flatMap((t, i) =>
      ['title', 'evidence', 'question', 'mitigation'].map((f): [string, unknown] => [
        `themes[${i}].${f}`,
        dictOf(t)[f],
      ])
    ),
    ...listOf(bullets).flatMap((b, i) =>
      linesOf(dictOf(b)['text']).map((line, j): [string, unknown] => [
        `status_bullets[${i}].text[${j}]`,
        line,
      ])
    ),
    ...Object.entries(dictOf(data['group_status'])).flatMap(([l, v]) =>
      ['landing', 'watch'].flatMap((f) =>
        linesOf(dictOf(v)[f]).map((line, j): [string, unknown] => [
          `group_status.${l}.${f}[${j}]`,
          line,
        ])
      )
    ),
    ...Object.entries(dictOf(data['lead_drafts'])).flatMap(([k, v]) =>
      isArr(v) ? v.map((line, i): [string, unknown] => [`lead_drafts.${k}[${i}]`, line]) : []
    ),
    ...Object.entries(dictOf(data['why'])).map(([k, w]): [string, unknown] => [
      `why.${k}.text`,
      dictOf(w)['text'],
    ]),
  ];
  tokenFields.forEach(([where, text]) => {
    (isString(text) ? [...text.matchAll(KEY_TOKEN)] : []).forEach((m) =>
      err(
        `${where} has {${m[1]}} but no name for it; add short_names.${m[1]} (names over ${NAME_MAX} characters also need a short name)`
      )
    );
  });
  const drafts = dictOf(data['lead_drafts']);
  if (drafts['decisions'] != null)
    err('lead_drafts.decisions was removed; put those lines under lead_drafts.help');
  DRAFT_KEYS.forEach((k) => {
    const lines = drafts[k];
    if (lines != null && (!isArr(lines) || lines.length > 4 || lines.some((d) => !isText(d)))) {
      err(`lead_drafts.${k} must be up to 4 text lines`);
    } else if (isArr(lines) && lines.some((d) => lengthOf(d) > DRAFT_LINE_MAX)) {
      err(
        `lead_drafts.${k} has a line over ${DRAFT_LINE_MAX} characters, which wraps past its row`
      );
    }
  });
  const next = data['next'];
  if (list(next, 'next', 1, MAX_NEXT)) {
    next.forEach((r, i) => {
      const view = dictOf(r);
      if (!oneOf(FOCUS_TYPES, view['type']))
        err(`next[${i}].type must be one of ${FOCUS_TYPES.join(', ')}`);
      ['when', 'text', 'who'].forEach((f) => {
        if (!isText(view[f])) err(`next[${i}].${f} is required (use "No date" or "–")`);
      });
      const carried = view['carried'];
      if (carried != null && !(Number.isInteger(carried) && Number(carried) >= 1))
        err(`next[${i}].carried must be an integer of 1 or more`);
    });
  }
  const coming = data['coming'];
  if (list(coming, 'coming', 1, 3)) {
    coming.forEach((col, i) => {
      const view = dictOf(col);
      if (!isText(view['month'])) err(`coming[${i}].month is required`);
      const items = view['items'];
      if (!isArr(items) || items.length < 1 || items.length > MAX_COMING_ITEMS) {
        err(`coming[${i}].items needs 1–${MAX_COMING_ITEMS} entries`);
      } else {
        items.forEach((it, j) => {
          const item = dictOf(it);
          if (!isText(item['when']) || !isText(item['text']) || !isText(item['key']))
            err(`coming[${i}].items[${j}] needs when, text and key`);
          if (listOf(item['tags']).some((t) => !oneOf(COMING_TAGS, t)))
            err(`coming[${i}].items[${j}].tags must come from ${COMING_TAGS.join(', ')}`);
        });
      }
    });
  }
  const prior = data['prior'];
  if (prior != null) {
    const view = dictOf(prior);
    if (!isIso(view['date'])) err('prior.date must be YYYY-MM-DD');
    const rows = view['rows'];
    if (list(rows, 'prior.rows', 1, MAX_PRIOR)) {
      rows.forEach((r, i) => {
        const row = dictOf(r);
        if (!oneOf(FOCUS_TYPES, row['type']))
          err(`prior.rows[${i}].type must be one of ${FOCUS_TYPES.join(', ')}`);
        if (!oneOf(OUTCOMES, row['outcome']))
          err(`prior.rows[${i}].outcome must be one of ${OUTCOMES.join(', ')}`);
        if (!isText(row['focus']) || !isText(row['happened']))
          err(`prior.rows[${i}] needs focus and happened`);
      });
    }
  }

  const asks = data['asks'];
  const askPoints = dictOf(data['ask_points']);
  if (asks != null) {
    const a = dictOf(asks);
    const outbound = a['outbound'];
    const inbound = a['inbound'];
    if (!asks || typeof asks !== 'object' || !isArr(outbound) || !isArr(inbound)) {
      err('asks must be the output of scripts/extract_asks.ts');
    } else {
      if (iniRaw && a['initiative_key'] !== ini['key'])
        err(
          `asks is for ${a['initiative_key']}, not ${ini['key']}; run extract_asks.ts for this key`
        );
      const all = [...outbound, ...inbound];
      all.forEach((x, i) => {
        if (!isAsk(x)) err(`asks entry ${i} needs id, need, flags and needs_point`);
      });
      const ids = new Set(all.map((x) => dictOf(x)['id']));
      Object.keys(askPoints).forEach((id) => {
        if (!ids.has(id)) err(`ask_points.${id} is not an ask in asks.json`);
      });
      Object.entries(dictOf(data['ask_short'])).forEach(([id, t]) => {
        if (!ids.has(id)) err(`ask_short.${id} is not an ask in asks.json`);
        else if (!isText(t) || t.length > ASK_TEXT_MAX)
          err(`ask_short.${id} must be 1–${ASK_TEXT_MAX} characters`);
      });
      shownAsks({ outbound: outbound.filter(isAsk), inbound: inbound.filter(isAsk) })
        .shown.filter((x) => x.needs_point)
        .forEach((x) => {
          const point = askPoints[x.id];
          if (!isText(point)) err(`ask_points.${x.id} is required (${x.flags.join(', ')})`);
          else if (point.length > ASK_POINT_MAX)
            err(`ask_points.${x.id} is ${point.length} characters; keep it to ${ASK_POINT_MAX}`);
        });
    }
  } else if (data['ask_points'] && Object.keys(data['ask_points']).length) {
    err('ask_points needs the asks file from extract_asks.ts (--asks)');
  }
  return errors;
}

/** Narrows `data` to `ReviewData` once `validate` finds nothing; `fail` gets the errors otherwise. */
function assertReviewData(
  data: unknown,
  fail: (errors: string[]) => never
): asserts data is ReviewData {
  const errors = validate(data);
  if (errors.length) fail(errors);
}

function speakerNotes(key: string): string {
  return [
    'Clearing the template material before you send this deck',
    '',
    'Yellow means a lead still has to act. Bracketed boxes (TO DO) are for your own words. Yellow drafts and rows came from Jira: edit or delete the ones you do not want.',
    '',
    'When the content is ready, ask your AI agent to use the tpm-initiative-review-deck skill and say: "Finalize the ' +
      key +
      ' deck" with this deck\'s link. The skill clears the yellow and the TO DO tags everywhere, removes the note on this slide, and strips the footer and column wording that explains the drafts. It keeps all text, including any bracketed text you left. It tells you in chat what it cleared without a sign-off.',
    '',
    'Then delete these notes if you do not want them in the pre-read.',
  ].join('\n');
}

function normalizeBase(url: unknown): string | null {
  const u = typeof url === 'string' ? url.trim().replace(/\/+$/, '') : '';
  return /^https?:\/\/[^\s/]+(\/[^\s]*)?$/.test(u) ? u : null;
}

function httpsLink(url: unknown): string | null {
  const u = typeof url === 'string' ? url.trim() : '';
  if (!/^https:\/\/\S+$/.test(u) || /[.,)]$/.test(u)) return null;
  return u;
}

function mergeInitiative(fromJira: unknown, authored: unknown): Dict {
  const merged: Dict = {
    ...(isDict(fromJira) ? fromJira : {}),
    ...(isDict(authored) ? authored : {}),
  };
  if (isDict(fromJira)) {
    ['key', 'title', 'rag'].forEach((k) => {
      if (fromJira[k] !== undefined && fromJira[k] !== null) merged[k] = fromJira[k];
    });
  }
  return merged;
}

/**
 * Merge the extract, the authored file and the Heads Up selection into the data `validate` checks.
 * The inputs are unchecked JSON; anything `validate` would reject is passed through as it came, so
 * the result is not a `ReviewData` until `assertReviewData` says so.
 */
function mergeInputs({
  extract,
  authored,
  headsUp,
}: {
  extract: unknown;
  authored: unknown;
  headsUp?: unknown;
}): Dict {
  const ex: Dict = isDict(extract) ? extract : {};
  const au: Dict = isDict(authored) ? authored : {};
  const keep = [
    'key',
    'name',
    'status',
    'rag',
    'em',
    'roles',
    'co',
    'eap',
    'ga',
    'update',
    'status_update',
  ];
  const rawCaps = ex['capabilities'];
  const capsOut = (isDictList(rawCaps) ? rawCaps : []).map(
    (c) =>
      Object.fromEntries(
        keep.map((k) => [k, c[k] === undefined ? null : c[k]])
      ) as unknown as Capability
  );
  const names = keyNames(capsOut, au['short_names']);
  const ex1 = (t: unknown) =>
    Array.isArray(t) ? t.map((x: unknown) => expandKeys(x, names)) : expandKeys(t, names);
  const leadDrafts = au['lead_drafts'];
  const drafts = isDict(leadDrafts) ? leadDrafts : null;
  const groupStatus = au['group_status'];
  const why = au['why'];
  const askPoints = au['ask_points'];
  const merged: Dict = {
    ...au,
    key_names: names,
    jira_base_url: normalizeBase(au['jira_base_url'] || ex['jira_base_url']),
    themes: isDictList(au['themes'])
      ? au['themes'].map((t) => ({
          ...t,
          title: ex1(t['title']),
          evidence: ex1(t['evidence']),
          question: ex1(t['question']),
          mitigation: ex1(t['mitigation']),
        }))
      : au['themes'],
    group_status:
      isDict(groupStatus) && !Array.isArray(groupStatus)
        ? Object.fromEntries(
            Object.entries(groupStatus).map(([l, v]) => [
              l,
              isDict(v) ? { ...v, landing: ex1(v['landing']), watch: ex1(v['watch']) } : v,
            ])
          )
        : groupStatus,
    status_bullets: isDictList(au['status_bullets'])
      ? au['status_bullets'].map((b) => ({ ...b, text: ex1(b['text']) }))
      : au['status_bullets'],
    lead_drafts: drafts
      ? Object.fromEntries(
          Object.entries(drafts).map(([k, v]) => [k, Array.isArray(v) ? v.map(ex1) : v])
        )
      : leadDrafts,
    why: isDict(why)
      ? Object.fromEntries(
          Object.entries(why).map(([k, w]) => [
            k,
            isDict(w) && w['text'] ? { ...w, text: ex1(w['text']) } : w,
          ])
        )
      : {},
    ask_points: isDict(askPoints)
      ? Object.fromEntries(Object.entries(askPoints).map(([k, v]) => [k, ex1(v)]))
      : askPoints,
    initiative: mergeInitiative(ex['initiative'], au['initiative']),
    generated: au['generated'] || ex['generated'],
    baseline_date: au['baseline_date'] || ex['baseline_date'],
    capabilities: capsOut,
    status_notes: au['status_notes'] || {},
    next: isDictList(au['next'])
      ? au['next'].map((r) => ({ ...r, text: ex1(r['text']) }))
      : au['next'],
    moves: au['moves'] || [],
    signals: ex['signals'] || null,
    review_groups: isDictList(ex['groups'])
      ? ex['groups'].map((g) => {
          const keys = g['keys'];
          return {
            label: g['label'],
            description: g['description'] || '',
            keys: Array.isArray(keys)
              ? keys.filter((k: unknown) => capsOut.some((c) => c.key === k))
              : [],
          };
        })
      : null,
    heads_up: isDict(headsUp) ? headsUp : null,
  };
  return merged;
}

/** Run options as the slide code writes them; the adapter maps them onto slides_api's. */
interface RunOpts extends RunOptions {
  bullet?: { indent: number };
  fontFace?: string;
}
export interface Run {
  text: string;
  options?: RunOpts;
}
interface SizedRun {
  text: string;
  options: RunOpts;
}
type Content = string | Run[];
interface Fill {
  color: string;
}
interface CellOpts extends RunOpts {
  fill?: Fill;
}
export interface Cell {
  text: Content;
  options?: CellOpts;
}
interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
interface TextOpts extends Box {
  fontFace?: string;
  fontSize?: number;
  color?: string;
  bold?: boolean;
  italic?: boolean;
  align?: Align;
  valign?: Valign;
  margin?: number;
  charSpacing?: number;
  shape?: 'roundRect';
  rectRadius?: number;
  fill?: Fill;
  todo?: { dash?: boolean };
}
interface ShapeOpts extends Box {
  rectRadius?: number;
  fill?: Fill;
  line?: { color: string; width?: number; dashType?: string };
}
interface ImageOpts extends Box {
  flag?: boolean;
}
interface TableOpts extends Box {
  colW: number[];
  rowH: number | number[];
  border: { type: string; pt: number; color: string };
  fill: Fill;
  valign?: string;
}
interface SlideApi {
  addShape(type: 'rect' | 'roundRect', o: ShapeOpts): void;
  addText(content: Content, o0: TextOpts): void;
  addImage(o: ImageOpts): void;
  addTable(rows: Cell[][], o: TableOpts): void;
}

type SolidFill = NonNullable<
  NonNullable<
    SlidesRequest['updateTableCellProperties']
  >['tableCellProperties']['tableCellBackgroundFill']
>;
/** slides_api's shape properties plus the dashed outline this deck draws. */
type ReviewShapeProperties = Omit<ShapeProperties, 'outline'> & {
  outline?:
    | ShapeProperties['outline']
    | { dashStyle: 'DASH' }
    | { outlineFill: SolidFill; weight: Dimension; dashStyle: 'DASH' };
};
type ReviewRequest = Omit<SlidesRequest, 'updateShapeProperties'> & {
  updateShapeProperties?: {
    objectId: string;
    shapeProperties: ReviewShapeProperties;
    fields: string;
  };
};
/** Open Heads Up risks by id, to link the ids a theme or reason names. */
function risksById(headsUp: HeadsUp | null): Record<string, { link?: string }> {
  return Object.fromEntries((headsUp?.open_risks || []).map((r) => [String(r.id), r]));
}

const requestsOf = (slide: Slide): ReviewRequest[] => slide.requests as ReviewRequest[];

/** A value `validate` has already guaranteed; throws, naming it, if that ever stops holding. */
function must<T>(value: T | null | undefined, what: string): T {
  if (value === null || value === undefined) throw new Error(`${what} is missing`);
  return value;
}

/** The createShape request slides_api wrote for `objectId`, to change in place. */
function createdShape(slide: Slide, objectId: string) {
  const create = slide.requests.find(
    (r) => r.createShape && r.createShape.objectId === objectId
  )?.createShape;
  if (!create?.elementProperties) throw new Error(`no shape ${objectId} on ${slide.id}`);
  return create as typeof create & { elementProperties: ElementProperties };
}

const fillOf = (hex: string): SolidFill => ({ solidFill: { color: { rgbColor: rgbColor(hex) } } });
const ptOf = (magnitude: number): Dimension => ({
  magnitude: Math.round(magnitude * 100) / 100,
  unit: 'PT',
});

function linkRuns({
  runs,
  jiraBase,
  known = new Set(),
}: {
  runs: Run[];
  jiraBase: string | null | undefined;
  known?: Set<string>;
}): Run[] {
  if (!jiraBase) return runs;
  const out: Run[] = [];
  runs.forEach((run) => {
    const text = run.text || '';
    const pieces: { text: string; url?: string }[] = [];
    let last = 0;
    for (const m of text.matchAll(KEY_LIST)) {
      if (m.index > last) pieces.push({ text: text.slice(last, m.index) });
      let pos = 0;
      let first: string | null = null;
      for (const n of m[0].matchAll(LIST_NUMBER)) {
        if (first === null) first = n[2] ?? '';
        else if (!known.has(`TPMO-${n[2]}`)) break;
        if (n.index > pos) pieces.push({ text: m[0].slice(pos, n.index) });
        pieces.push({ text: n[0], url: `${jiraBase}/browse/TPMO-${n[2]}` });
        pos = n.index + n[0].length;
      }
      if (pos < m[0].length) pieces.push({ text: m[0].slice(pos) });
      last = m.index + m[0].length;
    }
    if (!pieces.length) {
      out.push(run);
      return;
    }
    if (last < text.length) pieces.push({ text: text.slice(last) });
    const { breakLine, ...rest } = run.options || {};
    pieces.forEach((piece, i) => {
      const options: RunOpts = { ...rest };
      if (piece.url) options.hyperlink = { url: piece.url };
      if (breakLine && i === pieces.length - 1) options.breakLine = breakLine;
      out.push({ text: piece.text, options });
    });
  });
  return out;
}

function slideAdapter({
  deck,
  jiraBase,
  known = new Set(),
}: {
  deck: Deck;
  jiraBase: string | null;
  known?: Set<string>;
}) {
  const asRuns = (content: Content): SizedRun[] =>
    typeof content === 'string'
      ? [{ text: content, options: {} }]
      : content.map((r) => ({ text: r.text, options: { ...(r.options || {}) } }));
  // Slides has no list bullets through this API: a bulleted run starts with a bullet mark.
  const withBullets = (content: Content): SizedRun[] =>
    asRuns(content).map((r) => {
      const { bullet, fontFace, ...options } = r.options;
      void fontFace;
      return { text: bullet ? `• ${r.text}` : r.text, options };
    });
  const dashed = (slide: Slide, oid: string) =>
    requestsOf(slide).push({
      updateShapeProperties: {
        objectId: oid,
        shapeProperties: { outline: { dashStyle: 'DASH' } },
        fields: 'outline.dashStyle',
      },
    });

  return {
    addSlide(label: string): SlideApi {
      const slide = deck.addSlide({ label, background: C.background });
      let tableCount = 0;
      const api: SlideApi = {
        addShape(type, o) {
          const oid = slide.shape({
            type: type === 'roundRect' ? 'round' : 'rect',
            x: o.x,
            y: o.y,
            w: o.w,
            h: o.h,
            radius: o.rectRadius || 0,
            fill: o.fill && o.fill.color,
            line: o.line && { color: o.line.color, width: o.line.width },
          });
          if (o.line && o.line.dashType === 'dash') dashed(slide, oid);
        },
        addText(content, o0) {
          const { todo, ...o } = o0;
          if (!todo && (o.fill || o.shape)) {
            const oid = slide.shape({
              type: o.shape === 'roundRect' ? 'pill' : 'rect',
              x: o.x,
              y: o.y,
              w: o.w,
              h: o.h,
              fill: o.fill && o.fill.color,
            });
            void oid;
          }
          const { fontFace, charSpacing, shape, fill, rectRadius, ...rest } = o;
          void [fontFace, charSpacing, shape, fill, rectRadius];
          const runs = linkRuns({ runs: withBullets(content), jiraBase, known }) as SizedRun[];
          if (rest.fontSize === undefined) {
            const sized = runs.find((r) => r.options.fontSize !== undefined);
            rest.fontSize = sized ? sized.options.fontSize : 11;
          }
          const textId = slide.text(runs, rest as TextOptions);
          if (todo) {
            createdShape(slide, textId).shapeType = 'ROUND_RECTANGLE';
            const props: ReviewShapeProperties = { shapeBackgroundFill: fillOf(C.todo) };
            const fields = ['shapeBackgroundFill.solidFill.color'];
            if (todo.dash) {
              props.outline = {
                outlineFill: fillOf(C.blue),
                weight: ptOf(1.25 * 0.75),
                dashStyle: 'DASH',
              };
              fields.push(
                'outline.outlineFill.solidFill.color',
                'outline.weight',
                'outline.dashStyle'
              );
            }
            if (!todo.dash) {
              props.outline = { propertyState: 'NOT_RENDERED' };
              fields.push('outline.propertyState');
            }
            requestsOf(slide).push(
              {
                updateShapeProperties: {
                  objectId: textId,
                  shapeProperties: props,
                  fields: fields.join(','),
                },
              },
              {
                updateParagraphStyle: {
                  objectId: textId,
                  textRange: { type: 'ALL' },
                  style: { alignment: 'START' },
                  fields: 'alignment',
                },
              }
            );
          }
        },
        addImage(o) {
          if (o.flag) {
            const oid = slide.shape({
              type: 'rect',
              x: o.x,
              y: o.y,
              w: o.w,
              h: o.h,
              fill: C.steel,
            });
            const create = createdShape(slide, oid);
            create.shapeType = 'RIGHT_TRIANGLE';
            const t = create.elementProperties.transform;
            t.scaleY = -t.scaleY;
            t.translateY += create.elementProperties.size.height.magnitude;
          } else {
            slide.text('workiva', {
              x: o.x + o.w - 1.6,
              y: o.y,
              w: 1.6,
              h: o.h,
              fontSize: 18,
              bold: true,
              color: C.steel,
              align: 'right',
              valign: 'middle',
              margin: 0,
            });
          }
        },
        addTable(rows, o) {
          // A real Slides table keeps the request count low. Cell text may mix bold, italic and
          // colored runs. Slides pads every cell by 0.1 in at the sides and 0.05 in above and
          // below and the API cannot change that, so a row is never shorter than its text plus it.
          const emu = deck.emu;
          const heights = rows.map((_, i) =>
            Array.isArray(o.rowH) ? (o.rowH[i] ?? Number.NaN) : o.rowH
          );
          const widthEmu = o.colW.map(emu);
          const heightEmu = heights.map(emu);
          const box = {
            x: emu(o.x),
            y: emu(o.y),
            w: widthEmu.reduce((a, b) => a + b, 0),
            h: heightEmu.reduce((a, b) => a + b, 0),
          };
          tableCount += 1;
          const oid = `${slide.id}-tbl${tableCount}`;
          const out = slide.requests;
          out.push({
            createTable: {
              objectId: oid,
              rows: rows.length,
              columns: o.colW.length,
              elementProperties: {
                pageObjectId: slide.id,
                size: {
                  width: { magnitude: box.w, unit: 'EMU' },
                  height: { magnitude: box.h, unit: 'EMU' },
                },
                transform: {
                  scaleX: 1,
                  scaleY: 1,
                  translateX: box.x,
                  translateY: box.y,
                  unit: 'EMU',
                },
              },
            },
          });
          widthEmu.forEach((w, c) =>
            out.push({
              updateTableColumnProperties: {
                objectId: oid,
                columnIndices: [c],
                tableColumnProperties: { columnWidth: { magnitude: w, unit: 'EMU' } },
                fields: 'columnWidth',
              },
            })
          );
          const byHeight = new Map<number, number[]>();
          heightEmu.forEach((h, r) => byHeight.set(h, [...(byHeight.get(h) || []), r]));
          byHeight.forEach((rowIndices, h) =>
            out.push({
              updateTableRowProperties: {
                objectId: oid,
                rowIndices,
                tableRowProperties: { minRowHeight: { magnitude: h, unit: 'EMU' } },
                fields: 'minRowHeight',
              },
            })
          );
          out.push({
            updateTableBorderProperties: {
              objectId: oid,
              borderPosition: 'ALL',
              tableBorderProperties: {
                tableBorderFill: fillOf(o.border.color),
                weight: ptOf(o.border.pt * deck.ptScale),
                dashStyle: 'SOLID',
              },
              fields: 'tableBorderFill.solidFill.color,weight,dashStyle',
            },
          });
          const tableFill = o.fill && o.fill.color;
          out.push({
            updateTableCellProperties: {
              objectId: oid,
              tableCellProperties: {
                tableCellBackgroundFill: fillOf(tableFill),
                contentAlignment: 'MIDDLE',
              },
              fields: 'tableCellBackgroundFill.solidFill.color,contentAlignment',
            },
          });
          rows.forEach((row, r) =>
            row.forEach((cell, c) => {
              const opt = cell.options || {};
              const cellLocation = { rowIndex: r, columnIndex: c };
              const fill = opt.fill && opt.fill.color;
              if (fill && fill !== tableFill) {
                out.push({
                  updateTableCellProperties: {
                    objectId: oid,
                    tableRange: { location: cellLocation, rowSpan: 1, columnSpan: 1 },
                    tableCellProperties: { tableCellBackgroundFill: fillOf(fill) },
                    fields: 'tableCellBackgroundFill.solidFill.color',
                  },
                });
              }
              const base = {
                fontSize: opt.fontSize || 10.5,
                color: opt.color || C.steel,
                bold: Boolean(opt.bold),
                italic: Boolean(opt.italic),
              };
              const runs = linkRuns({ runs: asRuns(cell.text), jiraBase, known }) as SizedRun[];
              let text = '';
              const spans: { start: number; end: number; o: RunOpts }[] = [];
              runs.forEach((run, i) => {
                spans.push({
                  start: text.length,
                  end: text.length + run.text.length,
                  o: run.options,
                });
                text += run.text;
                if (run.options.breakLine && i < runs.length - 1) text += '\n';
              });
              if (!text) return;
              out.push({ insertText: { objectId: oid, cellLocation, text } });
              const style: TextStyle = {
                fontFamily: FONT,
                fontSize: ptOf(base.fontSize * deck.ptScale),
                foregroundColor: { opaqueColor: { rgbColor: rgbColor(base.color) } },
              };
              const fields = ['fontFamily', 'fontSize', 'foregroundColor'];
              (['bold', 'italic'] as const).forEach((flag) => {
                if (base[flag]) {
                  style[flag] = true;
                  fields.push(flag);
                }
              });
              out.push({
                updateTextStyle: {
                  objectId: oid,
                  cellLocation,
                  textRange: { type: 'ALL' },
                  style,
                  fields: fields.join(','),
                },
              });
              spans.forEach(({ start, end, o: ro }) => {
                const over: TextStyle = {};
                const f: string[] = [];
                if (ro.fontSize !== undefined && ro.fontSize !== base.fontSize) {
                  over.fontSize = ptOf(ro.fontSize * deck.ptScale);
                  f.push('fontSize');
                }
                if (ro.color !== undefined && ro.color !== base.color) {
                  over.foregroundColor = { opaqueColor: { rgbColor: rgbColor(ro.color) } };
                  f.push('foregroundColor');
                }
                (['bold', 'italic'] as const).forEach((flag) => {
                  if (ro[flag] !== undefined && Boolean(ro[flag]) !== base[flag]) {
                    over[flag] = Boolean(ro[flag]);
                    f.push(flag);
                  }
                });
                if (ro.hyperlink && ro.hyperlink.url) {
                  over.link = { url: ro.hyperlink.url };
                  f.push('link');
                }
                if (!f.length || end <= start) return;
                out.push({
                  updateTextStyle: {
                    objectId: oid,
                    cellLocation,
                    textRange: { type: 'FIXED_RANGE', startIndex: start, endIndex: end },
                    style: over,
                    fields: f.join(','),
                  },
                });
              });
              const align =
                opt.align === 'center' ? 'CENTER' : opt.align === 'right' ? 'END' : null;
              if (align) {
                out.push({
                  updateParagraphStyle: {
                    objectId: oid,
                    cellLocation,
                    textRange: { type: 'ALL' },
                    style: { alignment: align },
                    fields: 'alignment',
                  },
                });
              }
            })
          );
          slide.elements.push({ id: oid, kind: 'table', ...box });
        },
      };
      return api;
    },
  };
}

function buildDeck(data: ReviewData): {
  deck: Deck;
  title: string;
  slideTitles: string[];
  warnings: string[];
} {
  const key = data.initiative.key;
  const deck = createDeck({ authorWidth: SW, fontFamily: FONT, idPrefix: 'review' });
  const slides = slideAdapter({
    deck,
    jiraBase: data.jira_base_url,
    known: new Set(Object.keys(data.key_names || {})),
  });
  const deckTitle = fileBaseName(data.initiative, data.generated);
  const slideTitles: string[] = [];
  const warnings: string[] = [];
  const caps = data.capabilities;
  const prior = data.prior ?? null;
  const hasPrior = prior !== null;

  const border = { type: 'solid', pt: 1, color: C.background };
  const hc = (t: Content, o: CellOpts = {}): Cell => ({
    text: t,
    options: {
      bold: true,
      fill: { color: C.steel },
      color: C.paper,
      fontFace: FONT,
      fontSize: 10.5,
      ...o,
    },
  });
  const tc = (t: Content, o: CellOpts = {}): Cell => ({
    text: t,
    options: { color: C.steel, fontFace: FONT, fontSize: 10.5, ...o },
  });
  const zebra = (body: Cell[][]): Cell[][] =>
    body.map((row, i) =>
      i % 2 === 1
        ? row.map((cell) =>
            cell.options && cell.options.fill
              ? cell
              : { ...cell, options: { ...(cell.options || {}), fill: { color: C.zebra } } }
          )
        : row
    );
  const toneFill: Record<Tone | 'done', [string, string]> = {
    green: [C.green, C.steel],
    yellow: [C.orange, C.steel],
    red: [C.red, C.paper],
    none: [C.paper, C.steel],
    done: [C.done, C.paper],
  };

  function addSlide({
    kicker,
    title,
    pill,
  }: {
    kicker: string;
    title: string;
    pill: { text: string; tone: Tone } | null;
  }): SlideApi {
    const s = slides.addSlide(title);
    slideTitles.push(title);
    s.addImage({ flag: true, x: MX, y: 0.22, w: 0.29, h: 0.24 });
    s.addText(kicker, {
      x: 1.02,
      y: 0.2,
      w: 9.3,
      h: 0.28,
      fontFace: FONT,
      fontSize: 11,
      bold: true,
      color: C.blue,
      valign: 'middle',
      margin: 0,
    });
    s.addText(title, {
      x: MX,
      y: 0.55,
      w: 9.9,
      h: 0.6,
      fontFace: FONT,
      fontSize: title.length > 46 ? 24 : 28,
      bold: true,
      color: C.steel,
      margin: 0,
    });
    if (pill) {
      const [fill, text] = toneFill[pill.tone];
      s.addText(pill.text, {
        x: 10.35,
        y: 0.45,
        w: 2.4,
        h: 0.42,
        shape: 'roundRect',
        rectRadius: 0.2,
        fill: { color: fill },
        color: text,
        fontFace: FONT,
        fontSize: 12,
        bold: true,
        align: 'center',
        valign: 'middle',
        margin: 0,
      });
    }
    s.addText(
      `${key} Initiative Review · Generated ${data.generated} · Yellow items are for the initiative leads to confirm · Italic text is drafted from Jira`,
      { x: MX, y: 7.08, w: 9.6, h: 0.25, fontFace: FONT, fontSize: 9, color: C.steel, margin: 0 }
    );
    const lh = 0.42;
    const lw = +(lh * (1697 / 743)).toFixed(3);
    s.addImage({
      x: SW - lw - 0.35,
      y: SH - 0.6,
      w: lw,
      h: lh,
    });
    return s;
  }

  const kicker = (label: string) => `L1 INITIATIVE · ${key} · ${label}`;
  const card = ({
    s,
    x,
    y,
    w,
    h,
    head,
  }: {
    s: SlideApi;
    x: number;
    y: number;
    w: number;
    h: number;
    head: string | null;
  }) => {
    s.addShape('roundRect', {
      x,
      y,
      w,
      h,
      rectRadius: 0.08,
      fill: { color: C.paper },
      line: { color: C.background, width: 1 },
    });
    if (head)
      s.addText(head, {
        x: x + 0.2,
        y: y + 0.12,
        w: w - 0.4,
        h: 0.3,
        fontFace: FONT,
        fontSize: 12,
        bold: true,
        color: C.blue,
        margin: 0,
      });
  };
  const placeholder = ({
    s,
    x,
    y,
    w,
    h,
    text,
    size = 11,
  }: {
    s: SlideApi;
    x: number;
    y: number;
    w: number;
    h: number;
    text: string;
    size?: number;
  }) => {
    s.addText(
      [
        {
          text: `${TODO_TAG}  `,
          options: { fontSize: Math.max(size - 1.5, 8), bold: true, color: C.purple },
        },
        { text, options: {} },
      ],
      {
        x: x + 0.1,
        y,
        w: w - 0.2,
        h,
        todo: { dash: true },
        fontFace: FONT,
        fontSize: size,
        bold: true,
        color: C.blue,
        valign: 'middle',
        margin: 0,
      }
    );
  };
  const note = ({ s, text, y }: { s: SlideApi; text: Content; y: number }) =>
    s.addText(text, {
      x: MX,
      y,
      w: 11.2,
      h: 0.4,
      fontFace: FONT,
      fontSize: 9,
      color: C.steel,
      margin: 0,
    });
  const typeChip = (type: string) =>
    tc(type, {
      bold: true,
      color: type === 'Customer' ? C.steel : C.paper,
      fill: {
        color: TYPE_CHIP_FILL[type] ?? C.steel,
      },
      align: 'center',
      fontSize: 11,
    });

  const preReadTag = (s: SlideApi) =>
    s.addText('PRE-READ - before the review', {
      x: 9.15,
      y: 0.1,
      w: 3.6,
      h: 0.28,
      shape: 'roundRect',
      rectRadius: 0.14,
      fill: { color: C.purple },
      color: C.paper,
      fontFace: FONT,
      fontSize: 10.5,
      bold: true,
      align: 'center',
      valign: 'middle',
      margin: 0,
    });

  const headsUp = data.heads_up && data.heads_up.enrolled ? data.heads_up : null;
  const safeUrl = (u: unknown): { hyperlink?: { url: string } } =>
    /^https:\/\/[^\s]+$/.test(String(u || '')) ? { hyperlink: { url: String(u) } } : {};
  const headsUpRuns = (c: Capability): Run[] => {
    const e = headsUp && (headsUp.by_l2 || {})[c.key];
    if (!e) return [];
    const parts = [`Heads Up: ${e.open} open`];
    if (e.high) parts.push(`${e.high} High`);
    if (e.raised) parts.push(`${e.raised} raised`);
    return [
      {
        text: parts.join(' · '),
        options: { fontSize: 7.5, bold: true, color: C.blue, ...safeUrl(e.link) },
      },
    ];
  };
  const capByKey = Object.fromEntries(caps.map((c) => [c.key, c]));

  {
    const s = addSlide({
      kicker: kicker('HOW TO USE THIS DECK'),
      title: 'How to use this deck',
      pill: null,
    });
    s.addText(
      'The review is a conversation. The deck exists so everyone arrives with the same picture of the initiative, and the time goes to decisions and questions instead of catching up.',
      { x: MX, y: 1.22, w: 12.13, h: 0.5, fontFace: FONT, fontSize: 12, color: C.steel, margin: 0 }
    );
    const entry = ({ name, text, last }: { name: string; text: string; last: boolean }): Run[] => [
      { text: name, options: { bold: true, color: C.steel, fontSize: 11, paraSpaceAfter: 5 } },
      {
        text: ` · ${text}`,
        options: { color: C.steel, fontSize: 11, breakLine: !last, paraSpaceAfter: 5 },
      },
    ];
    const column = ({
      x,
      head,
      entries,
      foot,
    }: {
      x: number;
      head: string;
      entries: [string, string][];
      foot: string;
    }) => {
      card({ s, x, y: 1.85, w: 5.95, h: 3.1, head });
      const runs = entries.flatMap(([name, text], i) =>
        entry({ name, text, last: i === entries.length - 1 })
      );
      s.addText(runs, {
        x: x + 0.2,
        y: 2.3,
        w: 5.55,
        h: 1.6,
        fontFace: FONT,
        valign: 'top',
        margin: 0,
      });
      s.addText(foot, {
        x: x + 0.2,
        y: 3.95,
        w: 5.55,
        h: 0.9,
        fontFace: FONT,
        fontSize: 10.5,
        bold: true,
        color: C.blue,
        valign: 'top',
        margin: 0,
      });
    };
    column({
      x: MX,
      head: 'Read before the review · pre-read, about 5 min',
      entries: [
        [
          'Status in 60 seconds',
          'health, what slipped, what is landing, what to watch, what moved since last review',
        ],
        [
          'Capability health',
          'every capability, who is on it, and what needs attention (can run several slides)',
        ],
        ['Risks that span capabilities', 'what only shows up across the epics'],
        ...(data.asks
          ? ([['Cross-team asks', 'what other pillars owe us, and what we owe them']] satisfies [
              string,
              string,
            ][])
          : []),
      ],
      foot: 'Everyone reads these ahead, so we do not present them slide by slide. Questions, updates and new action items on any of them are welcome and get discussed in the meeting.',
    });
    column({
      x: 6.78,
      head: 'Discuss in the review · about 30 min',
      entries: [
        [
          "In the leads' words",
          'biggest concerns, questions we cannot answer yet, what we need from pillar leads',
        ],
        ...(hasPrior
          ? ([["Last review's focus", 'what we said we would do, and what happened']] satisfies [
              string,
              string,
            ][])
          : []),
        ['Next 2 weeks', 'where the leads will focus'],
        ['Coming up', 'milestones, demos and product decisions'],
      ],
      foot: 'This is the point of the meeting. Expect to spend most of the time here.',
    });
    const block = ({ x, head, text }: { x: number; head: string; text: string }) => {
      card({ s, x, y: 5.1, w: 5.95, h: 1.35, head });
      s.addText(text, {
        x: x + 0.2,
        y: 5.5,
        w: 5.55,
        h: 0.9,
        fontFace: FONT,
        fontSize: 10.5,
        color: C.steel,
        valign: 'top',
        margin: 0,
      });
    };
    block({
      x: MX,
      head: 'Initiative leads, before the review',
      text: data.asks
        ? 'Fill every bracketed box. Review each draft on the "Cross-team asks", "In the leads\' words" and "Next 2 weeks" slides, and edit or delete what you do not want. The drafts come from Jira and the asks list; they are a starting point, not a finding.'
        : 'Fill every bracketed box. Review each draft on the "In the leads\' words" and "Next 2 weeks" slides, and edit or delete what you do not want. The drafts come from Jira; they are a starting point, not a finding.',
    });
    block({
      x: 6.78,
      head: 'Pillar leads, before the review',
      text: data.asks
        ? 'Read the four pre-read sections: Status in 60 seconds, Capability health, Risks that span capabilities, and Cross-team asks. Capability health can run several slides on a large initiative. Come with questions or decisions, not a request for a walkthrough.'
        : 'Read the three pre-read sections: Status in 60 seconds, Capability health, and Risks that span capabilities. Capability health can run several slides on a large initiative. Come with questions or decisions, not a request for a walkthrough.',
    });
    s.addText(
      'If a pre-read section cannot be understood without a walkthrough, fix the slide or the Jira data.',
      { x: MX, y: 6.62, w: 6.2, h: 0.4, fontFace: FONT, fontSize: 9, color: C.steel, margin: 0 }
    );
    placeholder({ s, x: 6.9, y: 6.5, w: 3.3, h: 0.52, text: `${INTRO_TODO}`, size: 8 });
  }

  {
    const pill = pillFor(data.initiative, caps);
    const s = addSlide({
      kicker: kicker('STATUS IN 60 SECONDS · PRE-READ'),
      title: data.initiative.title,
      pill,
    });
    preReadTag(s);
    s.addText(data.initiative.subtitle, {
      x: MX,
      y: 1.22,
      w: 12.1,
      h: 0.4,
      fontFace: FONT,
      fontSize: 11,
      color: C.steel,
      valign: 'top',
      margin: 0,
    });
    const n = healthCounts(caps);
    let movesShift = 0;
    if (data.review_groups) {
      const slipped = data.status_bullets.find((b) => b.label === 'Slipped') || { text: '–' };
      const slippedItems = Array.isArray(slipped.text) ? slipped.text : [slipped.text];
      s.addText(
        [
          { text: 'Slipped: ', options: { bold: true } },
          { text: slippedItems.join('  ·  '), options: { italic: true } },
        ],
        {
          x: MX,
          y: 1.62,
          w: 12.1,
          h: 0.32,
          fontFace: FONT,
          fontSize: 12,
          color: C.steel,
          valign: 'middle',
          margin: 0,
        }
      );
      const rowsG = groupHealth(caps, data.review_groups);
      const gs = data.group_status || {};
      const lines = (v: unknown): string[] => (Array.isArray(v) ? v : isText(v) ? [v] : ['–']);
      const textCell = (v: unknown) =>
        tc(
          lines(v).map((t, i, all) => ({
            text: t,
            options: { fontSize: 9, italic: true, breakLine: i < all.length - 1 },
          }))
        );
      const countCell = ({ count, fill, ink }: { count: number; fill: string; ink: string }) =>
        tc(String(count), {
          bold: true,
          align: 'center',
          fontSize: 11,
          fill: { color: count ? fill : C.paper },
          color: count ? ink : C.steel,
        });
      const noHealthCol = rowsG.some((g) => g.counts.noHealth > 0);
      type CountColumn = [string, (c: HealthCounts) => number, string, string];
      const noHealth: CountColumn[] = noHealthCol
        ? [['No health', (c) => c.noHealth, C.paper, C.steel]]
        : [];
      const counts: CountColumn[] = [
        ['On track', (c) => c.green, C.green, C.steel],
        ['At risk', (c) => c.yellow, C.orange, C.steel],
        ['Critical', (c) => c.red, C.red, C.paper],
        ...noHealth,
        ['Not started', (c) => c.notStarted, C.paper, C.steel],
        ['Done', (c) => c.done, C.done, C.paper],
      ];
      const head = [
        hc('Group', { fontSize: 9.5 }),
        ...counts.map(([h]) => hc(h, { fontSize: 8.5, align: 'center' })),
        hc('Landing', { fontSize: 9.5 }),
        hc('Watch', { fontSize: 9.5 }),
      ];
      const body = rowsG.map((g) => {
        const st = gs[g.label] || {};
        return [
          tc([
            { text: g.label, options: { fontSize: 9.5, bold: true, breakLine: true } },
            { text: `${g.total} L2${g.total === 1 ? '' : 's'}`, options: { fontSize: 8 } },
          ]),
          ...counts.map(([, pick, fill, ink]) => countCell({ count: pick(g.counts), fill, ink })),
          textCell(st.landing),
          textCell(st.watch),
        ];
      });
      const countW = counts.map(() => 0.78);
      const textW = (12.13 - 2.45 - countW.reduce((a, b) => a + b, 0)) / 2;
      // Validation keeps the moves to what fits (movesThatFit), so these rows are what Slides draws.
      const headH = GROUP_HEAD_H;
      const rowHs = rowsG.map((g) =>
        g.label.length > GROUP_LABEL_LINE ? GROUP_ROW_LONG_H : GROUP_ROW_H
      );
      s.addTable([head].concat(zebra(body)), {
        x: MX,
        y: STATUS_TABLE_TOP,
        w: 12.13,
        colW: [2.45, ...countW, textW, textW],
        rowH: [headH].concat(rowHs),
        h: headH + rowHs.reduce((a, b) => a + b, 0),
        border,
        fill: { color: C.paper },
        valign: 'middle',
      });
      movesShift = Math.max(
        0,
        STATUS_TABLE_TOP + headH + rowHs.reduce((a, b) => a + b, 0) + STATUS_TABLE_GAP - 4.55
      );
    } else {
      card({ s, x: MX, y: 1.65, w: 7.4, h: 2.75, head: 'In 60 seconds' });
      const runs: Run[] = [];
      data.status_bullets.forEach((b) => {
        const items = Array.isArray(b.text) ? b.text : [b.text];
        if (items.length === 1) {
          runs.push({
            text: `${b.label}: `,
            options: {
              bold: true,
              bullet: { indent: 14 },
              fontFace: FONT,
              fontSize: 12.5,
              color: C.steel,
            },
          });
          runs.push({
            text: items[0] ?? '',
            options: {
              breakLine: true,
              fontFace: FONT,
              fontSize: 12.5,
              italic: true,
              color: C.steel,
              paraSpaceAfter: 6,
            },
          });
          return;
        }
        runs.push({
          text: `${b.label}:`,
          options: {
            bold: true,
            bullet: { indent: 14 },
            breakLine: true,
            fontFace: FONT,
            fontSize: 12.5,
            color: C.steel,
          },
        });
        items.forEach((item, j) =>
          runs.push({
            text: `    – ${item}`,
            options: {
              breakLine: true,
              fontFace: FONT,
              fontSize: 11.5,
              italic: true,
              color: C.steel,
              paraSpaceAfter: j === items.length - 1 ? 6 : 0,
            },
          })
        );
      });
      s.addText(runs, { x: 0.8, y: 2.1, w: 7.0, h: 2.2, valign: 'top', margin: 0 });
      card({
        s,
        x: 8.2,
        y: 1.65,
        w: 4.53,
        h: 2.75,
        head: `L2 health · ${caps.length} capabilities`,
      });
      const countRows: [string, number, string][] = [
        [C.green, n.green, 'On Track (in progress)'],
        [C.orange, n.yellow, 'At Risk (in progress)'],
        [C.red, n.red, 'Critical'],
        [C.paper, n.notStarted, 'Not started or on hold'],
        [C.done, n.done, 'Done or closed'],
      ];
      if (n.noHealth > 0)
        countRows.splice(3, 0, [C.paper, n.noHealth, 'In progress, no health set']);
      const rowStep = countRows.length > 5 ? 0.38 : 0.46;
      const rowH = countRows.length > 5 ? 0.32 : 0.36;
      countRows.forEach(([fill, count, label], i) => {
        const y = 2.15 + i * rowStep;
        s.addShape('roundRect', {
          x: 8.4,
          y,
          w: 0.42,
          h: rowH,
          rectRadius: 0.06,
          fill: { color: fill },
          line: { color: fill === C.paper ? C.steel : fill, width: 1 },
        });
        s.addText(String(count), {
          x: 8.4,
          y,
          w: 0.42,
          h: rowH,
          fontFace: FONT,
          fontSize: 13,
          bold: true,
          color: fill === C.red || fill === C.done ? C.paper : C.steel,
          align: 'center',
          valign: 'middle',
          margin: 0,
        });
        s.addText(label, {
          x: 8.95,
          y,
          w: 3.6,
          h: rowH,
          fontFace: FONT,
          fontSize: 12,
          color: C.steel,
          valign: 'middle',
          margin: 0,
        });
      });
    }
    const since = hasPrior
      ? `Moved since last review (${fmtMonthDay(prior.date)})`
      : `Moved in the last 14 days (since ${fmtMonthDay(data.baseline_date)})`;
    s.addText(`${since} · Jira changelog and status updates`, {
      x: MX,
      y: 4.55 + movesShift,
      w: 9,
      h: 0.28,
      fontFace: FONT,
      fontSize: 12,
      bold: true,
      color: C.blue,
      margin: 0,
    });
    const dirFill: Record<string, [string, string]> = {
      'Date Pushed Out': [C.orange, C.steel],
      'Date Pulled In': [C.green, C.steel],
      'Milestone Delivered': [C.green, C.steel],
      Watch: [C.blue, C.paper],
      'Scope Changed': [C.blue, C.paper],
    };
    const rows = data.moves.length
      ? data.moves.map((m) => {
          const dirColors = must(dirFill[m.direction], `direction colors for ${m.direction}`);
          return [
            tc(m.epic),
            tc(m.change, { italic: true }),
            tc(m.when),
            tc(m.direction, {
              bold: true,
              align: 'center',
              fill: { color: dirColors[0] },
              color: dirColors[1],
            }),
          ];
        })
      : [
          [
            tc('Nothing moved in this window'),
            tc('No date changes or moves into At Risk or Critical in the Jira changelog'),
            tc('–'),
            tc('–', { align: 'center' }),
          ],
        ];
    s.addTable([[hc('Epic'), hc('Change'), hc('When'), hc('Direction')]].concat(rows), {
      x: MX,
      y: 4.88 + movesShift,
      w: 12.13,
      colW: [2.9, 6.2, 0.9, 2.13],
      rowH: [MOVES_HEAD_H, ...rows.map(() => MOVES_ROW_H)],
      h: MOVES_HEAD_H + MOVES_ROW_H * rows.length,
      border,
      fill: { color: C.paper },
      valign: 'middle',
    });
  }

  const GRID = [2.0, 0.9, 2.93, 2.5, 0.95, 0.95, 0.95, 0.95];
  const HEAD = [
    hc('Capability'),
    hc('Health'),
    hc('Status and why'),
    hc('People'),
    hc('CO'),
    hc('EAP'),
    hc('GA'),
    hc('Updated'),
  ];
  const TBL = {
    x: MX,
    y: 1.3,
    w: 12.13,
    colW: GRID,
    border,
    fill: { color: C.paper },
    valign: 'middle',
  };
  const fullName = (n: string) =>
    String(n)
      .replace(/\s*\([^)]*\)/g, '')
      .trim();
  const who = (c: Capability, size = 8) => {
    const r: Record<string, string> = Object.fromEntries(
      (c.roles || []).map((x) => [x.role, x.name])
    );
    const item = (k: string) => {
      const name = r[k];
      return name ? [{ t: k, v: name.split(' / ').map(fullName).join(' / ') }] : [];
    };
    const lines = [
      [...item('PM'), ...item('EM')],
      [...item('Eng'), ...item('UX')],
      [...item('TPM')],
    ].filter((l) => l.length);
    if (!lines.length) return tc('–', { fontSize: size });
    const runs: Run[] = [];
    lines.forEach((l, i) => {
      l.forEach((x, j) => {
        runs.push({
          text: `${x.t}: `,
          options: { fontSize: size - 0.5, bold: true, color: C.blue },
        });
        runs.push({
          text: x.v + (j < l.length - 1 ? '   ' : ''),
          options: { fontSize: size, breakLine: j === l.length - 1 && i < lines.length - 1 },
        });
      });
    });
    return tc(runs);
  };
  const healthCell = (c: Capability) => {
    if (isDone(c))
      return tc('Done', {
        bold: true,
        align: 'center',
        fill: { color: toneFill.done[0] },
        color: toneFill.done[1],
      });
    const cls = ragClass(c.rag);
    if (cls === 'none') return tc('–', { bold: true, align: 'center' });
    const [fill, text] = toneFill[cls];
    return tc({ green: 'On Track', yellow: 'At Risk', red: 'Critical' }[cls], {
      bold: true,
      align: 'center',
      fill: { color: fill },
      color: text,
    });
  };
  const attention = attentionCapabilities(caps);
  const rest = restCapabilities(caps);
  const attentionPages = chunk(
    attention,
    headsUp ? MAX_ATTENTION_WITH_HEADS_UP : MAX_ATTENTION_PER_SLIDE
  );
  const restPages = !rest.length
    ? []
    : data.review_groups
      ? groupPages({ caps, reviewGroups: data.review_groups, size: MAX_REST_PER_SLIDE }).map(
          (g) => ({
            title: g.continued ? `${g.label} (continued)` : g.label,
            description: g.description,
            rows: g.rows.map((cap): RestRow => ({ kind: 'cap', cap })),
          })
        )
      : restRows({ caps, groups: data.groups, size: MAX_REST_PER_SLIDE }).map((rows) => ({
          title: 'On track, not started, on hold and done',
          description: '',
          rows,
        }));
  const totalPages = attentionPages.length + restPages.length;
  const crit = attention.filter((c) => ragClass(c.rag) === 'red').length;
  const risk = attention.length - crit;
  const attnTitle = attention.length
    ? `Needs attention: ${[crit && `${crit} critical`, risk && `${risk} at risk`].filter(Boolean).join(', ')}`
    : 'Needs attention: nothing critical or at risk';

  const whyCell = (c: Capability, w: Why) => {
    const runs: Run[] = [
      {
        text: `${c.status.toUpperCase()} · ${w.tags.join(' · ')}`,
        options: { fontSize: 9, bold: true, color: C.purple, breakLine: true },
      },
      {
        text: w.text,
        options: { fontSize: 10.5, italic: true, breakLine: Array.isArray(w.heads_up) },
      },
    ];
    if (!headsUp || !Array.isArray(w.heads_up)) return tc(runs);
    if (w.heads_up.length === 0) {
      runs.push(
        { text: `${TODO_TAG}  `, options: { fontSize: 7.5, bold: true, color: C.purple } },
        {
          text: '[Not in Heads Up yet: log it there, or delete this reason]',
          options: { fontSize: 8.5, bold: true, color: C.blue },
        }
      );
      return tc(runs, { fill: { color: C.todo } });
    }
    const byId = risksById(headsUp);
    runs.push({ text: 'In Heads Up: ', options: { fontSize: 8.5, bold: true, color: C.steel } });
    w.heads_up.forEach((id, n) => {
      if (n) runs.push({ text: '  ·  ', options: { fontSize: 8.5, color: C.steel } });
      runs.push({
        text: String(id),
        options: {
          fontSize: 8.5,
          bold: true,
          color: C.blue,
          ...safeUrl((byId[String(id)] || {}).link),
        },
      });
    });
    return tc(runs);
  };
  attentionPages.forEach((page, p) => {
    const s = addSlide({
      kicker: kicker(`CAPABILITY HEALTH · ${p + 1} OF ${totalPages} · PRE-READ`),
      title: attnTitle,
      pill: null,
    });
    preReadTag(s);
    if (!page.length) {
      card({ s, x: MX, y: 1.3, w: 12.13, h: 1.0, head: null });
      s.addText('No capability is Critical or At Risk in Jira.', {
        x: 0.85,
        y: 1.3,
        w: 11.6,
        h: 1.0,
        fontFace: FONT,
        fontSize: 14,
        bold: true,
        color: C.steel,
        valign: 'middle',
        margin: 0,
      });
      return;
    }
    const rh = headsUp ? (page.length <= 3 ? 1.1 : 0.92) : page.length <= 3 ? 1.0 : 0.8;
    const body = page.map((c) => {
      const w = data.why[c.key];
      const hu = headsUpRuns(c);
      return [
        tc([
          { text: c.key, options: { fontSize: 9, bold: true, color: C.blue, breakLine: true } },
          {
            text: capabilityName(c, data.short_names),
            options: { fontSize: 10.5, breakLine: hu.length > 0 },
          },
          ...hu,
        ]),
        healthCell(c),
        whyCell(c, must(w, `why for ${c.key}`)),
        who(c),
        tc(fmtCo(c.co)),
        tc(fmtDate(c.eap)),
        tc(fmtDate(c.ga)),
        tc(c.update ? fmtMonthDay(c.update) : '–'),
      ];
    });
    s.addTable([HEAD].concat(zebra(body)), {
      ...TBL,
      rowH: [0.34].concat(page.map(() => rh)),
      h: 0.34 + page.length * rh,
    });
    note({
      s,
      text: `Reason tags: CAPACITY (engineering availability), DATE SLIP (committed date moved), DEPENDENCY (waiting on other work), DECISION (decision or owner not in place), EXTERNAL (customer or partner), SCOPE (requirements open). Why text is drawn from the Jira status update and blockers; the leads can edit. CO is the Customer Zero date.`,
      y: 6.55,
    });
  });
  restPages.forEach((restPage, p) => {
    const s = addSlide({
      kicker: kicker(
        `CAPABILITY HEALTH · ${attentionPages.length + p + 1} OF ${totalPages} · PRE-READ`
      ),
      title: restPage.title,
      pill: null,
    });
    preReadTag(s);
    const page = restPage.rows;
    const tableY = restPage.description ? 1.6 : TBL.y;
    if (restPage.description)
      s.addText(restPage.description, {
        x: MX,
        y: 1.2,
        w: 12.1,
        h: 0.3,
        fontFace: FONT,
        fontSize: 11,
        color: C.steel,
        valign: 'top',
        margin: 0,
      });
    const rh = Math.min(0.72, (5.0 - (tableY - TBL.y) - 0.34) / page.length);
    const statusCell = (c: Capability) => {
      const text = (data.status_notes || {})[c.key];
      if (!text) return tc(c.status, { fontSize: 10 });
      return tc([
        {
          text: c.status.toUpperCase(),
          options: { fontSize: 8.5, bold: true, color: C.purple, breakLine: true },
        },
        { text, options: { fontSize: 9, italic: true } },
      ]);
    };
    const labelRow = (label: string) => [
      tc(label, { fontSize: 9.5, bold: true, color: C.purple, fill: { color: C.background } }),
      ...GRID.slice(1).map(() => tc('', { fill: { color: C.background } })),
    ];
    const body = page.map((row) => (row.kind === 'label' ? labelRow(row.label) : capRow(row.cap)));
    function capRow(c: Capability) {
      const hu = headsUpRuns(c);
      return [
        tc([
          { text: `${c.key}  `, options: { fontSize: 9.5, bold: true, color: C.blue } },
          {
            text: capabilityName(c, data.short_names),
            options: { fontSize: 9.5, breakLine: hu.length > 0 },
          },
          ...hu,
        ]),
        healthCell(c),
        statusCell(c),
        who(c, 8),
        tc(fmtCo(c.co), { fontSize: 10 }),
        tc(fmtDate(c.eap), { fontSize: 10 }),
        tc(fmtDate(c.ga), { fontSize: 10 }),
        tc(c.update ? fmtMonthDay(c.update) : '–', { fontSize: 10 }),
      ];
    }
    s.addTable([HEAD].concat(zebra(body)), {
      ...TBL,
      y: tableY,
      rowH: [0.34].concat(page.map(() => rh)),
      h: 0.34 + page.length * rh,
    });
    note({
      s,
      text: 'CO is the Customer Zero date. Status notes are drawn from the latest Jira status update; the leads can edit.',
      y: 6.55,
    });
  });

  const gapNote =
    headsUp && data.themes.some((t) => Array.isArray(t.heads_up) && t.heads_up.length === 0)
      ? ' Yellow rows are not in Heads Up yet.'
      : '';
  const riskToolNote = headsUp
    ? 'Risks logged in Heads Up are on the next slide.'
    : data.heads_up
      ? 'Risk tool: this initiative is not enrolled in Heads Up.'
      : 'Risk tool: not connected.';
  {
    const s = addSlide({
      kicker: kicker('ACROSS THE CAPABILITIES · PRE-READ'),
      title: 'Risks that span capabilities',
      pill: null,
    });
    preReadTag(s);
    s.addText('Theme', {
      x: 0.85,
      y: 1.28,
      w: 2.5,
      h: 0.28,
      fontFace: FONT,
      fontSize: 11,
      bold: true,
      color: C.blue,
      margin: 0,
    });
    s.addText('What Jira shows', {
      x: 3.4,
      y: 1.28,
      w: 5.6,
      h: 0.28,
      fontFace: FONT,
      fontSize: 11,
      bold: true,
      color: C.blue,
      margin: 0,
    });
    s.addText('Mitigation / question to raise · draft', {
      x: 9.2,
      y: 1.28,
      w: 3.4,
      h: 0.28,
      fontFace: FONT,
      fontSize: 11,
      bold: true,
      color: C.steel,
      margin: 0,
    });
    data.themes.forEach((t, i) => {
      const y = 1.62 + i * 1.04;
      const accent = ACCENTS[i % ACCENTS.length] ?? C.blue;
      s.addShape('roundRect', {
        x: MX,
        y,
        w: 12.13,
        h: 0.96,
        rectRadius: 0.06,
        fill: { color: C.paper },
        line: { color: C.background, width: 1 },
      });
      s.addShape('rect', {
        x: MX,
        y: y + 0.08,
        w: 0.08,
        h: 0.8,
        fill: { color: accent },
        line: { color: accent },
      });
      const refKeys = Array.isArray(t.refs) ? t.refs : [];
      const refRuns = refLines(t.refs, data.key_names || {}).map((line, n): Run => {
        const k = refKeys.length <= 3 || n < 2 ? refKeys[n] : null;
        const link =
          k && data.jira_base_url
            ? { hyperlink: { url: `${data.jira_base_url}/browse/${k}` } }
            : {};
        return {
          text: line,
          options: { fontSize: 8.5, color: C.blue, bold: true, breakLine: true, ...link },
        };
      });
      s.addText(
        [...refRuns, { text: t.title, options: { fontSize: 12.5, bold: true, color: C.steel } }],
        { x: 0.85, y, w: 2.5, h: 0.96, fontFace: FONT, valign: 'middle', margin: 0 }
      );
      const headsUpIds = headsUp && Array.isArray(t.heads_up) ? t.heads_up : null;
      const marked = headsUpIds !== null;
      s.addText(t.evidence, {
        x: 3.4,
        y,
        w: 5.65,
        h: marked ? 0.64 : 0.96,
        fontFace: FONT,
        fontSize: 10,
        italic: true,
        color: C.steel,
        valign: 'middle',
        margin: 0,
      });
      const answer = [];
      if (isText(t.mitigation)) {
        answer.push({ text: 'Mitigation: ', options: { bold: true, italic: false } });
        answer.push({ text: t.mitigation, options: { breakLine: isText(t.question) } });
      }
      if (isText(t.question)) {
        answer.push({ text: 'Q: ', options: { bold: true, italic: false } });
        answer.push({ text: t.question, options: {} });
      }
      if (headsUpIds && headsUpIds.length === 0) {
        placeholder({
          s,
          x: 3.3,
          y: y + 0.66,
          w: 5.7,
          h: 0.26,
          text: '[Not in Heads Up yet: log it there, or delete this theme]',
          size: 9,
        });
      } else if (headsUpIds) {
        const byId = risksById(headsUp);
        const runs: Run[] = [
          { text: 'In Heads Up: ', options: { fontSize: 9, bold: true, color: C.steel } },
        ];
        headsUpIds.forEach((id, n) => {
          if (n) runs.push({ text: '  ·  ', options: { fontSize: 9, color: C.steel } });
          runs.push({
            text: String(id),
            options: {
              fontSize: 9,
              bold: true,
              color: C.blue,
              ...safeUrl((byId[String(id)] || {}).link),
            },
          });
        });
        s.addText(runs, {
          x: 3.4,
          y: y + 0.66,
          w: 5.65,
          h: 0.26,
          fontFace: FONT,
          valign: 'middle',
          margin: 0,
        });
      }
      s.addText(answer, {
        x: 9.2,
        y,
        w: 3.4,
        h: 0.96,
        fontFace: FONT,
        fontSize: 10,
        italic: true,
        color: C.steel,
        valign: 'middle',
        margin: 0,
      });
    });
    note({
      s,
      text: `Themes are read across epics and the L1 description, not from any single Jira field. ${riskToolNote}${gapNote}`,
      y: 6.82,
    });
  }

  if (headsUp) {
    const s = addSlide({
      kicker: kicker('RISKS IN HEADS UP · PRE-READ'),
      title: 'Risks in Heads Up',
      pill: null,
    });
    preReadTag(s);
    const c = headsUp.counts || {};
    const rows = headsUp.l1_view || [];
    const rh = rows.length ? Math.min(0.86, 4.4 / rows.length) : 0;
    const summary = `${c.open || 0} open · ${c.raised || 0} raised to L1 · ${c.materialized || 0} materialized · ${c.high || 0} High priority`;
    if (!rows.length) {
      card({ s, x: MX, y: 1.3, w: 12.13, h: 1.0, head: null });
      s.addText('No open risk is raised to L1 or logged on this initiative in Heads Up.', {
        x: 0.85,
        y: 1.3,
        w: 11.6,
        h: 1.0,
        fontFace: FONT,
        fontSize: 14,
        bold: true,
        color: C.steel,
        valign: 'middle',
        margin: 0,
      });
    } else {
      const priorityCell = (p: string) =>
        tc(p, {
          bold: true,
          align: 'center',
          fontSize: 10,
          fill: { color: p === 'High' ? C.red : p === 'Medium' ? C.orange : C.paper },
          color: p === 'High' ? C.paper : C.steel,
        });
      const body = rows.map((r) => {
        const flags = [
          r.materialized ? 'MATERIALIZED' : '',
          r.raised ? 'RAISED TO L1' : '',
          r.update_due ? 'UPDATE DUE' : '',
        ].filter(Boolean);
        const cap = r.key === data.initiative.key ? null : capByKey[r.key];
        const where = [
          {
            text: cap ? r.key : 'Initiative',
            options: { fontSize: 9, bold: true, color: C.blue, breakLine: Boolean(cap) },
          },
          ...(cap
            ? [{ text: capabilityName(cap, data.short_names), options: { fontSize: 9 } }]
            : []),
        ];
        return [
          tc([
            {
              text: r.id,
              options: { fontSize: 9.5, bold: true, color: C.blue, ...safeUrl(r.link) },
            },
          ]),
          tc([
            ...(flags.length
              ? [
                  {
                    text: flags.join(' · '),
                    options: { fontSize: 8, bold: true, color: C.purple, breakLine: true },
                  },
                ]
              : []),
            { text: r.title, options: { fontSize: 10, bold: true } },
          ]),
          tc(where),
          priorityCell(r.priority),
          tc(r.status, { fontSize: 10 }),
          tc(r.next_step || 'No next step set', { fontSize: 9, italic: !r.next_step }),
        ];
      });
      s.addTable(
        [
          [
            hc('Risk'),
            hc('What could happen'),
            hc('Where'),
            hc('Priority'),
            hc('Status'),
            hc('Next step'),
          ],
        ].concat(body),
        {
          ...TBL,
          y: 1.4,
          colW: [0.95, 3.6, 1.9, 0.95, 1.2, 3.53],
          rowH: [0.34].concat(rows.map(() => rh)),
          h: 0.34 + rows.length * rh,
        }
      );
    }
    const linkY = rows.length ? 1.4 + 0.34 + rows.length * rh + 0.12 : 2.5;
    s.addText(
      [
        {
          text: `${summary}. `,
          options: { fontSize: 11, bold: true, color: C.steel },
        },
        ...(headsUp.l1_more
          ? [
              {
                text: `${headsUp.l1_more} more on this view. `,
                options: { fontSize: 11, bold: true, color: C.steel },
              },
            ]
          : []),
        {
          text: 'Open in Heads Up',
          options: { fontSize: 11, bold: true, color: C.blue, ...safeUrl(headsUp.l1_link) },
        },
        { text: '  ·  Jira: ', options: { fontSize: 11, bold: true, color: C.steel } },
        { text: key, options: { fontSize: 11, bold: true, color: C.blue } },
      ],
      { x: MX, y: linkY, w: 12.13, h: 0.34, fontFace: FONT, valign: 'middle', margin: 0 }
    );
    note({
      s,
      text: `Source: Heads Up, read ${data.generated}. Shows the initiative's own risks and capability risks raised to L1, most urgent first. Other capability risks are counted under each capability on the health slides. Edit risks in Heads Up, not here.`,
      y: 6.55,
    });
  } else if (data.heads_up) {
    warnings.push(
      `${key} is not enrolled in Heads Up, so the deck has no risk slide; the cross-capability slide says so.`
    );
  }

  if (data.asks) {
    const a = data.asks;
    const { shown, hidden } = shownAsks(a);
    const s = addSlide({
      kicker: kicker('CROSS-TEAM ASKS · PRE-READ'),
      title: 'Cross-team asks',
      pill: null,
    });
    preReadTag(s);
    const base = data.jira_base_url;
    const short = data.ask_short || {};
    const points = data.ask_points || {};
    const names = data.key_names || {};
    const sheetUrl = httpsLink(a.sheet_url);
    if (shown.length) {
      const flagCell = (flags: string[]) => {
        const red = flags.some((f) => ASK_RED.includes(f));
        const orange = !red && flags.some((f) => ASK_ORANGE.includes(f));
        return tc(flags.length ? flags.join('\n') : '–', {
          fontSize: 8.5,
          bold: red || orange,
          color: red ? C.paper : C.steel,
          ...(red ? { fill: { color: C.red } } : orange ? { fill: { color: C.orange } } : {}),
          ...(flags.length ? {} : { align: 'center' }),
        });
      };
      const body = shown.map((x) => {
        const askRuns = [];
        const ticketRun = x.ticket
          ? {
              text: x.ticket,
              options: {
                bold: true,
                color: C.blue,
                ...(base ? { hyperlink: { url: `${base}/browse/${x.ticket}` } } : {}),
              },
            }
          : null;
        const label = short[x.id] || trimText(x.need, ASK_TEXT_MAX);
        const missing = !short[x.id] && x.need_missing === true;
        if (missing) {
          askRuns.push({
            text: x.ticket ? `${label}  ` : label,
            options: { breakLine: !x.ticket },
          });
          if (ticketRun)
            askRuns.push({ ...ticketRun, options: { ...ticketRun.options, breakLine: true } });
        } else {
          if (ticketRun) askRuns.push(ticketRun);
          askRuns.push({
            text: `${x.ticket ? '  ' : ''}${label}`,
            options: { breakLine: true },
          });
        }
        askRuns.push({ text: x.row ? `List row ${x.row}` : 'Jira only', options: { fontSize: 8 } });
        const capName = (x.direction === 'out' && names[String(x.l2)]) || x.l2_name;
        const statusRuns: Run[] = [
          { text: x.status || '–', options: { breakLine: Boolean(x.ticket_status) } },
        ];
        if (x.ticket_status) {
          statusRuns.push({ text: `Jira: ${x.ticket_status}`, options: { fontSize: 8 } });
        }
        return [
          tc(x.direction === 'out' ? 'We need' : 'Asked of us', {
            bold: true,
            color: C.paper,
            fill: { color: x.direction === 'out' ? C.purple : C.blue },
            align: 'center',
            fontSize: 9.5,
          }),
          {
            text: askRuns,
            options: {
              fontSize: 9.5,
              color: C.steel,
              ...(missing ? { fill: { color: C.todo } } : {}),
            },
          },
          {
            text: [
              { text: x.l2 || '–', options: { bold: true, breakLine: Boolean(capName) } },
              ...(capName ? [{ text: trimText(capName, 40), options: { fontSize: 8 } }] : []),
            ],
            options: { fontSize: 9.5, color: C.steel },
          },
          tc(`${x.asking_pillar || '–'} → ${x.team || x.dependent_pillar || '–'}`, {
            fontSize: 9,
          }),
          tc(x.need_by ? fmtDate(x.need_by) : x.need_by_text || '–', {
            fontSize: 9.5,
            align: 'center',
          }),
          { text: statusRuns, options: { fontSize: 9.5, color: C.steel } },
          flagCell(x.flags),
          x.needs_point
            ? tc(must(points[x.id], `ask_points for ${x.id}`), {
                fontSize: 9,
                italic: true,
                fill: { color: C.todo },
              })
            : tc('–', { fontSize: 9.5, align: 'center' }),
        ];
      });
      const rh = 0.62;
      s.addTable(
        [
          [
            hc('', { fontSize: 9.5 }),
            hc('Ask', { fontSize: 9.5 }),
            hc('For', { fontSize: 9.5 }),
            hc('From → to', { fontSize: 9.5 }),
            hc('Need by', { fontSize: 9.5 }),
            hc('List status', { fontSize: 9.5 }),
            hc('Flag', { fontSize: 9.5 }),
            hc('Talking point · draft', { fontSize: 9.5 }),
          ],
        ].concat(body),
        {
          x: MX,
          y: 1.3,
          w: 12.13,
          colW: [0.95, 2.9, 1.45, 1.75, 0.75, 1.15, 1.35, 1.83],
          rowH: [0.34].concat(body.map(() => rh)),
          h: 0.34 + body.length * rh,
          border,
          fill: { color: C.paper },
          valign: 'middle',
        }
      );
    } else {
      card({ s, x: MX, y: 1.3, w: 12.13, h: 1.0, head: null });
      const none = `No open asks on the ${a.source || 'asks list'} touch ${key} or its capabilities.`;
      s.addText(none, {
        x: MX + 0.3,
        y: 1.3,
        w: 11.5,
        h: 1.0,
        fontFace: FONT,
        fontSize: 14,
        color: C.steel,
        valign: 'middle',
        margin: 0,
      });
    }
    if (shown.some((x) => x.needs_point)) {
      placeholder({
        s,
        x: MX,
        y: 6.02,
        w: 12.13,
        h: 0.38,
        text: '[Leads: for each red or orange ask, bring what slips if it is not delivered and the decision you need from pillar leads]',
        size: 10.5,
      });
    }
    const more = [];
    const hiddenFlagged = hidden.filter((x) => x.needs_point).length;
    if (hidden.length)
      more.push(
        `+${hidden.length} more on the list${
          hiddenFlagged ? `, ${hiddenFlagged} of them flagged` : ''
        }.`
      );
    const c = a.counts || {};
    if (c.completed) more.push(`${c.completed} completed left out.`);
    if (c.other_inbound)
      more.push(
        `${c.other_inbound} other open asks of ${a.pillar} are not tied to this initiative.`
      );
    const labelOnly = a.label_not_on_list || [];
    if (a.label && labelOnly.length) {
      const keys = labelOnly.slice(0, 4).map((x) => x.key);
      more.push(
        `${a.label} in Jira but not on the list: ${keys.join(', ')}${
          labelOnly.length > 4 ? '\u2026' : ''
        }.`
      );
    }
    note({
      s,
      text: [
        { text: 'From the ', options: {} },
        {
          text: a.source || 'asks list',
          options: sheetUrl ? { hyperlink: { url: sheetUrl }, color: C.blue } : {},
        },
        {
          text: [
            ` (read ${fmtMonthDay(a.read_on)}) and each ticket's Jira status.`,
            'Red and orange flags need a talking point.',
            ...more,
          ].join(' '),
          options: {},
        },
      ],
      y: 6.62,
    });
  }

  {
    const s = addSlide({
      kicker: kicker("IN THE LEADS' WORDS"),
      title: 'Concerns, asks and FYIs',
      pill: null,
    });
    s.addText('Your answer', {
      x: 3.2,
      y: 1.3,
      w: 4.6,
      h: 0.3,
      fontFace: FONT,
      fontSize: 11,
      bold: true,
      color: C.blue,
      margin: 0,
    });
    s.addText('Draft from Jira · confirm or delete', {
      x: 7.7,
      y: 1.3,
      w: 4.4,
      h: 0.3,
      fontFace: FONT,
      fontSize: 11,
      bold: true,
      color: C.steel,
      margin: 0,
    });
    LEAD_ROWS.forEach((r, i) => {
      const y = 1.65 + i * 1.28;
      const drafts = (data.lead_drafts || {})[r.key] || [];
      s.addShape('roundRect', {
        x: MX,
        y,
        w: 12.13,
        h: 1.2,
        rectRadius: 0.06,
        fill: { color: C.paper },
        line: { color: C.background, width: 1 },
      });
      s.addText(r.label, {
        x: 0.8,
        y,
        w: 2.3,
        h: 1.2,
        fontFace: FONT,
        fontSize: 12.5,
        bold: true,
        color: C.steel,
        valign: 'middle',
        margin: 0,
      });
      placeholder({ s, x: 3.2, y: y + 0.1, w: 4.3, h: 1.0, text: r.placeholder, size: 10 });
      if (drafts.length) {
        s.addText(
          [
            {
              text: `${TODO_TAG}  confirm or delete`,
              options: {
                fontSize: 8.5,
                bold: true,
                italic: false,
                color: C.purple,
                breakLine: true,
              },
            },
            ...drafts.map((t, j) => ({
              text: t,
              options: {
                bullet: { indent: 12 },
                breakLine: j < drafts.length - 1,
                paraSpaceAfter: 2,
              },
            })),
          ],
          {
            x: 7.65,
            y: y + 0.05,
            w: 4.95,
            h: 1.1,
            todo: {},
            fontFace: FONT,
            fontSize: 10,
            italic: true,
            color: C.steel,
            valign: 'middle',
            margin: 0,
          }
        );
      }
    });
    s.addText(
      'Initiative leads: a first draft of your answers before the review helps everyone arrive ready to talk.',
      {
        x: MX,
        y: 6.74,
        w: 11.2,
        h: 0.28,
        fontFace: FONT,
        fontSize: 9,
        italic: false,
        color: C.blue,
        bold: true,
        margin: 0,
      }
    );
  }

  if (hasPrior) {
    const s = addSlide({
      kicker: kicker("LAST REVIEW'S FOCUS"),
      title: "Did last review's focus happen?",
      pill: null,
    });
    const outFill: Record<string, [string, string]> = {
      Done: [C.green, C.steel],
      Partial: [C.orange, C.steel],
      'Not done': [C.steel, C.paper],
      Dropped: [C.paper, C.steel],
      '[Confirm]': [C.todo, C.blue],
    };
    const rh = 0.72;
    const body = prior.rows.map((r) => {
      const outColors = must(outFill[r.outcome], `outcome colors for ${r.outcome}`);
      return [
        typeChip(r.type),
        tc(r.focus, { fontSize: 11.5 }),
        tc(r.outcome, {
          bold: true,
          align: 'center',
          fontSize: 11.5,
          fill: { color: outColors[0] },
          color: outColors[1],
        }),
        tc(r.happened, { fontSize: 11, italic: true }),
      ];
    });
    s.addTable(
      [
        [
          hc('Type'),
          hc(`Focus from the ${fmtMonthDay(prior.date)} review`),
          hc('Outcome'),
          hc('What happened'),
        ],
      ].concat(body),
      {
        x: MX,
        y: 1.4,
        w: 12.13,
        colW: [1.3, 4.6, 1.5, 4.73],
        rowH: [0.34].concat(body.map(() => rh)),
        h: 0.34 + body.length * rh,
        border,
        fill: { color: C.paper },
        valign: 'middle',
      }
    );
    note({
      s,
      text: 'Outcomes are pre-filled from Jira where it shows evidence. Leads confirm or change them before the meeting. Not done rows carry into the next slide marked [Carried over].',
      y: 6.3,
    });
  }

  {
    const s = addSlide({
      kicker: kicker('NEXT 2 WEEKS'),
      title: 'Where will your focus be in the next 2 weeks?',
      pill: null,
    });
    placeholder({
      s,
      x: MX,
      y: 1.3,
      w: 12.13,
      h: 0.62,
      text: '[Leads: where will your focus be? Confirm or replace the draft rows below. A decision, check-in point, ticket, customer call or delivery all count.]',
      size: 12,
    });
    const rh = data.next.length <= 5 ? 0.7 : 0.58;
    const body = data.next.map((r) => [
      typeChip(r.type),
      tc(r.when, { fontSize: 11 }),
      tc(r.text + carriedSuffix(r.carried), {
        fontSize: 12,
        italic: true,
        fill: { color: C.todo },
      }),
      tc(r.who, { fontSize: 11 }),
    ]);
    s.addTable(
      [[hc('Type'), hc('When'), hc('Likely focus · draft from Jira'), hc('Who')]].concat(body),
      {
        x: MX,
        y: 2.15,
        w: 12.13,
        colW: [1.3, 1.5, 7.3, 2.03],
        rowH: [0.34].concat(body.map(() => rh)),
        h: 0.34 + body.length * rh,
        border,
        fill: { color: C.paper },
        valign: 'middle',
      }
    );
    note({
      s,
      text: (data.notes || {}).next || 'Rows are drafted from the latest Jira status updates.',
      y: 6.55,
    });
  }

  {
    const s = addSlide({
      kicker: kicker('COMING UP'),
      title: data.coming_title || 'Milestones ahead',
      pill: null,
    });
    data.coming.forEach((col, i) => {
      const x = MX + i * 4.1;
      card({ s, x, y: 1.35, w: 3.93, h: 5.1, head: col.month });
      const runs: Run[] = [];
      col.items.forEach((it) => {
        const tags = it.tags || [];
        runs.push({
          text: it.when,
          options: { bold: true, color: C.blue, fontSize: 11, breakLine: true, paraSpaceBefore: 8 },
        });
        runs.push({
          text: it.text,
          options: { fontSize: 12, italic: true, color: C.steel, breakLine: tags.length === 0 },
        });
        tags.forEach((t, j) =>
          runs.push({
            text: t === 'DEMO' ? '  DEMO?' : '  AT RISK',
            options: {
              bold: true,
              fontSize: 10,
              color: t === 'DEMO' ? C.purple : C.steel,
              breakLine: j === tags.length - 1,
            },
          })
        );
        runs.push({ text: it.key, options: { fontSize: 9.5, color: C.steel, breakLine: true } });
      });
      s.addText(runs, {
        x: x + 0.2,
        y: 1.8,
        w: 3.55,
        h: 4.55,
        fontFace: FONT,
        valign: 'top',
        margin: 0,
      });
    });
    note({
      s,
      text:
        (data.notes || {}).coming ||
        'AT RISK marks capabilities that are At Risk in Jira. [Leads: flag demos and Product Review decisions]',
      y: 6.55,
    });
  }

  caps.forEach((c) => {
    const name = (data.short_names && data.short_names[c.key]) || c.name;
    if (name.length > NAME_MAX)
      warnings.push(
        `slides_requests: warning: ${c.key} name is longer than ${NAME_MAX} characters and was shortened; add short_names.${c.key}`
      );
  });
  return { deck, title: deckTitle, slideTitles, warnings };
}

// Batches can be sent in any order (for example by several sub-agents at once), and Slides adds
// each new slide at the end. order.json then puts the slides in plan order: moving the slide for
// position i to index i, one at a time, is valid whatever order they arrived in.
const ORDER_FILE = 'order.json';

export function orderRequests(
  slideIds: string[]
): { updateSlidesPosition: { slideObjectIds: string[]; insertionIndex: number } }[] {
  return slideIds.map((id, i) => ({
    updateSlidesPosition: { slideObjectIds: [id], insertionIndex: i },
  }));
}

interface Args {
  extract?: string;
  authored?: string;
  outDir?: string;
  headsUp?: string;
  asks?: string;
  help?: boolean;
}

function parseArgs(argv: string[]): Args {
  const out: Args = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--extract') out.extract = argv[++i];
    else if (argv[i] === '--authored') out.authored = argv[++i];
    else if (argv[i] === '--out-dir') out.outDir = argv[++i];
    else if (argv[i] === '--heads-up') out.headsUp = argv[++i];
    else if (argv[i] === '--asks') out.asks = argv[++i];
    else if (argv[i] === '--help' || argv[i] === '-h') out.help = true;
    else throw new Error(`slides_requests: unknown argument ${argv[i]}\n${USAGE}`);
  }
  return out;
}

function readJson(file: string): unknown {
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
    return parsed;
  } catch (e) {
    console.error(`slides_requests: cannot read ${file}: ${errorText(e)}`);
    process.exit(2);
  }
}

function exitWithErrors(errors: string[]): never {
  console.error(errors.join('\n'));
  process.exit(1);
}

function main(): void {
  let args: Args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error(errorText(e));
    process.exit(2);
  }
  if (args.help) {
    process.stdout.write(USAGE + '\n');
    return;
  }
  if (!args.extract || !args.authored || !args.outDir) {
    console.error(USAGE);
    process.exit(2);
  }
  const data = mergeInputs({
    extract: readJson(args.extract),
    authored: readJson(args.authored),
    headsUp: args.headsUp ? readJson(args.headsUp) : null,
  });
  if (!data['jira_base_url']) data['jira_base_url'] = normalizeBase(process.env['JIRA_BASE_URL']);
  if (args.asks) data['asks'] = readJson(args.asks);
  assertReviewData(data, exitWithErrors);
  const { deck, title, slideTitles, warnings } = buildDeck(data);
  const { errors: layoutErrors, warnings: layoutWarnings } = deck.lint();
  if (layoutErrors.length) {
    console.error(layoutErrors.map((e) => `slides_requests: ${e}`).join('\n'));
    process.exit(1);
  }
  deck.slides.forEach((slide) => {
    slide.requests = compactRequests(slide.requests);
  });
  const plan = deck.writeBatches(args.outDir, { title, extra: { order: ORDER_FILE } });
  writeFileSync(
    join(args.outDir, ORDER_FILE),
    `${JSON.stringify(orderRequests(deck.slides.map((slide) => slide.id)))}\n`
  );
  writeFileSync(
    join(args.outDir, 'speaker-notes.json'),
    `${JSON.stringify({ slide: 'review01', text: speakerNotes(data.initiative.key) }, null, 2)}\n`
  );
  slideTitles.forEach((t, i) => process.stdout.write(`slide ${i + 1}: ${t}\n`));
  warnings.forEach((w) => process.stdout.write(w + '\n'));
  layoutWarnings.forEach((w) => process.stdout.write(`slides_requests: warning: ${w}\n`));
  process.stdout.write(`wrote ${plan.slideCount} batches and plan.json to ${args.outDir}\n`);
}

if (import.meta.main) {
  try {
    main();
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  }
}

export {
  mergeInputs,
  linkRuns,
  speakerNotes,
  normalizeBase,
  restRows,
  groupPages,
  groupHealth,
  attentionCapabilities,
  restCapabilities,
  healthCounts,
  pillFor,
  chunk,
  capabilityName,
  keyNames,
  expandKeys,
  refLines,
  carriedSuffix,
  trimText,
  shownAsks,
  httpsLink,
  fileBaseName,
  fmtDate,
  fmtCo,
  ragClass,
  validate,
  assertReviewData,
  buildDeck,
  TAGS,
};
