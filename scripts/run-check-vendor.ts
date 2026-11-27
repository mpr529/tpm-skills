#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { targetPaths, vendorTargets } from './vendor-bundles.ts';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

for (const script of ['scripts/vendor.ts', 'scripts/check-vendor-manifest.ts']) {
  const result = spawnSync('node', [script], { cwd: repoRoot, stdio: 'inherit' });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

const diff = spawnSync('git', ['diff', '--exit-code', ...vendorTargets().flatMap(targetPaths)], {
  cwd: repoRoot,
  stdio: 'inherit',
});
process.exit(diff.status ?? 0);
