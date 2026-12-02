import { readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, extname, join, relative, sep } from 'node:path';

const ROOT = join(import.meta.dirname, '..');
const TEMPLATE_DIR = join(ROOT, 'templates', 'skill', 'tests');
const TS_HARNESS_NAME = 'skill-smoke.ts';
const SMOKE_SUITE_NAME = 'skill.test.ts';
export const TS_HARNESS_TEMPLATE = join(TEMPLATE_DIR, TS_HARNESS_NAME);

const SCRIPT_SUFFIXES: ReadonlySet<string> = new Set(['.js', '.mjs', '.ts', '.mts']);
const TEST_FILE_RE = /^.+\.test\.(?:m?js|m?ts)$/;
const JS_TEST_RE = /^\s*(?:test|it)(?:\.\w+)?\(|^registerPackageSmoke\(/m;
const SMOKE_CALL_RE = /^registerPackageSmoke\(/m;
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
const IMPORT_BEFORE_RE = /(?:\bfrom|\bimport)\s*$/;
const IMPORT_LOOKBACK = 400;

/** Calls whose string arguments run a script or build its path. */
const REFERENCING_CALLS: ReadonlySet<string> = new Set([
  'import',
  'require',
  'spawn',
  'spawnSync',
  'exec',
  'execSync',
  'execFile',
  'execFileSync',
  'fork',
  'join',
  'resolve',
  'pathToFileURL',
  'URL',
]);

function calleeBefore(code: string, open: number): string {
  let end = open;
  while (end > 0 && /\s/.test(code.charAt(end - 1))) end--;
  let start = end;
  while (start > 0 && /[\w$]/.test(code.charAt(start - 1))) start--;
  return code.slice(start, end);
}

/**
 * The names of the calls whose argument list holds `index`, innermost first. `masked` is the code
 * with every string's characters blanked, so a bracket inside a string never counts.
 */
function enclosingCalls(masked: string, index: number): string[] {
  const calls: string[] = [];
  const pending: string[] = [];
  for (let at = index - 1; at >= 0; at--) {
    const char = masked.charAt(at);
    if (char === ')' || char === ']' || char === '}') {
      pending.push(char);
    } else if (char === '(' || char === '[' || char === '{') {
      if (pending.length > 0) pending.pop();
      else if (char === '(') calls.push(calleeBefore(masked, at));
    }
  }
  return calls;
}

function isAssertion(name: string): boolean {
  return name.startsWith('assert') || name === 'expect';
}

function namesScript(testPath: string, script: string): boolean {
  const code = readFileSync(testPath, 'utf8').replace(COMMENT_RE, '');
  const masked = code.replace(
    STRING_RE,
    (whole: string) => whole.charAt(0) + '_'.repeat(whole.length - 1)
  );
  const wanted = [basename(script), stem(script)];
  for (const match of code.matchAll(STRING_RE)) {
    const value = (match[2] ?? '').replaceAll('\\', '/');
    if (!wanted.includes(value.slice(value.lastIndexOf('/') + 1))) continue;
    const index = match.index;
    const before = masked.slice(Math.max(0, index - IMPORT_LOOKBACK), index);
    if (IMPORT_BEFORE_RE.test(before)) return true;
    for (const call of enclosingCalls(masked, index)) {
      if (REFERENCING_CALLS.has(call)) return true;
      if (isAssertion(call)) break;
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

/** Every skill with tests runs the shared structural checks, scripts or not. */
export function smokeSuiteErrors(skillDir: string, skillPath: string): string[] {
  if (!findTestFiles(skillPath).length) return [];
  const suite = join(skillPath, 'tests', SMOKE_SUITE_NAME);
  if (isFile(suite) && SMOKE_CALL_RE.test(readFileSync(suite, 'utf8'))) return [];
  return [
    `[${skillDir}] tests/${SMOKE_SUITE_NAME} must call \`registerPackageSmoke(...)\` so the shared ` +
      'structural checks run for this skill; copy ' +
      `templates/skill/tests/${SMOKE_SUITE_NAME} and templates/skill/tests/${TS_HARNESS_NAME} ` +
      'into its tests/ folder',
  ];
}
