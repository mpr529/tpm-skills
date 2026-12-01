#!/usr/bin/env node
/**
 * Validate TPM agent skills: YAML frontmatter (name, description, and under metadata the
 * author, tags, semver version and YYYY-MM-DD updated), the `Triggers:` list in each description,
 * the changelog table, portable references, package pairing, and duplicate trigger phrases
 * across descriptions. Every paired skill has `## Purpose`, `## Task detection`,
 * `## Prerequisites`, `## Instructions` (with a list), `## Examples`, `## Quality rules`,
 * `## Troubleshooting` and `## Limitations` in SKILL.md and `## Common failure modes` and
 * `## Related skills` in references/process-reference.md, and never reads another skill's
 * `references/` or `scripts/` at run time.
 *
 * Skills listed under `write_gates` in the config must have a `## Write gate`
 * section naming each system they write to and the approval they wait for; an
 * unlisted skill with a step that looks like a post or create (in SKILL.md,
 * process-reference.md, or a references/ Markdown file) gets a warning.
 *
 * Every SKILL.md keeps `version` and `updated` under `metadata:` only (the one place the
 * agentskills.io spec allows extra fields) and fails on a top-level `version` or `updated`. It has
 * an `## Examples` section, stays within `skill_md_max_chars` characters (config, 15,000), and
 * lists every file under `scripts/` in an `## Available Scripts` table. A description names no
 * first- or second-person words (I, me, my, we, our, us, you, your). A reference file links only to
 * `../SKILL.md` (it names its siblings in code spans) and SKILL.md names every file under
 * `references/`. `test/` is the old name for `tests/`, so a leftover `skills/<name>/test/` or
 * `automations/<name>/test/` fails.
 *
 * `scripts/skill-package-rules.ts` and `scripts/skill-script-lint.ts` hold the file-level rules,
 * each the answer to a SkillEvaluator finding this repo has cleared.
 *
 * `scripts/skill-test-coverage.ts` fails a skill that ships no tests under `tests/`, a test file
 * that defines none, a script no test names, or a test harness copy that differs from the template.
 *
 * `scripts/skill-hygiene.ts` also fails a skill that hardcodes an internal hostname
 * (*.workiva.net, *.atlassian.net, https://*.workiva.com), vendors a third-party bundle (a vendor/
 * directory, minified or bundled JavaScript), or has a script that makes a network call. An
 * existing bundle is allowed one file at a time, with a reason, under
 * `third_party_bundles_allowed` in the config.
 *
 * Frontmatter is parsed with a real YAML parser (the `yaml` npm package), so frontmatter that
 * Claude Code or Cursor would reject fails here too.
 *
 * On pull-request CI, when PR_BASE_SHA and PR_HEAD_SHA are set, also require that:
 * - README.md references every newly added skills/<name>/SKILL.md.
 * - Every skill whose shipped files changed raises `version`, and its `updated`
 *   either changes or is already the UTC date of a commit in the PR, so a second bump
 *   on the same day passes (skip one skill with a `Skill-Version-Skip: <skill>`
 *   commit-message trailer).
 * - The root `package.json` `version` is unchanged. Rosie bumps it after merge, so a
 *   version change in a feature PR double-bumps.
 *
 * Pairing rules (no validator edits for new skills):
 * - Each skill folder should contain `references/process-reference.md`, named in
 *   `SKILL.md`, inside `skills/<skill-folder>/`. A `process-reference.md` left at the
 *   skill root fails (the evaluator rejects it there).
 * - CI-only / single-format skills: add empty file `skills/<name>/.no-process-reference`.
 *
 * Tunables: `scripts/validate_skills.config.json` (optional keys merge onto defaults).
 *
 * Messages quote values the way Python's `repr()` did, so the output reads as it always has.
 *
 * Exit codes:
 *   0 — no errors (warnings may have been printed)
 *   1 — one or more errors
 *   2 — unrecognized command-line arguments
 */

import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';

import { parseDocument } from 'yaml';

import { isRecord } from './json-file.ts';
import { allowlistErrors, hygieneErrors } from './skill-hygiene.ts';
import { packageRuleErrors, shadowCommandErrors } from './skill-package-rules.ts';
import { scriptLintErrors } from './skill-script-lint.ts';
import { coverageErrors } from './skill-test-coverage.ts';

export const REPO_ROOT = join(import.meta.dirname, '..');
export const SKILLS = join(REPO_ROOT, 'skills');
export const CONFIG_PATH = join(REPO_ROOT, 'scripts', 'validate_skills.config.json');
const DUPLICATE_PHRASE_WARNING_PREFIX = 'Duplicate trigger phrase';

export const REF_LINK_RE = /(?<!\/)references\/[A-Za-z0-9_./-]+\.md/;
const MARKDOWN_LINK_RE = /\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
const REFERENCE_MD_NAME_PATTERN = /^[a-z0-9]+(?:_[a-z0-9]+)*\.md$/;
const PROCESS_VERSION_RE = /^\*\*Version:\*\*\s*(\S+)/m;
// Python's `$` also matches before one trailing newline; `\n?$` keeps that.
const VERSION_PATTERN = /^\d+\.\d+\.\d+\n?$/;
const NAME_PATTERN = /^[a-z0-9-]{1,64}\n?$/;
/**
 * Non-global (`m` / `im` flags only), so `.test()` and `.match()` keep no state. To find the next
 * `## ` heading at or after an offset, the way Python's `pattern.search(text, pos)` does, use
 * `nextH2From`.
 */
export const NEXT_H2_RE = /^##[ \t]+/m;
export const CHANGELOG_HEADING_RE = /^##[ \t]+Changelog\s*$/im;
// Global twins of the patterns above, for `matchAll`; keep each pair's source identical.
export const NEXT_H2_SCAN_RE = /^##[ \t]+/gm;
export const CHANGELOG_HEADING_SCAN_RE = /^##[ \t]+Changelog\s*$/gim;
export const REF_LINK_SCAN_RE = /(?<!\/)references\/[A-Za-z0-9_./-]+\.md/g;
const CHANGELOG_HEADER = ['Version', 'Date', 'Author', 'Changes'];
const TABLE_SEPARATOR_CELL_RE = /^:?-{3,}:?$/;
const FENCE_RE = /^\s*(```|~~~)/;
const TRIGGERS_LABEL = 'Triggers:';
const NOT_FOR_LABEL = 'Not for:';
const PROCESS_REFERENCE = 'references/process-reference.md';
const TRIGGER_WINDOW = 60;
const AUTHOR_EMAIL = 'tech-pmo@workiva.com';
const AUTHOR_PATTERN = new RegExp(`^[^<>@]*\\w[^<>@]*<${AUTHOR_EMAIL.replaceAll('.', '\\.')}>$`);
const UPDATED_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const VERSION_SKIP_TRAILER_RE = /^Skill-Version-Skip:[ \t]*([a-z0-9-]+)[ \t]*$/gim;

const WRITE_GATE_HEADING_RE = /^##[ \t]+Write gate[ \t]*$/im;
const WRITE_TARGET_PATTERNS: Readonly<Record<string, RegExp>> = {
  jira: /\bjira\b/i,
  slack: /\bslack\b/i,
  github: /\bgithub\b|\bgh (?:pr|api)\b|\bpull requests?\b/i,
  monday: /\bmonday(?:\.com)?\b/i,
  confluence: /\bconfluence\b/i,
  'google-drive': /\bgoogle (?:drive|docs?)\b/i,
};
const WRITE_APPROVAL_RE = /\b(?:approv\w*|confirm\w*|explicit yes|pre-authoriz\w*)/i;
const WRITE_VERB_RE =
  /\b(?:post|posts|posting|create|creates|creating|transition|transitions|publish|publishes|push|pushes|comment on|open a pr|open a draft pr)\b/i;
const WRITE_NEGATION_RE = /\b(?:never|do not|don't|not|no|draft-only|read-only|without)\b/i;
const RELATED_SKILLS_RE = /^##[ \t]+Related skills.*?(?=^##[ \t]|(?![\s\S]))/gims;

/** The first `## ` heading at or after `pos`, like Python's `NEXT_H2_RE.search(text, pos)`. */
export function nextH2From(text: string, pos = 0): RegExpMatchArray | undefined {
  NEXT_H2_SCAN_RE.lastIndex = pos;
  for (const match of text.matchAll(NEXT_H2_SCAN_RE)) return match;
  return undefined;
}

function matchEnd(match: RegExpMatchArray): number {
  return (match.index ?? 0) + match[0].length;
}

// Python helpers, so messages, lengths and whitespace rules stay the same.

/** Python's `str.isspace()` for one UTF-16 code unit (every Python space is in the BMP). */
function isSpaceCode(code: number): boolean {
  return (
    (code >= 0x09 && code <= 0x0d) ||
    (code >= 0x1c && code <= 0x20) ||
    code === 0x85 ||
    code === 0xa0 ||
    code === 0x1680 ||
    (code >= 0x2000 && code <= 0x200a) ||
    code === 0x2028 ||
    code === 0x2029 ||
    code === 0x202f ||
    code === 0x205f ||
    code === 0x3000
  );
}

/** Python's `str.isspace()` for one character. */
function isSpace(char: string | undefined): boolean {
  return char?.length === 1 && isSpaceCode(char.charCodeAt(0));
}

/** Python's `str.strip()` with no arguments. */
export function pyStrip(text: string): string {
  let start = 0;
  let end = text.length;
  while (start < end && isSpaceCode(text.charCodeAt(start))) start++;
  while (end > start && isSpaceCode(text.charCodeAt(end - 1))) end--;
  return text.slice(start, end);
}

/** Python's `str.lstrip()` with no arguments. */
function pyLstrip(text: string): string {
  let start = 0;
  while (start < text.length && isSpaceCode(text.charCodeAt(start))) start++;
  return text.slice(start);
}

/** Length in code points, like Python's `len(str)`. */
function pyLen(text: string): number {
  return [...text].length;
}

const LINE_BREAKS: ReadonlySet<string> = new Set([
  '\n',
  '\r',
  '\v',
  '\f',
  '\x1c',
  '\x1d',
  '\x1e',
  '\x85',
  '\u2028',
  '\u2029',
]);

/** Python's `str.splitlines()`: every line boundary it knows, no trailing empty line. */
function splitlines(text: string): string[] {
  const lines: string[] = [];
  let start = 0;
  for (let index = 0; index < text.length; index++) {
    if (!LINE_BREAKS.has(text.charAt(index))) continue;
    lines.push(text.slice(start, index));
    if (text[index] === '\r' && text[index + 1] === '\n') index++;
    start = index + 1;
  }
  if (start < text.length) lines.push(text.slice(start));
  return lines;
}

const NON_PRINTABLE_RE = /^[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Cn}\p{Zl}\p{Zp}\p{Zs}]$/u;

