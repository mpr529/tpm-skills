#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  bumpSkillRelease,
  formatRepoFiles,
  hyperframesPin,
  hyperframesSummary,
} from './bump-skill-release.ts';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const relativePath = 'skills/tpm-highlights-video/scripts/assemble.ts';
const assemblePath = join(repoRoot, relativePath);
const skillRoot = join(repoRoot, 'skills', 'tpm-highlights-video');

const current = hyperframesPin(readFileSync(assemblePath, 'utf8'));
let previous: string | null = null;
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
  process.stdout.write(`hyperframes ${current} unchanged; not bumping tpm-highlights-video\n`);
  process.exit(0);
}

const release = bumpSkillRelease({ skillRoot, summary: hyperframesSummary(current) });
if (!release) {
  process.exit(0);
}
formatRepoFiles(repoRoot, release.files);
