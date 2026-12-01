#!/usr/bin/env node
/**
 * Validate `marketplace.yaml`, the manifest the Workiva AI Marketplace installs from.
 *
 * Checks:
 * - `version: 1` is declared.
 * - Every plugin declares a non-empty `name`, `description`, and at least one skill.
 * - An optional `logo` path, when present, must be a relative file under the repo root.
 * - Every listed skill path is a real `skills/<name>/` package (contains SKILL.md).
 * - Every installable skill is listed exactly once. CI-only skills (marked with
 *   `skills/<name>/.no-process-reference`) are exempt from marketplace listing.
 * - Every relative `../` path a published Markdown file points at, as a link or a backticked
 *   path, resolves to a file or folder the same plugin publishes. The package leaves out `tests/`,
 *   `evals/`, and bytecode (see `files` in package.json). This mirrors `checkComponentLinks` in
 *   Workiva/ai-marketplace `scripts/validate-marketplace.ts`, which fails the nightly Sync Skill
 *   Sources job on a link like that.
 *
 * The manifest is parsed with the `yaml` package and then checked against the fixed shape above:
 * unknown keys and wrong types are reported instead of silently ignored.
 *
 * Exit codes:
 *   0 — manifest is valid
 *   1 — one or more errors
 */

import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, join, posix, relative, resolve, sep } from 'node:path';

import { parseDocument } from 'yaml';

import { isRecord } from './json-file.ts';

export const REPO_ROOT = join(import.meta.dirname, '..');
export const MANIFEST_PATH = join(REPO_ROOT, 'marketplace.yaml');
export const SKILLS = join(REPO_ROOT, 'skills');

const SUPPORTED_VERSION = 1;

const TOP_LEVEL_KEYS: readonly string[] = ['version', 'plugins'];
const PLUGIN_ID_RE = /^[a-z0-9][a-z0-9-]*$/;
const PLUGIN_STRING_FIELDS = ['name', 'description', 'logo'] as const;
const PLUGIN_KEYS: readonly string[] = [...PLUGIN_STRING_FIELDS, 'skills'];

function isPluginStringField(key: string): key is (typeof PLUGIN_STRING_FIELDS)[number] {
  return PLUGIN_STRING_FIELDS.some((field) => field === key);
}

