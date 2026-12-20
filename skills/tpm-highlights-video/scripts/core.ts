import { spawnSync } from 'node:child_process'; // hygiene-ignore: runs the local FFmpeg and Node, and the pinned HyperFrames through npx (SKILL.md Step 1)
import { accessSync, constants, realpathSync, statSync } from 'node:fs';
import { homedir, constants as osConstants } from 'node:os';
import path from 'node:path';

type PlatformPath = typeof path.posix;

export const VERSION = '2.0.0';
export const GENERATED_BY = `tpm-highlights-video ${VERSION}`;
export const SCHEMA_VERSION = 2;

export const EXIT_OK = 0;
export const EXIT_INTERNAL = 1;
export const EXIT_TOOLCHAIN = 2;
export const EXIT_MANIFEST = 3;
export const EXIT_RENDER = 4;

export const HYPERFRAMES_VERSION = '0.10.40';
export const NODE_MIN_MAJOR = 26;

const HERE = import.meta.dirname;
export const REFERENCES = path.join(HERE, '..', 'references');
export const COMPOSITION_SRC = path.join(REFERENCES, 'composition');
export const BRAND_DIR = path.join(REFERENCES, 'brand');
export const SYNTH_SCRIPT = path.join(HERE, 'synth.ts');
export const GSAP_FILE: readonly [string, string] = ['gsap', 'dist/gsap.min.js'];
export const FONT_PACKAGE = '@fontsource/source-sans-3';

export const CANVAS_W = 1920;
export const CANVAS_H = 1080;
export const FPS = 30;
export const SAMPLE_RATE = 48000;

export const BPM = 120;
export const SECONDS_PER_MINUTE = 60;
export const SECONDS_PER_HOUR = 3600;
export const MS_PER_SECOND = 1000;
export const BEAT_SECONDS = SECONDS_PER_MINUTE / BPM;
export const TIME_DECIMALS = 3;
export const SNAPSHOT_DECIMALS = 2;
export const VOLUME_DECIMALS = 3;
export const ERROR_TAIL_LINES = 3;
export const BUILD_LOG_TAIL_LINES = 16;
export const MAX_LISTED_MESSAGES = 20;
export const MAX_LOG_CHARS = 2000;
export const WARNING_PREFIX = 'WARNING: ';
export const WARNING_PREFIX_LEN = WARNING_PREFIX.length;
export const ROUND_HALF_UP = 0.5;
export const BEAT_EPSILON = 1e-9;
export const DURATION_TOLERANCE_SECONDS = 0.25;
export const LOUDNESS_TOLERANCE_LU = 3;
export const TRIM_TOLERANCE_SECONDS = 0.05;
export const FADE_DIVISOR = 4;
export const STILL_FRACTION = 0.4;
export const FLOAT_MIN_EXPONENT = -1074;
export const FLOAT_EXPONENT_BIAS = 1075;
export const GENERAL_PRECISION = 6;
export const GENERAL_MIN_EXPONENT = -4;
export const GREGORIAN_LEAP_CYCLE = 4;
export const GREGORIAN_CENTURY = 100;
export const GREGORIAN_LEAP_CENTURY = 400;
export const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
export const FEBRUARY = 2;
export const LEAP_FEBRUARY_DAYS = 29;
const WEIGHT_REGULAR = 400;
const WEIGHT_SEMIBOLD = 600;
const WEIGHT_HEAVY = 900;
export const PLAN_KIND_WIDTH = 8;
export const PLAN_START_WIDTH = 7;
export const PLAN_DURATION_WIDTH = 8;
export const DOCTOR_NAME_WIDTH = 8;
const MAX_BUFFER_BYTES = 1024 * 1024 * 1024;
export const DECIBEL_BASE = 10;
export const DB_PER_DECADE = 20;
export const FALLBACK_SCORE_VOLUME = 0.6;
export const MIN_SCORE_VOLUME = 0.05;
export const TICK_OFFSET = 0.25;
export const TITLE_CHIME_OFFSET = 0.95;
export const END_THUD_OFFSET = 0.9;
export const END_CHIME_OFFSET = 1.6;
export const POSTER_DRAFT_CRF = '23';
export const POSTER_DELIVERY_CRF = '16';
export const TITLE_SNAP_MIN = 0.5;
export const TITLE_SNAP_BACKOFF = 0.8;
export const SECTION_SNAP_MIN = 0.3;
export const SECTION_SNAP_BACKOFF = 0.5;
export const CLIP_SNAP_MIN = 0.5;
export const CLIP_SNAP_BACKOFF = 0.5;
export const CLIP_SNAP_LOWER_THIRD_DELAY = 1.5;
export const END_SNAP_BACKOFF = 0.9;
export const END_SNAP_MAX = 2.8;
export const DEFAULT_TITLE_SECONDS = 5.0;
export const DEFAULT_SECTION_SECONDS = 2.5;
export const DEFAULT_LOWER_THIRD_IN = 0.6;
export const DEFAULT_LOWER_THIRD_OUT = 5.0;
export const DEFAULT_LOWER_THIRD_FADE = 0.3;
export const DEFAULT_TRANSITION_SECONDS = 0.6;
export const DEFAULT_END_SLATE_SECONDS = 5.0;
export const DEFAULT_TARGET_I = -16.0;
export const DEFAULT_TARGET_TP = -1.5;
export const DEFAULT_TARGET_LRA = 11.0;
export const DEFAULT_FADE_SECONDS = 0.2;
export const LOWER_THIRD_START_PAD = 0.1;
export const LOWER_THIRD_END_PAD = 0.35;
export const MIN_LOWER_THIRD_SECONDS = 0.8;
export const WALL_WIDTH_PX = 1700;
export const WALL_HEIGHT_PX = 560;
export const WALL_GAP_PX = 22;
export const WALL_COPY_HEIGHT_PX = 72;
export const WALL_MAX_COLUMNS = 6;
export const WALL_MAX_CARD_WIDTH_PX = 560;
export const CARD_ASPECT_W = 16;
export const CARD_ASPECT_H = 9;
export const FIT_TITLE = { maxPx: 104, minPx: 56, heightPx: 360 } as const;
export const FIT_SECTION_ABOUT = { maxPx: 76, minPx: 44, heightPx: 260 } as const;
export const FIT_LOWER_THIRD_ABOUT = { maxPx: 42, minPx: 30, heightPx: 96 } as const;
export const FIT_END_TITLE = { maxPx: 72, minPx: 44, heightPx: 170 } as const;
export const MAX_PROGRESS_DOTS = 24;
export const TITLE_SHAPE_GEOMETRY = [
  [0, 560],
  [150, 420],
  [300, 500],
  [450, 340],
] as const;

