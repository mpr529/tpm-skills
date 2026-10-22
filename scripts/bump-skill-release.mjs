/**
 * Patch-bump a skill when a vendored dependency actually changed.
 *
 * Renovate regenerates committed bundles inside skills/<name>/. validate:skills
 * then requires a higher version, a new updated date, and a changelog row.
 * Vendor scripts call maybeBumpSkillRelease after writing those files, and only
 * bump when the bytes changed, so `pnpm run check:vendor` stays a no-op when
 * the pin is unchanged.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { basename, join } from 'node:path';

const AUTHOR = 'TPM Skills Repository';
const SEMVER_RE = /^(\d+)\.(\d+)\.(\d+)$/;

/**
 * @param {string[]} paths
 * @returns {string}
 */
export function fingerprintFiles(paths) {
  const hash = createHash('sha256');
  for (const path of paths) {
    hash.update(path);
    hash.update('\0');
    hash.update(existsSync(path) ? readFileSync(path) : 'missing');
    hash.update('\0');
  }
  return hash.digest('hex');
}

/**
 * @param {string} text
 * @returns {string}
 */
export function hyperframesPin(text) {
  const match = text.match(/^HYPERFRAMES_VERSION = "([^"]+)"/m);
  if (!match) {
    throw new Error('HYPERFRAMES_VERSION assignment not found');
  }
  return match[1];
}

/**
 * Skill folders with changed files that ship in the tarball (not test/, evals/, or bytecode).
 * Mirrors shipped_skill_changes in scripts/validate_skills.py.
 *
 * @param {string[]} paths repo-relative paths
 * @returns {string[]}
 */
export function shippedSkillChanges(paths) {
  const skills = new Set();
  for (const path of paths) {
    const parts = path.trim().split('/');
    if (parts.length < 3 || parts[0] !== 'skills') continue;
    const inner = parts.slice(2);
    if (
      inner[0] === 'test' ||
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
 * dependencies, which fails without registry credentials after a vendor script has already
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

/**
 * @param {string} version
 * @param {'patch' | 'minor'} level
 * @returns {string}
 */
function bumpVersion(version, level) {
  const match = SEMVER_RE.exec(version);
  if (!match) {
    throw new Error(`skill version is not semver X.Y.Z: ${version}`);
  }
  if (level === 'minor') return `${match[1]}.${Number(match[2]) + 1}.0`;
  if (level === 'patch') return `${match[1]}.${match[2]}.${Number(match[3]) + 1}`;
  throw new Error(`bump level must be patch or minor, got ${level}`);
}

// Literals only. Semgrep flags `new RegExp(key)` (javascript.lang.security.audit.detect-non-literal-regexp).
const FRONTMATTER_READ = {
  version: /^version:\s*['"]?([^\n'"]+?)['"]?\s*$/m,
  updated: /^updated:\s*['"]?([^\n'"]+?)['"]?\s*$/m,
};

const FRONTMATTER_WRITE = {
  version: /^(version:\s*)(['"]?)[^\n'"]+\2\s*$/m,
  updated: /^(updated:\s*)(['"]?)[^\n'"]+\2\s*$/m,
};

/**
 * @param {'version' | 'updated'} key
 * @returns {{ read: RegExp, write: RegExp }}
 */
function frontmatterPatterns(key) {
  const read = FRONTMATTER_READ[key];
  const write = FRONTMATTER_WRITE[key];
  if (!read || !write) {
    throw new Error(`unsupported SKILL.md frontmatter key: ${key}`);
  }
  return { read, write };
}

/**
 * @param {string} text
 * @param {'version' | 'updated'} key
 * @returns {string}
 */
function frontmatterField(text, key) {
  const frontmatter = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!frontmatter) {
    throw new Error('SKILL.md is missing frontmatter');
  }
  const field = frontmatter[1].match(frontmatterPatterns(key).read);
  if (!field) {
    throw new Error(`SKILL.md frontmatter has no ${key}`);
  }
  return field[1];
}

/**
 * @param {string} text
 * @param {'version' | 'updated'} key
 * @param {string} value
 * @returns {string}
 */
function replaceFrontmatterField(text, key, value) {
  const frontmatter = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!frontmatter) {
    throw new Error('SKILL.md is missing frontmatter');
  }
  const { write } = frontmatterPatterns(key);
  if (!write.test(frontmatter[1])) {
    throw new Error(`SKILL.md frontmatter has no ${key}`);
  }
  const nextBlock = frontmatter[1].replace(write, `$1$2${value}$2`);
  return text.replace(frontmatter[0], frontmatter[0].replace(frontmatter[1], nextBlock));
}

/**
 * @param {string} line
 * @returns {string[] | null}
 */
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

/**
 * @param {string} skillRoot absolute path to skills/<name>
 * @param {string} summary changelog Changes cell
 * @param {{ today?: string, level?: 'patch' | 'minor' }} [options]
 * @returns {{ version: string, files: string[] } | null}
 */
export function bumpSkillRelease(skillRoot, summary, options = {}) {
  const skillName = basename(skillRoot);
  // UTC day: validate_skills.py compares `updated` to the UTC dates of the PR's commits.
  const today = options.today ?? new Date().toISOString().slice(0, 10);
  const skillPath = `${skillRoot}/SKILL.md`;
  const processPath = `${skillRoot}/process-reference.md`;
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

/**
 * Bump only when one of watchPaths changed since before.
 *
 * @param {{
 *   skillRoot: string,
 *   watchPaths: string[],
 *   before: string,
 *   summary: string,
 *   today?: string,
 * }} args
 * @returns {{ version: string, files: string[] } | null}
 */
export function maybeBumpSkillRelease({ skillRoot, watchPaths, before, summary, today }) {
  if (fingerprintFiles(watchPaths) === before) return null;
  return bumpSkillRelease(skillRoot, summary, { today });
}
