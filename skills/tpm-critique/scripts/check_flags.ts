#!/usr/bin/env node
/**
 * Check the persona reviews of a tpm-critique panel against the artifact they review, and build the
 * Cross-Persona Synthesis table from their Flags rows (references/tpm_critique_references.md).
 *
 *   check_flags.ts --artifact <artifact file> [--themes <themes.txt>] <reviews/em.md> [...]
 *
 * Each review file is named for its persona id (em, pm, ux, vp, tpm). A review is usable when it has
 * its `## <Persona> Review` heading, the four review fields and a Flags table of at least one
 * `| Theme | Severity | Quote |` row. Every quote must appear in the artifact (Quality rule 1).
 * With --themes, each line `Theme name: em-1, pm-2` groups found flags into one synthesis row.
 *
 * Exit codes: 0 every review usable and every quote found; 2 bad input; 3 a problem to fix.
 */
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';

const USAGE =
  'usage: node scripts/check_flags.ts --artifact <artifact file> [--themes <themes.txt>] <review.md> [<review.md> ...]';
const EXIT_OK = 0;
const EXIT_INPUT = 2;
const EXIT_PROBLEM = 3;
const QUOTE_MIN_WORDS = 3;
const QUOTE_MAX_WORDS = 20;
const SCORE_MAX = 100;
const THEMES_MIN = 4;
const THEMES_MAX = 8;
const HIGH_RED_COUNT = 2;
const MED_YELLOW_COUNT = 2;
const FLAG_COLUMNS = ['theme', 'severity', 'quote'];

export const PERSONAS = [
  { id: 'em', name: 'Engineering Manager', column: 'EM' },
  { id: 'pm', name: 'Product Manager', column: 'PM' },
  { id: 'ux', name: 'UX Designer', column: 'UX' },
  { id: 'vp', name: 'VP / Project Sponsor', column: 'VP' },
  { id: 'tpm', name: 'Technical Program Manager', column: 'TPM' },
] as const;

export const REVIEW_FIELDS = [
  '**Overall Rating:**',
  "**What's Working:**",
  '**What Needs Improvement:**',
  '**Specific Suggested Edits:**',
];

/** Lowest score of each letter grade, highest band first (the Rating Scale table). */
const GRADE_FLOORS: readonly [number, string][] = [
  [95, 'A'],
  [90, 'A-'],
  [87, 'B+'],
  [83, 'B'],
  [80, 'B-'],
  [77, 'C+'],
  [73, 'C'],
  [70, 'C-'],
  [65, 'D'],
  [60, 'D-'],
  [0, 'F'],
];

const RED = '\u{1F534}';
const YELLOW = '\u{1F7E1}';
const CLEAR = '✅';
const MISSING = '—';
const PRIORITY_ORDER = ['High', 'Med', 'Low'];

export type Severity = 'material' | 'minor';
export type Priority = 'High' | 'Med' | 'Low';

export interface Flag {
  id: string;
  persona: string;
  theme: string;
  severity: Severity;
  quote: string;
  found: boolean;
}

export interface Review {
  persona: string;
  name: string;
  problems: string[];
  warnings: string[];
  score?: number;
  grade?: string;
  gradeMismatch: boolean;
  flags: Flag[];
}

export interface SynthesisRow {
  theme: string;
  cells: Record<string, string>;
  priority: Priority;
  flaggedBy: number;
}

class InputError extends Error {}

