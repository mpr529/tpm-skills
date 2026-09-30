#!/usr/bin/env node
/**
 * Scaffold a skill package from templates/skill/.
 *
 * Usage: pnpm run new:skill -- <name>
 *
 * Copies the templates into skills/<name>/ with {{name}} and {{date}} filled in,
 * lists the skill in marketplace.yaml, and adds a README Skills-table row.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const NAME_RE = /^[a-z0-9-]{1,64}$/;
const MARKETPLACE_ITEM_RE = /^ {6}- skills\/(\S+)$/;
const README_ROW_RE = /^\| \[([a-z0-9-]+)\]\(skills\/[a-z0-9-]+\/SKILL\.md\)/;

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

function fail(message) {
  console.error(`new:skill: ${message}`);
  process.exit(1);
}

/** Insert `line` among the lines matching `itemRe`, keeping them sorted by skill name. */
function insertSorted(lines, itemRe, name, line, fallbackIndex) {
  const items = lines.map((text, index) => [text.match(itemRe)?.[1], index]).filter(([n]) => n);
  if (items.length === 0) {
    if (fallbackIndex < 0) return null;
    lines.splice(fallbackIndex + 1, 0, line);
    return lines;
  }
  const after = items.find(([existing]) => existing > name);
  lines.splice(after ? after[1] : items.at(-1)[1] + 1, 0, line);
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
for (const file of readdirSync(templateDir)) {
  const text = readFileSync(join(templateDir, file), 'utf8');
  writeFileSync(
    join(skillDir, file),
    text.replaceAll('{{name}}', name).replaceAll('{{date}}', date),
    'utf8'
  );
}
writeFileSync(marketplacePath, updatedMarketplace.join('\n'), 'utf8');
writeFileSync(readmePath, updatedReadme.join('\n'), 'utf8');

console.log(`Created skills/${name}/ and listed it in marketplace.yaml and README.md.`);
console.log('Next: replace every TODO, then run `pnpm run format` and `pnpm validate:skills`.');
