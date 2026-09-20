#!/usr/bin/env node
/** Verify committed vendor files match vendor-manifest.json sha256 pins. */
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createVendorManifestApi } from './vendor-manifest-lib.mjs';

const repoRoot = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const skill = process.argv[2];

if (skill !== 'tpm-visualize') {
  console.error('Usage: node scripts/check-vendor-manifest.mjs tpm-visualize');
  process.exit(1);
}

const skillRoot = join(repoRoot, 'skills', skill);
const { readVendorManifest, assertVendorManifestMatches } = createVendorManifestApi({
  manifestNote: '',
  rebuildCommand: 'pnpm run vendor:tpm-visualize-mermaid',
});

const manifest = readVendorManifest(skillRoot);
const files = (manifest.bundles || []).map((entry) => entry.file);
assertVendorManifestMatches(skillRoot, files);
console.log(`OK: ${skill} vendor-manifest.json matches ${files.length} file(s)`);
