/**
 * Every command-line path and the generated composition, pinned against the approved output in
 * cli_runs.test.ts.snapshot. The HyperFrames pin and the build-package versions are masked, so a
 * Renovate bump leaves the snapshot alone. After an intended change, rerun with
 *   node --test --test-update-snapshots skills/tpm-highlights-video/tests/cli_runs.test.ts
 * and review the snapshot diff in the pull request as you would code.
 */
import assert from 'node:assert/strict';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';

import {
  hasFields,
  isArrayOf,
  isBoolean,
  isRecord,
  isRecordOf,
  isString,
  parseJson,
  readJson,
} from '../../../scripts/test-json.ts';
import { BuildLog, main, prepareComposition, type Steps } from '../scripts/assemble.ts';
import {
  compositionHtml,
  cueSheet,
  fontFaces,
  loadTokens,
  reelPlan,
  type ClipAssets,
} from '../scripts/composition.ts';
import {
  FALLBACK_FACES,
  FONT_PACKAGE,
  GSAP_FILE,
  HYPERFRAMES_VERSION,
  type Runner,
  type RunResult,
  type Which,
} from '../scripts/core.ts';
import { FrameTimingUnknown, linkOrCopy, posterTime, snapshotTimes } from '../scripts/ffmpeg.ts';
import { manifestToDict, validateManifest, type ClipInfo } from '../scripts/manifest.ts';
import {
  buildSegmentPlan,
  chapterSummary,
  parseProbePayload,
  totalDuration,
} from '../scripts/plan.ts';
import { type JsonObject } from '../scripts/text_format.ts';
import { type Toolchain } from '../scripts/toolchain.ts';

/** The pinned packages in `build deps:`, by name and order; the versions are Renovate's to move. */
const PINS_PATTERN = /gsap@\d+\.\d+\.\d+, @fontsource\/source-sans-3@\d+\.\d+\.\d+/g;
const MASKED_PINS = 'gsap@<version>, @fontsource/source-sans-3@<version>';

function maskPins(text: string): string {
  return text.replaceAll(PINS_PATTERN, MASKED_PINS);
}

const SKILL = path.resolve(import.meta.dirname, '..');
const FIXTURES = path.join(import.meta.dirname, 'fixtures');

function fixture(name: string): string {
  return readFileSync(path.join(FIXTURES, name), 'utf8');
}

/** Masks the versions Renovate moves, so a bump changes no snapshot. */
function masked(text: string): string {
  return maskPins(text).replaceAll(HYPERFRAMES_VERSION, '<hyperframes>');
}

const PROBES = parseJson(fixture('probes.json'), isRecord, 'probes.json');
const DOCTOR = fixture('doctor.json').replaceAll('<hyperframes>', HYPERFRAMES_VERSION);

function doctorWithoutChrome(): string {
  const data = parseJson(
    DOCTOR,
    hasFields<{ checks: { name: string; ok: boolean; detail: string }[] }>({
      checks: isArrayOf(
        hasFields<{ name: string; ok: boolean; detail: string }>({
          name: isString,
          ok: isBoolean,
          detail: isString,
        })
      ),
    }),
    'doctor.json'
  );
  for (const check of data.checks) {
    if (check.name === 'Chrome') Object.assign(check, { ok: false, detail: 'not found' });
  }
  return JSON.stringify(data);
}

function fakeRunner({ doctor = DOCTOR, node = 'v26.13.1', authFail = false } = {}): Runner {
  return (argv): RunResult => {
    if (argv.at(-1) === '-v') return { status: 0, stdout: `${node}\n`, stderr: '' };
    if (argv.includes('-version')) {
      return { status: 0, stdout: 'ffmpeg version 9.0.2 Copyright (c) 2000-2026\n', stderr: '' };
    }
    if (argv.includes('doctor')) {
      if (authFail) {
        return {
          status: 1,
          stdout: '',
          stderr:
            'npm error code E401\nnpm error Incorrect or missing password.\nnpm error A complete log\n',
        };
      }
      return { status: 0, stdout: doctor, stderr: '' };
    }
    if (argv.includes('-show_streams')) {
      return {
        status: 0,
        stdout: JSON.stringify(PROBES[path.basename(argv.at(-1) ?? '')]),
        stderr: '',
      };
    }
    return { status: 0, stdout: '', stderr: '' };
  };
}

function stub(file: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, '#!/bin/sh\nexit 0\n', 'utf8');
  chmodSync(file, 0o755);
}

function project(root: string, overrides: JsonObject = {}): void {
  const raw = { ...parseJson(fixture('manifest.json'), isRecord, 'manifest.json'), ...overrides };
  for (const clip of raw['clips'] as unknown[]) {
    if (typeof clip !== 'object' || clip === null) continue;
    const file = String((clip as JsonObject)['file']);
    if (file.includes('..')) continue;
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), 'fake');
  }
  writeFileSync(path.join(root, 'manifest.json'), JSON.stringify(raw, null, 2), 'utf8');
}

