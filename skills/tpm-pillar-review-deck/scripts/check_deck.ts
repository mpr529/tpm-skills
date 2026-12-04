#!/usr/bin/env node
/**
 * Check a filled Pillar Review deck for template text the build should have replaced.
 *
 *   check_deck.ts --deck deck.json
 *
 * deck.json is the `read_presentation` result the speaker-notes step already saves (the fields in
 * slides_flow.md, saved unchanged; a `content` wrapper is fine). This flags, by slide and element:
 *
 * - a `{{TOKEN}}` left anywhere, speaker notes included;
 * - bracketed template text, such as `[L2 capability]` or `[Row]`, on a slide this skill writes.
 *
 * Not flagged: the key topic prompts the builder writes on purpose (a field the sources did not
 * support keeps its prompt for the TPM; they are counted per slide instead), today's actions
 * table (`s11_pg`, left for the meeting), and slides the TPM added. Bracketed text in speaker
 * notes is the TPM's, so only tokens are checked there.
 *
 * Exit codes: 0 nothing left over, 2 bad input, 3 leftovers found.
 */
import { readFileSync } from 'node:fs';

import { KT_PLACEHOLDERS, TEMPLATE_PAGES } from './build_requests.ts';

const USAGE = 'usage: node scripts/check_deck.ts --deck <read_presentation result>';
const EXIT_INPUT = 2;
const EXIT_LEFTOVERS = 3;
const SHOW_MAX = 60;
const SHOW_CUT = SHOW_MAX - '...'.length;
const TOKEN = /\{\{[A-Za-z0-9_]+\}\}/g;
const BRACKET = /\[[^[\]\n]{1,80}\]/g;
const LEFT_FOR_MEETING = new Set(['s11_pg']);
/** Copies the builder makes: the board, key efforts and asks slides, and one slide per L1. */
const BUILT_COPY = /^(?:bd|sl|ak)_pg$|^l1_\d+_pg$/;
const KT_PROMPT = /^\[Key topic \d+\]$/;

type Dict = Record<string, unknown>;
const isDict = (v: unknown): v is Dict => !!v && typeof v === 'object' && !Array.isArray(v);
const asList = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** The builder's own key topic prompts, which stay until the TPM writes the field. */
export const PROMPTS: ReadonlySet<string> = new Set(Object.values(KT_PLACEHOLDERS));

export interface Finding {
  slide: string;
  where: string;
  kind: 'token' | 'placeholder';
  text: string;
}

export interface Result {
  slides: number;
  findings: Finding[];
  /** Key topic prompts still showing, by slide id. */
  prompts: Map<string, number>;
}

function textOf(text: unknown): string {
  return asList(isDict(text) ? text['textElements'] : null)
    .map((el) => {
      if (!isDict(el)) return '';
      const run = el['textRun'] ?? el['autoText'];
      return isDict(run) ? String(run['content'] ?? '') : '';
    })
    .join('');
}

/** Every text on a page: shapes and table cells, inside groups too, with where each sits. */
function textsOf(elements: unknown[]): [string, string][] {
  const out: [string, string][] = [];
  for (const el of elements) {
    if (!isDict(el)) continue;
    const id = String(el['objectId'] ?? '');
    const shape = el['shape'];
    if (isDict(shape) && shape['text']) out.push([id, textOf(shape['text'])]);
    const table = el['table'];
    if (isDict(table)) {
      asList(table['tableRows']).forEach((row, r) => {
        asList(isDict(row) ? row['tableCells'] : null).forEach((cell, i) => {
          if (!isDict(cell) || !cell['text']) return;
          const loc = cell['location'];
          const c = isDict(loc) ? Number(loc['columnIndex'] ?? i) : i;
          out.push([`${id} cell ${r},${c}`, textOf(cell['text'])]);
        });
      });
    }
    const group = el['elementGroup'];
    if (isDict(group)) out.push(...textsOf(asList(group['children'])));
  }
  return out;
}

