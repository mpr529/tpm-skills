import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { basename, join } from 'node:path';

const AUTHOR = 'TPM Skills Repository';
const SEMVER_RE = /^(\d+)\.(\d+)\.(\d+)$/;

export interface SkillRelease {
  version: string;
  files: string[];
}

export interface BumpOptions {
  today?: string | undefined;
  level?: string | undefined;
}

export function fingerprintFiles(paths: string[]): string {
  const hash = createHash('sha256');
  for (const path of paths) {
    hash.update(path);
    hash.update('\0');
    hash.update(existsSync(path) ? readFileSync(path) : 'missing');
    hash.update('\0');
  }
  return hash.digest('hex');
}

export function hyperframesPin(text: string): string {
  const match = text.match(/^export const HYPERFRAMES_VERSION = '([^']+)';/m);
  if (!match?.[1]) {
    throw new Error('HYPERFRAMES_VERSION assignment not found');
  }
  return match[1];
}

export function shippedSkillChanges(paths: string[]): string[] {
  const skills = new Set<string>();
  for (const path of paths) {
    const parts = path.trim().split('/');
    const skill = parts[1];
    if (parts.length < 3 || parts[0] !== 'skills' || skill === undefined) continue;
    const inner = parts.slice(2);
    if (inner[0] === 'tests' || inner.includes('evals')) continue;
    skills.add(skill);
  }
  return [...skills].sort();
}

/**
 * Runs the installed Oxfmt binary directly. `pnpm exec` would first install pnpm's config
 * dependencies, which fails without registry credentials after a vendor script has already
 * rewritten its files, leaving the tree dirty.
 */
export function formatRepoFiles(repoRoot: string, paths: string[]): void {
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

function bumpVersion(version: string, level: string): string {
  const match = version.match(SEMVER_RE);
  if (!match) {
    throw new Error(`skill version is not semver X.Y.Z: ${version}`);
  }
  const [, major, minor, patch] = match;
  if (level === 'minor') return `${major}.${Number(minor) + 1}.0`;
  if (level === 'patch') return `${major}.${minor}.${Number(patch) + 1}`;
  throw new Error(`bump level must be patch or minor, got ${level}`);
}

// `version` and `updated` live under `metadata:`, the one place the agentskills.io spec allows
// extra fields. The validator rejects a top-level copy, so only the indented keys are matched.
type FrontmatterKey = 'version' | 'updated';

const FRONTMATTER_READ: Record<FrontmatterKey, RegExp> = {
  version: /^[ \t]+version:\s*['"]?([^\n'"]+?)['"]?\s*$/m,
  updated: /^[ \t]+updated:\s*['"]?([^\n'"]+?)['"]?\s*$/m,
};

const FRONTMATTER_WRITE: Record<FrontmatterKey, RegExp> = {
  version: /^([ \t]+version:\s*)(['"]?)[^\n'"]+\2\s*$/m,
  updated: /^([ \t]+updated:\s*)(['"]?)[^\n'"]+\2\s*$/m,
};

function frontmatterBlock(text: string): { whole: string; body: string } {
  const frontmatter = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!frontmatter || frontmatter[1] === undefined) {
    throw new Error('SKILL.md is missing frontmatter');
  }
  return { whole: frontmatter[0], body: frontmatter[1] };
}

function frontmatterField(text: string, key: FrontmatterKey): string {
  const field = frontmatterBlock(text).body.match(FRONTMATTER_READ[key]);
  if (!field?.[1]) {
    throw new Error(`SKILL.md frontmatter has no metadata.${key}`);
  }
  return field[1];
}

function replaceFrontmatterField({
  text,
  key,
  value,
}: {
  text: string;
  key: FrontmatterKey;
  value: string;
}): string {
  const { whole, body } = frontmatterBlock(text);
  const write = FRONTMATTER_WRITE[key];
  if (!write.test(body)) {
    throw new Error(`SKILL.md frontmatter has no metadata.${key}`);
  }
  const nextBlock = body.replace(write, `$1$2${value}$2`);
  return text.replace(whole, whole.replace(body, nextBlock));
}

function splitTableRow(line: string): string[] | null {
  const stripped = line.trim();
  if (!(stripped.startsWith('|') && stripped.endsWith('|') && stripped.length >= 2)) {
    return null;
  }
  return stripped
    .slice(1, -1)
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim());
}

export function bumpSkillRelease({
  skillRoot,
  summary,
  options = {},
}: {
  skillRoot: string;
  summary: string;
  options?: BumpOptions;
}): SkillRelease | null {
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
    const line = lines[i] ?? '';
    if (line.trim().startsWith('|')) {
      headerIndex = i;
      break;
    }
    if (line.startsWith('## ')) break;
  }
  if (headerIndex < 0 || !splitTableRow(lines[headerIndex + 1] ?? '')) {
    throw new Error(`${skillName}: ## Changelog is missing its table`);
  }
  const currentRow = splitTableRow(lines[headerIndex + 2] ?? '');
  if (currentRow && currentRow.length === 4 && currentRow[3] === summary) {
    process.stdout.write(`${skillName} already records "${summary}"; not bumping\n`);
    return null;
  }

  const row = `| ${nextVersion} | ${today} | ${AUTHOR} | ${summary} |`;
  lines.splice(headerIndex + 2, 0, row);
  let nextProcess = processText.slice(0, headingAt) + lines.join('\n');
  if (!/^\*\*Version:\*\*\s*\S+/m.test(nextProcess)) {
    throw new Error(`${skillName}: process-reference.md must declare **Version:** X.Y.Z`);
  }
  nextProcess = nextProcess.replace(/^\*\*Version:\*\*\s*\S+/m, `**Version:** ${nextVersion}`);

  let nextSkill = replaceFrontmatterField({ text: skillText, key: 'version', value: nextVersion });
  nextSkill = replaceFrontmatterField({ text: nextSkill, key: 'updated', value: today });
  writeFileSync(skillPath, nextSkill);
  writeFileSync(processPath, nextProcess);
  process.stdout.write(`Bumped ${skillName} to ${nextVersion} (${summary})\n`);
  return { version: nextVersion, files: [skillPath, processPath] };
}

export interface MaybeBumpInput {
  skillRoot: string;
  watchPaths: string[];
  before: string;
  summary: string;
  today?: string;
}

export function maybeBumpSkillRelease({
  skillRoot,
  watchPaths,
  before,
  summary,
  today,
}: MaybeBumpInput): SkillRelease | null {
  if (fingerprintFiles(watchPaths) === before) return null;
  return bumpSkillRelease({ skillRoot, summary, options: { today } });
}
