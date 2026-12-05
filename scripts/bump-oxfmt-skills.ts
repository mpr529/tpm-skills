#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { bumpSkillRelease, formatRepoFiles, shippedSkillChanges } from './bump-skill-release.ts';
import { readPackageVersion } from './json-file.ts';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const baseRef = process.argv[2] ?? 'HEAD';

function git(args: string[]): string {
  return execFileSync('git', args, {
    cwd: repoRoot,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function skillVersion(text: string): string | undefined {
  return text.match(/^version:\s*['"]?([^\n'"]+?)['"]?\s*$/m)?.[1];
}

const oxfmtVersion = readPackageVersion(join(repoRoot, 'node_modules', 'oxfmt', 'package.json'));
const summary = `Reformat with oxfmt ${oxfmtVersion}.`;

const changed = shippedSkillChanges(
  git(['diff', '--name-only', baseRef, '--', 'skills/']).split('\n')
);

const files: string[] = [];
for (const skill of changed) {
  const skillRoot = join(repoRoot, 'skills', skill);
  if (existsSync(join(skillRoot, '.no-process-reference'))) continue;
  const skillPath = join(skillRoot, 'SKILL.md');
  if (!existsSync(skillPath)) continue;
  let previous: string | undefined;
  try {
    previous = skillVersion(git(['show', `${baseRef}:skills/${skill}/SKILL.md`]));
  } catch {
    continue;
  }
  if (skillVersion(readFileSync(skillPath, 'utf8')) !== previous) {
    process.stdout.write(`${skill} version already changed; not bumping\n`);
    continue;
  }
  const release = bumpSkillRelease({ skillRoot, summary });
  if (release) files.push(...release.files);
}
formatRepoFiles(repoRoot, files);