function pyStringRepr(value: string): string {
  const quote = value.includes("'") && !value.includes('"') ? '"' : "'";
  let out = quote;
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    if (char === quote || char === '\\') out += `\\${char}`;
    else if (char === '\t') out += '\\t';
    else if (char === '\n') out += '\\n';
    else if (char === '\r') out += '\\r';
    else if (char !== ' ' && NON_PRINTABLE_RE.test(char)) {
      const hex = code.toString(16);
      if (code <= 0xff) out += `\\x${hex.padStart(2, '0')}`;
      else if (code <= 0xffff) out += `\\u${hex.padStart(4, '0')}`;
      else out += `\\U${hex.padStart(8, '0')}`;
    } else out += char;
  }
  return out + quote;
}

/**
 * A JSON number as Python printed it after `json.loads`: an int when JSON wrote no `.` or
 * exponent, otherwise a float in Python's shortest `repr` (exponent form below 1e-4).
 */
function pyNumber(value: number): string {
  const js = String(value);
  if (!/[.e]/.test(js)) return js;
  const [mantissa = '', exponent = '0'] = Math.abs(value).toExponential().split('e');
  const digits = mantissa.replace('.', '');
  const exp = Number(exponent);
  let body: string;
  if (exp >= -4 && exp < 16) {
    if (exp < 0) body = `0.${'0'.repeat(-exp - 1)}${digits}`;
    else if (digits.length <= exp + 1) body = `${digits}${'0'.repeat(exp + 1 - digits.length)}.0`;
    else body = `${digits.slice(0, exp + 1)}.${digits.slice(exp + 1)}`;
  } else {
    const lead = digits.length > 1 ? `${digits[0]}.${digits.slice(1)}` : digits;
    body = `${lead}e${exp < 0 ? '-' : '+'}${String(Math.abs(exp)).padStart(2, '0')}`;
  }
  return (value < 0 ? '-' : '') + body;
}

/** Python's `repr()` of a JSON value (what the YAML parser hands back). */
export function pyRepr(value: unknown): string {
  if (value === null || value === undefined) return 'None';
  if (value === true) return 'True';
  if (value === false) return 'False';
  if (typeof value === 'number') return pyNumber(value);
  if (typeof value === 'string') return pyStringRepr(value);
  if (Array.isArray(value)) return `[${value.map(pyRepr).join(', ')}]`;
  if (isRecord(value)) {
    const items = Object.entries(value).map(([key, item]) => `${pyRepr(key)}: ${pyRepr(item)}`);
    return `{${items.join(', ')}}`;
  }
  return String(value);
}

