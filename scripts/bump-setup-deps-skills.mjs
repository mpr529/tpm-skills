#!/usr/bin/env node
// Renovate post-upgrade task: patch-bump every skill whose scripts/setup.py DEPS pins
// differ from HEAD, so `pnpm validate:skills` passes on the Renovate PR.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { bumpSkillRelease, formatRepoFiles, setupDepsPins } from './bump-skill-release.mjs';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const skillsDir = join(repoRoot, 'skills');

function pinsAtHead(relativePath) {
  try {
    return setupDepsPins(
      execFileSync('git', ['show', `HEAD:${relativePath}`], {
        cwd: repoRoot,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      })
    );
  } catch {
    return {};
  }
}

const files = [];
for (const skill of readdirSync(skillsDir).sort()) {
  const relativePath = `skills/${skill}/scripts/setup.py`;
  const setupPath = join(repoRoot, relativePath);
  if (!existsSync(setupPath)) continue;
  const current = setupDepsPins(readFileSync(setupPath, 'utf8'));
  const previous = pinsAtHead(relativePath);
  const changed = Object.entries(current).filter(([name, pin]) => previous[name] !== pin);
  if (changed.length === 0) {
    console.log(`${skill}: setup.py pins unchanged; not bumping`);
    continue;
  }
  const summary = `Install ${changed.map(([name, pin]) => `${name} ${pin}`).join(' and ')} at build.`;
  const release = bumpSkillRelease(join(skillsDir, skill), summary);
  if (release) files.push(...release.files);
}
formatRepoFiles(repoRoot, files);
