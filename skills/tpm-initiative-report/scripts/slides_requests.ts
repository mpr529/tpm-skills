import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { compactRequests } from './compact_requests.ts';
import { createDeck } from './slides_api.ts';
import type { Deck, Plan, Slide, TableCell } from './slides_api.ts';

const FONT = 'Roboto';
// Brand images are optional. Slides can only fetch an image from a public https URL, so the user
// supplies them as { "<file name>": "<https URL>" } (`--assets`); any name left out is skipped.
export const ASSET_FILES = [
  'cover_light_1.png',
  'triangle-steel.png',
  'triangle-white.png',
  'section_blue.png',
  'section_orange.png',
  'section_purple.png',
  'section_green.png',
  'workiva-logo-steel.png',
  'workiva-logo-white.png',
];
const SW = 13.33,
  SH = 7.5;
const MX = 0.54;
const MY = 0.6;
const TITLE_H = 0.55;
const SAFE_BOTTOM = 6.71;
const LOGO_H = 0.42;
const LOGO_W = +(LOGO_H * (1697 / 743)).toFixed(3);
const LOGO_STD = { x: SW - LOGO_W - 0.35, y: SH - 0.6, w: LOGO_W, h: LOGO_H };
const CONTENT_Y = 1.41;

// Slides pads table cells by 0.1 in at the sides and 0.05 in above and below, and the API cannot
// change it. Both are in authored inches (the page scale is 0.75).
const CELL_PAD_X = 0.1 / 0.75;
const CELL_PAD_Y = 0.05 / 0.75;
const CELL_PAD = 2 * CELL_PAD_X;

const HEADER_Y = 0.26;
const HEADER_H = 0.88;
const BODY_Y = HEADER_Y + HEADER_H + 0.13;
const BODY_H = SAFE_BOTTOM - BODY_Y;
const LEFT_W = 5.4;
const RIGHT_X = MX + LEFT_W + 0.18;
const RIGHT_W = SW - RIGHT_X - MX;
const EPIC_HEADER_H = 0.36;
const EPIC_PILL_W = 1.5;
const EPIC_NAME_W = RIGHT_W - EPIC_PILL_W;

const C = {
  warmLight: 'FCF4E8',
  paper: 'FFFFFF',
  steel: '333333',
  darkMatter: '232323',
  zesty: '66CC66',
  blue: '0074E8',
  orange: 'FBAD17',
  purple: '8C4CBD',
  pillGrey: '999999',
  pillGreen: '3DAA6B',
  pillOrange: 'E8961A',
};

export interface Epic {
  name: string;
  status: string;
}

/** One initiative in `assets/initiatives.json`. */
export interface CuratedInitiative {
  key: string;
  name: string;
  owner: string;
  tableSummary: string;
  overview: string;
  detailsKey?: string;
  epicsKey?: string;
}

export interface CuratedGroup {
  name: string;
  subtitle: string;
  accentColor: string;
  initiatives: CuratedInitiative[];
}

/** `assets/initiatives.json` after `validateCurated` accepts it. */
export interface Curated {
  groups: CuratedGroup[];
}

/** One issue in the live data file; which fields it carries depends on the key's role. */
export interface LiveIssue {
  status?: string;
  statusUpdate?: string | null;
  epics?: Epic[];
}

/** The live data file after `validateLiveData` accepts it; see references/live_data_format.md. */
export interface LiveData {
  issues: Record<string, LiveIssue>;
}

export interface Initiative {
  key: string;
  name: string;
  status: string;
  owner: string;
  tableSummary: string;
  overview: string;
  statusUpdate: string | null;
  epics: Epic[];
  summary?: string;
}

export interface Group {
  name: string;
  subtitle: string;
  accentColor: string;
  initiatives: Initiative[];
}

export type Assets = Record<string, string>;

export interface ParsedArgs {
  dataPath: string;
  outDir: string;
  assetsPath: string | null;
}

/** Thrown by `writeBatches` when the deck fails lint; `errors` holds one line per problem. */
export type BuildError = Error & { errors: string[] };

