import { readFileSync } from 'node:fs';

import { createDeck } from './slides_api.ts';
import type { Deck, Plan, RunOptions, Slide, TextRun } from './slides_api.ts';

const USAGE =
  'Usage: node scripts/slides_requests.ts --data <slide.json> --out-dir <dir> [--jira-base <url>]';

const CREAM = 'FCF4E8';
const STEEL = '333333';
const INK = '232323';
const WHITE = 'FFFFFF';
const FOGGY = 'C4E2FF';
const MUTE = '666666';
const TRACK = 'ECE6DC';
const UNLINKED = 'C2410C';
const FONT = 'Roboto';

export type StatusKey = 'met' | 'partial' | 'missed';
export const STATUS: Record<StatusKey, { label: string; fill: string; color: string }> = {
  met: { label: 'Met', fill: '66CC66', color: INK },
  partial: { label: 'Partially met', fill: 'FBAD17', color: INK },
  missed: { label: 'Not met', fill: 'C62828', color: WHITE },
};

const SW = 13.333;
const SH = 7.5;
const PANEL_W = 4.54;
const TEXT_X = 0.72;
const TEXT_W = 3.45;
const GRID_X = 5.21;
const COL_W = 3.6;
const COL_GAP = 0.29;
const GRID_TOP = 0.62;
const GRID_BOTTOM = 6.62;
const ROW_GAP = 0.3;
const MAX_ROW_H = 2.3;
const LOGO_W = 1.5;
const LOGO_RATIO = 262 / 600;
const MIN_PT = 10;
export const MAX_RESULT = 110;
const LEVELS: readonly Level[] = ['L2', 'L1', 'team'];
const JIRA_BASE_ENV = 'JIRA_BASE_URL';

export type Level = 'L2' | 'L1' | 'team';

export interface IssueRef {
  key: string;
  name: string;
  level?: string;
}

export interface Goal {
  goal: string;
  result: string;
  status?: StatusKey;
  done?: number;
  total?: number;
  l2?: IssueRef | null;
  l1?: IssueRef | null;
}

/** `slide.json` after `validateData` accepts it; see references/slide_json.md. */
export interface SlideData {
  team: string;
  jira_self?: string | null;
  jira_base?: string | null;
  logo_url?: string | null;
  generated?: string;
  sprint: { name: string; dates?: string; board_id?: number | string; id?: number };
  anchor: {
    level?: Level;
    key?: string;
    title: string;
    description?: string;
    parent?: IssueRef | null;
  };
  goals: Goal[];
  notes?: string;
}

export interface JiraArgs {
  jiraBase?: string | null;
}
type Env = Record<string, string | undefined>;

export interface ParsedArgs {
  dataPath: string | null;
  outDir: string | null;
  jiraBase: string | null;
  errors: string[];
}

/** What `validateData` reads before it knows the shape: every field may be anything. */
interface Unchecked {
  [key: string]: unknown;
}
type Run = TextRun & { options: RunOptions };

