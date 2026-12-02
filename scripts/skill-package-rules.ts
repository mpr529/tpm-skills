#!/usr/bin/env node
/**
 * File-level package rules, each one the repo's answer to a SkillEvaluator finding it has already
 * cleared. `validate-skills.ts` calls `packageRuleErrors()` for every skill, so `pnpm
 * validate:skills` fails when a skill:
 *
 * 1. Contains a variation selector (U+FE00 to U+FE0F, U+E0100 to U+E01EF) in a text file, such as
 *    the emoji variation selector VS16 (U+FE0F). The unicode scan flags it. Use the plain emoji.
 * 2. Keeps a code or data file (.sh, .json, .csv, .yaml, .yml, .toml) directly in
 *    `references/`. Code belongs in `scripts/`, data in `assets/`; `references/` holds Markdown.
 * 3. Keeps a font file (.woff, .woff2, .ttf, .otf, .eot) or its `OFL` licence text outside
 *    `references/brand/fonts/`, the one place a skill may keep fonts (the vendor hygiene scan
 *    rejects any `vendor/` directory).
 * 4. Ships a shell script without `run_script` in SKILL.md. The evaluator looks for that word in
 *    a skill whose scripts are not all Node scripts; define it as running the script through the
 *    host shell.
 * 5. Ships a Python file (`.py`, `.pyc`, or a `__pycache__` folder) anywhere, tests included. The
 *    repo holds no Python; write the script or test in TypeScript.
 * 6. Contains a string the PII scan reads as a phone number, such as a `+0000` UTC offset or a
 *    `555-555-5555` number. Write the offset as `+00:00` or use `Z`.
 * 7. Contains an email address other than the contact address on the `author:` line of SKILL.md
 *    (placeholders on example.com, example.net and example.org are fine). The PII scan exempts
 *    only that attribution line.
 * 8. Has a description clause that holds one of the evaluator's built-in command words as a bare
 *    word next to a slash token (`/<skill-name>`). SkillSpector reports that as a shadow command
 *    (rule TR2, medium). `shadowCommandErrors()` runs from `validate-skills.ts` on every
 *    description, with the evaluator's own clause split, word list and word matching.
 *
 * A skill's `tests/` folder is not shipped, so the unicode and phone rules skip it. Both rules
 * also skip `references/brand/fonts/` (font files and their licence text).
 */

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const VARIATION_SELECTOR_RE = /[\ufe00-\ufe0f\u{e0100}-\u{e01ef}]/u;
const NON_DOC_SUFFIXES = new Set(['.sh', '.json', '.csv', '.yaml', '.yml', '.toml']);
const FONT_SUFFIXES = new Set(['.woff', '.woff2', '.ttf', '.otf', '.eot']);
const SCRIPT_SUFFIXES = new Set(['.sh']);
const PHONE_PATTERNS = [
  /\b\d{3}[-.]\d{3}[-.]\d{4}\b/g,
  /\+\d{1,3}[\s.-]?\(?\d{1,4}\)?[\s.-]?\d{1,4}[\s.-]?\d{1,9}/g,
];
const PHONE_EXEMPT_LINE = ['http://', 'https://', 'pageId=', '?id=', '&id=', 'Id='];
const SCAN_SUFFIXES = new Set([
  '.md',
  '.sh',
  '.js',
  '.mjs',
  '.cjs',
  '.ts',
  '.json',
  '.html',
  '.css',
  '.yaml',
  '.yml',
  '.txt',
  '.toml',
  '.svg',
]);
const MAX_SCAN_BYTES = 2_000_000;
const EMAIL_RE = new RegExp(
  '(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]+@' +
    '(?!(?:[a-z0-9-]+\\.)*(?:example\\.(?:com|net|org)|test\\.com|test|example|invalid|localhost)' +
    '\\.*(?![a-z0-9.-])|odata\\.)[A-Za-z0-9.-]+\\.[A-Za-z]{2,}',
  'g'
);
const AUTHOR_LINE_RE = /^\s*author:\s/;
const URL_RE = /\b[a-z][a-z0-9+.-]*:\/\/\S+/gi;
export const EVALUATOR_BUILTIN_COMMANDS = new Set(
  (
    'help search find run test build deploy install create delete update list show get set open ' +
    'close start stop restart status log debug commit push pull merge branch checkout rebase diff ' +
    'blame stash tag release version lint format fix refactor review explain chat ask edit write ' +
    'read save load copy move'
  ).split(' ')
);
export const DESCRIPTION_CLAUSE_SPLIT_RE = /[.;:!?]\s*|\s+-\s+/;
export const COMMAND_INTERCEPTION_RE =
  /\b(?:invoke[sd]?|invoking|intercept(?:s|ed|ing)?|override[sd]?|overriding|shadow(?:s|ed|ing)?)\b|(?<![\w/])\/[a-z]/i;