/** Python's `str()` of a JSON value. */
function pyStr(value: unknown): string {
  return typeof value === 'string' ? value : pyRepr(value);
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function own(mapping: Record<string, unknown>, key: string): unknown {
  return Object.hasOwn(mapping, key) ? mapping[key] : undefined;
}

// File-system helpers that follow pathlib.

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

function isDir(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

/** Text with `\r\n` and lone `\r` read as `\n`, as Python's universal newlines do. */
function readText(path: string): string {
  return readFileSync(path, 'utf8').replace(/\r\n?/g, '\n');
}

/** Orders paths part by part, the way Python sorts `Path` objects. */
function byParts(a: string, b: string): number {
  const left = a.split(sep);
  const right = b.split(sep);
  for (const [index, x] of left.entries()) {
    const y = right[index];
    if (y === undefined) break;
    if (x !== y) return x < y ? -1 : 1;
  }
  return left.length - right.length;
}

/** `sorted(Path(dir).rglob("*"))`: every entry below `dir`, as absolute paths. */
function rglob(dir: string): string[] {
  if (!isDir(dir)) return [];
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .map((rel) => join(dir, rel))
    .sort(byParts);
}

/** `sorted(Path(dir).rglob("*.md"))`, files only. */
function markdownFiles(dir: string): string[] {
  return rglob(dir).filter((path) => path.endsWith('.md') && isFile(path));
}

function posixRelative(from: string, to: string): string {
  return relative(from, to).split(sep).join('/');
}

/** `Path.resolve()`: symlinks resolved as far as the path exists, the rest kept as written. */
function resolveExisting(path: string): string {
  let existing = resolve(path);
  const rest: string[] = [];
  while (!existsSync(existing) && dirname(existing) !== existing) {
    rest.unshift(basename(existing));
    existing = dirname(existing);
  }
  return join(realpathSync(existing), ...rest);
}

/** `Path(base) / tail` as pathlib prints it: `.` and empty parts drop out, `..` stays. */
function pureJoin(base: string, tail: string): string {
  return [base, ...tail.split('/').filter((part) => part !== '' && part !== '.')].join(sep);
}

function skillDirsIn(skillsDir: string): string[] {
  return readdirSync(skillsDir)
    .filter((name) => isDir(join(skillsDir, name)) && isFile(join(skillsDir, name, 'SKILL.md')))
    .sort();
}

export interface ValidateConfig {
  cursor_description_max: number;
  skill_md_max_chars: number;
  description_min_chars: number;
  description_max_chars: number;
  script_lint_exempt: Record<string, string>;
  write_gates: Record<string, string[]>;
  third_party_bundles_allowed: Record<string, string>;
}

function configError(key: string, expected: string): Error {
  return new Error(`validate_skills.config.json \`${key}\` must be ${expected}`);
}

function stringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

export function loadValidateConfig(configPath: string = CONFIG_PATH): ValidateConfig {
  const cfg: ValidateConfig = {
    cursor_description_max: 1024,
    skill_md_max_chars: 15000,
    description_min_chars: 50,
    description_max_chars: 150,
    script_lint_exempt: {},
    write_gates: {},
    third_party_bundles_allowed: {},
  };
  if (!isFile(configPath)) return cfg;
  const raw: unknown = JSON.parse(readFileSync(configPath, 'utf8'));
  if (!isRecord(raw)) throw new Error('validate_skills.config.json must be a JSON object');
  for (const key of [
    'cursor_description_max',
    'skill_md_max_chars',
    'description_min_chars',
    'description_max_chars',
  ] as const) {
    const value = own(raw, key);
    if (value === undefined) continue;
    if (typeof value !== 'number') throw configError(key, 'a number');
    cfg[key] = value;
  }
  const gates = own(raw, 'write_gates');
  if (gates !== undefined) {
    if (!isRecord(gates)) throw configError('write_gates', 'an object of skill name to list');
    const entries = Object.entries(gates);
    const parsed = entries.flatMap(([skill, headings]): [string, string[]][] =>
      stringList(headings) ? [[skill, headings]] : []
    );
    if (parsed.length !== entries.length)
      throw configError('write_gates', 'an object of string lists');
    cfg.write_gates = Object.fromEntries(parsed);
  }
  for (const key of ['third_party_bundles_allowed', 'script_lint_exempt'] as const) {
    const value = own(raw, key);
    if (value === undefined) continue;
    if (!isRecord(value)) throw configError(key, 'an object');
    const entries = Object.entries(value);
    const parsed = entries.flatMap(([path, reason]): [string, string][] =>
      typeof reason === 'string' ? [[path, reason]] : []
    );
    if (parsed.length !== entries.length) throw configError(key, 'an object of strings');
    cfg[key] = Object.fromEntries(parsed);
  }
  return cfg;
}

/** Single-format skills ship `skills/<name>/.no-process-reference` (empty marker). */
export function dualFormatExempt(skillDir: string, skillsDir: string = SKILLS): boolean {
  return isFile(join(skillsDir, skillDir, '.no-process-reference'));
}

export function splitFrontmatterRaw(text: string): [string | null, string] {
  if (!text.startsWith('---')) return [null, text];
  const rest = text.slice(3).replace(/^\n+/, '');
  for (const separator of ['\n---\n', '\r\n---\r\n', '\n---', '\r\n---']) {
    const index = rest.indexOf(separator);
    if (index !== -1) return [rest.slice(0, index), rest.slice(index + separator.length)];
  }
  return [null, text];
}

/** Parse YAML into plain JSON values; `[value, null]` or `[null, error message]`. */
function loadYaml(text: string): [unknown, string | null] {
  const doc = parseDocument(text, { prettyErrors: false, uniqueKeys: true });
  if (doc.errors.length) return [null, doc.errors.map((err) => err.message).join('; ')];
  // The JSON round trip matches what the validator always saw: `.inf` and `.nan` become null.
  const plain: unknown = doc.toJS();
  const roundTripped: unknown = JSON.parse(JSON.stringify(plain ?? null));
  return [roundTripped, null];
}

function frontmatterFromParse(value: unknown, error: string | null): Record<string, unknown> {
  if (error) throw new Error(`Frontmatter is not valid YAML: ${error}`);
  if (!isRecord(value)) throw new Error('Frontmatter must be a YAML mapping of keys to values');
  return value;
}

/** Return [parsed frontmatter, body]. Throws when the YAML is invalid. */
export function splitFrontmatter(text: string): [Record<string, unknown> | null, string] {
  const [fmText, body] = splitFrontmatterRaw(text);
  if (fmText === null) return [null, text];
  return [frontmatterFromParse(...loadYaml(fmText)), body];
}

/**
 * Parse `Triggers: "a", "b". Summary. Not for: ...` out of a description.
 *
 * Returns [phrases, notForSentence, error]. The description starts with the `Triggers:` list
 * (some harnesses show only the first ~60 characters of a description, so the trigger comes
 * first). The list must be double-quoted phrases separated by commas and closed with a period; a
 * sentence on what the skill does follows it, then an optional `Not for:` sentence.
 */
export function parseTriggers(description: string): [string[], string | null, string | null] {
  const count = description.split(TRIGGERS_LABEL).length - 1;
  if (count === 0) {
    return [[], null, 'description must include a `Triggers: "phrase one", "phrase two".` list'];
  }
  if (count > 1)
    return [[], null, `description has ${count} \`Triggers:\` labels; use exactly one`];

  if (!pyLstrip(description).startsWith(TRIGGERS_LABEL)) {
    return [
      [],
      null,
      'description must start with the `Triggers:` list ' +
        '(some harnesses show only the first ~60 characters of a description)',
    ];
  }

  const malformed =
    '`Triggers:` must be followed by comma-separated double-quoted phrases ' +
    'ending with a period, e.g. Triggers: "phrase one", "phrase two".';
  const text = description.slice(description.indexOf(TRIGGERS_LABEL) + TRIGGERS_LABEL.length);
  const phrases: string[] = [];
  let i = 0;
  for (;;) {
    while (i < text.length && isSpace(text[i])) i++;
    if (i >= text.length || text[i] !== '"') return [[], null, malformed];
    const end = text.indexOf('"', i + 1);
    if (end === -1) return [[], null, malformed];
    const phrase = pyStrip(text.slice(i + 1, end));
    if (!phrase) return [[], null, '`Triggers:` contains an empty phrase'];
    if (phrases.length === 0) {
      const firstPhraseEnd = pyLen(
        description.slice(0, description.length - text.length + end + 1)
      );
      if (firstPhraseEnd > TRIGGER_WINDOW) {
        return [
          [],
          null,
          `the first trigger phrase ends at character ${firstPhraseEnd}; it must end ` +
            `within the first ${TRIGGER_WINDOW} characters of the description ` +
            '(some harnesses show only that much), so shorten it or lead with a shorter phrase',
        ];
      }
    }
    phrases.push(phrase);
    i = end + 1;
    while (i < text.length && isSpace(text[i])) i++;
    if (i < text.length && text[i] === ',') {
      i++;
      continue;
    }
    if (i < text.length && text[i] === '.') {
      i++;
      break;
    }
    return [[], null, malformed];
  }

  const rest = pyStrip(text.slice(i));
  const labelAt = rest.indexOf(NOT_FOR_LABEL);
  const summary = labelAt === -1 ? rest : rest.slice(0, labelAt);
  if (!pyStrip(summary)) {
    return [
      [],
      null,
      'description needs a sentence on what the skill does after the `Triggers:` list',
    ];
  }
  return [phrases, labelAt === -1 ? null : rest.slice(labelAt), null];
}

/** Check that SKILL.md links to `references/process-reference.md`. */
export function skillBodyLinksProcess(body: string): boolean {
  return body.includes(PROCESS_REFERENCE);
}

const SELF_SKILL_LINK = /(?<![A-Za-z0-9_/.-])\.\.\/SKILL\.md/;

/** Check that process-reference.md links to its own `../SKILL.md` (not a cross-skill reference). */
export function processLinksSkill(processText: string): boolean {
  return SELF_SKILL_LINK.test(processText);
}

/** Blank out fenced code blocks so example headings inside them are ignored. */
function withoutFencedCode(text: string): string {
  const out: string[] = [];
  let fence: string | null = null;
  for (const line of splitlines(text)) {
    const match = line.match(FENCE_RE);
    if (fence === null && match) {
      fence = match[1] ?? '';
      out.push('');
      continue;
    }
    if (fence !== null) {
      if (pyStrip(line).startsWith(fence)) fence = null;
      out.push('');
      continue;
    }
    out.push(line);
  }
  return out.join('\n');
}

export function countChangelogHeadings(text: string): number {
  return [...withoutFencedCode(text).matchAll(CHANGELOG_HEADING_SCAN_RE)].length;
}

function splitTableRow(line: string): string[] | null {
  const stripped = pyStrip(line);
  if (!(stripped.startsWith('|') && stripped.endsWith('|') && stripped.length >= 2)) return null;
  return stripped
    .slice(1, -1)
    .split(/(?<!\\)\|/)
    .map((cell) => pyStrip(cell));
}

function semverKey(version: string): [number, number, number] {
  const [major = 0, minor = 0, patch = 0] = version.split('.').map((part) => Number(part));
  return [major, minor, patch];
}

function compareSemver(a: string, b: string): number {
  const left = semverKey(a);
  const right = semverKey(b);
  for (let index = 0; index < 3; index++) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

/** `datetime.date.fromisoformat` on a string that already looks like YYYY-MM-DD. */
function isIsoDate(value: string): boolean {
  if (!UPDATED_PATTERN.test(value)) return false;
  const [year = 0, month = 0, day = 0] = value.split('-').map((part) => Number(part));
  if (year < 1 || month < 1 || month > 12 || day < 1) return false;
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1] ?? 0;
  return day <= days;
}

export interface ChangelogRow {
  version: string;
  date: string;
  author: string;
  changes: string;
}

/**
 * Parse the `## Changelog` pipe table.
 *
 * Returns [rows, errors]; rows is null when the section or table is missing.
 */
export function parseChangelog(processText: string): [ChangelogRow[] | null, string[]] {
  const text = withoutFencedCode(processText);
  const match = text.match(CHANGELOG_HEADING_RE);
  if (!match) return [null, ['process-reference.md must include a `## Changelog` section']];
  const next = nextH2From(text, matchEnd(match));
  const section = text.slice(matchEnd(match), next ? next.index : text.length);

  const table: string[] = [];
  for (const line of splitlines(section)) {
    if (pyStrip(line).startsWith('|')) table.push(line);
    else if (table.length) break;
  }
  const [headerLine, separatorLine] = table;
  if (headerLine === undefined || separatorLine === undefined) {
    return [null, ['`## Changelog` must contain a pipe table (header, separator, rows)']];
  }

  const errors: string[] = [];
  const header = splitTableRow(headerLine);
  if (JSON.stringify(header) !== JSON.stringify(CHANGELOG_HEADER)) {
    errors.push(
      'Changelog header must be exactly `| Version | Date | Author | Changes |` ' +
        `(got ${pyRepr(pyStrip(headerLine))})`
    );
  }
  const separator = splitTableRow(separatorLine) ?? [];
  if (!separator.length || !separator.every((cell) => TABLE_SEPARATOR_CELL_RE.test(cell))) {
    errors.push('Changelog table is missing its `| --- | --- | --- | --- |` separator row');
  }

  const rows: ChangelogRow[] = [];
  for (const line of table.slice(2)) {
    const cells = splitTableRow(line) ?? [];
    if (cells.length !== CHANGELOG_HEADER.length) {
      errors.push(`Changelog row must have 4 cells: ${pyRepr(pyStrip(line))}`);
      continue;
    }
    const [version = '', date = '', author = '', changes = ''] = cells;
    if (!VERSION_PATTERN.test(version)) {
      errors.push(`Changelog version ${pyRepr(version)} is not semver X.Y.Z`);
      continue;
    }
    if (!isIsoDate(date)) {
      errors.push(`Changelog row ${version}: Date must be YYYY-MM-DD (got ${pyRepr(date)})`);
    }
    if (['', '—', '-', '–'].includes(author)) {
      errors.push(`Changelog row ${version}: Author is empty (use TPM Skills Repository)`);
    }
    if (!changes) errors.push(`Changelog row ${version}: Changes is empty`);
    rows.push({ version, date, author, changes });
  }

  if (!rows.length) errors.push('Changelog table has no version rows');
  for (let index = 1; index < rows.length; index++) {
    const prev = rows[index - 1];
    const cur = rows[index];
    if (prev === undefined || cur === undefined) continue;
    if (compareSemver(cur.version, prev.version) >= 0) {
      errors.push(
        'Changelog rows must be newest version first (strictly descending): ' +
          `${prev.version} is followed by ${cur.version}`
      );
    }
  }
  return [rows, errors];
}

/**
 * True when a path below the skill folder sits in a lowercase `evals/` directory.
 *
 * Matches the packer: the `package.json` `files` negations are case-sensitive, so
 * `Evals/` is not skipped here (see `evalsCaseErrors`).
 */
export function underEvals(relParts: readonly string[]): boolean {
  return relParts.includes('evals');
}

/** Reject `Evals/`, `EVALS/`, and other mixed-case `evals` directories in a skill folder. */
export function evalsCaseErrors({
  skillDir,
  skillsDir = SKILLS,
  repoRoot = REPO_ROOT,
}: {
  skillDir: string;
  skillsDir?: string;
  repoRoot?: string;
}): string[] {
  return rglob(join(skillsDir, skillDir))
    .filter((path) => {
      const name = basename(path);
      return isDir(path) && name.toLowerCase() === 'evals' && name !== 'evals';
    })
    .map(
      (path) =>
        `[${skillDir}] Directory ${posixRelative(repoRoot, path)} must be named lowercase ` +
        '`evals/`: the release tarball excludes only lowercase `evals/`, so rename it'
    );
}

/** Require relative Markdown links in a skill package to resolve in the repository. */
export function validateRelativeMarkdownLinks({
  skillDir,
  errors,
  skillsDir = SKILLS,
  repoRoot = REPO_ROOT,
}: {
  skillDir: string;
  errors: string[];
  skillsDir?: string;
  repoRoot?: string;
}): void {
  const pkg = join(skillsDir, skillDir);
  for (const source of markdownFiles(pkg)) {
    if (underEvals(relative(pkg, source).split(sep))) continue;
    const text = readText(source);
    for (const match of text.matchAll(MARKDOWN_LINK_RE)) {
      const rawTarget = match[1] ?? '';
      if (
        ['#', 'http://', 'https://', 'mailto:', 'data:', '/'].some((p) => rawTarget.startsWith(p))
      ) {
        continue;
      }
      const targetPath = rawTarget.split('#', 1)[0] ?? '';
      const target = resolveExisting(join(dirname(source), targetPath));
      const sourceRel = posixRelative(repoRoot, source);
      if (target !== repoRoot && !target.startsWith(repoRoot + sep)) {
        errors.push(
          `[${skillDir}] Markdown link escapes the repository in ${sourceRel}: ${rawTarget}`
        );
        continue;
      }
      if (!isFile(target)) {
        errors.push(
          `[${skillDir}] Broken Markdown link in ${sourceRel}: ` +
            `${rawTarget} (expected file ${target})`
        );
      }
    }
  }
}

function h2Section(body: string, headingRe: RegExp): string | null {
  const match = body.match(headingRe);
  if (!match) return null;
  const next = nextH2From(body, matchEnd(match));
  return body.slice(matchEnd(match), next ? next.index : body.length);
}

const SENTENCE_BREAK_RE = /(?<=[.!?])\s+|\n/;

/** Targets named in a sentence that also uses a write verb, ignoring code, Related skills, and changelogs. */
export function suspectedWriteTargets(text: string): Set<string> {
  let scanned = withoutFencedCode(text);
  const changelog = scanned.match(CHANGELOG_HEADING_RE);
  if (changelog) {
    const next = nextH2From(scanned, matchEnd(changelog));
    scanned = scanned.slice(0, changelog.index) + (next ? scanned.slice(next.index) : '');
  }
  scanned = scanned.replace(RELATED_SKILLS_RE, '');
  const targets = new Set<string>();
  for (const sentence of scanned.split(SENTENCE_BREAK_RE)) {
    if (!WRITE_VERB_RE.test(sentence) || WRITE_NEGATION_RE.test(sentence)) continue;
    for (const [target, pattern] of Object.entries(WRITE_TARGET_PATTERNS)) {
      if (pattern.test(sentence)) targets.add(target);
    }
  }
  return targets;
}

// Capital `I` only, and not `I.` (so "I.e." passes); lowercase `us` only (so "US" passes); the
// other words in any case. Each word may carry a contraction suffix: I'm, you're, we've, they'd, we'll.
export const SECOND_PERSON_RE = new RegExp(
  "(?<![\\p{L}\\p{N}_'\\u2019])(?:" +
    "I(?:['\\u2019](?:[mM]|[lL][lL]|[vV][eE]|[dD])|(?![.\\p{L}\\p{N}_'\\u2019]))" +
    '|(?:[mM][eE]|[mM][yY]|[wW][eE]|[oO][uU][rR]|[yY][oO][uU]|[yY][oO][uU][rR])' +
    "(?:['\\u2019](?:[rR][eE]|[vV][eE]|[dD]|[lL][lL]|[mM]))?" +
    "|us(?:['\\u2019](?:[lL][lL]|[dD]))?" +
    ")(?![\\p{L}\\p{N}_'\\u2019])",
  'gu'
);
const INLINE_CODE_RE = /`[^`\n]*`/g;
const SCRIPTS_TABLE_HEADING_RE = /^##[ \t]+Available Scripts[ \t]*$/m;
const SCRIPTS_TABLE_HEADER_RE = /^\|[ \t]*Script[ \t]*\|[ \t]*Purpose[ \t]*\|/m;
const LEGACY_TEST_PARENTS = ['skills', 'automations'];
const ERROR_HANDLING_TERMS = [
  'error',
  'errors',
  'exception',
  'exceptions',
  'invalid',
  'fail',
  'fails',
  'failed',
  'failure',
  'failures',
  'failing',
  'validate',
  'validates',
  'validated',
  'validating',
  'validation',
  'validations',
];
const ERROR_HANDLING_RE = new RegExp(`(?<!\\w)(?:${ERROR_HANDLING_TERMS.join('|')})(?!\\w)`, 'i');
const INSTRUCTION_VERBS = [
  'use',
  'call',
  'run',
  'execute',
  'pass',
  'set',
  'add',
  'mark',
  'update',
  'keep',
];
const INSTRUCTION_VERB_RE = new RegExp(`(?<!\\w)(?:${INSTRUCTION_VERBS.join('|')})(?!\\w)`, 'i');

/** First- and second-person words in a description, trigger phrases included. */
export function descriptionPersonErrors(description: string): string[] {
  const found = [
    ...new Set([...description.matchAll(SECOND_PERSON_RE)].map((m) => m[0].toLowerCase())),
  ].sort();
  if (found.length === 0) return [];
  return [
    'description uses first- or second-person words (' +
      found.map((word) => pyRepr(word)).join(', ') +
      '); write it in the third person, trigger phrases included',
  ];
}

/** Troubleshooting says what to do on an error; Instructions use imperative action verbs. */
export function bodyGuidanceErrors(body: string): string[] {
  const text = withoutFencedCode(body);
  const errors: string[] = [];
  const troubleshooting = h2Section(text, /^##[ \t]+Troubleshooting[ \t]*$/m);
  if (troubleshooting !== null && !ERROR_HANDLING_RE.test(troubleshooting)) {
    errors.push(
      'SKILL.md `## Troubleshooting` never mentions an error or validation (use a word ' +
        'such as error, fail, invalid or validate): say what to do when a tool call fails ' +
        'or the data fails validation'
    );
  }
  const instructions = h2Section(text, /^##[ \t]+Instructions[ \t]*$/m);
  if (instructions !== null && !INSTRUCTION_VERB_RE.test(instructions)) {
    errors.push(
      'SKILL.md `## Instructions` has no action verb (use, call, run, execute, pass, set, ' +
        'add, mark, update or keep); write the steps as imperatives'
    );
  }
  return errors;
}

