/**
 * Shared smoke-test helpers for a skill's own tests.
 *
 * Every skill keeps an identical copy of this file in its `tests/` folder, next to
 * `skill.test.ts`; `scripts/skill-test-coverage.ts` fails `pnpm validate:skills` when a copy
 * drifts, and `scripts/new-skill.test.ts` byte-compares the copy `pnpm run new:skill` writes. Node
 * built-ins only, no network, no credentials. Edit the copy in `templates/skill/tests/` and sync the
 * rest.
 *
 * `Skill` reads a skill folder and parses the Markdown the way an agent host sees it.
 * `registerPackageSmoke` registers the tests every skill must keep true: the files exist, the
 * version agrees everywhere, every link and reference resolves, and a Task detection row never
 * points at a task that is gone. A skill's `skill.test.ts` calls it and adds that skill's own
 * contract.
 */

import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path';
import { describe, test } from 'node:test';

const FENCE = /^\s*(```|~~~)/;
const HEADING = /^(#{1,6})[ \t]+(.+?)[ \t]*$/;
const LINK = /\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
const SEMVER = /^\d+\.\d+\.\d+$/;
const TRIGGERS = /Triggers:\s*([\s\S]*?)\.(?:\s|$)/;
const DESCRIPTION_MIN = 50;
const DESCRIPTION_MAX = 150;
const FIRST_TRIGGER_WINDOW = 60;
const BUILTIN_COMMANDS = new Set(
  (
    'help search find run test build deploy install create delete update list show get set open ' +
    'close start stop restart status log debug commit push pull merge branch checkout rebase diff ' +
    'blame stash tag release version lint format fix refactor review explain chat ask edit write ' +
    'read save load copy move'
  ).split(' ')
);
const CLAUSE_SPLIT = /[.;:!?]\s*|\s+-\s+/;
const COMMAND_INTERCEPTION =
  /\b(?:invoke[sd]?|invoking|intercept(?:s|ed|ing)?|override[sd]?|overriding|shadow(?:s|ed|ing)?)\b|(?<![\w/])\/[a-z]/i;
const ERROR_WORDS =
  /(?<!\w)(?:errors?|exceptions?|invalid|fail|fails|failed|failures?|failing|validates?|validated|validating|validations?)(?!\w)/i;
const ACTION_VERBS = /(?<!\w)(?:use|call|run|execute|pass|set|add|mark|update|keep)(?!\w)/i;
const VARIATION_SELECTORS = /[\ufe00-\ufe0f\u{e0100}-\u{e01ef}]/u;
const NON_DOC_SUFFIXES = new Set(['.sh', '.json', '.csv', '.yaml', '.yml', '.toml']);
const FONT_SUFFIXES = new Set(['.woff', '.woff2', '.ttf', '.otf', '.eot']);
const SCANNED_SUFFIXES = new Set(['.md', '.js', '.mjs', '.ts', '.json', '.html', '.css', '.txt']);
const REQUIRED_SECTIONS = [
  'Purpose',
  'Task detection',
  'Prerequisites',
  'Instructions',
  'Examples',
  'Quality rules',
  'Troubleshooting',
  'Limitations',
];

/** A value a test has already established is there; fails the test, rather than a later line, if not. */
export function defined<T>(value: T | null | undefined): T {
  assert.ok(value !== null && value !== undefined, 'expected a defined value');
  return value;
}

/** A file's text with CRLF and CR line endings read as LF. */
function readText(path: string): string {
  return readFileSync(path, 'utf8').replace(/\r\n?/g, '\n');
}

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/** Orders paths part by part, so a folder's files sort together. */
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

function markdownUnder(dir: string): string[] {
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((rel) => rel.endsWith('.md'))
    .map((rel) => join(dir, rel))
    .filter(isFile)
    .sort(byParts);
}

/** GitHub's anchor for a heading. */
export function slug(heading: string): string {
  return heading
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}_\- ]/gu, '')
    .replaceAll(' ', '-');
}

/** A table cell without emphasis marks, backticks, or surrounding space. */
export function clean(cell: string): string {
  return cell.replace(/[`*]/g, '').trim();
}

