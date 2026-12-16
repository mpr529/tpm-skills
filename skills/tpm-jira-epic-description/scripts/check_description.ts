#!/usr/bin/env node
/**
 * Check Jira epic descriptions against the rules in references/description_templates.md, so the
 * "no usable description" flag and the pre-write draft check give the same answer every run.
 * SKILL.md Instructions steps 1 and 7 run it.
 *
 *   check_description.ts epics <issues.json>
 *   check_description.ts draft <draft.txt> [--old <old.txt>]
 *
 * `epics` reads a Jira search result (`{"issues": [...]}`) or a bare array of issues, each with
 * `key`, `fields.summary`, `fields.description` (wiki markup text) and `fields.issuetype`, and
 * reports which descriptions are usable, which issues are not epics (`epic`), and which are TPMO
 * issues or carry the L2 Capability template (`l2`). The skill drafts neither of the last two.
 * `draft` checks one draft in Jira wiki markup; with `--old`, it also checks that every URL in
 * the old description is carried forward under `h2. References`, and lists under `willBeRemoved`
 * the old content outside the template (macros, tables, images, mentions, issue keys, other
 * sections) that the draft does not keep verbatim, for the owner to approve.
 *
 * Prints JSON. Exit codes: `epics` exits 0 whenever the file was read, since thin descriptions are
 * the expected finding (read `usable`, `epic` and `l2`); `draft` exits 0 when every rule passes and
 * 1 when one fails. Both exit 2 on bad input.
 */
import { readFileSync } from 'node:fs';

const USAGE =
  'usage: node $SK/scripts/check_description.ts epics <issues.json> | draft <draft.txt> [--old <old.txt>]';
export const EXIT_OK = 0;
export const EXIT_FAIL = 1;
export const EXIT_INPUT = 2;
const JSON_INDENT = 2;

/** The rule values. description_templates.md states each one; the tests check they agree. */
export const MIN_DESCRIPTION_CHARS = 150;
export const MAX_SCOPE_CHARS = 400;
export const MIN_DONE_WHEN_BULLETS = 2;
export const MAX_DONE_WHEN_BULLETS = 5;
export const TEMPLATE_HEADINGS = {
  A: ['Scope', 'Done when'],
  B: ['Purpose', 'What belongs here'],
} as const;
export const REFERENCES_HEADING = 'References';
/**
 * Headings only the L2 Capability template has (tpm-utility-apps
 * apps/initiative-dashboard/JIRA_L2_CAPABILITY_TEMPLATE.md). The dashboard and Jira Hygiene read
 * those sections by heading, so a description with any of them is never redrafted here.
 */
export const L2_TEMPLATE_HEADINGS = [
  'Product Brief',
  'Capability Group',
  'Product Manager',
  'Engineering Lead',
  'Market Launch',
];
export const PROGRESS_WORDS = [
  'in progress',
  'almost done',
  'underway',
  'on track',
  'blocked',
  'behind schedule',
  'ahead of schedule',
  'percent complete',
  '% complete',
  'so far',
];
const MONTHS =
  'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';
export const DATE_PATTERNS: RegExp[] = [
  /\b\d{4}-\d{2}-\d{2}\b/,
  /\b(?:0?[1-9]|1[0-2])\/(?:0?[1-9]|[12]\d|3[01])\/\d{2,4}\b/,
  /\b(?:by|on|before|until|due)\s+(?:0?[1-9]|1[0-2])\/(?:0?[1-9]|[12]\d|3[01])\b/i,
  new RegExp(`\\b(?:${MONTHS})\\.? +\\d{1,2}(?:st|nd|rd|th)?\\b`, 'i'),
  new RegExp(`\\b(?:${MONTHS})\\.? +\\d{4}\\b`, 'i'),
  /\bQ[1-4] ?\d{2,4}\b|\b\d{2,4} ?Q[1-4]\b/i,
];
const HEADING_LINE = /^h([23])\.\s+(.*)$/;
/**
 * A `#` line is a numbered-list item in Jira wiki markup, and `##` is a nested item, which Jira
 * only renders under a `#` item. So a single `#` counts as a Markdown heading only when its text is
 * one of the headings this skill reads, and a `##` or deeper line counts as one when no list item
 * one level up sits directly above it. Code and noformat blocks are skipped.
 */
