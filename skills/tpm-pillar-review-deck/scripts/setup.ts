#!/usr/bin/env node
// Install the pinned `initiative` CLI the cone forecast runs into a work folder.
//
// Node built-ins only. Each package is an exact version in `DEPS` with a sha512 tarball integrity
// in `INTEGRITY`. The script writes both into a lockfile in the work folder and runs
// `npm ci --ignore-scripts`, so npm refuses a tarball whose hash differs from the pin and no
// package runs an install script. A work folder is reused only when npm's own record of the
// installed packages (`node_modules/.package-lock.json`) shows the pinned integrity and the
// bundle the cone commands run exists. Nothing is written outside the work folder, and the user's npm
// config is never changed. Renovate bumps the versions in `DEPS`; `pnpm run
// bump:setup-deps-skills` refreshes `INTEGRITY`.
//
//     node setup.ts --deps DIR [--npm-registry URL] [--npm PATH] [--dry-run]
//
// Exit codes: 0 success, 2 npm missing, the install failed or timed out, the integrity check
// failed, or the work folder holds a package.json this script did not write.
import { spawnSync } from 'node:child_process'; // hygiene-ignore: runs the local npm to install the pinned initiative CLI (SKILL.md Step 1)
import { mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export const EXIT_OK = 0;
export const EXIT_SETUP = 2;

// PLACEHOLDER pin: set the first published version of `@workiva/initiative-cli` and its sha512
// (`npm view @workiva/initiative-cli@<version> dist.integrity`) once Workiva/tpm-utility-apps#1089
// has released it. Until then the install fails on purpose.
export const DEPS: Readonly<Record<string, string>> = {
  '@workiva/initiative-cli': '0.0.0',
};

export const INTEGRITY: Readonly<Record<string, string>> = {
  '@workiva/initiative-cli':
    'sha512-00000000000000000000000000000000000000000000000000000000000000000000000000000000000000==',
};

export const NPM_TIMEOUT_SECONDS = 300;
const MS_PER_SECOND = 1000;
const MAX_BUFFER_BYTES = 1024 * 1024 * 1024;
const ERROR_TAIL_LINES = 12;
const LOCKFILE_VERSION = 3;
const JSON_INDENT = 2;
const USERINFO = /(:\/\/)[^/\s]*@/g;
const EXACT_VERSION = /^\d+\.\d+\.\d+$/;
const SHELL_SAFE = /^[\w@%+=:,./-]+$/;
const LINE_BREAK = /\r\n|\r|\n/;

/** The package files the cone commands run, as `[package, file]`. */
export const REQUIRED_FILES: readonly (readonly [string, string])[] = [
  ['@workiva/initiative-cli', 'bundle/initiative.mjs'],
];

type JsonObject = Record<string, unknown>;

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** `text` with the user and token part of every URL replaced by three asterisks. */
export function redactUrls(text: string): string {
  return text.replace(USERINFO, '$1***@');
}

function shellQuote(arg: string): string {
  if (!arg) return "''";
  if (SHELL_SAFE.test(arg)) return arg;
  return `'${arg.replaceAll("'", `'"'"'`)}'`;
}

/**
 * `argv` joined for a message, a log, or --dry-run, with no registry token in it.
 *
 * Only this text is masked; the argv handed to npm keeps the real URL.
 */
export function displayCommand(argv: readonly string[]): string {
  return argv.map((arg) => shellQuote(redactUrls(arg))).join(' ');
}

/** npm is missing, timed out or failed, or left the wrong packages behind. */
export class SetupError extends Error {
  override name = 'SetupError';
}

/** The result of one npm run. */
export interface NpmResult {
  status: number;
  stdout: string;
  stderr: string;
}

export interface NpmRunOptions {
  cwd: string;
  /** `true` streams npm's stdout instead of capturing it. */
  verbose: boolean;
  timeoutMs: number;
}

/** Runs one argv without a shell. Throws `NpmTimeout` or `NpmSpawnError` instead of returning. */
export type NpmRunner = (argv: readonly string[], options: NpmRunOptions) => NpmResult;

export class NpmTimeout extends Error {
  override name = 'NpmTimeout';
}

export class NpmSpawnError extends Error {
  override name = 'NpmSpawnError';
}

export const spawnNpm: NpmRunner = (argv, { cwd, verbose, timeoutMs }) => {
  const [command, ...args] = argv;
  if (command === undefined) throw new NpmSpawnError('empty command');
  const proc = spawnSync(command, args, {
    cwd,
    encoding: 'utf8',
    maxBuffer: MAX_BUFFER_BYTES,
    stdio: ['inherit', verbose ? 'inherit' : 'pipe', 'pipe'],
    timeout: timeoutMs,
    windowsHide: true,
  });
  if (proc.error) {
    if ('code' in proc.error && proc.error.code === 'ETIMEDOUT') {
      throw new NpmTimeout(proc.error.message);
    }
    throw new NpmSpawnError(proc.error.message);
  }
  return { status: proc.status ?? -1, stdout: proc.stdout ?? '', stderr: proc.stderr ?? '' };
};

/** What `resolveNpm` reads from the host, so tests can supply their own. */
export interface NpmHost {
  platform: NodeJS.Platform;
  which: (name: string) => string | null;
  isFile: (file: string) => boolean;
}

export function isFile(file: string): boolean {
  return statSync(file, { throwIfNoEntry: false })?.isFile() ?? false;
}

export interface NpmTool {
  /** Path shown to the user. */
  npm: string;
  /** What is spawned for npm: `[npm]`, or `[node, npm-cli.js]` for `npm.cmd` on Windows. */
  npmCommand: readonly string[];
}

/**
 * The npm that ships beside `node`, else the first npm on PATH. Node refuses to spawn a `.cmd`
 * file without a shell, so on Windows `npm.cmd` runs as the `npm-cli.js` it wraps, with the same
 * `node`.
 */
export function resolveNpm(node: string, host: NpmHost): NpmTool | { missing: string } {
  const windows = host.platform === 'win32';
  const p = windows ? path.win32 : path.posix;
  const beside = p.join(p.dirname(node), windows ? 'npm.cmd' : 'npm');
  const npm = host.isFile(beside) ? beside : host.which('npm');
  if (!npm) return { missing: `\`node\` at ${node}, but no \`npm\`` };
  if (!windows || !/\.(?:cmd|bat)$/i.test(npm)) return { npm, npmCommand: [npm] };
  const cli = p.join(p.dirname(npm), 'node_modules', 'npm', 'bin', 'npm-cli.js');
  if (!host.isFile(cli)) return { missing: `\`npm\` at ${npm}, but not the ${cli} it runs` };
  return { npm, npmCommand: [node, cli] };
}

/** The first executable `name` on `PATH`, with `.cmd` tried on Windows. */
function whichOnPath(name: string): string | null {
  const names = process.platform === 'win32' ? [`${name}.cmd`, name] : [name];
  for (const dir of (process.env['PATH'] ?? '').split(path.delimiter).filter(Boolean)) {
    for (const candidate of names) {
      if (isFile(path.join(dir, candidate))) return path.join(dir, candidate);
    }
  }
  return null;
}

/** The work folder's package.json: private, with every pin as an exact dependency. */
export function packageJson(): string {
  return `${JSON.stringify({ private: true, dependencies: DEPS }, null, JSON_INDENT)}\n`;
}

/**
 * The work folder's package-lock.json: every pin with its sha512 integrity.
 *
 * There is no `resolved` URL, so npm fetches from whichever registry is configured (or
 * `--npm-registry`) and still rejects any tarball whose hash differs.
 */
export function lockfileJson(): string {
  const packages: Record<string, unknown> = { '': { dependencies: DEPS } };
  for (const [name, version] of Object.entries(DEPS)) {
    packages[`node_modules/${name}`] = { version, integrity: INTEGRITY[name] };
  }
  const lock = { lockfileVersion: LOCKFILE_VERSION, requires: true, packages };
  return `${JSON.stringify(lock, null, JSON_INDENT)}\n`;
}

export interface DepsArgvOptions {
  /** The npm command: `[npm]`, or `[node, npm-cli.js]`. */
  npm: readonly string[];
  dest: string;
  registry?: string | null;
}

export function depsArgv({ npm, dest, registry = null }: DepsArgvOptions): string[] {
  const argv = [
    ...npm,
    'ci',
    '--prefix',
    dest,
    '--ignore-scripts',
    '--no-audit',
    '--no-fund',
    '--prefer-offline',
  ];
  if (registry) {
    argv.push('--registry', registry);
    const scopes = new Set(
      Object.keys(DEPS)
        .filter((name) => name.startsWith('@'))
        .map((name) => name.split('/')[0])
    );
    for (const scope of [...scopes].sort()) argv.push(`--${scope}:registry=${registry}`);
  }
  return argv;
}

function readJson(file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return undefined;
  }
}

