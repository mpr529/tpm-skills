import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';

const AUTHOR = 'TPM Skills Repository';
const SEMVER_RE = /^(\d+)\.(\d+)\.(\d+)$/;

export function hyperframesPin(text) {
  const match = text.match(/^HYPERFRAMES_VERSION = "([^"]+)"/m);
  if (!match) {
    throw new Error('HYPERFRAMES_VERSION assignment not found');
  }
  return match[1];
}

export function setupDepsPins(text) {
  return setupBlock(text, 'DEPS');
}

export function setupDepsIntegrity(text) {
  return setupBlock(text, 'INTEGRITY');
}

const SETUP_BLOCKS = {
  DEPS: /^DEPS = \{\n((?: {4}.*\n)*?)\}/m,
  INTEGRITY: /^INTEGRITY = \{\n((?: {4}.*\n)*?)\}/m,
};

function setupBlock(text, name) {
  const pattern = SETUP_BLOCKS[name];
  if (!pattern) {
    throw new Error(`unknown setup.py block: ${name}`);
  }
  const block = text.match(pattern);
  if (!block) {
    throw new Error(`${name} = { ... } block not found`);
  }
  const entries = {};
  for (const [, key, value] of block[1].matchAll(/^ {4}"([^"]+)": "([^"]+)",$/gm)) {
    entries[key] = value;
  }
  return entries;
}

