#!/usr/bin/env node
/**
 * Read the "next 2 weeks" focus rows out of a previous review deck.
 *
 *   prior_review.ts PRESENTATION.json
 *
 * PRESENTATION.json is the Google Slides MCP `read_presentation` result for the previous review,
 * requested with `fields` of `slides.objectId`,
 * `slides.pageElements.shape.text.textElements.textRun.content` and
 * `slides.pageElements.table.tableRows.tableCells.text.textElements.textRun.content`. The leads
 * edited that slide, so its rows are what they committed to, not what the skill drafted.
 * Prints {"rows": [{"type", "when", "focus", "who", "carried"}]}, where `carried` counts how many
 * reviews the row has been carried over (0 when the row is new).
 *
 * Exit codes: 2 bad input, 4 the focus slide or its table was not found.
 */
import {
  Failure,
  asText,
  errorText,
  get,
  isDict,
  item,
  list,
  orDict,
  orList,
  pyJson,
  readJson,
  runMain,
  truthy,
} from './cli.ts';

const HEADING = /where will your focus be in the next 2 weeks|focus for the next 2 weeks/i;
const CARRIED = /\s*\[Carried over(?: (\d+)x)?\]\s*/i;
const CARRIED_ALL = /\s*\[Carried over(?: (\d+)x)?\]\s*/gi;
const EXIT_NOT_FOUND = 4;
const COL_TYPE = 0;
const COL_WHEN = 1;
const COL_FOCUS = 2;
const COL_WHO = 3;
const MIN_ROW_CELLS = COL_WHO + 1;

export interface FocusRow {
  type: string;
  when: string;
  focus: string;
  who: string;
  carried: number;
}

function runsText(textBlock: unknown): string {
  const joined = list(orList(get({ obj: orDict(textBlock), key: 'textElements' })))
    .map((e) =>
      asText(
        get({ obj: orDict(get({ obj: e, key: 'textRun' })), key: 'content', fallback: '' }),
        'join'
      )
    )
    .join('');
  return joined.split(/\s+/).filter(Boolean).join(' ');
}

function slideText(slide: unknown): string {
  return list(orList(get({ obj: slide, key: 'pageElements' })))
    .map((element) =>
      runsText(get({ obj: orDict(get({ obj: element, key: 'shape' })), key: 'text' }))
    )
    .join(' ');
}

function tableRows(slide: unknown): string[][] {
  for (const element of list(orList(get({ obj: slide, key: 'pageElements' })))) {
    const table = get({ obj: element, key: 'table' });
    if (!truthy(table)) continue;
    const rows = list(orList(get({ obj: table, key: 'tableRows' }))).map((row) =>
      list(orList(get({ obj: row, key: 'tableCells' }))).map((cell) =>
        runsText(get({ obj: cell, key: 'text' }))
      )
    );
    const [first] = rows;
    if (first && first[0] === 'Type' && first[1] === 'When' && first.length >= 2) return rows;
  }
  return [];
}

export function focusRows(presentation: unknown): FocusRow[] {
  const root = isDict(presentation)
    ? get({ obj: presentation, key: 'content', fallback: presentation })
    : null;
  if (!isDict(root) || !Array.isArray(get({ obj: root, key: 'slides' }))) {
    throw new Failure(2, 'input is not a read_presentation result with a slides list');
  }
  for (const slide of list(item(root, 'slides'))) {
    if (!HEADING.test(slideText(slide))) continue;
    const rows = tableRows(slide);
    if (!rows.length) continue;
    const out: FocusRow[] = [];
    for (const cells of rows.slice(1)) {
      if (cells.length < MIN_ROW_CELLS || !(cells[COL_FOCUS] ?? '').trim()) continue;
      const focus = cells[COL_FOCUS] ?? '';
      const m = focus.match(CARRIED);
      const carried = m ? (m[1] ? Number(m[1]) : 1) : 0;
      out.push({
        type: (cells[COL_TYPE] ?? '').trim(),
        when: (cells[COL_WHEN] ?? '').trim(),
        focus: focus.replace(CARRIED_ALL, ' ').trim(),
        who: (cells[COL_WHO] ?? '').trim(),
        carried,
      });
    }
    return out;
  }
  throw new Failure(
    EXIT_NOT_FOUND,
    "no slide titled 'Focus for the next 2 weeks' (or the older 'Where will your focus be in the next 2 weeks?') with a table was found"
  );
}

export function main(argv: string[]): number {
  return runMain('prior_review', null, () => {
    if (argv.length !== 1) throw new Failure(2, 'usage: prior_review.ts PRESENTATION.json');
    const path = argv[0] ?? '';
    let presentation: unknown;
    try {
      presentation = readJson(path);
    } catch (err) {
      throw new Failure(2, `cannot read ${path}: ${errorText(err)}`);
    }
    process.stdout.write(`${pyJson({ rows: focusRows(presentation) })}\n`);
    return 0;
  });
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2));
