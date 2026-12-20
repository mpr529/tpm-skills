import { tmpdir } from 'node:os';

import {
  absolute,
  type Env,
  ERROR_TAIL_LINES,
  expandUser,
  HYPERFRAMES_VERSION,
  INSTALL_BLOCK,
  NODE_MIN_MAJOR,
  pathFor,
  type Quality,
  type Runner,
  type RunResult,
  SpawnError,
  spawnRunner,
  system,
  type System,
  ToolchainError,
} from './core.ts';
import { redactUrls, resolveNpm } from './setup.ts';
import {
  isObject,
  type JsonObject,
  lastLines,
  pyStr,
  splitLines,
  strip,
  truthy,
} from './text_format.ts';

// --- Toolchain -------------------------------------------------------------------------------

export interface MediaTools {
  ffmpeg: string;
  ffprobe: string;
  version: string;
}

export interface DoctorRow {
  name: string;
  ok: boolean;
  detail: string;
}

export interface RenderTools {
  node: string;
  nodeVersion: string;
  /** Path shown to the user. */
  npx: string;
  /** What is spawned for npx: `[npx]`, or `[node, npx-cli.js]` on Windows. */
  npxCommand: readonly string[];
  /** Path shown to the user. */
  npm: string;
  /** What is spawned for npm: `[npm]`, or `[node, npm-cli.js]` on Windows. */
  npmCommand: readonly string[];
  registry: string | null;
  doctor: readonly DoctorRow[];
}

export interface Toolchain {
  media: MediaTools;
  render: RenderTools;
}

export interface Args {
  manifest: string | null;
  outputDir: string | null;
  outputName: string;
  check: boolean;
  install: boolean;
  listClips: string | null;
  validateOnly: boolean;
  dryRun: boolean;
  quality: Quality;
  snapshots: boolean;
  force: boolean;
  keepIntermediates: boolean;
  npmRegistry: string | null;
  ffmpeg: string | null;
  ffprobe: string | null;
  verbose: boolean;
}

const VERSION_RE = /ffmpeg version (\S+)/;
const NODE_VERSION_RE = /v?(\d+)\.(\d+)\.(\d+)/;

// `hyperframes doctor` also reports optional extras (TTS, MusicGen, Docker). The reel needs
// only these.
export const REQUIRED_DOCTOR_CHECKS = ['Node.js', 'FFmpeg', 'FFprobe', 'Chrome'] as const;

export function installHelp(
  reason: string,
  { found, needed }: { found: string; needed: string }
): string {
  return (
    `tpm-highlights-video: ${reason}\n\n` +
    `  Found:   ${found}\n` +
    `  Needed:  ${needed}\n\n` +
    INSTALL_BLOCK
  );
}

function firstExisting(paths: readonly (string | null | undefined)[], sys: System): string | null {
  for (const entry of paths) {
    if (entry && sys.isFile(expandUser(entry))) return absolute(entry, sys.platform);
  }
  return null;
}

export function ffmpegVersion(ffmpeg: string, runner: Runner = spawnRunner): string {
  let proc: RunResult;
  try {
    proc = runner([ffmpeg, '-hide_banner', '-version']);
  } catch (error) {
    if (error instanceof SpawnError) return 'unknown';
    throw error;
  }
  return proc.stdout.match(VERSION_RE)?.[1] ?? 'unknown';
}

/** FFmpeg and ffprobe from the flag, the environment, or PATH. Any build works. */
export function resolveMediaTools({
  args,
  sys = system(),
  versionProbe = (ffmpeg) => ffmpegVersion(ffmpeg, sys.runner),
}: {
  args: Pick<Args, 'ffmpeg' | 'ffprobe'>;
  sys?: System;
  versionProbe?: (ffmpeg: string) => string;
}): MediaTools {
  const p = pathFor(sys.platform);
  const ffmpeg = firstExisting(
    [args.ffmpeg, sys.env['TPM_HIGHLIGHTS_FFMPEG'], sys.which('ffmpeg')],
    sys
  );
  if (!ffmpeg) {
    throw new ToolchainError(
      installHelp('FFmpeg is missing.', {
        found: 'no `ffmpeg` on PATH or via --ffmpeg',
        needed: '`ffmpeg` and `ffprobe` (any recent build)',
      })
    );
  }
  const siblingName = sys.platform === 'win32' ? `ffprobe${p.extname(ffmpeg)}` : 'ffprobe';
  const ffprobe = firstExisting(
    [
      args.ffprobe,
      sys.env['TPM_HIGHLIGHTS_FFPROBE'],
      p.join(p.dirname(ffmpeg), siblingName),
      sys.which('ffprobe'),
    ],
    sys
  );
  if (!ffprobe) {
    throw new ToolchainError(
      installHelp('`ffprobe` is missing.', {
        found: `\`ffmpeg\` at ${ffmpeg}, but no \`ffprobe\` beside it or on PATH`,
        needed: '`ffprobe` from the same FFmpeg build as `ffmpeg`',
      })
    );
  }
  return { ffmpeg, ffprobe, version: versionProbe(ffmpeg) };
}