export function withSetupIntegrity(text, integrity) {
  const names = Object.keys(setupDepsPins(text));
  const missing = names.filter((name) => !integrity[name]);
  if (missing.length > 0) {
    throw new Error(`no integrity for ${missing.join(', ')}`);
  }
  const lines = names.map((name) => `    "${name}": "${integrity[name]}",\n`).join('');
  if (!/^INTEGRITY = \{\n/m.test(text)) {
    throw new Error('INTEGRITY = { ... } block not found');
  }
  return text.replace(/^INTEGRITY = \{\n(?: {4}.*\n)*?\}/m, () => `INTEGRITY = {\n${lines}}`);
}

const INTEGRITY_RE = /^sha512-[A-Za-z0-9+/]{86}==$/;

export function npmIntegrity(name, version, view = npmViewIntegrity) {
  const integrity = view(name, version).trim();
  if (!INTEGRITY_RE.test(integrity)) {
    throw new Error(`npm view ${name}@${version} did not return a sha512 integrity: ${integrity}`);
  }
  return integrity;
}

function npmViewIntegrity(name, version) {
  return npmView(name, version, 'dist.integrity');
}

/**
 * Runs `npm view` from the temp dir. npm reads the nearest package.json, and this repo's
 * devEngines requires pnpm, so `npm view` from the repo root (where Renovate runs the
 * post-upgrade task) exits EBADDEVENGINES.
 *
 * @param {string} name
 * @param {string} version
 * @param {string} field
 * @param {typeof execFileSync} [exec]
 */
export function npmView(name, version, field, exec = execFileSync) {
  return exec('npm', ['view', `${name}@${version}`, field], {
    cwd: tmpdir(),
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

export function assertNoDependencies(
  name,
  version,
  view = (n, v) => npmView(n, v, 'dependencies')
) {
  const listed = view(name, version).trim();
  if (listed !== '' && listed !== '{}') {
    throw new Error(
      `${name}@${version} has dependencies (${listed}); setup.py's lockfile lists the pins only`
    );
  }
}

export function hyperframesSummary(version) {
  return `Bump hyperframes to ${version}.`;
}

export function setupDepsSummary(changed) {
  return `Install ${Object.entries(changed)
    .map(([name, pin]) => `${name} ${pin}`)
    .join(' and ')} at build.`;
}

export function shippedSkillChanges(paths) {
  const skills = new Set();
  for (const path of paths) {
    const parts = path.trim().split('/');
    if (parts.length < 3 || parts[0] !== 'skills') continue;
    const inner = parts.slice(2);
    if (
      inner[0] === 'tests' ||
      inner.includes('evals') ||
      inner.includes('__pycache__') ||
      path.endsWith('.pyc')
    ) {
      continue;
    }
    skills.add(parts[1]);
  }
  return [...skills].sort();
}

/**
 * Runs the installed Oxfmt binary directly. `pnpm exec` would first install pnpm's config
 * dependencies, which fails without registry credentials after a bump script has already
 * rewritten its files, leaving the tree dirty.
 *
 * @param {string} repoRoot
 * @param {string[]} paths
 */
export function formatRepoFiles(repoRoot, paths) {
  if (paths.length === 0) return;
  const oxfmt = join(repoRoot, 'node_modules', '.bin', 'oxfmt');
  if (!existsSync(oxfmt)) {
    throw new Error(`${oxfmt} is missing; run pnpm install --frozen-lockfile first`);
  }
  const format = spawnSync(oxfmt, ['--no-error-on-unmatched-pattern', ...paths], {
    cwd: repoRoot,
    stdio: 'inherit',
  });
  if (format.status !== 0) {
    process.exit(format.status ?? 1);
  }
}

function bumpVersion(version, level) {
  const match = SEMVER_RE.exec(version);
  if (!match) {
    throw new Error(`skill version is not semver X.Y.Z: ${version}`);
  }
  if (level === 'minor') return `${match[1]}.${Number(match[2]) + 1}.0`;
  if (level === 'patch') return `${match[1]}.${match[2]}.${Number(match[3]) + 1}`;
  throw new Error(`bump level must be patch or minor, got ${level}`);
}

// `version` and `updated` live under `metadata:`, the one place the agentskills.io spec allows
// extra fields. The validator rejects a top-level copy, so the `metadata:` block is found first
// and the keys are matched only inside it, never in a sibling such as `compatibility:`, and only
// at the block's own indent (the first indented line), never in a map nested one level deeper.
const FRONTMATTER_KEYS = ['version', 'updated'];
const FIELD_LINE_RE = /^([ \t]+)(version|updated):(\s*)(['"]?)[^\n'"]+\4\s*$/;
const FIELD_VALUE_RE = /^[ \t]+[a-z]+:\s*['"]?([^\n'"]+?)['"]?\s*$/;

const FRONTMATTER_BLOCK_RE = /^---\r?\n([\s\S]*?)\r?\n---/;
const METADATA_BLOCK_RE = /^metadata:[ \t]*\r?\n((?:(?:[ \t]+[^\n]*)?(?:\r?\n|$))*)/m;

function metadataBlock(frontmatter, key) {
  if (!FRONTMATTER_KEYS.includes(key)) {
    throw new Error(`unsupported SKILL.md frontmatter key: ${key}`);
  }
  const block = frontmatter.match(METADATA_BLOCK_RE);
  if (!block) {
    throw new Error(`SKILL.md frontmatter has no metadata: block, so no metadata.${key}`);
  }
  const indent = /^([ \t]+)\S/m.exec(block[1])?.[1] ?? '';
  const lines = block[1].split('\n');
  const index = lines.findIndex((line) => {
    const field = FIELD_LINE_RE.exec(line.replace(/\r$/, ''));
    return field !== null && field[1] === indent && field[2] === key;
  });
  return { text: block[1], lines, index, start: block.index + block[0].length - block[1].length };
}

function frontmatterField(text, key) {
  const frontmatter = text.match(FRONTMATTER_BLOCK_RE);
  if (!frontmatter) {
    throw new Error('SKILL.md is missing frontmatter');
  }
  const block = metadataBlock(frontmatter[1], key);
  if (block.index === -1) {
    throw new Error(`SKILL.md frontmatter has no metadata.${key}`);
  }
  return FIELD_VALUE_RE.exec((block.lines[block.index] ?? '').replace(/\r$/, ''))?.[1] ?? '';
}

function replaceFrontmatterField(text, key, value) {
  const frontmatter = text.match(FRONTMATTER_BLOCK_RE);
  if (!frontmatter) {
    throw new Error('SKILL.md is missing frontmatter');
  }
  const block = metadataBlock(frontmatter[1], key);
  if (block.index === -1) {
    throw new Error(`SKILL.md frontmatter has no metadata.${key}`);
  }
  const lines = [...block.lines];
  const line = lines[block.index] ?? '';
  lines[block.index] =
    line.replace(
      FIELD_LINE_RE,
      (whole, indent, name, space, quote) => `${indent}${name}:${space}${quote}${value}${quote}`
    ) + (line.endsWith('\r') ? '\r' : '');
  const nextBlock =
    frontmatter[1].slice(0, block.start) +
    lines.join('\n') +
    frontmatter[1].slice(block.start + block.text.length);
  return text.replace(frontmatter[0], () =>
    frontmatter[0].replace(frontmatter[1], () => nextBlock)
  );
}

function splitTableRow(line) {
  const stripped = line.trim();
  if (!(stripped.startsWith('|') && stripped.endsWith('|') && stripped.length >= 2)) {
    return null;
  }
  return stripped
    .slice(1, -1)
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim());
}

export function bumpSkillRelease(skillRoot, summary, options = {}) {
  const skillName = basename(skillRoot);
  const today = options.today ?? new Date().toISOString().slice(0, 10);
  const skillPath = `${skillRoot}/SKILL.md`;
  const processPath = `${skillRoot}/references/process-reference.md`;
  const skillText = readFileSync(skillPath, 'utf8');
  const processText = readFileSync(processPath, 'utf8');
  const nextVersion = bumpVersion(frontmatterField(skillText, 'version'), options.level ?? 'patch');

  const headingAt = processText.search(/^## Changelog\s*$/m);
  if (headingAt < 0) {
    throw new Error(`${skillName}: process-reference.md has no ## Changelog section`);
  }
  const lines = processText.slice(headingAt).split('\n');
  let headerIndex = -1;
  for (let i = 1; i < lines.length; i++) {
    if (lines[i].trim().startsWith('|')) {
      headerIndex = i;
      break;
    }
    if (lines[i].startsWith('## ')) break;
  }
  if (headerIndex < 0 || !splitTableRow(lines[headerIndex + 1] ?? '')) {
    throw new Error(`${skillName}: ## Changelog is missing its table`);
  }
  const currentRow = splitTableRow(lines[headerIndex + 2] ?? '');
  if (currentRow && currentRow.length === 4 && currentRow[3] === summary) {
    console.log(`${skillName} already records "${summary}"; not bumping`);
    return null;
  }

  const row = `| ${nextVersion} | ${today} | ${AUTHOR} | ${summary} |`;
  lines.splice(headerIndex + 2, 0, row);
  let nextProcess = processText.slice(0, headingAt) + lines.join('\n');
  if (!/^\*\*Version:\*\*\s*\S+/m.test(nextProcess)) {
    throw new Error(`${skillName}: process-reference.md must declare **Version:** X.Y.Z`);
  }
  nextProcess = nextProcess.replace(/^\*\*Version:\*\*\s*\S+/m, `**Version:** ${nextVersion}`);

  let nextSkill = replaceFrontmatterField(skillText, 'version', nextVersion);
  nextSkill = replaceFrontmatterField(nextSkill, 'updated', today);
  writeFileSync(skillPath, nextSkill);
  writeFileSync(processPath, nextProcess);
  console.log(`Bumped ${skillName} to ${nextVersion} (${summary})`);
  return { version: nextVersion, files: [skillPath, processPath] };
}