/** The deck's slides: the result itself, or under a `content` wrapper or MCP text block. */
export function slidesOf(value: unknown): unknown[] | null {
  if (typeof value === 'string') {
    try {
      return slidesOf(JSON.parse(value));
    } catch {
      return null;
    }
  }
  if (Array.isArray(value)) {
    for (const v of value) {
      const found = slidesOf(v);
      if (found) return found;
    }
    return null;
  }
  if (!isDict(value)) return null;
  if (Array.isArray(value['slides'])) return value['slides'];
  for (const key of ['content', 'text', 'result']) {
    if (key in value) {
      const found = slidesOf(value[key]);
      if (found) return found;
    }
  }
  return null;
}

const skillPage = (id: string): boolean => TEMPLATE_PAGES.includes(id) || BUILT_COPY.test(id);
const isPrompt = (s: string): boolean => PROMPTS.has(s) || KT_PROMPT.test(s);

export function checkDeck(slides: unknown[]): Result {
  const result: Result = { slides: slides.length, findings: [], prompts: new Map() };
  for (const slide of slides) {
    if (!isDict(slide)) continue;
    const id = String(slide['objectId'] ?? '');
    const onPage = textsOf(asList(slide['pageElements']));
    const props = slide['slideProperties'];
    const notesPage = isDict(props) ? props['notesPage'] : null;
    const inNotes = textsOf(asList(isDict(notesPage) ? notesPage['pageElements'] : null));
    for (const [where, text] of [...onPage, ...inNotes]) {
      for (const m of text.matchAll(TOKEN)) {
        result.findings.push({ slide: id, where, kind: 'token', text: m[0] });
      }
    }
    if (!skillPage(id) || LEFT_FOR_MEETING.has(id)) continue;
    for (const [where, text] of onPage) {
      for (const m of text.matchAll(BRACKET)) {
        if (isPrompt(m[0])) result.prompts.set(id, (result.prompts.get(id) ?? 0) + 1);
        else result.findings.push({ slide: id, where, kind: 'placeholder', text: m[0] });
      }
    }
  }
  return result;
}

const show = (s: string): string =>
  JSON.stringify(s.length > SHOW_MAX ? `${s.slice(0, SHOW_CUT)}...` : s);

export function report(result: Result): string[] {
  const lines = result.findings.map(
    (f) =>
      `check_deck: ${f.slide} ${f.where}: ${f.kind === 'token' ? 'leftover token' : 'template placeholder'} ${show(f.text)}`
  );
  for (const [slide, n] of result.prompts) {
    lines.push(`check_deck: ${slide}: ${n} key topic prompt(s) left for the TPM`);
  }
  lines.push(
    result.findings.length
      ? `check_deck: ${result.findings.length} leftover(s) in ${result.slides} slides`
      : `check_deck: ok: ${result.slides} slides, no leftover tokens or template placeholders`
  );
  return lines;
}

export function main(argv: string[]): number {
  let deckFile = '';
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--deck') deckFile = argv[++i] ?? '';
    else if (argv[i] === '--help' || argv[i] === '-h') {
      process.stdout.write(`${USAGE}\n`);
      return 0;
    } else {
      console.error(`check_deck: unknown argument ${argv[i]}\n${USAGE}`);
      return EXIT_INPUT;
    }
  }
  if (!deckFile) {
    console.error(USAGE);
    return EXIT_INPUT;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(deckFile, 'utf8'));
  } catch (e) {
    console.error(
      `check_deck: cannot read ${deckFile}: ${e instanceof Error ? e.message : String(e)}`
    );
    return EXIT_INPUT;
  }
  const slides = slidesOf(parsed);
  if (!slides) {
    console.error(`check_deck: ${deckFile} holds no slides; save the read_presentation result`);
    return EXIT_INPUT;
  }
  const result = checkDeck(slides);
  process.stdout.write(`${report(result).join('\n')}\n`);
  return result.findings.length ? EXIT_LEFTOVERS : 0;
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2));