const MANIFEST_OVERRIDES: Record<string, JsonObject> = {
  'dry-run delivery with registry': {
    theme: 'light',
    music: false,
    section_cards: false,
    lower_thirds: false,
  },
  'invalid manifest': {
    title: '',
    date: '2026-02-30',
    theme: 'neon',
    music: 'maybe',
    timing: { transition_seconds: 9, lower_third_fade: 'x' },
    audio: { target_i: 'loud' },
    clips: [
      { file: 'a.mp4', created_by: '', about: 'x'.repeat(31), in: 7 },
      { file: 'b.txt', created_by: 'Lee', about: 'Notes' },
      { file: '../escape.mp4', created_by: 'Kim', about: 'Escape' },
      'nope',
    ],
  },
};

const WHICH: Record<string, Which> = {
  'install dry-run darwin': (name) => (name === 'brew' ? '/opt/homebrew/bin/brew' : null),
  'install dry-run darwin with registry': (name) =>
    name === 'brew' ? '/opt/homebrew/bin/brew' : null,
  'install dry-run win32': (name) =>
    name === 'winget'
      ? 'C:\\Users\\Dana\\AppData\\Local\\Microsoft\\WindowsApps\\winget.exe'
      : null,
  'install dry-run linux apt': (name) => (name === 'apt-get' ? '/usr/bin/apt-get' : null),
  'install linux stops at sudo': (name) => (name === 'apt-get' ? '/usr/bin/apt-get' : null),
  'install dry-run linux dnf': (name) => (name === 'dnf' ? '/usr/bin/dnf' : null),
};

const RUNNERS: Record<string, Runner> = {
  'check with old node': fakeRunner({ node: 'v20.11.0' }),
  'check with chrome missing': fakeRunner({ doctor: doctorWithoutChrome() }),
  'install dry-run chrome only': fakeRunner({ doctor: doctorWithoutChrome() }),
  'check with npm login failure': fakeRunner({ authFail: true }),
};

/** Lays out every file any recorded case reads; each case gets its own copy. */
function world(name: string, root: string): void {
  for (const tool of ['ffmpeg', 'ffprobe', 'node', 'npm', 'npx'])
    stub(path.join(root, 'bin', tool));
  project(root, MANIFEST_OVERRIDES[name]);
  if (name === 'existing output') {
    mkdirSync(path.join(root, 'out'));
    writeFileSync(path.join(root, 'out', 'highlights.mp4'), 'x');
  }
  writeFileSync(path.join(root, 'bad.json'), '[1, 2]', 'utf8');
  const folder = path.join(root, 'folder');
  mkdirSync(path.join(folder, 'nested'), { recursive: true });
  for (const clip of ['b.MOV', 'a.mp4', 'notes.txt', 'c.webm', 'D.mkv', 'e.M4V']) {
    writeFileSync(path.join(folder, clip), 'x');
  }
  writeFileSync(path.join(folder, 'nested', 'd.mp4'), 'x');
  mkdirSync(path.join(folder, 'dir.mp4'));
  mkdirSync(path.join(root, 'empty'));
}

function scrubber(root: string): (text: string) => string {
  return (text) =>
    text
      .replaceAll(root, '<root>')
      .replaceAll(SKILL, '<skill>')
      .replaceAll(path.dirname(root) + path.sep, '<parent>/');
}

interface CliCase {
  name: string;
  argv: string[];
  env: Record<string, string>;
  platform: NodeJS.Platform;
}

const CASES = parseJson(
  fixture('cli_cases.json'),
  isArrayOf(
    hasFields<CliCase>({
      name: isString,
      argv: isArrayOf(isString),
      env: isRecordOf(isString),
      platform: (value): value is NodeJS.Platform => isString(value),
    })
  ),
  'cli_cases.json'
);

const asText = { serializers: [(text: string) => text] };

describe('command line', () => {
  test('every case has its own name', () => {
    assert.equal(new Set(CASES.map((c) => c.name)).size, CASES.length);
  });

  for (const recorded of CASES) {
    test(recorded.name, (t) => {
      const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'hv-cli-')));
      try {
        world(recorded.name, root);
        const unscrub = (text: string): string => text.replaceAll('<root>', root);
        const out: string[] = [];
        const err: string[] = [];
        const status = main(recorded.argv.map(unscrub), {
          env: Object.fromEntries(Object.entries(recorded.env).map(([k, v]) => [k, unscrub(v)])),
          which: WHICH[recorded.name] ?? (() => null),
          runner: RUNNERS[recorded.name] ?? fakeRunner(),
          platform: recorded.platform,
          out: (line) => out.push(line),
          err: (line) => err.push(line),
        });
        const scrub = scrubber(root);
        const text = (lines: string[]): string =>
          masked(scrub(lines.map((line) => `${line}\n`).join('')));
        t.assert.snapshot(
          `status: ${status}\n== stdout\n${text(out)}== stderr\n${text(err)}`,
          asText
        );
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    });
  }
});

const INFOS: Record<string, ClipInfo> = Object.fromEntries(
  Object.entries(PROBES).map(([name, payload]) => [
    name,
    parseProbePayload(JSON.stringify(payload)),
  ])
);

