#!/usr/bin/env node
/**
 * Print which skills changed version between two git refs, for release notes.
 *
 * Usage: pnpm run release-notes [-- <from> [<to>]]
 *   <to> defaults to HEAD; <from> defaults to the newest tag before <to>.
 *
 * Reads skills/<name>/SKILL.md frontmatter at both refs in the current git repo.
 * CI-only skills (skills/<name>/.no-process-reference) are left out: they do not ship.
 */
import { execFileSync } from 'node:child_process';

import { parse } from 'yaml';

const FRONTMATTER_RE = /^---\r?\n([\s\S]*?)\r?\n---/;

function git(args) {
  return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

function tryGit(args) {
  try {
    return git(args);
  } catch {
    return null;
  }
}

/** @returns {Map<string, string>} skill name -> frontmatter version */
function skillVersions(ref) {
  const versions = new Map();
  const listing = tryGit(['ls-tree', '--name-only', `${ref}:skills`]);
  for (const name of (listing ?? '').split('\n').filter(Boolean)) {
    if (tryGit(['cat-file', '-e', `${ref}:skills/${name}/.no-process-reference`]) !== null) {
      continue;
    }
    const text = tryGit(['show', `${ref}:skills/${name}/SKILL.md`]);
    const match = text?.match(FRONTMATTER_RE);
    if (!match) {
      continue;
    }
    let version = 'unknown';
    try {
      version = String(parse(match[1])?.version ?? 'unknown');
    } catch {
      // Unparseable frontmatter still counts as present; validate:skills reports why.
    }
    versions.set(name, version);
  }
  return versions;
}

const args = process.argv.slice(2).filter((arg) => arg !== '--');
const to = args[1] ?? 'HEAD';
const from = args[0] ?? git(['describe', '--tags', '--abbrev=0', `${to}^`]).trim();

const before = skillVersions(from);
const after = skillVersions(to);
const lines = [];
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

console.log(`Skill changes ${from}..${to}:`);
console.log(lines.length > 0 ? lines.map((line) => `- ${line}`).join('\n') : '- none');