export const THEMES = ['light', 'dark'] as const;
export const QUALITIES = ['draft', 'delivery'] as const;
export type Theme = (typeof THEMES)[number];
export type Quality = (typeof QUALITIES)[number];

export const CLIP_EXTENSIONS: ReadonlySet<string> = new Set([
  '.mp4',
  '.mov',
  '.m4v',
  '.webm',
  '.mkv',
]);
export const MIN_CLIP_SECONDS = 1.0;
export const MAX_TITLE_CHARS = 120;
export const MAX_CREATED_BY_CHARS = 80;
export const MAX_ABOUT_CHARS = 240;
export const MAX_SLUG_CHARS = 64;

export const DEFAULT_OUTPUT_NAME = 'highlights.mp4';

export const PILL_MAX_CHARS = 30;
export const MAX_PILLS = 12;
export const MAX_WALL_CARDS = 12;

export type FontFace = readonly [name: string, weight: number];
export const ADELLE_FACES: readonly FontFace[] = [
  ['AdelleSans-Regular.woff2', WEIGHT_REGULAR],
  ['AdelleSans-Heavy.woff2', WEIGHT_HEAVY],
];
export const FALLBACK_FACES: readonly FontFace[] = [
  ['source-sans-3-latin-400-normal.woff2', WEIGHT_REGULAR],
  ['source-sans-3-latin-600-normal.woff2', WEIGHT_SEMIBOLD],
  ['source-sans-3-latin-900-normal.woff2', WEIGHT_HEAVY],
];

export const INSTALL_BLOCK = `  Node.js ${NODE_MIN_MAJOR}+:
    macOS (Homebrew):   brew install node
    Linux (nvm):        nvm install ${NODE_MIN_MAJOR}
    Windows (winget):   winget install --id OpenJS.NodeJS.LTS -e
  FFmpeg + ffprobe:
    macOS (Homebrew):   brew install ffmpeg
    Debian / Ubuntu:    sudo apt-get install -y ffmpeg
    Fedora / RHEL:      sudo dnf install -y ffmpeg
    Windows (winget):   winget install --id Gyan.FFmpeg -e
  HyperFrames (no global install; runs through npx):
    npx -y hyperframes@${HYPERFRAMES_VERSION} --version
    npx -y hyperframes@${HYPERFRAMES_VERSION} browser ensure

  \`assemble.ts --install --dry-run\` prints what \`--install\` would run. With the
  user's go-ahead, \`assemble.ts --install\` installs only what is missing and stops
  before anything that needs administrator rights (sudo).`;

/** Expected failures that map onto a documented exit code. */
export class AssembleError extends Error {
  readonly exitCode: number = EXIT_INTERNAL;
  override name = 'AssembleError';
}

export class ToolchainError extends AssembleError {
  override readonly exitCode: number = EXIT_TOOLCHAIN;
  override name = 'ToolchainError';
}

export class ManifestError extends AssembleError {
  override readonly exitCode: number = EXIT_MANIFEST;
  override name = 'ManifestError';
}

/** A command-line usage error: `main` prints the usage line before the message. */
export class UsageError extends ManifestError {
  override name = 'UsageError';
}

export class RenderError extends AssembleError {
  override readonly exitCode: number = EXIT_RENDER;
  override name = 'RenderError';
}

/** A command that could not be started at all (missing binary, permissions). */
export class SpawnError extends Error {
  override name = 'SpawnError';
}

// --- Processes -------------------------------------------------------------------------------

