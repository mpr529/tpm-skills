import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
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

export function hyperframesPin(text: string): string {
  const match = text.match(/^export const HYPERFRAMES_VERSION = '([^']+)';/m);
  if (!match?.[1]) {
    throw new Error('HYPERFRAMES_VERSION assignment not found');
  }
  return match[1];
}

export type PinMap = Record<string, string>;

const SETUP_BLOCKS = {
  DEPS: /^export const DEPS[^=]*= \{\n((?: {2}.*\n)*?)\};/m,
  INTEGRITY: /^export const INTEGRITY[^=]*= \{\n((?: {2}.*\n)*?)\};/m,
} as const;

const SETUP_ENTRY = /^ {2}(?:'([^']+)'|([\w-]+)):\s*'([^']+)',$/gm;

function setupBlock(text: string, name: keyof typeof SETUP_BLOCKS): PinMap {
  const block = text.match(SETUP_BLOCKS[name]);
  if (!block?.[1]) {
    throw new Error(`${name} = { ... } block not found`);
  }
  const entries: PinMap = {};
  for (const [, quoted, bare, value] of block[1].matchAll(SETUP_ENTRY)) {
    const key = quoted ?? bare;
    if (key !== undefined && value !== undefined) entries[key] = value;
  }
  return entries;
}

export function setupDepsPins(text: string): PinMap {
  return setupBlock(text, 'DEPS');
}

export function setupDepsIntegrity(text: string): PinMap {
  return setupBlock(text, 'INTEGRITY');
}

export function withSetupIntegrity(text: string, integrity: PinMap): string {
  const names = Object.keys(setupDepsPins(text));
  const missing = names.filter((name) => !integrity[name]);
  if (missing.length > 0) {
    throw new Error(`no integrity for ${missing.join(', ')}`);
  }
  const lines = names.map((name) => `  '${name}': '${integrity[name]}',\n`).join('');
  const target = /^(export const INTEGRITY[^=]*= \{\n)(?: {2}.*\n)*?\};/m;
  if (!target.test(text)) {
    throw new Error('INTEGRITY = { ... } block not found');
  }
  return text.replace(target, (_whole, head: string) => `${head}${lines}};`);
}

const INTEGRITY_RE = /^sha512-[A-Za-z0-9+/]{86}==$/;

export function npmIntegrity(
  name: string,
  version: string,
  view: (name: string, version: string) => string = npmViewIntegrity
): string {
  const integrity = view(name, version).trim();
  if (!INTEGRITY_RE.test(integrity)) {
    throw new Error(`npm view ${name}@${version} did not return a sha512 integrity: ${integrity}`);
  }
  return integrity;
}

function npmViewIntegrity(name: string, version: string): string {
  return npmView({ name, version, field: 'dist.integrity' });
}

interface NpmExecOptions {
  cwd: string;
  encoding: 'utf8';
  stdio: ['ignore', 'pipe', 'pipe'];
}

export type NpmExec = (command: string, args: string[], options: NpmExecOptions) => string;

const execNpm: NpmExec = (command, args, options) => execFileSync(command, args, options);

export interface NpmViewOptions {
  name: string;
  version: string;
  field: string;
  exec?: NpmExec;
}

/**
 * Runs `npm view` from the temp dir. npm reads the nearest package.json, and this repo's
 * devEngines requires pnpm, so `npm view` from the repo root (where Renovate runs the
 * post-upgrade task) exits EBADDEVENGINES.
 */
export function npmView({ name, version, field, exec = execNpm }: NpmViewOptions): string {
  return exec('npm', ['view', `${name}@${version}`, field], {
    cwd: tmpdir(),
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

export function assertNoDependencies(
  name: string,
  version: string,
  view: (name: string, version: string) => string = (n, v) =>
    npmView({ name: n, version: v, field: 'dependencies' })
): void {
  const listed = view(name, version).trim();
  if (listed !== '' && listed !== '{}') {
    throw new Error(
      `${name}@${version} has dependencies (${listed}); setup.ts's lockfile lists the pins only`
    );
  }
}

export function hyperframesSummary(version: string): string {
  return `Bump hyperframes to ${version}.`;
}

export function setupDepsSummary(changed: PinMap): string {
  return `Install ${Object.entries(changed)
    .map(([name, pin]) => `${name} ${pin}`)
    .join(' and ')} at build.`;
}

/**
 * Refreshes INTEGRITY and patch-bumps every skill whose setup.ts DEPS pins differ from HEAD, and
 * returns every file the caller must format. setup.ts is returned whenever its pins changed, even
 * when the changelog already records the bump (`bumpSkillRelease` returns null): Renovate runs the
 * task again on a grouped branch, and the rewrite below is unformatted.
 */
export function refreshSetupDepsSkills({
  skillsDir,
  pinsAtHead,
  integrityFor = npmIntegrity,
  dependenciesFor,
  options = {},
}: {
  skillsDir: string;
  pinsAtHead: (relativePath: string) => PinMap;
  integrityFor?: (name: string, version: string) => string;
  dependenciesFor?: (name: string, version: string) => string;
  options?: BumpOptions;
}): string[] {
  const files: string[] = [];
  for (const skill of readdirSync(skillsDir).sort()) {
    const setupPath = join(skillsDir, skill, 'scripts', 'setup.ts');
    if (!existsSync(setupPath)) continue;
    const text = readFileSync(setupPath, 'utf8');
    const current = setupDepsPins(text);
    const previous = pinsAtHead(`skills/${skill}/scripts/setup.ts`);
    const changed = Object.fromEntries(
      Object.entries(current).filter(([name, pin]) => previous[name] !== pin)
    );
    if (Object.keys(changed).length === 0) {
      console.log(`${skill}: setup.ts pins unchanged; not bumping`);
      continue;
    }
    const integrity = setupDepsIntegrity(text);
    for (const [name, pin] of Object.entries(changed)) {
      assertNoDependencies(name, pin, dependenciesFor);
      integrity[name] = integrityFor(name, pin);
    }
    writeFileSync(setupPath, withSetupIntegrity(text, integrity));
    files.push(setupPath);
    const release = bumpSkillRelease({
      skillRoot: join(skillsDir, skill),
      summary: setupDepsSummary(changed),
      options,
    });
    if (release) files.push(...release.files);
  }
  return files;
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
 * dependencies, which fails without registry credentials after a bump script has already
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
// extra fields. The validator rejects a top-level copy, so the `metadata:` block is found first
// and the keys are matched only inside it, never in a sibling such as `compatibility:`, and only
// at the block's own indent (the first indented line), never in a map nested one level deeper.
type FrontmatterKey = 'version' | 'updated';

const FIELD_LINE_RE = /^([ \t]+)(version|updated):(\s*)(['"]?)[^\n'"]+\4\s*$/;
const FIELD_VALUE_RE = /^[ \t]+[a-z]+:\s*['"]?([^\n'"]+?)['"]?\s*$/;

const FRONTMATTER_BLOCK_RE = /^---\r?\n([\s\S]*?)\r?\n---/;
const METADATA_BLOCK_RE = /^metadata:[ \t]*\r?\n((?:(?:[ \t]+[^\n]*)?(?:\r?\n|$))*)/m;

interface MetadataBlock {
  text: string;
  lines: string[];
  index: number;
  start: number;
}

function frontmatterBlock(text: string): { whole: string; body: string } {
  const frontmatter = text.match(FRONTMATTER_BLOCK_RE);
  if (!frontmatter || frontmatter[1] === undefined) {
    throw new Error('SKILL.md is missing frontmatter');
  }
  return { whole: frontmatter[0], body: frontmatter[1] };
}

function metadataBlock(frontmatter: string, key: FrontmatterKey): MetadataBlock {
  const block = frontmatter.match(METADATA_BLOCK_RE);
  if (!block || block[1] === undefined) {
    throw new Error(`SKILL.md frontmatter has no metadata: block, so no metadata.${key}`);
  }
  const text = block[1];
  const indent = text.match(/^([ \t]+)\S/m)?.[1] ?? '';
  const lines = text.split('\n');
  const index = lines.findIndex((line) => {
    const field = line.replace(/\r$/, '').match(FIELD_LINE_RE);
    return field !== null && field[1] === indent && field[2] === key;
  });
  return { text, lines, index, start: (block.index ?? 0) + block[0].length - text.length };
}

function frontmatterField(text: string, key: FrontmatterKey): string {
  const block = metadataBlock(frontmatterBlock(text).body, key);
  if (block.index === -1) {
    throw new Error(`SKILL.md frontmatter has no metadata.${key}`);
  }
  return (block.lines[block.index] ?? '').replace(/\r$/, '').match(FIELD_VALUE_RE)?.[1] ?? '';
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
  const block = metadataBlock(body, key);
  if (block.index === -1) {
    throw new Error(`SKILL.md frontmatter has no metadata.${key}`);
  }
  const lines = [...block.lines];
  const line = lines[block.index] ?? '';
  lines[block.index] =
    line.replace(FIELD_LINE_RE, (...groups: string[]) => {
      const [, indent, name, space, quote] = groups;
      return `${indent}${name}:${space}${quote}${value}${quote}`;
    }) + (line.endsWith('\r') ? '\r' : '');
  const nextBlock =
    body.slice(0, block.start) + lines.join('\n') + body.slice(block.start + block.text.length);
  return text.replace(whole, () => whole.replace(body, () => nextBlock));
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
