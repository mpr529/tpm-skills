#!/usr/bin/env node
/**
 * Check that a slide in Google Slides is exactly what its batch file asked for.
 *
 *   verify_slide.ts --batch batch-NN.json --page PAGE.json
 *
 * PAGE.json is the Google Slides MCP `read_slide_page` result for that slide, saved unchanged (the
 * tool result file, or the inline result written as is). The batch was sent by hand, so a copy
 * mistake would otherwise show only if someone spots it on the thumbnail. This compares:
 *
 * - the slide id with the batch's createSlide id;
 * - the page elements with the batch's createShape, createTable and createImage ids: none
 *   missing, none extra (an extra one means a batch or a request was sent twice);
 * - the text of every shape and table cell the batch wrote, character for character;
 * - the fonts on the page with the fonts the batch set.
 *
 * Prints one `verify_slide: <slide id> ok: ...` line, or one `verify_slide: <slide id>: ...` line per
 * problem. Geometry and colors are not compared; the thumbnail check covers them.
 *
 * Exit codes: 0 the slide matches, 2 bad input, 3 the slide differs from the batch.
 */
import { readFileSync } from 'node:fs';

const USAGE =
  'usage: node scripts/verify_slide.ts --batch <batch-NN.json> --page <read_slide_page result>';
const EXIT_INPUT = 2;
const EXIT_DIFFERS = 3;
const SHOW_MAX = 80;
const SHOW_CUT = SHOW_MAX - 3;

type Dict = Record<string, unknown>;
const isDict = (v: unknown): v is Dict => !!v && typeof v === 'object' && !Array.isArray(v);
const asList = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

interface Expected {
  slideId: string;
  elements: Set<string>;
  texts: Map<string, string>;
  fonts: Set<string>;
}

export function expectedFrom(requests: unknown[]): Expected {
  const out: Expected = { slideId: '', elements: new Set(), texts: new Map(), fonts: new Set() };
  for (const request of requests) {
    if (!isDict(request)) continue;
    const [name, body] = Object.entries(request)[0] ?? [];
    if (!isDict(body)) continue;
    if (name === 'createSlide') out.slideId = String(body['objectId']);
    else if (name === 'createShape' || name === 'createTable' || name === 'createImage') {
      out.elements.add(String(body['objectId']));
    } else if (name === 'insertText') {
      // Slides inserts at insertionIndex, which defaults to 0 (the start of the text).
      const key = textKey(String(body['objectId']), body['cellLocation']);
      const before = out.texts.get(key) ?? '';
      const at = Math.min(Math.max(Number(body['insertionIndex'] ?? 0) || 0, 0), before.length);
      out.texts.set(key, before.slice(0, at) + String(body['text'] ?? '') + before.slice(at));
    } else if (name === 'updateTextStyle') {
      const style = body['style'];
      if (isDict(style) && typeof style['fontFamily'] === 'string')
        out.fonts.add(style['fontFamily']);
    }
  }
  return out;
}

function textKey(objectId: string, cell: unknown): string {
  return isDict(cell)
    ? `${objectId} cell ${String(cell['rowIndex'])},${String(cell['columnIndex'])}`
    : objectId;
}

interface Actual {
  slideId: string;
  elements: string[];
  texts: Map<string, string>;
  fonts: Set<string>;
}

function runsOf(text: unknown, fonts: Set<string>): string {
  let out = '';
  for (const el of asList(isDict(text) ? text['textElements'] : null)) {
    if (!isDict(el)) continue;
    const run = el['textRun'] ?? el['autoText'];
    if (!isDict(run)) continue;
    out += String(run['content'] ?? '');
    const style = run['style'];
    if (
      isDict(style) &&
      typeof style['fontFamily'] === 'string' &&
      String(run['content'] ?? '').trim()
    ) {
      fonts.add(style['fontFamily']);
    }
  }
  // Slides ends every text with a paragraph mark the batch never inserted.
  return out.endsWith('\n') ? out.slice(0, -1) : out;
}

function collect(elements: unknown[], into: Actual): void {
  for (const el of elements) {
    if (!isDict(el)) continue;
    const id = String(el['objectId'] ?? '');
    into.elements.push(id);
    const shape = el['shape'];
    if (isDict(shape) && shape['text']) into.texts.set(id, runsOf(shape['text'], into.fonts));
    const table = el['table'];
    if (isDict(table)) {
      asList(table['tableRows']).forEach((row, r) => {
        asList(isDict(row) ? row['tableCells'] : null).forEach((cell, c) => {
          if (isDict(cell) && cell['text']) {
            into.texts.set(
              textKey(id, { rowIndex: r, columnIndex: c }),
              runsOf(cell['text'], into.fonts)
            );
          }
        });
      });
    }
    const group = el['elementGroup'];
    if (isDict(group)) collect(asList(group['children']), into);
  }
}

