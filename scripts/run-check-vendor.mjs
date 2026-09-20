#!/usr/bin/env node
/** Regenerate vendored skill artifacts, verify manifests, and fail on uncommitted drift. */
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { VENDOR_MANIFEST_SKILLS } from './vendor-manifest-skills.mjs';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

for (const { vendorScript } of VENDOR_MANIFEST_SKILLS) {
  const result = spawnSync('node', [join(repoRoot, vendorScript)], {
    cwd: repoRoot,
    stdio: 'inherit',
  });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

const check = spawnSync('node', ['scripts/check-vendor-manifest.mjs', '--all'], {
  cwd: repoRoot,
  stdio: 'inherit',
});
if (check.status !== 0) {
  process.exit(check.status ?? 1);
}

const gitDiffPaths = VENDOR_MANIFEST_SKILLS.flatMap((entry) => entry.gitDiffPaths);
const diff = spawnSync('git', ['diff', '--exit-code', ...gitDiffPaths], {
  cwd: repoRoot,
  stdio: 'inherit',
});
process.exit(diff.status ?? 0);