export class Skill {
  readonly root: string;
  readonly name: string;

  /** `testFile` is the calling test's `import.meta.filename`. */
  constructor(testFile: string) {
    this.root = dirname(dirname(resolve(testFile)));
    this.name = basename(this.root);
  }

  path(rel: string): string {
    return join(this.root, rel);
  }

  read(rel = 'SKILL.md'): string {
    return readText(this.path(rel));
  }

  markdownFiles(): string[] {
    return markdownUnder(this.root).filter(
      (path) => relative(this.root, path).split(sep)[0] !== 'tests'
    );
  }

  referenceFiles(): string[] {
    const refs = this.path('references');
    return existsSync(refs) && statSync(refs).isDirectory() ? markdownUnder(refs) : [];
  }

  packageText(): string {
    return this.markdownFiles()
      .map((path) => readText(path))
      .join('\n');
  }

  frontmatter(): Record<string, string> {
    const match = this.read().match(/^---\n([\s\S]*?)\n---\n/);
    if (!match) return {};
    const fields: Record<string, string> = {};
    let key: string | undefined;
    for (const line of (match[1] ?? '').split('\n')) {
      const top = line.match(/^([A-Za-z_-]+):[ \t]*(.*)$/);
      const nested = line.match(/^[ \t]+([A-Za-z_-]+):[ \t]*(.*)$/);
      if (top) {
        key = top[1] ?? '';
        fields[key] = (top[2] ?? '').trim();
      } else if (nested && key === 'metadata') {
        fields[`metadata.${nested[1] ?? ''}`] = (nested[2] ?? '').trim();
      } else if (key) {
        fields[key] = `${fields[key] ?? ''} ${line.trim()}`.trim();
      }
    }
    return Object.fromEntries(
      Object.entries(fields).map(([name, value]) => [name, value.replace(/^>-?\s*/, '').trim()])
    );
  }

  triggerPhrases(): string[] {
    const match = (this.frontmatter()['description'] ?? '').match(TRIGGERS);
    return match ? [...(match[1] ?? '').matchAll(/"([^"]+)"/g)].map((m) => m[1] ?? '') : [];
  }
}

export function withoutFences(text: string): string {
  const out: string[] = [];
  let inside = false;
  for (const line of text.split('\n')) {
    if (FENCE.test(line)) {
      inside = !inside;
      continue;
    }
    if (!inside) out.push(line);
  }
  return out.join('\n');
}

export function headings(text: string, level?: number): string[] {
  const found: string[] = [];
  for (const line of withoutFences(text).split('\n')) {
    const match = line.match(HEADING);
    if (match && (level === undefined || (match[1] ?? '').length === level))
      found.push(match[2] ?? '');
  }
  return found;
}

/**
 * Body of the first heading at `level` whose text starts with `title`, up to the next heading of
 * the same or a higher level. Empty string when there is none.
 */
export function section({
  text,
  title,
  level = 2,
}: {
  text: string;
  title: string;
  level?: number;
}): string {
  const lines = text.split('\n');
  let insideFence = false;
  let start: number | undefined;
  for (const [index, line] of lines.entries()) {
    if (FENCE.test(line)) {
      insideFence = !insideFence;
      continue;
    }
    const match = insideFence ? null : line.match(HEADING);
    if (!match) continue;
    const [, hashes = '', headingText = ''] = match;
    if (start === undefined) {
      if (hashes.length === level && headingText.toLowerCase().startsWith(title.toLowerCase())) {
        start = index + 1;
      }
    } else if (hashes.length <= level) {
      return lines.slice(start, index).join('\n');
    }
  }
  return start === undefined ? '' : lines.slice(start).join('\n');
}

