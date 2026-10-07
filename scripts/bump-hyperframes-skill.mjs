#!/usr/bin/env node
/**
 * Patch-bump tpm-highlights-video when Renovate changes HYPERFRAMES_VERSION.
 *
 * The regex manager edits assemble.py directly. This runs as its postUpgradeTask
 * and no-ops when that pin matches HEAD, so a later rebase does not bump twice.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { bumpSkillRelease, formatRepoFiles, hyperframesPin } from './bump-skill-release.mjs';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const relativePath = 'skills/tpm-highlights-video/references/assemble.py';
const assemblePath = join(repoRoot, relativePath);
const skillRoot = join(repoRoot, 'skills', 'tpm-highlights-video');

const current = hyperframesPin(readFileSync(assemblePath, 'utf8'));
let previous = null;
try {
  previous = hyperframesPin(
    execFileSync('git', ['show', `HEAD:${relativePath}`], {
      cwd: repoRoot,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    })
  );
} catch {
  previous = null;
}

if (current === previous) {
  console.log(`hyperframes ${current} unchanged; not bumping tpm-highlights-video`);
  process.exit(0);
}

const summary = `Vendor hyperframes ${current}.`;
const release = bumpSkillRelease(skillRoot, summary);
if (!release) {
  process.exit(0);
}
formatRepoFiles(repoRoot, release.files);
