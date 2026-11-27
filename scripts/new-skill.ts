#!/usr/bin/env node
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const NAME_RE = /^[a-z0-9-]{1,64}$/;
const MARKETPLACE_ITEM_RE = /^ {6}- skills\/(\S+)$/;
const README_ROW_RE = /^\| \[([a-z0-9-]+)\]\(skills\/[a-z0-9-]+\/SKILL\.md\)/;
// The Python harness template stays only as the byte-compare target for skills whose tests are
// still Python; a new skill gets the TypeScript pair.
const NOT_COPIED = new Set(['test/skill_smoke.py']);

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

function fail(message: string): never {
  console.error(`new:skill: ${message}`);
  process.exit(1);
}

function insertSorted(
  lines: string[],
  itemRe: RegExp,
  name: string,
  line: string,
  fallbackIndex: number
): string[] | null {
  const items = lines.flatMap((text, index): [string, number][] => {
    const item = text.match(itemRe)?.[1];
    return item ? [[item, index]] : [];
  });
  const last = items.at(-1);
  if (!last) {
    if (fallbackIndex < 0) return null;
    lines.splice(fallbackIndex + 1, 0, line);
    return lines;
  }
  const after = items.find(([existing]) => existing > name);
  lines.splice(after ? after[1] : last[1] + 1, 0, line);
  return lines;
}

const name = process.argv.slice(2).find((arg) => arg !== '--');
if (!name || !NAME_RE.test(name)) {
  fail('usage: pnpm run new:skill -- <name>  (lowercase letters, digits, and hyphens; max 64)');
}
const skillDir = join(repoRoot, 'skills', name);
if (existsSync(skillDir)) {
  fail(`skills/${name} already exists`);
}

const marketplacePath = join(repoRoot, 'marketplace.yaml');
const readmePath = join(repoRoot, 'README.md');
const marketplace = readFileSync(marketplacePath, 'utf8').split('\n');
const readme = readFileSync(readmePath, 'utf8').split('\n');

const updatedMarketplace = insertSorted(
  marketplace,
  MARKETPLACE_ITEM_RE,
  name,
  `      - skills/${name}`,
  marketplace.indexOf('    skills:')
);
if (!updatedMarketplace) fail('could not find a plugin `skills:` list in marketplace.yaml');
const updatedReadme = insertSorted(
  readme,
  README_ROW_RE,
  name,
  `| [${name}](skills/${name}/SKILL.md) | TODO: what it does | _"TODO: an example request."_ |`,
  -1
);
if (!updatedReadme) fail('could not find the Skills table in README.md');

const now = new Date();
const date = [now.getFullYear(), now.getMonth() + 1, now.getDate()]
  .map((part) => String(part).padStart(2, '0'))
  .join('-');
const templateDir = join(repoRoot, 'templates', 'skill');
mkdirSync(skillDir, { recursive: true });
for (const entry of readdirSync(templateDir, { recursive: true, withFileTypes: true })) {
  const source = join(entry.parentPath, entry.name);
  const rel = relative(templateDir, source);
  if (NOT_COPIED.has(rel.split(sep).join('/'))) continue;
  const target = join(skillDir, rel);
  if (entry.isDirectory()) {
    mkdirSync(target, { recursive: true });
    continue;
  }
  const text = readFileSync(source, 'utf8');
  writeFileSync(target, text.replaceAll('{{name}}', name).replaceAll('{{date}}', date), 'utf8');
}
writeFileSync(marketplacePath, updatedMarketplace.join('\n'), 'utf8');
writeFileSync(readmePath, updatedReadme.join('\n'), 'utf8');

console.log(`Created skills/${name}/ and listed it in marketplace.yaml and README.md.`);
console.log('Next: replace every TODO, then run `pnpm run format` and `pnpm validate:skills`.');