export function fencedBlocks(text: string): string[] {
  const blocks: string[] = [];
  let current: string[] | undefined;
  for (const line of text.split('\n')) {
    if (FENCE.test(line)) {
      if (current === undefined) {
        current = [];
      } else {
        blocks.push(current.join('\n'));
        current = undefined;
      }
    } else if (current !== undefined) {
      current.push(line);
    }
  }
  return blocks;
}

export function splitRow(line: string): string[] {
  let body = line.trim();
  if (body.startsWith('|')) body = body.slice(1);
  if (body.endsWith('|') && !body.endsWith('\\|')) body = body.slice(0, -1);
  return body.split(/(?<!\\)\|/).map((cell) => cell.trim());
}

export interface Table {
  header: string[];
  rows: Record<string, string>[];
}

/** Every pipe table outside code fences, with its header cells and its rows keyed by header. */
export function parseTables(text: string): Table[] {
  const lines = withoutFences(text).split('\n');
  const found: Table[] = [];
  let index = 0;
  while (index < lines.length - 1) {
    const divider = lines[index + 1] ?? '';
    if (
      (lines[index] ?? '').trimStart().startsWith('|') &&
      /^\s*\|?\s*:?-+:?\s*(\||$)/.test(divider)
    ) {
      const header = splitRow(lines[index] ?? '').map(clean);
      const rows: Record<string, string>[] = [];
      index += 2;
      while (index < lines.length && (lines[index] ?? '').trimStart().startsWith('|')) {
        const cells = splitRow(lines[index] ?? '');
        const count = Math.min(header.length, cells.length);
        rows.push(
          Object.fromEntries(header.slice(0, count).map((name, i) => [name, cells[i] ?? '']))
        );
        index += 1;
      }
      found.push({ header, rows });
    } else {
      index += 1;
    }
  }
  return found;
}

export function tables(text: string): Record<string, string>[][] {
  return parseTables(text).map((table) => table.rows);
}

/** The rows of the first table whose header has every named column. */
export function tableWith(text: string, ...columns: string[]): Record<string, string>[] {
  const table = parseTables(text).find(({ header }) => columns.every((c) => header.includes(c)));
  if (!table) assert.fail(`no table with columns ${JSON.stringify(columns)}`);
  return table.rows;
}

/** The header cells of the first table that has every named column (even with no rows). */
export function tableHeader(text: string, ...columns: string[]): string[] {
  const table = parseTables(text).find(({ header }) => columns.every((c) => header.includes(c)));
  if (!table) assert.fail(`no table with columns ${JSON.stringify(columns)}`);
  return table.header;
}

export function numberedItems(body: string): number[] {
  return [...withoutFences(body).matchAll(/^(\d+)\.[ \t]/gm)].map((m) => Number(m[1]));
}

export function links(text: string): string[] {
  return [...withoutFences(text).matchAll(LINK)].map((m) => m[1] ?? '');
}

/** Whether `text` has a line `**Version:** <version>` (the version then a space or line end). */
function statesVersion(text: string, version: string): boolean {
  for (const match of text.matchAll(/^\*\*Version:\*\*\s*/gm)) {
    const rest = text.slice(match.index + match[0].length);
    const next = rest.charAt(version.length);
    if (rest.startsWith(version) && (next === '' || /\s/.test(next))) return true;
  }
  return false;
}

/** Every file under `root`, as root-relative path parts. */
function filesUnder(root: string): string[][] {
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(root, join(entry.parentPath, entry.name)).split(sep));
}

