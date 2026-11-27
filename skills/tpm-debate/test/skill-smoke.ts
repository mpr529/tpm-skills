/**
 * Shared smoke-test helpers for a skill's own tests.
 *
 * Every skill keeps an identical copy of this file in its `test/` folder, next to
 * `skill.test.ts`; `scripts/skill-test-coverage.ts` fails `pnpm validate:skills` when a copy
 * drifts, and `scripts/new-skill.test.ts` byte-compares the copy `pnpm run new:skill` writes. Node
 * built-ins only, no network, no credentials. Edit the copy in `templates/skill/test/` and sync the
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
      (path) => relative(this.root, path).split(sep)[0] !== 'test'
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

export interface PackageSmokeOptions {
  /** Placeholders such as TODO are part of this skill's output. */
  allowTodo?: boolean;
}

/** Registers what every skill package must keep true. Call it once from `skill.test.ts`. */
export function registerPackageSmoke(skill: Skill, options: PackageSmokeOptions = {}): void {
  describe('package smoke', () => {
    test('required files exist', () => {
      assert.ok(isFile(skill.path('SKILL.md')));
      assert.ok(isFile(skill.path('process-reference.md')));
    });

    test('frontmatter identity', () => {
      const fm = skill.frontmatter();
      assert.equal(fm['name'], skill.name);
      assert.match(fm['version'] ?? '', SEMVER);
      assert.match(fm['updated'] ?? '', /^\d{4}-\d{2}-\d{2}$/);
      assert.ok(fm['metadata.author']);
      assert.ok(fm['metadata.tags']);
      assert.ok([...(fm['description'] ?? '')].length <= 1024);
    });

    test('description lists triggers', () => {
      const phrases = skill.triggerPhrases();
      assert.ok(phrases.length >= 2, 'description needs a quoted Triggers: list');
      assert.ok(phrases.includes(`/${skill.name}`), 'keep the slash trigger');
    });

    test('version agrees with process reference', () => {
      const fm = skill.frontmatter();
      const version = fm['version'] ?? '';
      const process = skill.read('process-reference.md');
      assert.ok(statesVersion(process, version), `no **Version:** ${version} line`);
      const changelog = tables(section({ text: process, title: 'Changelog' }))[0] ?? [];
      assert.equal(clean(changelog[0]?.['Version'] ?? ''), version);
      assert.equal(changelog[0]?.['Date'], fm['updated']);
    });

    test('skill and process reference link each other', () => {
      assert.ok(skill.read().includes('process-reference.md'));
      assert.ok(skill.read('process-reference.md').includes('SKILL.md'));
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

    test('every reference file is used', () => {
      for (const ref of skill.referenceFiles()) {
        const rel = relative(skill.root, ref).split(sep).join('/');
        const others = skill
          .markdownFiles()
          .filter((path) => path !== ref)
          .map((path) => readText(path))
          .join('\n');
        assert.ok(
          others.includes(basename(ref)),
          `${rel} is not mentioned by SKILL.md, the process reference, or another reference`
        );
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
