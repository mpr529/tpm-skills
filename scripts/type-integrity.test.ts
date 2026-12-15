/**
 * A pull-request copy of `@workiva/eslint-plugin-type-integrity validate`. gha-ts `checks.yaml`
 * runs that tool only on `master` pushes, with `continue-on-error`, and reports the result only
 * to Splunk, so a broken tsconfig layout would merge with every check green. Installing the
 * plugin here would pull eslint from JFrog, which has failed that job before, so this file
 * re-implements, with Node built-ins and git, the plugin rules that apply to a repo with no pnpm
 * workspace packages:
 *
 * - `no-untargeted-ts-files`: every tracked `.ts` file is matched by the `include` or `files` of
 *   a `tsconfig*.json` in the folder of its nearest `package.json`. The plugin does not follow
 *   `references`, so a config in a subfolder (the old `scripts/tsconfig.json`) does not count,
 *   and each `skills/<name>/scripts/package.json` starts a package of its own.
 * - `no-default-targeting-tsconfig-files`: every `tsconfig*.json` declares `files` or `include`.
 * - `invalid-typecheck-script`: a `typecheck` script in a `package.json` is `tsc -b`.
 * - `tsconfig-missing-workiva-extends` (a warning that `validate` still counts as a problem): a
 *   tsconfig that targets files extends `@workiva/tsconfig` somewhere in its `extends` chain.
 *
 * `scripts/strict-projects.test.ts` checks that every tsconfig with sources is one `tsc -b` builds.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, matchesGlob, normalize, relative, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

const TSCONFIG_NAME = /^tsconfig(\..+)?\.json$/;
// The plugin lists a package's tsconfigs with the glob `tsconfig.*json`.
const PACKAGE_TSCONFIG_NAME = /^tsconfig\..*json$/;
const TS_FILE = /\.(ts|tsx)$/;
const CONFIG_DIR = '${configDir}';

type Json = Record<string, unknown>;

interface Targeting {
  include?: string[];
  exclude?: string[];
  files?: string[];
}

/** tsconfig files are JSON with comments and trailing commas. */
function readJsonc(path: string): Json | undefined {
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    return undefined;
  }
  const json = text.replace(
    /("(?:[^"\\]|\\.)*")|\/\/[^\n]*|\/\*[\s\S]*?\*\/|,(?=\s*[}\]])/g,
    (_match, str?: string) => str ?? ''
  );
  try {
    const value: unknown = JSON.parse(json);
    return value !== null && typeof value === 'object' && !Array.isArray(value)
      ? (value as Json)
      : undefined;
  } catch {
    return undefined;
  }
}

function extendsSpecifiers(config: Json | undefined): string[] {
  const ext = config?.['extends'];
  if (typeof ext === 'string') return [ext];
  return Array.isArray(ext) ? ext.filter((s): s is string => typeof s === 'string') : [];
}

/** Resolves an `extends` entry the way tsc does: a relative path, or a package export. */
function resolveExtends(specifier: string, fromConfig: string): string | undefined {
  if (specifier.startsWith('./') || specifier.startsWith('../') || isAbsolute(specifier)) {
    const base = resolve(dirname(fromConfig), specifier);
    return [base, `${base}.json`].find((path) => readJsonc(path) !== undefined);
  }
  const require = createRequire(fromConfig);
  for (const candidate of [specifier, `${specifier}.json`, `${specifier}/tsconfig.json`]) {
    try {
      const resolved = require.resolve(candidate);
      if (resolved.endsWith('.json')) return resolved;
    } catch {
      // Not resolvable from here; tsc would report it, and the plugin skips it.
    }
  }
  return undefined;
}

/** `files`, `include`, `exclude` after `extends`: the nearest config that sets a field wins. */
function collectTargeting(configPath: string, visiting = new Set<string>()): Targeting {
  if (visiting.has(configPath)) return {};
  visiting.add(configPath);
  const config = readJsonc(configPath);
  const result: Targeting = {};
  for (const specifier of extendsSpecifiers(config)) {
    const base = resolveExtends(specifier, configPath);
    if (base) Object.assign(result, collectTargeting(base, visiting));
  }
  for (const key of ['files', 'include', 'exclude'] as const) {
    const value = config?.[key];
    if (!Array.isArray(value)) continue;
    result[key] = value
      .filter((p): p is string => typeof p === 'string')
      .map((p) => (p.startsWith(CONFIG_DIR) ? p : resolve(dirname(configPath), p)));
  }
  visiting.delete(configPath);
  return result;
}

