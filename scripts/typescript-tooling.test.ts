import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, globSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { OXFMT_GLOB } from './oxfmt-glob.ts';
import {
  hasFields,
  isArrayOf,
  isRecord,
  isRecordOf,
  isString,
  optional,
  readJson,
  type Guard,
} from './test-json.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

interface PackageJson {
  type?: string;
  files: string[];
  scripts: Record<string, string>;
}

interface RenovateRule {
  matchPackageNames?: string[];
  postUpgradeTasks?: { fileFilters?: string[] };
}

const isPackageJson = hasFields<PackageJson>({
  type: optional(isString),
  files: isArrayOf(isString),
  scripts: isRecordOf(isString),
});

function readRepoJson<T>(rel: string, guard: Guard<T>): T {
  return readJson(join(root, rel), guard, rel);
}

function trackedFiles(...patterns: string[]): string[] {
  return execFileSync('git', ['ls-files', '--', ...patterns], { cwd: root, encoding: 'utf8' })
    .split('\n')
    .filter((file) => file && existsSync(join(root, file)));
}

/**
 * Every JavaScript file the repo may keep, with the reason. A `pending` row is a
 * file a later phase of the TypeScript migration converts; that phase deletes the
 * row, so only the permanent rows are left at the end.
 */
const JS_ALLOWLIST = new Map<string, string>([
  ['.pnpmfile.mjs', 'pnpm loads this exact file name'],
  [
    'skills/tpm-highlights-video/references/composition/reel.js',
    'browser runtime inlined into the HyperFrames HTML; Chromium cannot run .ts',
  ],
  [
    'skills/tpm-pillar-review-deck/vendor/initiative.mjs',
    'esbuild bundle of the initiative CLI, vendored whole and pinned by digest; it is built JavaScript, not source',
  ],
]);

test('no .js, .mjs, .cjs, .mts or .cts file outside the allowlist', () => {
  const stray = trackedFiles('*.js', '*.mjs', '*.cjs', '*.mts', '*.cts').filter(
    (file) => !JS_ALLOWLIST.has(file)
  );
  assert.deepEqual(stray, [], 'convert these to .ts or add an allowlist row with a reason');
});

test('every allowlist row names a file that still exists', () => {
  const tracked = new Set(trackedFiles('*.js', '*.mjs', '*.cjs', '*.mts', '*.cts'));
  const stale = [...JS_ALLOWLIST.keys()].filter((file) => !tracked.has(file));
  assert.deepEqual(stale, [], 'delete the allowlist row of a file that was converted or removed');
});

test('a skill keeps a CommonJS package.json only while it still has CommonJS files', () => {
  const markers = trackedFiles('skills/*/package.json').filter(
    (marker) => marker.split('/').length === 3
  );
  for (const marker of markers) {
    const skill = dirname(marker);
    const parsed = readRepoJson(marker, hasFields<{ type?: string }>({ type: optional(isString) }));
    assert.equal(parsed.type, 'commonjs', `${marker} exists only to keep CommonJS loading`);
    const stillJs = [...JS_ALLOWLIST]
      .filter(([, why]) => why.startsWith('pending'))
      .some(([file]) => file.startsWith(`${skill}/`) && /\.c?js$/.test(file));
    assert.ok(stillJs, `${skill} has no CommonJS file left; delete ${marker}`);
  }
  const pkg = readRepoJson('package.json', isPackageJson);
  assert.ok(pkg.files.includes('!skills/*/package.json'), 'the CommonJS markers never ship');
});

// A host project's package.json above an installed skill decides how Node loads its scripts: with
// no "type" Node warns on stderr, and "type": "commonjs" makes an ESM .ts script crash. The
// scripts/package.json next to the scripts ships with the skill and wins over the host's.
test('a skill that ships .ts scripts ships scripts/package.json with "type": "module"', () => {
  const withTs = new Set(globSync('skills/*/scripts/*.ts', { cwd: root }).map((f) => dirname(f)));
  const markers = globSync('skills/*/scripts/package.json', { cwd: root });
  assert.deepEqual(
    markers.map((marker) => dirname(marker)).sort(),
    [...withTs].sort(),
    'add skills/<name>/scripts/package.json to every skill with .ts scripts, and only those'
  );
  for (const marker of markers) {
    assert.deepEqual(readRepoJson(marker, isRecord), { type: 'module' }, marker);
  }
});

test('package.json runs TypeScript from source', () => {
  const pkg = readRepoJson('package.json', isPackageJson);
  assert.equal(pkg.type, 'module');
  assert.equal(pkg.scripts['typecheck'], 'tsc -b');
  assert.equal(pkg.scripts['lint'], 'oxlint -c oxlint.config.ts .');
});

test('format, lint-staged and the Oxfmt Renovate rule share one glob', () => {
  const pkg = readRepoJson('package.json', isPackageJson);
  assert.equal(pkg.scripts['format'], `oxfmt --no-error-on-unmatched-pattern "${OXFMT_GLOB}"`);

  const lintStaged = readFileSync(join(root, '.lintstagedrc.ts'), 'utf8');
  assert.match(lintStaged, /import \{ OXFMT_GLOB \} from '\.\/scripts\/oxfmt-glob\.ts';/);
  assert.match(lintStaged, /\[OXFMT_GLOB\]:/);

  const renovate = readRepoJson(
    'renovate.json',
    hasFields<{ packageRules: RenovateRule[] }>({ packageRules: isArrayOf(isRecord) })
  );
  const rule = renovate.packageRules.find((candidate) =>
    candidate.matchPackageNames?.includes('oxfmt')
  );
  assert.ok(rule?.postUpgradeTasks?.fileFilters?.includes(OXFMT_GLOB));
});