export function installedVersion(modules: string, name: string): string | null {
  const data = readJson(path.join(modules, name, 'package.json'));
  return isObject(data) && typeof data['version'] === 'string' ? data['version'] : null;
}

/** The integrity npm recorded for `name` in `node_modules/.package-lock.json`. */
export function installedIntegrity(modules: string, name: string): string | null {
  const data = readJson(path.join(modules, '.package-lock.json'));
  const packages = isObject(data) ? data['packages'] : undefined;
  const entry = isObject(packages) ? packages[`node_modules/${name}`] : undefined;
  return isObject(entry) && typeof entry['integrity'] === 'string' ? entry['integrity'] : null;
}

/** Every pinned package as `name@pin`, comma separated, in `DEPS` order. */
export function pinsSummary(): string {
  return Object.entries(DEPS)
    .map(([name, pin]) => `${name}@${pin}`)
    .join(', ');
}

/** `name@pin` for each package that is missing or installed at another version. */
export function mismatched(modules: string): string[] {
  return Object.entries(DEPS)
    .filter(([name, pin]) => installedVersion(modules, name) !== pin)
    .map(([name, pin]) => `${name}@${pin}`);
}

/** `name integrity` for each package whose recorded integrity is not the pinned one. */
export function unverified(modules: string): string[] {
  return Object.entries(INTEGRITY)
    .filter(([name, digest]) => installedIntegrity(modules, name) !== digest)
    .map(([name]) => `${name} integrity`);
}

