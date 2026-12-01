#!/usr/bin/env node
import { execFileSync } from 'node:child_process';

import { parse } from 'yaml';

import { valueAt } from './json-file.ts';

const FRONTMATTER_RE = /^---\r?\n([\s\S]*?)\r?\n---/;

function git(args: string[]): string {
  return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

function tryGit(args: string[]): string | null {
  try {
    return git(args);
  } catch {
    return null;
  }
}

function frontmatterVersion(yamlText: string): unknown {
  try {
    const frontmatter = parse(yamlText);
    // A tag from before the field moved under `metadata:` still carries a top-level `version`.
    return valueAt(frontmatter, 'metadata', 'version') ?? valueAt(frontmatter, 'version');
  } catch {
    return undefined;
  }
}

function skillVersions(ref: string): Map<string, string> {
  const versions = new Map<string, string>();
  const listing = tryGit(['ls-tree', '--name-only', `${ref}:skills`]);
  for (const name of (listing ?? '').split('\n').filter(Boolean)) {
    if (tryGit(['cat-file', '-e', `${ref}:skills/${name}/.no-process-reference`]) !== null) {
      continue;
    }
    const text = tryGit(['show', `${ref}:skills/${name}/SKILL.md`]);
    const match = text?.match(FRONTMATTER_RE);
    if (!match || match[1] === undefined) {
      continue;
    }
    versions.set(name, String(frontmatterVersion(match[1]) ?? 'unknown'));
  }
  return versions;
}

const args = process.argv.slice(2).filter((arg) => arg !== '--');
const to = args[1] ?? 'HEAD';
const from = args[0] ?? git(['describe', '--tags', '--abbrev=0', `${to}^`]).trim();

for (const ref of [from, to]) {
  if (tryGit(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]) === null) {
    console.error(`Unknown ref ${ref}. Run git fetch --tags if it is a release tag.`);
    process.exit(1);
  }
}

const before = skillVersions(from);
const after = skillVersions(to);
const lines: string[] = [];
for (const name of [...new Set([...before.keys(), ...after.keys()])].sort()) {
  const old = before.get(name);
  const next = after.get(name);
  if (old === undefined) {
    lines.push(`${name}: added at ${next}`);
  } else if (next === undefined) {
    lines.push(`${name}: removed (was ${old})`);
  } else if (old !== next) {
    lines.push(`${name}: ${old} → ${next}`);
  }
}

process.stdout.write(`Skill changes ${from}..${to}:\n`);
process.stdout.write(
  (lines.length > 0 ? lines.map((line) => `- ${line}`).join('\n') : '- none') + '\n'
);
