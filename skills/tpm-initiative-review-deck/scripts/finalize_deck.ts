#!/usr/bin/env node
/**
 * Clean up a review deck once its leads are done and say what was uncertain.
 *
 * The input, the cleanup requests, the report and the exit codes are described in HELP.
 */
import {
  type Dict,
  Failure,
  PyFloat,
  type ParserSpec,
  asText,
  errorText,
  argFlag,
  assertHasGet,
  get,
  hashable,
  isDict,
  item,
  list,
  orDict,
  parseArgs,
  pyLen,
  pySlice,
  pyStr,
  readJson,
  runMain,
  argText,
  truthy,
  writeJsonFile,
} from './cli.ts';

const RGB_MAX = 255;
const TODO_GREEN = 0xf1;
const TODO_BLUE = 0xbf;
const TODO_RGB = [1.0, TODO_GREEN / RGB_MAX, TODO_BLUE / RGB_MAX];
const SNIPPET_MAX = 70;
const EXIT_BRACKETS_REMAIN = 3;
const EXIT_NOT_REVIEW_DECK = 4;
const TOLERANCE = 0.02;
const TODO_TAG = 'TO DO';
const GAP_MARK = '[Not in Heads Up yet';
const INTRO_NOTE_START = 'Before you send';
const FOOTER_MARK = /TPMO-\d+ Initiative Review · Generated \d{4}-\d{2}-\d{2}/;
const TITLE_MARK = /^TPMO-\d+ Initiative Review \d{4}-\d{2}-\d{2}$/;
const WHITE = { red: new PyFloat(1), green: new PyFloat(1), blue: new PyFloat(1) };
const DRAFT_TAG = `${TODO_TAG}  confirm or delete\n`;

export const REPLACEMENTS: readonly [string, string][] = [
  [
    ' · Yellow items are for the initiative leads to confirm · Italic text is drafted from Jira',
    '',
  ],
  ['Draft from Jira · confirm or delete', 'From Jira'],
  ['Mitigation / question to raise · draft', 'Mitigation / question to raise'],
  ['Question to raise · draft', 'Question to raise'],
  ['Likely focus · draft from Jira', 'Likely focus'],
  ['Likely focus · draft', 'Likely focus'],
  ['Talking point · draft', 'Talking point'],
];

const PROG = 'finalize_deck.ts';
const USAGE = `usage: ${PROG} [-h] --deck DECK [--out OUT] [--report REPORT]
                        [--strict] [--force]
`;
const SPEC: ParserSpec = {
  prog: PROG,
  usage: USAGE,
  help: `${USAGE}
Clean up a review deck once its leads are done and say what was uncertain.

Input is a \`read_presentation\` result for the deck (the JSON the Slides MCP returns, with or
without its \`content\` wrapper). The deck marks every open item with a pale yellow fill (the
\`todo\` tint) and a purple \`TO DO\` tag. The leads' text is theirs: this never deletes or rewrites it.

Cleanup (--out): Slides batchUpdate requests that
  - clear the yellow everywhere: each marked box or cell goes white and loses its dashed outline
  - drop every \`TO DO\` tag (and the "confirm or delete" line) and leave the text in place
  - delete the intro "Before you send" note
  - replace the footer and column wording that only explains the template
Bracketed text is never cleared or deleted, and its box keeps the yellow so it does not look
finished; it stays so the lead can still fill it in.

Report (stdout, for the person running the skill, not the deck): what was cleared, and what was
uncertain, in two lists:
  cleared without a sign-off  drafts that still carried the "confirm or delete" tag, so nobody
                              marked them confirmed, plus drafted table cells, which carry no tag
  left for a lead             bracketed text that was never filled in

Exit codes: 0 report written (or, with --strict, no bracketed text left), 2 bad input,
3 --strict and bracketed text is still in the deck, 4 the deck is not an initiative review deck
(its title or footers do not match; --force skips that check).

Usage: ${PROG} --deck deck.json [--out cleanup.json] [--report report.json] [--strict] [--force]

options:
  -h, --help       show this help message and exit
  --deck DECK      read_presentation JSON for the deck
  --out OUT        write the cleanup batchUpdate requests here
  --report REPORT  write the report as JSON here
  --strict         exit 3 if bracketed text remains
  --force          skip the check that this is a review deck
`,
  options: [
    { flag: '--deck', kind: 'value', required: true },
    { flag: '--out', kind: 'value' },
    { flag: '--report', kind: 'value' },
    { flag: '--strict', kind: 'flag' },
    { flag: '--force', kind: 'flag' },
  ],
};

export interface Item {
  slide: number;
  kind: string;
  where: unknown;
  text: string;
  shape?: { id: unknown; dashed: boolean };
  cell?: { id: unknown; row: number; col: number };
  tagged?: boolean;
}

function load(path: string): Dict {
  let data: unknown;
  try {
    data = readJson(path);
  } catch (err) {
    throw new Failure(2, `cannot read ${path}: ${errorText(err)}`);
  }
  const deck = isDict(data) ? get({ obj: data, key: 'content', fallback: data }) : {};
  assertHasGet(deck);
  if (!Array.isArray(get({ obj: deck, key: 'slides' }))) {
    throw new Failure(
      2,
      'the file has no slides; save the result of read_presentation for the deck'
    );
  }
  return deck;
}

