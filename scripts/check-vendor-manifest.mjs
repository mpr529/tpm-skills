#!/usr/bin/env node
/** Verify committed vendor files match vendor-manifest.json sha256 pins. */
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createVendorManifestApi } from './vendor-manifest-lib.mjs';
import { VENDOR_MANIFEST_SKILLS } from './vendor-manifest-skills.mjs';

const repoRoot = join(fileURLToPath(new URL('.', import.meta.url)), '..');

function usage() {
  console.error(`Usage: node scripts/check-vendor-manifest.mjs [<skill>|--all]`);
  console.error(
    `Registered skills: ${VENDOR_MANIFEST_SKILLS.map((entry) => entry.skill).join(', ')}`
  );
  process.exit(1);
}

const arg = process.argv[2];
/** @type {typeof VENDOR_MANIFEST_SKILLS} */
let skills;
if (!arg || arg === '--all') {
  skills = VENDOR_MANIFEST_SKILLS;
} else {
  const entry = VENDOR_MANIFEST_SKILLS.find((skillEntry) => skillEntry.skill === arg);
  if (!entry) {
    usage();
  }
  skills = [entry];
}

for (const { skill, rebuildCommand, vendorRoot } of skills) {
  const skillRoot = join(repoRoot, 'skills', skill);
  const api = createVendorManifestApi({
    manifestNote: '',
    rebuildCommand,
  });
  api.assertVendorManifestMatches(skillRoot, { vendorRoot });
  const bundleCount = (api.readVendorManifest(skillRoot).bundles || []).length;
  console.log(`OK: ${skill} vendor-manifest.json matches ${bundleCount} file(s)`);
}
