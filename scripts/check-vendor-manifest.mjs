#!/usr/bin/env node
/** Verify committed vendor files match vendor-manifest.json sha256 pins. */
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { VENDOR_COMMAND, vendorTargets } from './vendor-bundles.mjs';
import { createVendorManifestApi } from './vendor-manifest-lib.mjs';

const repoRoot = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const targets = vendorTargets();

const arg = process.argv[2];
const selected = !arg || arg === '--all' ? targets : targets.filter(({ skill }) => skill === arg);
if (selected.length === 0) {
  console.error('Usage: node scripts/check-vendor-manifest.mjs [<skill>|--all]');
  console.error(`Vendored skills: ${targets.map(({ skill }) => skill).join(', ')}`);
  process.exit(1);
}

for (const { skill, bundle } of selected) {
  const skillRoot = join(repoRoot, 'skills', skill);
  const api = createVendorManifestApi({
    manifestNote: '',
    rebuildCommand: `${VENDOR_COMMAND} -- ${bundle}`,
  });
  api.assertVendorManifestMatches(skillRoot, { vendorRoot: 'references/vendor' });
  const bundleCount = (api.readVendorManifest(skillRoot).bundles || []).length;
  console.log(`OK: ${skill} vendor-manifest.json matches ${bundleCount} file(s)`);
}
