import assert from 'node:assert/strict';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';

import {
  hasFields,
  isArrayOf,
  isBoolean,
  isRecord,
  isString,
  parseJson,
} from '../../../scripts/test-json.ts';
import {
  ADELLE_FACES,
  AssembleError,
  BPM,
  BRAND_DIR,
  BuildLog,
  COMPOSITION_SRC,
  EXIT_INTERNAL,
  EXIT_MANIFEST,
  EXIT_OK,
  EXIT_RENDER,
  EXIT_TOOLCHAIN,
  FALLBACK_FACES,
  FONT_PACKAGE,
  GSAP_FILE,
  FPS,
  FrameTimingUnknown,
  HELP,
  HYPERFRAMES_VERSION,
  ManifestError,
  NODE_MIN_MAJOR,
  REQUIRED_DOCTOR_CHECKS,
  RenderError,
  SCHEMA_VERSION,
  SpawnError,
  ToolchainError,
  charCount,
  checkArgv,
  checkFrameTiming,
  chapterSummary,
  clipAudioCommand,
  clipAudioFilter,
  clipSpan,
  clipToDict,
  compositionHtml,
  cueSheet,
  defaultArgs,
  defaultAudio,
  displayDate,
  escapeHtml,
  execute,
  extractJsonReport,
  ffmpegVersion,
  findFrameOverrun,
  fixed,
  fontFaceCss,
  fontFaces,
  formatTimestamp,
  general,
  guardExistingOutput,
  hyperframesArgv,
  installBuildDeps,
  installPlan,
  isInside,
  linkOrCopy,
  loadManifest,
  loadTokens,
  loudnormPass1Argv,
  main,
  manifestToDict,
  measureIntegrated,
  measureLoudness,
  nodeVersion,
  npmRegistry,
  parseArgs,
  parseDoctor,
  parseFloatStrict,
  parseLoudnormJson,
  parseProbePayload,
  pillLabel,
  posterCommand,
  posterTime,
  prepareComposition,
  probeClip,
  pyRound,
  readText,
  reclaimBuildDir,
  reelPlan,
  renderArgv,
  renderReel,
  resolveMediaTools,
  resolveOutputDir,
  resolveRenderTools,
  retimeVideoCommand,
  runInstall,
  scoreVolume,
  sectionColour,
  slugify,
  themeVars,
  snapToBeat,
  snapshotTimes,
  spawnRunner,
  splitLines,
  stillCommand,
  strip,
  summarizeCheck,
  system,
  pathWhich,
  totalDuration,
  wallLayout,
  wordmarkPath,
  words,
  buildSegmentPlan,
  emitLogWarnings,
  validateManifest,
  type Args,
  type ClipAssets,
  type ClipInfo,
  type ClipSegment,
  type Command,
  type JsonObject,
  type Manifest,
  type MediaTools,
  type Overrun,
  type Probe,
  REFERENCES,
  type RenderTools,
  type RunOptions,
  type RunResult,
  type Runner,
  type Segment,
  type Steps,
  type System,
  type Toolchain,
  type Which,
} from '../scripts/assemble.ts';
import {
  DEPS,
  INTEGRITY,
  REQUIRED_FILES,
  SetupError,
  type NpmResult,
  type NpmRunner,
} from '../scripts/setup.ts';

const PINS_PATTERN = /gsap@\d+\.\d+\.\d+, @fontsource\/source-sans-3@\d+\.\d+\.\d+/;

const SCRIPT_TEXT = readFileSync(
  path.join(import.meta.dirname, '..', 'scripts', 'assemble.ts'),
  'utf8'
);

const DOCTOR_OK = JSON.stringify({
  ok: false,
  checks: [
    { name: 'Version', ok: true, detail: HYPERFRAMES_VERSION },
    { name: 'Node.js', ok: true, detail: 'v26.13.1' },
    { name: 'TTS (Kokoro)', ok: false, detail: 'Not installed (optional)' },
    { name: 'BGM (MusicGen)', ok: false, detail: 'Not installed (optional)' },
    { name: 'FFmpeg', ok: true, detail: 'ffmpeg 9.0.2' },
    { name: 'FFprobe', ok: true, detail: 'ffprobe 9.0.2' },
    { name: 'Chrome', ok: true, detail: 'cache: chrome-headless-shell' },
  ],
});

function doctorPayload(overrides: Record<string, boolean>): string {
  const data = parseJson(
    DOCTOR_OK,
    hasFields<{ checks: { name: string; ok: boolean }[] }>({
      checks: isArrayOf(
        hasFields<{ name: string; ok: boolean }>({ name: isString, ok: isBoolean })
      ),
    }),
    'doctor payload'
  );
  for (const check of data.checks) {
    const value = overrides[check.name];
    if (value !== undefined) check.ok = value;
  }
  return JSON.stringify(data);
}

function tempDir(prefix = 'hv-test-'): string {
  return realpathSync(mkdtempSync(path.join(tmpdir(), prefix)));
}

function makeExe({
  directory,
  name,
  body = 'exit 0',
}: {
  directory: string;
  name: string;
  body?: string;
}): string {
  mkdirSync(directory, { recursive: true });
  const file = path.join(directory, name);
  writeFileSync(file, `#!/bin/sh\n${body}\n`, 'utf8');
  chmodSync(file, 0o755);
  return file;
}

/** A fake `ffmpeg` that answers `-version`, plus a sibling `ffprobe`. */
function stubFfmpeg(directory: string, version = '9.0.2'): string {
  const ffmpeg = makeExe({
    directory,
    name: 'ffmpeg',
    body: `echo 'ffmpeg version ${version} Copyright (c) 2000-2026 the FFmpeg developers'`,
  });
  makeExe({ directory, name: 'ffprobe' });
  return ffmpeg;
}

const noWhich: Which = () => null;

function result({
  status,
  stdout = '',
  stderr = '',
}: {
  status: number;
  stdout?: string;
  stderr?: string;
}): RunResult {
  return { status, stdout, stderr };
}

/** Stands in for the process runner, answering by argv shape and recording calls. */
class FakeRunner {
  readonly calls: string[][] = [];
  readonly options: (RunOptions | undefined)[] = [];
  readonly answers: { nodeVersion: string; doctor: string; doctorStderr: string };

  constructor(answers: { nodeVersion?: string; doctor?: string; doctorStderr?: string } = {}) {
    this.answers = { nodeVersion: 'v26.13.1', doctor: DOCTOR_OK, doctorStderr: '', ...answers };
  }

  readonly run: Runner = (argv, options) => {
    this.calls.push([...argv]);
    this.options.push(options);
    if (argv.at(-1) === '-v') return result({ status: 0, stdout: `${this.answers.nodeVersion}\n` });
    if (argv.includes('doctor'))
      return result({ status: 0, stdout: this.answers.doctor, stderr: this.answers.doctorStderr });
    return result({ status: 0 });
  };
}

function sysWith(overrides: Partial<System> = {}): System {
  return system({ env: {}, which: noWhich, runner: new FakeRunner().run, ...overrides });
}

function cliArgs(overrides: Partial<Args> = {}): Args {
  return { ...defaultArgs(), ...overrides };
}

/** Run the CLI with stderr captured, for the cases that are meant to fail. */
function quietMain(
  argv: string[],
  options: Partial<System> & { out?: (line: string) => void } = {}
): [number, string] {
  const err: string[] = [];
  const code = main(argv, {
    env: {},
    which: noWhich,
    runner: new FakeRunner().run,
    out: () => undefined,
    ...options,
    err: (line) => err.push(line),
  });
  return [code, err.map((line) => `${line}\n`).join('')];
}

function thrown<T extends Error>(fn: () => unknown, type: abstract new (...args: never[]) => T): T {
  try {
    fn();
  } catch (error) {
    assert.ok(error instanceof type, `expected ${type.name}, got ${String(error)}`);
    return error;
  }
  return assert.fail(`expected ${type.name} to be thrown`);
}

/** A `node_modules` folder holding the files `prepareComposition` copies. */
function fakeModules(modules: string): string {
  const gsap = path.join(modules, ...GSAP_FILE);
  mkdirSync(path.dirname(gsap), { recursive: true });
  writeFileSync(gsap, 'gsap');
  const fonts = path.join(modules, FONT_PACKAGE, 'files');
  mkdirSync(fonts, { recursive: true });
  for (const [name] of FALLBACK_FACES) writeFileSync(path.join(fonts, name), name);
  return modules;
}

function mediaTools(): MediaTools {
  return { ffmpeg: '/fake/bin/ffmpeg', ffprobe: '/fake/bin/ffprobe', version: '9.0.2' };
}

function renderTools(registry: string | null = null): RenderTools {
  return {
    node: '/fake/bin/node',
    nodeVersion: '26.13.1',
    npx: '/fake/bin/npx',
    npxCommand: ['/fake/bin/npx'],
    npm: '/fake/bin/npm',
    npmCommand: ['/fake/bin/npm'],
    registry,
    doctor: [],
  };
}

function info({
  duration = 6.0,
  hasAudio = true,
  width = 1920,
  height = 1080,
}: { duration?: number; hasAudio?: boolean; width?: number; height?: number } = {}): ClipInfo {
  return { duration, hasAudio, width, height };
}

function goodManifest(clipFiles: readonly string[], overrides: JsonObject = {}): JsonObject {
  return {
    schema_version: 2,
    title: 'Q3 Platform Highlights',
    date: '2026-09-10',
    clips: clipFiles.map((file, i) => ({
      file,
      created_by: `Dana Reyes ${i}`,
      about: `Clip ${i} walkthrough`,
    })),
    ...overrides,
  };
}

function clipsOf(raw: JsonObject): JsonObject[] {
  return raw['clips'] as JsonObject[];
}

function clipAt(raw: JsonObject, index: number): JsonObject {
  const clip = clipsOf(raw)[index];
  assert.ok(clip);
  return clip;
}

/** Temp dir with fake recording files; probes are injected, never run. */
class ClipFixture {
  readonly root: string;
  readonly clips: string[];

  constructor(clipNames: readonly string[] = ['a.mp4', 'b.mov']) {
    this.root = tempDir();
    this.clips = clipNames.map((name) => {
      const file = path.join(this.root, name);
      writeFileSync(file, 'fake');
      return file;
    });
  }

  validate(
    raw: JsonObject,
    { probe, infos }: { probe?: Probe; infos?: ClipInfo[] } = {}
  ): { manifest: Manifest; errors: string[] } {
    let chosen = probe ?? null;
    if (!chosen && infos) {
      const table = new Map(this.clips.map((file, i) => [realpathSync(file), infos[i]]));
      chosen = (file) => {
        const found = table.get(realpathSync(file));
        assert.ok(found, `no probe result for ${file}`);
        return found;
      };
    }
    return validateManifest(raw, { probe: chosen, baseDir: this.root });
  }

  manifest(infos: ClipInfo[] | null = null, overrides: JsonObject = {}): Manifest {
    const { manifest, errors } = this.validate(goodManifest(this.clips, overrides), {
      infos: infos ?? this.clips.map(() => info()),
    });
    assert.deepEqual(errors, []);
    return manifest;
  }

  cleanup(): void {
    rmSync(this.root, { recursive: true, force: true });
  }
}

test('escapeHtml matches Python html.escape with quote=True', () => {
  assert.equal(
    escapeHtml(`Tom & "Jerry's" <b>&amp;</b>`),
    'Tom &amp; &quot;Jerry&#x27;s&quot; &lt;b&gt;&amp;amp;&lt;/b&gt;'
  );
  assert.equal(escapeHtml('plain text'), 'plain text');
  assert.equal(escapeHtml(42), '42');
});

