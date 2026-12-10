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
 * `key`, `fields.summary`, `fields.description` and `fields.issuetype`, and reports which
 * descriptions are usable and which epics are L2 Capabilities (`l2`), which the skill never drafts.
 * `draft` checks one draft in Jira wiki markup; with `--old`, it also checks that every URL in
 * the old description is carried forward under `h2. References`, and lists under `willBeRemoved`
 * the old content outside the template (macros, tables, images, mentions, issue keys, other
 * sections) that the draft does not keep verbatim, for the owner to approve.
 *
 * Prints JSON. Exit codes: 0 every rule passes; 1 a rule fails; 2 bad input.
 */
import { readFileSync } from 'node:fs';

const USAGE =
  'usage: node scripts/check_description.ts epics <issues.json> | draft <draft.txt> [--old <old.txt>]';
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
  /\b(?:0?[1-9]|1[0-2])\/(?:0?[1-9]|[12]\d|3[01])(?:\/\d{2,4})?\b/,
  new RegExp(`\\b(?:${MONTHS})\\.? +\\d{1,2}(?:st|nd|rd|th)?\\b`, 'i'),
  new RegExp(`\\b(?:${MONTHS})\\.? +\\d{4}\\b`, 'i'),
  /\bQ[1-4] ?\d{2,4}\b|\b\d{2,4} ?Q[1-4]\b/i,
];
const HEADING_LINE = /^h([23])\.\s+(.*)$/;
const MARKDOWN_HEADING = /^#{1,6}\s/m;
const BULLET_LINE = /^\*\s+\S/;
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
export function checkDescription(text: string): Report {
  const found = sections(text);
  const template = templateOf(found);
  const length = text.trim().length;
  const results: RuleResult[] = [
    result(
      'wiki-markup',
      !MARKDOWN_HEADING.test(text),
      'uses Markdown headings; write h2. headings'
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

export function hasL2Template(text: string): boolean {
  const found = sections(text);
  return L2_TEMPLATE_HEADINGS.some((heading) => found.has(heading));
}

const BLOCK_MACRO =
  /\{(panel|code|noformat|info|note|warning|tip|quote|expand|section|column)(?::[^}]*)?\}[\s\S]*?\{\1\}/gi;
const SINGLE_MACRO = /\{[a-z][\w-]*(?::[^}]*)?\}/gi;
const IMAGE = /![^!\s][^!\n]*!/g;
const MENTION = /\[~[^\]]+\]/g;
const ISSUE_KEY = /\b[A-Z][A-Z0-9]+-\d+\b/g;
const TABLE_LINE = /^\s*\|/;

/** The template's own headings plus References: every other section is outside the template. */
const KNOWN_HEADINGS = new Set<string>([
  ...TEMPLATE_HEADINGS.A,
  ...TEMPLATE_HEADINGS.B,
  REFERENCES_HEADING,
]);

/** Old content outside the template, each item as its exact text (a section as its heading line). */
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

export function outsideTemplate(old: string): string[] {
  const items: string[] = [];
  let rest = old;
  for (const match of old.matchAll(BLOCK_MACRO)) {
    items.push(match[0]);
    rest = rest.replace(match[0], '');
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
  for (const pattern of [IMAGE, MENTION, ISSUE_KEY]) {
    for (const match of noUrls.matchAll(pattern)) items.push(match[0]);
  }
  for (const line of old.split('\n')) {
    const heading = HEADING_LINE.exec(line.trim());
    if (heading && !KNOWN_HEADINGS.has((heading[2] ?? '').trim())) items.push(line.trim());
  }
  items.push(...looseProse(rest));
  return [...new Set(items)];
}

/** checkDescription plus, given the old description, every old URL under References. */
export function checkDraft(draft: string, old = ''): Report {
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
    report.willBeRemoved = outsideTemplate(old).filter((item) => !draft.includes(item));
  return report;
}

interface Issue {
  key?: string;
  fields?: { summary?: string; description?: string | null; issuetype?: { name?: string } };
}

/** The project that holds Initiatives and L2 Capabilities; a TPMO Epic is an L2. */
export const L2_PROJECT = 'TPMO';

function readIssues(path: string): Issue[] {
  const data: unknown = JSON.parse(readFileSync(path, 'utf8'));
  const issues = Array.isArray(data) ? data : (data as { issues?: unknown }).issues;
  if (!Array.isArray(issues))
    throw new InputError('expected a Jira search result or an array of issues');
  return issues as Issue[];
}

export function checkEpics(
  issues: Issue[]
): { key: string; summary: string; usable: boolean; l2: boolean; report: Report }[] {
  return issues.map((issue) => {
    if (!issue.key) throw new InputError('an issue has no key');
    const report = checkDescription(issue.fields?.description ?? '');
    const completeness = report.results.find((r) => r.rule === 'completeness');
    return {
      key: issue.key,
      summary: issue.fields?.summary ?? '',
      usable: completeness?.pass ?? false,
      l2:
        report.l2Template ||
        (issue.key.split('-')[0] === L2_PROJECT &&
          (issue.fields?.issuetype?.name ?? '').toLowerCase() === 'epic'),
      report,
    };
  });
}

function run(argv: string[]): number {
  const [mode, input, ...rest] = argv;
  if (input === undefined) throw new InputError(USAGE);
  if (mode === 'epics') {
    const rows = checkEpics(readIssues(input));
    console.log(JSON.stringify(rows, null, JSON_INDENT));
    return rows.every((r) => r.report.pass) ? EXIT_OK : EXIT_FAIL;
  }
  if (mode === 'draft') {
    let old = '';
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
      console.error(`check_description: ${(error as Error).message}`);
      return EXIT_INPUT;
    }
    throw error;
  }
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2));
