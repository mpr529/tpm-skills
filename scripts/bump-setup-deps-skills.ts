#!/usr/bin/env node
// Renovate post-upgrade task for every skill whose scripts/setup.ts DEPS pins differ from HEAD:
// refresh that pin's INTEGRITY sha512 from the registry (`npm view`), then patch-bump the skill,
// so `pnpm validate:skills` passes on the Renovate PR. Renovate only rewrites the version.
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  formatRepoFiles,
  refreshSetupDepsSkills,
  setupDepsPins,
  type PinMap,
} from './bump-skill-release.ts';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

function pinsAtHead(relativePath: string): PinMap {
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

formatRepoFiles(
  repoRoot,
  refreshSetupDepsSkills({ skillsDir: join(repoRoot, 'skills'), pinsAtHead })
);