const MARKDOWN_HEADING = /^(#{1,6})\s+(.+?)\s*#*$/;
/** A Jira list item of any kind (`*`, `#`, `-`, or mixed like `#*`); its marker length is its depth. */
const LIST_ITEM = /^([#*-]+)\s+\S/;
const CODE_BLOCK = /\{(code|noformat)(?::[^}]*)?\}[\s\S]*?\{\1\}/gi;
/** A top-level list item: `*` bullets or `#` numbered items. */
const BULLET_LINE = /^[*#]\s+\S/;
const URL = /https?:\/\/[^\s|\]}]+/g;
const TRAILING_PUNCTUATION = /[.,;:)]+$/;

export type Template = 'A' | 'B';

export interface RuleResult {
  rule: string;
  pass: boolean;
  reason: string;
}

export interface Report {
  template: Template | null;
  /** The description carries L2 Capability template headings: hand it to the L2's owner. */
  l2Template: boolean;
  pass: boolean;
  results: RuleResult[];
  /** With `--old`: old content outside the template that the draft drops. Shown to the owner. */
  willBeRemoved?: string[];
}

class InputError extends Error {}

/** Jira often stores `\r\n`; every check works on `\n` line endings. */
export function normalize(text: string): string {
  return text.replaceAll(/\r\n?/g, '\n');
}

/** Sections by heading, from each `h2.` or `h3.` line to the next one. */
export function sections(text: string): Map<string, string> {
  const found = new Map<string, string>();
  let current: string | null = null;
  let body: string[] = [];
  const flush = (): void => {
    if (current !== null) found.set(current, body.join('\n').trim());
  };
  for (const line of text.split('\n')) {
    const heading = HEADING_LINE.exec(line.trim());
    if (heading) {
      flush();
      current = (heading[2] ?? '').trim();
      body = [];
    } else if (current !== null) {
      body.push(line);
    }
  }
  flush();
  return found;
}

export function templateOf(found: Map<string, string>): Template | null {
  for (const template of ['A', 'B'] as const) {
    if (TEMPLATE_HEADINGS[template].every((heading) => found.has(heading))) return template;
  }
  return null;
}

export function urls(text: string): string[] {
  return [...new Set([...text.matchAll(URL)].map((m) => m[0].replace(TRAILING_PUNCTUATION, '')))];
}

function result(rule: string, pass: boolean, reason: string): RuleResult {
  return { rule, pass, reason: pass ? 'ok' : reason };
}

function findDate(text: string): string | null {
  for (const pattern of DATE_PATTERNS) {
    const match = pattern.exec(text);
    if (match) return match[0];
  }
  return null;
}

const escapeRegExp = (text: string) => text.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Each progress word as a whole word: "blocked" does not match "unblocked", "on track" does not
 * match "session tracking", "so far" does not match "so far-reaching". A word that starts with a
 * symbol ("% complete") has no leading boundary, so "50% complete" still matches.
 */
const PROGRESS_PATTERNS = PROGRESS_WORDS.map((word) => ({
  word,
  pattern: new RegExp(
    `${/^\w/.test(word) ? '(?<![\\w-])' : ''}${escapeRegExp(word)}${/\w$/.test(word) ? '(?![\\w-])' : ''}`,
    'i'
  ),
}));

function findProgressWord(text: string): string | null {
  return PROGRESS_PATTERNS.find(({ pattern }) => pattern.test(text))?.word ?? null;
}