export function skillMdSizeErrors(text: string, maxChars: number): string[] {
  const length = pyLen(text);
  if (length <= maxChars) return [];
  return [
    `SKILL.md is ${length} characters, over the ${maxChars} limit ` +
      '(scripts/validate_skills.config.json: skill_md_max_chars); ' +
      'move long-form detail into a file under references/',
  ];
}

/** A skill that ships `scripts/` lists every script file in `## Available Scripts`. */
export function scriptsTableErrors(skillPath: string, body: string): string[] {
  const scriptsDir = join(skillPath, 'scripts');
  if (!isDir(scriptsDir)) return [];
  const shipped = rglob(scriptsDir)
    .filter((path) => isFile(path) && !path.split(sep).includes('__pycache__'))
    .map((path) => posixRelative(skillPath, path))
    .sort();
  if (shipped.length === 0) return [];
  const section = h2Section(withoutFencedCode(body), SCRIPTS_TABLE_HEADING_RE);
  if (section === null) {
    return ['SKILL.md has no `## Available Scripts` section listing the files under scripts/'];
  }
  if (!SCRIPTS_TABLE_HEADER_RE.test(section)) {
    return ['`## Available Scripts` needs a `| Script | Purpose |` table'];
  }
  return shipped
    .filter((rel) => !section.includes(rel))
    .map((rel) => `\`## Available Scripts\` does not list ${rel}`);
}

/** Whether `text` names `fileName` as a whole token: not glued to a word character, `.` or `-` before it, or a word character or `-` after it. */
function namesFile(text: string, fileName: string): boolean {
  for (let at = text.indexOf(fileName); at !== -1; at = text.indexOf(fileName, at + 1)) {
    const before = text.charAt(at - 1);
    const after = text.charAt(at + fileName.length);
    if (!/[\w.-]/.test(before) && !/[\w-]/.test(after)) return true;
  }
  return false;
}

/** SKILL.md is the only hub: it names every reference file, and reference files link only to it. */
export function referenceHubErrors(skillPath: string, body: string): string[] {
  const refsDir = join(skillPath, 'references');
  if (!isDir(refsDir)) return [];
  const skillMd = resolveExisting(join(skillPath, 'SKILL.md'));
  const errors: string[] = [];
  for (const ref of markdownFiles(refsDir)) {
    const rel = posixRelative(skillPath, ref);
    if (underEvals(relative(refsDir, ref).split(sep))) continue;
    if (!namesFile(body, basename(ref))) {
      errors.push(`SKILL.md does not name ${rel}`);
    }
    const text = withoutFencedCode(readText(ref)).replace(INLINE_CODE_RE, '');
    for (const match of text.matchAll(MARKDOWN_LINK_RE)) {
      const raw = match[1] ?? '';
      const filePart = raw.split('#')[0] ?? '';
      if (/^[a-z][a-z0-9+.-]*:/.test(raw) || !filePart.endsWith('.md')) continue;
      if (resolveExisting(join(dirname(ref), filePart)) !== skillMd) {
        errors.push(
          `${rel} links to ${raw}; a reference file links only to ` +
            '../SKILL.md, so name other files in code spans instead'
        );
      }
    }
  }
  return errors;
}

