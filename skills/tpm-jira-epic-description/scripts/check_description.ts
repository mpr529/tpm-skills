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
 * `key`, `fields.summary` and `fields.description`, and reports which descriptions are usable.
 * `draft` checks one draft in Jira wiki markup; with `--old`, it also checks that every URL in
 * the old description is carried forward under `h2. References`.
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
  /\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/,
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
  pass: boolean;
  results: RuleResult[];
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

function findProgressWord(text: string): string | null {
  const lower = text.toLowerCase();
  return PROGRESS_WORDS.find((word) => lower.includes(word)) ?? null;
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
  return { template, pass: results.every((r) => r.pass), results };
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
  return report;
}

interface Issue {
  key?: string;
  fields?: { summary?: string; description?: string | null };
}

function readIssues(path: string): Issue[] {
  const data: unknown = JSON.parse(readFileSync(path, 'utf8'));
  const issues = Array.isArray(data) ? data : (data as { issues?: unknown }).issues;
  if (!Array.isArray(issues))
    throw new InputError('expected a Jira search result or an array of issues');
  return issues as Issue[];
}

export function checkEpics(
  issues: Issue[]
): { key: string; summary: string; usable: boolean; report: Report }[] {
  return issues.map((issue) => {
    if (!issue.key) throw new InputError('an issue has no key');
    const report = checkDescription(issue.fields?.description ?? '');
    const completeness = report.results.find((r) => r.rule === 'completeness');
    return {
      key: issue.key,
      summary: issue.fields?.summary ?? '',
      usable: completeness?.pass ?? false,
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