function deliveryRules(found: Map<string, string>): RuleResult[] {
  const scope = found.get('Scope') ?? '';
  const doneWhen = found.get('Done when') ?? '';
  const bullets = doneWhen.split('\n').filter((line) => BULLET_LINE.test(line.trim())).length;
  const both = `${scope}\n${doneWhen}`;
  const date = findDate(both);
  const progress = findProgressWord(both);
  return [
    result(
      'scope-length',
      scope.length <= MAX_SCOPE_CHARS,
      `Scope is ${scope.length} characters; at most ${MAX_SCOPE_CHARS}`
    ),
    result(
      'done-when-bullets',
      bullets >= MIN_DONE_WHEN_BULLETS && bullets <= MAX_DONE_WHEN_BULLETS,
      `Done when has ${bullets} bullets; ${MIN_DONE_WHEN_BULLETS} to ${MAX_DONE_WHEN_BULLETS}`
    ),
    result('no-dates', date === null, `date in Scope or Done when: "${date}"`),
    result(
      'no-progress-words',
      progress === null,
      `progress word in Scope or Done when: "${progress}"`
    ),
  ];
}

/** The completeness rule and, for a template A description, the limits and wording rules. */
export function checkDescription(raw: string): Report {
  const text = normalize(raw);
  const found = sections(text);
  const template = templateOf(found);
  const length = text.trim().length;
  const results: RuleResult[] = [
    result(
      'wiki-markup',
      markdownHeading(text) === null,
      `uses a Markdown heading ("${markdownHeading(text)}"); write h2. headings`
    ),
    result(
      'completeness',
      template !== null && length >= MIN_DESCRIPTION_CHARS,
      template === null
        ? 'no Scope + Done when or Purpose + What belongs here headings'
        : `${length} characters; at least ${MIN_DESCRIPTION_CHARS}`
    ),
  ];
  if (template === 'A') results.push(...deliveryRules(found));
  return { template, l2Template: hasL2Template(text), pass: results.every((r) => r.pass), results };
}

/** Headings the skill reads by name: a `#` line with one of these is a Markdown heading. */
const READ_HEADINGS = new Set<string>([
  ...TEMPLATE_HEADINGS.A,
  ...TEMPLATE_HEADINGS.B,
  REFERENCES_HEADING,
  ...L2_TEMPLATE_HEADINGS,
]);

function markdownHeading(text: string): string | null {
  let listDepth = 0;
  for (const raw of text.replaceAll(CODE_BLOCK, '').split('\n')) {
    const line = squashLine(raw);
    const match = MARKDOWN_HEADING.exec(line);
    const depth = (match?.[1] ?? '').length;
    if (match && depth === 1 && READ_HEADINGS.has((match[2] ?? '').trim())) return line;
    if (match && depth > 1 && listDepth < depth - 1) return line;
    listDepth = LIST_ITEM.exec(line)?.[1]?.length ?? 0;
  }
  return null;
}

/** One line with non-breaking spaces as spaces and no edge whitespace; the Jira editor indents. */
function squashLine(line: string): string {
  return line.replaceAll('\u00a0', ' ').trim();
}

/** Every line squashed, so kept text matches whatever indentation either side has. */
export function squash(text: string): string {
  return text.split('\n').map(squashLine).join('\n');
}

export function hasL2Template(text: string): boolean {
  const found = sections(normalize(text));
  return L2_TEMPLATE_HEADINGS.some((heading) => found.has(heading));
}

const BLOCK_MACRO =
  /\{(panel|code|noformat|info|note|warning|tip|quote|expand|section|column)(?::[^}]*)?\}[\s\S]*?\{\1\}/gi;
const SINGLE_MACRO = /\{[a-z][\w-]*(?::[^}]*)?\}/gi;
const IMAGE = /![^!\s][^!\n]*!/g;
const MENTION = /\[~[^\]]+\]/g;
const ISSUE_KEY = /\b[A-Z][A-Z0-9]+-\d+\b/g;
/** Identifiers with the issue-key shape that are not Jira tickets. */
const NOT_ISSUE_PREFIXES = new Set([
  'CVE',
  'CWE',
  'GHSA',
  'UTF',
  'SHA',
  'ISO',
  'RFC',
  'TLS',
  'AES',
]);
const TABLE_LINE = /^\s*\|/;