/** Text compared for a quote match: case, spacing, quote marks, dashes and Markdown marks ignored. */
export function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[“”„‟″]/g, '"')
    .replace(/[‘’‚‛′]/g, "'")
    .replace(/[‒–—―]/g, '-')
    .replace(/[*`]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function gradeFor(score: number): string {
  const band = GRADE_FLOORS.find(([floor]) => score >= floor);
  return band ? band[1] : 'F';
}

function cells(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());
}

function unquote(text: string): string {
  return text.replace(/^["“”']+|["“”']+$/g, '').trim();
}

function flagsTable(lines: string[]): string[] {
  const start = lines.findIndex((line) => /^#{2,3}\s+Flags\s*$/.test(line.trim()));
  if (start === -1) return [];
  const table: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (line.trim().startsWith('|')) table.push(line);
    else if (table.length || /^#/.test(line.trim())) break;
  }
  return table;
}

function parseFlags(review: Review, lines: string[], artifact: string): void {
  const table = flagsTable(lines);
  if (!table.length) {
    review.problems.push('no Flags table');
    return;
  }
  const header = cells(table[0] ?? '').map((cell) => cell.toLowerCase());
  if (header.join('|') !== FLAG_COLUMNS.join('|')) {
    review.problems.push('the Flags table header is not | Theme | Severity | Quote |');
    return;
  }
  const body = /^\|?\s*:?-{3,}/.test((table[1] ?? '').trim()) ? table.slice(2) : table.slice(1);
  for (const row of body) {
    const [theme = '', severity = '', rawQuote = '', ...extra] = cells(row);
    const quote = unquote(rawQuote);
    const label = `Flags row ${review.flags.length + 1}`;
    if (extra.length || !theme || !quote) {
      review.problems.push(`${label} needs a theme, a severity and a quote`);
      continue;
    }
    const level = severity.toLowerCase();
    if (level !== 'material' && level !== 'minor') {
      review.problems.push(`${label} severity is "${severity}"; use material or minor`);
      continue;
    }
    const words = quote.split(/\s+/).length;
    if (words < QUOTE_MIN_WORDS || words > QUOTE_MAX_WORDS) {
      review.warnings.push(
        `${review.persona} ${label} quote has ${words} words; quote ${QUOTE_MIN_WORDS} to ${QUOTE_MAX_WORDS}`
      );
    }
    review.flags.push({
      id: `${review.persona}-${review.flags.length + 1}`,
      persona: review.persona,
      theme,
      severity: level,
      quote,
      found: normalize(artifact).includes(normalize(quote)),
    });
  }
  if (!review.flags.length && !review.problems.length)
    review.problems.push('the Flags table has no rows');
}

function parseRating(review: Review, text: string): void {
  const rating = text.match(
    /\*\*Overall Rating:\*\*\s*(\d{1,3})\s*\/\s*100\s*[—–-]+\s*([A-F][+-]?)/
  );
  if (!rating) {
    review.problems.push('no "**Overall Rating:** <score>/100 — <grade>" line');
    return;
  }
  const score = Number(rating[1]);
  if (score > SCORE_MAX) {
    review.problems.push(`score ${score} is above ${SCORE_MAX}`);
    return;
  }
  review.score = score;
  review.grade = rating[2] ?? '';
  if (gradeFor(score) !== review.grade) {
    review.gradeMismatch = true;
    review.warnings.push(
      `${review.persona} grade ${review.grade} does not match ${score}/100; the scale gives ${gradeFor(score)}`
    );
  }
}

/** Parse one review file's text. `persona` is its id (em, pm, ux, vp, tpm). */
export function parseReview(persona: string, text: string, artifact: string): Review {
  const known = PERSONAS.find((p) => p.id === persona);
  if (!known) throw new InputError(`review ${persona}: name the file em, pm, ux, vp or tpm (.md)`);
  const review: Review = {
    persona,
    name: known.name,
    problems: [],
    warnings: [],
    gradeMismatch: false,
    flags: [],
  };
  const lines = text.split('\n');
  if (!lines.some((line) => line.trim() === `## ${known.name} Review`)) {
    review.problems.push(`no "## ${known.name} Review" heading`);
  }
  for (const field of REVIEW_FIELDS) {
    if (!text.includes(field)) review.problems.push(`missing ${field}`);
  }
  parseRating(review, text);
  parseFlags(review, lines, artifact);
  return review;
}

export function priority(rowCells: Record<string, string>): Priority {
  const values = Object.entries(rowCells);
  const red = values.filter(([, cell]) => cell === RED).map(([column]) => column);
  const yellow = values.filter(([, cell]) => cell === YELLOW).length;
  if (red.length >= HIGH_RED_COUNT || red.includes('VP')) return 'High';
  if (red.length === 1 || yellow >= MED_YELLOW_COUNT) return 'Med';
  return 'Low';
}

/** `Theme name: em-1, pm-2` per line; blank lines and `#` comments are skipped. */
export function parseThemes(text: string): { theme: string; ids: string[] }[] {
  const themes: { theme: string; ids: string[] }[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const colon = line.lastIndexOf(':');
    const theme = colon === -1 ? '' : line.slice(0, colon).trim();
    const ids =
      colon === -1
        ? []
        : line
            .slice(colon + 1)
            .split(/[\s,]+/)
            .filter(Boolean);
    if (!theme || !ids.length)
      throw new InputError(`themes line "${line}" needs "Theme name: em-1, pm-2"`);
    themes.push({ theme, ids });
  }
  return themes;
}

function cellFor(review: Review | undefined, flags: Flag[]): string {
  if (!review || review.problems.length) return MISSING;
  const own = flags.filter((flag) => flag.persona === review.persona);
  if (own.some((flag) => flag.severity === 'material')) return RED;
  return own.length ? YELLOW : CLEAR;
}

/** Synthesis rows in action-list order, and every problem with the grouping. */
export function buildSynthesis(
  reviews: Review[],
  themes: { theme: string; ids: string[] }[]
): { rows: SynthesisRow[]; problems: string[] } {
  const problems: string[] = [];
  const usable = reviews.filter((review) => !review.problems.length);
  const byId = new Map(
    usable
      .flatMap((review) => review.flags)
      .filter((f) => f.found)
      .map((f) => [f.id, f])
  );
  const used = new Map<string, string>();
  const rows: SynthesisRow[] = themes.map(({ theme, ids }) => {
    const flags: Flag[] = [];
    for (const id of ids) {
      const flag = byId.get(id);
      if (!flag) problems.push(`theme "${theme}": ${id} is not a found flag of a usable review`);
      else if (used.has(id)) problems.push(`${id} is in both "${used.get(id)}" and "${theme}"`);
      else {
        used.set(id, theme);
        flags.push(flag);
      }
    }
    const rowCells = Object.fromEntries(
      PERSONAS.map((p) => [
        p.column,
        cellFor(
          reviews.find((r) => r.persona === p.id),
          flags
        ),
      ])
    );
    const flaggedBy = Object.values(rowCells).filter((c) => c === RED || c === YELLOW).length;
    return { theme, cells: rowCells, priority: priority(rowCells), flaggedBy };
  });
  for (const id of byId.keys()) {
    if (!used.has(id)) problems.push(`${id} is in no theme`);
  }
  const ranked = rows
    .map((row, index) => ({ row, index }))
    .sort(
      (a, b) =>
        PRIORITY_ORDER.indexOf(a.row.priority) - PRIORITY_ORDER.indexOf(b.row.priority) ||
        b.row.flaggedBy - a.row.flaggedBy ||
        a.index - b.index
    )
    .map(({ row }) => row);
  return { rows: ranked, problems };
}