function extendsChain(configPath: string, seen = new Set<string>()): string[] {
  if (seen.has(configPath)) return [];
  seen.add(configPath);
  const specifiers = extendsSpecifiers(readJsonc(configPath));
  return specifiers.concat(
    specifiers.flatMap((specifier) => {
      const base = resolveExtends(specifier, configPath);
      return base ? extendsChain(base, seen) : [];
    })
  );
}

function matchesPattern(relativePath: string, pattern: string): boolean {
  const normalized = pattern.replace(/^\.\//, '').replace(/\/+$/, '');
  return matchesGlob(relativePath, normalized) || matchesGlob(relativePath, `${normalized}/**`);
}

function isTargetedBy(configPath: string, file: string): boolean {
  const configDir = dirname(configPath);
  const merged = collectTargeting(configPath);
  const absolute = (p: string): string =>
    p.startsWith(CONFIG_DIR) ? join(configDir, p.slice(CONFIG_DIR.length)) : p;
  const fromConfig = (p: string): string =>
    relative(configDir, absolute(p)).split('\\').join('/') || '**/*';
  const files = (merged.files ?? []).map((p) => normalize(absolute(p)));
  if (files.includes(file)) return true;
  const include = merged.include?.map(fromConfig) ?? (merged.files ? [] : ['**/*']);
  const exclude = merged.exclude?.map(fromConfig) ?? ['node_modules'];
  const rel = relative(configDir, file);
  return (
    include.some((pattern) => matchesPattern(rel, pattern)) &&
    !exclude.some((pattern) => matchesPattern(rel, pattern))
  );
}

/** Every problem `type-integrity validate` would report for `tracked` (paths relative to `root`). */
function typeIntegrityProblems(root: string, tracked: readonly string[]): string[] {
  const files = new Set(tracked);
  const name = (path: string): string => path.split('/').pop() ?? path;
  const problems: string[] = [];

  const workspace = files.has('pnpm-workspace.yaml')
    ? readFileSync(join(root, 'pnpm-workspace.yaml'), 'utf8')
    : '';
  if (/^packages:/m.test(workspace)) {
    problems.push(
      'pnpm-workspace.yaml: declares packages, so the plugin also applies its monorepo root ' +
        'rules, which this test does not check'
    );
  }

  const packageRoot = (file: string): string | undefined => {
    for (let dir = dirname(file); ; dir = dirname(dir)) {
      if (files.has(dir === '.' ? 'package.json' : `${dir}/package.json`)) return dir;
      if (dir === '.') return undefined;
    }
  };
  const tsconfigsIn = (dir: string): string[] =>
    tracked.filter((path) => dirname(path) === dir && PACKAGE_TSCONFIG_NAME.test(name(path)));

  for (const file of tracked) {
    if (!TS_FILE.test(file)) continue;
    const pkg = packageRoot(file);
    if (pkg === undefined) continue;
    const absolute = join(root, file);
    if (!tsconfigsIn(pkg).some((config) => isTargetedBy(join(root, config), absolute))) {
      problems.push(`${file}: Not targeted by a tsconfig (in ${pkg}/, beside its package.json)`);
    }
  }

  for (const config of tracked.filter((path) => TSCONFIG_NAME.test(name(path)))) {
    const json = readJsonc(join(root, config));
    if (json && !('files' in json) && !('include' in json)) {
      problems.push(`${config}: must declare "files" or "include" (use "files": [] for none)`);
      // The plugin reads this config's files with tsc, which usually rejects a base config.
      continue;
    }
    const targetsFiles = tracked.some(
      (file) => TS_FILE.test(file) && isTargetedBy(join(root, config), join(root, file))
    );
    const workiva = extendsChain(join(root, config)).some((s) => s.startsWith('@workiva/tsconfig'));
    if (targetsFiles && !workiva) {
      problems.push(`${config}: does not extend @workiva/tsconfig`);
    }
  }

  for (const pkg of tracked.filter((path) => name(path) === 'package.json')) {
    const scripts = readJsonc(join(root, pkg))?.['scripts'] as Json | undefined;
    const typecheck = scripts?.['typecheck'];
    if (typeof typecheck === 'string' && !['tsc -b', 'tsc --build'].includes(typecheck)) {
      problems.push(
        `${pkg}: the typecheck script must be "tsc -b", not ${JSON.stringify(typecheck)}`
      );
    }
  }
  return problems;
}

test('the repo passes the type-integrity rules that validate runs on master', () => {
  const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: repoRoot, encoding: 'utf8' })
    .split('\0')
    .filter(Boolean);
  assert.deepEqual(typeIntegrityProblems(repoRoot, tracked), []);
});

