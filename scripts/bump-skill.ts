#!/usr/bin/env node
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { bumpSkillRelease, formatRepoFiles } from './bump-skill-release.ts';

const USAGE =
  'usage: pnpm run bump:skill -- <skill> <patch|minor> "<what changed for the user>" [--date YYYY-MM-DD]';
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

function fail(message: string): never {
  console.error(`bump:skill: ${message}`);
  console.error(USAGE);
  process.exit(1);
}

const args = process.argv.slice(2).filter((arg) => arg !== '--');
let today: string | undefined;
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
if (!existsSync(join(skillRoot, 'references', 'process-reference.md'))) {
  fail(
    `skills/${skill} has no references/process-reference.md (CI-only skills are not versioned this way)`
  );
}

const release = bumpSkillRelease({ skillRoot, summary, options: { today, level } });
if (release) {
  formatRepoFiles(repoRoot, release.files);
  process.stdout.write('Next: run `pnpm validate:skills`.\n');
}