export function synthesisTable(rows: SynthesisRow[], reviews: Review[]): string {
  const columns = PERSONAS.map((p) => p.column);
  const out = [
    '## Cross-Persona Synthesis',
    '',
    `| Theme | ${columns.join(' | ')} | Priority |`,
    `| ${['Theme', ...columns, 'Priority'].map(() => '---').join(' | ')} |`,
    ...rows.map(
      (row) =>
        `| ${row.theme} | ${columns.map((c) => row.cells[c]).join(' | ')} | ${row.priority} |`
    ),
  ];
  const missing = PERSONAS.filter((p) => {
    const review = reviews.find((r) => r.persona === p.id);
    return !review || review.problems.length;
  }).map((p) => p.name);
  if (missing.length) out.push('', `Not completed: ${missing.join(', ')}.`);
  const notFound = reviews
    .flatMap((r) => r.flags)
    .filter((f) => !f.found)
    .map((f) => f.id);
  if (notFound.length) out.push('', `Left out, quote not in the artifact: ${notFound.join(', ')}.`);
  return out.join('\n');
}

function reviewLines(reviews: Review[]): string[] {
  const out: string[] = [];
  for (const review of reviews) {
    out.push(
      review.problems.length
        ? `${review.persona} unusable: ${review.problems.join('; ')}`
        : `${review.persona} ok: ${review.name} ${review.score}/100 — ${review.grade}, ${review.flags.length} flags`
    );
  }
  for (const review of reviews) {
    for (const flag of review.flags) {
      out.push(
        `${flag.id} ${flag.severity} | ${flag.theme} | "${flag.quote}" | ${flag.found ? 'found' : 'NOT FOUND'}`
      );
    }
  }
  for (const review of reviews) out.push(...review.warnings.map((w) => `warning: ${w}`));
  return out;
}

function readText(path: string, what: string): string {
  try {
    return readFileSync(path, 'utf8');
  } catch (e) {
    throw new InputError(
      `cannot read ${what} ${path}: ${e instanceof Error ? e.message : String(e)}`
    );
  }
}

function parseArgs(
  argv: string[]
): { artifact: string; themes?: string; files: string[] } | 'help' {
  const files: string[] = [];
  let artifact = '';
  let themes: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] ?? '';
    if (arg === '--help' || arg === '-h') return 'help';
    if (arg === '--artifact') artifact = argv[++i] ?? '';
    else if (arg === '--themes') themes = argv[++i] ?? '';
    else if (arg.startsWith('--')) throw new InputError(`unknown argument ${arg}`);
    else files.push(arg);
  }
  if (!artifact || !files.length || themes === '')
    throw new InputError('give --artifact and at least one review file');
  return { artifact, themes, files };
}

export function main(argv: string[]): number {
  try {
    const args = parseArgs(argv);
    if (args === 'help') {
      console.log(USAGE);
      return EXIT_OK;
    }
    const artifact = readText(args.artifact, 'artifact');
    const reviews = args.files.map((file) =>
      parseReview(basename(file).replace(/\.md$/, ''), readText(file, 'review'), artifact)
    );
    const ids = reviews.map((r) => r.persona);
    if (new Set(ids).size !== ids.length) throw new InputError('each persona id may appear once');
    const lines = reviewLines(reviews);
    let problem = reviews.some(
      (r) => r.problems.length > 0 || r.gradeMismatch || r.flags.some((f) => !f.found)
    );
    if (args.themes !== undefined) {
      const themes = parseThemes(readText(args.themes, 'themes file'));
      const { rows, problems } = buildSynthesis(reviews, themes);
      if (themes.length < THEMES_MIN || themes.length > THEMES_MAX) {
        lines.push(`warning: ${themes.length} themes; aim for ${THEMES_MIN} to ${THEMES_MAX}`);
      }
      lines.push(...problems.map((p) => `problem: ${p}`), '', synthesisTable(rows, reviews));
      problem ||= problems.length > 0;
    }
    console.log(lines.join('\n'));
    return problem ? EXIT_PROBLEM : EXIT_OK;
  } catch (e) {
    if (e instanceof InputError) {
      console.error(`check_flags: ${e.message}\n${USAGE}`);
      return EXIT_INPUT;
    }
    throw e;
  }
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2));