// The saved tool result may be the page itself, an object holding it, or MCP text blocks whose
// text is the page JSON. Find the page with the wanted id, else the first page found.
export function findPage(value: unknown, slideId: string): Dict | null {
  const pages: Dict[] = [];
  const walk = (v: unknown): void => {
    if (typeof v === 'string') {
      const s = v.trim();
      if (s.startsWith('{') || s.startsWith('[')) {
        try {
          walk(JSON.parse(s));
        } catch {
          // not JSON text
        }
      }
      return;
    }
    if (Array.isArray(v)) return v.forEach(walk);
    if (!isDict(v)) return;
    if (Array.isArray(v['pageElements'])) pages.push(v);
    Object.values(v).forEach(walk);
  };
  walk(value);
  return pages.find((p) => p['objectId'] === slideId) ?? pages[0] ?? null;
}

export function actualFrom(page: Dict): Actual {
  const out: Actual = {
    slideId: String(page['objectId'] ?? ''),
    elements: [],
    texts: new Map(),
    fonts: new Set(),
  };
  collect(asList(page['pageElements']), out);
  return out;
}

const show = (s: string): string =>
  JSON.stringify(s.length > SHOW_MAX ? `${s.slice(0, SHOW_CUT)}...` : s);

export function compare(want: Expected, got: Actual): string[] {
  const problems: string[] = [];
  if (got.slideId !== want.slideId)
    problems.push(`page is ${got.slideId || 'unnamed'}, batch creates ${want.slideId}`);
  const seen = new Map<string, number>();
  got.elements.forEach((id) => seen.set(id, (seen.get(id) ?? 0) + 1));
  for (const id of want.elements) if (!seen.has(id)) problems.push(`missing element ${id}`);
  for (const [id, n] of seen) {
    if (!want.elements.has(id)) problems.push(`extra element ${id} (not in the batch)`);
    else if (n > 1) problems.push(`element ${id} appears ${n} times`);
  }
  for (const [key, text] of want.texts) {
    const actual = got.texts.get(key);
    if (actual === undefined) problems.push(`no text in ${key}; batch inserts ${show(text)}`);
    else if (actual !== text) {
      let i = 0;
      while (i < text.length && text[i] === actual[i]) i++;
      problems.push(
        `text in ${key} differs at character ${i}: page has ${show(actual.slice(i))}, batch has ${show(text.slice(i))}`
      );
    }
  }
  for (const [key, text] of got.texts) {
    if (!want.texts.has(key) && text.trim())
      problems.push(`text in ${key} that the batch never inserted: ${show(text)}`);
  }
  const strayFonts = [...got.fonts].filter((f) => !want.fonts.has(f));
  if (strayFonts.length)
    problems.push(`fonts not set by the batch: ${strayFonts.sort().join(', ')}`);
  return problems;
}

function readJson(path: string, what: string): unknown {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as unknown;
  } catch (e) {
    throw new InputError(
      `cannot read ${what} ${path}: ${e instanceof Error ? e.message : String(e)}`
    );
  }
}

class InputError extends Error {}

export function main(argv: string[]): number {
  let batch = '';
  let pageFile = '';
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--batch') batch = argv[++i] ?? '';
    else if (argv[i] === '--page') pageFile = argv[++i] ?? '';
    else if (argv[i] === '--help' || argv[i] === '-h') {
      console.log(USAGE);
      return 0;
    } else {
      console.error(`verify_slide: unknown argument ${argv[i]}\n${USAGE}`);
      return EXIT_INPUT;
    }
  }
  if (!batch || !pageFile) {
    console.error(USAGE);
    return EXIT_INPUT;
  }
  try {
    const requests = readJson(batch, 'batch');
    if (!Array.isArray(requests))
      throw new InputError(`${batch} is not a batch file (a JSON array of requests)`);
    const want = expectedFrom(requests);
    if (!want.slideId) throw new InputError(`${batch} has no createSlide request`);
    const page = findPage(readJson(pageFile, 'page'), want.slideId);
    if (!page) throw new InputError(`${pageFile} holds no slide page (no pageElements)`);
    const got = actualFrom(page);
    const problems = compare(want, got);
    if (problems.length) {
      problems.forEach((p) => console.log(`verify_slide: ${want.slideId}: ${p}`));
      return EXIT_DIFFERS;
    }
    console.log(
      `verify_slide: ${want.slideId} ok: ${want.elements.size} elements, ${want.texts.size} texts match, fonts ${[...got.fonts].sort().join(', ') || 'none'}`
    );
    return 0;
  } catch (e) {
    if (e instanceof InputError) {
      console.error(`verify_slide: ${e.message}`);
      return EXIT_INPUT;
    }
    throw e;
  }
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2));
