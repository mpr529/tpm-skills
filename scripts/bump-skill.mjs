#!/usr/bin/env node
/**
 * Bump one skill's version for a PR that changes it.
 *
 * Usage: pnpm run bump:skill -- <skill> <patch|minor> "<what changed for the user>" [--date YYYY-MM-DD]
 *
 * Sets SKILL.md `version` and `updated`, the `**Version:**` line in process-reference.md, and adds
 * the new top changelog row, then formats both files. Patch is for wording or cleanup; minor is
 * for behavior changes (CONTRIBUTING.md — Versioning a skill change).
 */
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { bumpSkillRelease, formatRepoFiles } from './bump-skill-release.mjs';

const USAGE =
  'usage: pnpm run bump:skill -- <skill> <patch|minor> "<what changed for the user>" [--date YYYY-MM-DD]';
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

function fail(message) {
  console.error(`bump:skill: ${message}`);
  console.error(USAGE);
  process.exit(1);
}

const args = process.argv.slice(2).filter((arg) => arg !== '--');
let today;
const dateAt = args.indexOf('--date');
if (dateAt >= 0) {
  today = args[dateAt + 1];
  if (!today || !DATE_RE.test(today)) fail('--date needs YYYY-MM-DD');
  args.splice(dateAt, 2);
}
const [skill, level, ...rest] = args;
const summary = rest.join(' ').trim();
if (!skill || !level || !summary) fail('missing arguments');
if (level !== 'patch' && level !== 'minor') fail(`level must be patch or minor, got ${level}`);
if (summary.includes('|')) fail('the changelog text cannot contain `|`');
const skillRoot = join(repoRoot, 'skills', skill);
if (!existsSync(join(skillRoot, 'SKILL.md'))) fail(`skills/${skill}/SKILL.md does not exist`);
if (!existsSync(join(skillRoot, 'process-reference.md'))) {
  fail(`skills/${skill} has no process-reference.md (CI-only skills are not versioned this way)`);
}

const release = bumpSkillRelease(skillRoot, summary, { today, level });
if (release) {
  formatRepoFiles(repoRoot, release.files);
  console.log('Next: run `pnpm validate:skills`.');
}