/** What the validators read before they know the shape: every field may be anything. */
interface Unchecked {
  [key: string]: unknown;
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

type Text = string | null | undefined;

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export function textOn(bg: string): string {
  const dark = ['0074E8', '8C4CBD', '333333', '232323', '0E0E0E', '3DAA6B', 'E8961A', '999999'];
  return dark.includes(bg.replace('#', '')) ? 'FFFFFF' : '333333';
}

export function pillColor(status: Text): string {
  const s = (status || '').toLowerCase();
  if (['done', 'closed', 'complete', 'completed'].some((k) => s.includes(k))) return C.pillGreen;
  if (['in progress', 'at risk', 'scoping', 'discovery'].some((k) => s.includes(k)))
    return C.pillOrange;
  return C.pillGrey;
}

export function coverMonthYear(): string {
  return new Date().toLocaleString('en-US', { month: 'long', year: 'numeric' });
}
export function calcTextHeight(text: Text, fontSize: number, boxWidthIn: number): number {
  const cpl = Math.floor(boxWidthIn * (72 / fontSize) * 1.55);
  const words = (text || '').split(' ');
  let lines = 1,
    len = 0;
  words.forEach((w) => {
    if (len + w.length + 1 > cpl) {
      lines++;
      len = w.length;
    } else {
      len += w.length + 1;
    }
  });
  return Math.max(0.4, lines * ((fontSize * 1.45) / 72) + 0.16);
}

export function epicSortOrder(status: Text): number {
  const s = (status || '').toLowerCase();
  if (['done', 'closed', 'complete', 'completed'].some((k) => s.includes(k))) return 0;
  if (['in progress', 'at risk', 'scoping', 'discovery'].some((k) => s.includes(k))) return 1;
  return 2;
}

export function fitFontSize({
  text,
  boxW,
  availH,
  minPt,
  maxPt,
}: {
  text: Text;
  boxW: number;
  availH: number;
  minPt: number;
  maxPt: number;
}): number {
  let lo = minPt,
    hi = maxPt,
    best = minPt;
  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (calcTextHeight(text, mid, boxW) <= availH) {
      best = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return best;
}
export function clean(text: Text): string {
  if (!text) return '';
  return text
    .replace(/\{[^}]+\}/g, '')
    .replace(/h[1-4]\.\s*/g, '')
    .replace(/\[([^|\]]+)\|[^\]]+\]/g, '$1')
    .replace(/\[([^\]]+)\]/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/\r\n/g, ' ')
    .replace(/\n/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}
export function trimWords(text: Text, maxChars: number): string {
  const t = clean(text);
  if (t.length <= maxChars) return t;
  const sub = t.substring(0, maxChars);
  const lastSpace = sub.lastIndexOf(' ');
  return lastSpace > 20 ? sub.substring(0, lastSpace) : sub;
}

export const CURATED_PATH = join(import.meta.dirname, '../assets/initiatives.json');
const USAGE =
  'Usage: node scripts/slides_requests.ts --data <live-data.json> --out-dir <dir> [--assets <urls.json>]';

export function readJson(file: string, label: string): unknown {
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch (err) {
    throw new Error(`cannot read ${label} ${file}: ${errorMessage(err)}`, { cause: err });
  }
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed;
  } catch (err) {
    throw new Error(`${label} ${file} is not valid JSON: ${errorMessage(err)}`, { cause: err });
  }
}

