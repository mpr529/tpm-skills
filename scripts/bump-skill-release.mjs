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

/**
 * The `DEPS` pins in a skill's `scripts/setup.py`, as `{ name: version }`.
 *
 * @param {string} text
 */
export function setupDepsPins(text) {
  return setupBlock(text, 'DEPS');
}

/**
 * The `INTEGRITY` sha512 values in a skill's `scripts/setup.py`, as `{ name: integrity }`.
 *
 * @param {string} text
 */
export function setupDepsIntegrity(text) {
  return setupBlock(text, 'INTEGRITY');
}

const SETUP_BLOCKS = {
  DEPS: /^DEPS = \{\n((?: {4}.*\n)*?)\}/m,
  INTEGRITY: /^INTEGRITY = \{\n((?: {4}.*\n)*?)\}/m,
};

/**
 * @param {string} text
 * @param {'DEPS' | 'INTEGRITY'} name
 */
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

/**
 * `text` with the `INTEGRITY` block rewritten to `integrity`, one line per `DEPS` pin.
 *
 * @param {string} text
 * @param {Record<string, string>} integrity
 */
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

/**
 * The registry's sha512 tarball integrity for `name@version`, from `npm view`.
 *
 * @param {string} name
 * @param {string} version
 * @param {(name: string, version: string) => string} [view]
 */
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

/**
 * Throws when `name@version` has runtime dependencies. The lockfile `setup.py` writes lists
 * the pins only, so a package with dependencies would install without them.
 *
 * @param {string} name
 * @param {string} version
 * @param {(name: string, version: string) => string} [view]
 */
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

/** @param {string} version */
export function hyperframesSummary(version) {
  return `Bump hyperframes to ${version}.`;
}

/**
 * @param {Record<string, string>} changed `{ name: version }` of the pins that changed
 */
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
// and the indented keys are matched only inside it, never in a sibling such as `compatibility:`.
const FRONTMATTER_READ = {
  version: /^[ \t]+version:\s*['"]?([^\n'"]+?)['"]?\s*$/m,
  updated: /^[ \t]+updated:\s*['"]?([^\n'"]+?)['"]?\s*$/m,
};

const FRONTMATTER_WRITE = {
  version: /^([ \t]+version:\s*)(['"]?)[^\n'"]+\2\s*$/m,
  updated: /^([ \t]+updated:\s*)(['"]?)[^\n'"]+\2\s*$/m,
};

const FRONTMATTER_BLOCK_RE = /^---\r?\n([\s\S]*?)\r?\n---/;
const METADATA_BLOCK_RE = /^metadata:[ \t]*\r?\n((?:(?:[ \t]+[^\n]*)?(?:\r?\n|$))*)/m;

function frontmatterPatterns(key) {
  const read = FRONTMATTER_READ[key];
  const write = FRONTMATTER_WRITE[key];
  if (!read || !write) {
    throw new Error(`unsupported SKILL.md frontmatter key: ${key}`);
  }
  return { read, write };
}

function metadataBlock(frontmatter, key) {
  const block = frontmatter.match(METADATA_BLOCK_RE);
  if (!block) {
    throw new Error(`SKILL.md frontmatter has no metadata: block, so no metadata.${key}`);
  }
  return { text: block[1], start: block.index + block[0].length - block[1].length };
}

function frontmatterField(text, key) {
  const frontmatter = text.match(FRONTMATTER_BLOCK_RE);
  if (!frontmatter) {
    throw new Error('SKILL.md is missing frontmatter');
  }
  const field = metadataBlock(frontmatter[1], key).text.match(frontmatterPatterns(key).read);
  if (!field) {
    throw new Error(`SKILL.md frontmatter has no metadata.${key}`);
  }
  return field[1];
}

function replaceFrontmatterField(text, key, value) {
  const frontmatter = text.match(FRONTMATTER_BLOCK_RE);
  if (!frontmatter) {
    throw new Error('SKILL.md is missing frontmatter');
  }
  const { write } = frontmatterPatterns(key);
  const block = metadataBlock(frontmatter[1], key);
  if (!write.test(block.text)) {
    throw new Error(`SKILL.md frontmatter has no metadata.${key}`);
  }
  const nextBlock =
    frontmatter[1].slice(0, block.start) +
    block.text.replace(write, `$1$2${value}$2`) +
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
