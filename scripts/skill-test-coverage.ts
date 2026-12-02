/**
 * Skill test coverage: every skill ships tests, so a change to a skill has something to break.
 * The skill validator calls `coverageErrors()` for every skill, so `pnpm validate:skills` (and
 * `pnpm run ci`) fail when:
 *
 * 1. A skill has no test file under `skills/<name>/tests/` (`*.test.js`, `*.test.mjs`, `*.test.ts`,
 *    `*.test.mts`).
 * 2. A test file defines no tests (an empty file, or only imports). A `registerPackageSmoke(...)`
 *    call counts, because the harness supplies the tests.
 * 3. A script under `skills/<name>/scripts/` (`.js`, `.mjs`, `.ts`, `.mts`) has no test that
 *    really references it: an import of the script, or a string literal in code (a spawn or exec
 *    argument, a path join, an `import` specifier) whose last path part is its file name or its
 *    stem. A mention in a comment, a test file's name, or an assertion does not count.
 * 4. A skill carries a `tests/skill-smoke.ts` that differs from `templates/skill/tests/skill-smoke.ts`.
 *    The harness is copied, not imported, because a skill ships alone; the copies must stay
 *    identical.
 *
 * A prompt-only skill starts from `templates/skill/tests/`: `pnpm run new:skill` copies
 * `skill-smoke.ts` and the starter `skill.test.ts` into `skills/<name>/tests/`; then add the
 * contract tests for the tables, formulas, templates, and rules that skill defines.
 * `scripts/run_skill_node_tests.sh` (`pnpm run test:skills`) runs them.
 */

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, extname, join, relative, sep } from 'node:path';

const ROOT = join(import.meta.dirname, '..');
const TEMPLATE_DIR = join(ROOT, 'templates', 'skill', 'tests');
const TS_HARNESS_NAME = 'skill-smoke.ts';
export const TS_HARNESS_TEMPLATE = join(TEMPLATE_DIR, TS_HARNESS_NAME);

const SCRIPT_SUFFIXES: ReadonlySet<string> = new Set(['.js', '.mjs', '.ts', '.mts']);
const TEST_FILE_RE = /^.+\.test\.(?:m?js|m?ts)$/;
const JS_TEST_RE = /^\s*(?:test|it)(?:\.\w+)?\(|^registerPackageSmoke\(/m;
const TS_HARNESS_IMPORT_RE =
  /\bfrom\s+['"]\.\/skill-smoke\.ts['"]|^import\s+['"]\.\/skill-smoke\.ts['"]/m;

function stem(path: string): string {
  const name = basename(path);
  return name.slice(0, name.length - extname(name).length);
}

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

function posixRelative(from: string, to: string): string {
  return relative(from, to).split(sep).join('/');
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

function findTestFiles(skillPath: string): string[] {
  const testDir = join(skillPath, 'tests');
  if (!isDir(testDir)) return [];
  return readdirSync(testDir)
    .filter((name) => TEST_FILE_RE.test(name) && isFile(join(testDir, name)))
    .sort()
    .map((name) => join(testDir, name));
}

export function definesTests(path: string): boolean {
  return JS_TEST_RE.test(readFileSync(path, 'utf8'));
}

function scriptsOf(skillPath: string): string[] {
  const scripts = join(skillPath, 'scripts');
  if (!isDir(scripts)) return [];
  return readdirSync(scripts, { recursive: true, encoding: 'utf8' })
    .map((rel) => join(scripts, rel))
    .filter((path) => SCRIPT_SUFFIXES.has(extname(path)) && isFile(path))
    .sort(byParts);
}

const COMMENT_RE = /\/\*[\s\S]*?\*\/|(?<![:\w])\/\/[^\n]*/g;
const STRING_RE = /(['"`])((?:\\.|(?!\1).)*?)\1/g;
const ASSERT_LINE_RE = /^\s*(?:assert\b|expect\()/;

/** True when the test file really references the script, not just mentions its name. */
function namesScript(testPath: string, script: string): boolean {
  const code = readFileSync(testPath, 'utf8').replace(COMMENT_RE, '');
  const wanted = [basename(script), stem(script)];
  for (const line of code.split('\n')) {
    if (ASSERT_LINE_RE.test(line)) continue;
    for (const match of line.matchAll(STRING_RE)) {
      const value = (match[2] ?? '').replaceAll('\\', '/');
      if (wanted.includes(value.slice(value.lastIndexOf('/') + 1))) return true;
    }
  }
  return false;
}

function sameBytes(a: string, b: string): boolean {
  return readFileSync(a).equals(readFileSync(b));
}

export function coverageErrors({
  skillDir,
  skillPath,
  tsHarnessTemplate = TS_HARNESS_TEMPLATE,
}: {
  skillDir: string;
  skillPath: string;
  tsHarnessTemplate?: string;
}): string[] {
  const prefix = `[${skillDir}]`;
  const files = findTestFiles(skillPath);
  if (!files.length) {
    return [
      `${prefix} ships no tests. Add skills/${skillDir}/tests/skill.test.ts (or another *.test.ts): ` +
        'start from templates/skill/tests/skill.test.ts and skill-smoke.ts for a prompt-only ' +
        'skill, or test the scripts it ships ' +
        '(CONTRIBUTING.md, Adding a skill)',
    ];
  }

  const errors = files
    .filter((path) => !definesTests(path))
    .map(
      (path) =>
        `${prefix} tests/${basename(path)} defines no tests (expected \`test(...)\`, \`it(...)\` ` +
        'or `registerPackageSmoke(...)`)'
    );

  for (const script of scriptsOf(skillPath)) {
    if (!files.some((path) => namesScript(path, script))) {
      const rel = posixRelative(skillPath, script);
      errors.push(
        `${prefix} ${rel} has no test: import it, or run it by name (a spawn or exec call, or a ` +
          `path join ending in ${basename(script)}), in a test file under tests/ ` +
          `(for example tests/${stem(script)}.test.ts); a comment or an assertion that mentions ` +
          'the name does not count'
      );
    }
  }

  const harness = join(skillPath, 'tests', TS_HARNESS_NAME);
  // A copy with no template to match has drifted too.
  if (isFile(harness) && !(isFile(tsHarnessTemplate) && sameBytes(harness, tsHarnessTemplate))) {
    errors.push(
      `${prefix} tests/${TS_HARNESS_NAME} differs from templates/skill/tests/${TS_HARNESS_NAME}; ` +
        'edit the template, then copy it into every skill that ships it'
    );
  }
  for (const path of files) {
    if (TS_HARNESS_IMPORT_RE.test(readFileSync(path, 'utf8')) && !isFile(harness)) {
      errors.push(
        `${prefix} tests/${basename(path)} imports ./skill-smoke.ts but tests/${TS_HARNESS_NAME} ` +
          'is missing'
      );
    }
  }
  return errors;
}
