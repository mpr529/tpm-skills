#!/usr/bin/env node
// Assemble a Workiva-branded motion highlights reel from a manifest of local clips.
//
// Node built-ins only. The agent writes `manifest.json`; this script validates it, probes the
// clips with ffprobe, prepares audio and stills with FFmpeg, writes a HyperFrames composition
// (HTML + GSAP, drawn in code), optionally synthesizes a music bed in Node, and renders the reel
// with the pinned `hyperframes` package through npx.
//
//     node assemble.ts --manifest PATH [--dry-run|--validate-only|--check|--install [--dry-run]|--list-clips DIR]
//
// Exit codes: 0 success, 1 internal error, 2 toolchain unusable, 3 invalid manifest,
// 4 render failure.
import { spawnSync } from 'node:child_process'; // hygiene-ignore: runs the local FFmpeg and Node, and the pinned HyperFrames through npx (SKILL.md Step 1)
import {
  accessSync,
  constants,
  copyFileSync,
  existsSync,
  linkSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { homedir, constants as osConstants, tmpdir } from 'node:os';
import path from 'node:path';

import {
  SetupError,
  depsArgv,
  displayCommand,
  installDeps,
  pinsSummary,
  redactUrls,
  resolveNpm,
  spawnNpm,
  type NpmRunner,
} from './setup.ts';

type PlatformPath = typeof path.posix;

export const VERSION = '2.0.0';
export const GENERATED_BY = `tpm-highlights-video ${VERSION}`;
export const SCHEMA_VERSION = 2;

export const EXIT_OK = 0;
export const EXIT_INTERNAL = 1;
export const EXIT_TOOLCHAIN = 2;
export const EXIT_MANIFEST = 3;
export const EXIT_RENDER = 4;

export const HYPERFRAMES_VERSION = '0.10.35';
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
const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_HOUR = 3600;
const MS_PER_SECOND = 1000;
export const BEAT_SECONDS = SECONDS_PER_MINUTE / BPM;
const TIME_DECIMALS = 3;
const SNAPSHOT_DECIMALS = 2;
const VOLUME_DECIMALS = 3;
const ERROR_TAIL_LINES = 3;
const BUILD_LOG_TAIL_LINES = 16;
const MAX_LISTED_MESSAGES = 20;
const MAX_LOG_CHARS = 2000;
const WARNING_PREFIX = 'WARNING: ';
const WARNING_PREFIX_LEN = WARNING_PREFIX.length;
const ROUND_HALF_UP = 0.5;
const BEAT_EPSILON = 1e-9;
const DURATION_TOLERANCE_SECONDS = 0.25;
const LOUDNESS_TOLERANCE_LU = 3;
const TRIM_TOLERANCE_SECONDS = 0.05;
const FADE_DIVISOR = 4;
const STILL_FRACTION = 0.4;
const FLOAT_MIN_EXPONENT = -1074;
const FLOAT_EXPONENT_BIAS = 1075;
const GENERAL_PRECISION = 6;
const GENERAL_MIN_EXPONENT = -4;
const GREGORIAN_LEAP_CYCLE = 4;
const GREGORIAN_CENTURY = 100;
const GREGORIAN_LEAP_CENTURY = 400;
const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const FEBRUARY = 2;
const LEAP_FEBRUARY_DAYS = 29;
const WEIGHT_REGULAR = 400;
const WEIGHT_SEMIBOLD = 600;
const WEIGHT_HEAVY = 900;
const PLAN_KIND_WIDTH = 8;
const PLAN_START_WIDTH = 7;
const PLAN_DURATION_WIDTH = 8;
const DOCTOR_NAME_WIDTH = 8;
const MAX_BUFFER_BYTES = 1024 * 1024 * 1024;
const DECIBEL_BASE = 10;
const DB_PER_DECADE = 20;
const FALLBACK_SCORE_VOLUME = 0.6;
const MIN_SCORE_VOLUME = 0.05;
const TICK_OFFSET = 0.25;
const TITLE_CHIME_OFFSET = 0.95;
const END_THUD_OFFSET = 0.9;
const END_CHIME_OFFSET = 1.6;
const POSTER_DRAFT_CRF = '23';
const POSTER_DELIVERY_CRF = '16';
const TITLE_SNAP_MIN = 0.5;
const TITLE_SNAP_BACKOFF = 0.8;
const SECTION_SNAP_MIN = 0.3;
const SECTION_SNAP_BACKOFF = 0.5;
const CLIP_SNAP_MIN = 0.5;
const CLIP_SNAP_BACKOFF = 0.5;
const CLIP_SNAP_LOWER_THIRD_DELAY = 1.5;
const END_SNAP_BACKOFF = 0.9;
const END_SNAP_MAX = 2.8;
const DEFAULT_TITLE_SECONDS = 5.0;
const DEFAULT_SECTION_SECONDS = 2.5;
const DEFAULT_LOWER_THIRD_IN = 0.6;
const DEFAULT_LOWER_THIRD_OUT = 5.0;
const DEFAULT_LOWER_THIRD_FADE = 0.3;
const DEFAULT_TRANSITION_SECONDS = 0.6;
const DEFAULT_END_SLATE_SECONDS = 5.0;
const DEFAULT_TARGET_I = -16.0;
const DEFAULT_TARGET_TP = -1.5;
const DEFAULT_TARGET_LRA = 11.0;
const DEFAULT_FADE_SECONDS = 0.2;
const LOWER_THIRD_START_PAD = 0.1;
const LOWER_THIRD_END_PAD = 0.35;
const MIN_LOWER_THIRD_SECONDS = 0.8;
const WALL_WIDTH_PX = 1700;
const WALL_HEIGHT_PX = 560;
const WALL_GAP_PX = 22;
const WALL_COPY_HEIGHT_PX = 72;
const WALL_MAX_COLUMNS = 6;
const WALL_MAX_CARD_WIDTH_PX = 560;
const CARD_ASPECT_W = 16;
const CARD_ASPECT_H = 9;
const FIT_TITLE = { maxPx: 104, minPx: 56, heightPx: 360 } as const;
const FIT_SECTION_ABOUT = { maxPx: 76, minPx: 44, heightPx: 260 } as const;
const FIT_LOWER_THIRD_ABOUT = { maxPx: 42, minPx: 30, heightPx: 96 } as const;
const FIT_END_TITLE = { maxPx: 72, minPx: 44, heightPx: 170 } as const;
const MAX_PROGRESS_DOTS = 24;
const TITLE_SHAPE_GEOMETRY = [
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

function pathFor(platform: NodeJS.Platform): PlatformPath {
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

// --- Python-compatible text and number formatting ----------------------------------------------
// Manifest limits, error text, and argv numbers must match what the Python assembler produced:
// lengths count code points, whitespace is Python's `str.isspace()` set, and `:.Nf` rounds the
// exact binary value half-to-even (6.125 prints "6.12", where `toFixed` gives "6.13").

const LEADING_SPACE = /^[\t\n\v\f\r\x20\x85\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+/;
const TRAILING_SPACE =
  /[\t\n\v\f\r\x20\x85\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+$/;
const SPACE_RUN = /[\t\n\v\f\r\x20\x85\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+/;
const LINE_BREAK = /\r\n|[\n\v\f\r\x85\u2028\u2029]/;

export function strip(text: string): string {
  return text.replace(LEADING_SPACE, '').replace(TRAILING_SPACE, '');
}

/** Python's `str.split()` with no separator. */
export function words(text: string): string[] {
  return text.split(SPACE_RUN).filter(Boolean);
}

/** Python's `str.splitlines()`. */
export function splitLines({
  text,
  keepEnds = false,
}: {
  text: string;
  keepEnds?: boolean;
}): string[] {
  const lines: string[] = [];
  let rest = text;
  while (rest) {
    const match = rest.match(LINE_BREAK);
    if (!match || match.index === undefined) {
      lines.push(rest);
      break;
    }
    const end = match.index + match[0].length;
    lines.push(rest.slice(0, keepEnds ? end : match.index));
    rest = rest.slice(end);
  }
  return lines;
}

export function charCount(text: string): number {
  return Array.from(text).length;
}

const FLOAT_VIEW = new DataView(new ArrayBuffer(8));

/** `|x|` as `digits / 10**scale`, exactly. */
function exactDecimal(x: number): { digits: bigint; scale: number } {
  FLOAT_VIEW.setFloat64(0, Math.abs(x));
  const bits = FLOAT_VIEW.getBigUint64(0);
  const biased = Number((bits >> 52n) & 0x7ffn);
  let mantissa = bits & 0xfffffffffffffn;
  let exponent = FLOAT_MIN_EXPONENT;
  if (biased !== 0) {
    mantissa |= 1n << 52n;
    exponent = biased - FLOAT_EXPONENT_BIAS;
  }
  if (exponent >= 0) return { digits: mantissa << BigInt(exponent), scale: 0 };
  return { digits: mantissa * 5n ** BigInt(-exponent), scale: -exponent };
}

/** `round(|x| * 10**places)`, half to even, on the exact binary value. */
function scaledHalfEven(x: number, places: number): bigint {
  const { digits, scale } = exactDecimal(x);
  if (places >= scale) return digits * 10n ** BigInt(places - scale);
  const divisor = 10n ** BigInt(scale - places);
  const quotient = digits / divisor;
  const twice = (digits % divisor) * 2n;
  if (twice > divisor || (twice === divisor && quotient % 2n === 1n)) return quotient + 1n;
  return quotient;
}

function nonFinite(x: number): string {
  if (Number.isNaN(x)) return 'nan';
  return x > 0 ? 'inf' : '-inf';
}

function sign(x: number): string {
  return x < 0 || Object.is(x, -0) ? '-' : '';
}

/** Python's `f"{x:.{places}f}"`. */
export function fixed(x: number, places: number): string {
  if (!Number.isFinite(x)) return nonFinite(x);
  const digits = scaledHalfEven(x, places)
    .toString()
    .padStart(places + 1, '0');
  const body = places ? `${digits.slice(0, -places)}.${digits.slice(-places)}` : digits;
  return sign(x) + body;
}

/** Python's `round(x, places)` for a float. */
export function pyRound(x: number, places: number): number {
  return Number.isFinite(x) ? Number(fixed(x, places)) : x;
}

/** Python's `f"{x:g}"`: six significant digits, trailing zeros dropped. */
export function general(x: number): string {
  if (!Number.isFinite(x)) return nonFinite(x);
  if (x === 0) return `${sign(x)}0`;
  const precision = GENERAL_PRECISION;
  const { digits: exact, scale } = exactDecimal(x);
  let exponent = exact.toString().length - 1 - scale;
  let digits = scaledHalfEven(x, precision - 1 - exponent);
  if (digits.toString().length > precision) {
    exponent += 1;
    digits = scaledHalfEven(x, precision - 1 - exponent);
  }
  const text = digits.toString();
  if (exponent >= GENERAL_MIN_EXPONENT && exponent < precision) {
    const places = precision - 1 - exponent;
    const padded = text.padStart(places + 1, '0');
    const body = places > 0 ? `${padded.slice(0, -places)}.${padded.slice(-places)}` : padded;
    return sign(x) + (body.includes('.') ? body.replace(/\.?0+$/, '') : body);
  }
  const mantissa = `${text[0]}.${text.slice(1)}`.replace(/\.?0+$/, '');
  const power = `${exponent < 0 ? '-' : '+'}${String(Math.abs(exponent)).padStart(2, '0')}`;
  return `${sign(x)}${mantissa}e${power}`;
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

const PY_FLOAT = /^[+-]?(?:(?:\d(?:_?\d)*)?\.\d(?:_?\d)*|\d(?:_?\d)*\.?)(?:[eE][+-]?\d(?:_?\d)*)?$/;
const PY_SPECIAL_FLOAT = /^([+-]?)(inf|infinity|nan)$/i;

/** Python's `float(text)`, or `null` where it raises `ValueError`. */
export function parseFloatStrict(text: string): number | null {
  const value = strip(text);
  const special = value.match(PY_SPECIAL_FLOAT);
  if (special) {
    if (special[2]?.toLowerCase() === 'nan') return Number.NaN;
    return special[1] === '-' ? -Infinity : Infinity;
  }
  if (!PY_FLOAT.test(value)) return null;
  return Number(value.replaceAll('_', ''));
}

/** Python's `str(value)` for values that came out of JSON. */
function pyStr(value: unknown): string {
  if (value === null || value === undefined) return 'None';
  if (value === true) return 'True';
  if (value === false) return 'False';
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return String(value);
  return JSON.stringify(value);
}

/** Python's `repr(text)` for a string. */
function pyRepr(text: string): string {
  const escaped = text.replaceAll('\\', '\\\\');
  if (text.includes("'") && !text.includes('"')) return `"${escaped}"`;
  return `'${escaped.replaceAll("'", "\\'")}'`;
}

/** Python's truthiness for values that came out of JSON. */
function truthy(value: unknown): boolean {
  if (Array.isArray(value)) return value.length > 0;
  if (isObject(value)) return Object.keys(value).length > 0;
  return Boolean(value);
}

export type JsonObject = Record<string, unknown>;

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Read a UTF-8 text file the way Python's `read_text` does: CRLF and CR become LF. */
export function readText(file: string): string {
  return readFileSync(file, 'utf8').replace(/\r\n?/g, '\n');
}

/** `argv` as a shell line for a message or log, with any registry token masked. */
export function quoteArgv(argv: readonly string[]): string {
  return displayCommand(argv);
}

function lastLines(text: string, count: number): string[] {
  return splitLines({ text: strip(text) }).slice(-count);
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

function registryHint(stderrTail: string): string {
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

function runQuiet({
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

// --- Manifest --------------------------------------------------------------------------------

export interface Timing {
  title_seconds: number;
  section_seconds: number;
  lower_third_in: number;
  lower_third_out: number;
  lower_third_fade: number;
  transition_seconds: number;
  end_slate_seconds: number;
}

export function defaultTiming(): Timing {
  return {
    title_seconds: DEFAULT_TITLE_SECONDS,
    section_seconds: DEFAULT_SECTION_SECONDS,
    lower_third_in: DEFAULT_LOWER_THIRD_IN,
    lower_third_out: DEFAULT_LOWER_THIRD_OUT,
    lower_third_fade: DEFAULT_LOWER_THIRD_FADE,
    transition_seconds: DEFAULT_TRANSITION_SECONDS,
    end_slate_seconds: DEFAULT_END_SLATE_SECONDS,
  };
}

export const SCHEMA_1_TIMING_DEFAULTS: Readonly<Timing> = {
  title_seconds: 4.0,
  section_seconds: 2.2,
  lower_third_in: 0.3,
  lower_third_out: 3.5,
  lower_third_fade: 0.25,
  transition_seconds: 0.4,
  end_slate_seconds: 2.0,
};

export interface AudioSettings {
  target_i: number;
  target_tp: number;
  target_lra: number;
  fade_seconds: number;
}

export function defaultAudio(): AudioSettings {
  return {
    target_i: DEFAULT_TARGET_I,
    target_tp: DEFAULT_TARGET_TP,
    target_lra: DEFAULT_TARGET_LRA,
    fade_seconds: DEFAULT_FADE_SECONDS,
  };
}

export interface Clip {
  file: string;
  createdBy: string;
  about: string;
  trimIn: number | null;
  trimOut: number | null;
  pill: string;
}

/** Title-card pill text: the `pill` field, else an `about` line short enough to fit. */
export function pillLabel(clip: Clip): string {
  return clip.pill || clip.about;
}

export function clipToDict(clip: Clip): JsonObject {
  const out: JsonObject = { file: clip.file, created_by: clip.createdBy, about: clip.about };
  if (clip.pill) out['pill'] = clip.pill;
  if (clip.trimIn !== null) out['in'] = clip.trimIn;
  if (clip.trimOut !== null) out['out'] = clip.trimOut;
  return out;
}

export interface ClipInfo {
  duration: number;
  hasAudio: boolean;
  width: number;
  height: number;
}

export interface Manifest {
  title: string;
  date: string;
  clips: Clip[];
  slug: string;
  schemaVersion: number;
  timing: Timing;
  audio: AudioSettings;
  titleCard: boolean;
  lowerThirds: boolean;
  sectionCards: boolean;
  theme: Theme;
  music: boolean;
  clipInfos: ClipInfo[];
}

export function manifestToDict(manifest: Manifest): JsonObject {
  return {
    schema_version: SCHEMA_VERSION,
    title: manifest.title,
    date: manifest.date,
    slug: manifest.slug,
    generated_by: GENERATED_BY,
    theme: manifest.theme,
    music: manifest.music,
    title_card: manifest.titleCard,
    lower_thirds: manifest.lowerThirds,
    section_cards: manifest.sectionCards,
    clips: manifest.clips.map(clipToDict),
    timing: { ...manifest.timing },
    audio: { ...manifest.audio },
  };
}

/** `[mediaStart, duration]` of the part of the recording that plays. */
export function clipSpan(clip: Clip, info: ClipInfo): [number, number] {
  const start = clip.trimIn || 0.0;
  const end = clip.trimOut ?? info.duration;
  return [start, Math.max(0.0, Math.min(end, info.duration) - start)];
}

/**
 * On-screen window for a lower third, matching `lowerThirdWindow` in reel.js. Returns `null`
 * when the clip is too short for a readable callout.
 */
export function lowerThirdWindow(playing: number, timing: Timing): [number, number] | null {
  const start = Math.max(
    timing.lower_third_in,
    timing.transition_seconds / 2 + LOWER_THIRD_START_PAD
  );
  const latest = playing - timing.transition_seconds / 2 - LOWER_THIRD_END_PAD;
  const end = Math.min(timing.lower_third_out, latest);
  if (end - start < MIN_LOWER_THIRD_SECONDS) return null;
  return [start, end];
}

function parseSchemaVersion(raw: JsonObject, errors: string[]): number {
  const value = 'schema_version' in raw ? raw['schema_version'] : SCHEMA_VERSION;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) {
    errors.push('schema_version must be a positive integer');
    return SCHEMA_VERSION;
  }
  if (value > SCHEMA_VERSION) {
    errors.push(
      `schema_version ${value} is newer than this assembler ` +
        `(${SCHEMA_VERSION}) — upgrade tpm-highlights-video`
    );
  }
  return value;
}

/** JSON safe to drop into an inline <script>. */
export function scriptJson(value: unknown): string {
  return JSON.stringify(value)
    .replaceAll('</', '<\\/')
    .replaceAll('\u2028', '\\u2028')
    .replaceAll('\u2029', '\\u2029');
}

export function slugify(text: string): string {
  let slug = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  slug = (slug || 'highlights').slice(0, MAX_SLUG_CHARS).replace(/-+$/, '');
  return slug || 'highlights';
}

export function loadManifest(file: string): JsonObject {
  if (!isFile(file)) throw new ManifestError(`tpm-highlights-video: manifest not found: ${file}`);
  let raw: unknown;
  try {
    raw = JSON.parse(readText(file));
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new ManifestError(`tpm-highlights-video: could not read ${file}: ${reason}`);
  }
  if (!isObject(raw)) {
    throw new ManifestError(`tpm-highlights-video: ${file} must contain a JSON object`);
  }
  return raw;
}

/** Python's `float(value)`, or `null` where it raises. Booleans count as 1 and 0. */
function toFloat(value: unknown): number | null {
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'number') return value;
  if (typeof value === 'string') return parseFloatStrict(value);
  return null;
}

function asFloat(value: unknown, fallback: number): number {
  if (typeof value === 'boolean') return fallback;
  const result = toFloat(value);
  return result !== null && Number.isFinite(result) ? result : fallback;
}

function clean(value: unknown): string {
  return typeof value === 'string' ? strip(value) : '';
}

function asBool(
  value: unknown,
  { fallback, field, errors }: { fallback: boolean; field: string; errors: string[] }
): boolean {
  if (value === null || value === undefined) return fallback;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const lowered = strip(value).toLowerCase();
    if (['true', 'yes', '1', 'on'].includes(lowered)) return true;
    if (['false', 'no', '0', 'off'].includes(lowered)) return false;
  }
  errors.push(`${field} must be true or false`);
  return fallback;
}

const TIMING_KEYS = Object.keys(defaultTiming()) as (keyof Timing)[];
const AUDIO_KEYS = Object.keys(defaultAudio()) as (keyof AudioSettings)[];

function parseTiming({
  raw,
  errors,
  base,
}: {
  raw: unknown;
  errors: string[];
  base: Readonly<Timing> | null;
}): Timing {
  const timing: Timing = base ? { ...base } : defaultTiming();
  if (raw === null || raw === undefined) return timing;
  if (!isObject(raw)) {
    errors.push('timing must be an object');
    return timing;
  }
  for (const key of TIMING_KEYS) {
    if (key in raw) {
      const value = asFloat(raw[key], -1.0);
      if (value <= 0) errors.push(`timing.${key} must be a positive number`);
      else timing[key] = value;
    }
  }
  if (timing.lower_third_out <= timing.lower_third_in) {
    errors.push('timing.lower_third_out must be greater than timing.lower_third_in');
  }
  const fadeWindow = timing.lower_third_out - timing.lower_third_in;
  if (timing.lower_third_fade > fadeWindow / 2) {
    errors.push(
      'timing.lower_third_fade must fit twice inside ' +
        'timing.lower_third_out - timing.lower_third_in'
    );
  }
  return timing;
}

function parseAudio(raw: unknown, errors: string[]): AudioSettings {
  const audio = defaultAudio();
  if (raw === null || raw === undefined) return audio;
  if (!isObject(raw)) {
    errors.push('audio must be an object');
    return audio;
  }
  for (const key of AUDIO_KEYS) {
    if (key in raw) {
      const value = toFloat(raw[key]);
      if (value === null) {
        errors.push(`audio.${key} must be a number`);
        continue;
      }
      if (!Number.isFinite(value)) {
        errors.push(`audio.${key} must be a finite number`);
        continue;
      }
      audio[key] = value;
    }
  }
  if (audio.fade_seconds <= 0) errors.push('audio.fade_seconds must be a positive number');
  if (audio.target_lra <= 0) errors.push('audio.target_lra must be a positive number');
  return audio;
}

function parseTrim({
  entry,
  label,
  errors,
}: {
  entry: JsonObject;
  label: string;
  errors: string[];
}): [number | null, number | null] {
  const trims: { in: number | null; out: number | null } = { in: null, out: null };
  for (const key of ['in', 'out'] as const) {
    if (entry[key] === null || entry[key] === undefined) continue;
    const value = asFloat(entry[key], -1.0);
    if (value < 0) errors.push(`${label}: ${key} must be a number of seconds, 0 or more`);
    else trims[key] = value;
  }
  if (trims.in !== null && trims.out !== null && trims.out <= trims.in) {
    errors.push(`${label}: out must be greater than in`);
  }
  return [trims.in, trims.out];
}

export type Probe = (file: string) => ClipInfo;

function validateClips({
  rawClips,
  errors,
  baseDir,
  probe,
}: {
  rawClips: unknown;
  errors: string[];
  baseDir: string | null;
  probe: Probe | null;
}): [Clip[], ClipInfo[]] {
  const clips: Clip[] = [];
  const infos: ClipInfo[] = [];
  if (!Array.isArray(rawClips) || !rawClips.length) {
    errors.push('at least one clip is required');
    return [clips, infos];
  }

  for (const [position, entry] of rawClips.entries()) {
    const label = `clip ${position + 1}`;
    if (!isObject(entry)) {
      errors.push(`${label}: each clip must be an object`);
      continue;
    }

    const rawFile = clean(entry['file']);
    const createdBy = clean(entry['created_by']);
    const about = clean(entry['about']);
    const [trimIn, trimOut] = parseTrim({ entry, label, errors });

    if (!createdBy) {
      errors.push(`${label}: created_by is required (who made this clip?)`);
    } else if (charCount(createdBy) > MAX_CREATED_BY_CHARS) {
      errors.push(`${label}: created_by must be ${MAX_CREATED_BY_CHARS} characters or fewer`);
    }
    if (!about) {
      errors.push(`${label}: about is required (what is this clip about?)`);
    } else if (charCount(about) > MAX_ABOUT_CHARS) {
      errors.push(`${label}: about must be ${MAX_ABOUT_CHARS} characters or fewer`);
    }
    const pill = words(clean(entry['pill'])).join(' ');
    const aboutChars = charCount(about);
    if (charCount(pill) > PILL_MAX_CHARS) {
      errors.push(
        `${label}: pill is ${charCount(pill)} characters; the title-card pill holds ${PILL_MAX_CHARS} ` +
          '(ask for a shorter label)'
      );
    } else if (!pill && PILL_MAX_CHARS < aboutChars && aboutChars <= MAX_ABOUT_CHARS) {
      errors.push(
        `${label}: about is ${aboutChars} characters, too long for its title-card pill — ` +
          `ask for a pill label of ${PILL_MAX_CHARS} characters or fewer`
      );
    }

    if (!rawFile) {
      errors.push(`${label}: file is required (path to the recording)`);
      continue;
    }

    let file = expandUser(rawFile);
    if (baseDir !== null) {
      const root = resolveReal(baseDir);
      file = resolveReal(path.isAbsolute(file) ? file : path.join(root, file));
      if (!isInside({ root, candidate: file })) {
        errors.push(`${label}: file must stay inside the manifest directory (${file})`);
        continue;
      }
    } else if (!path.isAbsolute(file)) {
      file = resolveReal(file);
    }
    const stat = statSync(file, { throwIfNoEntry: false });
    if (!stat) {
      errors.push(`${label}: file not found: ${file}`);
      continue;
    }
    if (!stat.isFile()) {
      errors.push(`${label}: not a file: ${file}`);
      continue;
    }
    const ext = suffix(file);
    if (!CLIP_EXTENSIONS.has(ext.toLowerCase())) {
      errors.push(
        `${label}: unsupported file type ${ext || '(none)'} — ` +
          `use one of ${[...CLIP_EXTENSIONS].sort().join(', ')}`
      );
      continue;
    }

    const clip: Clip = { file, createdBy, about, trimIn, trimOut, pill };
    if (probe !== null) {
      let info: ClipInfo;
      try {
        info = probe(file);
      } catch (error) {
        if (!(error instanceof AssembleError)) throw error;
        errors.push(`${label}: ${error.message}`);
        continue;
      }
      if (trimIn !== null && trimIn >= info.duration) {
        errors.push(
          `${label}: in (${general(trimIn)}s) is past the end of the recording (${general(info.duration)}s)`
        );
        continue;
      }
      if (trimOut !== null && trimOut > info.duration + TRIM_TOLERANCE_SECONDS) {
        errors.push(
          `${label}: out (${general(trimOut)}s) is past the end of the recording (${general(info.duration)}s)`
        );
        continue;
      }
      const [, playing] = clipSpan(clip, info);
      if (playing < MIN_CLIP_SECONDS) {
        errors.push(
          `${label}: duration ${general(playing)}s is too short (minimum ${fixed(MIN_CLIP_SECONDS, 1)}s)`
        );
        continue;
      }
      infos.push(info);
    }

    clips.push(clip);
  }
  if (clips.length > MAX_WALL_CARDS) {
    errors.push(
      `at most ${MAX_WALL_CARDS} clips — the title pills and the end slate show each one`
    );
  }
  return [clips, infos];
}

const STRPTIME_DATE = /^(\d{4})-(1[0-2]|0[1-9]|[1-9])-(3[01]|[12]\d|0[1-9]|[1-9]| [1-9])$/;

/** `[year, month, day]` when `text` passes Python's `strptime(text, "%Y-%m-%d")`. */
function parseDate(text: string): [number, number, number] | null {
  const match = text.match(STRPTIME_DATE);
  if (!match) return null;
  const [, yearText, monthText, dayText] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(strip(dayText ?? ''));
  const leap =
    (year % GREGORIAN_LEAP_CYCLE === 0 && year % GREGORIAN_CENTURY !== 0) ||
    year % GREGORIAN_LEAP_CENTURY === 0;
  const days = month === FEBRUARY && leap ? LEAP_FEBRUARY_DAYS : (DAYS_IN_MONTH[month - 1] ?? 0);
  if (year < 1 || day > days) return null;
  return [year, month, day];
}

export interface ValidateOptions {
  probe?: Probe | null;
  baseDir?: string | null;
}

/**
 * The manifest and every problem with it, found in a single pass.
 *
 * Accepts schema 1 (the FFmpeg-era reel) and upgrades it in memory: theme defaults to light,
 * music to off, and omitted timing keeps the v1 card lengths.
 */
export function validateManifest(
  raw: JsonObject,
  { probe = null, baseDir = null }: ValidateOptions = {}
): { manifest: Manifest; errors: string[] } {
  const errors: string[] = [];

  const schemaVersion = parseSchemaVersion(raw, errors);

  const title = clean(raw['title']);
  if (!title) errors.push('title is required');
  else if (charCount(title) > MAX_TITLE_CHARS) {
    errors.push(`title must be ${MAX_TITLE_CHARS} characters or fewer`);
  }

  const date = clean(raw['date']);
  if (!date) errors.push('date is required (YYYY-MM-DD)');
  else if (parseDate(date) === null) errors.push('date must be YYYY-MM-DD');

  const timing = parseTiming({
    raw: raw['timing'],
    errors,
    base: schemaVersion === 1 ? SCHEMA_1_TIMING_DEFAULTS : null,
  });
  const audio = parseAudio(raw['audio'], errors);
  const lowerThirds = asBool(raw['lower_thirds'], {
    fallback: true,
    field: 'lower_thirds',
    errors,
  });
  const sectionCards = asBool(raw['section_cards'], {
    fallback: true,
    field: 'section_cards',
    errors,
  });
  const music = asBool(raw['music'], { fallback: false, field: 'music', errors });

  const rawTheme = 'theme' in raw ? raw['theme'] : 'light';
  let theme: Theme = 'light';
  const lowered = typeof rawTheme === 'string' ? strip(rawTheme).toLowerCase() : '';
  if (lowered === 'light' || lowered === 'dark') theme = lowered;
  else errors.push(`theme must be one of ${THEMES.join(', ')}`);

  const [clips, infos] = validateClips({ rawClips: raw['clips'], errors, baseDir, probe });
  const pairs = clips.slice(0, infos.length).map((clip, i) => [clip, infos[i]] as const);

  const segmentSeconds = [timing.end_slate_seconds, timing.title_seconds];
  if (sectionCards) segmentSeconds.push(timing.section_seconds);
  for (const [clip, info] of pairs) if (info) segmentSeconds.push(clipSpan(clip, info)[1]);
  const shortest = Math.min(...segmentSeconds);
  if (timing.transition_seconds >= shortest) {
    errors.push(
      `timing.transition_seconds must be < ${fixed(shortest, 1)} ` +
        '(the shortest segment it has to wipe across)'
    );
  }
  if (lowerThirds) {
    for (const [position, [clip, info]] of pairs.entries()) {
      if (!info) continue;
      const playing = clipSpan(clip, info)[1];
      if (lowerThirdWindow(playing, timing) === null) {
        errors.push(
          `clip ${position + 1}: ${general(playing)}s is too short for the lower third ` +
            '(lengthen the clip or turn lower_thirds off)'
        );
      }
    }
  }

  const slug = slugify(clean(raw['slug']) || title);

  const manifest: Manifest = {
    title,
    date,
    clips,
    slug,
    schemaVersion,
    timing,
    audio,
    titleCard: true,
    lowerThirds,
    sectionCards,
    theme,
    music,
    clipInfos: infos,
  };
  return { manifest, errors };
}

export function resolveOutputDir(outputDir: string | null): string {
  return absolute(outputDir || path.join(homedir(), 'Desktop'));
}

/** Refuse to clobber an existing output file without `--force`. */
export function guardExistingOutput(
  outputDir: string,
  { force, outputName = DEFAULT_OUTPUT_NAME }: { force: boolean; outputName?: string }
): void {
  if (force) return;
  const output = path.join(outputDir, outputName);
  if (existsSync(output)) {
    throw new ManifestError(
      `tpm-highlights-video: ${output} already exists.\n\n` +
        '  Re-run with --force to replace it, or pass a different --output-dir.'
    );
  }
}

// --- Plan ------------------------------------------------------------------------------------

export type SegmentKind = 'title' | 'section' | 'clip' | 'end';

export interface Segment {
  kind: SegmentKind;
  start: number;
  duration: number;
  clipIndex: number | null;
  clip: Clip | null;
  info: ClipInfo | null;
  mediaStart: number;
}

/** A section card or clip segment: one that belongs to a recording. */
export type ClipSegment = Segment & { clipIndex: number; clip: Clip };

export function isClipSegment(segment: Segment): segment is ClipSegment {
  return segment.clip !== null && segment.clipIndex !== null;
}

export function parseProbePayload(payload: string): ClipInfo {
  let data: unknown;
  try {
    data = JSON.parse(payload);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new RenderError(`ffprobe returned unreadable JSON: ${reason}`);
  }
  const top = isObject(data) ? data : {};
  const rawStreams = top['streams'];
  const streams = (Array.isArray(rawStreams) ? rawStreams : []).filter(isObject);
  const video = streams.find((stream) => stream['codec_type'] === 'video');
  const hasAudio = streams.some((stream) => stream['codec_type'] === 'audio');
  if (video === undefined) throw new RenderError('ffprobe found no video stream');

  const format = top['format'];
  let duration = asFloat(isObject(format) ? format['duration'] : undefined, 0.0);
  if (duration <= 0) duration = asFloat(video['duration'], 0.0);
  if (duration <= 0) {
    for (const stream of streams) {
      duration = asFloat(stream['duration'], 0.0);
      if (duration > 0) break;
    }
  }
  if (duration <= 0) throw new RenderError('ffprobe reported no duration');

  const width = Math.trunc(asFloat(video['width'], 0.0));
  const height = Math.trunc(asFloat(video['height'], 0.0));
  if (width <= 0 || height <= 0) throw new RenderError('ffprobe reported no video dimensions');

  return { duration, hasAudio, width, height };
}

export function probeClip({
  tools,
  clip,
  runner = spawnRunner,
}: {
  tools: Pick<MediaTools, 'ffprobe'>;
  clip: string;
  runner?: Runner;
}): ClipInfo {
  const argv = [
    tools.ffprobe,
    '-hide_banner',
    '-loglevel',
    'error',
    '-show_streams',
    '-show_format',
    '-of',
    'json',
    clip,
  ];
  const proc = runner(argv);
  if (proc.status !== 0) {
    const tail = lastLines(proc.stderr, ERROR_TAIL_LINES).join(' ');
    throw new RenderError(`ffprobe failed for ${clip}: ${tail || 'no output'}`);
  }
  return parseProbePayload(proc.stdout);
}

/** Round a card length up to a whole number of beats. */
export function snapToBeat(seconds: number): number {
  return Math.ceil(seconds / BEAT_SECONDS - BEAT_EPSILON) * BEAT_SECONDS;
}

/**
 * Back-to-back segments with absolute start times. Cuts are hidden under a brand-colour wipe
 * instead of overlapping crossfades, so the reel is exactly as long as its segments added
 * together.
 */
export function buildSegmentPlan(manifest: Manifest, infos: readonly ClipInfo[]): Segment[] {
  if (infos.length !== manifest.clips.length) {
    throw new AssembleError(
      `tpm-highlights-video: internal error — ${manifest.clips.length} clips but ` +
        `${infos.length} probe results. Please report this.`
    );
  }
  const timing = manifest.timing;
  const card = (seconds: number): number => (manifest.music ? snapToBeat(seconds) : seconds);

  type Piece = [SegmentKind, number, number | null, Clip | null, ClipInfo | null, number];
  const pieces: Piece[] = [['title', card(timing.title_seconds), null, null, null, 0.0]];
  manifest.clips.forEach((clip, index) => {
    const info = infos[index];
    if (!info) return;
    if (manifest.sectionCards) {
      pieces.push(['section', card(timing.section_seconds), index, clip, info, 0.0]);
    }
    const [mediaStart, playing] = clipSpan(clip, info);
    pieces.push(['clip', playing, index, clip, info, mediaStart]);
  });
  pieces.push(['end', card(timing.end_slate_seconds), null, null, null, 0.0]);

  const segments: Segment[] = [];
  let running = 0.0;
  for (const [kind, duration, clipIndex, clip, info, mediaStart] of pieces) {
    segments.push({
      kind,
      start: pyRound(running, TIME_DECIMALS),
      duration: pyRound(duration, TIME_DECIMALS),
      clipIndex,
      clip,
      info,
      mediaStart: pyRound(mediaStart, TIME_DECIMALS),
    });
    running += duration;
  }
  return segments;
}

export function totalDuration(plan: readonly Segment[]): number {
  const last = plan.at(-1);
  if (!last) return 0.0;
  return pyRound(last.start + last.duration, TIME_DECIMALS);
}

/** Nearest-second timestamp: `m:ss`, or `h:mm:ss` past one hour. */
export function formatTimestamp(seconds: number): string {
  const safe = !Number.isFinite(seconds) || seconds < 0 ? 0.0 : seconds;
  const whole = Math.trunc(safe + ROUND_HALF_UP);
  const hours = Math.floor(whole / SECONDS_PER_HOUR);
  const rem = whole % SECONDS_PER_HOUR;
  const minutes = Math.floor(rem / SECONDS_PER_MINUTE);
  const secondsPart = rem % SECONDS_PER_MINUTE;
  if (hours) return `${hours}:${pad2(minutes)}:${pad2(secondsPart)}`;
  return `${minutes}:${pad2(secondsPart)}`;
}

/** Plain-text rundown a TPM can paste into Slack. One chapter per clip. */
export function chapterSummary(manifest: Manifest, plan: readonly Segment[]): string {
  const lines = [`${manifest.title} — ${formatTimestamp(totalDuration(plan))}`];
  const seen = new Set<number | null>();
  for (const segment of plan) {
    const stamp = formatTimestamp(segment.start);
    if (segment.kind === 'title') {
      lines.push(`${stamp}  Title`);
    } else if ((segment.kind === 'section' || segment.kind === 'clip') && segment.clip !== null) {
      if (seen.has(segment.clipIndex)) continue;
      seen.add(segment.clipIndex);
      lines.push(`${stamp}  ${segment.clip.about} — ${segment.clip.createdBy}`);
    } else if (segment.kind === 'end') {
      lines.push(`${stamp}  End`);
    }
  }
  return `${lines.join('\n')}\n`;
}

// --- Composition -----------------------------------------------------------------------------

export interface SectionColour {
  name?: string;
  fill: string;
  text: string;
}

export interface Tokens {
  themes: Record<Theme, Record<string, string>>;
  sections: SectionColour[];
}

function isTokens(value: unknown): value is Tokens {
  if (!isObject(value) || !isObject(value['themes']) || !Array.isArray(value['sections'])) {
    return false;
  }
  const themes = value['themes'];
  return (
    THEMES.every((theme) => {
      const tokens = themes[theme];
      return isObject(tokens) && Object.values(tokens).every((token) => typeof token === 'string');
    }) &&
    value['sections'].every(
      (section) =>
        isObject(section) &&
        typeof section['fill'] === 'string' &&
        typeof section['text'] === 'string' &&
        (section['name'] === undefined || typeof section['name'] === 'string')
    )
  );
}

export function loadTokens(file: string = path.join(BRAND_DIR, 'tokens.json')): Tokens {
  const parsed: unknown = JSON.parse(readText(file));
  if (!isTokens(parsed))
    throw new AssembleError(`tpm-highlights-video: ${file} is not a valid brand tokens file`);
  return parsed;
}

/** Primary brand colours in rotation, each with the toolkit's text colour for it. */
export function sectionColour(tokens: Tokens, index: number): SectionColour {
  const colour = tokens.sections[index % tokens.sections.length];
  if (!colour) throw new AssembleError('tpm-highlights-video: brand/tokens.json has no sections');
  return colour;
}

function themeColours(tokens: Tokens, theme: Theme): Record<string, string> {
  const values = tokens.themes[theme];
  if (!isObject(values)) {
    throw new AssembleError(`tpm-highlights-video: brand/tokens.json has no ${theme} theme`);
  }
  return values;
}

/** Adelle Sans when its files are present, otherwise the bundled Source Sans 3. */
export function fontFaces(fontsDir: string = path.join(BRAND_DIR, 'fonts')): FontFace[] {
  if (ADELLE_FACES.every(([name]) => isFile(path.join(fontsDir, name)))) return [...ADELLE_FACES];
  return [...FALLBACK_FACES];
}

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/** `2026-09-10` → `September 10, 2026`. */
export function displayDate(date: string): string {
  const parsed = parseDate(date);
  if (parsed === null) return date;
  const [year, month, day] = parsed;
  return `${MONTHS[month - 1]} ${day}, ${year}`;
}

/**
 * `[columns, cardWidthPx]` for the end-slate recap wall. Picks the fewest columns whose rows
 * still fit the 560 px wall height, so a three-clip reel gets big cards and a twelve-clip reel
 * still fits.
 */
export function wallLayout(count: number): [number, number] {
  const width = WALL_WIDTH_PX;
  const height = WALL_HEIGHT_PX;
  const gap = WALL_GAP_PX;
  const copyH = WALL_COPY_HEIGHT_PX;
  const cards = Math.max(1, Math.min(count, MAX_WALL_CARDS));
  for (let columns = 1; columns <= WALL_MAX_COLUMNS; columns += 1) {
    const rows = Math.ceil(cards / columns);
    const cardW = (width - gap * (columns - 1)) / columns;
    const cardH = (cardW * CARD_ASPECT_H) / CARD_ASPECT_W + copyH;
    if (rows * cardH + gap * (rows - 1) <= height && cardW <= WALL_MAX_CARD_WIDTH_PX) {
      return [columns, Math.trunc(cardW)];
    }
  }
  const columns = WALL_MAX_COLUMNS;
  return [columns, Math.trunc((width - gap * (columns - 1)) / columns)];
}

export const WORDMARK_VIEWBOX = '0 0 97 24';

const HTML_ENTITIES: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#x27;',
};

/** Python's `html.escape(text, quote=True)`. */
export function escapeHtml(text: unknown): string {
  return pyStr(text).replace(/[&<>"']/g, (char) => HTML_ENTITIES[char] ?? char);
}

const e = escapeHtml;

/** Wrap each word in a span so GSAP can stagger them in. */
function wordSpans(text: string): string {
  return words(text)
    .map((word) => `<span class="word">${e(word)}</span>`)
    .join(' ');
}

function fit({
  maxPx,
  minPx,
  heightPx,
}: {
  maxPx: number;
  minPx: number;
  heightPx: number;
}): string {
  return `data-fit data-fit-max="${maxPx}" data-fit-min="${minPx}" data-fit-height="${heightPx}"`;
}

function timed(segment: Segment): string {
  return `data-start="${fixed(segment.start, TIME_DECIMALS)}" data-duration="${fixed(segment.duration, TIME_DECIMALS)}"`;
}

export function wordmarkPath(): string {
  const svg = readText(path.join(BRAND_DIR, 'workiva-wordmark.svg'));
  const match = svg.match(/\sd="([^"]+)"/);
  if (!match?.[1]) {
    throw new AssembleError('tpm-highlights-video: brand/workiva-wordmark.svg has no path');
  }
  return match[1];
}

function wordmark(cls: string): string {
  return (
    `<svg class="${cls}" viewBox="${WORDMARK_VIEWBOX}" aria-hidden="true">` +
    `<path pathLength="1" stroke-dasharray="1" d="${wordmarkPath()}"/></svg>`
  );
}

export function titleMarkup({
  manifest,
  segment,
  tokens,
}: {
  manifest: Manifest;
  segment: Segment;
  tokens: Tokens;
}): string {
  const shapes = TITLE_SHAPE_GEOMETRY.map(([top, width], index) => {
    const colour = sectionColour(tokens, index).fill;
    return `<span class="shape" style="top:${top}px;width:${width}px;background:${colour}"></span>`;
  });
  const pills = manifest.clips.slice(0, MAX_PILLS).map((clip, index) => {
    const colour = sectionColour(tokens, index);
    return (
      `<span class="pill"><span class="pill-num" style="background:${colour.fill};color:${colour.text}">` +
      `${pad2(index + 1)}</span>${e(pillLabel(clip))}</span>`
    );
  });
  const extra = manifest.clips.length - MAX_PILLS;
  if (extra > 0) pills.push(`<span class="pill">+${extra} more</span>`);
  return `
      <section id="s-title" class="clip scene" ${timed(segment)}>
        <div class="fill"></div>
        <div class="shapes">${shapes.join('')}</div>
        <div class="title-copy">
          ${wordmark('wordmark')}
          <span class="title-rule"></span>
          <h1 class="display title-text" ${fit(FIT_TITLE)}>${wordSpans(manifest.title)}</h1>
          <p class="title-date">${e(displayDate(manifest.date))}</p>
        </div>
        <div class="pills">${pills.join('')}</div>
      </section>`;
}

export function sectionMarkup({
  manifest,
  segment,
  tokens,
}: {
  manifest: Manifest;
  segment: ClipSegment;
  tokens: Tokens;
}): string {
  const index = segment.clipIndex;
  const total = manifest.clips.length;
  const colour = sectionColour(tokens, index);
  let dots = '';
  for (let i = 0; i < Math.min(total, MAX_PROGRESS_DOTS); i += 1) {
    dots += `<span class="dot${i === index ? ' is-current' : ''}"></span>`;
  }
  return `
      <section id="s-sec-${pad2(index + 1)}" class="clip scene" ${timed(segment)} style="color:${colour.text}">
        <span class="section-block" style="background:${colour.fill}"></span>
        <div class="section-copy">
          <p class="section-counter"><span class="section-num">${pad2(index + 1)}</span><span class="section-of">/ ${pad2(total)}</span></p>
          <h2 class="display section-about" ${fit(FIT_SECTION_ABOUT)}>${wordSpans(segment.clip.about)}</h2>
          <p class="section-by">Created by ${e(segment.clip.createdBy)}</p>
          <div class="dots">${dots}</div>
        </div>
      </section>`;
}

export interface ClipMarkupOptions {
  videoSrc: string;
  audioSrc: string | null;
  videoStart?: number | null;
}

export function clipMarkup({
  manifest,
  segment,
  tokens,
  videoSrc,
  audioSrc,
  videoStart = null,
}: { manifest: Manifest; segment: ClipSegment; tokens: Tokens } & ClipMarkupOptions): string {
  const start = videoStart ?? segment.mediaStart;
  const index = segment.clipIndex;
  const n = index + 1;
  const total = manifest.clips.length;
  const colour = sectionColour(tokens, index);
  let audio = '';
  if (audioSrc) {
    audio = `<audio id="a-${pad2(n)}" src="${e(audioSrc)}" ${timed(segment)} data-volume="1"></audio>`;
  }
  let lowerThird = '';
  if (manifest.lowerThirds) {
    lowerThird = `
          <div class="lt">
            <span class="lt-bar" style="background:${colour.fill}"></span>
            <div class="lt-body">
              <div class="lt-top">
                <h3 class="lt-about" ${fit(FIT_LOWER_THIRD_ABOUT)}>${e(segment.clip.about)}</h3>
                <p class="lt-counter">${pad2(n)} / ${pad2(total)}</p>
              </div>
              <p class="lt-by">Created by ${e(segment.clip.createdBy)}</p>
            </div>
          </div>`;
  }
  const progress: string[] = [];
  for (let i = 0; i < total; i += 1) {
    let fill = '';
    if (i < index) fill = '<span class="progress-fill"></span>';
    else if (i === index) fill = '<span class="progress-fill is-current"></span>';
    progress.push(`<span class="progress-seg">${fill}</span>`);
  }
  return `
      <section id="s-clip-${pad2(n)}" class="clip scene clip-bg" ${timed(segment)}><div class="fill"></div></section>
      <div class="vwrap" id="vw-${pad2(n)}">
        <video id="v-${pad2(n)}" src="${e(videoSrc)}" ${timed(segment)} data-media-start="${fixed(start, TIME_DECIMALS)}" muted playsinline></video>
      </div>
      ${audio}
      <section id="ov-${pad2(n)}" class="clip scene overlay" ${timed(segment)}>${lowerThird}
        <div class="progress">${progress.join('')}</div>
      </section>`;
}

export function endMarkup({
  manifest,
  segment,
  stills,
}: {
  manifest: Manifest;
  segment: Segment;
  stills: readonly string[];
}): string {
  const count = Math.min(manifest.clips.length, stills.length, MAX_WALL_CARDS);
  const cards = manifest.clips.slice(0, count).map((clip, index) => {
    const still = stills[index] ?? '';
    return (
      `<figure class="end-card"><img src="${e(still)}" alt="" />` +
      `<figcaption class="end-card-copy"><p class="end-card-about">${e(clip.about)}</p>` +
      `<p class="end-card-by">${e(clip.createdBy)}</p></figcaption></figure>`
    );
  });
  const [columns, cardW] = wallLayout(cards.length);
  return `
      <section id="s-end" class="clip scene" ${timed(segment)}>
        <div class="fill"></div>
        <div class="end-wall" style="grid-template-columns:repeat(${columns},${cardW}px);justify-content:center">${cards.join('')}</div>
        <div class="end-lockup">
          <div class="end-copy">
            <h2 class="display end-title" ${fit(FIT_END_TITLE)}>${wordSpans(manifest.title)}</h2>
            <p class="end-date">${e(displayDate(manifest.date))}</p>
          </div>
          ${wordmark('end-mark')}
        </div>
      </section>`;
}

function wipeColour({
  segment,
  tokens,
  accent,
}: {
  segment: Segment;
  tokens: Tokens;
  accent: string;
}): string {
  if ((segment.kind === 'section' || segment.kind === 'clip') && segment.clipIndex !== null) {
    return sectionColour(tokens, segment.clipIndex).fill;
  }
  return accent;
}

export interface ReelSegment {
  kind: SegmentKind;
  start: number;
  dur: number;
  wipe: string;
  dom: string;
  wrap?: string;
  overlay?: string;
}

export interface ReelPlan {
  id: 'reel';
  transition: number;
  accent: string;
  lowerThird: { in: number; out: number };
  segments: ReelSegment[];
}

/** The data `reel.js` builds the GSAP timeline from. */
export function reelPlan({
  manifest,
  plan,
  tokens,
}: {
  manifest: Manifest;
  plan: readonly Segment[];
  tokens: Tokens;
}): ReelPlan {
  const accent = themeColours(tokens, manifest.theme)['accent'] ?? '';
  const segments = plan.map((segment): ReelSegment => {
    const entry: ReelSegment = {
      kind: segment.kind,
      start: segment.start,
      dur: segment.duration,
      wipe: wipeColour({ segment, tokens, accent }),
      dom: 's-end',
    };
    const n = pad2((segment.clipIndex ?? 0) + 1);
    if (segment.kind === 'title') entry.dom = 's-title';
    else if (segment.kind === 'section') entry.dom = `s-sec-${n}`;
    else if (segment.kind === 'clip') {
      entry.dom = `s-clip-${n}`;
      entry.wrap = `vw-${n}`;
      entry.overlay = `ov-${n}`;
    }
    return entry;
  });
  return {
    id: 'reel',
    transition: manifest.timing.transition_seconds,
    accent,
    lowerThird: { in: manifest.timing.lower_third_in, out: manifest.timing.lower_third_out },
    segments,
  };
}

export function themeVars(tokens: Tokens, theme: Theme): string {
  return Object.entries(themeColours(tokens, theme))
    .map(([key, value]) => `        --${key.replaceAll('_', '-')}: ${value};`)
    .join('\n');
}

export function fontFaceCss(faces: readonly FontFace[]): string {
  return faces
    .map(
      ([name, weight]) =>
        `      @font-face { font-family: 'Brand Sans'; src: url('assets/fonts/${name}') format('woff2'); ` +
        `font-weight: ${weight}; font-style: normal; font-display: block; }`
    )
    .join('\n');
}

export interface ClipAssets {
  video: string;
  audio: string | null;
  still: string;
  videoStart?: number | null;
}

/**
 * Gain that puts the music's card sections at the reel's loudness target. Inside the score the bed
 * under clips is at least 18 dB below the cards: the pad drops about 18 dB and the drums, bass and
 * plucks stop. So one static gain keeps narration clear. Never boosts past unity.
 */
export function scoreVolume(cardLufs: number | null, targetI: number): number {
  if (cardLufs === null || !Number.isFinite(cardLufs)) return FALLBACK_SCORE_VOLUME;
  const gain = DECIBEL_BASE ** ((targetI - cardLufs) / DB_PER_DECADE);
  return pyRound(Math.max(MIN_SCORE_VOLUME, Math.min(1.0, gain)), VOLUME_DECIMALS);
}

export interface CompositionOptions {
  tokens: Tokens;
  faces: readonly FontFace[];
  score: string | null;
  scoreGain?: number;
}

export function compositionHtml({
  manifest,
  plan,
  assets,
  tokens,
  faces,
  score,
  scoreGain = 1.0,
}: {
  manifest: Manifest;
  plan: readonly Segment[];
  assets: readonly ClipAssets[];
} & CompositionOptions): string {
  let template = readText(path.join(COMPOSITION_SRC, 'index.template.html'));
  const stills = assets.map((asset) => asset.still);
  const scenes: string[] = [];
  for (const segment of plan) {
    if (segment.kind === 'title') {
      scenes.push(titleMarkup({ manifest, segment, tokens }));
    } else if (segment.kind === 'end') {
      scenes.push(endMarkup({ manifest, segment, stills }));
    } else if (!isClipSegment(segment)) {
      throw new AssembleError(`tpm-highlights-video: ${segment.kind} segment has no clip`);
    } else if (segment.kind === 'section') {
      scenes.push(sectionMarkup({ manifest, segment, tokens }));
    } else {
      const clipAssets = assets[segment.clipIndex];
      if (!clipAssets) {
        throw new AssembleError(
          `tpm-highlights-video: no assets for clip ${segment.clipIndex + 1}`
        );
      }
      scenes.push(
        clipMarkup({
          manifest,
          segment,
          tokens,
          videoSrc: clipAssets.video,
          audioSrc: clipAssets.audio,
          videoStart: clipAssets.videoStart ?? null,
        })
      );
    }
  }
  const total = totalDuration(plan);
  if (score) {
    scenes.push(
      `\n      <audio id="score" src="${e(score)}" data-start="0" data-duration="${fixed(total, TIME_DECIMALS)}" data-volume="${general(scoreGain)}"></audio>`
    );
  }
  scenes.push('\n      <div class="fade" id="fade" data-layout-ignore></div>');
  const replacements: [string, string][] = [
    ['@@TITLE@@', e(manifest.title)],
    ['@@FONT_FACES@@', fontFaceCss(faces)],
    ['@@THEME_VARS@@', themeVars(tokens, manifest.theme)],
    ['@@DURATION@@', fixed(total, TIME_DECIMALS)],
    ['@@SCENES@@', scenes.join('')],
    ['@@REEL@@', scriptJson(reelPlan({ manifest, plan, tokens }))],
  ];
  for (const [marker, value] of replacements) {
    template = template.replaceAll(marker, () => value);
  }
  return template;
}

export interface CueSheet {
  bpm: number;
  theme: Theme;
  total: number;
  segments: { kind: SegmentKind; start: number; dur: number; index: number | null }[];
  hits: { t: number; kind: 'whoosh' | 'tick' | 'chime' | 'thud' }[];
}

/** Timing the synth locks the music and UI sounds to. Shared with the picture. */
export function cueSheet(manifest: Manifest, plan: readonly Segment[]): CueSheet {
  const half = manifest.timing.transition_seconds / 2;
  const segments = plan.map((s) => ({
    kind: s.kind,
    start: s.start,
    dur: s.duration,
    index: s.clipIndex,
  }));
  const hits: CueSheet['hits'] = [];
  for (const segment of plan.slice(1)) {
    hits.push({ t: pyRound(segment.start - half, TIME_DECIMALS), kind: 'whoosh' });
    if (segment.kind === 'section')
      hits.push({ t: pyRound(segment.start + TICK_OFFSET, TIME_DECIMALS), kind: 'tick' });
  }
  const title = plan[0];
  const end = plan.at(-1);
  if (!title || !end) throw new AssembleError('tpm-highlights-video: the plan has no segments');
  hits.push({ t: pyRound(title.start + TITLE_CHIME_OFFSET, TIME_DECIMALS), kind: 'chime' });
  hits.push({ t: pyRound(end.start + END_THUD_OFFSET, TIME_DECIMALS), kind: 'thud' });
  hits.push({ t: pyRound(end.start + END_CHIME_OFFSET, TIME_DECIMALS), kind: 'chime' });
  return {
    bpm: BPM,
    theme: manifest.theme,
    total: totalDuration(plan),
    segments,
    hits: hits.sort((a, b) => a.t - b.t),
  };
}

// --- FFmpeg commands -------------------------------------------------------------------------

function secs(value: number): string {
  return fixed(value, TIME_DECIMALS);
}

export function loudnormTargets(audio: AudioSettings): string {
  return `I=${general(audio.target_i)}:TP=${general(audio.target_tp)}:LRA=${general(audio.target_lra)}`;
}

function trimInput(segment: ClipSegment): string[] {
  return ['-ss', secs(segment.mediaStart), '-t', secs(segment.duration), '-i', segment.clip.file];
}

export function loudnormPass1Argv({
  tools,
  segment,
  audio,
}: {
  tools: Pick<MediaTools, 'ffmpeg'>;
  segment: ClipSegment;
  audio: AudioSettings;
}): string[] {
  return [
    tools.ffmpeg,
    '-hide_banner',
    '-nostdin',
    ...trimInput(segment),
    '-vn',
    '-af',
    `loudnorm=${loudnormTargets(audio)}:print_format=json`,
    '-f',
    'null',
    '-',
  ];
}

export type Loudnorm = JsonObject;

/** Extract the trailing `loudnorm` JSON object from a noisy stderr stream. */
export function parseLoudnormJson(stderr: string): Loudnorm | null {
  if (!stderr) return null;
  const blocks: string[] = [];
  let depth = 0;
  let start: number | null = null;
  for (let position = 0; position < stderr.length; position += 1) {
    const char = stderr[position];
    if (char === '{') {
      if (depth === 0) start = position;
      depth += 1;
    } else if (char === '}' && depth) {
      depth -= 1;
      if (depth === 0 && start !== null) {
        blocks.push(stderr.slice(start, position + 1));
        start = null;
      }
    }
  }
  for (const block of blocks.reverse()) {
    let data: unknown;
    try {
      data = JSON.parse(block);
    } catch {
      continue;
    }
    if (isObject(data) && 'input_i' in data) return data;
  }
  return null;
}

const LOUDNORM_KEYS = ['input_i', 'input_tp', 'input_lra', 'input_thresh', 'target_offset'];

/** Pass 1 of the two-pass loudnorm. Returns `null` so the caller can degrade. */
export function measureLoudness({
  tools,
  segment,
  audio,
  runner = spawnRunner,
}: {
  tools: Pick<MediaTools, 'ffmpeg'>;
  segment: ClipSegment;
  audio: AudioSettings;
  runner?: Runner;
}): Loudnorm | null {
  const proc = runQuiet({ runner, argv: loudnormPass1Argv({ tools, segment, audio }) });
  if (proc === null || proc.status !== 0) return null;
  const measurements = parseLoudnormJson(proc.stderr);
  if (!measurements || !truthy(measurements)) return null;
  if (LOUDNORM_KEYS.some((key) => !(key in measurements))) return null;
  return measurements;
}

export function clipAudioFilter({
  segment,
  audio,
  loudnorm,
}: {
  segment: Segment;
  audio: AudioSettings;
  loudnorm: Loudnorm | null;
}): string {
  const duration = segment.duration;
  const fade = Math.min(audio.fade_seconds, duration / FADE_DIVISOR);
  let chain = `loudnorm=${loudnormTargets(audio)}`;
  if (loudnorm && truthy(loudnorm)) {
    chain +=
      `:measured_I=${pyStr(loudnorm['input_i'])}` +
      `:measured_TP=${pyStr(loudnorm['input_tp'])}` +
      `:measured_LRA=${pyStr(loudnorm['input_lra'])}` +
      `:measured_thresh=${pyStr(loudnorm['input_thresh'])}` +
      `:offset=${pyStr(loudnorm['target_offset'])}` +
      ':linear=true';
  }
  return [
    chain,
    // loudnorm resamples to 192 kHz internally, so this has to come after it.
    `aresample=${SAMPLE_RATE}`,
    'aformat=channel_layouts=stereo',
    `afade=t=in:st=0:d=${secs(fade)}`,
    `afade=t=out:st=${secs(Math.max(0.0, duration - fade))}:d=${secs(fade)}`,
    `atrim=duration=${secs(duration)}`,
  ].join(',');
}

export interface Command {
  label: string;
  argv: string[];
  cwd?: string | null;
}

export function clipAudioCommand({
  tools,
  segment,
  audio,
  dest,
  loudnorm = null,
}: {
  tools: Pick<MediaTools, 'ffmpeg'>;
  segment: ClipSegment;
  audio: AudioSettings;
  dest: string;
  loudnorm?: Loudnorm | null;
}): Command {
  const argv = [
    tools.ffmpeg,
    '-y',
    '-hide_banner',
    '-nostdin',
    '-loglevel',
    'error',
    ...trimInput(segment),
    '-vn',
    '-af',
    clipAudioFilter({ segment, audio, loudnorm }),
    '-c:a',
    'pcm_s16le',
    dest,
  ];
  return { label: path.basename(dest), argv };
}

export function stillCommand({
  tools,
  segment,
  dest,
}: {
  tools: Pick<MediaTools, 'ffmpeg'>;
  segment: ClipSegment;
  dest: string;
}): Command {
  const at = segment.mediaStart + segment.duration * STILL_FRACTION;
  const argv = [
    tools.ffmpeg,
    '-y',
    '-hide_banner',
    '-nostdin',
    '-loglevel',
    'error',
    '-ss',
    secs(at),
    '-i',
    segment.clip.file,
    '-frames:v',
    '1',
    '-vf',
    'scale=960:-2',
    '-q:v',
    '3',
    dest,
  ];
  return { label: path.basename(dest), argv };
}

// A recorder can stamp one frame with a long duration (say 13 s) while the next frame still
// arrives on time. HyperFrames holds that frame for its whole duration, so the picture freezes
// while the separately prepared audio plays on. Healthy macOS recordings routinely overrun by up
// to about 1 s and play fine.
export const FRAME_OVERRUN_SECONDS = 2.0;

export function frameTimingArgv(tools: Pick<MediaTools, 'ffprobe'>, clip: string): string[] {
  return [
    tools.ffprobe,
    '-hide_banner',
    '-loglevel',
    'error',
    '-select_streams',
    'v:0',
    '-show_entries',
    'packet=pts_time,duration_time',
    '-of',
    'csv=p=0',
    clip,
  ];
}

/** `[pts, duration]` of a frame that overruns the next one. */
export type Overrun = [number, number];

/**
 * First `[pts, duration]` overlapping `[start, end)` that runs past the next frame by more than
 * the threshold.
 */
export function findFrameOverrun(
  listing: string,
  { start = 0.0, end = Infinity }: { start?: number; end?: number } = {}
): Overrun | null {
  const frames: Overrun[] = [];
  for (const line of splitLines({ text: listing })) {
    const parts = strip(line).split(',');
    if (parts.length < 2) continue;
    const pts = parseFloatStrict(parts[0] ?? '');
    const duration = parseFloatStrict(parts[1] ?? '');
    if (pts === null || duration === null) continue;
    frames.push([pts, duration]);
  }
  frames.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  for (let index = 0; index + 1 < frames.length; index += 1) {
    const frame = frames[index];
    const next = frames[index + 1];
    if (!frame || !next) continue;
    const [pts, duration] = frame;
    if (pts < end && pts + duration > start && pts + duration - next[0] > FRAME_OVERRUN_SECONDS) {
      return [pts, duration];
    }
  }
  return null;
}

/** ffprobe could not list the clip's video packets. */
export class FrameTimingUnknown extends Error {
  override name = 'FrameTimingUnknown';
}

/** The first overrunning frame in the played span, or `null`. Throws `FrameTimingUnknown`. */
export function checkFrameTiming({
  tools,
  segment,
  runner = spawnRunner,
}: {
  tools: Pick<MediaTools, 'ffprobe'>;
  segment: ClipSegment;
  runner?: Runner;
}): Overrun | null {
  let proc: RunResult;
  try {
    proc = runner(frameTimingArgv(tools, segment.clip.file));
  } catch (error) {
    if (error instanceof SpawnError) throw new FrameTimingUnknown(error.message);
    throw error;
  }
  if (proc.status !== 0) {
    throw new FrameTimingUnknown(strip(proc.stderr) || `ffprobe exited ${proc.status}`);
  }
  return findFrameOverrun(proc.stdout, {
    start: segment.mediaStart,
    end: segment.mediaStart + segment.duration,
  });
}

/**
 * Re-encode the played span at a constant frame rate taken from timestamps, not durations. The
 * output starts at the trim point, so the composition plays it from 0.
 */
export function retimeVideoCommand({
  tools,
  segment,
  dest,
}: {
  tools: Pick<MediaTools, 'ffmpeg'>;
  segment: ClipSegment;
  dest: string;
}): Command {
  const argv = [
    tools.ffmpeg,
    '-y',
    '-hide_banner',
    '-nostdin',
    '-loglevel',
    'error',
    '-t',
    secs(segment.mediaStart + segment.duration),
    '-i',
    segment.clip.file,
    '-map',
    '0:v:0',
    '-an',
    // Trim after fps: a screen recording can go seconds between frames, and seeking past the
    // frame on screen at the trim point would drop it.
    '-vf',
    `fps=${FPS},trim=start=${secs(segment.mediaStart)},setpts=PTS-STARTPTS` +
      `,scale=w='min(${CANVAS_W},iw)':h='min(${CANVAS_H},ih)'` +
      ':force_original_aspect_ratio=decrease:force_divisible_by=2',
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    '18',
    '-pix_fmt',
    'yuv420p',
    '-movflags',
    '+faststart',
    dest,
  ];
  return { label: path.basename(dest), argv };
}

/** Hard-link the recording into the composition, copying across filesystems. */
export function linkOrCopy(source: string, dest: string): void {
  rmSync(dest, { force: true });
  try {
    linkSync(source, dest);
  } catch {
    copyFileSync(source, dest);
  }
}

export function renderArgv({
  render,
  output,
  quality,
}: {
  render: RenderTools;
  output: string;
  quality: Quality;
}): string[] {
  return hyperframesArgv(
    render,
    'render',
    '--quality',
    quality === 'draft' ? 'draft' : 'delivery',
    '--video-frame-format',
    quality === 'draft' ? 'jpg' : 'png',
    '--output',
    output,
    '--quiet'
  );
}

export function checkArgv(render: RenderTools): string[] {
  return hyperframesArgv(render, 'check', '--json');
}

/** Settled frames worth eyeballing: title, each card, each lower-third, end. */
export function snapshotTimes(manifest: Manifest, plan: readonly Segment[]): number[] {
  const times: number[] = [];
  for (const segment of plan) {
    if (segment.kind === 'title') {
      times.push(segment.start + Math.max(TITLE_SNAP_MIN, segment.duration - TITLE_SNAP_BACKOFF));
    } else if (segment.kind === 'section') {
      times.push(
        segment.start + Math.max(SECTION_SNAP_MIN, segment.duration - SECTION_SNAP_BACKOFF)
      );
    } else if (segment.kind === 'clip') {
      const ltMid = Math.min(
        segment.duration - CLIP_SNAP_BACKOFF,
        manifest.timing.lower_third_in + CLIP_SNAP_LOWER_THIRD_DELAY
      );
      times.push(segment.start + Math.max(CLIP_SNAP_MIN, ltMid));
    } else {
      times.push(segment.start + Math.min(segment.duration - END_SNAP_BACKOFF, END_SNAP_MAX));
    }
  }
  return times.map((t) => pyRound(t, SNAPSHOT_DECIMALS));
}

export function posterTime(plan: readonly Segment[]): number {
  const title = plan[0];
  if (!title) throw new AssembleError('tpm-highlights-video: the plan has no segments');
  return pyRound(
    title.start + Math.max(TITLE_SNAP_MIN, title.duration - TITLE_SNAP_BACKOFF),
    SNAPSHOT_DECIMALS
  );
}

/**
 * Bake a settled title frame in as frame 0 and embed it as the container's cover picture, so a
 * thumbnail taken from frame 0 or from the file's cover art is the finished title card. Only
 * frame 0 changes: every later frame, and the audio, are the render's.
 */
export function posterCommand({
  tools,
  rendered,
  poster,
  output,
  quality = 'delivery',
}: {
  tools: Pick<MediaTools, 'ffmpeg'>;
  rendered: string;
  poster: string;
  output: string;
  quality?: Quality;
}): Command {
  const argv = [
    tools.ffmpeg,
    '-y',
    '-hide_banner',
    '-nostdin',
    '-loglevel',
    'error',
    '-i',
    rendered,
    '-i',
    poster,
    '-filter_complex',
    "[1:v]scale=1920:1080,format=yuv420p[p];[0:v][p]overlay=0:0:enable='eq(n,0)'[v]",
    '-map',
    '[v]',
    '-map',
    '0:a?',
    '-map',
    '1:v',
    '-c:v:0',
    'libx264',
    '-crf:v:0',
    quality === 'draft' ? POSTER_DRAFT_CRF : POSTER_DELIVERY_CRF,
    '-preset:v:0',
    quality === 'draft' ? 'veryfast' : 'medium',
    '-pix_fmt:v:0',
    'yuv420p',
    '-c:a',
    'copy',
    '-c:v:1',
    'png',
    '-disposition:v:1',
    'attached_pic',
    '-movflags',
    '+faststart',
    output,
  ];
  return { label: path.basename(output), argv };
}

const EBUR128_I_RE = /Integrated loudness:\s*I:\s*(-?[\d.]+) LUFS/g;

/** Integrated loudness (LUFS) of a file, or of one window of it. */
export function measureIntegrated({
  tools,
  file,
  start = null,
  duration = null,
  runner = spawnRunner,
}: {
  tools: Pick<MediaTools, 'ffmpeg'>;
  file: string;
  start?: number | null;
  duration?: number | null;
  runner?: Runner;
}): number | null {
  const window: string[] = [];
  if (start !== null) window.push('-ss', secs(start));
  if (duration !== null) window.push('-t', secs(duration));
  const proc = runQuiet({
    runner,
    argv: [
      tools.ffmpeg,
      '-hide_banner',
      '-nostdin',
      ...window,
      '-i',
      file,
      '-vn',
      '-af',
      'ebur128',
      '-f',
      'null',
      '-',
    ],
  });
  if (proc === null || proc.status !== 0) return null;
  const matches = [...proc.stderr.matchAll(EBUR128_I_RE)];
  const last = matches.at(-1)?.[1];
  if (last === undefined) return null;
  const value = parseFloatStrict(last);
  if (value === null) throw new AssembleError(`could not convert string to float: '${last}'`);
  return value;
}

// --- Command line ----------------------------------------------------------------------------
// The parser reproduces Python argparse's behaviour for these options, including unique-prefix
// abbreviations (`--man` for `--manifest`), `--flag=value`, and its error wording.

export const USAGE = `usage: assemble.ts [-h] [--manifest MANIFEST] [--output-dir OUTPUT_DIR]
                   [--output-name OUTPUT_NAME] [--check] [--install]
                   [--list-clips DIR] [--validate-only] [--dry-run]
                   [--quality {draft,delivery}] [--snapshots] [--force]
                   [--keep-intermediates] [--npm-registry URL]
                   [--ffmpeg FFMPEG] [--ffprobe FFPROBE] [-v]
`;

export const HELP = `${USAGE}
Assemble a Workiva-branded motion highlights reel from local clips.

options:
  -h, --help            show this help message and exit
  --manifest MANIFEST   path to manifest.json (required unless --check,
                        --install, or --list-clips)
  --output-dir OUTPUT_DIR
                        output folder (default ~/Desktop)
  --output-name OUTPUT_NAME
                        output filename (default ${DEFAULT_OUTPUT_NAME})
  --check               report toolchain status and exit
  --install             install whatever is missing (never as administrator) and exit
  --list-clips DIR      print video files in DIR (non-recursive) and exit
  --validate-only       validate the manifest and exit
  --dry-run             print the plan and every command, render nothing; with
                        --install, print the install plan only
  --quality {draft,delivery}
                        draft for fast previews (default delivery)
  --snapshots           also write key frames to <output-dir>/snapshots/
  --force               overwrite an existing output file
  --keep-intermediates  keep the build/ directory
  --npm-registry URL    npm registry for the npm and npx calls only
  --ffmpeg FFMPEG       override the ffmpeg binary
  --ffprobe FFPROBE     override the ffprobe binary
  -v, --verbose         stream FFmpeg and HyperFrames output
`;

type ValueDest =
  | 'manifest'
  | 'outputDir'
  | 'outputName'
  | 'listClips'
  | 'quality'
  | 'npmRegistry'
  | 'ffmpeg'
  | 'ffprobe';
type FlagDest =
  | 'check'
  | 'install'
  | 'validateOnly'
  | 'dryRun'
  | 'snapshots'
  | 'force'
  | 'keepIntermediates'
  | 'verbose';

type OptionSpec =
  | { strings: readonly string[]; kind: 'help' }
  | { strings: readonly string[]; kind: 'flag'; dest: FlagDest }
  | { strings: readonly string[]; kind: 'value'; dest: ValueDest; choices?: readonly string[] };

const OPTIONS: readonly OptionSpec[] = [
  { strings: ['-h', '--help'], kind: 'help' },
  { strings: ['--manifest'], kind: 'value', dest: 'manifest' },
  { strings: ['--output-dir'], kind: 'value', dest: 'outputDir' },
  { strings: ['--output-name'], kind: 'value', dest: 'outputName' },
  { strings: ['--check'], kind: 'flag', dest: 'check' },
  { strings: ['--install'], kind: 'flag', dest: 'install' },
  { strings: ['--list-clips'], kind: 'value', dest: 'listClips' },
  { strings: ['--validate-only'], kind: 'flag', dest: 'validateOnly' },
  { strings: ['--dry-run'], kind: 'flag', dest: 'dryRun' },
  { strings: ['--quality'], kind: 'value', dest: 'quality', choices: QUALITIES },
  { strings: ['--snapshots'], kind: 'flag', dest: 'snapshots' },
  { strings: ['--force'], kind: 'flag', dest: 'force' },
  { strings: ['--keep-intermediates'], kind: 'flag', dest: 'keepIntermediates' },
  { strings: ['--npm-registry'], kind: 'value', dest: 'npmRegistry' },
  { strings: ['--ffmpeg'], kind: 'value', dest: 'ffmpeg' },
  { strings: ['--ffprobe'], kind: 'value', dest: 'ffprobe' },
  { strings: ['-v', '--verbose'], kind: 'flag', dest: 'verbose' },
];

const OPTION_BY_STRING = new Map(
  OPTIONS.flatMap((spec) => spec.strings.map((name) => [name, spec] as const))
);

const NEGATIVE_NUMBER = /^-\d+$|^-\d*\.\d+$/;

export function defaultArgs(): Args {
  return {
    manifest: null,
    outputDir: null,
    outputName: DEFAULT_OUTPUT_NAME,
    check: false,
    install: false,
    listClips: null,
    validateOnly: false,
    dryRun: false,
    quality: 'delivery',
    snapshots: false,
    force: false,
    keepIntermediates: false,
    npmRegistry: null,
    ffmpeg: null,
    ffprobe: null,
    verbose: false,
  };
}

interface Matched {
  spec: OptionSpec;
  name: string;
  explicit: string | null;
}

function usageError(message: string): UsageError {
  return new UsageError(`tpm-highlights-video: ${message}`);
}

/** argparse's `_parse_optional`: the option an argument names, `null` for a value. */
function matchOption(arg: string): Matched | 'unknown' | null {
  if (!arg.startsWith('-')) return null;
  const exact = OPTION_BY_STRING.get(arg);
  if (exact) return { spec: exact, name: arg, explicit: null };
  if (arg.length === 1) return null;
  const equals = arg.indexOf('=');
  if (equals !== -1) {
    const name = arg.slice(0, equals);
    const spec = OPTION_BY_STRING.get(name);
    if (spec) return { spec, name, explicit: arg.slice(equals + 1) };
  }
  const found: Matched[] = [];
  if (arg.startsWith('--')) {
    const prefix = equals === -1 ? arg : arg.slice(0, equals);
    const explicit = equals === -1 ? null : arg.slice(equals + 1);
    for (const [name, spec] of OPTION_BY_STRING) {
      if (name.startsWith(prefix)) found.push({ spec, name, explicit });
    }
  } else {
    const short = arg.slice(0, 2);
    for (const [name, spec] of OPTION_BY_STRING) {
      if (name === short) found.push({ spec, name, explicit: arg.slice(2) });
      else if (name.startsWith(arg)) found.push({ spec, name, explicit: null });
    }
  }
  if (found.length > 1) {
    throw usageError(
      `ambiguous option: ${arg} could match ${found.map((match) => match.name).join(', ')}`
    );
  }
  if (found[0]) return found[0];
  if (NEGATIVE_NUMBER.test(arg) || arg.includes(' ')) return null;
  return 'unknown';
}

/** Parsed arguments, or `'help'` when `-h`/`--help` came first. Throws `UsageError`. */
export function parseArgs(argv: readonly string[]): Args | 'help' {
  const dashes = argv.indexOf('--');
  // argparse classifies every argument before acting on any, so an ambiguous prefix anywhere
  // is reported even after `--help`.
  for (const arg of dashes === -1 ? argv : argv.slice(0, dashes)) matchOption(arg);

  const args = defaultArgs();
  const extras: string[] = [];
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index] ?? '';
    if (arg === '--') {
      extras.push(...argv.slice(index));
      break;
    }
    const matched = matchOption(arg);
    if (matched === null || matched === 'unknown') {
      extras.push(arg);
      continue;
    }
    const { spec } = matched;
    if (spec.kind !== 'value') {
      // `-vh` is `-v -h`: argparse reads clustered short flags one letter at a time.
      const cluster: OptionSpec[] = [];
      let current: OptionSpec = spec;
      let name = matched.name;
      let rest = matched.explicit;
      while (rest !== null) {
        const ignored = usageError(
          `argument ${current.strings.join('/')}: ignored explicit argument ${pyRepr(rest)}`
        );
        if (current.kind === 'value' || name.startsWith('--') || rest === '') throw ignored;
        cluster.push(current);
        name = `-${rest.slice(0, 1)}`;
        const next = OPTION_BY_STRING.get(name);
        if (!next) throw ignored;
        current = next;
        rest = rest.slice(1) || null;
      }
      cluster.push(current);
      for (const flag of cluster) {
        if (flag.kind === 'help') return 'help';
        if (flag.kind === 'flag') args[flag.dest] = true;
      }
      continue;
    }
    const label = `argument ${spec.strings.join('/')}`;
    let value = matched.explicit;
    if (value === null) {
      const next = argv[index + 1];
      if (next === undefined || next === '--' || matchOption(next) !== null) {
        throw usageError(`${label}: expected one argument`);
      }
      value = next;
      index += 1;
    }
    if (spec.choices && !spec.choices.includes(value)) {
      throw usageError(
        `${label}: invalid choice: ${pyRepr(value)} (choose from ${spec.choices.map(pyRepr).join(', ')})`
      );
    }
    if (spec.dest === 'quality') args.quality = value === 'draft' ? 'draft' : 'delivery';
    else args[spec.dest] = value;
  }
  if (extras.length) throw usageError(`unrecognized arguments: ${extras.join(' ')}`);
  return args;
}

/** Absolute paths of video files in `folder`, sorted by name. Not recursive. */
export function listClipFiles(folder: string): string[] {
  const root = expandUser(folder);
  const stat = statSync(root, { throwIfNoEntry: false });
  if (!stat) throw new ManifestError(`tpm-highlights-video: folder not found: ${root}`);
  if (!stat.isDirectory())
    throw new ManifestError(`tpm-highlights-video: not a directory: ${root}`);
  return readdirSync(root)
    .map((name) => ({ name, lower: name.toLowerCase() }))
    .sort((a, b) => (a.lower < b.lower ? -1 : a.lower > b.lower ? 1 : 0))
    .map(({ name }) => path.join(root, name))
    .filter((file) => isFile(file) && CLIP_EXTENSIONS.has(suffix(file).toLowerCase()))
    .map((file) => absolute(file));
}

// --- Install ---------------------------------------------------------------------------------

export interface InstallStep {
  item: string;
  argv: string[];
  needsSudo?: boolean;
  /** nvm is a shell function, so only the user's own shell can run it. */
  needsShell?: boolean;
  note?: string;
}

/** Only the steps for what is actually missing, in dependency order. */
export function installPlan(
  args: Pick<Args, 'ffmpeg' | 'ffprobe' | 'npmRegistry'>,
  sys: System = system()
): InstallStep[] {
  const { platform, which } = sys;
  const steps: InstallStep[] = [];

  const packageStep = ({
    item,
    brew,
    apt,
    winget,
  }: {
    item: string;
    brew: string;
    apt: string;
    winget: string;
  }): InstallStep => {
    if (platform === 'darwin') {
      const brewBin = which('brew');
      if (!brewBin) {
        throw new ToolchainError(
          installHelp(`Homebrew is needed to install ${item}`, {
            found: 'no `brew` on PATH',
            needed: 'Homebrew',
          })
        );
      }
      return { item, argv: [brewBin, 'install', brew] };
    }
    if (platform === 'win32') {
      const wingetBin = which('winget');
      if (!wingetBin) {
        throw new ToolchainError(
          installHelp(`winget is needed to install ${item}`, {
            found: 'no `winget` on PATH',
            needed: 'winget',
          })
        );
      }
      return {
        item,
        argv: [
          wingetBin,
          'install',
          '--id',
          winget,
          '-e',
          '--accept-package-agreements',
          '--accept-source-agreements',
        ],
        note: "accepts the winget package and source agreements on the user's behalf",
      };
    }
    if (which('apt-get')) {
      return { item, argv: ['sudo', 'apt-get', 'install', '-y', apt], needsSudo: true };
    }
    if (which('dnf')) return { item, argv: ['sudo', 'dnf', 'install', '-y', apt], needsSudo: true };
    throw new ToolchainError(
      installHelp(`no package manager found for ${item}`, {
        found: 'neither apt-get nor dnf',
        needed: item,
      })
    );
  };

  try {
    resolveMediaTools({ args, sys });
  } catch (error) {
    if (!(error instanceof ToolchainError)) throw error;
    steps.push(
      packageStep({ item: 'FFmpeg', brew: 'ffmpeg', apt: 'ffmpeg', winget: 'Gyan.FFmpeg' })
    );
  }

  let render: RenderTools;
  try {
    render = resolveRenderTools({ args, sys, runDoctor: false });
  } catch (error) {
    if (!(error instanceof ToolchainError)) throw error;
    // Linux distributions package a Node.js too old for HyperFrames, so Linux gets nvm.
    steps.push(
      platform === 'darwin' || platform === 'win32'
        ? packageStep({ item: 'Node.js', brew: 'node', apt: 'nodejs', winget: 'OpenJS.NodeJS.LTS' })
        : { item: 'Node.js', argv: ['nvm', 'install', String(NODE_MIN_MAJOR)], needsShell: true }
    );
    const registry = npmRegistry(args, sys.env);
    const hyperframes = ['npx', '-y'];
    if (registry) hyperframes.push('--registry', registry);
    hyperframes.push(`hyperframes@${HYPERFRAMES_VERSION}`, 'browser', 'ensure');
    return [...steps, { item: 'HyperFrames', argv: hyperframes }];
  }

  const doctor = runQuiet({
    runner: sys.runner,
    argv: hyperframesArgv(render, 'doctor', '--json'),
    cwd: neutralCwd(),
  });
  const rows = parseDoctor(doctor ? doctor.stdout : '');
  if (!rows.some((row) => row.name === 'Chrome' && row.ok)) {
    steps.push({ item: 'HyperFrames Chrome', argv: hyperframesArgv(render, 'browser', 'ensure') });
  }
  return steps;
}

export function installPlanReport(steps: readonly InstallStep[]): string {
  if (!steps.length) return 'tpm-highlights-video: nothing to install';
  const lines = ['tpm-highlights-video: --install would run (nothing has been run):'];
  for (const step of steps) {
    lines.push(`  ${step.item}:`);
    lines.push(`    ${quoteArgv(step.argv)}`);
    if (step.needsSudo)
      lines.push(
        '    needs administrator rights (sudo): the user runs this one; --install stops here'
      );
    if (step.needsShell) {
      lines.push('    nvm is a shell function: the user runs this one; --install stops here');
    }
    if (step.note) lines.push(`    note: ${step.note}`);
  }
  return lines.join('\n');
}

export type Emit = (line: string) => void;

export function runInstall(
  args: Pick<Args, 'ffmpeg' | 'ffprobe' | 'npmRegistry'>,
  { emit, dryRun = false, sys = system() }: { emit: Emit; dryRun?: boolean; sys?: System }
): number {
  const steps = installPlan(args, sys);
  if (dryRun) {
    emit(installPlanReport(steps));
    return EXIT_OK;
  }
  if (!steps.length) emit('tpm-highlights-video: nothing to install');
  for (const step of steps) {
    if (step.needsSudo) {
      throw new ToolchainError(
        `tpm-highlights-video: installing ${step.item} needs administrator rights (sudo), so it was not run.\n\n` +
          `  Ask the user to run:  ${quoteArgv(step.argv)}\n` +
          '  then re-run --install.'
      );
    }
    if (step.needsShell) {
      throw new ToolchainError(
        `tpm-highlights-video: installing ${step.item} needs nvm, which only runs in the user's shell, so it was not run.\n\n` +
          `  Ask the user to run:  ${quoteArgv(step.argv)}\n` +
          '  (without nvm, install it first, or take Node.js 26 from nodejs.org)\n' +
          '  then re-run --install.'
      );
    }
    emit(`tpm-highlights-video: installing ${step.item}`);
    emit(`  ${quoteArgv(step.argv)}`);
    let proc: RunResult;
    try {
      proc = sys.runner(step.argv, { cwd: neutralCwd(), stdout: 'inherit', stderr: 'inherit' });
    } catch (error) {
      if (!(error instanceof SpawnError)) throw error;
      throw new ToolchainError(
        installHelp(`could not start the installer: ${error.message}`, {
          found: 'installer failed to launch',
          needed: step.item,
        })
      );
    }
    if (proc.status !== 0) {
      throw new ToolchainError(
        installHelp(`installing ${step.item} exited ${proc.status}`, {
          found: 'package install failed',
          needed: step.item,
        })
      );
    }
  }
  emit(toolchainReport(resolveToolchain(args, sys)));
  return EXIT_OK;
}

function usesAdelle(faces: readonly FontFace[]): boolean {
  return (
    faces.length === ADELLE_FACES.length &&
    faces.every(
      ([name, weight], i) => ADELLE_FACES[i]?.[0] === name && ADELLE_FACES[i]?.[1] === weight
    )
  );
}

export function toolchainReport(tc: Toolchain, faces: readonly FontFace[] = fontFaces()): string {
  const lines = [
    'tpm-highlights-video: toolchain OK',
    `  ffmpeg:        ${tc.media.ffmpeg} (${tc.media.version})`,
    `  ffprobe:       ${tc.media.ffprobe}`,
    `  node:          ${tc.render.node} (v${tc.render.nodeVersion})`,
    `  hyperframes:   ${HYPERFRAMES_VERSION} via ${tc.render.npx}` +
      (tc.render.registry ? ` (registry ${redactUrls(tc.render.registry)})` : ''),
  ];
  for (const { name, ok, detail } of tc.render.doctor) {
    lines.push(`  doctor ${`${name}:`.padEnd(DOCTOR_NAME_WIDTH)} ${ok ? 'ok' : 'FAIL'}  ${detail}`);
  }
  lines.push(`  npm:           ${tc.render.npm}`);
  lines.push(`  build deps:    ${pinsSummary()} (installed into build/deps/ at render)`);
  lines.push(
    `  brand font:    ${usesAdelle(faces) ? 'Adelle Sans' : 'Source Sans 3 (Adelle stand-in)'}`
  );
  return lines.join('\n');
}

// --- Main ------------------------------------------------------------------------------------

export interface MainOptions extends Partial<System> {
  out?: Emit;
  err?: Emit;
}

export function main(argv: readonly string[], options: MainOptions = {}): number {
  const sys = system(options);
  const emit = options.out ?? ((line: string) => process.stdout.write(`${line}\n`));
  const err = options.err ?? ((line: string) => process.stderr.write(`${line}\n`));
  try {
    const args = parseArgs(argv);
    if (args === 'help') {
      emit(HELP.slice(0, -1));
      return EXIT_OK;
    }
    if (args.install) return runInstall(args, { emit, dryRun: args.dryRun, sys });
    if (args.listClips) {
      const clips = listClipFiles(args.listClips);
      if (!clips.length) {
        throw new ManifestError(
          `tpm-highlights-video: no video files in ${expandUser(args.listClips)}`
        );
      }
      for (const file of clips) emit(file);
      return EXIT_OK;
    }
    if (args.check) {
      emit(toolchainReport(resolveToolchain(args, sys)));
      return EXIT_OK;
    }
    if (!args.manifest) {
      throw new ManifestError(
        'tpm-highlights-video: --manifest is required (or use --check, --install, or --list-clips)'
      );
    }
    return run(args, { sys, emit });
  } catch (error) {
    if (!(error instanceof AssembleError)) throw error;
    if (error instanceof UsageError) err(USAGE.slice(0, -1));
    err(error.message);
    return error.exitCode;
  }
}

export function run(args: Args, { sys, emit }: { sys: System; emit: Emit }): number {
  const manifestPath = resolveReal(expandUser(args.manifest ?? ''));
  const raw = loadManifest(manifestPath);
  const baseDir = path.dirname(manifestPath);
  const outputName = args.outputName;

  if (args.validateOnly) {
    let media: MediaTools | null = null;
    try {
      media = resolveMediaTools({ args, sys });
    } catch (error) {
      if (!(error instanceof ToolchainError)) throw error;
    }
    const tools = media;
    const { manifest, errors } = validateManifest(raw, {
      baseDir,
      probe: tools ? (file) => probeClip({ tools, clip: file, runner: sys.runner }) : null,
    });
    if (errors.length) throw new ManifestError(formatManifestErrors(errors));
    emit(
      tools
        ? 'manifest OK'
        : 'manifest OK (clip durations not checked — no FFmpeg found; wipe-vs-clip rules were skipped)'
    );
    emit('title-card pills:');
    manifest.clips.slice(0, MAX_PILLS).forEach((clip, index) => {
      emit(`  ${pad2(index + 1)}  ${pillLabel(clip)}`);
    });
    return EXIT_OK;
  }

  const media = resolveMediaTools({ args, sys });
  const { manifest, errors } = validateManifest(raw, {
    baseDir,
    probe: (file) => probeClip({ tools: media, clip: file, runner: sys.runner }),
  });
  if (errors.length) throw new ManifestError(formatManifestErrors(errors));

  const plan = buildSegmentPlan(manifest, manifest.clipInfos);
  const outputDir = resolveOutputDir(args.outputDir);
  const output = path.join(outputDir, outputName);
  guardExistingOutput(outputDir, { force: args.force, outputName });

  if (args.dryRun) {
    let renderTools: RenderTools;
    try {
      renderTools = resolveRenderTools({ args, sys, runDoctor: false });
    } catch (error) {
      if (!(error instanceof ToolchainError)) throw error;
      renderTools = {
        node: 'node',
        nodeVersion: '?',
        npx: 'npx',
        npxCommand: ['npx'],
        npm: 'npm',
        npmCommand: ['npm'],
        registry: npmRegistry(args, sys.env),
        doctor: [],
      };
    }
    emit(
      dryRunReport({
        tc: { media, render: renderTools },
        manifest,
        plan,
        buildDir: path.join(outputDir, 'build'),
        output,
        args,
      })
    );
    return EXIT_OK;
  }

  const tc: Toolchain = { media, render: resolveRenderTools({ args, sys }) };
  return renderReel({
    tc,
    manifest,
    plan,
    outputDir,
    args,
    emit,
    outputName,
    steps: defaultSteps(sys.runner),
  });
}

export function dryRunReport({
  tc,
  manifest,
  plan,
  buildDir,
  output,
  args,
}: {
  tc: Toolchain;
  manifest: Manifest;
  plan: readonly Segment[];
  buildDir: string;
  output: string;
  args: Pick<Args, 'quality'>;
}): string {
  const comp = path.join(buildDir, 'composition');
  const lines = [
    'tpm-highlights-video: dry run — nothing was written.',
    '',
    `  ffmpeg:       ${tc.media.ffmpeg} (${tc.media.version})`,
    `  hyperframes:  ${HYPERFRAMES_VERSION}`,
    `  theme:        ${manifest.theme}   music: ${manifest.music ? 'on' : 'off'}   quality: ${args.quality}`,
    `  output:       ${output}`,
    '',
    '  Segments',
    '    #  kind       start  duration',
  ];
  plan.forEach((segment, position) => {
    lines.push(
      `    ${String(position).padEnd(2)} ${segment.kind.padEnd(PLAN_KIND_WIDTH)} ${fixed(segment.start, 2).padStart(PLAN_START_WIDTH)}  ${fixed(segment.duration, 2).padStart(PLAN_DURATION_WIDTH)}`
    );
  });
  lines.push(
    '',
    '  Timeline',
    `    total ${fixed(totalDuration(plan), 2)}s (${plan.length} segments, ` +
      `${general(manifest.timing.transition_seconds)}s wipe at each of ${plan.length - 1} cuts)`,
    '',
    '  Chapters'
  );
  for (const line of splitLines({ text: chapterSummary(manifest, plan).trimEnd() }))
    lines.push(`    ${line}`);
  lines.push('', `  Commands (composition = ${comp})`);
  const depsDir = path.join(buildDir, 'deps');
  lines.push(
    `    [build deps] ${quoteArgv(depsArgv({ npm: tc.render.npmCommand, dest: depsDir, registry: tc.render.registry }))}`
  );
  for (const segment of plan) {
    if (segment.kind !== 'clip' || !isClipSegment(segment)) continue;
    const n = pad2(segment.clipIndex + 1);
    if (segment.info?.hasAudio) {
      const cmd = clipAudioCommand({
        tools: tc.media,
        segment,
        audio: manifest.audio,
        dest: path.join(comp, 'assets', 'audio', `clip${n}.wav`),
      });
      lines.push(`    [${cmd.label}] ${quoteArgv(cmd.argv)}`);
    }
    const cmd = stillCommand({
      tools: tc.media,
      segment,
      dest: path.join(comp, 'assets', 'stills', `clip${n}.jpg`),
    });
    lines.push(`    [${cmd.label}] ${quoteArgv(cmd.argv)}`);
  }
  if (manifest.music) {
    lines.push(
      `    [score.wav] ${quoteArgv([tc.render.node, SYNTH_SCRIPT, 'cues.json', 'assets/audio/score.wav'])}`
    );
  }
  lines.push(`    [check] ${quoteArgv(checkArgv(tc.render))}`);
  lines.push(
    `    [render] ${quoteArgv(renderArgv({ render: tc.render, output: path.join(buildDir, 'render.mp4'), quality: args.quality }))}`
  );
  return lines.join('\n');
}

function localTimestamp(date: Date): string {
  const day = `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
  return `${day}T${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
}

export class BuildLog {
  readonly path: string;
  readonly lines: string[];

  constructor(file: string) {
    this.path = file;
    this.lines = [
      `tpm-highlights-video ${VERSION} build log`,
      `started ${localTimestamp(new Date())}`,
      '',
    ];
  }

  record(text: string): void {
    this.lines.push(text);
  }

  command({
    command,
    cwd,
    seconds,
  }: {
    command: Command;
    cwd: string | null | undefined;
    seconds: number;
  }): void {
    this.lines.push(`[${command.label}] ${fixed(seconds, 1)}s  (cwd=${cwd ?? 'None'})`);
    this.lines.push(`  ${quoteArgv(command.argv)}`);
  }

  warn(text: string): void {
    this.lines.push(`WARNING: ${text}`);
  }

  warnings(): string[] {
    return this.lines
      .filter((line) => line.startsWith(WARNING_PREFIX))
      .map((line) => line.slice(WARNING_PREFIX_LEN));
  }

  save(): void {
    writeFileSync(this.path, `${this.lines.join('\n')}\n`, 'utf8');
  }
}

export function emitLogWarnings(log: BuildLog, emit: Emit): void {
  for (const text of log.warnings()) emit(`warning: ${text}`);
}

export interface ExecuteOptions {
  verbose: boolean;
  what?: string;
}

/** Run one build command; a non-zero exit becomes a `RenderError` with the tail of its output. */
export function execute({
  command,
  log,
  verbose,
  what = 'FFmpeg',
  runner = spawnRunner,
}: { command: Command; log: BuildLog; runner?: Runner } & ExecuteOptions): RunResult {
  const started = performance.now();
  const proc = runner(command.argv, {
    cwd: command.cwd ?? undefined,
    stdout: verbose ? 'inherit' : 'pipe',
  });
  if (verbose && proc.stderr) process.stderr.write(proc.stderr);
  log.command({
    command,
    cwd: command.cwd,
    seconds: (performance.now() - started) / MS_PER_SECOND,
  });
  if (proc.status !== 0) {
    const tail = redactUrls(
      splitLines({ text: strip(`${proc.stderr}\n${proc.stdout}`) })
        .slice(-BUILD_LOG_TAIL_LINES)
        .join('\n')
    );
    log.record(`  FAILED (exit ${proc.status})\n${tail}`);
    log.save();
    throw new RenderError(
      `tpm-highlights-video: ${what} failed while producing ${command.label} ` +
        `(exit ${proc.status}).\n\n` +
        `  Command: ${quoteArgv(command.argv)}\n` +
        `  Run from: ${command.cwd || process.cwd()}\n\n${tail}\n\n` +
        `  Full log: ${log.path}`
    );
  }
  return proc;
}

export const IGNORED_CHECK_CODES: ReadonlySet<string> = new Set([
  'nested_structure_needs_subcomposition',
]);

export interface CheckSummary {
  errors: number;
  warnings: number;
  messages: string[];
  parsed: boolean;
}

/** Error and warning counts from `hyperframes check --json`. */
export function summarizeCheck(stdout: string): CheckSummary {
  const data = extractJsonReport(stdout);
  if (data === null) return { errors: 0, warnings: 0, messages: [], parsed: false };
  const issues: JsonObject[] = [];
  const walk = (node: unknown): void => {
    if (isObject(node)) {
      if ('severity' in node && ('message' in node || 'code' in node)) {
        const code = node['code'];
        if (typeof code !== 'string' || !IGNORED_CHECK_CODES.has(code)) issues.push(node);
      }
      for (const value of Object.values(node)) walk(value);
    } else if (Array.isArray(node)) {
      for (const value of node) walk(value);
    }
  };
  walk(data);
  const severity = (issue: JsonObject): string => pyStr(issue['severity']).toLowerCase();
  const errors = issues.filter((issue) => severity(issue) === 'error');
  const warnings = issues.filter((issue) => severity(issue) === 'warning');
  const messages = [...errors, ...warnings].map((issue) =>
    strip(
      `${pyStr(issue['severity'])}: ${'code' in issue ? pyStr(issue['code']) : ''} ${'message' in issue ? pyStr(issue['message']) : ''}`
    )
  );
  return { errors: errors.length, warnings: warnings.length, messages, parsed: true };
}

/** The build steps `renderReel` and `prepareComposition` take, so tests can stand in for them. */
export interface Steps {
  runner: Runner;
  execute: (args: { command: Command; log: BuildLog } & ExecuteOptions) => unknown;
  checkFrameTiming: (tools: MediaTools, segment: ClipSegment) => Overrun | null;
  measureLoudness: (args: {
    tools: MediaTools;
    segment: ClipSegment;
    audio: AudioSettings;
  }) => Loudnorm | null;
  measureIntegrated: (args: {
    tools: MediaTools;
    file: string;
    start?: number | null;
    duration?: number | null;
  }) => number | null;
  linkOrCopy: (source: string, dest: string) => void;
  installBuildDeps: (args: {
    render: RenderTools;
    dest: string;
    log: BuildLog;
    verbose: boolean;
  }) => string;
  prepareComposition: (args: {
    tc: Toolchain;
    manifest: Manifest;
    plan: readonly Segment[];
    comp: string;
    log: BuildLog;
    verbose: boolean;
    steps: Steps;
    modules: string;
  }) => void;
}

export function defaultSteps(runner: Runner = spawnRunner, npmRunner: NpmRunner = spawnNpm): Steps {
  return {
    runner,
    execute: (args) => execute({ ...args, runner }),
    checkFrameTiming: (tools, segment) => checkFrameTiming({ tools, segment, runner }),
    measureLoudness: (args) => measureLoudness({ ...args, runner }),
    measureIntegrated: (args) => measureIntegrated({ ...args, runner }),
    linkOrCopy,
    installBuildDeps: (args) => installBuildDeps({ ...args, runner: npmRunner }),
    prepareComposition,
  };
}

function writeText(file: string, text: string): void {
  writeFileSync(file, text, 'utf8');
}

/** GSAP and Source Sans 3 from npm into `dest/node_modules`; returns that folder. */
export function installBuildDeps({
  render,
  dest,
  log,
  verbose,
  runner = spawnNpm,
}: {
  render: RenderTools;
  dest: string;
  log: BuildLog;
  verbose: boolean;
  runner?: NpmRunner;
}): string {
  const command: Command = {
    label: 'build deps',
    argv: depsArgv({ npm: render.npmCommand, dest, registry: render.registry }),
    cwd: dest,
  };
  const started = performance.now();
  let modules: string;
  try {
    modules = installDeps(dest, {
      npm: render.npmCommand,
      registry: render.registry,
      runner,
      verbose,
    });
  } catch (error) {
    if (!(error instanceof SetupError)) throw error;
    log.record(`[${command.label}] FAILED\n${error.message}`);
    log.save();
    throw new ToolchainError(
      `tpm-highlights-video: could not install ${pinsSummary()}.\n\n${error.message}` +
        `${registryHint(error.message)}\n\n  Full log: ${log.path}`,
      { cause: error }
    );
  }
  log.command({
    command,
    cwd: dest,
    seconds: (performance.now() - started) / MS_PER_SECOND,
  });
  return modules;
}

/**
 * Write every asset the composition needs, then its index.html. `modules` is the
 * `node_modules` folder `installBuildDeps` filled.
 */
export function prepareComposition({
  tc,
  manifest,
  plan,
  comp,
  log,
  verbose,
  steps = defaultSteps(),
  modules,
}: {
  tc: Toolchain;
  manifest: Manifest;
  plan: readonly Segment[];
  comp: string;
  log: BuildLog;
  verbose: boolean;
  steps?: Steps;
  modules: string;
}): void {
  const assetsDir = path.join(comp, 'assets');
  for (const sub of ['js', 'fonts', 'clips', 'audio', 'stills']) {
    mkdirSync(path.join(assetsDir, sub), { recursive: true });
  }
  // npm reads the nearest package.json even for npx. A stub here stops an output folder inside a
  // repo (with its own devEngines) from breaking npx.
  writeText(path.join(comp, 'package.json'), '{"private": true}\n');
  copyFileSync(path.join(modules, ...GSAP_FILE), path.join(assetsDir, 'js', 'gsap.min.js'));
  copyFileSync(path.join(COMPOSITION_SRC, 'reel.js'), path.join(assetsDir, 'reel.js'));
  copyFileSync(path.join(COMPOSITION_SRC, 'theme.css'), path.join(assetsDir, 'theme.css'));
  const faces = fontFaces();
  const fontsSource = usesAdelle(faces)
    ? path.join(BRAND_DIR, 'fonts')
    : path.join(modules, FONT_PACKAGE, 'files');
  for (const [name] of faces) {
    copyFileSync(path.join(fontsSource, name), path.join(assetsDir, 'fonts', name));
  }
  log.record(`brand font: ${faces.map(([name]) => name).join(', ')}`);

  const tokens = loadTokens();
  const assets: ClipAssets[] = [];
  for (const segment of plan) {
    if (segment.kind !== 'clip' || !isClipSegment(segment)) continue;
    const n = segment.clipIndex + 1;
    let overrun: Overrun | null = null;
    try {
      overrun = steps.checkFrameTiming(tc.media, segment);
    } catch (error) {
      if (!(error instanceof FrameTimingUnknown)) throw error;
      log.warn(
        `clip ${n}: could not check frame timing (${error.message}) — used the recording as is; ` +
          'if its picture freezes while the audio plays on, re-export the recording'
      );
    }
    let videoStart = segment.mediaStart;
    let videoName: string;
    if (overrun) {
      videoName = `clip${pad2(n)}.mp4`;
      videoStart = 0.0;
      log.warn(
        `clip ${n}: the frame at ${fixed(overrun[0], 2)}s claims to last ${fixed(overrun[1], 2)}s but the next ` +
          `frame starts sooner — re-timed the picture to ${FPS} fps so it stays in step with the audio`
      );
      steps.execute({
        command: retimeVideoCommand({
          tools: tc.media,
          segment,
          dest: path.join(assetsDir, 'clips', videoName),
        }),
        log,
        verbose,
      });
    } else {
      videoName = `clip${pad2(n)}${suffix(segment.clip.file).toLowerCase()}`;
      steps.linkOrCopy(segment.clip.file, path.join(assetsDir, 'clips', videoName));
    }
    let audioRel: string | null = null;
    if (segment.info?.hasAudio) {
      const measured = steps.measureLoudness({ tools: tc.media, segment, audio: manifest.audio });
      if (measured === null) {
        log.warn(
          `clip ${n}: loudness measurement failed — falling back to single-pass dynamic loudnorm`
        );
      }
      const dest = path.join(assetsDir, 'audio', `clip${pad2(n)}.wav`);
      steps.execute({
        command: clipAudioCommand({
          tools: tc.media,
          segment,
          audio: manifest.audio,
          dest,
          loudnorm: measured,
        }),
        log,
        verbose,
      });
      audioRel = `assets/audio/${path.basename(dest)}`;
    } else {
      log.warn(`clip ${n} has no audio stream — it plays silent`);
    }
    const still = path.join(assetsDir, 'stills', `clip${pad2(n)}.jpg`);
    steps.execute({
      command: stillCommand({ tools: tc.media, segment, dest: still }),
      log,
      verbose,
    });
    assets.push({
      video: `assets/clips/${videoName}`,
      audio: audioRel,
      still: `assets/stills/${path.basename(still)}`,
      videoStart,
    });
  }

  let score: string | null = null;
  let scoreGain = 1.0;
  if (manifest.music) {
    const cues = path.join(comp, 'cues.json');
    writeText(cues, JSON.stringify(cueSheet(manifest, plan), null, 2));
    const dest = path.join(assetsDir, 'audio', 'score.wav');
    steps.execute({
      command: { label: 'score.wav', argv: [tc.render.node, SYNTH_SCRIPT, cues, dest] },
      log,
      verbose,
      what: 'the music synth',
    });
    score = 'assets/audio/score.wav';
    const title = plan[0];
    scoreGain = scoreVolume(
      steps.measureIntegrated({
        tools: tc.media,
        file: dest,
        start: title?.start ?? 0,
        duration: title?.duration ?? null,
      }),
      manifest.audio.target_i
    );
    log.record(`music bed gain: ${general(scoreGain)}`);
  }

  writeText(
    path.join(comp, 'index.html'),
    compositionHtml({ manifest, plan, assets, tokens, faces, score, scoreGain })
  );
}

/** Remove `build/` only when this run created it and the caller did not ask to keep it. */
export function reclaimBuildDir(
  buildDir: string,
  { created, keep, log }: { created: boolean; keep: boolean; log: BuildLog }
): void {
  if (keep) {
    log.record('kept build/ (--keep-intermediates)');
    return;
  }
  if (created) {
    rmSync(buildDir, { recursive: true, force: true });
    log.record('build/ removed (pass --keep-intermediates to keep it)');
    return;
  }
  log.record('left pre-existing build/ in place');
}

export type RenderArgs = Pick<
  Args,
  'force' | 'verbose' | 'quality' | 'snapshots' | 'keepIntermediates'
>;

export interface RenderOptions {
  args: RenderArgs;
  emit: Emit;
  outputName?: string;
  steps?: Steps;
}

export function renderReel({
  tc,
  manifest,
  plan,
  outputDir,
  args,
  emit,
  outputName = DEFAULT_OUTPUT_NAME,
  steps = defaultSteps(),
}: {
  tc: Toolchain;
  manifest: Manifest;
  plan: readonly Segment[];
  outputDir: string;
} & RenderOptions): number {
  mkdirSync(outputDir, { recursive: true });
  const output = path.join(outputDir, outputName);
  guardExistingOutput(outputDir, { force: args.force, outputName });
  const buildDir = path.join(outputDir, 'build');
  const created = !existsSync(buildDir);
  mkdirSync(buildDir, { recursive: true });
  const log = new BuildLog(path.join(outputDir, 'build-log.txt'));
  try {
    return renderBody({
      tc,
      manifest,
      plan,
      where: { outputDir, output, buildDir, created, log },
      args,
      emit,
      steps,
    });
  } finally {
    log.save();
  }
}

function pngsIn(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith('.png'))
    .map((name) => path.join(dir, name))
    .sort();
}

function renderBody({
  tc,
  manifest,
  plan,
  where,
  args,
  emit,
  steps,
}: {
  tc: Toolchain;
  manifest: Manifest;
  plan: readonly Segment[];
  where: { outputDir: string; output: string; buildDir: string; created: boolean; log: BuildLog };
  args: RenderArgs;
  emit: Emit;
  steps: Steps;
}): number {
  const { outputDir, output, buildDir, created, log } = where;
  const { verbose, quality } = args;
  log.record(`ffmpeg: ${tc.media.ffmpeg} (${tc.media.version})`);
  log.record(
    `node: ${tc.render.node} (v${tc.render.nodeVersion}); hyperframes ${HYPERFRAMES_VERSION}`
  );
  log.record(
    `theme: ${manifest.theme}; music: ${manifest.music ? 'True' : 'False'}; quality: ${quality}`
  );

  const comp = path.join(buildDir, 'composition');
  if (existsSync(comp)) rmSync(comp, { recursive: true, force: true });
  const modules = steps.installBuildDeps({
    render: tc.render,
    dest: path.join(buildDir, 'deps'),
    log,
    verbose,
  });
  steps.prepareComposition({ tc, manifest, plan, comp, log, verbose, steps, modules });

  const check: Command = { label: 'hyperframes check', argv: checkArgv(tc.render), cwd: comp };
  const started = performance.now();
  const proc = steps.runner(check.argv, { cwd: comp });
  log.command({
    command: check,
    cwd: comp,
    seconds: (performance.now() - started) / MS_PER_SECOND,
  });
  const summary = summarizeCheck(proc.stdout);
  const shown = summary.messages.slice(0, MAX_LISTED_MESSAGES);
  for (const message of shown) log.record(`  ${message}`);
  if (summary.errors || proc.status !== 0 || !summary.parsed) {
    const detail =
      shown.map((message) => `  ${message}`).join('\n') ||
      strip(proc.stderr || proc.stdout).slice(-MAX_LOG_CHARS);
    log.save();
    const headline = summary.parsed
      ? `hyperframes check found ${summary.errors || 'blocking'} error(s) in the composition.`
      : 'hyperframes check printed no JSON report, so the composition could not be verified.';
    throw new RenderError(
      `tpm-highlights-video: ${headline}\n\n` +
        `${detail}\n\n  Composition: ${path.join(comp, 'index.html')}\n  Full log: ${log.path}`
    );
  }
  if (summary.warnings) {
    log.warn(`hyperframes check reported ${summary.warnings} warning(s); see the build log`);
  }

  let snapshots: string[] = [];
  if (args.snapshots) {
    const snapDir = path.join(outputDir, 'snapshots');
    if (existsSync(snapDir)) rmSync(snapDir, { recursive: true, force: true });
    const times = snapshotTimes(manifest, plan);
    steps.execute({
      command: {
        label: 'snapshots',
        argv: hyperframesArgv(
          tc.render,
          'snapshot',
          '--at',
          times.map(general).join(','),
          '--no-end',
          '--output',
          snapDir
        ),
        cwd: comp,
      },
      log,
      verbose,
      what: 'hyperframes snapshot',
    });
    snapshots = pngsIn(snapDir);
  }

  const rendered = path.join(buildDir, 'render.mp4');
  steps.execute({
    command: {
      label: 'render.mp4',
      argv: renderArgv({ render: tc.render, output: rendered, quality }),
      cwd: comp,
    },
    log,
    verbose,
    what: 'hyperframes render',
  });

  const posterDir = path.join(buildDir, 'poster');
  rmSync(posterDir, { recursive: true, force: true });
  steps.execute({
    command: {
      label: 'poster',
      argv: hyperframesArgv(
        tc.render,
        'snapshot',
        '--at',
        general(posterTime(plan)),
        '--no-end',
        '--output',
        posterDir
      ),
      cwd: comp,
    },
    log,
    verbose,
    what: 'hyperframes snapshot',
  });
  const poster = pngsIn(posterDir)[0];
  if (poster) {
    steps.execute({
      command: posterCommand({ tools: tc.media, rendered, poster, output, quality }),
      log,
      verbose,
    });
  } else {
    log.warn('poster frame was not captured — frame 0 is the first title frame');
    copyFileSync(rendered, output);
  }

  const info = probeClip({ tools: tc.media, clip: output, runner: steps.runner });
  const planned = totalDuration(plan);
  log.record(
    `total duration: ${fixed(info.duration, TIME_DECIMALS)}s (planned ${fixed(planned, TIME_DECIMALS)}s)`
  );
  if (Math.abs(info.duration - planned) > DURATION_TOLERANCE_SECONDS) {
    log.warn(
      `rendered duration ${fixed(info.duration, 2)}s differs from the planned ${fixed(planned, 2)}s`
    );
  }
  const expectsAudio =
    manifest.music || plan.some((s) => s.kind === 'clip' && s.info !== null && s.info.hasAudio);
  if (expectsAudio && !info.hasAudio) log.warn('the rendered reel has no audio stream');
  const loudness = info.hasAudio
    ? steps.measureIntegrated({ tools: tc.media, file: output })
    : null;
  if (loudness !== null) {
    log.record(`integrated loudness: ${fixed(loudness, 1)} LUFS`);
    if (Math.abs(loudness - manifest.audio.target_i) > LOUDNESS_TOLERANCE_LU) {
      log.warn(
        `reel loudness is ${fixed(loudness, 1)} LUFS (target ${general(manifest.audio.target_i)})`
      );
    }
  }

  reclaimBuildDir(buildDir, { created, keep: args.keepIntermediates, log });

  emit(
    `tpm-highlights-video: reel complete (${fixed(info.duration, 1)}s, ${manifest.theme} theme, music ${manifest.music ? 'on' : 'off'})`
  );
  emitLogWarnings(log, emit);
  for (const line of splitLines({ text: chapterSummary(manifest, plan).replace(/\n+$/, '') }))
    emit(line);
  for (const snap of snapshots) emit(`snapshot: ${snap}`);
  emit(output);
  return EXIT_OK;
}

export function formatManifestErrors(errors: readonly string[]): string {
  const body = errors.map((problem) => `  - ${problem}`).join('\n');
  return (
    `tpm-highlights-video: manifest has ${errors.length} problem` +
    `${errors.length === 1 ? '' : 's'}.\n\n${body}\n\n` +
    '  Fix every item above and re-run. Missing attribution means re-interviewing\n' +
    '  the TPM for who created the clip and what it is about.'
  );
}

if (import.meta.main) {
  process.exitCode = main(process.argv.slice(2));
}