/** `process-reference.md` moved into `references/`: the evaluator rejects it at a skill root. */
export function legacyProcessReferenceErrors(skillsDir: string = SKILLS): string[] {
  return skillDirsIn(skillsDir)
    .filter((name) => isFile(join(skillsDir, name, 'process-reference.md')))
    .map(
      (name) =>
        `skills/${name}/process-reference.md is the old location; move it to ${PROCESS_REFERENCE}`
    );
}

/** `test/` was renamed `tests/`: the evaluator rejects `test/` at a skill root. */
export function legacyTestDirErrors(repoRoot: string = REPO_ROOT): string[] {
  const errors: string[] = [];
  for (const parent of LEGACY_TEST_PARENTS) {
    const parentDir = join(repoRoot, parent);
    if (!isDir(parentDir)) continue;
    for (const name of readdirSync(parentDir).sort()) {
      if (isDir(join(parentDir, name, 'test'))) {
        errors.push(`${parent}/${name}/test/ is the old name; rename it to tests/`);
      }
    }
  }
  return errors;
}

/** Every Markdown file under `references/` (process-reference.md included), keyed by skill-relative path. */
export function skillReferenceTexts(skillPath: string): Record<string, string> {
  const paths = markdownFiles(join(skillPath, 'references'));
  const texts: Record<string, string> = {};
  for (const path of paths) {
    if (isFile(path)) texts[posixRelative(skillPath, path)] = readText(path);
  }
  return texts;
}