function unquote(value: string): string {
  return value.replace(/^["']|["']$/g, '');
}

export interface PackageSmokeOptions {
  /** Placeholders such as TODO are part of this skill's output. */
  allowTodo?: boolean;
}

/** Registers what every skill package must keep true. Call it once from `skill.test.ts`. */
export function registerPackageSmoke(skill: Skill, options: PackageSmokeOptions = {}): void {
  describe('package smoke', () => {
    test('required files exist', () => {
      assert.ok(isFile(skill.path('SKILL.md')));
      assert.ok(isFile(skill.path('references/process-reference.md')));
    });

    test('frontmatter identity', () => {
      const fm = skill.frontmatter();
      assert.equal(fm['name'], skill.name);
      assert.match(unquote(fm['metadata.version'] ?? ''), SEMVER);
      assert.match(unquote(fm['metadata.updated'] ?? ''), /^\d{4}-\d{2}-\d{2}$/);
      assert.match(
        fm['metadata.author'] ?? '',
        /^[^<>@]*\w[^<>@]*<[^<>@\s]+@[^<>@\s]+\.[A-Za-z]{2,}>$/,
        "author needs a contact address in the form 'Name <email>' (see CONTRIBUTING.md)"
      );
      assert.ok(fm['metadata.tags']);
      assert.ok([...(fm['description'] ?? '')].length <= 1024);
    });

    test('version and updated live only under metadata', () => {
      const fm = skill.frontmatter();
      for (const key of ['version', 'updated']) {
        assert.ok(
          !(key in fm),
          `move ${key} under metadata: (the agentskills.io spec allows extra fields only there)`
        );
      }
    });

    test('description lists triggers', () => {
      const phrases = skill.triggerPhrases();
      assert.ok(phrases.length >= 2, 'description needs a quoted Triggers: list');
      assert.ok(phrases.includes(`/${skill.name}`), 'keep the slash trigger');
    });

    test('first trigger phrase ends within sixty characters', () => {
      const description = skill.frontmatter()['description'] ?? '';
      const first = description.match(/"[^"]+"/);
      assert.ok(first, 'description needs a quoted trigger phrase');
      assert.ok(
        (first.index ?? 0) + first[0].length <= FIRST_TRIGGER_WINDOW,
        'the first trigger phrase must end within the first 60 characters of the description'
      );
    });

    test('description starts with the triggers list', () => {
      const description = skill.frontmatter()['description'] ?? '';
      assert.ok(
        description.startsWith('Triggers:'),
        'start the description with the Triggers: list (harness skill lists show only its first ~60 characters)'
      );
      assert.ok(
        description.replace(TRIGGERS, '').trim(),
        'follow the Triggers: list with a sentence on what the skill does'
      );
    });

    test('description is 50 to 150 characters', () => {
      const description = (skill.frontmatter()['description'] ?? '').trim();
      const length = [...description].length;
      assert.ok(length >= DESCRIPTION_MIN, 'description is too short');
      assert.ok(
        length <= DESCRIPTION_MAX,
        `description is ${length} characters; keep the Triggers list, one sentence and a short ` +
          '`Not for:` sentence, and move the rest into ## Purpose (SkillEvaluator recommends 50-150)'
      );
    });

    test('trigger phrases do not shadow a built-in command', () => {
      const description = skill.frontmatter()['description'] ?? '';
      for (const clause of description.split(CLAUSE_SPLIT)) {
        const text = clause.trim().replace(/^,+|,+$/g, '');
        if (!text || !COMMAND_INTERCEPTION.test(text)) continue;
        const words = new Set(
          text
            .toLowerCase()
            .split(/\s+/)
            .map((word) => word.replace(/^\/+/, ''))
        );
        const shadowed = [...BUILTIN_COMMANDS].filter((word) => words.has(word)).sort();
        assert.deepEqual(
          shadowed,
          [],
          `description clause '${text}' has the built-in command '${shadowed[0]}' as a bare ` +
            'word, so the SkillEvaluator reports a shadow command (TR2); reword the trigger ' +
            'phrase and keep the old phrase in ## Task detection'
        );
      }
    });

    test('description ends with a not-for sentence', () => {
      assert.match(
        skill.frontmatter()['description'] ?? '',
        /Not for: \S/,
        'end the description with a short `Not for:` sentence (SkillEvaluator wants a negative trigger)'
      );
    });

    test('version agrees with process reference', () => {
      const fm = skill.frontmatter();
      const version = unquote(fm['metadata.version'] ?? '');
      const process = skill.read('references/process-reference.md');
      assert.ok(statesVersion(process, version), `no **Version:** ${version} line`);
      const changelog = tables(section({ text: process, title: 'Changelog' }))[0] ?? [];
      assert.equal(clean(changelog[0]?.['Version'] ?? ''), version);
      assert.equal(changelog[0]?.['Date'], unquote(fm['metadata.updated'] ?? ''));
    });

    test('skill and process reference link each other', () => {
      assert.ok(skill.read().includes('references/process-reference.md'));
      assert.ok(skill.read('references/process-reference.md').includes('SKILL.md'));
    });

    test('relative links and anchors resolve', () => {
      for (const md of skill.markdownFiles()) {
        for (const target of links(readText(md))) {
          if (/^[a-z][a-z0-9+.-]*:/.test(target) || target.startsWith('//')) continue;
          const hash = target.indexOf('#');
          const filePart = hash === -1 ? target : target.slice(0, hash);
          const anchor = hash === -1 ? '' : target.slice(hash + 1);
          const dest = filePart ? resolve(dirname(md), filePart) : md;
          const where = `${relative(skill.root, md)} -> ${target}`;
          assert.ok(existsSync(dest), `broken link ${where}`);
          if (anchor && extname(dest) === '.md') {
            const found = new Set(headings(readText(dest)).map(slug));
            assert.ok(found.has(anchor.toLowerCase()), `broken anchor ${where}`);
          }
        }
      }
    });

    test('SKILL.md names every reference file', () => {
      const body = skill.read();
      for (const ref of skill.referenceFiles()) {
        const rel = relative(skill.root, ref).split(sep).join('/');
        assert.ok(body.includes(basename(ref)), `SKILL.md does not name ${rel}`);
      }
    });

    test('reference files link only to SKILL.md', () => {
      const skillMd = skill.path('SKILL.md');
      for (const ref of skill.referenceFiles()) {
        const text = withoutFences(readText(ref)).replace(/`[^`\n]*`/g, '');
        for (const match of text.matchAll(/\[[^\]]*\]\(([^)\s]+)\)/g)) {
          const target = match[1] ?? '';
          const filePart = target.split('#')[0] ?? '';
          if (/^[a-z][a-z0-9+.-]*:/.test(target) || !filePart.endsWith('.md')) continue;
          assert.equal(
            resolve(dirname(ref), filePart),
            skillMd,
            `${relative(skill.root, ref)} links to ${target}; ` +
              'name other files in code spans and link only to ../SKILL.md'
          );
        }
      }
    });

    test('task detection names tasks that exist', (t) => {
      const body = skill.read();
      const declared = new Set([...body.matchAll(/^##+ Task (\d+)\b/gm)].map((m) => Number(m[1])));
      if (!declared.size) {
        t.skip('this skill has no numbered Task headings');
        return;
      }
      const detection = section({ text: body, title: 'Task detection' });
      const named = new Set([...detection.matchAll(/\bTask (\d+)\b/g)].map((m) => Number(m[1])));
      assert.ok(named.size, 'Task detection does not route to any task');
      assert.ok(
        [...named].every((n) => declared.has(n)),
        'Task detection names a task with no heading'
      );
      const numbers = [...declared].sort((a, b) => a - b);
      assert.deepEqual(
        numbers,
        Array.from({ length: Math.max(...numbers) }, (_, i) => i + 1),
        'task numbers skip'
      );
    });

    test('required sections exist and have content', () => {
      const body = skill.read();
      const present = headings(body, 2).map((heading) => heading.trim());
      for (const name of REQUIRED_SECTIONS) {
        assert.ok(present.includes(name), `SKILL.md needs a \`## ${name}\` section`);
        assert.ok(section({ text: body, title: name }).trim(), `\`## ${name}\` is empty`);
      }
    });

    test('instructions are a list', () => {
      assert.match(
        section({ text: skill.read(), title: 'Instructions' }),
        /^[ \t]*(?:[-*+]|\d+\.)[ \t]+\S/m,
        'Instructions needs a numbered or bulleted list before the next `##` heading'
      );
    });

    test('instructions use action verbs', () => {
      assert.match(
        section({ text: skill.read(), title: 'Instructions' }),
        ACTION_VERBS,
        'write the Instructions as imperative steps'
      );
    });

    test('troubleshooting covers errors and validation', () => {
      assert.match(
        section({ text: skill.read(), title: 'Troubleshooting' }),
        ERROR_WORDS,
        'Troubleshooting says what to do when a tool call errors or the data fails validation'
      );
    });

    test('shipped text has no variation selectors', () => {
      for (const rel of filesUnder(skill.root)) {
        if (rel[0] === 'tests' || (rel[0] === 'references' && rel[1] === 'vendor')) continue;
        if (!SCANNED_SUFFIXES.has(extname(rel.at(-1) ?? ''))) continue;
        const text = readFileSync(join(skill.root, ...rel), 'utf8');
        assert.ok(
          !VARIATION_SELECTORS.test(text),
          `${rel.join('/')} has an emoji variation selector (U+FE0F); use the plain emoji`
        );
      }
    });

    test('references hold only markdown', () => {
      const refs = skill.path('references');
      if (!existsSync(refs)) return;
      const stray = readdirSync(refs, { withFileTypes: true })
        .filter((entry) => entry.isFile() && NON_DOC_SUFFIXES.has(extname(entry.name)))
        .map((entry) => entry.name);
      assert.deepEqual(stray, [], 'move code to scripts/ and data to assets/');
    });

    test('fonts live under references/brand/fonts', () => {
      const stray = filesUnder(skill.root)
        .filter(
          (rel) =>
            rel[0] !== 'tests' &&
            !(rel[0] === 'references' && rel[1] === 'brand' && rel[2] === 'fonts') &&
            (FONT_SUFFIXES.has(extname(rel.at(-1) ?? '')) ||
              (rel.at(-1) ?? '').toUpperCase().startsWith('OFL'))
        )
        .map((rel) => rel.join('/'));
      assert.deepEqual(
        stray,
        [],
        'move font files and their licence under references/brand/fonts/'
      );
    });

    test('shell scripts are run through run_script', () => {
      const scripts = skill.path('scripts');
      if (!existsSync(scripts)) return;
      const shipped = filesUnder(scripts).some((rel) => extname(rel.at(-1) ?? '') === '.sh');
      if (shipped) {
        assert.ok(
          skill.read().includes('run_script'),
          'define run_script and use it in the Instructions'
        );
      }
    });

    test('no Python ships in the skill', () => {
      const python = filesUnder(skill.root)
        .filter(
          (rel) =>
            ['.py', '.pyc'].includes(extname(rel.at(-1) ?? '')) || rel.includes('__pycache__')
        )
        .map((rel) => rel.join('/'));
      assert.deepEqual(python, [], 'the repo holds no Python; write it in TypeScript');
    });

    test('quality rules are a checklist', () => {
      const rules = section({ text: skill.read(), title: 'Quality rules' });
      const items = rules.match(/^(?:\d+\.|-)[ \t]+\S/gm) ?? [];
      assert.ok(items.length >= 3, 'Quality rules needs at least three checkable rules');
    });

    test('no placeholder text', (t) => {
      if (options.allowTodo) {
        t.skip("placeholders are part of this skill's output");
        return;
      }
      assert.doesNotMatch(withoutFences(skill.packageText()), /\b(?:TODO|FIXME|XXX)\b/);
    });
  });
}