function composition(root: string, overrides: JsonObject = {}) {
  project(root);
  const raw = {
    ...readJson(path.join(root, 'manifest.json'), isRecord, 'manifest.json'),
    ...overrides,
  };
  const { manifest, errors } = validateManifest(raw, {
    baseDir: root,
    probe: (file) => {
      const found = INFOS[path.basename(file)];
      assert.ok(found);
      return found;
    },
  });
  assert.deepEqual(errors, []);
  return { manifest, plan: buildSegmentPlan(manifest, manifest.clipInfos) };
}

function withRoot(fn: (root: string) => void): void {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'hv-cli-')));
  try {
    fn(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

describe('composition', () => {
  test('the segment plan, cues, reel, and chapters', (t) => {
    withRoot((root) => {
      const { manifest, plan } = composition(root);
      const scrub = scrubber(root);
      t.assert.snapshot({
        plan: plan.map((s) => ({
          kind: s.kind,
          start: s.start,
          duration: s.duration,
          clip_index: s.clipIndex,
          media_start: s.mediaStart,
        })),
        total: totalDuration(plan),
        chapters: chapterSummary(manifest, plan),
        reel: reelPlan({ manifest, plan, tokens: loadTokens() }),
        cues: cueSheet(manifest, plan),
        snapshots: snapshotTimes(manifest, plan),
        poster: posterTime(plan),
        manifest: JSON.parse(scrub(JSON.stringify(manifestToDict(manifest)))) as unknown,
      });
    });
  });

  test('preparing the composition: files, commands, log, page, and cues', (t) => {
    withRoot((root) => {
      const { manifest, plan } = composition(root);
      const scrub = scrubber(root);
      const tc: Toolchain = {
        media: { ffmpeg: '/fake/bin/ffmpeg', ffprobe: '/fake/bin/ffprobe', version: '9.0.2' },
        render: {
          node: '/fake/bin/node',
          nodeVersion: '26.13.1',
          npx: '/fake/bin/npx',
          npxCommand: ['/fake/bin/npx'],
          npm: '/fake/bin/npm',
          npmCommand: ['/fake/bin/npm'],
          registry: null,
          doctor: [],
        },
      };
      const modules = path.join(root, 'deps', 'node_modules');
      mkdirSync(path.join(modules, 'gsap', 'dist'), { recursive: true });
      writeFileSync(path.join(modules, ...GSAP_FILE), 'gsap');
      const fonts = path.join(modules, FONT_PACKAGE, 'files');
      mkdirSync(fonts, { recursive: true });
      for (const [name] of FALLBACK_FACES) writeFileSync(path.join(fonts, name), name);
      const executed: JsonObject[] = [];
      const steps: Steps = {
        runner: () => assert.fail('nothing may run'),
        checkFrameTiming: (_tools, segment) => {
          const name = path.basename(segment.clip.file);
          if (name === 'a.mp4') return [15.275, 13.425];
          if (name === 'b.mov') throw new FrameTimingUnknown('ffprobe exited 1');
          return null;
        },
        measureLoudness: ({ segment }) =>
          path.basename(segment.clip.file) === 'a.mp4'
            ? {
                input_i: '-21.79',
                input_tp: '-16.52',
                input_lra: '0.00',
                input_thresh: '-31.79',
                target_offset: '-0.02',
              }
            : null,
        execute: ({ command, verbose, what }) => {
          executed.push({
            label: command.label,
            argv: command.argv.map(scrub),
            verbose,
            ...(what === undefined ? {} : { what }),
          });
        },
        measureIntegrated: () => -12.5,
        linkOrCopy,
        installBuildDeps: () => modules,
        prepareComposition,
      };
      const comp = path.join(root, 'out', 'build', 'composition');
      const log = new BuildLog(path.join(root, 'out', 'build-log.txt'));
      prepareComposition({ tc, manifest, plan, comp, log, verbose: false, steps, modules });

      const files = readdirSync(comp, { recursive: true, encoding: 'utf8' })
        .map((file) => file.split(path.sep).join('/'))
        .sort();
      t.assert.snapshot(
        JSON.parse(
          masked(JSON.stringify({ files, executed, log: log.lines.slice(2).map(scrub) }))
        ) as unknown
      );
      t.assert.snapshot(masked(readFileSync(path.join(comp, 'index.html'), 'utf8')), asText);
      t.assert.snapshot(readFileSync(path.join(comp, 'cues.json'), 'utf8'), asText);
    });
  });

  test('the light theme composition without music', (t) => {
    withRoot((root) => {
      const { manifest, plan } = composition(root, { theme: 'light', music: false });
      const assets: ClipAssets[] = manifest.clipInfos.map((inf, i) => {
        const n = String(i + 1).padStart(2, '0');
        return {
          video: `assets/clips/clip${n}.mp4`,
          audio: inf.hasAudio ? `assets/audio/clip${n}.wav` : null,
          still: `assets/stills/clip${n}.jpg`,
        };
      });
      const html = compositionHtml({
        manifest,
        plan,
        assets,
        tokens: loadTokens(),
        faces: fontFaces(),
        score: null,
      });
      t.assert.snapshot(masked(html), asText);
    });
  });
});