/** `package/path` for each file the cone commands run that is not on disk. */
export function missingFiles(modules: string): string[] {
  return REQUIRED_FILES.filter(([name, rel]) => !isFile(path.join(modules, name, rel))).map(
    ([name, rel]) => `${name}/${rel}`
  );
}

/** Everything wrong with `modules`: wrong pins, unverified integrity, missing files. */
export function incomplete(modules: string): string[] {
  return [...mismatched(modules), ...unverified(modules), ...missingFiles(modules)];
}

/** Refuse a work folder whose package.json is not one this script writes. */
export function checkPackageJson(dest: string): void {
  const file = path.join(dest, 'package.json');
  if (!statSync(file, { throwIfNoEntry: false })) return;
  const data = readJson(file);
  const deps = isObject(data) ? data['dependencies'] : undefined;
  const ours =
    isObject(data) &&
    Object.keys(data).length === 2 &&
    data['private'] === true &&
    isObject(deps) &&
    Object.values(deps).every((v) => typeof v === 'string' && EXACT_VERSION.test(v));
  if (!ours) {
    throw new SetupError(
      `${file} already exists and was not written by setup.ts; ` +
        'refusing to overwrite it. Pick an empty folder or remove that file.'
    );
  }
}

export interface InstallOptions {
  /** The npm command: `[npm]`, or `[node, npm-cli.js]`. */
  npm: readonly string[];
  registry?: string | null;
  runner?: NpmRunner;
  verbose?: boolean;
  timeoutSeconds?: number;
}

function tailOf(text: string): string {
  return text.trim().split(LINE_BREAK).slice(-ERROR_TAIL_LINES).join('\n');
}

/**
 * Install every pin into `dest/node_modules` and return that folder.
 *
 * A folder that already holds every pin at its pinned integrity and every required file is
 * reused without calling npm; a partial tree is reinstalled.
 */
