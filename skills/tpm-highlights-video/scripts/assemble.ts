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
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { HELP, listClipFiles, parseArgs, USAGE } from './cli_args.ts';
import {
  type ClipAssets,
  compositionHtml,
  cueSheet,
  fontFaces,
  loadTokens,
  scoreVolume,
} from './composition.ts';
import {
  AssembleError,
  BRAND_DIR,
  BUILD_LOG_TAIL_LINES,
  COMPOSITION_SRC,
  DEFAULT_OUTPUT_NAME,
  DURATION_TOLERANCE_SECONDS,
  EXIT_OK,
  expandUser,
  FONT_PACKAGE,
  FPS,
  GSAP_FILE,
  HYPERFRAMES_VERSION,
  LOUDNESS_TOLERANCE_LU,
  ManifestError,
  MAX_LISTED_MESSAGES,
  MAX_LOG_CHARS,
  MAX_PILLS,
  MS_PER_SECOND,
  PLAN_DURATION_WIDTH,
  PLAN_KIND_WIDTH,
  PLAN_START_WIDTH,
  RenderError,
  resolveReal,
  type Runner,
  type RunResult,
  spawnRunner,
  suffix,
  SYNTH_SCRIPT,
  system,
  type System,
  TIME_DECIMALS,
  ToolchainError,
  UsageError,
  VERSION,
  WARNING_PREFIX,
  WARNING_PREFIX_LEN,
} from './core.ts';
import {
  checkArgv,
  checkFrameTiming,
  clipAudioCommand,
  type Command,
  FrameTimingUnknown,
  linkOrCopy,
  type Loudnorm,
  measureIntegrated,
  measureLoudness,
  type Overrun,
  posterCommand,
  posterTime,
  renderArgv,
  retimeVideoCommand,
  snapshotTimes,
  stillCommand,
} from './ffmpeg.ts';
import { type Emit, runInstall, toolchainReport, usesAdelle } from './install.ts';
import {
  type AudioSettings,
  guardExistingOutput,
  loadManifest,
  type Manifest,
  pillLabel,
  resolveOutputDir,
  validateManifest,
} from './manifest.ts';
import {
  buildSegmentPlan,
  chapterSummary,
  type ClipSegment,
  isClipSegment,
  probeClip,
  type Segment,
  totalDuration,
} from './plan.ts';
import {
  depsArgv,
  installDeps,
  type NpmRunner,
  pinsSummary,
  redactUrls,
  SetupError,
  spawnNpm,
} from './setup.ts';
import {
  fixed,
  general,
  isObject,
  type JsonObject,
  pad2,
  pyStr,
  quoteArgv,
  splitLines,
  strip,
} from './text_format.ts';
import {
  type Args,
  extractJsonReport,
  hyperframesArgv,
  type MediaTools,
  npmRegistry,
  registryHint,
  type RenderTools,
  resolveMediaTools,
  resolveRenderTools,
  resolveToolchain,
  type Toolchain,
} from './toolchain.ts';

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