function isUnchecked(v: unknown): v is Unchecked {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function uncheckedOrEmpty(v: unknown): Unchecked {
  return isUnchecked(v) ? v : {};
}

function isLevel(v: unknown): v is Level {
  return LEVELS.some((level) => level === v);
}

function isText(v: unknown): v is string {
  return typeof v === 'string' && v.trim() !== '';
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export function fits({
  text,
  w,
  h,
  pt,
  bold = false,
}: {
  text: string;
  w: number;
  h: number;
  pt: number;
  bold?: boolean;
}): boolean {
  const cpl = (w * 72) / (pt * (bold ? 0.56 : 0.5));
  const longest = Math.max(0, ...text.split(/\s+/).map((word) => word.length));
  if (longest > cpl) return false;
  const lines = text
    .split('\n')
    .reduce((sum, para) => sum + Math.max(1, Math.ceil((para.length * 1.08) / cpl)), 0);
  return lines * pt * 1.22 <= h * 72;
}

export function fitPt({
  text,
  w,
  h,
  maxPt,
  minPt,
  bold = false,
}: {
  text: string;
  w: number;
  h: number;
  maxPt: number;
  minPt: number;
  bold?: boolean;
}): number {
  for (let pt = maxPt; pt >= minPt; pt--) {
    if (fits({ text, w, h, pt, bold })) return pt;
  }
  return minPt;
}

function isHttpsUrl(v: unknown): boolean {
  return isHttpUrl(v) && new URL(v).protocol === 'https:';
}

export function isHttpUrl(v: unknown): v is string {
  if (!isText(v)) return false;
  try {
    return ['http:', 'https:'].includes(new URL(v).protocol);
  } catch {
    return false;
  }
}

export function browse(base: string | null | undefined, key: string | undefined): string | null {
  return base && key ? `${base.replace(/\/+$/, '')}/browse/${encodeURIComponent(key)}` : null;
}

export function baseFromSelf(self: unknown): string | null {
  if (!isHttpUrl(self)) return null;
  const m = String(self)
    .trim()
    .match(/^(https?:\/\/[^/?#]+(?:\/[^?#]*?)?)\/rest\/(?:api|agile)\//i);
  return m?.[1] ?? null;
}

export function resolveJiraBase({
  data,
  args = {},
  env = process.env,
}: {
  data: { jira_self?: unknown; jira_base?: unknown } | null | undefined;
  args?: JiraArgs;
  env?: Env;
}): string | null {
  const derived = baseFromSelf(data && data.jira_self);
  if (derived) return derived;
  const pick = [data && data.jira_base, args.jiraBase, env[JIRA_BASE_ENV]].find(isText);
  return pick ? pick.trim() : null;
}

export function prepareData<T extends object>(input: {
  data: T;
  args?: JiraArgs;
  env?: Env;
}): T & { jira_base: string | null };
export function prepareData(input: { data: unknown; args?: JiraArgs; env?: Env }): unknown;
export function prepareData({
  data,
  args = {},
  env = process.env,
}: {
  data: unknown;
  args?: JiraArgs;
  env?: Env;
}): unknown {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return data;
  return { ...data, jira_base: resolveJiraBase({ data, args, env }) };
}

export function chipText(
  goal: Pick<Goal, 'l1' | 'l2'>,
  level: Level
): { label: string; color: string } {
  const { l2, l1 } = goal;
  if (!l2) return { label: 'Not linked to an L2', color: UNLINKED };
  let label = `${l2.key}  ·  ${l2.name}`;
  if (level === 'team' && l1) label = `${l1.name}  ›  ${label}`;
  return { label, color: MUTE };
}

export function rowLayout(count: number): { rowH: number; top: number } {
  const rowH = Math.min(MAX_ROW_H, (GRID_BOTTOM - GRID_TOP - ROW_GAP * (count - 1)) / count);
  const block = rowH * count + ROW_GAP * (count - 1);
  return { rowH, top: GRID_TOP + (GRID_BOTTOM - GRID_TOP - block) / 2 };
}

function cardPadding(goal: Goal, level: Level): { goalTop: number; resultBottom: number } {
  return {
    goalTop: level === 'L1' || level === 'team' ? 0.42 : 0.18,
    resultBottom: goal.total ? 0.5 : 0.2,
  };
}

export function cardFontSize({
  goals,
  rowH,
  level,
  scale,
}: {
  goals: Goal[];
  rowH: number;
  level: Level;
  scale: number;
}): { pt: number; errors: string[] } {
  const maxPt = Math.round(16 * scale);
  const w = COL_W - 0.44;
  const sizes: number[] = [];
  const errors: string[] = [];
  goals.forEach((g, i) => {
    const pad = cardPadding(g, level);
    const boxes: [string, string, number][] = [
      ['goal', `Sprint Goal: ${g.goal}`, rowH - pad.goalTop - 0.22],
      ['result', `Result: ${g.result}`, rowH - 0.42 - pad.resultBottom],
    ];
    for (const [name, text, h] of boxes) {
      if (!fits({ text, w, h, pt: MIN_PT })) {
        errors.push(`goal ${i + 1}'s ${name} does not fit its card at ${MIN_PT}pt; shorten it`);
      } else {
        sizes.push(fitPt({ text, w, h, maxPt, minPt: MIN_PT }));
      }
    }
  });
  return { pt: sizes.length ? Math.min(...sizes) : MIN_PT, errors };
}

/** A goal as far as the card sizing reads it; `validateData` has already vetted the rest. */
const isGoal = (value: unknown): value is Goal =>
  isUnchecked(value) && isText(value['goal']) && isText(value['result']);

export function validateData(input: unknown): string[] {
  if (!isUnchecked(input)) {
    return ['slide data must be a JSON object (see references/slide_json.md)'];
  }
  const d = input;
  const errors: string[] = [];
  const need = (value: unknown, name: string) => {
    if (!isText(value)) errors.push(`${name} is required (see references/slide_json.md)`);
  };
  const ref = (value: unknown, name: string) => {
    if (value === undefined || value === null) return;
    if (!isUnchecked(value)) {
      errors.push(`${name} must be an object with key and name (see references/slide_json.md)`);
      return;
    }
    need(value['key'], `${name}.key`);
    need(value['name'], `${name}.name`);
  };
  need(d['team'], 'team');
  const jiraSelf = d['jira_self'];
  if (jiraSelf !== undefined && jiraSelf !== null && !baseFromSelf(jiraSelf)) {
    errors.push(
      'jira_self must be the `self` URL of a Jira issue (https://<host>/rest/api/2/issue/<id>), or omitted'
    );
  }
  const jiraBase = d['jira_base'];
  if (jiraBase !== undefined && jiraBase !== null && !isHttpUrl(jiraBase)) {
    errors.push('jira_base must be an http(s) URL, or omitted for plain issue keys');
  }
  const logoUrl = d['logo_url'];
  if (logoUrl !== undefined && logoUrl !== null && !isHttpsUrl(logoUrl)) {
    errors.push('logo_url must be a public https image URL, or omitted for a text wordmark');
  }
  const sprint = uncheckedOrEmpty(d['sprint']);
  const anchor = uncheckedOrEmpty(d['anchor']);
  const goals: unknown[] = Array.isArray(d['goals']) ? d['goals'] : [];
  need(sprint['name'], 'sprint.name');
  need(anchor['title'], 'anchor.title');
  ref(anchor['parent'], 'anchor.parent');
  const level = anchor['level'];
  if (level === undefined) {
    errors.push('anchor.level is required (see references/slide_json.md)');
  } else if (!isLevel(level)) {
    errors.push(`anchor.level must be one of ${LEVELS.join(', ')} (got ${JSON.stringify(level)})`);
  }
  if (goals.length < 1 || goals.length > 4) {
    errors.push(`need 1-4 goals, got ${goals.length}`);
    return errors;
  }
  goals.forEach((item, i) => {
    const g = isUnchecked(item) ? item : null;
    const at = `goals[${i + 1}]`;
    need(g && g['goal'], `${at}.goal`);
    need(g && g['result'], `${at}.result`);
    if (!g) return;
    ref(g['l2'], `${at}.l2`);
    ref(g['l1'], `${at}.l1`);
    const result = g['result'];
    if (isText(result) && result.length > MAX_RESULT) {
      errors.push(`${at}.result is ${result.length} characters; keep it to ${MAX_RESULT}`);
    }
    const status = g['status'];
    if (status === undefined) {
      errors.push(`${at}.status is required (see references/slide_json.md)`);
    } else if (typeof status !== 'string' || !Object.hasOwn(STATUS, status)) {
      errors.push(
        `${at}.status must be one of ${Object.keys(STATUS).join(', ')} (got ${JSON.stringify(status)})`
      );
    }
    for (const field of ['done', 'total']) {
      const v = g[field];
      if (v !== undefined && (typeof v !== 'number' || !Number.isFinite(v) || v < 0)) {
        errors.push(`${at}.${field} must be a number of 0 or more`);
      }
    }
  });
  if (errors.length === 0 && isLevel(level)) {
    const { rowH } = rowLayout(goals.length);
    const checked = goals.filter(isGoal);
    errors.push(
      ...cardFontSize({ goals: checked, rowH, level, scale: goals.length === 4 ? 0.9 : 1 }).errors
    );
  }
  return errors;
}

export function parseArgs(argv: string[]): ParsedArgs {
  const out: ParsedArgs = { dataPath: null, outDir: null, jiraBase: null, errors: [] };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--data' || arg === '--out-dir' || arg === '--jira-base') {
      const value = argv[++i];
      if (!value || value.startsWith('--')) {
        out.errors.push(`${arg} needs a value. ${USAGE}`);
        continue;
      }
      if (arg === '--data') out.dataPath = value;
      else if (arg === '--jira-base') out.jiraBase = value;
      else out.outDir = value;
    } else {
      out.errors.push(`unknown argument ${arg}. ${USAGE}`);
    }
  }
  if (!out.dataPath && out.errors.length === 0) out.errors.push(`--data is required. ${USAGE}`);
  if (!out.outDir && out.errors.length === 0) out.errors.push(`--out-dir is required. ${USAGE}`);
  return out;
}

export function readData(file: string): unknown {
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch (err) {
    throw new Error(`cannot read data file ${file}: ${errorMessage(err)}`, { cause: err });
  }
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed;
  } catch (err) {
    throw new Error(`data file ${file} is not valid JSON: ${errorMessage(err)}`, { cause: err });
  }
}

const run = ({
  text,
  fontSize,
  color,
  opts = {},
}: {
  text: string;
  fontSize: number;
  color: string;
  opts?: RunOptions;
}): Run => ({
  text,
  options: { fontSize, color, ...opts },
});

// A link run only when there is a target. Slides draws links in its theme link colour.
function keyRun({
  text,
  fontSize,
  color,
  base,
  key,
  opts = {},
}: {
  text: string;
  fontSize: number;
  color: string;
  base: string | null;
  key: string;
  opts?: RunOptions;
}): Run {
  const url = browse(base, key);
  if (!url) return run({ text, fontSize, color, opts });
  return run({ text, fontSize, color, opts: { ...opts, underline: true, hyperlink: { url } } });
}

function addLeftPanel({
  slide,
  d,
  base,
}: {
  slide: Slide;
  d: SlideData;
  base: string | null;
}): void {
  slide.shape({
    type: 'round',
    x: -0.7,
    y: 0,
    w: PANEL_W + 0.7,
    h: SH,
    fill: STEEL,
    radius: 0.55,
    bleed: true,
  });
  const { sprint, anchor: a } = d;

  slide.text(
    [
      run({
        text: `SPRINT REVIEW  ·  ${d.team.toUpperCase()}`,
        fontSize: 10.5,
        color: FOGGY,
        opts: {
          bold: true,
          breakLine: true,
        },
      }),
      run({ text: sprint.dates || sprint.name, fontSize: 10.5, color: FOGGY }),
    ],
    { x: TEXT_X, y: 0.5, w: TEXT_W, h: 0.5, fontSize: 10.5, color: FOGGY }
  );

  const runs: Run[] = [];
  const para = ({
    parts,
    spaceBefore,
    lineSpacingMultiple,
  }: {
    parts: Run[];
    spaceBefore: number;
    lineSpacingMultiple: number;
  }) => {
    parts.forEach((p, i) => {
      p.options.paraSpaceBefore = spaceBefore;
      p.options.lineSpacingMultiple = lineSpacingMultiple;
      p.options.breakLine = i === parts.length - 1;
      runs.push(p);
    });
  };

  const parent = a.parent;
  if (parent) {
    para({
      parts: [
        run({
          text: `${parent.level || 'L1'}  ·  ${parent.name}  `,
          fontSize: 11,
          color: FOGGY,
          opts: { bold: true },
        }),
        keyRun({
          text: parent.key,
          fontSize: 11,
          color: FOGGY,
          base,
          key: parent.key,
          opts: { bold: true },
        }),
      ],
      spaceBefore: 0,
      lineSpacingMultiple: 0.95,
    });
  }
  const titlePt = fitPt({ text: a.title, w: TEXT_W, h: 2.0, maxPt: 40, minPt: 22, bold: true });
  para({
    parts: [run({ text: a.title, fontSize: titlePt, color: WHITE, opts: { bold: true } })],
    spaceBefore: parent ? 8 : 0,
    lineSpacingMultiple: 0.95,
  });
  if (a.key) {
    para({
      parts: [
        keyRun({
          text: a.key,
          fontSize: Math.max(16, Math.round(titlePt * 0.55)),
          color: WHITE,
          base,
          key: a.key,
          opts: { bold: true },
        }),
      ],
      spaceBefore: 2,
      lineSpacingMultiple: 0.95,
    });
  }
  const paras = (a.description || '')
    .split('\n')
    .map((x) => x.trim())
    .filter(Boolean);
  if (paras.length) {
    const descPt = fitPt({ text: paras.join('\n'), w: TEXT_W, h: 3.2, maxPt: 18, minPt: 11 });
    paras.forEach((text, i) =>
      para({
        parts: [run({ text, fontSize: descPt, color: WHITE })],
        spaceBefore: i === 0 ? 18 : 10,
        lineSpacingMultiple: 1.0,
      })
    );
  }
  const last = runs.at(-1);
  if (last) last.options.breakLine = false;
  slide.text(runs, { x: TEXT_X, y: 1.25, w: TEXT_W, h: 5.6, fontSize: 12, color: WHITE });
}

const pts = (inches: number): number => inches * 72;

function addGoalRow({
  slide,
  goal,
  y,
  h,
  level,
  pt,
}: {
  slide: Slide;
  goal: Goal;
  y: number;
  h: number;
  level: Level;
  pt: number;
}) {
  const pad = cardPadding(goal, level);
  const inner = 0.22;

  slide.shape({ type: 'round', x: GRID_X, y, w: COL_W, h, fill: WHITE, radius: 0.22 });
  slide.text(
    [
      run({ text: 'Sprint Goal: ', fontSize: pt, color: INK, opts: { bold: true } }),
      run({ text: goal.goal, fontSize: pt, color: INK }),
    ],
    {
      x: GRID_X,
      y,
      w: COL_W,
      h,
      fontSize: pt,
      color: INK,
      align: 'center',
      valign: 'middle',
      margin: [pts(inner), pts(inner), pts(0.22), pts(pad.goalTop)],
    }
  );
  if (level === 'L1' || level === 'team') {
    const chip = chipText(goal, level);
    slide.text(chip.label, {
      x: GRID_X + 0.2,
      y: y + 0.12,
      w: COL_W - 0.4,
      h: 0.26,
      fontSize: 9,
      bold: true,
      color: chip.color,
    });
  }

  const rx = GRID_X + COL_W + COL_GAP;
  slide.shape({ type: 'round', x: rx, y, w: COL_W, h, fill: WHITE, radius: 0.22 });
  const status = STATUS[goal.status || 'partial'];
  const pillW = 0.24 + status.label.length * 0.075;
  const pill = { x: rx + 0.2, y: y + 0.14, w: pillW, h: 0.24 };
  slide.shape({ type: 'pill', ...pill, fill: status.fill });
  slide.text(status.label.toUpperCase(), {
    ...pill,
    fontSize: 8,
    bold: true,
    color: status.color,
    align: 'center',
    valign: 'middle',
  });

  slide.text(
    [
      run({ text: 'Result: ', fontSize: pt, color: INK, opts: { bold: true } }),
      run({ text: goal.result, fontSize: pt, color: INK }),
    ],
    {
      x: rx,
      y,
      w: COL_W,
      h,
      fontSize: pt,
      color: INK,
      align: 'center',
      valign: 'middle',
      margin: [pts(inner), pts(inner), pts(pad.resultBottom), pts(0.42)],
    }
  );

  if (goal.total) {
    const done = goal.done || 0;
    const barX = rx + inner;
    const barW = COL_W - 0.44 - 1.25;
    const barY = y + h - 0.27;
    slide.shape({ type: 'pill', x: barX, y: barY, w: barW, h: 0.09, fill: TRACK });
    const frac = Math.max(0, Math.min(1, done / goal.total));
    if (frac > 0) {
      slide.shape({
        type: 'pill',
        x: barX,
        y: barY,
        w: Math.max(0.09, barW * frac),
        h: 0.09,
        fill: status.fill,
      });
    }
    slide.text(`${done} of ${goal.total} tickets done`, {
      x: barX + barW + 0.1,
      y: barY - 0.09,
      w: 1.15,
      h: 0.27,
      fontSize: 8.5,
      color: MUTE,
      align: 'right',
      valign: 'middle',
    });
  }
}

function addFooter(slide: Slide, d: SlideData): void {
  const bits = [d.sprint.name];
  if (d.sprint.board_id) bits.push(`Board ${d.sprint.board_id}`);
  bits.push(`Source: Jira${d.generated ? `, ${d.generated}` : ''}`);
  slide.text(bits.join('  ·  '), {
    x: GRID_X,
    y: 6.92,
    w: 6.15,
    h: 0.3,
    fontSize: 8.5,
    color: MUTE,
    valign: 'middle',
  });
  const box = { x: SW - 0.4 - LOGO_W, y: SH - 0.78, w: LOGO_W, h: LOGO_W * LOGO_RATIO };
  if (d.logo_url) slide.image({ url: d.logo_url, ...box, alt: 'Workiva' });
  else {
    slide.text('workiva', {
      ...box,
      fontSize: 18,
      bold: true,
      color: STEEL,
      align: 'right',
      valign: 'middle',
    });
  }
}

export function buildDeck(d: SlideData): Deck {
  const base = d.jira_base || null;
  const level = d.anchor.level || 'L2';
  const deck = createDeck({ authorWidth: SW, fontFamily: FONT, idPrefix: 'sprint' });
  const slide = deck.addSlide({ label: `${d.team} sprint review`, background: CREAM });

  addLeftPanel({ slide, d, base });
  const n = d.goals.length;
  const { rowH, top } = rowLayout(n);
  const { pt } = cardFontSize({ goals: d.goals, rowH, level, scale: n === 4 ? 0.9 : 1 });
  d.goals.forEach((g, i) =>
    addGoalRow({ slide, goal: g, y: top + i * (rowH + ROW_GAP), h: rowH, level, pt })
  );
  addFooter(slide, d);
  if (d.notes) slide.setNotes(d.notes);
  return deck;
}

/** Thrown by `buildPlan`; `errors` holds one line per problem. */
export type PlanError = Error & { errors: string[] };

function assertSlideData(data: unknown): asserts data is SlideData {
  const errors = validateData(data);
  if (errors.length) throw Object.assign(new Error('invalid data'), { errors });
}

export function buildPlan({
  rawData,
  outDir,
  args = {},
  env = process.env,
}: {
  rawData: unknown;
  outDir: string;
  args?: JiraArgs;
  env?: Env;
}): Plan & { warnings: string[] } {
  const data = prepareData({ data: rawData, args, env });
  assertSlideData(data);
  const deck = buildDeck(data);
  const { errors: lintErrors, warnings } = deck.lint();
  if (lintErrors.length) {
    throw Object.assign(new Error('the builder produced an invalid slide'), { errors: lintErrors });
  }
  return deck.writeBatches(outDir, {
    title: `${data.team} sprint review`,
    extra: { warnings },
  });
}

function main(): void {
  const args = parseArgs(process.argv.slice(2));
  const fail = (lines: string[]) => {
    lines.forEach((l) => console.error(`slides_requests: ${l}`));
    process.exitCode = 1;
  };
  const { dataPath, outDir } = args;
  if (args.errors.length || !dataPath || !outDir) return fail(args.errors);
  let data;
  try {
    data = prepareData({ data: readData(dataPath), args });
  } catch (err) {
    return fail([errorMessage(err)]);
  }
  const errors = validateData(data);
  if (errors.length) {
    return fail(errors.concat('see references/slide_json.md; no batch was written'));
  }
  try {
    const plan = buildPlan({ rawData: data, outDir, args });
    plan.warnings.forEach((w) => console.warn(`slides_requests: warning — ${w}`));
    process.stdout.write(`wrote ${plan.slideCount} batch file(s) and plan.json to ${outDir}\n`);
    plan.slides.forEach((s) =>
      process.stdout.write(
        `  ${s.batch}  ${s.objectId}  ${s.requests} requests, ${s.bytes} bytes\n`
      )
    );
  } catch (err) {
    const extra = isUnchecked(err) ? err['errors'] : undefined;
    fail([errorMessage(err), ...(Array.isArray(extra) ? extra : [])]);
  }
}

if (import.meta.main) main();
