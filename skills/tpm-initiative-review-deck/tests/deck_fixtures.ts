import assert from 'node:assert/strict';
import * as childProcess from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { defined } from '../../../scripts/assert-defined.ts';
import { isArrayOf, isRecord, isString, readJson } from '../../../scripts/test-json.ts';
import { mergeInputs } from '../scripts/merge_inputs.ts';
import type { Capability, HeadsUp, ReviewData } from '../scripts/review_model.ts';
import type {
  CellLocation,
  Deck,
  Plan,
  RgbColor,
  Slide,
  SlidesRequest,
} from '../scripts/slides_api.ts';
import { buildDeck } from '../scripts/slides_requests.ts';
import { assertReviewData } from '../scripts/validate.ts';

export const isSlidesRequests = (value: unknown): value is SlidesRequest[] =>
  isArrayOf(isRecord)(value);
export const isPlan = (value: unknown): value is Plan =>
  isRecord(value) &&
  typeof value['slideCount'] === 'number' &&
  isArrayOf(isRecord)(value['slides']);
export const isHeadsUp = (value: unknown): value is HeadsUp =>
  isRecord(value) && isString(value['l1_key']) && typeof value['enrolled'] === 'boolean';

export const FIXTURES = path.join(import.meta.dirname, 'fixtures');
export const SCRIPT = path.join(import.meta.dirname, '../scripts/slides_requests.ts');
const EXTRACT = path.join(import.meta.dirname, '../scripts/extract_jira.ts');
export const PRIOR = path.join(import.meta.dirname, '../scripts/prior_review.ts');
export const PALETTE = new Set([
  'FCF4E8',
  'EEEEEE',
  'FFF1BF',
  'FFFFFF',
  '333333',
  '0074E8',
  '8C4CBD',
  '66CC66',
  'FBAD17',
  'C0392B',
  '1F7A3D',
]);

export type Data = ReviewData;
export type Patch = (d: Data) => Data | void;

export function mergeReview(args: Parameters<typeof mergeInputs>[0]): Data {
  const data = mergeInputs(args);
  assertReviewData(data, (errors) => assert.fail(errors.join('\n')));
  return data;
}

/** Test data that breaks the schema on purpose. */
export const invalid = <T>(value: unknown): T => value as T;

/** A capability with only the fields a test sets; the rest are null. */
export const cap = (fields: Partial<Capability> & { key: string }): Capability => ({
  name: '',
  status: 'In Progress',
  rag: null,
  em: null,
  roles: null,
  co: null,
  eap: null,
  ga: null,
  update: null,
  status_update: null,
  ...fields,
});

/** The authored fixture, with the fields the tests rewrite. */
interface AuthoredFile {
  initiative: { subtitle: string; [key: string]: unknown };
  themes: { heads_up?: string[]; [key: string]: unknown }[];
  why: Record<string, { heads_up?: string[]; [key: string]: unknown }>;
  [key: string]: unknown;
}

interface ExtractFile {
  initiative: { key: string; title: string; rag: string | null };
  [key: string]: unknown;
}

const isAuthoredFile = (value: unknown): value is AuthoredFile =>
  isRecord(value) &&
  isRecord(value['initiative']) &&
  isArrayOf(isRecord)(value['themes']) &&
  isRecord(value['why']);

const isExtractFile = (value: unknown): value is ExtractFile =>
  isRecord(value) && isRecord(value['initiative']);

export function authored(): AuthoredFile {
  return readJson(path.join(FIXTURES, 'authored.json'), isAuthoredFile, 'authored.json');
}

export function extract(): { dir: string; out: string; data: ExtractFile } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'review-'));
  const out = path.join(dir, 'extract.json');
  const run = childProcess.spawnSync(
    process.execPath,
    [
      EXTRACT,
      '--initiative-key',
      'TPMO-9001',
      '--generated',
      '2026-11-03',
      '--out',
      out,
      path.join(FIXTURES, 'jira_initiative.json'),
      path.join(FIXTURES, 'jira_epics.json'),
    ],
    { encoding: 'utf8' }
  );
  assert.equal(run.status, 0, run.stderr);
  return { dir, out, data: readJson(out, isExtractFile, 'extract.json') };
}

export function merged(patch?: Patch): Data {
  const { data } = extract();
  const base = mergeReview({ extract: data, authored: authored() });
  return patch ? patch(base) || base : base;
}

export const hexOf = (c: RgbColor) =>
  [c.red, c.green, c.blue]
    .map((v) =>
      Math.round((v || 0) * 255)
        .toString(16)
        .padStart(2, '0')
    )
    .join('')
    .toUpperCase();

const textKey = (req: { objectId: string; cellLocation?: CellLocation }) =>
  req.cellLocation
    ? `${req.objectId}:${req.cellLocation.rowIndex}:${req.cellLocation.columnIndex}`
    : req.objectId;

export interface ReadSlide {
  text: string;
  italic: string[];
  colors: Set<string>;
  boxes: { kind: string; bottom: number }[];
}

function readSlide(deck: Deck, slide: Slide): ReadSlide {
  const text = new Map<string, string>();
  const italic: string[] = [];
  const colors = new Set<string>();
  const walk = (value: unknown): void => {
    if (Array.isArray(value)) return value.forEach(walk);
    if (!value || typeof value !== 'object') return;
    if ('red' in value || 'green' in value || 'blue' in value) colors.add(hexOf(value as RgbColor));
    Object.values(value).forEach(walk);
  };
  slide.requests.forEach((req) => {
    walk(req);
    if (req.insertText) text.set(textKey(req.insertText), req.insertText.text);
  });
  slide.requests.forEach((req) => {
    const u = req.updateTextStyle;
    if (!u || !u.style.italic) return;
    const full = text.get(textKey(u)) || '';
    const r = defined(u.textRange);
    italic.push(r.type === 'ALL' ? full : full.slice(r.startIndex, r.endIndex));
  });
  const inch = (emu: number) => emu / (914400 * deck.ptScale);
  return {
    text: [...text.values()].join('\n'),
    italic,
    colors,
    boxes: slide.elements.map((el) => ({ kind: el.kind, bottom: inch(el.y + el.h) })),
  };
}

export function build(data: Data) {
  const { deck, slideTitles } = buildDeck(data);
  return { deck, slideTitles, slides: deck.slides.map((s) => readSlide(deck, s)) };
}

export function buildFiles() {
  const { dir, out } = extract();
  const authoredPath = path.join(dir, 'authored.json');
  fs.writeFileSync(authoredPath, JSON.stringify(authored()));
  return { dir, out, authoredPath, outDir: path.join(dir, 'slides') };
}

export const BASE = 'https://jira.example.com';