/** The template's own headings plus References: every other section is outside the template. */
const KNOWN_HEADINGS = new Set<string>([
  ...TEMPLATE_HEADINGS.A,
  ...TEMPLATE_HEADINGS.B,
  REFERENCES_HEADING,
]);

/**
 * Plain text outside every template section: before the first heading, or under a heading the
 * template doesn't have. A whole-field rewrite drops it like any other non-template content.
 * Text under a template heading is what the draft replaces on purpose, so it isn't listed.
 */
function looseProse(text: string): string[] {
  const paragraphs: string[] = [];
  let inTemplateSection = false;
  let paragraph: string[] = [];
  const flush = () => {
    if (paragraph.length) paragraphs.push(paragraph.join('\n'));
    paragraph = [];
  };
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    const heading = HEADING_LINE.exec(line);
    if (heading) {
      flush();
      inTemplateSection = KNOWN_HEADINGS.has((heading[2] ?? '').trim());
    } else if (!line || TABLE_LINE.test(line)) {
      flush();
    } else if (!inTemplateSection) {
      paragraph.push(line);
    }
  }
  flush();
  return paragraphs;
}

/** Text before the first heading or under a heading the template doesn't have. */
function nonTemplateText(text: string): string {
  const kept: string[] = [];
  let inTemplateSection = false;
  for (const line of text.split('\n')) {
    const heading = HEADING_LINE.exec(line.trim());
    if (heading) inTemplateSection = KNOWN_HEADINGS.has((heading[2] ?? '').trim());
    else if (!inTemplateSection) kept.push(line);
  }
  return kept.join('\n');
}

/** Old content outside the template, each item as its exact text (a section as its heading line). */
export function outsideTemplate(raw: string): string[] {
  const old = normalize(raw);
  const items: string[] = [];
  let rest = old;
  for (const match of old.matchAll(BLOCK_MACRO)) {
    items.push(match[0]);
    // A paragraph break, not '', so the prose on either side stays two separate pieces.
    rest = rest.replace(match[0], '\n\n');
  }
  for (const match of rest.matchAll(SINGLE_MACRO)) items.push(match[0]);
  let table: string[] = [];
  for (const line of [...rest.split('\n'), '']) {
    if (TABLE_LINE.test(line)) table.push(line);
    else if (table.length) {
      items.push(table.join('\n'));
      table = [];
    }
  }
  const noUrls = rest.replaceAll(URL, '');
  for (const pattern of [IMAGE, MENTION]) {
    for (const match of noUrls.matchAll(pattern)) items.push(match[0]);
  }
  // Keys under the template's own headings are text the draft replaces on purpose.
  for (const match of nonTemplateText(noUrls).matchAll(ISSUE_KEY)) {
    if (!NOT_ISSUE_PREFIXES.has(match[0].split('-')[0] ?? '')) items.push(match[0]);
  }
  for (const line of old.split('\n')) {
    const heading = HEADING_LINE.exec(line.trim());
    if (heading && !KNOWN_HEADINGS.has((heading[2] ?? '').trim())) items.push(line.trim());
  }
  items.push(...looseProse(rest));
  return [...new Set(items)];
}

