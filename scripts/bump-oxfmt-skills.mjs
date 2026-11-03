#!/usr/bin/env node
/**
 * Patch-bump every skill that `pnpm run format` rewrote after an Oxfmt bump.
 *
 * Oxfmt is pre-1.0, so a minor bump can reformat shipped skill markdown.
 * validate:skills then requires a version bump for each touched skill. This
 * runs as the Oxfmt postUpgradeTask after format and no-ops for skills whose
 * version already moved past HEAD, so a later rebase does not bump twice.
 *
 * Pass a base ref (`node scripts/bump-oxfmt-skills.mjs origin/master`) to bump
 * a branch whose reformat is already committed.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { bumpSkillRelease, formatRepoFiles, shippedSkillChanges } from './bump-skill-release.mjs';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const baseRef = process.argv[2] ?? 'HEAD';

/** @param {string[]} args */
function git(args) {
  return execFileSync('git', args, {
    cwd: repoRoot,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

/** @param {string} text */
function skillVersion(text) {
  return text.match(/^version:\s*['"]?([^\n'"]+?)['"]?\s*$/m)?.[1];
}

const oxfmtVersion = JSON.parse(
  readFileSync(join(repoRoot, 'node_modules', 'oxfmt', 'package.json'), 'utf8')
).version;
const summary = `Reformat with oxfmt ${oxfmtVersion}.`;

const changed = shippedSkillChanges(
  git(['diff', '--name-only', baseRef, '--', 'skills/']).split('\n')
);

/** @type {string[]} */
const files = [];
for (const skill of changed) {
  const skillRoot = join(repoRoot, 'skills', skill);
  if (existsSync(join(skillRoot, '.no-process-reference'))) continue;
  const skillPath = join(skillRoot, 'SKILL.md');
  if (!existsSync(skillPath)) continue;
  let previous;
  try {
    previous = skillVersion(git(['show', `${baseRef}:skills/${skill}/SKILL.md`]));
  } catch {
    continue; // new skill: validate_skills does not require a bump
  }
  if (skillVersion(readFileSync(skillPath, 'utf8')) !== previous) {
    console.log(`${skill} version already changed; not bumping`);
    continue;
  }
  const release = bumpSkillRelease(skillRoot, summary);
  if (release) files.push(...release.files);
}
formatRepoFiles(repoRoot, files);
