#!/usr/bin/env node
/**
 * Rebuild vendored bundles from the pinned root devDependencies.
 *
 * Usage: pnpm run vendor [-- <bundle>]   (no argument rebuilds every bundle)
 */
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { VENDOR_BUNDLES } from './vendor-bundles.mjs';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const wanted = process.argv.slice(2).filter((arg) => arg !== '--');

const bundles = wanted.length
  ? wanted.map((name) => {
      const entry = VENDOR_BUNDLES.find(({ bundle }) => bundle === name);
      if (!entry) {
        console.error(
          `vendor: unknown bundle ${name}; known: ${VENDOR_BUNDLES.map((b) => b.bundle).join(', ')}`
        );
        process.exit(1);
      }
      return entry;
    })
  : VENDOR_BUNDLES;

for (const { vendorScript } of bundles) {
  const result = spawnSync('node', [join(repoRoot, vendorScript)], {
    cwd: repoRoot,
    stdio: 'inherit',
  });
  if (result.status !== 0) process.exit(result.status ?? 1);
}
