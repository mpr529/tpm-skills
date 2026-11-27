/**
 * Skill test coverage: every skill ships tests, so a change to a skill has something to break.
 * The skill validator calls `coverageErrors()` for every skill, so `pnpm validate:skills` (and
 * `pnpm run ci`) fail when:
 *
 * 1. A skill has no test file under `skills/<name>/test/` (`test_*.py`, or `*.test.js`,
 *    `*.test.mjs`, `*.test.ts`, `*.test.mts`).
 * 2. A test file defines no tests (an empty file, or only imports). A `registerPackageSmoke(...)`
 *    call counts, like a Python `PackageSmoke` subclass, because the harness supplies the tests.
 * 3. A script under `skills/<name>/scripts/` (`.js`, `.mjs`, `.ts`, `.mts`, `.py`) has no test that
 *    names it, either in the test file's name (`extract_jira.py` is covered by
 *    `test_extract_jira.py` or `extract-jira.test.js`) or in its text.
 * 4. A skill carries a `test/skill-smoke.ts` that differs from `templates/skill/test/skill-smoke.ts`
 *    (or, for a skill not yet converted to TypeScript, a `test/skill_smoke.py` that differs from
 *    `templates/skill/test/skill_smoke.py`). The harness is copied, not imported, because a skill
 *    ships alone; the copies must stay identical.
 *
 * A prompt-only skill starts from `templates/skill/test/`: `pnpm run new:skill` copies
 * `skill-smoke.ts` and the starter `skill.test.ts` into `skills/<name>/test/`; then add the
 * contract tests for the tables, formulas, templates, and rules that skill defines.
 * `scripts/run_skill_node_tests.sh` runs them (`scripts/run_skill_tests.sh` runs the Python suites
 * still waiting to be converted).
 */

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, extname, join, relative, sep } from 'node:path';

const ROOT = join(import.meta.dirname, '..');
const TEMPLATE_DIR = join(ROOT, 'templates', 'skill', 'test');
const HARNESS_NAME = 'skill_smoke.py';
export const HARNESS_TEMPLATE = join(TEMPLATE_DIR, HARNESS_NAME);
const TS_HARNESS_NAME = 'skill-smoke.ts';
export const TS_HARNESS_TEMPLATE = join(TEMPLATE_DIR, TS_HARNESS_NAME);

const SCRIPT_SUFFIXES: ReadonlySet<string> = new Set(['.js', '.mjs', '.ts', '.mts', '.py']);
const TEST_FILE_RE = /^(?:test_.+\.py|.+\.test\.(?:m?js|m?ts))$/;
const PY_TEST_RE = /^\s*def test_\w+|^class \w+\((?:[\w.]*\.)?PackageSmoke\)/m;
const JS_TEST_RE = /^\s*(?:test|it)(?:\.\w+)?\(|^registerPackageSmoke\(/m;
const PY_HARNESS_IMPORT_RE = /^import skill_smoke\b/m;
const TS_HARNESS_IMPORT_RE =
  /\bfrom\s+['"]\.\/skill-smoke\.ts['"]|^import\s+['"]\.\/skill-smoke\.ts['"]/m;

function normalize(name: string): string {
  return name.replace(/[-_]/g, '').toLowerCase();
}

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
  for (let index = 0; index < Math.min(left.length, right.length); index++) {
    const x = left[index]!;
    const y = right[index]!;
    if (x !== y) return x < y ? -1 : 1;
  }
  return left.length - right.length;
}

function findTestFiles(skillPath: string): string[] {
  const testDir = join(skillPath, 'test');
  if (!isDir(testDir)) return [];
  return readdirSync(testDir)
    .filter((name) => TEST_FILE_RE.test(name) && isFile(join(testDir, name)))
    .sort()
    .map((name) => join(testDir, name));
}

export function definesTests(path: string): boolean {
  const pattern = extname(path) === '.py' ? PY_TEST_RE : JS_TEST_RE;
  return pattern.test(readFileSync(path, 'utf8'));
}

function scriptsOf(skillPath: string): string[] {
  const scripts = join(skillPath, 'scripts');
  if (!isDir(scripts)) return [];
  return readdirSync(scripts, { recursive: true, encoding: 'utf8' })
    .map((rel) => join(scripts, rel))
    .filter((path) => SCRIPT_SUFFIXES.has(extname(path)) && isFile(path))
    .sort(byParts);
}

function namesScript(testPath: string, script: string): boolean {
  if (normalize(stem(testPath)).includes(normalize(stem(script)))) return true;
  const text = readFileSync(testPath, 'utf8');
  return text.includes(basename(script)) || text.includes(stem(script));
}

function sameBytes(a: string, b: string): boolean {
  return readFileSync(a).equals(readFileSync(b));
}

export function coverageErrors(
  skillDir: string,
  skillPath: string,
  harnessTemplate: string = HARNESS_TEMPLATE,
  tsHarnessTemplate: string = TS_HARNESS_TEMPLATE
): string[] {
  const prefix = `[${skillDir}]`;
  const files = findTestFiles(skillPath);
  if (!files.length) {
    return [
      `${prefix} ships no tests. Add skills/${skillDir}/test/skill.test.ts (or another *.test.ts): ` +
        'start from templates/skill/test/skill.test.ts and skill-smoke.ts for a prompt-only ' +
        'skill, or test the scripts it ships ' +
        '(CONTRIBUTING.md, Adding a skill)',
    ];
  }

  const errors = files
    .filter((path) => !definesTests(path))
    .map(
      (path) =>
        `${prefix} test/${basename(path)} defines no tests (expected \`def test_...\` or a ` +
        '`PackageSmoke` subclass for Python, `test(...)`, `it(...)` or ' +
        '`registerPackageSmoke(...)` for JavaScript or TypeScript)'
    );

  for (const script of scriptsOf(skillPath)) {
    if (!files.some((path) => namesScript(path, script))) {
      const rel = posixRelative(skillPath, script);
      const example = ['.ts', '.mts'].includes(extname(script))
        ? `test/${stem(script)}.test.ts`
        : `test/test_${stem(script)}.py`;
      errors.push(
        `${prefix} ${rel} has no test: name it in a test file under test/ (for example ${example})`
      );
    }
  }

  const harnesses = [
    { name: HARNESS_NAME, template: harnessTemplate, imports: PY_HARNESS_IMPORT_RE, py: true },
    {
      name: TS_HARNESS_NAME,
      template: tsHarnessTemplate,
      imports: TS_HARNESS_IMPORT_RE,
      py: false,
    },
  ];
  for (const { name, template, imports, py } of harnesses) {
    const harness = join(skillPath, 'test', name);
    // A skill-smoke.ts copy with no template to match has drifted; a Python copy is only checked
    // while its template is still there.
    if (isFile(harness) && (isFile(template) ? !sameBytes(harness, template) : !py)) {
      errors.push(
        `${prefix} test/${name} differs from templates/skill/test/${name}; ` +
          'edit the template, then copy it into every skill that ships it'
      );
    }
    for (const path of files) {
      if ((extname(path) === '.py') !== py) continue;
      if (imports.test(readFileSync(path, 'utf8')) && !isFile(harness)) {
        const module = py ? 'skill_smoke' : './skill-smoke.ts';
        errors.push(
          `${prefix} test/${basename(path)} imports ${module} but test/${name} is missing`
        );
      }
    }
  }
  return errors;
}
