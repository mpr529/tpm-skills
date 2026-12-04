#!/usr/bin/env node
// Renovate post-upgrade task for every skill whose scripts/setup.ts DEPS pins differ from HEAD:
// refresh that pin's INTEGRITY sha512 from the registry (`npm view`), then patch-bump the skill,
// so `pnpm validate:skills` passes on the Renovate PR. Renovate only rewrites the version.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  assertNoDependencies,
  bumpSkillRelease,
  formatRepoFiles,
  npmIntegrity,
  setupDepsIntegrity,
  setupDepsPins,
  setupDepsSummary,
  withSetupIntegrity,
  type PinMap,
} from './bump-skill-release.ts';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const skillsDir = join(repoRoot, 'skills');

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

const files: string[] = [];
for (const skill of readdirSync(skillsDir).sort()) {
  const relativePath = `skills/${skill}/scripts/setup.ts`;
  const setupPath = join(repoRoot, relativePath);
  if (!existsSync(setupPath)) continue;
  const text = readFileSync(setupPath, 'utf8');
  const current = setupDepsPins(text);
  const previous = pinsAtHead(relativePath);
  const changed = Object.fromEntries(
    Object.entries(current).filter(([name, pin]) => previous[name] !== pin)
  );
  if (Object.keys(changed).length === 0) {
    console.log(`${skill}: setup.ts pins unchanged; not bumping`);
    continue;
  }
  const integrity = setupDepsIntegrity(text);
  for (const [name, pin] of Object.entries(changed)) {
    assertNoDependencies(name, pin);
    integrity[name] = npmIntegrity(name, pin);
  }
  writeFileSync(setupPath, withSetupIntegrity(text, integrity));
  const release = bumpSkillRelease({
    skillRoot: join(skillsDir, skill),
    summary: setupDepsSummary(changed),
  });
  if (release) files.push(...release.files, setupPath);
}
formatRepoFiles(repoRoot, files);