export function nodeVersion(
  node: string,
  runner: Runner = spawnRunner
): [number, number, number] | null {
  let proc: RunResult;
  try {
    proc = runner([node, '-v']);
  } catch (error) {
    if (error instanceof SpawnError) return null;
    throw error;
  }
  const match = proc.stdout.match(NODE_VERSION_RE);
  if (!match) return null;
  const [, major, minor, patch] = match;
  return [Number(major), Number(minor), Number(patch)];
}

/** Registry override for the npm and npx calls only. Never touches the user's npm config. */
export function npmRegistry(args: Pick<Args, 'npmRegistry'>, env: Env): string | null {
  return args.npmRegistry || env['TPM_HIGHLIGHTS_NPM_REGISTRY'] || null;
}

export function hyperframesArgv(render: RenderTools, ...rest: string[]): string[] {
  const argv = [...render.npxCommand, '-y'];
  if (render.registry) argv.push('--registry', render.registry);
  argv.push(`hyperframes@${HYPERFRAMES_VERSION}`);
  return [...argv, ...rest];
}

/**
 * How to start npx beside `node`. Node refuses to spawn a `.cmd` file without a shell, so on
 * Windows this runs the `npx-cli.js` that `npx.cmd` itself would run, with the same `node`.
 */
export function resolveNpx(
  node: string,
  sys: System
): { npx: string; npxCommand: string[] } | { missing: string } {
  const p = pathFor(sys.platform);
  const windows = sys.platform === 'win32';
  const npx = firstExisting(
    [p.join(p.dirname(node), windows ? 'npx.cmd' : 'npx'), sys.which('npx')],
    sys
  );
  if (!npx) return { missing: `\`node\` at ${node}, but no \`npx\`` };
  if (!windows || !/\.(?:cmd|bat)$/i.test(npx)) return { npx, npxCommand: [npx] };
  const cli = p.join(p.dirname(npx), 'node_modules', 'npm', 'bin', 'npx-cli.js');
  if (!sys.isFile(cli)) return { missing: `\`npx\` at ${npx}, but not the ${cli} it runs` };
  return { npx, npxCommand: [node, cli] };
}

/**
 * The JSON object a HyperFrames `--json` command printed, or `null` if there is none.
 *
 * HyperFrames can print status lines ahead of the report (for example a notice about an HEVC
 * recording), so the whole stdout is not valid JSON. The report starts at the first line whose
 * first character is `{`; indented braces belong to a report that is already open and are never
 * a start. Text after it is ignored.
 */
export function extractJsonReport(output: string): JsonObject | null {
  let offset = 0;
  for (const line of splitLines({ text: output, keepEnds: true })) {
    if (line.startsWith('{')) {
      const end = jsonObjectEnd(output, offset);
      if (end !== null) {
        try {
          const data: unknown = JSON.parse(output.slice(offset, end));
          if (isObject(data)) return data;
        } catch {
          // Not a report; keep looking.
        }
      }
    }
    offset += line.length;
  }
  return null;
}

/** Index just past the `}` that closes the object opening at `start`, skipping strings. */
function jsonObjectEnd(text: string, start: number): number | null {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = start; index < text.length; index += 1) {
    const char = text[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
    } else if (char === '"') {
      inString = true;
    } else if (char === '{') {
      depth += 1;
    } else if (char === '}') {
      depth -= 1;
      if (depth === 0) return index + 1;
    }
  }
  return null;
}

/** Required checks from `hyperframes doctor --json`. */
export function parseDoctor(payload: string): DoctorRow[] {
  const data = extractJsonReport(payload);
  if (data === null) return [];
  const checks = new Map<unknown, JsonObject>();
  const listed = data['checks'];
  for (const check of Array.isArray(listed) ? listed : []) {
    if (isObject(check)) checks.set(check['name'], check);
  }
  return REQUIRED_DOCTOR_CHECKS.map((name) => {
    const check = checks.get(name);
    if (check === undefined) {
      return { name, ok: false, detail: 'not reported by hyperframes doctor' };
    }
    const detail = truthy(check['detail'])
      ? check['detail']
      : truthy(check['hint'])
        ? check['hint']
        : '';
    return { name, ok: truthy(check['ok']), detail: pyStr(detail) };
  });
}