function fixture(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'type-integrity-'));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  return dir;
}

function problemsIn(files: Record<string, string>): string[] {
  const dir = fixture(files);
  try {
    return typeIntegrityProblems(dir, Object.keys(files));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const WORKIVA = '{ "extends": "@workiva/tsconfig/node", ';

test('a .ts file no root tsconfig includes is reported', () => {
  assert.deepEqual(
    problemsIn({
      'package.json': '{ "scripts": { "typecheck": "tsc -b" } }',
      'tsconfig.json': '{ "files": [], "references": [{ "path": "tsconfig.src.json" }] }',
      'tsconfig.src.json': `${WORKIVA}"include": ["src/**/*.ts"] }`,
      'src/a.ts': '',
      'tools/b.ts': '',
    }),
    ['tools/b.ts: Not targeted by a tsconfig (in ./, beside its package.json)']
  );
});

test('a tsconfig in a subfolder does not count, even when tsc -b builds it', () => {
  assert.deepEqual(
    problemsIn({
      'package.json': '{}',
      'tsconfig.json': '{ "files": [], "references": [{ "path": "scripts" }] }',
      'scripts/tsconfig.json': `${WORKIVA}"include": ["**/*.ts", "../automations/**/*.ts"] }`,
      'scripts/a.ts': '',
      'automations/b.ts': '',
    }),
    [
      'scripts/a.ts: Not targeted by a tsconfig (in ./, beside its package.json)',
      'automations/b.ts: Not targeted by a tsconfig (in ./, beside its package.json)',
    ]
  );
});

test('a nested package.json needs its own tsconfig', () => {
  const files = {
    'package.json': '{}',
    'tsconfig.json': `${WORKIVA}"include": ["skills/*/scripts/*.ts"] }`,
    'skills/a/scripts/package.json': '{ "type": "module" }',
    'skills/a/scripts/run.ts': '',
  };
  assert.deepEqual(problemsIn(files), [
    'skills/a/scripts/run.ts: Not targeted by a tsconfig (in skills/a/scripts/, beside its package.json)',
  ]);
  assert.deepEqual(
    problemsIn({
      ...files,
      'skills/a/scripts/tsconfig.json':
        '{ "extends": "../../../tsconfig.json", "include": ["*.ts"] }',
    }),
    []
  );
});

test('a default include of **/* skips dot folders, as the plugin does', () => {
  assert.deepEqual(
    problemsIn({
      'package.json': '{}',
      'tsconfig.json': `${WORKIVA}"exclude": [] }`,
      'src/a.ts': '',
      '.github/scripts/b.ts': '',
    }),
    [
      '.github/scripts/b.ts: Not targeted by a tsconfig (in ./, beside its package.json)',
      'tsconfig.json: must declare "files" or "include" (use "files": [] for none)',
    ]
  );
});

test('a tsconfig without files or include is reported, even as a base config', () => {
  assert.deepEqual(
    problemsIn({
      'package.json': '{}',
      'tsconfig.base.json': '{ "compilerOptions": { "strict": true } }',
      'tsconfig.json': '{ "extends": "./tsconfig.base.json", "files": [] }',
    }),
    ['tsconfig.base.json: must declare "files" or "include" (use "files": [] for none)']
  );
});

test('a typecheck script that is not tsc -b is reported', () => {
  assert.deepEqual(
    problemsIn({
      'package.json': '{ "scripts": { "typecheck": "echo none" } }',
      'tools/package.json': '{ "scripts": { "typecheck": "tsc --build" } }',
    }),
    ['package.json: the typecheck script must be "tsc -b", not "echo none"']
  );
});

test('a tsconfig that targets files without @workiva/tsconfig is reported', () => {
  assert.deepEqual(
    problemsIn({
      'package.json': '{}',
      'tsconfig.json': '{ "include": ["src"] }',
      'src/a.ts': '',
    }),
    ['tsconfig.json: does not extend @workiva/tsconfig']
  );
});

test('workspace packages are flagged, since the monorepo rules are not mirrored', () => {
  assert.equal(problemsIn({ 'pnpm-workspace.yaml': "packages:\n  - 'apps/*'\n" }).length, 1);
});