/** Python `abs(a - b)` for a color channel read from JSON. */
function channel(value: unknown): number {
  if (typeof value === 'number') return value;
  if (typeof value === 'boolean') return Number(value);
  throw new TypeError("unsupported operand type(s) for -: 'str' and 'float'");
}

export function isTodoFill(fill: unknown): boolean {
  const color = get({
    obj: get({
      obj: orDict(get({ obj: orDict(fill), key: 'solidFill' })),
      key: 'color',
      fallback: {},
    }),
    key: 'rgbColor',
  });
  if (color === null) return false;
  const rgb = [
    get({ obj: color, key: 'red', fallback: 0 }),
    get({ obj: color, key: 'green', fallback: 0 }),
    get({ obj: color, key: 'blue', fallback: 0 }),
  ];
  return rgb.every((v, i) => Math.abs(channel(v) - (TODO_RGB[i] ?? 0)) <= TOLERANCE);
}

function textOf(textBlock: unknown): string {
  return list(get({ obj: orDict(textBlock), key: 'textElements', fallback: [] }))
    .map((r) =>
      asText(
        get({ obj: get({ obj: r, key: 'textRun', fallback: {} }), key: 'content', fallback: '' }),
        'join'
      )
    )
    .join('')
    .trim();
}

export function snippet(value: string, n = SNIPPET_MAX): string {
  const one = value.replace(/\s+/g, ' ');
  return pyLen(one) <= n ? one : `${pySlice(one, 0, n - 1)}…`;
}

function newItem({
  slide,
  kind,
  value,
  where,
}: {
  slide: number;
  kind: string;
  value: string;
  where: unknown;
}): Item {
  return { slide, kind, where, text: snippet(value) };
}

/** Returns (items, deletions, texts). Items are objects; deletions are object ids. */
export function scan(deck: Dict): [Item[], unknown[], string[]] {
  const items: Item[] = [];
  const deletions: unknown[] = [];
  const texts: string[] = [];
  list(item(deck, 'slides')).forEach((slide, index) => {
    const number = index + 1;
    for (const el of list(get({ obj: slide, key: 'pageElements', fallback: [] }))) {
      const shape = get({ obj: el, key: 'shape' });
      const table = get({ obj: el, key: 'table' });
      if (truthy(shape)) {
        const t = textOf(get({ obj: shape, key: 'text' }));
        texts.push(t);
        const props = orDict(get({ obj: shape, key: 'shapeProperties' }));
        const body = t.startsWith(TODO_TAG) ? t.slice(TODO_TAG.length).trim() : t;
        if (body.startsWith(INTRO_NOTE_START)) {
          items.push(
            newItem({ slide: number, kind: 'note', value: t, where: item(el, 'objectId') })
          );
          deletions.push(item(el, 'objectId'));
          continue;
        }
        const fill = isTodoFill(get({ obj: props, key: 'shapeBackgroundFill' }));
        const kind = body.startsWith('[') ? 'bracket' : fill ? 'draft' : null;
        if (kind === null) continue;
        const rest = body.startsWith('confirm or delete')
          ? body.slice('confirm or delete'.length)
          : body;
        const shown = rest.trim().replace(/^•+/, '').trim();
        const found = newItem({
          slide: number,
          kind,
          value: shown || body,
          where: item(el, 'objectId'),
        });
        if (fill) {
          const dashed = get({
            obj: orDict(get({ obj: props, key: 'outline' })),
            key: 'dashStyle',
          });
          found.shape = { id: item(el, 'objectId'), dashed: dashed !== null && dashed !== 'SOLID' };
        }
        found.tagged = t.includes(DRAFT_TAG.trim());
        items.push(found);
      } else if (truthy(table)) {
        list(get({ obj: table, key: 'tableRows', fallback: [] })).forEach((row, r) => {
          list(get({ obj: row, key: 'tableCells', fallback: [] })).forEach((cell, c) => {
            const t = textOf(get({ obj: cell, key: 'text' }));
            texts.push(t);
            const where = `${pyStr(item(el, 'objectId'))} r${r + 1}c${c + 1}`;
            const props = orDict(get({ obj: cell, key: 'tableCellProperties' }));
            const fill = isTodoFill(get({ obj: props, key: 'tableCellBackgroundFill' }));
            const gap = t.includes(GAP_MARK);
            let kind: string;
            if (t.startsWith('[') || gap) kind = 'bracket';
            else if (fill) kind = 'draft';
            else return;
            const found = newItem({
              slide: number,
              kind,
              value: gap ? t.slice(t.indexOf(GAP_MARK)) : t,
              where,
            });
            if (fill) found.cell = { id: item(el, 'objectId'), row: r, col: c };
            found.tagged = false;
            items.push(found);
          });
        });
      }
    }
  });
  const unique: unknown[] = [];
  for (const oid of deletions) if (!unique.includes(hashable(oid))) unique.push(oid);
  return [items, unique, texts];
}

