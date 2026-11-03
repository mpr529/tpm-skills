#!/usr/bin/env node
/** Regenerate vendored skill artifacts, verify manifests, and fail on uncommitted drift. */
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { targetPaths, vendorTargets } from './vendor-bundles.mjs';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

for (const script of ['scripts/vendor.mjs', 'scripts/check-vendor-manifest.mjs']) {
  const result = spawnSync('node', [script], { cwd: repoRoot, stdio: 'inherit' });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

const diff = spawnSync('git', ['diff', '--exit-code', ...vendorTargets().flatMap(targetPaths)], {
  cwd: repoRoot,
  stdio: 'inherit',
});
process.exit(diff.status ?? 0);
