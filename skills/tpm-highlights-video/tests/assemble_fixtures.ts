import assert from 'node:assert/strict';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
  hasFields,
  isArrayOf,
  isBoolean,
  isString,
  parseJson,
} from '../../../scripts/test-json.ts';
import { main } from '../scripts/assemble.ts';
import { defaultArgs } from '../scripts/cli_args.ts';
import {
  FALLBACK_FACES,
  FONT_PACKAGE,
  GSAP_FILE,
  HYPERFRAMES_VERSION,
  type Runner,
  type RunOptions,
  type RunResult,
  system,
  type System,
  type Which,
} from '../scripts/core.ts';
import { type ClipInfo, type Manifest, type Probe, validateManifest } from '../scripts/manifest.ts';
import type { JsonObject } from '../scripts/text_format.ts';
import type { Args, MediaTools, RenderTools } from '../scripts/toolchain.ts';

export const PINS_PATTERN = /gsap@\d+\.\d+\.\d+, @fontsource\/source-sans-3@\d+\.\d+\.\d+/;

const SCRIPTS_DIR = path.join(import.meta.dirname, '..', 'scripts');
export const SCRIPT_TEXT = readdirSync(SCRIPTS_DIR)
  .filter((name) => name.endsWith('.ts'))
  .map((name) => readFileSync(path.join(SCRIPTS_DIR, name), 'utf8'))
  .join('\n');
export const CORE_TEXT = readFileSync(path.join(SCRIPTS_DIR, 'core.ts'), 'utf8');

export const DOCTOR_OK = JSON.stringify({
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

export function doctorPayload(overrides: Record<string, boolean>): string {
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

export function tempDir(prefix = 'hv-test-'): string {
  return realpathSync(mkdtempSync(path.join(tmpdir(), prefix)));
}

export function makeExe({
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
export function stubFfmpeg(directory: string, version = '9.0.2'): string {
  const ffmpeg = makeExe({
    directory,
    name: 'ffmpeg',
    body: `echo 'ffmpeg version ${version} Copyright (c) 2000-2026 the FFmpeg developers'`,
  });
  makeExe({ directory, name: 'ffprobe' });
  return ffmpeg;
}

export const noWhich: Which = () => null;

export function result({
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
export class FakeRunner {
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

export function sysWith(overrides: Partial<System> = {}): System {
  return system({ env: {}, which: noWhich, runner: new FakeRunner().run, ...overrides });
}

export function cliArgs(overrides: Partial<Args> = {}): Args {
  return { ...defaultArgs(), ...overrides };
}

/** Run the CLI with stderr captured, for the cases that are meant to fail. */
export function quietMain(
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

export function thrown<T extends Error>(
  fn: () => unknown,
  type: abstract new (...args: never[]) => T
): T {
  try {
    fn();
  } catch (error) {
    assert.ok(error instanceof type, `expected ${type.name}, got ${String(error)}`);
    return error;
  }
  return assert.fail(`expected ${type.name} to be thrown`);
}

/** A `node_modules` folder holding the files `prepareComposition` copies. */
export function fakeModules(modules: string): string {
  const gsap = path.join(modules, ...GSAP_FILE);
  mkdirSync(path.dirname(gsap), { recursive: true });
  writeFileSync(gsap, 'gsap');
  const fonts = path.join(modules, FONT_PACKAGE, 'files');
  mkdirSync(fonts, { recursive: true });
  for (const [name] of FALLBACK_FACES) writeFileSync(path.join(fonts, name), name);
  return modules;
}

export function mediaTools(): MediaTools {
  return { ffmpeg: '/fake/bin/ffmpeg', ffprobe: '/fake/bin/ffprobe', version: '9.0.2' };
}

export function renderTools(registry: string | null = null): RenderTools {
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

export function info({
  duration = 6.0,
  hasAudio = true,
  width = 1920,
  height = 1080,
}: { duration?: number; hasAudio?: boolean; width?: number; height?: number } = {}): ClipInfo {
  return { duration, hasAudio, width, height };
}

export function goodManifest(clipFiles: readonly string[], overrides: JsonObject = {}): JsonObject {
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

export function clipsOf(raw: JsonObject): JsonObject[] {
  return raw['clips'] as JsonObject[];
}

export function clipAt(raw: JsonObject, index: number): JsonObject {
  const clip = clipsOf(raw)[index];
  assert.ok(clip);
  return clip;
}

/** Temp dir with fake recording files; probes are injected, never run. */
export class ClipFixture {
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