/** Requests that turn each yellow box or cell white and drop its dashed outline. */
function clearRequests(items: Item[]): Dict[] {
  const reqs: Dict[] = [];
  const white = { solidFill: { color: { rgbColor: WHITE } } };
  for (const it of items) {
    if (it.kind === 'bracket') continue;
    if (it.shape) {
      const oid = it.shape.id;
      reqs.push({
        updateShapeProperties: {
          objectId: oid,
          shapeProperties: { shapeBackgroundFill: white },
          fields: 'shapeBackgroundFill.solidFill.color',
        },
      });
      if (it.shape.dashed) {
        reqs.push({
          updateShapeProperties: {
            objectId: oid,
            shapeProperties: { outline: { propertyState: 'NOT_RENDERED' } },
            fields: 'outline.propertyState',
          },
        });
      }
    } else if (it.cell) {
      const c = it.cell;
      reqs.push({
        updateTableCellProperties: {
          objectId: c.id,
          tableRange: {
            location: { rowIndex: c.row, columnIndex: c.col },
            rowSpan: 1,
            columnSpan: 1,
          },
          tableCellProperties: { tableCellBackgroundFill: white },
          fields: 'tableCellBackgroundFill.solidFill.color',
        },
      });
    }
  }
  return reqs;
}

/** A message when this is not an initiative review deck built by this skill, else None. */
export function checkReviewDeck(deck: Dict, texts: string[]): string | null {
  const title = get({ obj: deck, key: 'title' });
  if (typeof title === 'string' && !TITLE_MARK.test(title.trim())) {
    return `the deck title "${title}" is not "<KEY> Initiative Review <YYYY-MM-DD>"`;
  }
  if (!FOOTER_MARK.test(texts.join('\n'))) {
    return 'no slide footer reads "<KEY> Initiative Review · Generated <date>"';
  }
  return null;
}

function replaceAll(old: string, replacement: string): Dict {
  return {
    replaceAllText: {
      containsText: { text: old, matchCase: true },
      replaceText: replacement,
    },
  };
}

export function requestsFor({
  deletions,
  texts,
  items,
}: {
  deletions: unknown[];
  texts: string[];
  items: Item[];
}): Dict[] {
  const blob = texts.join('\n');
  const reqs: Dict[] = deletions.map((oid) => ({ deleteObject: { objectId: oid } }));
  reqs.push(...clearRequests(items));
  if (blob.includes(DRAFT_TAG.trim())) reqs.push(replaceAll(DRAFT_TAG, ''));
  if (blob.includes(TODO_TAG)) reqs.push(replaceAll(`${TODO_TAG}  `, ''));
  for (const [old, replacement] of REPLACEMENTS) {
    if (blob.includes(old)) reqs.push(replaceAll(old, replacement));
  }
  return reqs;
}

export function main(argv: string[]): number {
  return runMain('finalize_deck', SPEC, () => {
    const args = parseArgs(SPEC, argv);
    if (args === null) {
      process.stdout.write(SPEC.help);
      return 0;
    }
    const deck = load(argText(args, '--deck') ?? '');
    const [items, deletions, texts] = scan(deck);
    const problem = argFlag(args, '--force') ? null : checkReviewDeck(deck, texts);
    if (problem) {
      throw new Failure(
        EXIT_NOT_REVIEW_DECK,
        `this does not look like an initiative review deck: ${problem}. Nothing was changed.`
      );
    }
    const reqs = requestsFor({ deletions, texts, items });

    const drafts = items.filter((i) => i.kind === 'draft');
    const unsigned = drafts.filter((i) => i.tagged || i.cell);
    const brackets = items.filter((i) => i.kind === 'bracket');
    const notes = items.filter((i) => i.kind === 'note');
    const cleared = items.filter((i) => (i.shape || i.cell) && i.kind !== 'bracket');
    const lines = [
      `Cleared the yellow on ${cleared.length} item(s), ` +
        `dropped the TO DO tags, deleted ${notes.length} intro note(s).`,
    ];
    if (unsigned.length) {
      lines.push('Cleared without a sign-off (nobody marked these confirmed):');
      for (const i of unsigned) lines.push(`  slide ${i.slide}: ${i.text}`);
    }
    if (brackets.length) {
      lines.push('Left for a lead (bracketed text, still yellow):');
      for (const i of brackets) lines.push(`  slide ${i.slide}: ${i.text}`);
    }
    process.stdout.write(`${lines.join('\n')}\n`);
    const outPath = argText(args, '--out');
    if (outPath) {
      writeJsonFile({ path: outPath, value: reqs });
      process.stdout.write(`${outPath}\n`);
    }
    const reportPath = argText(args, '--report');
    if (reportPath) {
      writeJsonFile({
        path: reportPath,
        value: { items, unsigned, brackets, requests: reqs.length },
      });
    }
    return argFlag(args, '--strict') && brackets.length ? EXIT_BRACKETS_REMAIN : 0;
  });
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2));