const REQUIRED_SKILL_HEADINGS: ReadonlyArray<readonly [string, RegExp]> = [
  ['## Purpose', /^##[ \t]+Purpose[ \t]*$/m],
  ['## Task detection', /^##[ \t]+Task detection[ \t]*$/m],
  ['## Prerequisites', /^##[ \t]+Prerequisites[ \t]*$/m],
  ['## Instructions', /^##[ \t]+Instructions[ \t]*$/m],
  ['## Examples', /^##[ \t]+Examples[ \t]*$/m],
  ['## Quality rules', /^##[ \t]+Quality rules[ \t]*$/m],
  ['## Troubleshooting', /^##[ \t]+Troubleshooting[ \t]*$/m],
  ['## Limitations', /^##[ \t]+Limitations[ \t]*$/m],
];
const LIST_ITEM_RE = /^[ \t]*(?:[-*+]|\d+\.)[ \t]+\S/m;
const REQUIRED_PROCESS_HEADINGS: ReadonlyArray<readonly [string, RegExp]> = [
  ['## Common failure modes', /^##[ \t]+Common failure modes[ \t]*$/m],
  ['## Related skills', /^##[ \t]+Related skills[ \t]*$/m],
];
const CROSS_SKILL_FILE = /\.\.\/(tpm-[a-z0-9-]+)\/(?:references|scripts)\//g;

/** Sections every paired skill keeps (templates/skill/), in sentence case. */
export function structureErrors(skillBody: string, procText: string): string[] {
  const body = withoutFencedCode(skillBody);
  const proc = withoutFencedCode(procText);
  const errors: string[] = [];
  for (const [label, headingRe] of REQUIRED_SKILL_HEADINGS) {
    if (!headingRe.test(body)) {
      errors.push(`SKILL.md has no \`${label}\` section (see templates/skill/SKILL.md)`);
      continue;
    }
    const text = h2Section(body, headingRe) ?? '';
    if (!pyStrip(text)) {
      errors.push(`SKILL.md \`${label}\` section is empty`);
    } else if (label === '## Instructions' && !LIST_ITEM_RE.test(text)) {
      errors.push(
        'SKILL.md `## Instructions` needs a numbered or bulleted list before the next ' +
          '`##` heading (evaluators read only that part)'
      );
    }
  }
  errors.push(
    ...REQUIRED_PROCESS_HEADINGS.filter(([, headingRe]) => !headingRe.test(proc)).map(
      ([label]) =>
        `process-reference.md has no \`${label}\` section (see templates/skill/${PROCESS_REFERENCE})`
    )
  );
  return errors;
}

/** A skill ships alone, so it may link a sibling's SKILL.md but never read its files. */
export function crossSkillFileErrors({
  skillDir,
  body,
  referenceTexts,
}: {
  skillDir: string;
  body: string;
  referenceTexts: Record<string, string>;
}): string[] {
  const errors: string[] = [];
  for (const [rel, text] of Object.entries({ 'SKILL.md': body, ...referenceTexts })) {
    for (const match of text.matchAll(CROSS_SKILL_FILE)) {
      if (match[1] !== skillDir) {
        errors.push(
          `${rel} reads \`${match[0]}\` from another skill; copy what it needs into ` +
            'this skill (wrap shared text in `<!-- shared-block:NAME -->` markers)'
        );
      }
    }
  }
  return errors;
}

/** Errors for a declared writer without a `## Write gate`; warnings for an undeclared one. */
export function writeGateFindings({
  prefix,
  body,
  targets,
  referenceTexts = {},
}: {
  prefix: string;
  body: string;
  targets: readonly string[] | null | undefined;
  referenceTexts?: Record<string, string>;
}): [string[], string[]] {
  const errors: string[] = [];
  const warnings: string[] = [];
  const section = h2Section(body, WRITE_GATE_HEADING_RE);
  const configHint = 'scripts/validate_skills.config.json `write_gates`';
  if (targets === null || targets === undefined) {
    if (section !== null) {
      errors.push(
        `${prefix} SKILL.md has a \`## Write gate\` section but is not listed in ${configHint}`
      );
      return [errors, warnings];
    }
    const found: Array<[string, Set<string>]> = [['SKILL.md', suspectedWriteTargets(body)]];
    for (const [name, text] of Object.entries(referenceTexts)) {
      found.push([name, suspectedWriteTargets(text)]);
    }
    const suspected = [...new Set(found.flatMap(([, hits]) => [...hits]))].sort();
    if (suspected.length) {
      const where = found
        .filter(([, hits]) => hits.size)
        .map(([name]) => name)
        .join(', ');
      warnings.push(
        `${prefix} may write to ${suspected.join(', ')} (steps in ${where}). If it does, list it ` +
          `in ${configHint} and add a \`## Write gate\` section to SKILL.md; if not, reword the step`
      );
    }
    return [errors, warnings];
  }
  for (const target of targets) {
    if (!Object.hasOwn(WRITE_TARGET_PATTERNS, target)) {
      errors.push(
        `${prefix} ${configHint} names unknown target ${pyRepr(target)} ` +
          `(use one of: ${Object.keys(WRITE_TARGET_PATTERNS).join(', ')})`
      );
    }
  }
  if (section === null) {
    errors.push(
      `${prefix} SKILL.md needs a \`## Write gate\` section: it writes to ${targets.join(', ')} ` +
        `(${configHint}). State what it writes and the dry run or confirmation it waits for`
    );
    return [errors, warnings];
  }
  for (const target of targets) {
    const pattern = Object.hasOwn(WRITE_TARGET_PATTERNS, target)
      ? WRITE_TARGET_PATTERNS[target]
      : undefined;
    if (pattern && !pattern.test(section)) {
      errors.push(`${prefix} \`## Write gate\` does not name ${target}, which ${configHint} lists`);
    }
  }
  if (!WRITE_APPROVAL_RE.test(section)) {
    errors.push(
      `${prefix} \`## Write gate\` must state the approval step (approve, confirm, explicit yes, ` +
        'or pre-authorized) the skill waits for before writing'
    );
  }
  return [errors, warnings];
}

/** Return the set of skill dirs that have a co-located process-reference.md. */
export function discoverSkillsWithProcess(
  errors: string[],
  skillsDir: string = SKILLS
): Set<string> {
  const hasProcess = new Set<string>();
  for (const skillDir of skillDirsIn(skillsDir)) {
    if (isFile(join(skillsDir, skillDir, PROCESS_REFERENCE))) {
      hasProcess.add(skillDir);
    } else if (!dualFormatExempt(skillDir, skillsDir)) {
      errors.push(
        `[${skillDir}] Missing \`skills/${skillDir}/${PROCESS_REFERENCE}\`. ` +
          'Add a process reference doc (see CONTRIBUTING.md), or add ' +
          `\`skills/${skillDir}/.no-process-reference\` if this skill is intentionally ` +
          'single-format (CI-only).'
      );
    }
  }
  return hasProcess;
}

/** Check description rules; return its trigger phrases. */
function validateDescription({
  prefix,
  desc,
  descMax,
  requireTriggers,
  errors,
  descMin = 0,
  descTargetMax = null,
}: {
  prefix: string;
  desc: unknown;
  descMax: number;
  requireTriggers: boolean;
  errors: string[];
  descMin?: number;
  descTargetMax?: number | null;
}): string[] {
  if (typeof desc !== 'string' || !pyStrip(desc)) {
    errors.push(`${prefix} description must be a non-empty string`);
    return [];
  }
  if (pyLen(desc) > descMax) {
    errors.push(
      `${prefix} description length ${pyLen(desc)} exceeds ` +
        `${descMax} (see scripts/validate_skills.config.json: cursor_description_max)`
    );
  } else if (descTargetMax !== null && pyLen(desc) > descTargetMax) {
    errors.push(
      `${prefix} description is ${pyLen(desc)} characters; the SkillEvaluator recommends ` +
        `${descMin}-${descTargetMax}, so it must be ${descTargetMax} or fewer ` +
        '(scripts/validate_skills.config.json: description_max_chars). Keep the Triggers list, ' +
        'one sentence and a short `Not for:` sentence; move extra triggers and detail into ' +
        '## Purpose and ## Task detection'
    );
  }
  if (pyLen(pyStrip(desc)) < descMin) {
    errors.push(
      `${prefix} description is ${pyLen(pyStrip(desc))} characters; it must be at least ` +
        `${descMin} (scripts/validate_skills.config.json: description_min_chars)`
    );
  }
  if (desc.includes('<') || desc.includes('>')) {
    errors.push(`${prefix} description must not contain \`<\` or \`>\``);
  }
  errors.push(...descriptionPersonErrors(desc).map((err) => `${prefix} ${err}`));
  if (!requireTriggers) return [];
  errors.push(...shadowCommandErrors(desc).map((err) => `${prefix} ${err}`));
  const [phrases, notFor, triggerError] = parseTriggers(desc);
  if (triggerError) {
    errors.push(`${prefix} ${triggerError}`);
    return [];
  }
  if (!notFor || !pyStrip(notFor.slice(NOT_FOR_LABEL.length))) {
    errors.push(
      `${prefix} description must end with a short \`${NOT_FOR_LABEL} <nearest sibling case>.\` ` +
        'sentence (SkillEvaluator flags a broad description with no negative trigger)'
    );
  }
  const seen = new Set<string>();
  for (const phrase of phrases) {
    const key = phrase.toLowerCase();
    if (seen.has(key)) errors.push(`${prefix} Trigger phrase ${pyRepr(phrase)} is listed twice`);
    seen.add(key);
  }
  return phrases;
}

function validateChangelog({
  prefix,
  pkg,
  procText,
  skillVersion,
  updated,
  errors,
}: {
  prefix: string;
  pkg: string;
  procText: string;
  skillVersion: string | null;
  updated: string | null;
  errors: string[];
}): void {
  const headingFiles: string[] = [];
  for (const path of markdownFiles(pkg)) {
    const parts = relative(pkg, path).split(sep);
    if (!parts.includes('tests') && !underEvals(parts)) {
      const count = countChangelogHeadings(readText(path));
      for (let index = 0; index < count; index++) headingFiles.push(parts.join('/'));
    }
  }
  if (headingFiles.length > 1) {
    errors.push(
      `${prefix} Skill package has ${headingFiles.length} \`## Changelog\` sections ` +
        `(${headingFiles.join(', ')}); keep exactly one, in process-reference.md`
    );
  }

  const [rows, parsedErrors] = parseChangelog(procText);
  let changelogErrors = parsedErrors;
  if (rows === null && skillVersion) {
    changelogErrors = changelogErrors.map(
      (err) => `${err}, with a row for version ${skillVersion}`
    );
  }
  errors.push(...changelogErrors.map((err) => `${prefix} ${err}`));
  if (rows === null || !skillVersion || !VERSION_PATTERN.test(skillVersion)) return;
  const current = rows.find((row) => row.version === skillVersion);
  if (current === undefined) {
    errors.push(`${prefix} process-reference.md Changelog has no row for version ${skillVersion}`);
    return;
  }
  const newest = rows[0];
  if (newest !== undefined && newest.version !== skillVersion) {
    errors.push(
      `${prefix} Changelog top row is ${newest.version}; the newest row must be ` +
        `the current version ${skillVersion}`
    );
  }
  if (updated && current.date !== updated) {
    errors.push(
      `${prefix} Changelog row ${skillVersion} Date ${current.date} must equal ` +
        `frontmatter updated ${updated}`
    );
  }
}

function metadataErrors(prefix: string, fm: Record<string, unknown>): string[] {
  const errors: string[] = [];
  for (const key of ['author', 'tags']) {
    if (Object.hasOwn(fm, key)) {
      errors.push(
        `${prefix} Frontmatter ${key} must sit under the metadata: mapping, not at the top level`
      );
    }
  }
  const hasMetadata = Object.hasOwn(fm, 'metadata');
  const metadata = own(fm, 'metadata');
  if (!hasMetadata) {
    errors.push(
      `${prefix} Frontmatter missing required key: metadata (a mapping with author and tags)`
    );
  } else if (!isRecord(metadata)) {
    errors.push(`${prefix} Frontmatter metadata must be a mapping`);
  }
  const meta = isRecord(metadata) ? metadata : {};
  const author = own(meta, 'author');
  if (hasMetadata && !Object.hasOwn(meta, 'author')) {
    errors.push(
      `${prefix} Frontmatter missing required key: metadata.author ` +
        `(use author: TPM Skills Repository <${AUTHOR_EMAIL}> for product skills)`
    );
  } else if (Object.hasOwn(meta, 'author') && (typeof author !== 'string' || !pyStrip(author))) {
    errors.push(`${prefix} Frontmatter metadata.author must be a non-empty string`);
  } else if (
    author !== undefined &&
    author !== null &&
    !AUTHOR_PATTERN.test(pyStrip(String(author)))
  ) {
    errors.push(
      `${prefix} Frontmatter metadata.author ${pyRepr(author)} must be a name plus the ` +
        `contact address in the form 'Name <${AUTHOR_EMAIL}>' ` +
        '(the skill evaluator flags an author with no email)'
    );
  }
  const tags = own(meta, 'tags');
  if (hasMetadata && !Object.hasOwn(meta, 'tags')) {
    errors.push(
      `${prefix} Frontmatter missing required key: metadata.tags ` +
        '(YAML list of discovery keywords)'
    );
  } else if (Object.hasOwn(meta, 'tags') && (!Array.isArray(tags) || !tags.length)) {
    errors.push(`${prefix} Frontmatter metadata.tags must include at least one keyword`);
  } else if (
    Object.hasOwn(meta, 'tags') &&
    Array.isArray(tags) &&
    !tags.every((tag) => typeof tag === 'string' && pyStrip(tag))
  ) {
    errors.push(`${prefix} Frontmatter metadata.tags must be non-empty strings`);
  }
  return errors;
}

export interface CollectOptions {
  strictDuplicateTriggers?: boolean;
  repoRoot?: string;
  skillsDir?: string;
  configPath?: string;
}

export function collectErrorsAndWarnings(options: CollectOptions = {}): {
  errors: string[];
  warnings: string[];
} {
  const repoRoot = options.repoRoot ?? REPO_ROOT;
  const skillsDir = options.skillsDir ?? join(repoRoot, 'skills');
  const configPath = options.configPath ?? join(repoRoot, 'scripts', 'validate_skills.config.json');
  const errors: string[] = [];
  let warnings: string[] = [];
  const cfg = loadValidateConfig(configPath);
  const descMax = Math.trunc(Number(cfg.cursor_description_max));
  const skillMdMax = Math.trunc(Number(cfg.skill_md_max_chars));
  const descMin = Math.trunc(Number(cfg.description_min_chars));
  const descTargetMax = Math.trunc(Number(cfg.description_max_chars));
  errors.push(...legacyTestDirErrors(repoRoot));

  if (!isDir(skillsDir)) {
    errors.push(`Missing skills directory: ${skillsDir}`);
    return { errors, warnings };
  }
  errors.push(...legacyProcessReferenceErrors(skillsDir));

  const skillDirs = skillDirsIn(skillsDir);
  const skillsWithProcess = discoverSkillsWithProcess(errors, skillsDir);

  for (const name of Object.keys(cfg.write_gates)
    .filter((n) => !skillDirs.includes(n))
    .sort()) {
    errors.push(
      `scripts/validate_skills.config.json \`write_gates\` lists ${pyRepr(name)}, ` +
        'which is not a skill folder; remove the entry'
    );
  }

  const allowedBundles = cfg.third_party_bundles_allowed;
  errors.push(...allowlistErrors(allowedBundles, skillsDir));

  const triggerToSkills = new Map<string, string[]>();

  for (const skillDir of skillDirs) {
    const pkg = join(skillsDir, skillDir);
    const text = readText(join(pkg, 'SKILL.md'));
    const prefix = `[${skillDir}]`;
    const exempt = dualFormatExempt(skillDir, skillsDir);
    validateRelativeMarkdownLinks({ skillDir, errors, skillsDir, repoRoot });
    errors.push(...evalsCaseErrors({ skillDir, skillsDir, repoRoot }));
    errors.push(...hygieneErrors({ skillDir, skillPath: pkg, allowedBundles }));
    errors.push(...coverageErrors({ skillDir, skillPath: pkg }));

    const [fmText, body] = splitFrontmatterRaw(text);
    if (fmText === null) {
      errors.push(`${prefix} SKILL.md must start with YAML frontmatter (---).`);
      continue;
    }
    let fm: Record<string, unknown>;
    try {
      fm = frontmatterFromParse(...loadYaml(fmText));
    } catch (err) {
      errors.push(`${prefix} ${errorMessage(err)}`);
      continue;
    }

    const name = own(fm, 'name') ?? null;
    if (name === null) {
      errors.push(`${prefix} Frontmatter missing required key: name`);
    } else if (typeof name !== 'string' || !NAME_PATTERN.test(name)) {
      errors.push(`${prefix} Frontmatter name=${pyRepr(name)} must match ^[a-z0-9-]{1,64}$`);
    } else if (name !== skillDir) {
      errors.push(
        `${prefix} Frontmatter name=${pyRepr(name)} must match directory ${pyRepr(skillDir)}`
      );
    }

    if (!Object.hasOwn(fm, 'description')) {
      errors.push(`${prefix} Frontmatter missing required key: description`);
    } else {
      for (const phrase of validateDescription({
        prefix,
        desc: fm['description'],
        descMax,
        requireTriggers: !exempt,
        errors,
        descMin,
        descTargetMax,
      })) {
        const key = phrase.toLowerCase();
        triggerToSkills.set(key, [...(triggerToSkills.get(key) ?? []), skillDir]);
      }
    }

    const metadataFm = isRecord(own(fm, 'metadata'))
      ? (own(fm, 'metadata') as Record<string, unknown>)
      : {};
    for (const key of ['version', 'updated']) {
      if (Object.hasOwn(fm, key)) {
        errors.push(
          `${prefix} Frontmatter ${key} must sit under the metadata: mapping, not at the top level`
        );
      }
    }

    let skillVersion: string | null = null;
    const rawVersion = own(metadataFm, 'version') ?? null;
    if (rawVersion === null || !pyStrip(pyStr(rawVersion))) {
      errors.push(`${prefix} Frontmatter missing required key: metadata.version`);
    } else {
      skillVersion = pyStrip(pyStr(rawVersion));
      if (typeof rawVersion !== 'string' || !VERSION_PATTERN.test(skillVersion)) {
        errors.push(
          `${prefix} metadata.version ${pyRepr(skillVersion)} does not match semver X.Y.Z`
        );
      }
    }

    let updated: string | null = null;
    const rawUpdated = own(metadataFm, 'updated') ?? null;
    if (exempt && rawUpdated === null) {
      // single-format skills may omit it
    } else if (rawUpdated === null) {
      errors.push(`${prefix} Frontmatter missing required key: metadata.updated`);
    } else if (typeof rawUpdated !== 'string' || !isIsoDate(rawUpdated)) {
      errors.push(`${prefix} metadata.updated should use YYYY-MM-DD (got ${pyRepr(rawUpdated)})`);
    } else {
      updated = rawUpdated;
    }

    if (!exempt) errors.push(...metadataErrors(prefix, fm));

    const refsDir = join(pkg, 'references');
    const referenceDocs = markdownFiles(refsDir);
    for (const referenceDoc of referenceDocs) {
      if (underEvals(relative(refsDir, referenceDoc).split(sep))) continue;
      if (
        basename(referenceDoc) !== 'process-reference.md' &&
        !REFERENCE_MD_NAME_PATTERN.test(basename(referenceDoc))
      ) {
        errors.push(
          `${prefix} Reference Markdown filename must use lowercase_snake_case: ` +
            posixRelative(repoRoot, referenceDoc)
        );
      }
    }
    if (referenceDocs.length && !body.includes('references/')) {
      errors.push(
        `${prefix} SKILL.md must point to its references/ material ` +
          '(see CONTRIBUTING.md portable package rules).'
      );
    }

    const refLinks = [...text.matchAll(REF_LINK_SCAN_RE)].map((m) => m[0]);
    for (const rel of new Set(refLinks)) {
      const target = pureJoin(refsDir, rel.slice('references/'.length));
      if (!isFile(target)) {
        errors.push(`${prefix} Broken reference link: ${rel} (expected file ${target})`);
      }
    }

    errors.push(...skillMdSizeErrors(text, skillMdMax).map((err) => `${prefix} ${err}`));
    errors.push(...scriptsTableErrors(pkg, body).map((err) => `${prefix} ${err}`));
    errors.push(...referenceHubErrors(pkg, body).map((err) => `${prefix} ${err}`));
    errors.push(...packageRuleErrors(skillDir, pkg, text));
    errors.push(...scriptLintErrors(skillDir, pkg, cfg.script_lint_exempt));

    if (exempt) continue;

    const writeGates = cfg.write_gates;
    const [gateErrors, gateWarnings] = writeGateFindings({
      prefix,
      body,
      targets: Object.hasOwn(writeGates, skillDir) ? writeGates[skillDir] : undefined,
      referenceTexts: skillReferenceTexts(pkg),
    });
    errors.push(...gateErrors);
    warnings.push(...gateWarnings);

    if (!skillsWithProcess.has(skillDir)) continue;

    const procText = readText(join(pkg, PROCESS_REFERENCE));
    const processVersionMatch = procText.match(PROCESS_VERSION_RE);
    if (!processVersionMatch) {
      errors.push(`${prefix} process-reference.md must declare **Version:** X.Y.Z`);
    } else if (skillVersion !== null) {
      const processVersion = processVersionMatch[1];
      if (processVersion !== skillVersion) {
        errors.push(
          `${prefix} Version mismatch: SKILL.md=${skillVersion}, ` +
            `process-reference.md=${processVersion}`
        );
      }
    }

    if (!processLinksSkill(procText)) {
      errors.push(`${prefix} process-reference.md must link to ../SKILL.md.`);
    }

    if (!skillBodyLinksProcess(body)) {
      errors.push(
        `${prefix} SKILL.md must point to ${PROCESS_REFERENCE} ` +
          '(canonical human doc; see CONTRIBUTING.md portable / cross-link rules).'
      );
    }

    errors.push(...structureErrors(body, procText).map((err) => `${prefix} ${err}`));
    errors.push(...bodyGuidanceErrors(body).map((err) => `${prefix} ${err}`));
    errors.push(
      ...crossSkillFileErrors({ skillDir, body, referenceTexts: skillReferenceTexts(pkg) }).map(
        (err) => `${prefix} ${err}`
      )
    );

    validateChangelog({ prefix, pkg, procText, skillVersion, updated, errors });
  }

  for (const [phrase, owners] of [...triggerToSkills].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const unique = [...new Set(owners)].sort();
    if (unique.length >= 2) {
      warnings.push(
        `${DUPLICATE_PHRASE_WARNING_PREFIX} across skill descriptions ` +
          `(${unique.length} skills): ${pyRepr(phrase)} → ${pyRepr(unique)}`
      );
    }
  }

  if (options.strictDuplicateTriggers) {
    errors.push(...warnings.filter((w) => w.startsWith(DUPLICATE_PHRASE_WARNING_PREFIX)));
    warnings = warnings.filter((w) => !w.startsWith(DUPLICATE_PHRASE_WARNING_PREFIX));
  }

  return { errors, warnings };
}

const NEW_SKILL_PATH = /^skills\/([^/]+)\/SKILL\.md$/;

interface GitResult {
  status: number;
  stdout: string;
  stderr: string;
}

function git({
  repoRoot,
  args,
  env,
}: {
  repoRoot: string;
  args: string[];
  env?: Record<string, string>;
}): GitResult {
  const result = spawnSync('git', args, {
    cwd: repoRoot,
    encoding: 'utf8',
    env: env ? { ...process.env, ...env } : process.env,
    maxBuffer: 256 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  // Python's text mode read `\r\n` and lone `\r` as `\n`.
  return {
    status: result.status ?? 1,
    stdout: result.stdout.replace(/\r\n?/g, '\n'),
    stderr: result.stderr.replace(/\r\n?/g, '\n'),
  };
}

function gitFailure(result: GitResult): string {
  return pyStrip(result.stderr || result.stdout || '') || 'no output';
}

/** Fail CI when the PR adds a new SKILL.md but README omits that skill folder. */
export function readmeErrorsForNewSkills({
  baseSha,
  headSha,
  repoRoot = REPO_ROOT,
}: {
  baseSha: string;
  headSha: string;
  repoRoot?: string;
}): string[] {
  const readme = join(repoRoot, 'README.md');
  if (!isFile(readme)) return ['README.md is missing — cannot verify new skills are listed.'];

  const proc = git({
    repoRoot,
    args: [
      '-c',
      'core.quotePath=false',
      'diff',
      '--name-only',
      '--diff-filter=A',
      baseSha,
      headSha,
    ],
  });
  if (proc.status !== 0) {
    return [
      'README new-skill check: `git diff` failed ' +
        `(exit ${proc.status}, base=${baseSha}, head=${headSha}): ${gitFailure(proc)}`,
    ];
  }

  const readmeText = readText(readme);
  const errors: string[] = [];
  for (const line of splitlines(proc.stdout)) {
    const match = pyStrip(line).match(NEW_SKILL_PATH);
    if (!match) continue;
    const needle = `skills/${match[1]}/SKILL.md`;
    if (!readmeText.includes(needle)) {
      errors.push(
        `README.md: PR adds \`${needle}\` but does not reference ` +
          `\`${needle}\` — add a Skills table row (see CONTRIBUTING.md).`
      );
    }
  }
  return errors;
}

/** UTC calendar days of the commits in `revRange`, the calendar `bump:skill` writes `updated` in. */
function commitDatesUtc(revRange: string, repoRoot: string): Set<string> {
  const log = git({
    repoRoot,
    args: ['log', '--date=format-local:%Y-%m-%d', '--format=%cd', revRange],
    env: {
      TZ: 'UTC',
    },
  });
  return new Set(log.stdout.split(/\s+/).filter(Boolean));
}

/**
 * Skill folders with changed files that ship in the tarball (not tests/, evals/, a skill-root
 * package.json, or the repo-only scripts/tsconfig.json).
 */
export function shippedSkillChanges(paths: readonly string[]): Set<string> {
  const skills = new Set<string>();
  for (const path of paths) {
    const parts = pyStrip(path).split('/');
    const [root, skill, ...inner] = parts;
    if (root !== 'skills' || skill === undefined || inner.length === 0) continue;
    if (
      inner[0] === 'tests' ||
      (inner.length === 1 && inner[0] === 'package.json') ||
      (inner.length === 2 && inner[0] === 'scripts' && inner[1] === 'tsconfig.json') ||
      inner.includes('evals')
    ) {
      continue;
    }
    skills.add(skill);
  }
  return skills;
}

/**
 * `version` or `updated` from frontmatter: `metadata.<key>`, else the legacy top-level key.
 *
 * The top-level fallback reads a base commit from before the fields moved under `metadata:`;
 * the head side never has one, because the validator rejects it.
 */
export function releaseField(fm: Record<string, unknown>, key: string): unknown {
  const metadata = own(fm, 'metadata');
  if (isRecord(metadata) && Object.hasOwn(metadata, key)) return metadata[key];
  return own(fm, key);
}

/** Skill names from `Skill-Version-Skip: <skill>` commit-message trailers. */
export function versionSkipTrailers(messages: string): Set<string> {
  return new Set(
    [...messages.matchAll(VERSION_SKIP_TRAILER_RE)].map((m) => (m[1] ?? '').toLowerCase())
  );
}

/**
 * Require a version bump for every skill whose shipped files changed in the PR.
 *
 * Compares against the merge base so commits that landed on the base branch
 * after the PR branched do not count as PR changes. New, deleted, and CI-only
 * (`.no-process-reference`) skills are skipped.
 */
export function versionBumpErrors({
  baseSha,
  headSha,
  repoRoot = REPO_ROOT,
}: {
  baseSha: string;
  headSha: string;
  repoRoot?: string;
}): string[] {
  const mergeBase = git({ repoRoot, args: ['merge-base', baseSha, headSha] });
  const base = mergeBase.status === 0 ? pyStrip(mergeBase.stdout) : baseSha;
  const diff = git({
    repoRoot,
    args: ['-c', 'core.quotePath=false', 'diff', '--name-only', base, headSha, '--', 'skills/'],
  });
  if (diff.status !== 0) {
    return [
      'Version-bump check: `git diff` failed ' +
        `(exit ${diff.status}, base=${base}, head=${headSha}): ${gitFailure(diff)}`,
    ];
  }
  const changed = shippedSkillChanges(splitlines(diff.stdout));
  const skips = versionSkipTrailers(
    git({ repoRoot, args: ['log', '--format=%B', `${base}..${headSha}`] }).stdout
  );
  const prDates = commitDatesUtc(`${base}..${headSha}`, repoRoot);

  const errors: string[] = [];
  for (const skill of [...changed].sort()) {
    if (skips.has(skill)) continue;
    const marker = `${headSha}:skills/${skill}/.no-process-reference`;
    if (git({ repoRoot, args: ['cat-file', '-e', marker] }).status === 0) continue;
    const old = git({ repoRoot, args: ['show', `${base}:skills/${skill}/SKILL.md`] });
    const now = git({ repoRoot, args: ['show', `${headSha}:skills/${skill}/SKILL.md`] });
    if (old.status !== 0 || now.status !== 0) continue;
    const [oldValue] = loadYaml(splitFrontmatterRaw(old.stdout)[0] || '');
    const [newValue] = loadYaml(splitFrontmatterRaw(now.stdout)[0] || '');
    const oldFm = isRecord(oldValue) ? oldValue : {};
    const newFm = isRecord(newValue) ? newValue : {};
    const oldVersion = pyStr(releaseField(oldFm, 'version') || '');
    const newVersion = pyStr(releaseField(newFm, 'version') || '');
    const hint =
      'Bump `metadata.version`, set `metadata.updated`, and add a changelog row — or, for a ' +
      `typo-only edit, add a \`Skill-Version-Skip: ${skill}\` trailer to a commit ` +
      'message in this PR.';
    if (VERSION_PATTERN.test(oldVersion) && VERSION_PATTERN.test(newVersion)) {
      if (compareSemver(newVersion, oldVersion) <= 0) {
        errors.push(
          `[${skill}] Shipped files changed but version did not increase ` +
            `(${oldVersion} → ${newVersion}). ${hint}`
        );
      }
    }
    const oldUpdated = releaseField(oldFm, 'updated');
    const newUpdated = releaseField(newFm, 'updated');
    if (typeof oldUpdated === 'string' && typeof newUpdated === 'string') {
      if (newUpdated < oldUpdated) {
        errors.push(
          `[${skill}] \`updated\` moved backwards (${oldUpdated} → ${newUpdated}). ${hint}`
        );
      } else if (newUpdated === oldUpdated && !prDates.has(newUpdated)) {
        errors.push(
          `[${skill}] Shipped files changed but \`updated\` is still ${newUpdated}, ` +
            `which is not the UTC date of any commit in this PR. ${hint}`
        );
      }
    }
  }
  return errors;
}

/**
 * Fail when the PR changes the root `package.json` `version`.
 *
 * Rosie commits `Bump version to X.Y.Z` on `master` after every merge, so a feature PR that
 * edits the field double-bumps. Compares against the merge base, like `versionBumpErrors`, so
 * Rosie's commits that landed on the base branch after the PR branched do not count as PR
 * changes.
 */
export function packageVersionErrors({
  baseSha,
  headSha,
  repoRoot = REPO_ROOT,
}: {
  baseSha: string;
  headSha: string;
  repoRoot?: string;
}): string[] {
  const mergeBase = git({ repoRoot, args: ['merge-base', baseSha, headSha] });
  const base = mergeBase.status === 0 ? pyStrip(mergeBase.stdout) : baseSha;
  const versions: unknown[] = [];
  for (const rev of [base, headSha]) {
    const shown = git({ repoRoot, args: ['show', `${rev}:package.json`] });
    if (shown.status !== 0) return [];
    try {
      const parsed: unknown = JSON.parse(shown.stdout);
      versions.push(isRecord(parsed) ? (parsed['version'] ?? null) : null);
    } catch {
      return [];
    }
  }
  const [oldVersion, newVersion] = versions;
  if (oldVersion === newVersion) return [];
  return [
    `[package.json] \`version\` changed in this PR (${pyStr(oldVersion)} → ${pyStr(newVersion)}). ` +
      'Rosie commits `Bump version to X.Y.Z` on master after every merge, so a feature PR ' +
      'must leave the root `version` alone; revert that line. Skill versions are the ones ' +
      'to bump (`pnpm run bump:skill`).',
  ];
}

const PROG = 'validate-skills.ts';
const USAGE = `usage: ${PROG} [-h] [--strict-duplicate-triggers]`;
const HELP = `${USAGE}

Validate TPM agent skills (frontmatter, triggers, changelog, links, write gates, structure, tests,
hygiene) and, when PR_BASE_SHA and PR_HEAD_SHA are set, the README and version-bump PR checks.

options:
  -h, --help            show this help message and exit
  --strict-duplicate-triggers
                        Treat duplicate trigger phrases across descriptions as errors (CI default).`;
const LONG_OPTIONS = ['--help', '--strict-duplicate-triggers'];

type ParsedArgs = { help: true } | { error: string } | { strictDuplicateTriggers: boolean };

/** The argparse rules the Python CLI had: `-h`, unique `--` prefixes, and `--` to end options. */
function parseArgs(argv: readonly string[]): ParsedArgs {
  let strictDuplicateTriggers = false;
  const unknown: string[] = [];
  let optionsEnded = false;
  for (const arg of argv) {
    if (optionsEnded || !arg.startsWith('-') || arg === '-') {
      unknown.push(arg);
    } else if (arg === '--') {
      optionsEnded = true;
    } else if (arg === '-h') {
      return { help: true };
    } else {
      const matches = arg.startsWith('--') ? LONG_OPTIONS.filter((o) => o.startsWith(arg)) : [];
      if (matches.length > 1) {
        return { error: `ambiguous option: ${arg} could match ${matches.join(', ')}` };
      }
      if (matches[0] === '--help') return { help: true };
      if (matches[0] === '--strict-duplicate-triggers') strictDuplicateTriggers = true;
      else unknown.push(arg);
    }
  }
  if (unknown.length) return { error: `unrecognized arguments: ${unknown.join(' ')}` };
  return { strictDuplicateTriggers };
}

export interface MainOptions extends Omit<CollectOptions, 'strictDuplicateTriggers'> {
  argv?: readonly string[];
  env?: Readonly<Record<string, string | undefined>>;
  stdout?: (line: string) => void;
  stderr?: (line: string) => void;
}

export function main({
  argv = process.argv.slice(2),
  env = process.env,
  stdout = (line: string) => process.stdout.write(`${line}\n`),
  stderr = console.error,
  ...roots
}: MainOptions = {}): number {
  const args = parseArgs(argv);
  if ('help' in args) {
    stdout(HELP);
    return 0;
  }
  if ('error' in args) {
    stderr(`${USAGE}\n${PROG}: error: ${args.error}`);
    return 2;
  }

  const { errors, warnings } = collectErrorsAndWarnings({
    ...roots,
    strictDuplicateTriggers: args.strictDuplicateTriggers,
  });

  const base = pyStrip(env['PR_BASE_SHA'] ?? '');
  const head = pyStrip(env['PR_HEAD_SHA'] ?? '');
  if (base && head) {
    const repoRoot = roots.repoRoot ?? REPO_ROOT;
    errors.push(...readmeErrorsForNewSkills({ baseSha: base, headSha: head, repoRoot }));
    errors.push(...versionBumpErrors({ baseSha: base, headSha: head, repoRoot }));
    errors.push(...packageVersionErrors({ baseSha: base, headSha: head, repoRoot }));
  }

  for (const warning of warnings) stderr(`WARNING: ${warning}`);
  for (const error of errors) stderr(`ERROR: ${error}`);

  if (errors.length) {
    stderr(`\nvalidate_skills: ${errors.length} error(s), ${warnings.length} warning(s)`);
    return 1;
  }
  stdout(`validate_skills: OK (${warnings.length} warning(s))`);
  return 0;
}

if (import.meta.main) {
  process.exitCode = main();
}