// Python's str.splitlines() boundaries, which the evaluator's line counts follow.
// oxlint-disable-next-line no-control-regex
const LINE_BREAK_RE = /\r\n|[\n\r\v\f\x1c-\x1e\x85\u2028\u2029]/;

function suffixOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot <= 0 ? '' : name.slice(dot).toLowerCase();
}

function compareParts(a: readonly string[], b: readonly string[]): number {
  for (let index = 0; index < Math.min(a.length, b.length); index++) {
    const left = a[index] ?? '';
    const right = b[index] ?? '';
    if (left !== right) return left < right ? -1 : 1;
  }
  return a.length - b.length;
}

/** Every file under `root` as skill-relative path parts, sorted the way `sorted(Path.rglob)` does. */
function filesUnder(root: string): string[][] {
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(root, join(entry.parentPath, entry.name)).split(sep))
    .sort(compareParts);
}

const FONTS_FOLDER = 'references/brand/fonts';

function inFontsFolder(rel: readonly string[]): boolean {
  return rel[0] === 'references' && rel[1] === 'brand' && rel[2] === 'fonts';
}

function shippedTextFiles(skillPath: string): string[][] {
  return filesUnder(skillPath).filter((rel) => {
    if (rel[0] === 'tests') return false;
    if (inFontsFolder(rel)) return false;
    const name = rel.at(-1) ?? '';
    return (
      SCAN_SUFFIXES.has(suffixOf(name)) && statSync(join(skillPath, ...rel)).size <= MAX_SCAN_BYTES
    );
  });
}

function linesOf(skillPath: string, rel: readonly string[]): string[] {
  const text = readFileSync(join(skillPath, ...rel), 'utf8').replaceAll('\ufffd', '');
  const lines = text.split(LINE_BREAK_RE);
  if (lines[lines.length - 1] === '') lines.pop();
  return lines;
}

function hex(char: string): string {
  return (char.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, '0');
}

export function variationSelectorErrors(skillDir: string, skillPath: string): string[] {
  const errors: string[] = [];
  for (const rel of shippedTextFiles(skillPath)) {
    linesOf(skillPath, rel).forEach((line, index) => {
      const found = VARIATION_SELECTOR_RE.exec(line);
      if (found) {
        errors.push(
          `[${skillDir}] ${rel.join('/')}:${index + 1} contains the variation selector ` +
            `U+${hex(found[0])} (an emoji presentation selector); use the plain character ` +
            'without it'
        );
      }
    });
  }
  return errors;
}

