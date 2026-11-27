import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { OXFMT_GLOB } from './oxfmt-glob.ts';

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

function readJson<T>(rel: string): T {
  return JSON.parse(readFileSync(join(root, rel), 'utf8')) as T;
}

function trackedFiles(...patterns: string[]): string[] {
  return execFileSync('git', ['ls-files', '--', ...patterns], { cwd: root, encoding: 'utf8' })
    .split('\n')
    .filter((file) => file && existsSync(join(root, file)));
}

const pending = (phase: string) => `pending ${phase}: converts to TypeScript there`;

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
    'skills/tpm-highlights-video/references/vendor/gsap.min.js',
    'vendored bundle pinned by vendor-manifest.json',
  ],
  ['automations/verify-maintain/pick.mjs', pending('Phase 3')],
  ['automations/verify-maintain/test/pick.test.mjs', pending('Phase 3')],
  ['automations/verify-maintain/test/prompt.test.mjs', pending('Phase 3')],
  ['scripts/bump-hyperframes-skill.mjs', pending('Phase 3')],
  ['scripts/bump-oxfmt-skills.mjs', pending('Phase 3')],
  ['scripts/bump-skill-release.mjs', pending('Phase 3')],
  ['scripts/bump-skill-release.test.mjs', pending('Phase 3')],
  ['scripts/bump-skill.mjs', pending('Phase 3')],
  ['scripts/check-vendor-manifest.mjs', pending('Phase 3')],
  ['scripts/ci-format.mjs', pending('Phase 3')],
  ['scripts/new-skill.mjs', pending('Phase 3')],
  ['scripts/renovate-config.test.mjs', pending('Phase 3')],
  ['scripts/run-check-vendor.mjs', pending('Phase 3')],
  ['scripts/skill-release-notes.mjs', pending('Phase 3')],
  ['scripts/skill-release-notes.test.mjs', pending('Phase 3')],
  ['scripts/sync-nvmrc.mjs', pending('Phase 3')],
  ['scripts/vendor-bundles.mjs', pending('Phase 3')],
  ['scripts/vendor-gsap.mjs', pending('Phase 3')],
  ['scripts/vendor-manifest-lib.mjs', pending('Phase 3')],
  ['scripts/vendor-manifest-lib.test.mjs', pending('Phase 3')],
  ['scripts/vendor.mjs', pending('Phase 3')],
  ['scripts/yaml-to-json.mjs', pending('Phase 3')],
  ['skills/tpm-highlights-video/scripts/synth.mjs', pending('Phase 9f')],
  ['skills/tpm-highlights-video/test/reel.test.js', pending('Phase 9f')],
  ['skills/tpm-highlights-video/test/synth.test.js', pending('Phase 9f')],
  ['skills/tpm-initiative-report/scripts/slides_api.js', pending('Phase 9b')],
  ['skills/tpm-initiative-report/scripts/slides_requests.js', pending('Phase 9b')],
  ['skills/tpm-initiative-report/test/initiative-data.test.js', pending('Phase 9b')],
  ['skills/tpm-initiative-report/test/slides_api.test.js', pending('Phase 9b')],
  ['skills/tpm-initiative-report/test/slides_requests.test.js', pending('Phase 9b')],
  ['skills/tpm-initiative-review-deck/scripts/slides_api.js', pending('Phase 9e')],
  ['skills/tpm-initiative-review-deck/scripts/slides_requests.js', pending('Phase 9e')],
  ['skills/tpm-initiative-review-deck/test/asks_slide.test.js', pending('Phase 9e')],
  ['skills/tpm-initiative-review-deck/test/slides_api.test.js', pending('Phase 9e')],
  ['skills/tpm-initiative-review-deck/test/slides_requests.test.js', pending('Phase 9e')],
  ['skills/tpm-pillar-review-deck/scripts/build_requests.js', pending('Phase 9c')],
  ['skills/tpm-pillar-review-deck/scripts/slides_api.js', pending('Phase 9c')],
  ['skills/tpm-pillar-review-deck/test/build_requests.test.js', pending('Phase 9c')],
  ['skills/tpm-pillar-review-deck/test/slides_api.test.js', pending('Phase 9c')],
  ['skills/tpm-sprint-review-slide/scripts/slides_api.js', pending('Phase 9a')],
  ['skills/tpm-sprint-review-slide/scripts/slides_requests.js', pending('Phase 9a')],
  ['skills/tpm-sprint-review-slide/test/slides_api.test.js', pending('Phase 9a')],
  ['skills/tpm-sprint-review-slide/test/slides_requests.test.js', pending('Phase 9a')],
]);

test('no .js, .mjs or .cjs file outside the allowlist', () => {
  const stray = trackedFiles('*.js', '*.mjs', '*.cjs').filter((file) => !JS_ALLOWLIST.has(file));
  assert.deepEqual(stray, [], 'convert these to .ts or add an allowlist row with a reason');
});

test('every allowlist row names a file that still exists', () => {
  const tracked = new Set(trackedFiles('*.js', '*.mjs', '*.cjs'));
  const stale = [...JS_ALLOWLIST.keys()].filter((file) => !tracked.has(file));
  assert.deepEqual(stale, [], 'delete the allowlist row of a file that was converted or removed');
});

test('a skill keeps a CommonJS package.json only while it still has CommonJS files', () => {
  const markers = trackedFiles('skills/*/package.json');
  for (const marker of markers) {
    const skill = dirname(marker);
    const parsed = readJson<{ type?: string }>(marker);
    assert.equal(parsed.type, 'commonjs', `${marker} exists only to keep CommonJS loading`);
    const stillJs = [...JS_ALLOWLIST]
      .filter(([, why]) => why.startsWith('pending'))
      .some(([file]) => file.startsWith(`${skill}/`) && /\.c?js$/.test(file));
    assert.ok(stillJs, `${skill} has no CommonJS file left; delete ${marker}`);
  }
  const pkg = readJson<PackageJson>('package.json');
  assert.ok(pkg.files.includes('!skills/*/package.json'), 'the CommonJS markers never ship');
});

test('package.json runs TypeScript from source', () => {
  const pkg = readJson<PackageJson>('package.json');
  assert.equal(pkg.type, 'module');
  assert.equal(pkg.scripts['typecheck'], 'tsc -b');
  assert.equal(pkg.scripts['lint'], 'oxlint -c oxlint.config.ts .');
});

test('format, lint-staged and the Oxfmt Renovate rule share one glob', () => {
  const pkg = readJson<PackageJson>('package.json');
  assert.equal(pkg.scripts['format'], `oxfmt --no-error-on-unmatched-pattern "${OXFMT_GLOB}"`);

  const lintStaged = readFileSync(join(root, '.lintstagedrc.ts'), 'utf8');
  assert.match(lintStaged, /import \{ OXFMT_GLOB \} from '\.\/scripts\/oxfmt-glob\.ts';/);
  assert.match(lintStaged, /\[OXFMT_GLOB\]:/);

  const renovate = readJson<{ packageRules: RenovateRule[] }>('renovate.json');
  const rule = renovate.packageRules.find((candidate) =>
    candidate.matchPackageNames?.includes('oxfmt')
  );
  assert.ok(rule?.postUpgradeTasks?.fileFilters?.includes(OXFMT_GLOB));
});