/** checkDescription plus, given the old description, every old URL under References. */
export function checkDraft(rawDraft: string, rawOld = ''): Report {
  const draft = normalize(rawDraft);
  const old = normalize(rawOld);
  const report = checkDescription(draft);
  const oldUrls = urls(old);
  if (oldUrls.length > 0) {
    const references = sections(draft).get(REFERENCES_HEADING) ?? '';
    const missing = oldUrls.filter((url) => !references.includes(url));
    report.results.push(
      result(
        'links-carried-forward',
        missing.length === 0,
        `missing under h2. References: ${missing.join(', ')}`
      )
    );
    report.pass = report.results.every((r) => r.pass);
  }
  if (hasL2Template(old)) {
    report.results.push(
      result(
        'not-an-l2',
        false,
        'the old description uses the L2 Capability template; hand it to the L2 owner'
      )
    );
    report.pass = false;
  }
  if (old.trim())
    report.willBeRemoved = outsideTemplate(old).filter(
      (item) => !squash(draft).includes(squash(item))
    );
  return report;
}

/**
 * The project that holds Initiatives (L1) and L2 Capabilities. Its descriptions follow the
 * dashboard's templates, so no TPMO issue of any type is drafted here.
 */
export const L2_PROJECT = 'TPMO';

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function readIssues(path: string): unknown[] {
  const data: unknown = JSON.parse(readFileSync(path, 'utf8'));
  const issues = Array.isArray(data) ? data : isObject(data) ? data['issues'] : undefined;
  if (!Array.isArray(issues))
    throw new InputError('expected a Jira search result or an array of issues');
  return issues;
}

export interface EpicRow {
  key: string;
  summary: string;
  usable: boolean;
  /** The issue type is Epic. Anything else is out of scope. */
  epic: boolean;
  /** A TPMO issue (Initiative or L2 Capability) or an L2-template description: hand to its owner. */
  l2: boolean;
  report: Report;
}

function issueRow(issue: unknown): EpicRow {
  if (!isObject(issue) || typeof issue['key'] !== 'string' || !issue['key'])
    throw new InputError('every issue needs a key');
  const key = issue['key'];
  const fields = isObject(issue['fields']) ? issue['fields'] : {};
  const description = fields['description'] ?? '';
  if (typeof description !== 'string')
    throw new InputError(
      `${key}: description is not text (a Jira Cloud ADF object?); read it as wiki markup`
    );
  const summary = typeof fields['summary'] === 'string' ? fields['summary'] : '';
  const issuetype = isObject(fields['issuetype']) ? fields['issuetype']['name'] : undefined;
  const report = checkDescription(description);
  return {
    key,
    summary,
    usable: report.results.find((r) => r.rule === 'completeness')?.pass ?? false,
    epic: typeof issuetype === 'string' && issuetype.toLowerCase() === 'epic',
    l2: report.l2Template || key.split('-')[0] === L2_PROJECT,
    report,
  };
}

export function checkEpics(issues: unknown[]): EpicRow[] {
  return issues.map(issueRow);
}

function run(argv: string[]): number {
  const [mode, input, ...rest] = argv;
  if (input === undefined) throw new InputError(USAGE);
  if (mode === 'epics') {
    if (rest.length > 0) throw new InputError(USAGE);
    console.log(JSON.stringify(checkEpics(readIssues(input)), null, JSON_INDENT));
    return EXIT_OK;
  }
  if (mode === 'draft') {
    let old = '';
    if (rest.length > 2) throw new InputError(USAGE);
    if (rest.length > 0) {
      if (rest[0] !== '--old' || rest[1] === undefined) throw new InputError(USAGE);
      old = readFileSync(rest[1], 'utf8');
    }
    const report = checkDraft(readFileSync(input, 'utf8'), old);
    console.log(JSON.stringify(report, null, JSON_INDENT));
    return report.pass ? EXIT_OK : EXIT_FAIL;
  }
  throw new InputError(USAGE);
}

export function main(argv: string[]): number {
  try {
    return run(argv);
  } catch (error) {
    if (
      error instanceof InputError ||
      error instanceof SyntaxError ||
      (error as NodeJS.ErrnoException).code === 'ENOENT'
    ) {
      console.error(`check_description: ${error instanceof Error ? error.message : String(error)}`);
      return EXIT_INPUT;
    }
    throw error;
  }
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2));