/** Node 26+, npx, and a HyperFrames install whose doctor passes the required checks. */
export function resolveRenderTools({
  args,
  sys = system(),
  runDoctor = true,
}: {
  args: Pick<Args, 'npmRegistry'>;
  sys?: System;
  runDoctor?: boolean;
}): RenderTools {
  const node = firstExisting([sys.env['TPM_HIGHLIGHTS_NODE'], sys.which('node')], sys);
  if (!node) {
    throw new ToolchainError(
      installHelp('Node.js is missing.', {
        found: 'no `node` on PATH',
        needed: `Node.js ${NODE_MIN_MAJOR}+`,
      })
    );
  }
  const version = nodeVersion(node, sys.runner);
  if (version === null || version[0] < NODE_MIN_MAJOR) {
    const shown = version === null ? 'unknown' : version.join('.');
    throw new ToolchainError(
      installHelp('Node.js is too old for HyperFrames.', {
        found: `${node} (v${shown})`,
        needed: `Node.js ${NODE_MIN_MAJOR}+`,
      })
    );
  }
  const npx = resolveNpx(node, sys);
  if ('missing' in npx) {
    throw new ToolchainError(
      installHelp('`npx` is missing.', {
        found: npx.missing,
        needed: 'npx (ships with Node.js)',
      })
    );
  }
  const npm = resolveNpm(node, sys);
  if ('missing' in npm) {
    throw new ToolchainError(
      installHelp('`npm` is missing.', {
        found: npm.missing,
        needed: 'npm (ships with Node.js)',
      })
    );
  }
  const render: RenderTools = {
    node,
    nodeVersion: version.join('.'),
    npx: npx.npx,
    npxCommand: npx.npxCommand,
    npm: npm.npm,
    npmCommand: npm.npmCommand,
    registry: npmRegistry(args, sys.env),
    doctor: [],
  };
  if (!runDoctor) return render;

  const proc = runQuiet({
    runner: sys.runner,
    argv: hyperframesArgv(render, 'doctor', '--json'),
    cwd: neutralCwd(),
  });
  if (proc === null || !strip(proc.stdout)) {
    const tail =
      proc === null ? '' : redactUrls(lastLines(proc.stderr, ERROR_TAIL_LINES).join(' '));
    throw new ToolchainError(
      installHelp('HyperFrames could not be started through npx.', {
        found: tail || 'npx exited without output',
        needed: `hyperframes@${HYPERFRAMES_VERSION} (downloaded by npx on first use)`,
      }) + registryHint(tail)
    );
  }
  const doctor = parseDoctor(proc.stdout);
  const failing = doctor.filter((row) => !row.ok);
  if (failing.length || !doctor.length) {
    const found =
      failing.map((row) => `${row.name}: ${row.detail}`).join('; ') || 'unreadable doctor output';
    throw new ToolchainError(
      installHelp('HyperFrames is installed but not ready.', {
        found,
        needed: 'Node.js, FFmpeg, FFprobe, and Chrome all passing `hyperframes doctor`',
      })
    );
  }
  return { ...render, doctor };
}

export function registryHint(stderrTail: string): string {
  if (/E401|E403|ENEEDAUTH|Incorrect or missing password/.test(stderrTail)) {
    return (
      '\n\n  npm could not log in to your configured registry. Either refresh that\n' +
      '  login, or re-run with --npm-registry https://registry.npmjs.org to fetch\n' +
      '  HyperFrames and the build packages from the public registry for this\n' +
      '  command only.'
    );
  }
  return '';
}

/**
 * A working directory with no package.json above it. npm reads the nearest package.json even
 * for `npx`, so running from inside a repo whose `devEngines` pins another package manager fails
 * with EBADDEVENGINES. Toolchain npx calls therefore run from the temp dir.
 */
export function neutralCwd(): string {
  return tmpdir();
}

export function runQuiet({
  runner,
  argv,
  cwd,
}: {
  runner: Runner;
  argv: readonly string[];
  cwd?: string;
}): RunResult | null {
  try {
    return runner(argv, { cwd });
  } catch (error) {
    if (error instanceof SpawnError) return null;
    throw error;
  }
}

export function resolveToolchain(
  args: Pick<Args, 'ffmpeg' | 'ffprobe' | 'npmRegistry'>,
  sys: System = system()
): Toolchain {
  const media = resolveMediaTools({ args, sys });
  const render = resolveRenderTools({ args, sys });
  return { media, render };
}