export function installDeps(
  folder: string,
  {
    npm,
    registry = null,
    runner = spawnNpm,
    verbose = false,
    timeoutSeconds = NPM_TIMEOUT_SECONDS,
  }: InstallOptions
): string {
  // npm ci treats a --prefix reached through a symlink (every macOS temp dir, and some home
  // folders) as a link to a package and fails with "Missing: deps@ from lock file", so npm only
  // ever sees the real path.
  mkdirSync(folder, { recursive: true });
  const dest = realpathSync.native(folder);
  checkPackageJson(dest);
  // npm reads the nearest package.json, so this one also keeps a parent repo's devEngines or
  // workspace settings out of the install.
  writeFileSync(path.join(dest, 'package.json'), packageJson(), 'utf8');
  writeFileSync(path.join(dest, 'package-lock.json'), lockfileJson(), 'utf8');
  const modules = path.join(dest, 'node_modules');
  if (incomplete(modules).length === 0) return modules;

  const argv = depsArgv({ npm, dest, registry });
  let result: NpmResult;
  try {
    result = runner(argv, { cwd: dest, verbose, timeoutMs: timeoutSeconds * MS_PER_SECOND });
  } catch (error) {
    if (error instanceof NpmTimeout) {
      throw new SetupError(
        `npm timed out after ${timeoutSeconds}s.\n  Command: ${displayCommand(argv)}\n` +
          '  Check the network and the npm registry login, then run it again.',
        { cause: error }
      );
    }
    if (error instanceof NpmSpawnError) {
      throw new SetupError(
        `could not start npm: ${redactUrls(error.message)}\n  Command: ${displayCommand(argv)}`,
        { cause: error }
      );
    }
    throw error;
  }
  if (result.status !== 0) {
    const tail = redactUrls(tailOf(`${result.stderr}\n${result.stdout}`));
    throw new SetupError(
      `npm exited ${result.status}.\n  Command: ${displayCommand(argv)}\n\n${tail}`
    );
  }
  const wrong = incomplete(modules);
  if (wrong.length > 0) {
    throw new SetupError(
      'npm finished but these are missing, at another version, or do not match the ' +
        `pinned integrity: ${wrong.join(', ')}`
    );
  }
  return modules;
}

const USAGE = 'usage: setup.ts --deps DIR [--npm-registry URL] [--npm PATH] [--dry-run]';

interface SetupArgs {
  deps: string;
  npmRegistry: string | null;
  npm: string | null;
  dryRun: boolean;
}

const VALUE_FLAGS: Readonly<Record<string, 'deps' | 'npmRegistry' | 'npm'>> = {
  '--deps': 'deps',
  '--npm-registry': 'npmRegistry',
  '--npm': 'npm',
};

export function parseArgs(argv: readonly string[]): SetupArgs {
  const found: SetupArgs = { deps: '', npmRegistry: null, npm: null, dryRun: false };
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index] ?? '';
    const key = VALUE_FLAGS[flag];
    if (key) {
      const value = argv[index + 1];
      if (value === undefined) throw new SetupError(`${flag} needs a value\n  ${USAGE}`);
      found[key] = value;
      index += 1;
    } else if (flag === '--dry-run') {
      found.dryRun = true;
    } else {
      throw new SetupError(`unrecognized argument ${flag}\n  ${USAGE}`);
    }
  }
  if (!found.deps) throw new SetupError(`--deps is required\n  ${USAGE}`);
  return found;
}

export interface MainOptions {
  out?: (line: string) => void;
  err?: (line: string) => void;
  host?: NpmHost;
  runner?: NpmRunner;
  node?: string;
}

export function main(argv: readonly string[], options: MainOptions = {}): number {
  const out = options.out ?? ((line: string) => process.stdout.write(`${line}\n`));
  const err = options.err ?? ((line: string) => process.stderr.write(`${line}\n`));
  try {
    const args = parseArgs(argv);
    const dest = path.resolve(args.deps);
    const host = options.host ?? { platform: process.platform, which: whichOnPath, isFile };
    const tool: NpmTool | { missing: string } = args.npm
      ? { npm: args.npm, npmCommand: [args.npm] }
      : resolveNpm(options.node ?? process.execPath, host);
    if ('missing' in tool) throw new SetupError('npm is missing (it ships with Node.js)');
    if (args.dryRun) {
      out(displayCommand(depsArgv({ npm: tool.npmCommand, dest, registry: args.npmRegistry })));
      return EXIT_OK;
    }
    const modules = installDeps(dest, {
      npm: tool.npmCommand,
      registry: args.npmRegistry,
      runner: options.runner,
    });
    out(`setup.ts: ${pinsSummary()} in ${modules}`);
    const [name = '', file = ''] = REQUIRED_FILES[0] ?? [];
    out(`setup.ts: run the CLI with: node ${path.join(modules, name, file)}`);
    return EXIT_OK;
  } catch (error) {
    if (!(error instanceof SetupError)) throw error;
    err(`setup.ts: ${error.message}`);
    return EXIT_SETUP;
  }
}

if (import.meta.main) {
  process.exitCode = main(process.argv.slice(2));
}