// Same patterns as `linkedPaths` in Workiva/ai-marketplace scripts/validate-marketplace.ts.
const MARKDOWN_LINK_RE = /\[[^\]]*\]\(\s*<?([^()<>\s]+)>?(?:\s+"[^"]*")?\s*\)/g;
const BACKTICKED_PATH_RE = /`(\.{1,2}\/[^`\s]*(?:\.[A-Za-z0-9]+|\/))`/g;
const URI_SCHEME_RE = /^[a-z][a-z0-9+.-]*:/i;

// Targets the published package may leave dangling on purpose, as repo-relative paths.
// Keep this list identical to `danglingLinks.skills` for tpm in Workiva/ai-marketplace
// `scripts/skill-sources.ts`. Their validator fails on a dangling link the list does
// not name and on an entry that matches nothing, so adding or removing an entry here
// needs the same change there in the sync pull request that adopts the release.
export const DANGLING_LINKS: readonly string[] = [];

export interface Plugin {
  name: string;
  description: string;
  logo: string;
  skills: string[];
}

export interface Manifest {
  version: number | null;
  plugins: Record<string, Plugin>;
}

const NAMED_ESCAPES: Readonly<Record<string, string>> = {
  '\\': '\\\\',
  '\n': '\\n',
  '\r': '\\r',
  '\t': '\\t',
};

/** Python's `repr()` of a parsed YAML value, so messages read the same as they always have. */
export function pyRepr(value: unknown): string {
  if (value === null || value === undefined) return 'None';
  if (value === true) return 'True';
  if (value === false) return 'False';
  if (typeof value === 'number') {
    if (Number.isNaN(value)) return 'nan';
    if (!Number.isFinite(value)) return value > 0 ? 'inf' : '-inf';
    return String(value);
  }
  if (typeof value === 'string') {
    const quote = value.includes("'") && !value.includes('"') ? '"' : "'";
    const body = [...value].map((char) => {
      const named = NAMED_ESCAPES[char];
      if (named !== undefined) return named;
      if (char === quote) return `\\${char}`;
      const code = char.charCodeAt(0);
      const control = code < 0x20 || (code >= 0x7f && code <= 0x9f);
      return control ? `\\x${code.toString(16).padStart(2, '0')}` : char;
    });
    return quote + body.join('') + quote;
  }
  if (Array.isArray(value)) return `[${value.map(pyRepr).join(', ')}]`;
  if (isRecord(value)) {
    const items = Object.entries(value).map(([key, item]) => `${pyRepr(key)}: ${pyRepr(item)}`);
    return `{${items.join(', ')}}`;
  }
  return String(value);
}

/** Parse the manifest into {version, plugins} and collect shape errors. */
export function parseManifest(text: string): [Manifest, string[]] {
  const errors: string[] = [];
  let version: number | null = null;
  const plugins: Record<string, Plugin> = {};

  const doc = parseDocument(text, { prettyErrors: false, uniqueKeys: true });
  if (doc.errors.length) {
    const yamlError = doc.errors.map((err) => err.message).join('; ');
    return [{ version: null, plugins: {} }, [`marketplace.yaml is not valid YAML: ${yamlError}`]];
  }
  const plain: unknown = doc.toJS();
  const value = plain ?? null;
  if (!isRecord(value)) {
    return [{ version: null, plugins: {} }, ['marketplace.yaml must be a YAML mapping']];
  }

  for (const key of Object.keys(value)) {
    if (!TOP_LEVEL_KEYS.includes(key)) errors.push(`unexpected top-level key ${pyRepr(key)}`);
  }

  const rawVersion = value['version'] ?? null;
  if (typeof rawVersion === 'number' && Number.isInteger(rawVersion)) {
    version = rawVersion;
  } else if (rawVersion !== null) {
    errors.push(`version must be an integer (got ${pyRepr(rawVersion)})`);
  }

  let rawPlugins = value['plugins'] ?? null;
  if (rawPlugins !== null && !isRecord(rawPlugins)) {
    errors.push('plugins must be a mapping of plugin id to plugin');
    rawPlugins = null;
  }

  for (const [pluginId, rawPlugin] of Object.entries(rawPlugins ?? {})) {
    if (!PLUGIN_ID_RE.test(pluginId)) {
      errors.push(`plugin id ${pyRepr(pluginId)} must be lowercase kebab-case`);
    }
    if (!isRecord(rawPlugin)) {
      errors.push(`[${pluginId}] plugin must be a mapping`);
      continue;
    }
    const plugin: Plugin = { name: '', description: '', logo: '', skills: [] };
    for (const [key, field] of Object.entries(rawPlugin)) {
      if (!PLUGIN_KEYS.includes(key)) {
        errors.push(`[${pluginId}] unexpected plugin key ${pyRepr(key)}`);
      } else if (key === 'skills') {
        if (!Array.isArray(field) || !field.every((item) => typeof item === 'string')) {
          errors.push(`[${pluginId}] skills must be a list of skill paths`);
        } else {
          plugin.skills = field.filter((item) => typeof item === 'string');
        }
      } else if (field !== null && field !== undefined && typeof field !== 'string') {
        errors.push(`[${pluginId}] ${key} must be a string`);
      } else if (isPluginStringField(key)) {
        plugin[key] = (field ?? '').trim();
      }
    }
    plugins[pluginId] = plugin;
  }

  return [{ version, plugins }, errors];
}

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

function isDir(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

/** Skill folders the marketplace tarball ships (CI-only skills carry the exempt marker). */
export function installableSkills(skillsRoot: string): string[] {
  if (!isDir(skillsRoot)) return [];
  return readdirSync(skillsRoot)
    .filter(
      (name) =>
        isDir(join(skillsRoot, name)) &&
        isFile(join(skillsRoot, name, 'SKILL.md')) &&
        !isFile(join(skillsRoot, name, '.no-process-reference'))
    )
    .sort();
}

/** Whether a repo-relative path under skills/ ships in the tarball (mirrors package.json `files`). */
export function isPublished(relPath: string): boolean {
  const parts = relPath.split('/');
  if (parts.length < 3 || parts[0] !== 'skills') return false;
  return !(parts[2] === 'tests' || parts.includes('evals'));
}

/** Relative paths a Markdown file points at, as links or backticked paths. */
export function linkedPaths(text: string): string[] {
  const paths: string[] = [];
  for (const pattern of [MARKDOWN_LINK_RE, BACKTICKED_PATH_RE]) {
    for (const match of text.matchAll(pattern)) {
      const target = match[1];
      if (
        !target ||
        URI_SCHEME_RE.test(target) ||
        target.startsWith('#') ||
        target.startsWith('/')
      ) {
        continue;
      }
      const path = target.split(/[#?]/, 1)[0];
      if (path) paths.push(path);
    }
  }
  return paths;
}

/** `posixpath.normpath`: `posix.normalize` keeps a trailing slash, normpath does not. */
function normpath(path: string): string {
  const normalized = posix.normalize(path);
  return normalized.length > 1 ? normalized.replace(/\/+$/, '') : normalized;
}

/** Report `../` paths in published Markdown that the plugin's published files do not cover. */
export function publishedLinkErrors({
  root,
  pluginSkills,
  dangling = [],
}: {
  root: string;
  pluginSkills: Record<string, string[]>;
  dangling?: readonly string[];
}): string[] {
  const errors: string[] = [];
  const matched = new Set<string>();
  for (const [pluginId, skills] of Object.entries(pluginSkills)) {
    const files = new Set<string>();
    for (const skill of skills) {
      for (const entry of readdirSync(join(root, skill), { recursive: true, encoding: 'utf8' })) {
        const path = join(root, skill, entry);
        const rel = relative(root, path).split(sep).join('/');
        if (isFile(path) && isPublished(rel)) files.add(rel);
      }
    }
    const folders = new Set<string>();
    for (const file of files) {
      const parts = posix.dirname(file).split('/');
      for (let index = 1; index <= parts.length; index++) {
        folders.add(parts.slice(0, index).join('/'));
      }
    }

    for (const source of [...files].filter((file) => file.endsWith('.md')).sort()) {
      const text = readFileSync(join(root, source), 'utf8');
      for (const path of linkedPaths(text)) {
        if (!path.split('/').includes('..')) continue;
        const target = normpath(posix.join(posix.dirname(source), path));
        if (target === '..' || target.startsWith('../')) {
          errors.push(
            `[${pluginId}] ${source}: ${pyRepr(path)} points outside the plugin, ` +
              "so it cannot resolve on a user's disk"
          );
          continue;
        }
        if (files.has(target) || folders.has(target)) continue;
        const entry = dangling.find((d) => target === d || target.startsWith(`${d}/`));
        if (entry !== undefined) {
          matched.add(entry);
          continue;
        }
        errors.push(
          `[${pluginId}] ${source}: ${pyRepr(path)} resolves to ${target}, which the ` +
            'published package does not ship (it leaves out tests/, evals/, and ' +
            'bytecode). The AI Marketplace sync fails on it: drop the link and ' +
            'name the file in plain text, without a ./ or ../ prefix.'
        );
      }
    }
  }
  for (const entry of dangling) {
    if (!matched.has(entry)) {
      errors.push(
        `DANGLING_LINKS entry ${pyRepr(entry)} in scripts/validate-marketplace.ts matches no ` +
          'dangling link. Remove it, and ask the AI Marketplace maintainers to remove the ' +
          'same entry from danglingLinks in Workiva/ai-marketplace scripts/skill-sources.ts ' +
          'when they adopt this release.'
      );
    }
  }
  return errors;
}

/** `Path.resolve()`: symlinks resolved as far as the path exists, the rest kept as written. */
function resolveExisting(path: string): string {
  let existing = resolve(path);
  const rest: string[] = [];
  while (!existsSync(existing) && dirname(existing) !== existing) {
    rest.unshift(basename(existing));
    existing = dirname(existing);
  }
  return join(realpathSync(existing), ...rest);
}

function logoErrors({
  prefix,
  root,
  logo,
}: {
  prefix: string;
  root: string;
  logo: string;
}): string[] {
  try {
    if (logo.includes('\0')) throw new Error('embedded null byte');
    const resolved = resolveExisting(resolve(root, logo));
    const base = resolveExisting(root);
    if (resolved !== base && !resolved.startsWith(base + sep)) {
      return [`${prefix} logo must be a relative path under the repo root`];
    }
    return isFile(resolved) ? [] : [`${prefix} logo file not found: ${logo}`];
  } catch {
    return [`${prefix} logo must be a relative path under the repo root`];
  }
}

export function collectErrors({
  manifestPath = MANIFEST_PATH,
  repoRoot = REPO_ROOT,
  skillsRoot = SKILLS,
  dangling = [],
}: {
  manifestPath?: string;
  repoRoot?: string;
  skillsRoot?: string;
  dangling?: readonly string[];
} = {}): string[] {
  if (!isFile(manifestPath)) return [`Missing marketplace manifest: ${manifestPath}`];

  const [parsed, errors] = parseManifest(readFileSync(manifestPath, 'utf8'));

  if (parsed.version === null) {
    errors.push(`Manifest must declare \`version: ${SUPPORTED_VERSION}\``);
  } else if (parsed.version !== SUPPORTED_VERSION) {
    errors.push(`Unsupported manifest version ${parsed.version} (expected ${SUPPORTED_VERSION})`);
  }

  const { plugins } = parsed;
  if (!Object.keys(plugins).length) {
    errors.push('Manifest must declare at least one plugin under `plugins:`');
  }

  const listed = new Map<string, string>();
  const pluginSkills: Record<string, string[]> = {};
  for (const [pluginId, plugin] of Object.entries(plugins)) {
    const prefix = `[${pluginId}]`;
    if (!plugin.name) errors.push(`${prefix} Plugin must declare a non-empty name`);
    if (!plugin.description) errors.push(`${prefix} Plugin must declare a non-empty description`);
    if (plugin.logo) errors.push(...logoErrors({ prefix, root: repoRoot, logo: plugin.logo }));
    if (!plugin.skills.length) errors.push(`${prefix} Plugin must list at least one skill`);

    for (const entry of plugin.skills) {
      const owner = listed.get(entry);
      if (owner !== undefined) {
        errors.push(`${prefix} Skill ${entry} is already listed by plugin ${pyRepr(owner)}`);
        continue;
      }
      listed.set(entry, pluginId);
      if (!entry.startsWith('skills/')) {
        errors.push(`${prefix} Skill path must start with \`skills/\`: ${entry}`);
      } else if (!isFile(join(repoRoot, entry, 'SKILL.md'))) {
        errors.push(
          `${prefix} Skill path does not resolve to a skill package: ` +
            `${entry} (expected ${entry}/SKILL.md)`
        );
      } else {
        (pluginSkills[pluginId] ??= []).push(entry);
      }
    }
  }

  for (const skill of installableSkills(skillsRoot)) {
    if (!listed.has(`skills/${skill}`)) {
      errors.push(
        `marketplace.yaml omits installable skill \`skills/${skill}\` — ` +
          "add it to a plugin's skills list so the marketplace ships it."
      );
    }
  }

  errors.push(...publishedLinkErrors({ root: repoRoot, pluginSkills, dangling }));
  return errors;
}

export interface MainOptions {
  manifestPath?: string;
  repoRoot?: string;
  skillsRoot?: string;
  dangling?: readonly string[];
  stdout?: (line: string) => void;
  stderr?: (line: string) => void;
}

export function main({
  manifestPath,
  repoRoot,
  skillsRoot,
  dangling = DANGLING_LINKS,
  stdout = (line: string) => process.stdout.write(`${line}\n`),
  stderr = console.error,
}: MainOptions = {}): number {
  const errors = collectErrors({ manifestPath, repoRoot, skillsRoot, dangling });
  for (const error of errors) stderr(`ERROR: ${error}`);
  if (errors.length) {
    stderr(`\nvalidate_marketplace: ${errors.length} error(s)`);
    return 1;
  }
  stdout('validate_marketplace: OK');
  return 0;
}

if (import.meta.main) {
  process.exitCode = main();
}