describe('media tools', () => {
  let root: string;
  beforeEach(() => {
    root = tempDir();
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  test('missing ffmpeg exits 2 with the install block', () => {
    const error = thrown(
      () => resolveMediaTools({ args: cliArgs(), sys: sysWith() }),
      ToolchainError
    );
    assert.equal(error.exitCode, EXIT_TOOLCHAIN);
    assert.match(error.message, /FFmpeg is missing/);
    assert.ok(error.message.includes('brew install ffmpeg'));
    assert.ok(error.message.includes(`hyperframes@${HYPERFRAMES_VERSION}`));
    assert.ok(!error.message.includes('ffmpeg-full'));
  });

  test('path ffmpeg and sibling ffprobe are found', () => {
    const ffmpeg = stubFfmpeg(path.join(root, 'bin'));
    const tools = resolveMediaTools({
      args: cliArgs(),
      sys: system({ env: {}, which: (name) => (name === 'ffmpeg' ? ffmpeg : null) }),
    });
    assert.equal(tools.ffmpeg, ffmpeg);
    assert.equal(tools.ffprobe, path.join(path.dirname(ffmpeg), 'ffprobe'));
    assert.equal(tools.version, '9.0.2');
  });

  test('flag outranks environment and path', () => {
    const flag = stubFfmpeg(path.join(root, 'flag'));
    const envBin = stubFfmpeg(path.join(root, 'env'));
    const pathBin = stubFfmpeg(path.join(root, 'path'));
    const tools = resolveMediaTools({
      args: cliArgs({ ffmpeg: flag }),
      sys: sysWith({ env: { TPM_HIGHLIGHTS_FFMPEG: envBin }, which: () => pathBin }),
      versionProbe: () => 'x',
    });
    assert.equal(tools.ffmpeg, flag);
  });

  test('environment outranks path', () => {
    const envBin = stubFfmpeg(path.join(root, 'env'));
    const pathBin = stubFfmpeg(path.join(root, 'path'));
    const tools = resolveMediaTools({
      args: cliArgs(),
      sys: sysWith({ env: { TPM_HIGHLIGHTS_FFMPEG: envBin }, which: () => pathBin }),
      versionProbe: () => 'x',
    });
    assert.equal(tools.ffmpeg, envBin);
  });

  test('relative ffmpeg flag is made absolute', () => {
    stubFfmpeg(path.join(root, 'bin'));
    const cwd = process.cwd();
    process.chdir(root);
    try {
      const tools = resolveMediaTools({
        args: cliArgs({ ffmpeg: 'bin/ffmpeg' }),
        sys: sysWith(),
        versionProbe: () => 'x',
      });
      assert.ok(path.isAbsolute(tools.ffmpeg));
    } finally {
      process.chdir(cwd);
    }
  });

  test('missing ffprobe exits 2', () => {
    const ffmpeg = makeExe({ directory: path.join(root, 'lonely'), name: 'ffmpeg' });
    const error = thrown(
      () =>
        resolveMediaTools({ args: cliArgs({ ffmpeg }), sys: sysWith(), versionProbe: () => 'x' }),
      ToolchainError
    );
    assert.ok(error.message.includes('ffprobe'));
  });

  test('ffmpeg version parses the banner', () => {
    const runner: Runner = () => result({ status: 0, stdout: 'ffmpeg version 7.1.1 Copyright' });
    assert.equal(ffmpegVersion('/x/ffmpeg', runner), '7.1.1');
  });
});

describe('render tools', () => {
  let root: string;
  let node: string;
  let npx: string;
  let npm: string;
  let env: Record<string, string>;
  beforeEach(() => {
    root = tempDir();
    node = makeExe({ directory: path.join(root, 'bin'), name: 'node' });
    npx = makeExe({ directory: path.join(root, 'bin'), name: 'npx' });
    npm = makeExe({ directory: path.join(root, 'bin'), name: 'npm' });
    env = { TPM_HIGHLIGHTS_NODE: node };
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  test('node version parses the v prefix', () => {
    assert.deepEqual(nodeVersion('node', new FakeRunner().run), [26, 13, 1]);
  });

  test('node version is none for garbage', () => {
    assert.equal(nodeVersion('node', new FakeRunner({ nodeVersion: 'nope' }).run), null);
  });

  test('current node and a passing doctor resolve', () => {
    const render = resolveRenderTools({ args: cliArgs(), sys: sysWith({ env }) });
    assert.equal(render.node, node);
    assert.equal(render.npx, npx);
    assert.deepEqual(render.npxCommand, [npx]);
    assert.equal(render.npm, npm);
    assert.deepEqual(render.npmCommand, [npm]);
    assert.equal(render.nodeVersion, '26.13.1');
    assert.deepEqual(
      render.doctor.map((row) => row.name),
      [...REQUIRED_DOCTOR_CHECKS]
    );
    assert.ok(render.doctor.every((row) => row.ok));
  });

  test('missing npm exits 2', () => {
    rmSync(npm);
    const error = thrown(
      () => resolveRenderTools({ args: cliArgs(), sys: sysWith({ env }) }),
      ToolchainError
    );
    assert.equal(error.exitCode, EXIT_TOOLCHAIN);
    assert.ok(error.message.includes('`npm` is missing'));
  });

  test('old node exits 2', () => {
    const error = thrown(
      () =>
        resolveRenderTools({
          args: cliArgs(),
          sys: sysWith({ env, runner: new FakeRunner({ nodeVersion: 'v20.11.0' }).run }),
        }),
      ToolchainError
    );
    assert.equal(error.exitCode, EXIT_TOOLCHAIN);
    assert.ok(error.message.includes('too old'));
  });

  test('missing node exits 2', () => {
    const error = thrown(
      () => resolveRenderTools({ args: cliArgs(), sys: sysWith() }),
      ToolchainError
    );
    assert.ok(error.message.includes('Node.js is missing'));
  });

  test('doctor is skipped on request', () => {
    const runner = new FakeRunner();
    const render = resolveRenderTools({
      args: cliArgs(),
      sys: sysWith({ env, runner: runner.run }),
      runDoctor: false,
    });
    assert.deepEqual(render.doctor, []);
    assert.ok(!runner.calls.some((call) => call.includes('doctor')));
  });

  test('missing chrome in doctor exits 2', () => {
    const runner = new FakeRunner({ doctor: doctorPayload({ Chrome: false }) });
    const error = thrown(
      () => resolveRenderTools({ args: cliArgs(), sys: sysWith({ env, runner: runner.run }) }),
      ToolchainError
    );
    assert.ok(error.message.includes('Chrome'));
  });

  test('npm auth failure suggests the registry flag', () => {
    const runner = new FakeRunner({
      doctor: '',
      doctorStderr: 'npm error code E401\nnpm error Incorrect or missing password.',
    });
    const error = thrown(
      () => resolveRenderTools({ args: cliArgs(), sys: sysWith({ env, runner: runner.run }) }),
      ToolchainError
    );
    assert.ok(error.message.includes('--npm-registry https://registry.npmjs.org'));
  });

  test('registry flag and env reach npx', () => {
    const runner = new FakeRunner();
    const render = resolveRenderTools({
      args: cliArgs({ npmRegistry: 'https://registry.npmjs.org' }),
      sys: sysWith({ env, runner: runner.run }),
    });
    assert.equal(render.registry, 'https://registry.npmjs.org');
    const doctorCall = runner.calls.find((call) => call.includes('doctor'));
    assert.deepEqual(doctorCall?.slice(1, 4), ['-y', '--registry', 'https://registry.npmjs.org']);
    assert.equal(
      npmRegistry(cliArgs(), { ...env, TPM_HIGHLIGHTS_NPM_REGISTRY: 'https://mirror.example' }),
      'https://mirror.example'
    );
    assert.equal(npmRegistry(cliArgs(), env), null);
  });

  test('node 25 is too old and node 26 is enough', () => {
    for (const [version, ok] of [
      ['v25.9.0', false],
      ['v26.0.0', true],
    ] as const) {
      const sys = sysWith({ env, runner: new FakeRunner({ nodeVersion: version }).run });
      if (ok)
        assert.equal(
          resolveRenderTools({ args: cliArgs(), sys, runDoctor: false }).nodeVersion,
          '26.0.0'
        );
      else {
        const error = thrown(
          () => resolveRenderTools({ args: cliArgs(), sys, runDoctor: false }),
          ToolchainError
        );
        assert.ok(error.message.includes(`Needed:  Node.js ${NODE_MIN_MAJOR}+`));
        assert.ok(error.message.includes('Node.js 26+:'));
      }
    }
  });

  test('the doctor call runs from the temp dir with the pinned package', () => {
    const runner = new FakeRunner();
    resolveRenderTools({ args: cliArgs(), sys: sysWith({ env, runner: runner.run }) });
    const index = runner.calls.findIndex((call) => call.includes('doctor'));
    assert.deepEqual(runner.calls[index], [
      npx,
      '-y',
      `hyperframes@${HYPERFRAMES_VERSION}`,
      'doctor',
      '--json',
    ]);
    assert.equal(runner.options[index]?.cwd, tmpdir());
  });
});

describe('windows toolchain', () => {
  const nodeDir = 'C:\\Program Files\\nodejs';
  const nodeExe = `${nodeDir}\\node.exe`;
  const npxCmd = `${nodeDir}\\npx.cmd`;
  const npxCli = `${nodeDir}\\node_modules\\npm\\bin\\npx-cli.js`;
  const npmCmd = `${nodeDir}\\npm.cmd`;
  const npmCli = `${nodeDir}\\node_modules\\npm\\bin\\npm-cli.js`;

  function windows(files: readonly string[], runner = new FakeRunner()): System {
    const present = new Set(files.map((file) => file.toLowerCase()));
    return sysWith({
      env: { TPM_HIGHLIGHTS_NODE: nodeExe },
      platform: 'win32',
      runner: runner.run,
      isFile: (file) => present.has(file.toLowerCase()),
    });
  }

  test('npx cmd is run through the npx cli script with the same node', () => {
    const runner = new FakeRunner();
    const render = resolveRenderTools({
      args: cliArgs(),
      sys: windows([nodeExe, npxCmd, npxCli, npmCmd, npmCli], runner),
    });
    assert.equal(render.node, nodeExe);
    assert.equal(render.npx, npxCmd);
    assert.deepEqual(render.npxCommand, [nodeExe, npxCli]);
    assert.equal(render.npm, npmCmd);
    assert.deepEqual(render.npmCommand, [nodeExe, npmCli]);
    const doctorCall = runner.calls.find((call) => call.includes('doctor'));
    assert.deepEqual(doctorCall, [
      nodeExe,
      npxCli,
      '-y',
      `hyperframes@${HYPERFRAMES_VERSION}`,
      'doctor',
      '--json',
    ]);
    assert.ok(runner.calls.every((call) => !call[0]?.toLowerCase().endsWith('.cmd')));
  });

  test('npx cmd without its cli script is reported as missing npx', () => {
    const error = thrown(
      () => resolveRenderTools({ args: cliArgs(), sys: windows([nodeExe, npxCmd]) }),
      ToolchainError
    );
    assert.ok(error.message.includes('`npx` is missing.'));
    assert.ok(error.message.includes('npx-cli.js'));
  });

  test('npm cmd without its cli script is reported as missing npm', () => {
    const error = thrown(
      () =>
        resolveRenderTools({ args: cliArgs(), sys: windows([nodeExe, npxCmd, npxCli, npmCmd]) }),
      ToolchainError
    );
    assert.ok(error.message.includes('`npm` is missing.'));
    assert.ok(error.message.includes('npm-cli.js'));
  });

  test('an npx exe on path is spawned directly', () => {
    const shim = 'C:\\tools\\npx.exe';
    const npmShim = 'C:\\tools\\npm.exe';
    const sys = {
      ...windows([nodeExe, shim, npmShim]),
      which: (name: string) => ({ npx: shim, npm: npmShim })[name] ?? null,
    };
    const render = resolveRenderTools({ args: cliArgs(), sys, runDoctor: false });
    assert.deepEqual(render.npxCommand, [shim]);
    assert.deepEqual(render.npmCommand, [npmShim]);
  });

  test('ffprobe exe beside ffmpeg exe is found', () => {
    const ffmpeg = 'C:\\ffmpeg\\bin\\ffmpeg.exe';
    const ffprobe = 'C:\\ffmpeg\\bin\\ffprobe.exe';
    const sys = { ...windows([ffmpeg, ffprobe]), env: { TPM_HIGHLIGHTS_FFMPEG: ffmpeg } };
    const tools = resolveMediaTools({ args: cliArgs(), sys, versionProbe: () => 'x' });
    assert.deepEqual([tools.ffmpeg, tools.ffprobe], [ffmpeg, ffprobe]);
  });

  test('path lookup on windows uses pathext and semicolons', () => {
    const which = pathWhich({
      env: { Path: 'C:\\Windows;C:\\Program Files\\nodejs', PATHEXT: '.COM;.EXE;.BAT;.CMD' },
      platform: 'win32',
      executable: (file) =>
        [nodeExe, npxCmd].some((known) => known.toLowerCase() === file.toLowerCase()),
    });
    assert.equal(which('node'), `${nodeDir}\\node.EXE`);
    assert.equal(which('npx'), `${nodeDir}\\npx.CMD`);
    assert.equal(which('npx.cmd'), npxCmd);
    assert.equal(which('ffmpeg'), null);
  });

  test('path lookup on posix uses colons and no extensions', () => {
    const which = pathWhich({
      env: { PATH: '/usr/bin:/opt/bin' },
      platform: 'linux',
      executable: (file) => file === '/opt/bin/node',
    });
    assert.equal(which('node'), '/opt/bin/node');
    assert.equal(which('npx'), null);
  });

  test('windows paths stay inside a root case insensitively and never cross drives', () => {
    const p = path.win32;
    assert.ok(isInside({ root: 'C:\\Clips', candidate: 'c:\\clips\\a.mp4', p }));
    assert.ok(isInside({ root: 'C:\\Clips', candidate: 'C:\\Clips', p }));
    assert.ok(!isInside({ root: 'C:\\Clips', candidate: 'C:\\Clips-outside\\a.mp4', p }));
    assert.ok(!isInside({ root: 'C:\\Clips', candidate: 'C:\\a.mp4', p }));
    assert.ok(!isInside({ root: 'C:\\Clips', candidate: 'D:\\Clips\\a.mp4', p }));
    assert.ok(!isInside({ root: '/clips', candidate: '/clips-outside/a.mp4', p: path.posix }));
    assert.ok(isInside({ root: '/clips', candidate: '/clips/..a.mp4', p: path.posix }));
  });

  test('the winget install plan quotes a windows path', () => {
    const winget = 'C:\\Users\\Dana\\AppData\\Local\\Microsoft\\WindowsApps\\winget.exe';
    const steps = installPlan(
      cliArgs(),
      sysWith({ platform: 'win32', which: (name) => (name === 'winget' ? winget : null) })
    );
    assert.equal(steps[1]?.argv[0], winget);
    assert.deepEqual(steps[1]?.argv.slice(1, 4), ['install', '--id', 'OpenJS.NodeJS.LTS']);
  });
});

describe('doctor and argv', () => {
  test('parse doctor keeps only required checks', () => {
    const rows = parseDoctor(DOCTOR_OK);
    assert.deepEqual(
      rows.map((r) => r.name),
      ['Node.js', 'FFmpeg', 'FFprobe', 'Chrome']
    );
    assert.ok(rows.every((r) => r.ok));
  });

  test('optional kokoro failure is ignored', () => {
    assert.ok(!parseDoctor(DOCTOR_OK).some((r) => r.name === 'TTS (Kokoro)'));
  });

  test('a missing required check is reported as failing', () => {
    const data = parseJson(
      DOCTOR_OK,
      hasFields<{ checks: { name: string }[] }>({
        checks: isArrayOf(hasFields<{ name: string }>({ name: isString })),
      }),
      'doctor payload'
    );
    data.checks = data.checks.filter((c) => c.name !== 'Chrome');
    const rows = new Map(parseDoctor(JSON.stringify(data)).map((r) => [r.name, r.ok]));
    assert.equal(rows.get('Chrome'), false);
  });

  test('parse doctor tolerates garbage', () => {
    assert.deepEqual(parseDoctor('not json'), []);
  });

  test('hyperframes argv pins the version', () => {
    assert.deepEqual(hyperframesArgv(renderTools(), 'check', '--json'), [
      '/fake/bin/npx',
      '-y',
      `hyperframes@${HYPERFRAMES_VERSION}`,
      'check',
      '--json',
    ]);
  });

  test('hyperframes argv with a registry', () => {
    const argv = hyperframesArgv(renderTools('https://registry.npmjs.org'), 'render');
    assert.deepEqual(argv.slice(0, 5), [
      '/fake/bin/npx',
      '-y',
      '--registry',
      'https://registry.npmjs.org',
      `hyperframes@${HYPERFRAMES_VERSION}`,
    ]);
  });

  test('render argv draft vs delivery', () => {
    const draft = renderArgv({ render: renderTools(), output: '/out/r.mp4', quality: 'draft' });
    const delivery = renderArgv({
      render: renderTools(),
      output: '/out/r.mp4',
      quality: 'delivery',
    });
    const after = (argv: string[], flag: string): string | undefined =>
      argv[argv.indexOf(flag) + 1];
    assert.equal(after(draft, '--quality'), 'draft');
    assert.equal(after(draft, '--video-frame-format'), 'jpg');
    assert.equal(after(delivery, '--quality'), 'delivery');
    assert.equal(after(delivery, '--video-frame-format'), 'png');
    assert.equal(after(delivery, '--output'), '/out/r.mp4');
  });

  test('check argv asks for json', () => {
    assert.deepEqual(checkArgv(renderTools()).slice(-2), ['check', '--json']);
  });

  test('the hyperframes pin is a plain semver that renovate can bump', () => {
    assert.match(HYPERFRAMES_VERSION, /^\d+\.\d+\.\d+$/);
    assert.match(SCRIPT_TEXT, /^export const HYPERFRAMES_VERSION = '\d+\.\d+\.\d+';$/m);
    assert.ok(
      !/hyperframes(?!@\$\{HYPERFRAMES_VERSION\})@/.test(
        SCRIPT_TEXT.replaceAll('hyperframes@${HYPERFRAMES_VERSION}', '')
      )
    );
  });
});

describe('install', () => {
  let root: string;
  let bin: string;
  beforeEach(() => {
    root = tempDir();
    bin = path.join(root, 'bin');
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  function readyEnv(): Record<string, string> {
    const ffmpeg = stubFfmpeg(bin);
    const node = makeExe({ directory: bin, name: 'node' });
    makeExe({ directory: bin, name: 'npx' });
    makeExe({ directory: bin, name: 'npm' });
    return { TPM_HIGHLIGHTS_FFMPEG: ffmpeg, TPM_HIGHLIGHTS_NODE: node };
  }

  const brew: Which = (name) => (name === 'brew' ? '/opt/homebrew/bin/brew' : null);
  const apt: Which = (name) => (name === 'apt-get' ? '/usr/bin/apt-get' : null);

  test('nothing missing means no steps', () => {
    const steps = installPlan(cliArgs(), sysWith({ env: readyEnv(), platform: 'darwin' }));
    assert.deepEqual(steps, []);
  });

  test('only chrome is installed when only chrome is missing', () => {
    const runner = new FakeRunner({ doctor: doctorPayload({ Chrome: false }) });
    const steps = installPlan(
      cliArgs(),
      sysWith({ env: readyEnv(), runner: runner.run, platform: 'darwin' })
    );
    assert.deepEqual(
      steps.map((s) => s.item),
      ['HyperFrames Chrome']
    );
    assert.deepEqual(steps[0]?.argv.slice(-2), ['browser', 'ensure']);
    assert.ok(!steps[0]?.needsSudo);
  });

  test('macos installs plain ffmpeg and node with brew', () => {
    const steps = installPlan(cliArgs(), sysWith({ which: brew, platform: 'darwin' }));
    assert.deepEqual(
      steps.map((s) => s.item),
      ['FFmpeg', 'Node.js', 'HyperFrames']
    );
    assert.deepEqual(steps[0]?.argv, ['/opt/homebrew/bin/brew', 'install', 'ffmpeg']);
    assert.deepEqual(steps[1]?.argv, ['/opt/homebrew/bin/brew', 'install', 'node']);
    assert.ok(steps.every((s) => !s.needsSudo));
  });

  test('node install forwards the npm registry to hyperframes', () => {
    const steps = installPlan(
      cliArgs({ npmRegistry: 'https://registry.npmjs.org' }),
      sysWith({ which: brew, platform: 'darwin' })
    );
    const hyperframes = steps.at(-1)?.argv ?? [];
    assert.equal(hyperframes[0], 'npx');
    assert.ok(hyperframes.includes('--registry'));
    assert.ok(hyperframes.includes('https://registry.npmjs.org'));
    assert.ok(hyperframes.includes(`hyperframes@${HYPERFRAMES_VERSION}`));
  });

  test('linux apt needs sudo so run install stops before running', () => {
    const runner = new FakeRunner();
    const sys = sysWith({ which: apt, runner: runner.run, platform: 'linux' });
    const steps = installPlan(cliArgs(), sys);
    assert.ok(steps[0]?.needsSudo);
    assert.deepEqual(steps[0]?.argv.slice(0, 2), ['sudo', 'apt-get']);
    runner.calls.length = 0;
    const out: string[] = [];
    const error = thrown(
      () => runInstall(cliArgs(), { emit: (line) => out.push(line), sys }),
      ToolchainError
    );
    assert.ok(error.message.includes('needs administrator rights (sudo)'));
    assert.ok(error.message.includes('sudo apt-get install -y ffmpeg'));
    assert.deepEqual(runner.calls, []);
  });

  test('dry run prints the plan and runs nothing', () => {
    const runner = new FakeRunner();
    const out: string[] = [];
    const code = runInstall(cliArgs(), {
      emit: (line) => out.push(line),
      dryRun: true,
      sys: sysWith({ which: brew, runner: runner.run, platform: 'darwin' }),
    });
    assert.equal(code, EXIT_OK);
    const report = out.join('\n');
    assert.ok(report.includes('nothing has been run'));
    assert.ok(report.includes('/opt/homebrew/bin/brew install ffmpeg'));
    assert.ok(report.includes('/opt/homebrew/bin/brew install node'));
    assert.ok(report.includes('hyperframes@'));
    assert.ok(!runner.calls.some((call) => call.includes('install')));
  });

  test('dry run names the winget agreements', () => {
    const runner = new FakeRunner();
    const out: string[] = [];
    runInstall(cliArgs(), {
      emit: (line) => out.push(line),
      dryRun: true,
      sys: sysWith({
        which: (name) => (name === 'winget' ? 'C:/winget.exe' : null),
        runner: runner.run,
        platform: 'win32',
      }),
    });
    const report = out.join('\n');
    assert.ok(report.includes('--accept-package-agreements --accept-source-agreements'));
    assert.ok(report.includes('accepts the winget package and source agreements'));
    assert.ok(!runner.calls.some((call) => call.includes('install')));
  });

  test('dry run flags sudo steps without raising', () => {
    const runner = new FakeRunner();
    const out: string[] = [];
    const code = runInstall(cliArgs(), {
      emit: (line) => out.push(line),
      dryRun: true,
      sys: sysWith({ which: apt, runner: runner.run, platform: 'linux' }),
    });
    assert.equal(code, EXIT_OK);
    const report = out.join('\n');
    assert.ok(report.includes('sudo apt-get install -y ffmpeg'));
    assert.ok(report.includes('needs administrator rights (sudo)'));
    assert.ok(!runner.calls.some((call) => call.includes('install')));
  });

  test('dry run with nothing missing says so', () => {
    const out: string[] = [];
    runInstall(cliArgs(), {
      emit: (line) => out.push(line),
      dryRun: true,
      sys: sysWith({ env: readyEnv(), platform: 'darwin' }),
    });
    assert.deepEqual(out, ['tpm-highlights-video: nothing to install']);
  });

  test('cli install dry run reaches the plan only', () => {
    const runner = new FakeRunner();
    const out: string[] = [];
    const code = main(['--install', '--dry-run'], {
      env: {},
      which: brew,
      runner: runner.run,
      platform: 'darwin',
      out: (line) => out.push(line),
    });
    assert.equal(code, EXIT_OK);
    assert.ok(out.join('\n').includes('--install would run (nothing has been run)'));
    assert.deepEqual(runner.calls, []);
  });

  test('macos without brew explains what is needed', () => {
    const error = thrown(
      () => installPlan(cliArgs(), sysWith({ platform: 'darwin' })),
      ToolchainError
    );
    assert.ok(error.message.includes('Homebrew'));
  });

  test('linux takes node from nvm, which only the user can run', () => {
    const runner = new FakeRunner();
    const env = { TPM_HIGHLIGHTS_FFMPEG: stubFfmpeg(bin) };
    const sys = sysWith({ env, which: apt, runner: runner.run, platform: 'linux' });
    const steps = installPlan(cliArgs(), sys);
    assert.deepEqual(
      steps.map((s) => [s.item, s.argv, s.needsShell ?? false]),
      [
        ['Node.js', ['nvm', 'install', '26'], true],
        [
          'HyperFrames',
          ['npx', '-y', `hyperframes@${HYPERFRAMES_VERSION}`, 'browser', 'ensure'],
          false,
        ],
      ]
    );
    runner.calls.length = 0;
    const error = thrown(
      () => runInstall(cliArgs(), { emit: () => undefined, sys }),
      ToolchainError
    );
    assert.ok(error.message.includes('needs nvm'));
    assert.ok(error.message.includes('Ask the user to run:  nvm install 26'));
    assert.deepEqual(
      runner.calls.map((call) => call.slice(1)),
      [['-hide_banner', '-version']]
    );
  });

  test('run install runs each missing step from the temp dir and reports the toolchain', () => {
    const env = readyEnv();
    const calls: string[][] = [];
    const doctorRunner = new FakeRunner({ doctor: doctorPayload({ Chrome: false }) });
    let installed = false;
    const runner: Runner = (argv, options) => {
      calls.push([...argv]);
      if (argv.includes('ensure')) {
        installed = true;
        assert.equal(options?.cwd, tmpdir());
        assert.equal(options?.stdout, 'inherit');
        return result({ status: 0 });
      }
      if (argv.includes('doctor') && installed) return result({ status: 0, stdout: DOCTOR_OK });
      return doctorRunner.run(argv, options);
    };
    const out: string[] = [];
    const code = runInstall(cliArgs(), {
      emit: (line) => out.push(line),
      sys: sysWith({ env, runner, platform: 'darwin' }),
    });
    assert.equal(code, EXIT_OK);
    assert.equal(out[0], 'tpm-highlights-video: installing HyperFrames Chrome');
    assert.ok(out.at(-1)?.startsWith('tpm-highlights-video: toolchain OK'));
  });

  test('a failing or unstartable installer exits 2', () => {
    const brewSys = (runner: Runner): System =>
      sysWith({ which: brew, runner, platform: 'darwin' });
    const failing = thrown(
      () =>
        runInstall(cliArgs(), { emit: () => undefined, sys: brewSys(() => result({ status: 1 })) }),
      ToolchainError
    );
    assert.ok(failing.message.includes('installing FFmpeg exited 1'));
    const unstartable = thrown(
      () =>
        runInstall(cliArgs(), {
          emit: () => undefined,
          sys: brewSys(() => {
            throw new SpawnError('brew: ENOENT');
          }),
        }),
      ToolchainError
    );
    assert.ok(unstartable.message.includes('could not start the installer: brew: ENOENT'));
  });
});

describe('cli', () => {
  test('unknown flag exits manifest not toolchain', () => {
    const [code] = quietMain(['--no-such-flag']);
    assert.equal(code, EXIT_MANIFEST);
  });

  test('missing manifest flag exits three', () => {
    const [code, err] = quietMain([]);
    assert.equal(code, EXIT_MANIFEST);
    assert.ok(err.includes('--manifest is required'));
  });

  test('check prints the toolchain report', () => {
    const root = tempDir();
    try {
      const ffmpeg = stubFfmpeg(path.join(root, 'bin'));
      const node = makeExe({ directory: path.join(root, 'bin'), name: 'node' });
      makeExe({ directory: path.join(root, 'bin'), name: 'npx' });
      makeExe({ directory: path.join(root, 'bin'), name: 'npm' });
      const out: string[] = [];
      const code = main(['--check'], {
        env: { TPM_HIGHLIGHTS_FFMPEG: ffmpeg, TPM_HIGHLIGHTS_NODE: node },
        which: noWhich,
        runner: new FakeRunner().run,
        out: (line) => out.push(line),
      });
      assert.equal(code, EXIT_OK);
      const report = out.join('\n');
      assert.ok(report.includes('toolchain OK'));
      assert.ok(report.includes(`hyperframes:   ${HYPERFRAMES_VERSION}`));
      assert.ok(report.includes('doctor Chrome:'));
      assert.ok(report.includes(`npm:           ${path.join(root, 'bin', 'npm')}`));
      assert.match(report, new RegExp(`build deps: {4}${PINS_PATTERN.source}`));
      assert.ok(report.includes('brand font:'));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('list clips prints video files sorted and skips nested dirs', () => {
    const root = tempDir();
    try {
      for (const name of ['b.MOV', 'a.mp4', 'notes.txt', 'c.webm']) {
        writeFileSync(path.join(root, name), 'x');
      }
      mkdirSync(path.join(root, 'nested'));
      writeFileSync(path.join(root, 'nested', 'd.mp4'), 'x');
      const out: string[] = [];
      assert.equal(main(['--list-clips', root], { out: (line) => out.push(line) }), EXIT_OK);
      assert.deepEqual(
        out.map((p) => path.basename(p)),
        ['a.mp4', 'b.MOV', 'c.webm']
      );
      assert.ok(out.every((p) => path.isAbsolute(p)));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('list clips empty folder exits three', () => {
    const root = tempDir();
    try {
      const [code, err] = quietMain(['--list-clips', root]);
      assert.equal(code, EXIT_MANIFEST);
      assert.ok(err.includes('no video files'));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('list clips missing folder exits three', () => {
    const [code] = quietMain(['--list-clips', '/definitely/not/here']);
    assert.equal(code, EXIT_MANIFEST);
  });

  test('help goes to stdout and exits 0', () => {
    for (const flag of ['--help', '-h', '-vh']) {
      const out: string[] = [];
      const [code, err] = quietMain([flag], { out: (line) => out.push(line) });
      assert.equal(code, EXIT_OK, flag);
      assert.equal(err, '');
      assert.ok(out.join('\n').startsWith('usage: assemble.ts [-h] [--manifest MANIFEST]'));
    }
  });

  test('argparse spellings parse as they did in python', () => {
    const parsed = (argv: string[]): Args => {
      const args = parseArgs(argv);
      assert.notEqual(args, 'help');
      return args as Args;
    };
    assert.equal(parsed(['--man=x.json']).manifest, 'x.json');
    assert.equal(parsed(['--manifest=a=b']).manifest, 'a=b');
    assert.equal(parsed(['--quality=draft']).quality, 'draft');
    assert.equal(parsed(['--qual', 'draft']).quality, 'draft');
    assert.equal(parsed(['--manifest', 'a', '--manifest', 'b']).manifest, 'b');
    assert.equal(parsed(['--manifest', '-5']).manifest, '-5');
    assert.equal(parsed(['--manifest', '-a b']).manifest, '-a b');
    assert.equal(parsed(['--manifest', '-']).manifest, '-');
    assert.equal(parsed(['--output-dir', '']).outputDir, '');
    const flags = parsed([
      '-vv',
      '--chec',
      '--keep',
      '--valid',
      '--dry',
      '--snap',
      '--forc',
      '--inst',
    ]);
    assert.deepEqual(
      [
        flags.verbose,
        flags.check,
        flags.keepIntermediates,
        flags.validateOnly,
        flags.dryRun,
        flags.snapshots,
        flags.force,
        flags.install,
      ],
      [true, true, true, true, true, true, true, true]
    );
  });

  test('argparse errors keep their python wording and exit three', () => {
    const cases: [string[], string][] = [
      [['-vx'], "argument -v/--verbose: ignored explicit argument 'x'"],
      [['-v='], "argument -v/--verbose: ignored explicit argument ''"],
      [
        ['--help', '--output', 'x'],
        'ambiguous option: --output could match --output-dir, --output-name',
      ],
      [['--output=x'], 'ambiguous option: --output=x could match --output-dir, --output-name'],
      [
        ['--quality', "it's"],
        `argument --quality: invalid choice: "it's" (choose from 'draft', 'delivery')`,
      ],
      [['--ffmpeg', '--'], 'argument --ffmpeg: expected one argument'],
      [['--ffmpeg', '--nope'], 'argument --ffmpeg: expected one argument'],
      [['-x'], 'unrecognized arguments: -x'],
      [['a', 'b'], 'unrecognized arguments: a b'],
    ];
    for (const [argv, message] of cases) {
      const [code, err] = quietMain(argv);
      assert.equal(code, EXIT_MANIFEST, argv.join(' '));
      assert.ok(err.startsWith('usage: assemble.ts '), argv.join(' '));
      assert.ok(err.endsWith(`tpm-highlights-video: ${message}\n`), `${argv.join(' ')}: ${err}`);
    }
  });

  test('the command line runs as a node script and sets the exit code', async () => {
    const { spawnSync } = await import('node:child_process');
    const script = path.join(import.meta.dirname, '..', 'scripts', 'assemble.ts');
    const help = spawnSync(process.execPath, [script, '--help'], { encoding: 'utf8' });
    assert.equal(help.status, 0, help.stderr);
    assert.ok(help.stdout.startsWith('usage: assemble.ts'));
    const bad = spawnSync(process.execPath, [script, '--nope'], { encoding: 'utf8' });
    assert.equal(bad.status, 3);
    assert.ok(bad.stderr.endsWith('tpm-highlights-video: unrecognized arguments: --nope\n'));
  });
});

describe('manifest validation', () => {
  let fx: ClipFixture;
  beforeEach(() => {
    fx = new ClipFixture();
  });
  afterEach(() => fx.cleanup());

  test('every defect is reported in one run', () => {
    const raw = {
      title: '',
      date: '10/09/2026',
      theme: 'neon',
      music: 5,
      clips: [{ file: '', created_by: '', about: '' }, 'nope'],
    };
    const joined = fx.validate(raw).errors.join('\n');
    for (const needle of [
      'title is required',
      'date must be YYYY-MM-DD',
      'theme must be one of light, dark',
      'music must be true or false',
      'created_by is required',
      'about is required',
      'file is required',
      'clip 2: each clip must be an object',
    ]) {
      assert.ok(joined.includes(needle), needle);
    }
  });

  test('empty clip list is rejected', () => {
    assert.ok(fx.validate(goodManifest([])).errors.includes('at least one clip is required'));
  });

  test('missing and unsupported files are rejected', () => {
    const text = path.join(fx.root, 'notes.txt');
    writeFileSync(text, 'x');
    const { errors } = fx.validate(goodManifest([path.join(fx.root, 'gone.mp4'), text]));
    assert.ok(errors.some((e) => e.includes('file not found')));
    assert.ok(errors.some((e) => e.includes('unsupported file type .txt')));
  });

  test('relative clip paths resolve against the manifest dir', () => {
    const { manifest, errors } = fx.validate(goodManifest(['a.mp4', 'b.mov']));
    assert.deepEqual(errors, []);
    assert.equal(manifest.clips[0]?.file, realpathSync(path.join(fx.root, 'a.mp4')));
  });

  test('clip paths cannot leave the manifest directory', () => {
    const outside = `${fx.root}-outside`;
    mkdirSync(outside);
    try {
      const secret = path.join(outside, 'secret.mp4');
      writeFileSync(secret, 'x');
      const second = fx.clips[1] ?? '';
      const escaped = fx.validate(
        goodManifest([path.join('..', path.basename(outside), 'secret.mp4'), second])
      ).errors;
      assert.ok(escaped.some((e) => e.includes('manifest directory')));
      const absolute = fx.validate(goodManifest([secret, second])).errors;
      assert.ok(absolute.some((e) => e.includes('manifest directory')));
      const link = path.join(fx.root, 'linked.mp4');
      symlinkSync(secret, link);
      const linked = fx.validate(goodManifest([link, second])).errors;
      assert.ok(linked.some((e) => e.includes('manifest directory')));
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  });

  test('more than twelve clips is rejected', () => {
    const files = Array.from({ length: 13 }, (_, index) => {
      const file = path.join(fx.root, `extra-${index}.mp4`);
      writeFileSync(file, 'x');
      return file;
    });
    assert.ok(fx.validate(goodManifest(files)).errors.some((e) => e.includes('at most 12')));
  });

  test('a short about line is its own pill', () => {
    const manifest = fx.manifest();
    const clip = manifest.clips[0];
    assert.ok(clip);
    assert.equal(pillLabel(clip), 'Clip 0 walkthrough');
    assert.ok(!('pill' in clipToDict(clip)));
  });

  test('an about line too long for a pill needs a pill label', () => {
    const raw = goodManifest(fx.clips);
    clipAt(raw, 1)['about'] = 'Row labels column configuration in Data Transformation';
    const { errors } = fx.validate(raw);
    assert.equal(errors.length, 1);
    assert.ok(
      errors[0]?.includes('clip 2: about is 54 characters, too long for its title-card pill')
    );
    assert.ok(errors[0]?.includes('pill label of 30 characters or fewer'));
  });

  test('a pill label replaces the about line on the title card', () => {
    const raw = goodManifest(fx.clips);
    clipAt(raw, 1)['about'] = 'Row labels column configuration in Data Transformation';
    clipAt(raw, 1)['pill'] = '  Row labels   column config ';
    const { manifest, errors } = fx.validate(raw, { infos: [info(), info()] });
    assert.deepEqual(errors, []);
    const clip = manifest.clips[1];
    assert.ok(clip);
    assert.equal(pillLabel(clip), 'Row labels column config');
    assert.equal(clipToDict(clip)['pill'], 'Row labels column config');
  });

  test('a pill label over the limit is rejected', () => {
    const raw = goodManifest(fx.clips);
    clipAt(raw, 0)['pill'] = 'Data Transformation row labels column';
    assert.deepEqual(fx.validate(raw).errors, [
      'clip 1: pill is 37 characters; the title-card pill holds 30 (ask for a shorter label)',
    ]);
  });

  test('a short clip cannot fit the lower third', () => {
    const { errors } = fx.validate(goodManifest(fx.clips), {
      infos: [info({ duration: 1.2 }), info()],
    });
    assert.ok(errors.some((e) => e.includes('too short for the lower third')));
  });

  test('v1 manifest upgrades to light theme without music', () => {
    const { manifest, errors } = fx.validate(goodManifest(fx.clips, { schema_version: 1 }));
    assert.deepEqual(errors, []);
    assert.equal(manifest.theme, 'light');
    assert.equal(manifest.music, false);
    assert.equal(manifestToDict(manifest)['schema_version'], SCHEMA_VERSION);
    assert.deepEqual(manifest.timing, {
      title_seconds: 4.0,
      section_seconds: 2.2,
      lower_third_in: 0.3,
      lower_third_out: 3.5,
      lower_third_fade: 0.25,
      transition_seconds: 0.4,
      end_slate_seconds: 2.0,
    });
  });

  test('v1 timing overrides apply on top of v1 defaults', () => {
    const { manifest, errors } = fx.validate(
      goodManifest(fx.clips, { schema_version: 1, timing: { title_seconds: 6 } })
    );
    assert.deepEqual(errors, []);
    assert.equal(manifest.timing.title_seconds, 6.0);
    assert.equal(manifest.timing.end_slate_seconds, 2.0);
  });

  test('newer schema is rejected', () => {
    const { errors } = fx.validate(goodManifest(fx.clips, { schema_version: 3 }));
    assert.ok(errors.some((e) => e.includes('schema_version 3 is newer')));
  });

  test('boolean schema version is rejected', () => {
    const { errors } = fx.validate(goodManifest(fx.clips, { schema_version: true }));
    assert.ok(errors.includes('schema_version must be a positive integer'));
  });

  test('theme is case insensitive', () => {
    const { manifest, errors } = fx.validate(goodManifest(fx.clips, { theme: ' Dark ' }));
    assert.deepEqual(errors, []);
    assert.equal(manifest.theme, 'dark');
  });

  test('music accepts booleans and yes no strings', () => {
    assert.equal(fx.validate(goodManifest(fx.clips, { music: true })).manifest.music, true);
    assert.equal(fx.validate(goodManifest(fx.clips, { music: 'yes' })).manifest.music, true);
    assert.equal(fx.validate(goodManifest(fx.clips, { music: 'off' })).manifest.music, false);
  });

  test('title card is always on even when manifest says false', () => {
    const { manifest, errors } = fx.validate(goodManifest(fx.clips, { title_card: false }));
    assert.deepEqual(errors, []);
    assert.equal(manifest.titleCard, true);
  });

  test('blank created by is rejected', () => {
    const raw = goodManifest(fx.clips);
    clipAt(raw, 0)['created_by'] = '   ';
    assert.ok(
      fx.validate(raw).errors.includes('clip 1: created_by is required (who made this clip?)')
    );
  });

  test('overlong fields are rejected', () => {
    const raw = goodManifest(fx.clips, { title: 'x'.repeat(121) });
    clipAt(raw, 0)['about'] = 'y'.repeat(241);
    clipAt(raw, 1)['created_by'] = 'z'.repeat(81);
    const joined = fx.validate(raw).errors.join('\n');
    assert.ok(joined.includes('title must be 120 characters or fewer'));
    assert.ok(joined.includes('about must be 240 characters or fewer'));
    assert.ok(joined.includes('created_by must be 80 characters or fewer'));
    assert.ok(!joined.includes('title-card pill'));
  });

  test('probed short clip is rejected', () => {
    const { errors } = fx.validate(goodManifest(fx.clips), {
      infos: [info({ duration: 0.5 }), info()],
    });
    assert.ok(errors.some((e) => e.includes('too short')));
  });

  test('probe failure is reported per clip', () => {
    const probe: Probe = () => {
      throw new RenderError('ffprobe failed for it');
    };
    const { errors } = fx.validate(goodManifest(fx.clips), { probe });
    assert.equal(errors.filter((e) => e.includes('ffprobe failed')).length, 2);
  });

  test('probe results are kept on the manifest', () => {
    const manifest = fx.manifest([info({ duration: 4.0 }), info({ duration: 7.0 })]);
    assert.deepEqual(
      manifest.clipInfos.map((i) => i.duration),
      [4.0, 7.0]
    );
  });

  test('manifest validated without a probe has no clip infos', () => {
    const { manifest, errors } = fx.validate(goodManifest(fx.clips));
    assert.deepEqual(errors, []);
    assert.deepEqual(manifest.clipInfos, []);
  });

  test('happy path fills v2 defaults and derives the slug', () => {
    const manifest = fx.manifest();
    assert.equal(manifest.slug, 'q3-platform-highlights');
    assert.equal(manifest.timing.title_seconds, 5.0);
    assert.equal(manifest.timing.transition_seconds, 0.6);
    assert.equal(manifest.audio.target_i, -16.0);
    assert.ok(manifest.lowerThirds && manifest.sectionCards);
  });

  test('every documented v2 default is pinned', () => {
    const manifest = fx.manifest();
    assert.deepEqual(
      { ...manifest.timing },
      {
        title_seconds: 5.0,
        section_seconds: 2.5,
        lower_third_in: 0.6,
        lower_third_out: 5.0,
        lower_third_fade: 0.3,
        transition_seconds: 0.6,
        end_slate_seconds: 5.0,
      }
    );
    assert.deepEqual(
      { ...manifest.audio },
      { target_i: -16.0, target_tp: -1.5, target_lra: 11.0, fade_seconds: 0.2 }
    );
    assert.deepEqual(
      [
        manifest.titleCard,
        manifest.sectionCards,
        manifest.lowerThirds,
        manifest.music,
        manifest.theme,
      ],
      [true, true, true, false, 'light']
    );
  });

  test('explicit v1 timing is honoured', () => {
    const manifest = fx.manifest(null, { timing: { title_seconds: 4.0, section_seconds: 2.2 } });
    assert.equal(manifest.timing.title_seconds, 4.0);
    assert.equal(manifest.timing.section_seconds, 2.2);
  });

  test('manifest round trips with theme music and trims', () => {
    const raw = goodManifest(fx.clips, { theme: 'dark', music: true });
    clipAt(raw, 0)['in'] = 1.5;
    const { manifest, errors } = fx.validate(raw);
    assert.deepEqual(errors, []);
    const data = manifestToDict(manifest);
    const clips = data['clips'] as JsonObject[];
    assert.equal(data['theme'], 'dark');
    assert.equal(data['music'], true);
    assert.equal(clips[0]?.['in'], 1.5);
    assert.ok(!('out' in (clips[0] ?? {})));
    assert.ok(!('in' in (clips[1] ?? {})));
    const again = fx.validate(parseJson(JSON.stringify(data), isRecord, 'manifest copy'));
    assert.deepEqual(again.errors, []);
    assert.deepEqual(manifestToDict(again.manifest)['clips'], data['clips']);
  });

  test('load manifest reports unreadable json', () => {
    const file = path.join(fx.root, 'manifest.json');
    writeFileSync(file, '{not json', 'utf8');
    thrown(() => loadManifest(file), ManifestError);
  });

  test('load manifest requires an object', () => {
    const file = path.join(fx.root, 'manifest.json');
    writeFileSync(file, '[]', 'utf8');
    thrown(() => loadManifest(file), ManifestError);
  });

  test('slugify collapses punctuation and whitespace', () => {
    assert.equal(slugify('  Q3: Platform — Highlights!! '), 'q3-platform-highlights');
    assert.equal(slugify('!!!'), 'highlights');
  });

  test('a derived slug stays within the 64 character limit', () => {
    const manifest = fx.manifest(null, { title: 'Quarterly platform highlights '.repeat(4) });
    assert.ok(manifest.slug.length <= 64);
    assert.match(manifest.slug, /^[a-z0-9-]+$/);
  });

  test('a slug cut at a hyphen does not end with one', () => {
    const slug = slugify(`${'a'.repeat(63)} bc`);
    assert.equal(slug, 'a'.repeat(63));
    assert.ok(!slug.endsWith('-'));
  });

  test('a manifest supplied slug cannot escape the output root', () => {
    const manifest = fx.manifest(null, { slug: '../../etc/passwd' });
    assert.ok(!manifest.slug.includes('/'));
    assert.ok(!manifest.slug.includes('..'));
  });

  test('nan and infinity timing values are rejected', () => {
    // JSON has no NaN or Infinity, so these arrive as the strings Python's float() accepts.
    let { errors } = fx.validate(goodManifest(fx.clips, { timing: { title_seconds: 'nan' } }));
    assert.ok(errors.includes('timing.title_seconds must be a positive number'));
    ({ errors } = fx.validate(goodManifest(fx.clips, { timing: { end_slate_seconds: 'inf' } })));
    assert.ok(errors.includes('timing.end_slate_seconds must be a positive number'));
    ({ errors } = fx.validate(goodManifest(fx.clips, { timing: { title_seconds: Number.NaN } })));
    assert.ok(errors.includes('timing.title_seconds must be a positive number'));
  });

  test('infinite audio targets are rejected', () => {
    let { errors } = fx.validate(goodManifest(fx.clips, { audio: { target_i: '-inf' } }));
    assert.ok(errors.includes('audio.target_i must be a finite number'));
    ({ errors } = fx.validate(goodManifest(fx.clips, { audio: { target_i: -Infinity } })));
    assert.ok(errors.includes('audio.target_i must be a finite number'));
  });

  test('an oversized lower third fade is rejected', () => {
    const raw = goodManifest(fx.clips, {
      timing: { lower_third_in: 1.0, lower_third_out: 2.0, lower_third_fade: 0.6 },
    });
    assert.ok(fx.validate(raw).errors.some((e) => e.includes('lower_third_fade must fit twice')));
  });

  test('transition longer than the shortest card is rejected', () => {
    const { errors } = fx.validate(goodManifest(fx.clips, { timing: { transition_seconds: 2.6 } }));
    assert.ok(errors.some((e) => e.includes('timing.transition_seconds must be < 2.5')));
  });

  test('transition is checked against trimmed clip lengths', () => {
    const raw = goodManifest(fx.clips, { timing: { transition_seconds: 1.4 } });
    Object.assign(clipAt(raw, 0), { in: 0.0, out: 1.2 });
    const { errors } = fx.validate(raw, { infos: [info(), info()] });
    assert.ok(errors.some((e) => e.includes('timing.transition_seconds must be < 1.2')));
  });

  test('text limits count characters, not utf-16 units', () => {
    const raw = goodManifest(fx.clips, { title: '🎬'.repeat(120) });
    clipAt(raw, 0)['pill'] = '🎬'.repeat(30);
    assert.deepEqual(fx.validate(raw).errors, []);
    clipAt(raw, 0)['pill'] = '🎬'.repeat(31);
    assert.ok(fx.validate(raw).errors[0]?.startsWith('clip 1: pill is 31 characters'));
  });

  test('dates follow python strptime', () => {
    const valid = ['2026-09-10', '2026-9-1', '2024-02-29', '0001-01-01', ' 2026-09-10 '];
    const invalid = [
      '2026-02-30',
      '2025-02-29',
      '26-09-10',
      '2026-13-01',
      '2026-09-10x',
      '0000-01-01',
    ];
    for (const date of valid) {
      assert.deepEqual(fx.validate(goodManifest(fx.clips, { date })).errors, [], date);
    }
    for (const date of invalid) {
      assert.ok(
        fx.validate(goodManifest(fx.clips, { date })).errors.includes('date must be YYYY-MM-DD'),
        date
      );
    }
  });

  test('numbers in strings parse like python float', () => {
    const raw = goodManifest(fx.clips, { timing: { title_seconds: ' 4_0e-1 ' } });
    assert.equal(fx.validate(raw).manifest.timing.title_seconds, 4.0e-1 * 10);
    for (const bad of ['', '0x10', '1,5', 'five']) {
      const { errors } = fx.validate(goodManifest(fx.clips, { audio: { target_i: bad } }));
      assert.ok(errors.includes('audio.target_i must be a number'), bad);
    }
    assert.equal(
      fx.validate(goodManifest(fx.clips, { audio: { target_i: true } })).manifest.audio.target_i,
      1
    );
  });

  test('a crlf manifest file reads like an lf one', () => {
    const file = path.join(fx.root, 'manifest.json');
    const raw = goodManifest(['a.mp4', 'b.mov'], { title: 'Q3\r\nPlatform' });
    writeFileSync(file, JSON.stringify(raw, null, 2).replaceAll('\n', '\r\n'), 'utf8');
    const loaded = loadManifest(file);
    assert.deepEqual(loaded, raw);
    const pill = goodManifest(fx.clips);
    clipAt(pill, 0)['pill'] = ' Tenant\r\nonboarding\r\n';
    const clip = fx.validate(pill).manifest.clips[0];
    assert.ok(clip);
    assert.equal(pillLabel(clip), 'Tenant onboarding');
  });
});

describe('trim', () => {
  let fx: ClipFixture;
  beforeEach(() => {
    fx = new ClipFixture();
  });
  afterEach(() => fx.cleanup());

  test('negative and non numeric trims are rejected before probing', () => {
    const raw = goodManifest(fx.clips);
    clipAt(raw, 0)['in'] = -1;
    clipAt(raw, 1)['out'] = 'soon';
    const { errors } = fx.validate(raw);
    assert.ok(errors.includes('clip 1: in must be a number of seconds, 0 or more'));
    assert.ok(errors.includes('clip 2: out must be a number of seconds, 0 or more'));
  });

  test('out must come after in', () => {
    const raw = goodManifest(fx.clips);
    Object.assign(clipAt(raw, 0), { in: 4, out: 4 });
    assert.ok(fx.validate(raw).errors.includes('clip 1: out must be greater than in'));
  });

  test('in past the end is rejected after probing', () => {
    const raw = goodManifest(fx.clips);
    clipAt(raw, 0)['in'] = 9;
    const { errors } = fx.validate(raw, { infos: [info({ duration: 6.0 }), info()] });
    assert.ok(errors.some((e) => e.includes('in (9s) is past the end of the recording (6s)')));
  });

  test('out past the end is rejected after probing', () => {
    const raw = goodManifest(fx.clips);
    clipAt(raw, 1)['out'] = 8;
    const { errors } = fx.validate(raw, { infos: [info(), info({ duration: 6.0 })] });
    assert.ok(errors.some((e) => e.includes('out (8s) is past the end')));
  });

  test('out a hair past the end is tolerated', () => {
    const raw = goodManifest(fx.clips);
    clipAt(raw, 1)['out'] = 6.04;
    assert.deepEqual(fx.validate(raw, { infos: [info(), info({ duration: 6.0 })] }).errors, []);
  });

  test('a trimmed clip under a second is too short', () => {
    const raw = goodManifest(fx.clips);
    Object.assign(clipAt(raw, 0), { in: 2.0, out: 2.5 });
    const { errors } = fx.validate(raw, { infos: [info(), info()] });
    assert.ok(errors.some((e) => e.includes('clip 1: duration 0.5s is too short')));
  });

  test('clip span', () => {
    const clip = {
      file: 'x.mp4',
      createdBy: 'A',
      about: 'B',
      trimIn: 2.0 as number | null,
      trimOut: 10.0 as number | null,
      pill: '',
    };
    assert.deepEqual(clipSpan(clip, info({ duration: 12.0 })), [2.0, 8.0]);
    clip.trimOut = null;
    assert.deepEqual(clipSpan(clip, info({ duration: 12.0 })), [2.0, 10.0]);
    clip.trimIn = null;
    clip.trimOut = 20.0;
    assert.deepEqual(clipSpan(clip, info({ duration: 12.0 })), [0.0, 12.0]);
  });
});

describe('output path', () => {
  let root: string;
  beforeEach(() => {
    root = tempDir();
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  test('default output dir is the desktop', () => {
    assert.equal(resolveOutputDir(null), path.join(homedir(), 'Desktop'));
  });

  test('explicit output dir is used and absolute', () => {
    assert.equal(resolveOutputDir(root), root);
    assert.ok(path.isAbsolute(resolveOutputDir('rel/dir')));
    assert.equal(resolveOutputDir('~/reels'), path.join(homedir(), 'reels'));
  });

  test('existing reel is refused without force', () => {
    writeFileSync(path.join(root, 'highlights.mp4'), 'x');
    const error = thrown(() => guardExistingOutput(root, { force: false }), ManifestError);
    assert.ok(error.message.includes('--force'));
    guardExistingOutput(root, { force: true });
  });

  test('custom output name is guarded', () => {
    writeFileSync(path.join(root, 'demo.mp4'), 'x');
    guardExistingOutput(root, { force: false });
    thrown(
      () => guardExistingOutput(root, { force: false, outputName: 'demo.mp4' }),
      ManifestError
    );
  });

  test('leftover build dir does not block a retry', () => {
    mkdirSync(path.join(root, 'build'));
    guardExistingOutput(root, { force: false });
  });
});

describe('build log', () => {
  let root: string;
  beforeEach(() => {
    root = tempDir();
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  test('warnings are queryable and emitted', () => {
    const log = new BuildLog(path.join(root, 'build-log.txt'));
    log.record('hello');
    log.warn('clip 2 has no audio stream — it plays silent');
    assert.deepEqual(log.warnings(), ['clip 2 has no audio stream — it plays silent']);
    const out: string[] = [];
    emitLogWarnings(log, (line) => out.push(line));
    assert.deepEqual(out, ['warning: clip 2 has no audio stream — it plays silent']);
    log.save();
    assert.ok(readFileSync(path.join(root, 'build-log.txt'), 'utf8').includes('WARNING:'));
  });

  test('log records commands with quoted argv', () => {
    const log = new BuildLog(path.join(root, 'log.txt'));
    log.command({
      command: { label: 'x', argv: ['ffmpeg', '-i', 'a b.mp4'] },
      cwd: root,
      seconds: 1.25,
    });
    const joined = log.lines.join('\n');
    assert.ok(joined.includes("'a b.mp4'"));
    assert.ok(joined.includes('[x] 1.2s'));
  });

  test('reclaim build dir leaves a preexisting directory', () => {
    const build = path.join(root, 'build');
    mkdirSync(build);
    reclaimBuildDir(build, {
      created: false,
      keep: false,
      log: new BuildLog(path.join(root, 'l.txt')),
    });
    assert.ok(existsSync(build));
  });

  test('reclaim build dir removes a directory this run created', () => {
    const build = path.join(root, 'build');
    mkdirSync(path.join(build, 'composition'), { recursive: true });
    reclaimBuildDir(build, {
      created: true,
      keep: false,
      log: new BuildLog(path.join(root, 'l.txt')),
    });
    assert.ok(!existsSync(build));
  });

  test('keep intermediates keeps the build dir', () => {
    const build = path.join(root, 'build');
    mkdirSync(build);
    reclaimBuildDir(build, {
      created: true,
      keep: true,
      log: new BuildLog(path.join(root, 'l.txt')),
    });
    assert.ok(existsSync(build));
  });

  test('execute raises a render error with the log tail', () => {
    const log = new BuildLog(path.join(root, 'log.txt'));
    const failing = makeExe({
      directory: path.join(root, 'bin'),
      name: 'boom',
      body: "echo 'kaboom detail' >&2; exit 3",
    });
    const error = thrown(
      () => execute({ command: { label: 'x.wav', argv: [failing] }, log, verbose: false }),
      RenderError
    );
    assert.ok(error.message.includes('kaboom detail'));
    assert.ok(error.message.includes('exit 3'));
    assert.ok(existsSync(path.join(root, 'log.txt')));
  });

  test('the started line is a local timestamp to the second', () => {
    const log = new BuildLog(path.join(root, 'log.txt'));
    assert.equal(log.lines[0], 'tpm-highlights-video 2.0.0 build log');
    assert.match(log.lines[1] ?? '', /^started \d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/);
  });
});

describe('probe and plan', () => {
  let fx: ClipFixture;
  beforeEach(() => {
    fx = new ClipFixture();
  });
  afterEach(() => fx.cleanup());

  test('parse probe payload reads duration audio and size', () => {
    const payload = JSON.stringify({
      streams: [{ codec_type: 'video', width: 1920, height: 1080 }, { codec_type: 'audio' }],
      format: { duration: '6.25' },
    });
    assert.deepEqual(parseProbePayload(payload), {
      duration: 6.25,
      hasAudio: true,
      width: 1920,
      height: 1080,
    });
  });

  test('parse probe payload handles a video only file', () => {
    const payload = JSON.stringify({
      streams: [{ codec_type: 'video', width: 1440, height: 1080 }],
      format: { duration: '5' },
    });
    assert.equal(parseProbePayload(payload).hasAudio, false);
  });

  test('parse probe payload falls back to stream duration', () => {
    const payload = JSON.stringify({
      streams: [{ codec_type: 'video', width: 1280, height: 720, duration: '4.5' }],
      format: {},
    });
    assert.equal(parseProbePayload(payload).duration, 4.5);
  });

  test('parse probe payload rejects a missing duration', () => {
    thrown(() => parseProbePayload(JSON.stringify({ streams: [], format: {} })), RenderError);
    thrown(() => parseProbePayload('not json'), RenderError);
  });

  test('parse probe payload rejects audio only and zero dimensions', () => {
    const audioOnly = JSON.stringify({
      streams: [{ codec_type: 'audio' }],
      format: { duration: '4' },
    });
    assert.ok(
      thrown(() => parseProbePayload(audioOnly), RenderError).message.includes('no video stream')
    );
    const flat = JSON.stringify({
      streams: [{ codec_type: 'video', width: 0, height: 0 }],
      format: { duration: '4' },
    });
    assert.ok(
      thrown(() => parseProbePayload(flat), RenderError).message.includes('no video dimensions')
    );
  });

  test('probe clip reports ffprobe failures', () => {
    const runner: Runner = () => result({ status: 1, stdout: '', stderr: 'bad\nworse' });
    const error = thrown(
      () => probeClip({ tools: mediaTools(), clip: '/x.mp4', runner }),
      RenderError
    );
    assert.ok(error.message.includes('worse'));
  });

  test('plan is title then section clip pairs then end', () => {
    const manifest = fx.manifest([info({ duration: 8.0 }), info({ duration: 5.0 })]);
    const plan = buildSegmentPlan(manifest, manifest.clipInfos);
    assert.deepEqual(
      plan.map((s) => s.kind),
      ['title', 'section', 'clip', 'section', 'clip', 'end']
    );
  });

  test('starts are cumulative with no overlap', () => {
    const manifest = fx.manifest([info({ duration: 8.0 }), info({ duration: 5.0 })]);
    const plan = buildSegmentPlan(manifest, manifest.clipInfos);
    assert.equal(plan[0]?.start, 0.0);
    for (let i = 1; i < plan.length; i += 1) {
      const previous = plan[i - 1];
      const segment = plan[i];
      assert.ok(previous && segment);
      assert.ok(Math.abs(segment.start - (previous.start + previous.duration)) < 5e-4);
    }
    assert.ok(Math.abs(totalDuration(plan) - (5.0 + 2.5 + 8.0 + 2.5 + 5.0 + 5.0)) < 1e-7);
    assert.equal(totalDuration([]), 0.0);
  });

  test('trimmed clip carries its media start', () => {
    const raw = goodManifest(fx.clips);
    Object.assign(clipAt(raw, 0), { in: 2.0, out: 7.0 });
    const { manifest, errors } = fx.validate(raw, { infos: [info({ duration: 12.0 }), info()] });
    assert.deepEqual(errors, []);
    const plan = buildSegmentPlan(manifest, manifest.clipInfos);
    const firstClip = plan.find((s) => s.kind === 'clip');
    assert.deepEqual([firstClip?.mediaStart, firstClip?.duration], [2.0, 5.0]);
  });

  test('section cards off omits section segments', () => {
    const manifest = fx.manifest(null, { section_cards: false });
    const plan = buildSegmentPlan(manifest, manifest.clipInfos);
    assert.deepEqual(
      plan.map((s) => s.kind),
      ['title', 'clip', 'clip', 'end']
    );
  });

  test('music snaps cards to whole beats but not clips', () => {
    const manifest = fx.manifest([info({ duration: 3.3 }), info({ duration: 6.0 })], {
      music: true,
      timing: { title_seconds: 4.2, section_seconds: 2.2, end_slate_seconds: 3.0 },
    });
    const plan = buildSegmentPlan(manifest, manifest.clipInfos);
    assert.equal(plan[0]?.duration, 4.5);
    assert.equal(plan[1]?.duration, 2.5);
    assert.equal(plan[2]?.duration, 3.3);
    assert.equal(plan.at(-1)?.duration, 3.0);
  });

  test('without music cards keep their exact length', () => {
    const manifest = fx.manifest(null, { timing: { title_seconds: 4.2 } });
    assert.equal(buildSegmentPlan(manifest, manifest.clipInfos)[0]?.duration, 4.2);
  });

  test('snap to beat', () => {
    assert.equal(snapToBeat(2.5), 2.5);
    assert.equal(snapToBeat(2.51), 3.0);
    assert.equal(snapToBeat(0.1), 0.5);
  });

  test('mismatched probe count is an internal error', () => {
    const manifest = fx.manifest();
    thrown(() => buildSegmentPlan(manifest, manifest.clipInfos.slice(0, 1)), AssembleError);
  });

  test('format timestamp uses nearest second and hours', () => {
    assert.equal(formatTimestamp(0), '0:00');
    assert.equal(formatTimestamp(59.6), '1:00');
    assert.equal(formatTimestamp(3725), '1:02:05');
    assert.equal(formatTimestamp(Number.NaN), '0:00');
  });

  test('chapter summary lists title each clip once and end', () => {
    const manifest = fx.manifest([info({ duration: 8.0 }), info({ duration: 5.0 })]);
    const plan = buildSegmentPlan(manifest, manifest.clipInfos);
    assert.deepEqual(splitLines({ text: chapterSummary(manifest, plan) }), [
      'Q3 Platform Highlights — 0:28',
      '0:00  Title',
      '0:05  Clip 0 walkthrough — Dana Reyes 0',
      '0:16  Clip 1 walkthrough — Dana Reyes 1',
      '0:23  End',
    ]);
  });

  test('segment times round half to even like python', () => {
    const manifest = fx.manifest([info({ duration: 6.125 }), info({ duration: 2.0625 })]);
    const plan = buildSegmentPlan(manifest, manifest.clipInfos);
    assert.deepEqual(
      plan.map((s) => [s.start, s.duration]),
      [
        [0, 5],
        [5, 2.5],
        [7.5, 6.125],
        [13.625, 2.5],
        [16.125, 2.062],
        [18.188, 5],
      ]
    );
  });
});

/** WCAG 2.x contrast ratio between two `#RRGGBB` colours. */
function contrastRatio(foreground: string, background: string): number {
  const luminance = (hex: string): number => {
    const [r = 0, g = 0, b = 0] = [0, 2, 4].map((i) => {
      const c = Number.parseInt(hex.replace('#', '').slice(i, i + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [lighter = 0, darker = 0] = [luminance(foreground), luminance(background)].sort(
    (a, b) => b - a
  );
  return (lighter + 0.05) / (darker + 0.05);
}

describe('brand', () => {
  test('display date', () => {
    assert.equal(displayDate('2026-09-10'), 'September 10, 2026');
    assert.equal(displayDate('2026-01-02'), 'January 2, 2026');
    assert.equal(displayDate('soon'), 'soon');
  });

  test('wall layout fits every count from one to twelve', () => {
    for (let count = 1; count < 13; count += 1) {
      const [columns, cardW] = wallLayout(count);
      const rows = Math.ceil(count / columns);
      const height = rows * ((cardW * 9) / 16 + 72) + 22 * (rows - 1);
      assert.ok(height <= 561, `${count} cards overflow the wall`);
      assert.ok(columns * cardW + 22 * (columns - 1) <= 1701);
      assert.ok(cardW <= 560);
    }
  });

  test('wall layout uses fewer columns for fewer clips', () => {
    assert.ok(wallLayout(2)[0] <= wallLayout(12)[0]);
  });

  test('section colours rotate through the primaries', () => {
    const tokens = loadTokens();
    assert.deepEqual(
      [0, 1, 2, 3, 4].map((i) => sectionColour(tokens, i).fill),
      ['#0074E8', '#8C4CBD', '#FBAD17', '#66CC66', '#0074E8']
    );
    assert.equal(sectionColour(tokens, 2).text, '#333333');
    assert.equal(sectionColour(tokens, 0).text, '#FFFFFF');
  });

  test('both themes define the same tokens', () => {
    const { themes } = loadTokens();
    assert.deepEqual(Object.keys(themes.light).sort(), Object.keys(themes.dark).sort());
  });

  test('every theme token is written as a CSS variable', () => {
    const tokens = loadTokens();
    for (const theme of ['light', 'dark'] as const) {
      const css = themeVars(tokens, theme);
      for (const [key, value] of Object.entries(tokens.themes[theme])) {
        assert.ok(css.includes(`--${key.replaceAll('_', '-')}: ${value};`), `${theme} ${key}`);
      }
    }
  });

  test('text, muted and accent text meet AA contrast in both themes', () => {
    for (const [theme, values] of Object.entries(loadTokens().themes)) {
      for (const key of ['text', 'muted', 'accent_text']) {
        const ratio = contrastRatio(values[key] ?? '', values['bg'] ?? '');
        assert.ok(ratio >= 4.5, `${theme} ${key} on bg is ${ratio.toFixed(2)}:1`);
      }
    }
  });

  test('text uses accent text, never the fill accent', () => {
    const css = readFileSync(path.join(COMPOSITION_SRC, 'theme.css'), 'utf8');
    assert.ok(css.includes('var(--accent-text)'));
    assert.equal(/(?<![\w-])color\s*:\s*var\(--accent\)/.test(css), false);
  });

  test('installed Source Sans covers every documented weight', () => {
    assert.deepEqual(
      FALLBACK_FACES.map(([, weight]) => weight),
      [400, 600, 900]
    );
    const required = REQUIRED_FILES.filter(([name]) => name === FONT_PACKAGE).map(([, rel]) => rel);
    for (const [name] of FALLBACK_FACES) {
      assert.ok(required.includes(`files/${name}`), name);
    }
  });

  test('font faces fall back to source sans', () => {
    const dir = tempDir();
    try {
      assert.deepEqual(fontFaces(dir), [...FALLBACK_FACES]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('font faces switch to adelle when both files exist', () => {
    const dir = tempDir();
    try {
      writeFileSync(path.join(dir, 'AdelleSans-Regular.woff2'), 'x');
      assert.deepEqual(fontFaces(dir), [...FALLBACK_FACES]);
      writeFileSync(path.join(dir, 'AdelleSans-Heavy.woff2'), 'x');
      assert.deepEqual(fontFaces(dir), [...ADELLE_FACES]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('brand files exist and nothing is vendored', () => {
    assert.ok(wordmarkPath().startsWith('M'));
    assert.equal(existsSync(path.join(REFERENCES, 'vendor')), false);
    for (const [name] of FALLBACK_FACES) {
      assert.equal(existsSync(path.join(BRAND_DIR, 'fonts', name)), false, name);
    }
  });

  test('the build deps pin gsap and the stand-in font', () => {
    assert.ok(GSAP_FILE[0] in DEPS);
    assert.ok(FONT_PACKAGE in DEPS);
  });

  test('font face css declares every weight', () => {
    const css = fontFaceCss(FALLBACK_FACES);
    for (const [name, weight] of FALLBACK_FACES) {
      assert.ok(css.includes(`assets/fonts/${name}`));
      assert.ok(css.includes(`font-weight: ${weight}`));
    }
    assert.equal(css.split("font-family: 'Brand Sans'").length - 1, FALLBACK_FACES.length);
  });
});

interface Scan {
  root: Record<string, string> | null;
  videos: [Record<string, string>, boolean][];
  audios: Record<string, string>[];
  scripts: number;
  titleText: string;
}

const VOID_TAGS = new Set(['img', 'br', 'meta', 'link', 'input', 'source', 'hr', 'wbr']);
const TAG = /<(\/?)([a-zA-Z][\w-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
const ATTRIBUTE = /([^\s=/]+)(?:\s*=\s*"([^"]*)")?/g;

function decodeEntities(text: string): string {
  return text
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#x27;', "'")
    .replaceAll('&amp;', '&');
}

/** Media elements and whether any ancestor below the root is timed, as Python's HTMLParser saw them. */
function scanHtml(html: string): Scan {
  const scan: Scan = { root: null, videos: [], audios: [], scripts: 0, titleText: '' };
  const stack: Record<string, string>[] = [];
  let rawUntil = -1;
  let titleStart = -1;
  for (const match of html.matchAll(TAG)) {
    const index = match.index;
    if (index < rawUntil) continue;
    const [whole, closing, rawTag = '', rawAttrs = ''] = match;
    const tag = rawTag.toLowerCase();
    if (closing) {
      if (tag === 'title' && titleStart >= 0) {
        scan.titleText += decodeEntities(html.slice(titleStart, index));
        titleStart = -1;
      }
      if (!VOID_TAGS.has(tag) && stack.length) stack.pop();
      continue;
    }
    const attrs: Record<string, string> = {};
    for (const attr of rawAttrs.matchAll(ATTRIBUTE)) {
      const [, name = '', value = ''] = attr;
      attrs[name.toLowerCase()] = decodeEntities(value);
    }
    if (tag === 'video') {
      const timed = stack.some((a) => 'data-start' in a && !('data-composition-id' in a));
      scan.videos.push([attrs, timed]);
    } else if (tag === 'audio') {
      scan.audios.push(attrs);
    } else if (tag === 'script' || tag === 'style') {
      if (tag === 'script') scan.scripts += 1;
      const end = html.indexOf(`</${tag}>`, index + whole.length);
      rawUntil = end === -1 ? html.length : end;
    } else if (tag === 'title') {
      titleStart = index + whole.length;
    }
    if ('data-composition-id' in attrs && scan.root === null) scan.root = attrs;
    const selfClosing = rawAttrs.trimEnd().endsWith('/');
    if (!VOID_TAGS.has(tag) && !selfClosing) stack.push(attrs);
  }
  return scan;
}

function reelJson(html: string): string {
  const marker = 'window.REEL = ';
  const start = html.indexOf(marker) + marker.length;
  return html.slice(start, html.indexOf(';\n', start));
}

describe('composition', () => {
  let fx: ClipFixture;
  beforeEach(() => {
    fx = new ClipFixture(['a.mp4', 'b.mov', 'c.mp4']);
  });
  afterEach(() => fx.cleanup());

  function build({
    music = false,
    title,
    about,
    pill,
    theme = 'light',
    ...overrides
  }: {
    music?: boolean;
    title?: string;
    about?: string;
    pill?: string;
    theme?: string;
    [key: string]: unknown;
  } = {}): { manifest: Manifest; plan: Segment[]; html: string; scan: Scan } {
    const raw = goodManifest(fx.clips, { music, theme, ...overrides });
    if (title !== undefined) raw['title'] = title;
    if (about !== undefined) clipAt(raw, 0)['about'] = about;
    if (pill !== undefined) clipAt(raw, 0)['pill'] = pill;
    Object.assign(clipAt(raw, 2), { in: 1.0, out: 4.0 });
    const infos = [
      info({ duration: 6.0 }),
      info({ duration: 5.0, hasAudio: false, width: 1440 }),
      info({ duration: 8.0 }),
    ];
    const { manifest, errors } = fx.validate(raw, { infos });
    assert.deepEqual(errors, []);
    const plan = buildSegmentPlan(manifest, manifest.clipInfos);
    const assets: ClipAssets[] = manifest.clipInfos.map((inf, i) => ({
      video: `assets/clips/clip${String(i + 1).padStart(2, '0')}.mp4`,
      audio: inf.hasAudio ? `assets/audio/clip${String(i + 1).padStart(2, '0')}.wav` : null,
      still: `assets/stills/clip${String(i + 1).padStart(2, '0')}.jpg`,
    }));
    const html = compositionHtml({
      manifest,
      plan,
      assets,
      tokens: loadTokens(),
      faces: fontFaces(),
      score: music ? 'assets/audio/score.wav' : null,
      scoreGain: 0.72,
    });
    return { manifest, plan, html, scan: scanHtml(html) };
  }

  test('no template markers are left', () => {
    assert.ok(!build().html.includes('@@'));
  });

  test('root duration equals the plan total', () => {
    const { plan, scan } = build();
    assert.equal(scan.root?.['data-composition-id'], 'reel');
    assert.equal(Number(scan.root?.['data-duration']), totalDuration(plan));
    assert.deepEqual([scan.root?.['data-width'], scan.root?.['data-height']], ['1920', '1080']);
  });

  test('one muted inline video per clip with its media start', () => {
    const { plan, scan } = build();
    const clips = plan.filter((s) => s.kind === 'clip');
    assert.equal(scan.videos.length, clips.length);
    scan.videos.forEach(([attrs], i) => {
      const segment = clips[i];
      assert.ok(segment);
      assert.ok('muted' in attrs);
      assert.ok('playsinline' in attrs);
      assert.ok(!('crossorigin' in attrs));
      assert.equal(Number(attrs['data-media-start']), segment.mediaStart);
      assert.equal(Number(attrs['data-start']), segment.start);
      assert.equal(Number(attrs['data-duration']), segment.duration);
    });
    assert.equal(Number(scan.videos[2]?.[0]['data-media-start']), 1.0);
    assert.equal(Number(scan.videos[2]?.[0]['data-duration']), 3.0);
  });

  test('no video sits inside a timed wrapper', () => {
    const { scan } = build();
    assert.ok(scan.videos.length);
    assert.ok(!scan.videos.some(([, timed]) => timed));
  });

  test('audio only for clips with sound', () => {
    const { scan } = build();
    assert.deepEqual(
      scan.audios.map((a) => a['id']),
      ['a-01', 'a-03']
    );
    assert.ok(scan.audios.every((a) => a['src']));
  });

  test('music adds one score track across the whole reel', () => {
    const { plan, scan } = build({ music: true });
    const score = scan.audios.filter((a) => a['id'] === 'score');
    assert.equal(score.length, 1);
    assert.equal(Number(score[0]?.['data-start']), 0.0);
    assert.equal(Number(score[0]?.['data-duration']), totalDuration(plan));
    assert.equal(score[0]?.['data-volume'], '0.72');
  });

  test('user text is html escaped everywhere', () => {
    const nasty = `</script><b>&"'`;
    const { html, scan } = build({ title: nasty, about: `About ${nasty}` });
    assert.ok(!html.includes('<b>'));
    assert.ok(html.includes('&lt;/script&gt;&lt;b&gt;&amp;&quot;&#x27;'));
    assert.equal(scan.titleText, nasty);
    assert.equal(scan.scripts, 4);
  });

  test('reel json is valid and script safe', () => {
    const { plan, html } = build({ title: '</script> tricky' });
    const raw = reelJson(html);
    assert.ok(!raw.includes('</'));
    const data = parseJson(
      raw,
      hasFields<{ id: string; segments: { kind: string }[] }>({
        id: isString,
        segments: isArrayOf(hasFields<{ kind: string }>({ kind: isString })),
      }),
      'window.REEL'
    );
    assert.equal(data.id, 'reel');
    assert.deepEqual(
      data.segments.map((s) => s.kind),
      plan.map((s) => s.kind)
    );
  });

  test('theme variables follow the manifest', () => {
    const light = build().html;
    const dark = build({ theme: 'dark' }).html;
    assert.ok(light.includes('--bg: #FCF4E8;'));
    assert.ok(light.includes('--accent-text: #104810;'));
    assert.ok(dark.includes('--bg: #232323;'));
  });

  test('every scene is present', () => {
    const { manifest, html } = build();
    for (const dom of [
      's-title',
      's-sec-01',
      's-clip-01',
      'ov-01',
      'vw-01',
      's-sec-03',
      's-end',
      'wipe-a',
      'wipe-b',
      'fade',
    ]) {
      assert.ok(html.includes(`id="${dom}"`), dom);
    }
    assert.equal(html.split('class="end-card"').length - 1, manifest.clips.length);
    assert.equal(html.split('class="pill"').length - 1, manifest.clips.length);
  });

  test('the title pill shows the pill label and the cards keep the about line', () => {
    const about = 'Subcell XBRL tagging in Data Transformation';
    const { html } = build({ about, pill: 'Subcell XBRL tagging' });
    assert.ok(html.includes('</span>Subcell XBRL tagging</span>'));
    assert.ok(html.split(about).length - 1 >= 2);
  });

  test('lower thirds off drops the callout', () => {
    const { html } = build({ lower_thirds: false });
    assert.ok(!html.includes('class="lt"'));
    assert.ok(html.includes('class="progress"'));
  });

  test('reel plan wipe colours', () => {
    const { manifest, plan } = build();
    const reel = reelPlan({ manifest, plan, tokens: loadTokens() });
    const wipes = reel.segments.map((s) => [s.kind, s.wipe]);
    assert.deepEqual(wipes[0], ['title', '#66CC66']);
    assert.deepEqual(wipes[1], ['section', '#0074E8']);
    assert.deepEqual(wipes[2], ['clip', '#0074E8']);
    assert.deepEqual(wipes[4], ['clip', '#8C4CBD']);
    assert.deepEqual(wipes.at(-1), ['end', '#66CC66']);
    const clip = reel.segments[2];
    assert.deepEqual([clip?.dom, clip?.wrap, clip?.overlay], ['s-clip-01', 'vw-01', 'ov-01']);
    assert.equal(reel.transition, manifest.timing.transition_seconds);
  });

  test('cue sheet hits are sorted with a whoosh at every cut', () => {
    const { manifest, plan } = build({ music: true });
    const cues = cueSheet(manifest, plan);
    const times = cues.hits.map((h) => h.t);
    assert.deepEqual(
      times,
      [...times].sort((a, b) => a - b)
    );
    const half = manifest.timing.transition_seconds / 2;
    assert.deepEqual(
      cues.hits.filter((h) => h.kind === 'whoosh').map((h) => h.t),
      plan.slice(1).map((s) => pyRound(s.start - half, 3))
    );
    assert.equal(cues.hits.filter((h) => h.kind === 'tick').length, manifest.clips.length);
    assert.equal(cues.total, totalDuration(plan));
    assert.equal(cues.bpm, BPM);
    assert.equal(cues.segments.length, plan.length);
  });

  test('snapshot times land inside their segments', () => {
    const { manifest, plan } = build();
    const times = snapshotTimes(manifest, plan);
    assert.equal(times.length, plan.length);
    times.forEach((t, i) => {
      const segment = plan[i];
      assert.ok(segment);
      assert.ok(t >= segment.start);
      assert.ok(t < segment.start + segment.duration);
    });
  });

  test('poster time is a settled title frame', () => {
    const { plan } = build();
    const t = posterTime(plan);
    assert.ok(t > 0);
    assert.ok(t < (plan[0]?.duration ?? 0));
  });

  test('a dollar sign in user text survives the template replacement', () => {
    const { html, scan } = build({ title: "Saved $& $1 $' $$ in Q3" });
    assert.equal(scan.titleText, "Saved $& $1 $' $$ in Q3");
    assert.ok(html.includes('<span class="word">$&amp;</span>'));
  });
});

describe('score and check', () => {
  test('score volume brings cards to the target', () => {
    assert.ok(Math.abs(scoreVolume(-12.5, -16.0) - pyRound(10 ** (-3.5 / 20), 3)) < 1e-7);
  });

  test('score volume never boosts and has a floor', () => {
    assert.equal(scoreVolume(-40.0, -16.0), 1.0);
    assert.equal(scoreVolume(20.0, -16.0), 0.05);
  });

  test('score volume defaults when unmeasured', () => {
    assert.equal(scoreVolume(null, -16.0), 0.6);
    assert.equal(scoreVolume(Number.NaN, -16.0), 0.6);
  });

  test('summarize check counts errors and warnings', () => {
    const payload = JSON.stringify({
      ok: false,
      layout: {
        findings: [
          { code: 'content_overlap', severity: 'error', message: 'Two text blocks overlap' },
        ],
      },
      lint: { findings: [{ severity: 'warning', code: 'x', message: 'y' }] },
    });
    assert.deepEqual(summarizeCheck(payload), {
      errors: 1,
      warnings: 1,
      messages: ['error: content_overlap Two text blocks overlap', 'warning: x y'],
      parsed: true,
    });
  });

  test('summarize check ignores studio only advice', () => {
    const payload = JSON.stringify({
      lint: {
        findings: [
          { severity: 'warning', code: 'nested_structure_needs_subcomposition', message: 'm' },
        ],
      },
    });
    assert.deepEqual(summarizeCheck(payload), {
      errors: 0,
      warnings: 0,
      messages: [],
      parsed: true,
    });
  });

  test('summarize check tolerates garbage', () => {
    assert.deepEqual(summarizeCheck('nope'), {
      errors: 0,
      warnings: 0,
      messages: [],
      parsed: false,
    });
  });

  test('summarize check skips a status line before the report', () => {
    const report = JSON.stringify(
      { lint: { findings: [{ severity: 'error', code: 'c', message: 'm' }] } },
      null,
      2
    );
    const stdout = `Detected HEVC recording; using the software decoder.\n${report}\n`;
    assert.deepEqual(summarizeCheck(stdout), {
      errors: 1,
      warnings: 0,
      messages: ['error: c m'],
      parsed: true,
    });
  });

  test('summarize check skips several leading lines', () => {
    const report = JSON.stringify({ ok: true, lint: { findings: [] } });
    const stdout = `\nhevc: transcoding clip 1\n[info] {not json}\n  { indented: braces }\n${report}\ntrailing note\n`;
    assert.deepEqual(summarizeCheck(stdout), {
      errors: 0,
      warnings: 0,
      messages: [],
      parsed: true,
    });
  });

  test('summarize check reads a compact report after a status line', () => {
    const stdout = 'status: HEVC\n{"lint": {"findings": [{"severity": "warning", "code": "w"}]}}\n';
    assert.deepEqual(summarizeCheck(stdout), {
      errors: 0,
      warnings: 1,
      messages: ['warning: w'],
      parsed: true,
    });
  });

  test('summarize check does not mistake nested braces for a report', () => {
    const truncated = '{\n  "lint": {\n    "findings": [\n';
    assert.deepEqual(summarizeCheck(`status\n${truncated}`), {
      errors: 0,
      warnings: 0,
      messages: [],
      parsed: false,
    });
  });

  test('summarize check reports no report for status lines only', () => {
    const none = { errors: 0, warnings: 0, messages: [], parsed: false };
    assert.deepEqual(summarizeCheck('HEVC detected\nall done\n'), none);
    assert.deepEqual(summarizeCheck(''), none);
  });

  test('extract json report ignores non object json', () => {
    assert.equal(extractJsonReport('status\n[1, 2]\n'), null);
    assert.deepEqual(extractJsonReport('status\n{"a": 1}'), { a: 1 });
  });

  test('parse doctor skips leading status lines', () => {
    const rows = parseDoctor(`Detected HEVC recording\nanother notice\n${DOCTOR_OK}`);
    assert.deepEqual(rows, parseDoctor(DOCTOR_OK));
    assert.ok(rows.length);
  });

  test('measure integrated reads the ebur128 summary', () => {
    const stderr =
      '[Parsed_ebur128_0] t: 1.0 M: -20.0 S: -20.0 I: -19.0 LUFS\n' +
      '[Parsed_ebur128_0] Summary:\n\n  Integrated loudness:\n    I:         -16.3 LUFS\n' +
      '    Threshold: -26.5 LUFS\n';
    const calls: string[][] = [];
    const runner: Runner = (argv) => {
      calls.push([...argv]);
      return result({ status: 0, stdout: '', stderr });
    };
    assert.equal(
      measureIntegrated({ tools: mediaTools(), file: '/x.wav', start: 1.0, duration: 5.0, runner }),
      -16.3
    );
    assert.deepEqual(calls[0]?.slice(3, 7), ['-ss', '1.000', '-t', '5.000']);
  });

  test('measure integrated returns none on failure', () => {
    assert.equal(
      measureIntegrated({
        tools: mediaTools(),
        file: '/x.wav',
        runner: () => result({ status: 1 }),
      }),
      null
    );
  });

  test('json reports and summaries read the same with crlf line endings', () => {
    const report = JSON.stringify(
      { lint: { findings: [{ severity: 'error', code: 'c', message: 'm' }] } },
      null,
      2
    );
    const crlf = `HEVC notice\r\n${report.replaceAll('\n', '\r\n')}\r\n`;
    assert.deepEqual(summarizeCheck(crlf), {
      errors: 1,
      warnings: 0,
      messages: ['error: c m'],
      parsed: true,
    });
    assert.deepEqual(parseDoctor(`notice\r\n${DOCTOR_OK}\r\n`), parseDoctor(DOCTOR_OK));
    const stderr =
      '[Parsed_ebur128_0] Summary:\r\n\r\n  Integrated loudness:\r\n    I:         -16.3 LUFS\r\n';
    assert.equal(
      measureIntegrated({
        tools: mediaTools(),
        file: '/x.wav',
        runner: () => result({ status: 0, stdout: '', stderr }),
      }),
      -16.3
    );
  });
});

describe('media prep', () => {
  function segment(mediaStart = 2.0, duration = 8.0): ClipSegment {
    return {
      kind: 'clip',
      start: 7.5,
      duration,
      clipIndex: 0,
      clip: {
        file: '/clips/a b.mp4',
        createdBy: 'A',
        about: 'B',
        trimIn: null,
        trimOut: null,
        pill: '',
      },
      info: info({ duration: 12.0 }),
      mediaStart,
    };
  }

  test('pass one argv is trimmed and asks for json', () => {
    const argv = loudnormPass1Argv({
      tools: mediaTools(),
      segment: segment(),
      audio: defaultAudio(),
    });
    assert.deepEqual(argv.slice(3, 9), ['-ss', '2.000', '-t', '8.000', '-i', '/clips/a b.mp4']);
    assert.ok(argv.includes('loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json'));
  });

  test('parses the trailing json object from noisy stderr', () => {
    const stderr =
      'Input #0 {not json}\n[Parsed_loudnorm_0] \n{\n' +
      '  "input_i" : "-21.79",\n  "input_tp" : "-16.52",\n  "input_lra" : "0.00",\n' +
      '  "input_thresh" : "-31.79",\n  "target_offset" : "-0.02"\n}\n';
    assert.equal(parseLoudnormJson(stderr)?.['input_i'], '-21.79');
    assert.equal(parseLoudnormJson(stderr.replaceAll('\n', '\r\n'))?.['input_i'], '-21.79');
  });

  test('parse loudnorm json returns none for garbage', () => {
    assert.equal(parseLoudnormJson(''), null);
    assert.equal(parseLoudnormJson('{ nope }'), null);
  });

  test('measure loudness returns none when the pass fails', () => {
    assert.equal(
      measureLoudness({
        tools: mediaTools(),
        segment: segment(),
        audio: defaultAudio(),
        runner: () => result({ status: 1 }),
      }),
      null
    );
  });

  test('measure loudness extracts the measurements', () => {
    const stderr =
      '{"input_i": "-21", "input_tp": "-16", "input_lra": "1", ' +
      '"input_thresh": "-31", "target_offset": "0.1"}';
    const measured = measureLoudness({
      tools: mediaTools(),
      segment: segment(),
      audio: defaultAudio(),
      runner: () => result({ status: 0, stdout: '', stderr }),
    });
    assert.equal(measured?.['input_i'], '-21');
  });

  test('partial measurements are discarded', () => {
    const stderr = '{"input_i": "-20", "input_tp": "-3"}';
    assert.equal(
      measureLoudness({
        tools: mediaTools(),
        segment: segment(),
        audio: defaultAudio(),
        runner: () => result({ status: 0, stdout: '', stderr }),
      }),
      null
    );
  });

  test('second pass folds in the measurements', () => {
    const measured = {
      input_i: '-21',
      input_tp: '-16',
      input_lra: '1',
      input_thresh: '-31',
      target_offset: '0.1',
    };
    const chain = clipAudioFilter({
      segment: segment(),
      audio: defaultAudio(),
      loudnorm: measured,
    });
    assert.ok(chain.includes('measured_I=-21'));
    assert.ok(chain.includes('linear=true'));
    assert.ok(chain.indexOf('loudnorm') < chain.indexOf('aresample=48000'));
  });

  test('unmeasured clip falls back to single pass', () => {
    const chain = clipAudioFilter({ segment: segment(), audio: defaultAudio(), loudnorm: null });
    assert.ok(!chain.includes('measured_I'));
    assert.ok(chain.startsWith('loudnorm=I=-16'));
  });

  test('fade out never starts before zero on a short clip', () => {
    const chain = clipAudioFilter({
      segment: segment(2.0, 0.4),
      audio: { ...defaultAudio(), fade_seconds: 0.5 },
      loudnorm: null,
    });
    assert.ok(chain.includes('afade=t=out:st=0.300:d=0.100'));
  });

  test('clip audio command writes 16 bit wav', () => {
    const cmd = clipAudioCommand({
      tools: mediaTools(),
      segment: segment(),
      audio: defaultAudio(),
      dest: '/out/clip01.wav',
    });
    assert.equal(cmd.label, 'clip01.wav');
    assert.deepEqual(cmd.argv.slice(-3), ['-c:a', 'pcm_s16le', '/out/clip01.wav']);
  });

  test('still is taken forty percent into the played span', () => {
    const cmd = stillCommand({ tools: mediaTools(), segment: segment(), dest: '/out/clip01.jpg' });
    assert.equal(cmd.argv[cmd.argv.indexOf('-ss') + 1], '5.200');
  });

  test('poster command replaces only frame zero', () => {
    const cmd = posterCommand({
      tools: mediaTools(),
      rendered: '/b/render.mp4',
      poster: '/b/poster.png',
      output: '/o/h.mp4',
    });
    const graph = cmd.argv[cmd.argv.indexOf('-filter_complex') + 1] ?? '';
    assert.ok(graph.includes("enable='eq(n,0)'"));
    assert.ok(cmd.argv.includes('0:a?'));
    assert.equal(cmd.argv.at(-1), '/o/h.mp4');
  });

  test('poster command also embeds the poster as cover art', () => {
    const cmd = posterCommand({
      tools: mediaTools(),
      rendered: '/b/render.mp4',
      poster: '/b/poster.png',
      output: '/o/h.mp4',
    });
    const maps = cmd.argv.flatMap((arg, i) => (arg === '-map' ? [cmd.argv[i + 1]] : []));
    assert.deepEqual(maps, ['[v]', '0:a?', '1:v']);
    assert.equal(cmd.argv[cmd.argv.indexOf('-disposition:v:1') + 1], 'attached_pic');
    assert.equal(cmd.argv[cmd.argv.indexOf('-c:v:1') + 1], 'png');
    assert.equal(cmd.argv[cmd.argv.indexOf('-pix_fmt:v:0') + 1], 'yuv420p');
  });

  test('poster command keeps delivery settings by default and eases off for a draft', () => {
    const base = {
      tools: mediaTools(),
      rendered: '/b/render.mp4',
      poster: '/b/poster.png',
      output: '/o/h.mp4',
    };
    const delivery = posterCommand(base).argv;
    assert.equal(delivery[delivery.indexOf('-crf:v:0') + 1], '16');
    assert.equal(delivery[delivery.indexOf('-preset:v:0') + 1], 'medium');
    const draft = posterCommand({ ...base, quality: 'draft' }).argv;
    assert.equal(draft[draft.indexOf('-crf:v:0') + 1], '23');
    assert.equal(draft[draft.indexOf('-preset:v:0') + 1], 'veryfast');
  });

  test('frame overrun is a duration that runs past the next frame', () => {
    // From a real screen recording: the frame at 15.275 s claims 13.425 s, the next arrives
    // 25 ms later.
    const listing =
      '15.241667,0.033333\n15.275000,13.425000\n15.300000,0.016667\n15.316667,0.025000,\n';
    assert.deepEqual(findFrameOverrun(listing), [15.275, 13.425]);
    assert.deepEqual(findFrameOverrun(listing.replaceAll('\n', '\r\n')), [15.275, 13.425]);
  });

  test('pauses and sub second overruns are left alone', () => {
    const listing = '1.000,0.016\n1.016,0.750\n1.766,0.016\n3.885000,0.748333\n3.898333,0.016\n';
    assert.equal(findFrameOverrun(listing), null);
  });

  test('packets in decode order are sorted and unreadable rows skipped', () => {
    const listing = '0.100,0.033\nN/A,N/A\n0.000,9.000\n0.033,0.033\n0.066,0.033\n';
    assert.deepEqual(findFrameOverrun(listing), [0.0, 9.0]);
  });

  test('an overrun outside the played span is ignored', () => {
    const listing =
      '0.000,1.500\n0.033,0.033\n2.000,0.033\n2.033,0.033\n12.000,9.000\n12.033,0.033\n';
    assert.equal(findFrameOverrun(listing, { start: 2.0, end: 10.0 }), null);
  });

  test('an overrun that starts before the trim and runs into it is flagged', () => {
    const listing = '1.900,9.000\n1.933,0.033\n2.000,0.033\n';
    assert.deepEqual(findFrameOverrun(listing, { start: 2.0, end: 10.0 }), [1.9, 9.0]);
  });

  test('check frame timing probes video packets for the played span', () => {
    const calls: string[][] = [];
    const runner: Runner = (argv) => {
      calls.push([...argv]);
      return result({ status: 0, stdout: '11.0,9.0\n11.033,0.033\n5.0,9.0\n5.033,0.033\n' });
    };
    assert.deepEqual(
      checkFrameTiming({ tools: mediaTools(), segment: segment(), runner }),
      [5.0, 9.0]
    );
    assert.equal(calls[0]?.[0], '/fake/bin/ffprobe');
    assert.ok(calls[0]?.includes('packet=pts_time,duration_time'));
    assert.equal(calls[0]?.at(-1), '/clips/a b.mp4');
  });

  test('check frame timing raises when ffprobe fails', () => {
    const error = thrown(
      () =>
        checkFrameTiming({
          tools: mediaTools(),
          segment: segment(),
          runner: () => result({ status: 1, stdout: '', stderr: 'moov atom not found' }),
        }),
      FrameTimingUnknown
    );
    assert.match(error.message, /moov atom not found/);
  });

  test('check frame timing raises when ffprobe cannot start', () => {
    thrown(
      () =>
        checkFrameTiming({
          tools: mediaTools(),
          segment: segment(),
          runner: () => {
            throw new SpawnError('ffprobe');
          },
        }),
      FrameTimingUnknown
    );
  });

  test('retime command resamples only the played span at the reel frame rate', () => {
    const cmd = retimeVideoCommand({
      tools: mediaTools(),
      segment: segment(),
      dest: '/out/clip01.mp4',
    });
    assert.equal(cmd.label, 'clip01.mp4');
    assert.deepEqual(cmd.argv.slice(6, 10), ['-t', '10.000', '-i', '/clips/a b.mp4']);
    assert.ok(!cmd.argv.includes('-ss'));
    assert.equal(cmd.argv[cmd.argv.indexOf('-map') + 1], '0:v:0');
    assert.ok(cmd.argv.includes('-an'));
    assert.ok(
      cmd.argv[cmd.argv.indexOf('-vf') + 1]?.startsWith(
        `fps=${FPS},trim=start=2.000,setpts=PTS-STARTPTS,`
      )
    );
    assert.equal(cmd.argv.at(-1), '/out/clip01.mp4');
  });

  test('link or copy places the recording', () => {
    const dir = tempDir();
    try {
      const src = path.join(dir, 'src.mp4');
      writeFileSync(src, 'video');
      const dest = path.join(dir, 'dest.mp4');
      writeFileSync(dest, 'stale');
      linkOrCopy(src, dest);
      assert.equal(readFileSync(dest, 'utf8'), 'video');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('the process runner passes every argument through without a shell', () => {
    const tricky = `$(echo hi); rm -rf / && \`x\` | y > z "q" 'r' %PATH% ^&`;
    const proc = spawnRunner([
      process.execPath,
      '-e',
      'process.stdout.write(process.argv[1])',
      tricky,
    ]);
    assert.equal(proc.status, 0);
    assert.equal(proc.stdout, tricky);
    assert.doesNotMatch(SCRIPT_TEXT, /\bshell\s*:/);
  });

  test('the process runner reports a command that cannot start', () => {
    thrown(() => spawnRunner([path.join(tmpdir(), 'no-such-binary-hv')]), SpawnError);
  });
});

describe('prepare composition', () => {
  let fx: ClipFixture;
  beforeEach(() => {
    fx = new ClipFixture();
  });
  afterEach(() => fx.cleanup());

  function prepare(timing: (name: string) => Overrun | null): {
    html: string;
    warnings: string[];
    executed: Command[];
    linked: [string, string][];
  } {
    const raw = goodManifest(fx.clips);
    for (const clip of clipsOf(raw)) clip['in'] = 1.0;
    const { manifest, errors } = fx.validate(raw, { infos: [info(), info()] });
    assert.deepEqual(errors, []);
    const plan = buildSegmentPlan(manifest, manifest.clipInfos);
    const tc: Toolchain = { media: mediaTools(), render: renderTools() };
    const log = new BuildLog(path.join(fx.root, 'build-log.txt'));
    const executed: Command[] = [];
    const linked: [string, string][] = [];
    const steps: Steps = {
      runner: new FakeRunner().run,
      checkFrameTiming: (_tools, segment) => timing(path.basename(segment.clip.file)),
      execute: ({ command }) => executed.push(command),
      linkOrCopy: (src, dest) => linked.push([path.basename(src), path.basename(dest)]),
      measureLoudness: () => null,
      measureIntegrated: () => null,
      installBuildDeps: () => modules,
      prepareComposition,
    };
    const modules = fakeModules(path.join(fx.root, 'deps', 'node_modules'));
    const comp = path.join(fx.root, 'comp');
    prepareComposition({ tc, manifest, plan, comp, log, verbose: false, steps, modules });
    const assets = path.join(comp, 'assets');
    assert.equal(readFileSync(path.join(assets, 'js', 'gsap.min.js'), 'utf8'), 'gsap');
    for (const [name] of FALLBACK_FACES) {
      assert.equal(readFileSync(path.join(assets, 'fonts', name), 'utf8'), name);
    }
    return {
      html: readFileSync(path.join(comp, 'index.html'), 'utf8'),
      warnings: log.warnings(),
      executed,
      linked,
    };
  }

  test('an overrunning clip is retimed and played from zero', () => {
    const { html, warnings, executed, linked } = prepare((name) =>
      name === 'a.mp4' ? [15.275, 13.425] : null
    );
    assert.ok(executed.map((c) => c.label).includes('clip01.mp4'));
    assert.deepEqual(linked, [['b.mov', 'clip02.mov']]);
    assert.match(
      html,
      /<video id="v-01" src="assets\/clips\/clip01\.mp4"[^>]*data-media-start="0\.000"/
    );
    assert.match(
      html,
      /<video id="v-02" src="assets\/clips\/clip02\.mov"[^>]*data-media-start="1\.000"/
    );
    assert.ok(warnings.some((w) => w.startsWith('clip 1: the frame at 15.28s')));
  });

  test('a failed timing probe links the clip and warns', () => {
    const { html, warnings, executed, linked } = prepare((name) => {
      if (name === 'b.mov') throw new FrameTimingUnknown('ffprobe exited 1');
      return null;
    });
    assert.deepEqual(linked, [
      ['a.mp4', 'clip01.mp4'],
      ['b.mov', 'clip02.mov'],
    ]);
    assert.ok(!executed.map((c) => c.label).includes('clip02.mp4'));
    assert.match(
      html,
      /<video id="v-02" src="assets\/clips\/clip02\.mov"[^>]*data-media-start="1\.000"/
    );
    assert.ok(
      warnings.some((w) => w.startsWith('clip 2: could not check frame timing (ffprobe exited 1)'))
    );
  });
});

describe('build deps', () => {
  let root: string;
  let log: BuildLog;
  beforeEach(() => {
    root = tempDir();
    log = new BuildLog(path.join(root, 'build-log.txt'));
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  const registryUrl = 'https://user:s3cr3t-token@host.example/api/npm/npm/';

  /** An npm whose `ci` writes a complete, integrity-recorded tree, recording each argv. */
  function fakeNpm(
    calls: string[][],
    overrides: { status?: number; stderr?: string } = {}
  ): NpmRunner {
    return (argv, { cwd }): NpmResult => {
      calls.push([...argv]);
      if (overrides.status) {
        return { status: overrides.status, stdout: '', stderr: overrides.stderr ?? '' };
      }
      const modules = fakeModules(path.join(cwd, 'node_modules'));
      const packages: Record<string, unknown> = {};
      for (const [name, pin] of Object.entries(DEPS)) {
        mkdirSync(path.join(modules, name), { recursive: true });
        writeFileSync(
          path.join(modules, name, 'package.json'),
          JSON.stringify({ name, version: pin })
        );
        packages[`node_modules/${name}`] = { version: pin, integrity: INTEGRITY[name] };
      }
      writeFileSync(path.join(modules, '.package-lock.json'), JSON.stringify({ packages }));
      return { status: 0, stdout: '', stderr: '' };
    };
  }

  test('success returns node_modules, logs the command, and passes the registry on', () => {
    const calls: string[][] = [];
    const dest = path.join(root, 'deps');
    const modules = installBuildDeps({
      render: renderTools('https://mirror.example'),
      dest: dest,
      log,
      verbose: false,
      runner: fakeNpm(calls),
    });
    assert.equal(modules, path.join(dest, 'node_modules'));
    const argv = calls[0] ?? [];
    assert.equal(argv[argv.indexOf('--registry') + 1], 'https://mirror.example');
    assert.ok(log.lines.some((line) => line.startsWith('[build deps]')));
  });

  test('a token in the registry url is masked in the build log but not in the argv', () => {
    const calls: string[][] = [];
    installBuildDeps({
      render: renderTools(registryUrl),
      dest: path.join(root, 'deps'),
      log,
      verbose: false,
      runner: fakeNpm(calls),
    });
    const argv = calls[0] ?? [];
    assert.equal(argv[argv.indexOf('--registry') + 1], registryUrl);
    const logged = log.lines.join('\n');
    assert.ok(!logged.includes('s3cr3t-token'));
    assert.ok(logged.includes("--registry 'https://***@host.example/api/npm/npm/'"));
  });

  test('an npm login failure exits 2 with the registry hint', () => {
    const error = thrown(
      () =>
        installBuildDeps({
          render: renderTools(),
          dest: path.join(root, 'deps'),
          log,
          verbose: false,
          runner: fakeNpm([], { status: 1, stderr: 'npm error code E401' }),
        }),
      ToolchainError
    );
    assert.equal(error.exitCode, EXIT_TOOLCHAIN);
    assert.ok(error.message.includes('--npm-registry https://registry.npmjs.org'));
    assert.ok(error.cause instanceof SetupError);
    assert.ok(existsSync(path.join(root, 'build-log.txt')));
  });

  test('a kept build dir reuses its deps and a damaged one reinstalls', () => {
    const build = path.join(root, 'build');
    mkdirSync(build);
    const deps = path.join(build, 'deps');
    const calls: string[][] = [];
    const options = { verbose: false, runner: fakeNpm(calls) };
    const first = installBuildDeps({ render: renderTools(), dest: deps, log, ...options });
    reclaimBuildDir(build, { created: true, keep: true, log });
    assert.equal(installBuildDeps({ render: renderTools(), dest: deps, log, ...options }), first);
    assert.equal(calls.length, 1);
    assert.equal(calls[0]?.[1], 'ci');

    rmSync(path.join(first, ...GSAP_FILE));
    installBuildDeps({ render: renderTools(), dest: deps, log, ...options });
    assert.equal(calls.length, 2);
    assert.ok(existsSync(path.join(first, ...GSAP_FILE)));
  });

  test('a build dir that was not kept is reinstalled', () => {
    const build = path.join(root, 'build');
    mkdirSync(build);
    const calls: string[][] = [];
    const options = { verbose: false, runner: fakeNpm(calls) };
    installBuildDeps({ render: renderTools(), dest: path.join(build, 'deps'), log, ...options });
    reclaimBuildDir(build, { created: true, keep: false, log });
    assert.equal(existsSync(build), false);
    installBuildDeps({ render: renderTools(), dest: path.join(build, 'deps'), log, ...options });
    assert.equal(calls.length, 2);
  });

  test('the required files cover everything prepareComposition copies', () => {
    const required = REQUIRED_FILES.map(([name, rel]) => `${name}/${rel}`);
    assert.ok(required.includes(GSAP_FILE.join('/')));
    for (const [face] of FALLBACK_FACES) {
      assert.ok(required.includes(`${FONT_PACKAGE}/files/${face}`), face);
    }
  });

  test('a partial tree that npm cannot repair exits 2', () => {
    const deps = path.join(root, 'deps');
    for (const [name, pin] of Object.entries(DEPS)) {
      mkdirSync(path.join(deps, 'node_modules', name), { recursive: true });
      writeFileSync(
        path.join(deps, 'node_modules', name, 'package.json'),
        JSON.stringify({ name, version: pin })
      );
    }
    const error = thrown(
      () =>
        installBuildDeps({
          render: renderTools(),
          dest: deps,
          log,
          verbose: false,
          runner: () => ({ status: 0, stdout: '', stderr: '' }),
        }),
      ToolchainError
    );
    assert.equal(error.exitCode, EXIT_TOOLCHAIN);
    assert.ok(error.message.includes('gsap/dist/gsap.min.js'));
  });
});

describe('check report', () => {
  let fx: ClipFixture;
  beforeEach(() => {
    fx = new ClipFixture();
  });
  afterEach(() => fx.cleanup());

  function runCheck(stdout: string, status = 0): [string, string[]] {
    const { manifest, errors } = fx.validate(goodManifest(fx.clips), { infos: [info(), info()] });
    assert.deepEqual(errors, []);
    const plan = buildSegmentPlan(manifest, manifest.clipInfos);
    const tc: Toolchain = { media: mediaTools(), render: renderTools() };
    const out = path.join(fx.root, 'out');
    mkdirSync(path.join(out, 'build'), { recursive: true });
    const rendered: string[] = [];
    const steps: Steps = {
      runner: () => result({ status, stdout }),
      installBuildDeps: () => path.join(fx.root, 'node_modules'),
      prepareComposition: () => undefined,
      execute: ({ command }: { command: Command }) => {
        rendered.push(command.label);
        if (command.label === 'render.mp4') throw new RenderError('stop after check');
      },
      checkFrameTiming: () => null,
      measureLoudness: () => null,
      measureIntegrated: () => null,
      linkOrCopy: () => undefined,
    };
    try {
      renderReel({
        tc,
        manifest,
        plan,
        outputDir: out,
        args: {
          force: false,
          verbose: false,
          quality: 'draft',
          snapshots: false,
          keepIntermediates: false,
        },
        emit: () => undefined,
        steps,
      });
    } catch (error) {
      if (error instanceof RenderError) return [error.message, rendered];
      throw error;
    }
    return ['', rendered];
  }

  test('a status line before the report does not block the render', () => {
    const report = JSON.stringify({ ok: true, lint: { findings: [] } }, null, 2);
    const [message, rendered] = runCheck(`HEVC recording detected\n${report}\n`);
    assert.equal(message, 'stop after check');
    assert.deepEqual(rendered, ['render.mp4']);
  });

  test('leading lines do not hide a real check error', () => {
    const report = JSON.stringify({
      lint: { findings: [{ severity: 'error', code: 'bad', message: 'broken' }] },
    });
    const [message, rendered] = runCheck(`one\ntwo\nthree\n${report}`, 1);
    assert.ok(message.includes('found 1 error(s)'));
    assert.ok(message.includes('error: bad broken'));
    assert.deepEqual(rendered, []);
  });

  test('no report at all is a clear error', () => {
    const [message, rendered] = runCheck('HEVC recording detected\n');
    assert.ok(message.includes('printed no JSON report'));
    assert.ok(!message.includes('found blocking error'));
    assert.ok(message.includes('HEVC recording detected'));
    assert.deepEqual(rendered, []);
  });
});

describe('draft render run', () => {
  let fx: ClipFixture;
  let outputDir: string;
  let manifestPath: string;
  let manifestText: string;
  let renderedDuration: number;
  let loudness: number;
  let executed: string[];
  let capturesPoster: boolean;
  let commands: Command[];
  const checkReport = JSON.stringify({ ok: true, lint: { findings: [] } });

  beforeEach(() => {
    fx = new ClipFixture();
    outputDir = path.join(fx.root, 'project');
    manifestPath = path.join(fx.root, 'manifest.json');
    manifestText = JSON.stringify(goodManifest(fx.clips));
    writeFileSync(manifestPath, manifestText, 'utf8');
    executed = [];
    capturesPoster = false;
    commands = [];
    renderedDuration = 0;
    loudness = -16.0;
  });
  afterEach(() => fx.cleanup());

  function planned(): number {
    const { manifest } = fx.validate(goodManifest(fx.clips), { infos: [info(), info()] });
    return totalDuration(buildSegmentPlan(manifest, manifest.clipInfos));
  }

  function renderDraft(): { code: number; out: string[] } {
    const raw = JSON.parse(manifestText) as JsonObject;
    const { manifest, errors } = fx.validate(raw, { infos: [info(), info()] });
    assert.deepEqual(errors, []);
    const plan = buildSegmentPlan(manifest, manifest.clipInfos);
    const tc: Toolchain = { media: mediaTools(), render: renderTools() };
    const runner: Runner = (argv) =>
      argv.includes('-show_streams')
        ? result({
            status: 0,
            stdout: JSON.stringify({
              streams: [
                { codec_type: 'video', width: 1920, height: 1080 },
                { codec_type: 'audio' },
              ],
              format: { duration: String(renderedDuration || totalDuration(plan)) },
            }),
          })
        : result({ status: 0, stdout: checkReport });
    const steps: Steps = {
      runner,
      installBuildDeps: () => path.join(fx.root, 'node_modules'),
      prepareComposition: () => undefined,
      execute: ({ command }: { command: Command }) => {
        executed.push(command.label);
        commands.push(command);
        if (command.label === 'highlights.mp4') {
          writeFileSync(path.join(outputDir, 'highlights.mp4'), 'baked');
        }
        if (command.label === 'render.mp4') {
          writeFileSync(path.join(outputDir, 'build', 'render.mp4'), 'reel');
        }
        if (command.label === 'poster' && capturesPoster) {
          const posterDir = path.join(outputDir, 'build', 'poster');
          mkdirSync(posterDir, { recursive: true });
          writeFileSync(path.join(posterDir, 'frame-00-at-4.8s.png'), 'png');
        }
      },
      checkFrameTiming: () => null,
      measureLoudness: () => null,
      measureIntegrated: () => loudness,
      linkOrCopy: () => undefined,
    };
    const out: string[] = [];
    const code = renderReel({
      tc,
      manifest,
      plan,
      outputDir,
      args: {
        force: false,
        verbose: false,
        quality: 'draft',
        snapshots: false,
        keepIntermediates: false,
      },
      emit: (line: string) => out.push(line),
      steps,
    });
    return { code, out };
  }

  test('a draft render writes the reel and prints its path last', () => {
    const { code, out } = renderDraft();
    const output = path.join(outputDir, 'highlights.mp4');
    assert.equal(code, EXIT_OK);
    assert.equal(readFileSync(output, 'utf8'), 'reel');
    assert.equal(out.at(-1), output);
    assert.deepEqual(executed, ['render.mp4', 'poster']);
  });

  test('a draft bakes the poster in as frame 0 when the snapshot is captured', () => {
    capturesPoster = true;
    const { code } = renderDraft();
    assert.equal(code, EXIT_OK);
    assert.deepEqual(executed, ['render.mp4', 'poster', 'highlights.mp4']);
    assert.equal(readFileSync(path.join(outputDir, 'highlights.mp4'), 'utf8'), 'baked');
  });

  test('a draft bakes the poster with the fast draft encode, not delivery settings', () => {
    capturesPoster = true;
    renderDraft();
    const argv = commands.find((command) => command.label === 'highlights.mp4')?.argv ?? [];
    assert.equal(argv[argv.indexOf('-preset:v:0') + 1], 'veryfast');
    assert.equal(argv[argv.indexOf('-crf:v:0') + 1], '23');
  });

  test('a poster left in the build folder by an earlier run is not baked in', () => {
    capturesPoster = true;
    const stale = path.join(outputDir, 'build', 'poster');
    mkdirSync(stale, { recursive: true });
    writeFileSync(path.join(stale, 'frame-00-at-3.5s.png'), 'old');
    renderDraft();
    const argv = commands.find((command) => command.label === 'highlights.mp4')?.argv ?? [];
    const posterInput = argv[argv.indexOf('-i', argv.indexOf('-i') + 1) + 1];
    assert.equal(posterInput, path.join(outputDir, 'build', 'poster', 'frame-00-at-4.8s.png'));
  });

  test('the source manifest is never rewritten', () => {
    renderDraft();
    assert.equal(readFileSync(manifestPath, 'utf8'), manifestText);
  });

  test('a successful run removes the build folder', () => {
    renderDraft();
    assert.equal(existsSync(path.join(outputDir, 'build')), false);
  });

  test('a rendered duration within a quarter second is not warned', () => {
    renderedDuration = planned() + 0.2;
    const { code, out } = renderDraft();
    assert.equal(code, EXIT_OK);
    assert.equal(
      out.some((line) => line.includes('differs from the planned')),
      false
    );
  });

  test('a rendered duration off by more than a quarter second is warned', () => {
    const plannedSeconds = planned();
    renderedDuration = plannedSeconds + 0.6;
    const { out } = renderDraft();
    assert.ok(
      out.includes(
        `warning: rendered duration ${renderedDuration.toFixed(2)}s differs from the planned ${plannedSeconds.toFixed(2)}s`
      )
    );
    assert.equal(out.at(-1), path.join(outputDir, 'highlights.mp4'));
  });

  test('loudness within 3 LU of the target is not warned', () => {
    loudness = -17.5;
    const { out } = renderDraft();
    assert.equal(
      out.some((line) => line.includes('reel loudness')),
      false
    );
  });

  test('loudness more than 3 LU from the target is warned', () => {
    loudness = -21.0;
    const { out } = renderDraft();
    assert.ok(out.includes('warning: reel loudness is -21.0 LUFS (target -16)'));
  });
});

describe('dry run', () => {
  let fx: ClipFixture;
  let outputDir: string;
  let manifestPath: string;
  let env: Record<string, string>;
  const payload = JSON.stringify({
    streams: [{ codec_type: 'video', width: 1280, height: 720 }, { codec_type: 'audio' }],
    format: { duration: '6.0' },
  });
  const probeRunner: Runner = (argv, options) =>
    argv.includes('-show_streams')
      ? result({ status: 0, stdout: payload })
      : new FakeRunner().run(argv, options);

  beforeEach(() => {
    fx = new ClipFixture();
    const ffmpeg = stubFfmpeg(path.join(fx.root, 'bin'));
    outputDir = path.join(fx.root, 'project');
    manifestPath = path.join(fx.root, 'manifest.json');
    writeFileSync(manifestPath, JSON.stringify(goodManifest(fx.clips, { music: true })), 'utf8');
    env = {
      TPM_HIGHLIGHTS_FFMPEG: ffmpeg,
      TPM_HIGHLIGHTS_FFPROBE: path.join(path.dirname(ffmpeg), 'ffprobe'),
    };
  });
  afterEach(() => fx.cleanup());

  function runMain(...extra: string[]): [number, string] {
    const out: string[] = [];
    const code = main(['--manifest', manifestPath, '--output-dir', outputDir, ...extra], {
      env,
      which: noWhich,
      runner: probeRunner,
      out: (line) => out.push(line),
    });
    return [code, out.join('\n')];
  }

  test('dry run prints the plan and every command and writes nothing', () => {
    const [code, report] = runMain('--dry-run', '--quality', 'draft');
    assert.equal(code, EXIT_OK);
    assert.ok(report.includes('dry run — nothing was written'));
    assert.ok(report.includes('music: on'));
    assert.ok(report.includes('quality: draft'));
    assert.equal(report.split('[clip0').length - 1, 4);
    assert.ok(report.includes('[score.wav]'));
    assert.ok(report.includes('[check]'));
    assert.ok(report.includes('render --quality draft'));
    assert.ok(!existsSync(outputDir));
  });

  test('dry run masks a token in the registry url', () => {
    const [code, report] = runMain(
      '--dry-run',
      '--npm-registry',
      'https://user:s3cr3t-token@host.example/api/npm/npm/'
    );
    assert.equal(code, EXIT_OK);
    assert.ok(!report.includes('s3cr3t-token'));
    assert.ok(report.includes('[build deps]'));
    assert.ok(report.includes("--registry 'https://***@host.example/api/npm/npm/'"));
  });

  test('dry run timeline matches the segment math', () => {
    const [code, report] = runMain('--dry-run');
    assert.equal(code, EXIT_OK);
    assert.ok(report.includes('total 27.00s (6 segments, 0.6s wipe at each of 5 cuts)'));
  });

  test('existing output stops the run before any render', () => {
    mkdirSync(outputDir);
    writeFileSync(path.join(outputDir, 'highlights.mp4'), 'x');
    const [code, err] = quietMain(
      ['--manifest', manifestPath, '--output-dir', outputDir, '--dry-run'],
      {
        env,
        runner: probeRunner,
      }
    );
    assert.equal(code, EXIT_MANIFEST);
    assert.ok(err.includes('--force'));
  });

  test('dry run is not refused by a leftover build dir', () => {
    mkdirSync(path.join(outputDir, 'build'), { recursive: true });
    assert.equal(runMain('--dry-run')[0], EXIT_OK);
  });

  test('invalid manifest exits three with every problem', () => {
    writeFileSync(manifestPath, JSON.stringify({ title: '', clips: [] }), 'utf8');
    const [code, err] = quietMain(['--manifest', manifestPath, '--dry-run'], {
      env,
      runner: probeRunner,
    });
    assert.equal(code, EXIT_MANIFEST);
    assert.ok(err.includes('manifest has 3 problems'));
    assert.ok(err.includes('re-interviewing'));
  });

  test('validate only accepts a good manifest', () => {
    const [code, report] = runMain('--validate-only');
    assert.equal(code, EXIT_OK);
    assert.deepEqual(splitLines({ text: report }), [
      'manifest OK',
      'title-card pills:',
      '  01  Clip 0 walkthrough',
      '  02  Clip 1 walkthrough',
    ]);
  });

  test('validate only names the clip whose about line needs a pill', () => {
    const raw = goodManifest(fx.clips);
    clipAt(raw, 0)['about'] = 'Caret toolbars, new layout and controls';
    writeFileSync(manifestPath, JSON.stringify(raw), 'utf8');
    const [code, err] = quietMain(['--manifest', manifestPath, '--validate-only'], {
      env,
      runner: probeRunner,
    });
    assert.equal(code, EXIT_MANIFEST);
    assert.ok(err.includes('clip 1: about is 39 characters, too long for its title-card pill'));
  });

  test('validate only enforces the trim rules', () => {
    const raw = goodManifest(fx.clips);
    clipAt(raw, 0)['out'] = 30;
    writeFileSync(manifestPath, JSON.stringify(raw), 'utf8');
    const [code, err] = quietMain(['--manifest', manifestPath, '--validate-only'], {
      env,
      runner: probeRunner,
    });
    assert.equal(code, EXIT_MANIFEST);
    assert.ok(err.includes('past the end of the recording'));
  });

  test('validate only says so when it could not check durations', () => {
    env = {};
    const [code, report] = runMain('--validate-only');
    assert.equal(code, EXIT_OK);
    assert.ok(report.includes('clip durations not checked'));
  });
});

describe('python compatible formatting', () => {
  test('fixed rounds the exact binary value half to even', () => {
    const cases: [number, number, string][] = [
      [6.125, 2, '6.12'],
      [13.625, 2, '13.62'],
      [16.125, 2, '16.12'],
      [2.0625, 3, '2.062'],
      [0.125, 2, '0.12'],
      [0.375, 2, '0.38'],
      [1.005, 2, '1.00'],
      [2.675, 2, '2.67'],
      [25.6875, 2, '25.69'],
      [15.275, 2, '15.28'],
      [0, 3, '0.000'],
      [-0.0, 1, '-0.0'],
      [-0.0001, 2, '-0.00'],
      [7.5, 0, '8'],
      [6.5, 0, '6'],
      [1e21, 1, '1000000000000000000000.0'],
      [Infinity, 2, 'inf'],
      [Number.NaN, 2, 'nan'],
    ];
    for (const [value, places, expected] of cases) {
      assert.equal(fixed(value, places), expected, `${value} to ${places}`);
    }
  });

  test('general matches python g formatting', () => {
    const cases: [number, string][] = [
      [6.125, '6.125'],
      [-16, '-16'],
      [-1.5, '-1.5'],
      [11, '11'],
      [0.72, '0.72'],
      [2.062, '2.062'],
      [1234.5678, '1234.57'],
      [100000, '100000'],
      [1234567, '1.23457e+06'],
      [999999.5, '1e+06'],
      [0.0001, '0.0001'],
      [0.00001, '1e-05'],
      [1e16, '1e+16'],
      [0, '0'],
      [-0.0, '-0'],
      [Infinity, 'inf'],
    ];
    for (const [value, expected] of cases) assert.equal(general(value), expected, String(value));
  });

  test('round and float parsing follow python', () => {
    assert.equal(pyRound(2.0625, 3), 2.062);
    assert.equal(pyRound(18.1875, 3), 18.188);
    assert.equal(parseFloatStrict(' 1_000.5 '), 1000.5);
    assert.equal(parseFloatStrict('-Infinity'), -Infinity);
    assert.ok(Number.isNaN(parseFloatStrict('nan') ?? 0));
    for (const bad of ['', ' ', '1__0', '_1', '0x1', '1e', '.', 'infinit']) {
      assert.equal(parseFloatStrict(bad), null, bad);
    }
  });

  test('whitespace, lines, and lengths follow python strings', () => {
    assert.equal(strip('\u00a0\u2003 title\t\n'), 'title');
    assert.equal(strip('\ufefftitle'), '\ufefftitle');
    assert.deepEqual(words(' a\u3000b\r\nc '), ['a', 'b', 'c']);
    assert.deepEqual(splitLines({ text: 'a\r\nb\rc\n\nd' }), ['a', 'b', 'c', '', 'd']);
    assert.deepEqual(splitLines({ text: 'a\r\nb\n', keepEnds: true }), ['a\r\n', 'b\n']);
    assert.deepEqual(splitLines({ text: '' }), []);
    assert.equal(charCount('café 🎬'), 6);
  });

  test('read text turns crlf and cr line endings into lf', () => {
    const dir = tempDir();
    try {
      const file = path.join(dir, 'template.html');
      writeFileSync(file, '<p>\r\n  @@TITLE@@\r</p>\r\n', 'utf8');
      assert.equal(readText(file), '<p>\n  @@TITLE@@\n</p>\n');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('end to end', () => {
  test(
    'two clips render into a reel',
    {
      skip:
        process.env['TPM_HIGHLIGHTS_E2E'] !== '1' &&
        'set TPM_HIGHLIGHTS_E2E=1 to render a real reel',
    },
    () => {
      const which = pathWhich({ env: process.env });
      const ffmpeg = which('ffmpeg');
      const ffprobe = which('ffprobe');
      assert.ok(ffmpeg && ffprobe, 'FFmpeg is required for the end-to-end test');
      const root = tempDir();
      try {
        const clips = [0, 1].map((index) => {
          const file = path.join(root, `clip${index}.mp4`);
          const made = spawnRunner([
            ffmpeg,
            '-y',
            '-hide_banner',
            '-loglevel',
            'error',
            '-nostdin',
            '-f',
            'lavfi',
            '-i',
            'testsrc2=size=1280x720:rate=30:duration=3',
            '-f',
            'lavfi',
            '-i',
            `sine=frequency=${330 + index * 110}:duration=3`,
            '-c:v',
            'libx264',
            '-pix_fmt',
            'yuv420p',
            '-preset',
            'ultrafast',
            '-c:a',
            'aac',
            '-shortest',
            file,
          ]);
          assert.equal(made.status, 0, made.stderr);
          return file;
        });
        const manifestPath = path.join(root, 'manifest.json');
        writeFileSync(manifestPath, JSON.stringify(goodManifest(clips, { music: true })), 'utf8');
        const argv = [
          '--manifest',
          manifestPath,
          '--output-dir',
          path.join(root, 'out'),
          '--quality',
          'draft',
        ];
        const registry = process.env['TPM_HIGHLIGHTS_NPM_REGISTRY'];
        if (registry) argv.push('--npm-registry', registry);
        const out: string[] = [];
        const code = main(argv, { out: (line) => out.push(line) });
        assert.equal(code, EXIT_OK, out.join('\n'));
        const output = out.at(-1) ?? '';
        assert.equal(output, path.join(root, 'out', 'highlights.mp4'));
        assert.ok(existsSync(output));
        const probed = spawnRunner([
          ffprobe,
          '-v',
          'error',
          '-show_streams',
          '-show_format',
          '-of',
          'json',
          output,
        ]);
        assert.equal(probed.status, 0, probed.stderr);
        const probe = parseJson(
          probed.stdout,
          hasFields<{ format: { duration: string }; streams: { codec_type: string }[] }>({
            format: hasFields<{ duration: string }>({ duration: isString }),
            streams: isArrayOf(hasFields<{ codec_type: string }>({ codec_type: isString })),
          }),
          'ffprobe output'
        );
        assert.ok(Math.abs(Number(probe.format.duration) - 21.0) <= 0.3);
        assert.ok(probe.streams.some((s) => s.codec_type === 'audio'));
        assert.ok(!existsSync(path.join(root, 'out', 'build')));
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    }
  );
});

describe('skill docs agree with the assembler', () => {
  const skillDir = path.join(import.meta.dirname, '..');
  const doc = (name: string): string => readFileSync(path.join(skillDir, name), 'utf8');

  test('the command-line reference lists every flag the parser accepts', () => {
    const flags = (text: string): string[] =>
      [...new Set([...text.matchAll(/(?<![\w-])--[a-z][a-z-]+/g)].map(([flag]) => flag))].sort();
    const cli = doc('references/assemble_cli.md');
    const block = cli.slice(cli.indexOf('```'), cli.lastIndexOf('```'));
    assert.deepEqual(
      flags(block),
      flags(HELP).filter((flag) => flag !== '--help')
    );
    assert.ok(block.includes('node <path-to-this-skill>/scripts/assemble.ts --manifest PATH'));
  });

  test('step 0 stops below the node floor the assembler enforces', () => {
    const skill = doc('SKILL.md');
    const step0 = skill.slice(skill.indexOf('### Step 0'), skill.indexOf('### Step 1'));
    assert.ok(step0.includes('node -p process.versions.node'));
    assert.ok(step0.includes(`below ${NODE_MIN_MAJOR}, stop here`));
    assert.ok(step0.includes(`nvm install ${NODE_MIN_MAJOR}`));
    assert.ok(step0.includes('winget install --id OpenJS.NodeJS.LTS -e'));
    assert.ok(SCRIPT_TEXT.includes("'OpenJS.NodeJS.LTS'"));
    assert.ok(
      skill.indexOf('### Step 0') < skill.indexOf('node <path-to-this-skill>/scripts/assemble.ts')
    );
  });

  test('every assembler command in the docs runs the typescript entry point with node', () => {
    for (const name of [
      'SKILL.md',
      'references/assemble_cli.md',
      'references/toolchain_setup.md',
      'references/clip_interview.md',
      'references/render_review.md',
    ]) {
      const commands = [...doc(name).matchAll(/^.*scripts\/assemble\.\w+ .*$/gm)].map(
        ([line]) => line
      );
      assert.ok(commands.length > 0, name);
      for (const command of commands) {
        assert.match(
          command,
          /^node <path-to-this-skill>\/scripts\/assemble\.ts /,
          `${name}: ${command}`
        );
      }
    }
  });

  test('the exit-code table matches the codes the assembler returns', () => {
    const skill = doc('SKILL.md');
    const table = skill.slice(skill.indexOf('## Troubleshooting'), skill.indexOf('## Limitations'));
    const codes = [...table.matchAll(/^\| (\d) \| ([^|]+) \|/gm)].map(([, code, meaning]) => [
      Number(code),
      meaning?.trim(),
    ]);
    assert.deepEqual(codes, [
      [EXIT_OK, 'success'],
      [EXIT_INTERNAL, 'unexpected internal error'],
      [EXIT_TOOLCHAIN, 'toolchain unusable'],
      [EXIT_MANIFEST, 'invalid manifest or inputs'],
      [EXIT_RENDER, 'a render step failed'],
    ]);
  });
});