function isUnchecked(v: unknown): v is Unchecked {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function uncheckedOrEmpty(v: unknown): Unchecked {
  return isUnchecked(v) ? v : {};
}

function isText(v: unknown): v is string {
  return typeof v === 'string' && v.trim() !== '';
}

function detailsKeyOf(init: CuratedInitiative): string {
  return init.detailsKey || init.key;
}
function epicsKeyOf(init: CuratedInitiative): string {
  return init.epicsKey || init.key;
}

export function validateCurated(curated: unknown): string[] {
  const errors: string[] = [];
  const groups = isUnchecked(curated) ? curated['groups'] : undefined;
  if (!Array.isArray(groups) || !groups.length) return ['"groups" must be a non-empty array'];
  const seen = new Set<unknown>();
  groups.forEach((item: unknown, gi) => {
    const g = uncheckedOrEmpty(item);
    ['name', 'subtitle', 'accentColor'].forEach((f) => {
      if (!isText(g[f])) errors.push(`groups[${gi}].${f} must be a non-empty string`);
    });
    const initiatives = g['initiatives'];
    if (!Array.isArray(initiatives) || !initiatives.length) {
      errors.push(`groups[${gi}].initiatives must be a non-empty array`);
      return;
    }
    initiatives.forEach((entry: unknown, ii) => {
      const init = uncheckedOrEmpty(entry);
      const key = init['key'];
      const at = `groups[${gi}].initiatives[${ii}]${isText(key) ? ` (${key})` : ''}`;
      ['key', 'name', 'owner', 'tableSummary', 'overview'].forEach((f) => {
        if (!isText(init[f])) errors.push(`${at}.${f} must be a non-empty string`);
      });
      if (seen.has(key)) errors.push(`${at}: duplicate key`);
      seen.add(key);
    });
  });
  return errors;
}

export function validateLiveData(live: unknown, curated: Curated): string[] {
  const byKey = isUnchecked(live) ? live['issues'] : undefined;
  if (!isUnchecked(byKey)) return ['"issues" must be an object keyed by Jira issue key'];
  const errors: string[] = [];
  curated.groups.forEach((g) =>
    g.initiatives.forEach((init) => {
      const dk = detailsKeyOf(init);
      const d = byKey[dk];
      if (!d) errors.push(`issues["${dk}"] is missing (${init.name})`);
      else {
        const detail = uncheckedOrEmpty(d);
        if (!isText(detail['status']))
          errors.push(`issues["${dk}"].status must be a non-empty string`);
        const statusUpdate = detail['statusUpdate'];
        if (statusUpdate !== null && typeof statusUpdate !== 'string')
          errors.push(`issues["${dk}"].statusUpdate must be a string or null`);
      }
      const ek = epicsKeyOf(init);
      const e = byKey[ek];
      const epics = uncheckedOrEmpty(e)['epics'];
      if (!e) {
        if (ek !== dk) errors.push(`issues["${ek}"] is missing (${init.name} epics)`);
      } else if (!Array.isArray(epics)) {
        errors.push(`issues["${ek}"].epics must be an array`);
      } else {
        epics.forEach((item: unknown, i) => {
          const epic = isUnchecked(item) ? item : null;
          if (!epic || !isText(epic['name']) || !isText(epic['status']))
            errors.push(`issues["${ek}"].epics[${i}] needs non-empty "name" and "status"`);
        });
      }
    })
  );
  return errors;
}

function liveIssue(live: LiveData, key: string): LiveIssue {
  const issue = live.issues[key];
  if (!issue) throw new Error(`issues["${key}"] is missing`);
  return issue;
}

export function buildGroups(curated: Curated, live: LiveData): Group[] {
  return curated.groups.map((g) => ({
    name: g.name,
    subtitle: g.subtitle,
    accentColor: g.accentColor,
    initiatives: g.initiatives.map((init) => {
      const details = liveIssue(live, detailsKeyOf(init));
      return {
        key: init.key,
        name: init.name,
        status: details.status ?? '',
        owner: init.owner,
        tableSummary: init.tableSummary,
        overview: init.overview,
        statusUpdate: details.statusUpdate ?? null,
        epics: liveIssue(live, epicsKeyOf(init)).epics ?? [],
      };
    }),
  }));
}

const GLOBAL_OVERVIEW_FONT = 10;
const GLOBAL_STATUS_FONT = 10;

type EpicLike = { name?: string | null } | null | undefined;

export function longestEpicName(epics: readonly EpicLike[] | null | undefined): string {
  if (!epics || !epics.length) return 'Epic';
  return epics.reduce<string>((longest, e) => {
    const name = (e && e.name) || '';
    return name.length > longest.length ? name : longest;
  }, '');
}

export function computeSectionEpicFont(group: {
  initiatives: readonly { epics: readonly EpicLike[] }[];
}): number {
  let minFont = 15;
  group.initiatives.forEach((init) => {
    const { rowH } = epicTableLayout(init.epics.length);
    const sampleName = longestEpicName(init.epics);
    const eFont = fitFontSize({
      text: sampleName,
      boxW: EPIC_NAME_W - CELL_PAD,
      availH: rowH - 2 * CELL_PAD_Y,
      minPt: 7,
      maxPt: 15,
    });
    if (eFont < minFont) minFont = eFont;
  });
  return minFont;
}

export function rowNeed(lines: number, fontPt: number): number {
  return +((lines * fontPt * 1.2) / 72 + 2 * CELL_PAD_Y).toFixed(3);
}

export function linesFor(text: Text, fontPt: number, widthIn: number): number {
  const cpl = Math.max(1, Math.floor((widthIn * 72) / (fontPt * 0.52)));
  return String(text || '')
    .split('\n')
    .reduce((n, para) => n + Math.max(1, Math.ceil(para.length / cpl)), 0);
}

export function epicTableLayout(count: number): { gap: number; rowH: number } {
  const gap = count > 14 ? 0.018 : count > 10 ? 0.03 : 0.05;
  const avail = BODY_H - EPIC_HEADER_H - gap * (count + 1);
  const rowH = Math.min(0.58, Math.max(0.24, avail / Math.max(1, count)));
  return { gap, rowH: +rowH.toFixed(3) };
}

const BORDER = { color: C.warmLight, pt: 3 };
const assetUrl = (assets: Assets | null | undefined, file: string): string | null =>
  (assets && assets[file]) || null;

function addAsset({
  slide,
  assets,
  file,
  box,
  bleed = false,
}: {
  slide: Slide;
  assets: Assets;
  file: string;
  box: Box;
  bleed?: boolean;
}): void {
  const url = assetUrl(assets, file);
  if (url) slide.image({ url, ...box, alt: file.replace(/\.png$/, ''), bleed });
}

function addChrome(slide: Slide, assets: Assets): void {
  slide.shape({ type: 'rect', x: 0, y: 0, w: SW, h: 0.18, fill: C.blue });
  addAsset({ slide, assets, file: 'workiva-logo-steel.png', box: LOGO_STD });
}

function buildCover(deck: Deck, assets: Assets): void {
  const slide = deck.addSlide({ label: 'Cover', background: C.warmLight });
  addAsset({
    slide,
    assets,
    file: 'cover_light_1.png',
    box: { x: -0.01, y: -0.01, w: 13.35, h: 7.52 },
    bleed: true,
  });
  addAsset({
    slide,
    assets,
    file: 'triangle-steel.png',
    box: { x: 0.4, y: 0.25, w: 0.29, h: 0.24 },
  });
  const CX = 0.82;
  const CLH = 1.0;
  const CLW = +(CLH * (1697 / 743)).toFixed(3);
  addAsset({
    slide,
    assets,
    file: 'workiva-logo-steel.png',
    box: { x: CX, y: 0.72, w: CLW, h: CLH },
  });
  slide.text('TPMO Initiative Report', {
    x: CX,
    y: 2.1,
    w: 7.5,
    h: 0.72,
    fontSize: 38,
    bold: true,
    color: C.steel,
    valign: 'middle',
  });
  slide.text('2026 Active Initiatives — Program Status Overview', {
    x: CX,
    y: 3.1,
    w: 8.5,
    h: 0.45,
    fontSize: 16,
    color: C.steel,
  });
  slide.text(coverMonthYear(), { x: CX, y: 4.0, w: 5.0, h: 0.35, fontSize: 12, color: C.steel });
}

function buildSection({
  deck,
  assets,
  title,
  subtitle,
  accentColor,
}: {
  deck: Deck;
  assets: Assets;
  title: string;
  subtitle: string;
  accentColor: string;
}): void {
  const slide = deck.addSlide({ label: `Section: ${title}`, background: accentColor });
  const isDark = ['0074E8', '8C4CBD', '333333', '232323'].includes(accentColor);
  addAsset({
    slide,
    assets,
    file: isDark ? 'triangle-white.png' : 'triangle-steel.png',
    box: {
      x: 0.4,
      y: 0.25,
      w: 0.29,
      h: 0.24,
    },
  });
  const sectionFiles: Record<string, string> = {
    '0074E8': 'section_blue.png',
    FBAD17: 'section_orange.png',
    '8C4CBD': 'section_purple.png',
    '66CC66': 'section_green.png',
  };
  addAsset({
    slide,
    assets,
    file: sectionFiles[accentColor] || 'section_blue.png',
    box: { x: -0.01, y: -0.01, w: 13.35, h: 7.52 },
    bleed: true,
  });
  const txt = textOn(accentColor);
  slide.text(title, {
    x: MX,
    y: 2.0,
    w: SW - MX * 2,
    h: 2.0,
    fontSize: 44,
    bold: true,
    color: txt,
    valign: 'middle',
  });
  if (subtitle)
    slide.text(subtitle, { x: MX, y: 4.1, w: SW - MX * 2, h: 0.5, fontSize: 18, color: txt });
  addAsset({
    slide,
    assets,
    file: isDark ? 'workiva-logo-white.png' : 'workiva-logo-steel.png',
    box: LOGO_STD,
  });
}

function buildGroupSummaryTable({
  deck,
  assets,
  warnings,
  title,
  initiatives,
  accentColor,
}: {
  deck: Deck;
  assets: Assets;
  warnings: string[];
  title: string;
  initiatives: Initiative[];
  accentColor: string;
}): void {
  const slide = deck.addSlide({ label: `Summary: ${title}`, background: C.warmLight });
  addChrome(slide, assets);
  slide.shape({
    type: 'rect',
    x: MX,
    y: MY + 0.06,
    w: 0.06,
    h: TITLE_H - 0.12,
    fill: accentColor,
  });
  slide.text(title, {
    x: MX + 0.16,
    y: MY,
    w: SW - MX * 2,
    h: TITLE_H,
    fontSize: 28,
    bold: true,
    color: C.steel,
  });

  const colW: [number, number, number, number] = [3.5, 5.5, 1.55, 1.85];
  const headerH = 0.42;
  const availH = SAFE_BOTTOM - CONTENT_Y - headerH;
  const base = Math.min(0.58, Math.max(0.44, availH / initiatives.length));
  const bodyFont = 10;
  const rowH = [headerH];
  const rows: TableCell[][] = [
    ['Initiative', 'Summary', 'Status', 'Owner'].map((text) => ({
      text,
      bold: true,
      color: textOn(accentColor),
      fill: accentColor,
      fontSize: 11,
    })),
  ];
  initiatives.forEach((init) => {
    const summary = init.tableSummary || trimWords(init.summary, 130);
    const pc = pillColor(init.status);
    const cells: [string, string, string, string] = [
      init.name,
      summary,
      init.status,
      init.owner || 'Unassigned',
    ];
    rows.push(
      cells.map((text, ci): TableCell =>
        ci === 2
          ? { text, bold: true, color: textOn(pc), fill: pc, align: 'center', fontSize: 8 }
          : { text, color: C.steel }
      )
    );
    const lines = Math.max(
      linesFor(cells[0], bodyFont, colW[0] - CELL_PAD),
      linesFor(cells[1], bodyFont, colW[1] - CELL_PAD),
      linesFor(cells[3], bodyFont, colW[3] - CELL_PAD)
    );
    rowH.push(Math.max(base, rowNeed(lines, bodyFont)));
  });
  const total = rowH.reduce((a, b) => a + b, 0);
  if (CONTENT_Y + total > SAFE_BOTTOM + 0.05) {
    warnings.push(`the summary table for ${title} runs past the bottom margin`);
  }
  slide.table({
    x: MX,
    y: CONTENT_Y,
    colW,
    rowH,
    rows,
    fontSize: bodyFont,
    color: C.steel,
    fill: C.paper,
    border: BORDER,
  });
}

type DetailInput = Initiative & { accentColor?: string; epicFontSize?: number };

function buildInitiativeDetail({
  deck,
  assets,
  warnings,
  name,
  key,
  status,
  owner,
  overview,
  statusUpdate,
  epics,
  accentColor,
  epicFontSize,
}: DetailInput & { deck: Deck; assets: Assets; warnings: string[] }): void {
  const slide = deck.addSlide({ label: `Detail: ${name}`, background: C.warmLight });
  addChrome(slide, assets);
  const ac = accentColor || C.blue;

  slide.shape({
    type: 'round',
    x: MX,
    y: HEADER_Y,
    w: SW - MX * 2,
    h: HEADER_H,
    fill: ac,
    radius: 0.12,
  });
  slide.text(name, {
    x: MX + 0.22,
    y: HEADER_Y,
    w: SW - MX - 3.9 - 0.1 - (MX + 0.22),
    h: HEADER_H,
    fontSize: 20,
    bold: true,
    color: textOn(ac),
    valign: 'middle',
  });
  const hpc = pillColor(status);
  const badge = { x: SW - MX - 2.6, y: HEADER_Y + 0.16, w: 1.9, h: 0.3 };
  slide.shape({ type: 'round', ...badge, fill: hpc, radius: 0.06 });
  slide.text(status, {
    ...badge,
    fontSize: 10,
    bold: true,
    color: textOn(hpc),
    align: 'center',
    valign: 'middle',
  });
  slide.text(`Owner: ${owner || 'Unassigned'}   |   ${key}`, {
    x: SW - MX - 3.9,
    y: HEADER_Y + 0.52,
    w: 3.7,
    h: 0.22,
    fontSize: 8.5,
    color: textOn(ac),
    align: 'right',
  });

  const gap = 0.12;
  const labelH = 0.28;

  const overviewText = clean(overview) || 'No overview available.';
  const statusText = clean(statusUpdate) || 'No Status Update in Jira.';
  const oRaw = calcTextHeight(overviewText, 12, LEFT_W - 0.36);
  const sRaw = calcTextHeight(statusText, 12, LEFT_W - 0.36);
  const totalLeft = BODY_H - gap;
  const ratio = oRaw / (oRaw + sRaw);
  let oCardH = Math.max(0.6, totalLeft * ratio);
  let sCardH = Math.max(0.6, totalLeft - oCardH);
  if (oCardH + sCardH + gap > BODY_H) {
    const scale = BODY_H / (oCardH + sCardH + gap);
    oCardH *= scale;
    sCardH *= scale;
  }

  const card = ({
    y,
    h,
    label,
    labelColor,
    text,
    font,
  }: {
    y: number;
    h: number;
    label: string;
    labelColor: string;
    text: string;
    font: number;
  }) => {
    slide.shape({ type: 'round', x: MX, y, w: LEFT_W, h, fill: C.paper, radius: 0.1 });
    slide.text(label, {
      x: MX + 0.18,
      y: y + 0.1,
      w: LEFT_W - 0.36,
      h: labelH,
      fontSize: 9,
      bold: true,
      color: labelColor,
    });
    slide.text(text, {
      x: MX + 0.18,
      y: y + 0.1 + labelH,
      w: LEFT_W - 0.36,
      h: h - labelH - 0.3,
      fontSize: font,
      color: C.steel,
      valign: 'top',
    });
  };
  card({
    y: BODY_Y,
    h: oCardH,
    label: 'OVERVIEW',
    labelColor: ac,
    text: overviewText,
    font: GLOBAL_OVERVIEW_FONT,
  });
  card({
    y: BODY_Y + oCardH + gap,
    h: sCardH,
    label: 'STATUS UPDATE',
    labelColor: C.blue,
    text: statusText,
    font: GLOBAL_STATUS_FONT,
  });

  const sortedEpics = [...epics].sort((a, b) => epicSortOrder(a.status) - epicSortOrder(b.status));
  const epicCount = epics.length;
  const epicFont = epicFontSize || 9;
  const header = { x: RIGHT_X, y: BODY_Y, w: RIGHT_W, h: EPIC_HEADER_H };
  slide.shape({ type: 'round', ...header, fill: C.orange, radius: 0.08 });
  slide.text(`EPICS  (${epicCount})`, {
    x: RIGHT_X + 0.14,
    y: BODY_Y,
    w: RIGHT_W - 0.28,
    h: EPIC_HEADER_H,
    fontSize: 11,
    bold: true,
    color: textOn(C.orange),
    valign: 'middle',
  });
  if (!epicCount) return;
  const { gap: epicGap, rowH } = epicTableLayout(epicCount);
  const rowHeights = sortedEpics.map((epic) =>
    Math.max(rowH, rowNeed(linesFor(epic.name, epicFont, EPIC_NAME_W - CELL_PAD), epicFont))
  );
  const tableY = BODY_Y + EPIC_HEADER_H + epicGap;
  if (tableY + rowHeights.reduce((a, b) => a + b, 0) > SAFE_BOTTOM + 0.05) {
    warnings.push(`the epics table for ${name} (${epicCount} epics) runs past the bottom margin`);
  }
  slide.table({
    x: RIGHT_X,
    y: tableY,
    colW: [EPIC_NAME_W, EPIC_PILL_W],
    rowH: rowHeights,
    rows: sortedEpics.map((epic): TableCell[] => {
      const pc = pillColor(epic.status);
      return [
        { text: epic.name, color: C.steel, fontSize: epicFont },
        {
          text: epic.status,
          bold: true,
          color: textOn(pc),
          fill: pc,
          align: 'center',
          fontSize: 7.5,
        },
      ];
    }),
    fontSize: epicFont,
    color: C.steel,
    fill: C.paper,
    border: BORDER,
  });
}

export function validateAssets(assets: unknown): string[] {
  if (!assets || typeof assets !== 'object' || Array.isArray(assets)) {
    return ['assets must be a JSON object of { "<file name>": "<https URL>" }'];
  }
  const errors: string[] = [];
  Object.entries(assets).forEach(([file, url]: [string, unknown]) => {
    if (!ASSET_FILES.includes(file)) {
      errors.push(`assets["${file}"] is not a known image (use: ${ASSET_FILES.join(', ')})`);
    }
    if (typeof url !== 'string' || !/^https:\/\/\S+$/.test(url)) {
      errors.push(`assets["${file}"] must be a public https URL`);
    }
  });
  return errors;
}

export function deckTitle(): string {
  return `TPMO Initiative Report (${coverMonthYear()})`;
}

export function buildDeck(
  groups: Group[],
  assets: Assets = {}
): { deck: Deck; warnings: string[] } {
  const deck = createDeck({ authorWidth: SW, fontFamily: FONT, idPrefix: 'report' });
  const warnings: string[] = [];
  buildCover(deck, assets);
  groups.forEach((g) =>
    buildGroupSummaryTable({
      deck,
      assets,
      warnings,
      title: `${g.name} — ${g.subtitle}`,
      initiatives: g.initiatives,
      accentColor: g.accentColor,
    })
  );
  groups.forEach((g) => {
    const epicFontSize = computeSectionEpicFont(g);
    buildSection({ deck, assets, title: g.name, subtitle: g.subtitle, accentColor: g.accentColor });
    g.initiatives.forEach((init) =>
      buildInitiativeDetail({
        deck,
        assets,
        warnings,
        ...init,
        accentColor: g.accentColor,
        epicFontSize,
      })
    );
  });
  return { deck, warnings };
}

// Batches can be sent in any order (for example by several sub-agents at once), and Slides adds
// each new slide at the end. order.json then puts the slides in plan order: moving the slide for
// position i to index i, one at a time, is valid whatever order they arrived in.
export const ORDER_FILE = 'order.json';

export function orderRequests(
  slideIds: string[]
): { updateSlidesPosition: { slideObjectIds: string[]; insertionIndex: number } }[] {
  return slideIds.map((id, i) => ({
    updateSlidesPosition: { slideObjectIds: [id], insertionIndex: i },
  }));
}

export function writeBatches({
  groups,
  outDir,
  assets = {},
}: {
  groups: Group[];
  outDir: string;
  assets?: Assets;
}): Plan & { warnings: string[]; order: string } {
  const { deck, warnings: layoutWarnings } = buildDeck(groups, assets);
  const lint = deck.lint();
  if (lint.errors.length) {
    throw Object.assign(new Error('the builder produced an invalid deck'), { errors: lint.errors });
  }
  const warnings = [...layoutWarnings, ...lint.warnings];
  deck.slides.forEach((slide) => {
    slide.requests = compactRequests(slide.requests);
  });
  const plan = deck.writeBatches(outDir, {
    title: deckTitle(),
    extra: { warnings, order: ORDER_FILE },
  });
  writeFileSync(
    join(outDir, ORDER_FILE),
    `${JSON.stringify(orderRequests(deck.slides.map((slide) => slide.id)))}\n`
  );
  return plan;
}

export function parseArgs(argv: string[]): ParsedArgs {
  const value = (flag: string): string | null => {
    const i = argv.indexOf(flag);
    if (i === -1) return null;
    const next = argv[i + 1];
    if (!next || next.startsWith('--')) {
      throw new Error(`${flag} needs a value. ${USAGE}`);
    }
    return next;
  };
  const dataPath = value('--data');
  const outDir = value('--out-dir');
  const assetsPath = value('--assets');
  if (!dataPath) {
    throw new Error(
      `missing --data <file>. ${USAGE}\n` +
        'The builder reads live Jira data from a JSON file; see references/live_data_format.md for the shape.'
    );
  }
  if (!outDir) throw new Error(`missing --out-dir <dir>. ${USAGE}`);
  return { dataPath, outDir, assetsPath };
}

function assertCurated(curated: unknown): asserts curated is Curated {
  const errors = validateCurated(curated);
  if (errors.length)
    throw new Error(`assets/initiatives.json is invalid:\n  ${errors.join('\n  ')}`);
}

function assertLiveData(
  live: unknown,
  curated: Curated,
  dataPath: string
): asserts live is LiveData {
  const errors = validateLiveData(live, curated);
  if (errors.length)
    throw new Error(
      `live data ${dataPath} is invalid (see references/live_data_format.md):\n  ${errors.join('\n  ')}`
    );
}

function assertAssets(assets: unknown, assetsPath: string): asserts assets is Assets {
  const errors = validateAssets(assets);
  if (errors.length)
    throw new Error(`assets file ${assetsPath} is invalid:\n  ${errors.join('\n  ')}`);
}

function loadGroups(dataPath: string): Group[] {
  const curated = readJson(CURATED_PATH, 'curated data');
  assertCurated(curated);
  const live = readJson(dataPath, 'live data');
  assertLiveData(live, curated, dataPath);
  return buildGroups(curated, live);
}

function loadAssets(assetsPath: string | null): Assets {
  if (!assetsPath) return {};
  const assets = readJson(assetsPath, 'assets file');
  assertAssets(assets, assetsPath);
  return assets;
}

function main(): void {
  let result;
  try {
    const args = parseArgs(process.argv.slice(2));
    const groups = loadGroups(args.dataPath);
    const assets = loadAssets(args.assetsPath);
    groups.forEach((g) =>
      g.initiatives.forEach((init) => {
        if (!clean(init.statusUpdate))
          console.warn(
            `slides_requests: warning — ${init.key} has no Status Update in the live data`
          );
      })
    );
    if (!args.assetsPath) {
      console.warn('slides_requests: warning — no --assets file, so the deck has no logos or art');
    }
    result = writeBatches({ groups, outDir: args.outDir, assets });
  } catch (err) {
    const extra = isUnchecked(err) ? err['errors'] : undefined;
    console.error(
      `slides_requests: ${[errorMessage(err), ...(Array.isArray(extra) ? extra : [])].join('\n  ')}`
    );
    process.exitCode = 1;
    return;
  }
  result.warnings.forEach((w) => console.warn(`slides_requests: warning — ${w}`));
  process.stdout.write(`wrote ${result.slideCount} batch files, plan.json and order.json\n`);
  result.slides.forEach((s) =>
    process.stdout.write(
      `  ${s.n}. ${s.label}  (${s.batch}, ${s.requests} requests, ${s.bytes} bytes)\n`
    )
  );
}

if (import.meta.main) main();