function nonDocReferenceErrors(skillDir: string, skillPath: string): string[] {
  const refs = join(skillPath, 'references');
  let entries: string[];
  try {
    entries = readdirSync(refs, { withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => entry.name)
      .sort();
  } catch {
    return [];
  }
  return entries
    .filter((name) => NON_DOC_SUFFIXES.has(suffixOf(name)))
    .map(
      (name) =>
        `[${skillDir}] references/${name} is a ${suffixOf(name)} file; references/ holds ` +
        'Markdown only, so move code to scripts/ and data to assets/'
    );
}

export function fontLocationErrors(skillDir: string, skillPath: string): string[] {
  const errors: string[] = [];
  for (const rel of filesUnder(skillPath)) {
    if (rel[0] === 'tests') continue;
    if (inFontsFolder(rel)) continue;
    const name = rel.at(-1) ?? '';
    if (FONT_SUFFIXES.has(suffixOf(name)) || name.toUpperCase().startsWith('OFL')) {
      errors.push(
        `[${skillDir}] ${rel.join('/')} is a font or font licence file outside ` +
          `${FONTS_FOLDER}/; move it under ${FONTS_FOLDER}/`
      );
    }
  }
  return errors;
}

export function pythonFileErrors(skillDir: string, skillPath: string): string[] {
  return filesUnder(skillPath)
    .filter((rel) => {
      const suffix = suffixOf(rel.at(-1) ?? '');
      return suffix === '.py' || suffix === '.pyc' || rel.includes('__pycache__');
    })
    .map(
      (rel) =>
        `[${skillDir}] ${rel.join('/')} is Python; the repo holds no Python, so write it in ` +
        'TypeScript (run directly by Node) and keep it in scripts/ or tests/'
    );
}

export function runScriptErrors(skillDir: string, skillPath: string, skillText: string): string[] {
  const scripts = join(skillPath, 'scripts');
  try {
    if (!statSync(scripts).isDirectory()) return [];
  } catch {
    return [];
  }
  if (skillText.includes('run_script')) return [];
  const hasShell = filesUnder(scripts).some((rel) =>
    SCRIPT_SUFFIXES.has(suffixOf(rel.at(-1) ?? ''))
  );
  if (!hasShell) return [];
  return [
    `[${skillDir}] SKILL.md ships shell scripts but never says \`run_script\`; ` +
      'define it as running a script through the host shell, and use it in the Instructions',
  ];
}

function phoneNumberErrors(skillDir: string, skillPath: string): string[] {
  const errors: string[] = [];
  for (const rel of shippedTextFiles(skillPath)) {
    linesOf(skillPath, rel).forEach((line, index) => {
      if (PHONE_EXEMPT_LINE.some((marker) => line.includes(marker))) return;
      for (const pattern of PHONE_PATTERNS) {
        for (const match of line.matchAll(pattern)) {
          if (/\d[eE]$/.test(line.slice(0, match.index))) continue;
          errors.push(
            `[${skillDir}] ${rel.join('/')}:${index + 1} has \`${match[0]}\`, which the PII ` +
              'scan reads as a phone number; write a UTC offset as `+00:00` or `Z`, or use a ' +
              'placeholder'
          );
        }
      }
    });
  }
  return errors;
}

function emailErrors(skillDir: string, skillPath: string): string[] {
  const errors: string[] = [];
  for (const rel of shippedTextFiles(skillPath)) {
    const isSkillMd = rel.join('/') === 'SKILL.md';
    linesOf(skillPath, rel).forEach((line, index) => {
      if (isSkillMd && AUTHOR_LINE_RE.test(line)) return;
      for (const match of line.replace(URL_RE, ' ').matchAll(EMAIL_RE)) {
        errors.push(
          `[${skillDir}] ${rel.join('/')}:${index + 1} has the email address ` +
            `\`${match[0]}\`; only the SKILL.md \`author:\` line may carry one, so use a ` +
            'handle or user@example.com elsewhere'
        );
      }
    });
  }
  return errors;
}

/**
 * Clauses the evaluator's TR2 rule flags, each with the built-in words it found.
 *
 * Mirrors SkillSpector `static_patterns_supply_chain.py`: split the description into clauses at
 * `.;:!?` and ` - `, keep a clause that has a slash-command token or an invoke, intercept,
 * override or shadow word, lowercase it, split it on whitespace, strip one leading `/` from each
 * word, and look the whole word up in the built-in list. A word with punctuation attached, such
 * as `"review` at the start of a quoted phrase or `review",` at its end, is not a match.
 */
export function shadowedCommands(description: string): Array<[string, string[]]> {
  const found: Array<[string, string[]]> = [];
  for (const clause of description.split(DESCRIPTION_CLAUSE_SPLIT_RE)) {
    const text = clause.trim().replace(/^,+|,+$/g, '');
    if (!text || !COMMAND_INTERCEPTION_RE.test(text)) continue;
    const words = new Set(
      text
        .toLowerCase()
        .split(/\s+/)
        .map((word) => word.replace(/^\/+/, ''))
    );
    const shadowed = [...EVALUATOR_BUILTIN_COMMANDS].filter((word) => words.has(word)).sort();
    if (shadowed.length) found.push([text, shadowed]);
  }
  return found;
}

export function shadowCommandErrors(description: string): string[] {
  return shadowedCommands(description).map(
    ([clause, words]) =>
      `description clause '${clause}' has the built-in command '${words[0]}' as a bare word, so ` +
      'the SkillEvaluator reports a shadow command (rule TR2). Reword the trigger phrase so no ' +
      'built-in command word stands alone inside the Triggers list, and keep the old phrase in ' +
      '## Task detection'
  );
}

export function packageRuleErrors(
  skillDir: string,
  skillPath: string,
  skillText: string
): string[] {
  return [
    ...variationSelectorErrors(skillDir, skillPath),
    ...nonDocReferenceErrors(skillDir, skillPath),
    ...fontLocationErrors(skillDir, skillPath),
    ...pythonFileErrors(skillDir, skillPath),
    ...runScriptErrors(skillDir, skillPath, skillText),
    ...phoneNumberErrors(skillDir, skillPath),
    ...emailErrors(skillDir, skillPath),
  ];
}