export interface RunOptions {
  cwd?: string;
  /** `inherit` streams the child's stdout or stderr instead of capturing it. */
  stdout?: 'pipe' | 'inherit';
  stderr?: 'pipe' | 'inherit';
}

export interface RunResult {
  /** Exit status; negative signal number when the child was killed. */
  status: number;
  stdout: string;
  stderr: string;
}

/** Runs one argv without a shell. Throws `SpawnError` when the command cannot start. */
export type Runner = (argv: readonly string[], options?: RunOptions) => RunResult;

export const spawnRunner: Runner = (argv, options = {}) => {
  const [command, ...args] = argv;
  if (command === undefined) throw new SpawnError('empty command');
  const proc = spawnSync(command, args, {
    cwd: options.cwd,
    encoding: 'utf8',
    maxBuffer: MAX_BUFFER_BYTES,
    stdio: ['inherit', options.stdout ?? 'pipe', options.stderr ?? 'pipe'],
    windowsHide: true,
  });
  if (proc.error) throw new SpawnError(`${command}: ${proc.error.message}`);
  const signal = proc.signal ? osConstants.signals[proc.signal] : undefined;
  return {
    status: proc.status ?? (signal === undefined ? -1 : -signal),
    stdout: proc.stdout ?? '',
    stderr: proc.stderr ?? '',
  };
};

export type Env = Readonly<Record<string, string | undefined>>;
export type Which = (name: string) => string | null;

/** Everything the assembler reads from the host, so tests can supply their own. */
export interface System {
  env: Env;
  platform: NodeJS.Platform;
  runner: Runner;
  which: Which;
  isFile: (file: string) => boolean;
}

export function isFile(file: string): boolean {
  return statSync(file, { throwIfNoEntry: false })?.isFile() ?? false;
}

function isExecutable(file: string): boolean {
  if (!isFile(file)) return false;
  try {
    accessSync(file, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export function pathFor(platform: NodeJS.Platform): PlatformPath {
  return platform === 'win32' ? path.win32 : path.posix;
}

/** `PATH` lookup like Python's `shutil.which`, with `PATHEXT` on Windows. */
export function pathWhich({
  env,
  platform = process.platform,
  executable = platform === 'win32' ? isFile : isExecutable,
}: {
  env: Env;
  platform?: NodeJS.Platform;
  executable?: (file: string) => boolean;
}): Which {
  const p = pathFor(platform);
  const windows = platform === 'win32';
  const dirs = (env['PATH'] ?? env['Path'] ?? '').split(windows ? ';' : ':').filter(Boolean);
  const extensions = windows
    ? (env['PATHEXT'] ?? '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean)
    : [''];
  return (name) => {
    const lower = name.toLowerCase();
    const candidates =
      windows && extensions.some((ext) => lower.endsWith(ext.toLowerCase()))
        ? [name]
        : extensions.map((ext) => name + ext);
    for (const dir of dirs) {
      for (const candidate of candidates) {
        const full = p.join(dir, candidate);
        if (executable(full)) return full;
      }
    }
    return null;
  };
}

export function system(overrides: Partial<System> = {}): System {
  const env = overrides.env ?? process.env;
  const platform = overrides.platform ?? process.platform;
  return {
    env,
    platform,
    runner: overrides.runner ?? spawnRunner,
    which: overrides.which ?? pathWhich({ env, platform }),
    isFile: overrides.isFile ?? isFile,
  };
}

// --- Paths -----------------------------------------------------------------------------------

export function expandUser(file: string): string {
  if (file === '~') return homedir();
  if (file.startsWith('~/') || (process.platform === 'win32' && file.startsWith('~\\'))) {
    return path.join(homedir(), file.slice(2));
  }
  return file;
}

/**
 * Make a path cwd-independent without canonicalizing symlinks. FFmpeg and HyperFrames run with
 * `cwd` set inside the build directory, so any path that reaches an argv must be absolute first.
 */
export function absolute(file: string, platform: NodeJS.Platform = process.platform): string {
  return pathFor(platform).resolve(expandUser(file));
}

/** Python's non-strict `Path.resolve()`: symlinks resolved as far as the path exists. */
export function resolveReal(file: string): string {
  let head = path.resolve(file);
  const tail: string[] = [];
  for (;;) {
    try {
      return path.join(realpathSync.native(head), ...tail);
    } catch {
      const parent = path.dirname(head);
      if (parent === head) return path.resolve(file);
      tail.unshift(path.basename(head));
      head = parent;
    }
  }
}

/** True when `candidate` is `root` or below it. Both must be absolute in the same flavour. */
export function isInside({
  root,
  candidate,
  p = path,
}: {
  root: string;
  candidate: string;
  p?: PlatformPath;
}): boolean {
  const relative = p.relative(root, candidate);
  if (relative === '') return true;
  return relative !== '..' && !relative.startsWith(`..${p.sep}`) && !p.isAbsolute(relative);
}

/** Python's `Path.suffix`: `''` for `name.` and for dotfiles. */
export function suffix(file: string): string {
  const ext = path.extname(file);
  return ext === '.' ? '' : ext;
}
