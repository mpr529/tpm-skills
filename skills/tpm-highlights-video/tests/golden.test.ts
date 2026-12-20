/**
 * Replays the outputs recorded from the Python assembler before it was ported
 * (`fixtures/golden/`), so the TypeScript port is held to the same text, plan, and composition.
 *
 * `ported()` lists every intended difference; anything else in the output must match exactly.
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
  isNumber,
  isRecord,
  isRecordOf,
  isString,
  parseJson,
  readJson,
} from '../../../scripts/test-json.ts';
import {
  BuildLog,
  FALLBACK_FACES,
  FONT_PACKAGE,
  FrameTimingUnknown,
  GSAP_FILE,
  HYPERFRAMES_VERSION,
  buildSegmentPlan,
  chapterSummary,
  compositionHtml,
  cueSheet,
  fontFaces,
  linkOrCopy,
  loadTokens,
  main,
  manifestToDict,
  parseProbePayload,
  posterTime,
  prepareComposition,
  reelPlan,
  snapshotTimes,
  totalDuration,
  validateManifest,
  type ClipAssets,
  type ClipInfo,
  type JsonObject,
  type Runner,
  type RunResult,
  type Steps,
  type Toolchain,
  type Which,
} from '../scripts/assemble.ts';

/** The pinned packages in `build deps:`, by name and order; the versions are Renovate's to move. */
const PINS_PATTERN = /gsap@\d+\.\d+\.\d+, @fontsource\/source-sans-3@\d+\.\d+\.\d+/g;
const MASKED_PINS = 'gsap@<version>, @fontsource/source-sans-3@<version>';

function maskPins(text: string): string {
  return text.replaceAll(PINS_PATTERN, MASKED_PINS);
}

const SKILL = path.resolve(import.meta.dirname, '..');
const FIXTURES = path.join(import.meta.dirname, 'fixtures');
const GOLDEN = path.join(FIXTURES, 'golden');

function fixture(name: string): string {
  return readFileSync(path.join(FIXTURES, name), 'utf8');
}

function golden(name: string): string {
  return readFileSync(path.join(GOLDEN, name), 'utf8');
}

/** The HyperFrames pin the goldens were recorded at; Renovate moves the pin in assemble.ts. */
const RECORDED_HYPERFRAMES = '0.8.81';

/** The recording with the HyperFrames version it was made at swapped for the current pin. */
function pinned(text: string): string {
  return text.replaceAll(RECORDED_HYPERFRAMES, HYPERFRAMES_VERSION);
}

const PROBES = parseJson(fixture('probes.json'), isRecord, 'probes.json');
const DOCTOR = pinned(fixture('doctor.json'));

/** The intended differences between the Python output and the TypeScript port. */
function ported(text: string): string {
  return pinned(text)
    .replaceAll('assemble.py', 'assemble.ts')
    .replaceAll('synth.mjs', 'synth.ts')
    .replaceAll(
      'npm registry for the npx calls only',
      'npm registry for the npm and npx calls only'
    )
    .replaceAll('Node.js 22+', 'Node.js 26+')
    .replaceAll('nvm install 22', 'nvm install 26')
    .replace(
      /^ {4}sudo (?:apt-get|dnf) install -y nodejs\n {4}needs sudo: the user runs this one; --install stops here$/gm,
      '    nvm install 26\n    nvm is a shell function: the user runs this one; --install stops here'
    )
    .replaceAll(
      'needs sudo: the user runs this one',
      'needs administrator rights (sudo): the user runs this one'
    )
    .replaceAll(
      'stops\n  before anything that needs sudo.',
      'stops\n  before anything that needs administrator rights (sudo).'
    )
    .replaceAll(
      'needs sudo, so it was not run',
      'needs administrator rights (sudo), so it was not run'
    )
    .replaceAll('(never sudo) and exit', '(never as administrator) and exit')
    .replace(
      '  HyperFrames from the public registry for this command only.\n',
      '  HyperFrames and the build packages from the public registry for this\n  command only.\n'
    )
    .replace(/^( {2}brand font: )/m, (_, label: string) => `${BUILD_DEPS_CHECK_LINES}${label}`)
    .replace(
      /^( {2}Commands \(composition = <root>\/out\/build\/composition\)\n)/m,
      (_, header: string) => `${header}${buildDepsCommandLine(text)}`
    );
}

const BUILD_DEPS_CHECK_LINES =
  '  npm:           <root>/bin/npm\n' +
  `  build deps:    ${MASKED_PINS} (installed into build/deps/ at render)\n`;

/** The `[build deps]` line the dry run now lists first, derived from the recorded npx calls. */
function buildDepsCommandLine(text: string): string {
  const npm = text.includes('<root>/bin/npx') ? '<root>/bin/npm' : 'npm';
  const registry = text.match(/npx -y --registry (\S+)/)?.[1];
  const scope = registry ? ` --registry ${registry} --@fontsource:registry=${registry}` : '';
  return `    [build deps] ${npm} ci --prefix <root>/out/build/deps --ignore-scripts --no-audit --no-fund --prefer-offline${scope}\n`;
}

/** JSON printed by Python (`5.0`, `", "` separators) compared by value instead of by text. */
function normalizeReel(html: string): string {
  const marker = 'window.REEL = ';
  const start = html.indexOf(marker) + marker.length;
  const end = html.indexOf(';\n', start);
  const reel: unknown = JSON.parse(html.slice(start, end));
  return `${html.slice(0, start)}${JSON.stringify(reel)}${html.slice(end)}`;
}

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
  status: number;
  stdout: string;
  stderr: string;
}

const CASES = parseJson(
  golden('cli.json'),
  isArrayOf(
    hasFields<CliCase>({
      name: isString,
      argv: isArrayOf(isString),
      env: isRecordOf(isString),
      platform: (value): value is NodeJS.Platform => isString(value),
      status: isNumber,
      stdout: isString,
      stderr: isString,
    })
  ),
  'cli.json'
);

describe('command line goldens recorded from the python assembler', () => {
  test('every recorded case is replayed', () => {
    assert.equal(CASES.length, 43);
    assert.equal(new Set(CASES.map((c) => c.name)).size, CASES.length);
  });

  for (const recorded of CASES) {
    test(recorded.name, () => {
      const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'hv-golden-')));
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
        const text = (lines: string[]): string => scrub(lines.map((line) => `${line}\n`).join(''));
        assert.equal(status, recorded.status);
        assert.equal(maskPins(text(out)), ported(recorded.stdout));
        assert.equal(maskPins(text(err)), ported(recorded.stderr));
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    });
  }

  test('the intended differences are the only edits made to the recordings', () => {
    const recorded = CASES.map((c) => c.stdout + c.stderr).join('');
    const after = ported(recorded);
    assert.ok(recorded.includes('assemble.py'));
    assert.ok(recorded.includes('Node.js 22+'));
    assert.ok(recorded.includes('sudo apt-get install -y nodejs'));
    assert.ok(!after.includes('assemble.py'));
    assert.ok(!after.includes('Node.js 22+'));
    assert.ok(!after.includes('install -y nodejs'));
    assert.equal(after.split('nvm install 26').length - 1, 9);
  });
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
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'hv-golden-')));
  try {
    fn(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

describe('composition goldens recorded from the python assembler', () => {
  test('the segment plan, cues, reel, and chapters match', () => {
    withRoot((root) => {
      const { manifest, plan } = composition(root);
      const expected = parseJson(golden('plan.json'), isRecord, 'plan.json');
      const scrub = scrubber(root);
      assert.deepEqual(
        plan.map((s) => ({
          kind: s.kind,
          start: s.start,
          duration: s.duration,
          clip_index: s.clipIndex,
          media_start: s.mediaStart,
        })),
        expected['plan']
      );
      assert.equal(totalDuration(plan), expected['total']);
      assert.equal(chapterSummary(manifest, plan), expected['chapters']);
      assert.deepEqual(
        JSON.parse(JSON.stringify(reelPlan({ manifest, plan, tokens: loadTokens() }))),
        expected['reel']
      );
      assert.deepEqual(JSON.parse(JSON.stringify(cueSheet(manifest, plan))), expected['cues']);
      assert.deepEqual(snapshotTimes(manifest, plan), expected['snapshots']);
      assert.equal(posterTime(plan), expected['poster']);
      assert.deepEqual(
        JSON.parse(scrub(JSON.stringify(manifestToDict(manifest)))),
        expected['manifest']
      );
    });
  });

  test('preparing the composition writes the same files, commands, and log', () => {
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

      const expected = parseJson(ported(golden('prepare.json')), isRecord, 'prepare.json');
      const files = readdirSync(comp, { recursive: true, encoding: 'utf8' })
        .map((file) => file.split(path.sep).join('/'))
        .sort();
      assert.deepEqual(files, expected['files']);
      assert.deepEqual(executed, expected['executed']);
      assert.deepEqual(log.lines.slice(2).map(scrub), expected['log']);
      assert.equal(
        normalizeReel(readFileSync(path.join(comp, 'index.html'), 'utf8')),
        normalizeReel(golden('composition/index.html'))
      );
      assert.deepEqual(
        JSON.parse(readFileSync(path.join(comp, 'cues.json'), 'utf8')),
        JSON.parse(golden('composition/cues.json'))
      );
    });
  });

  test('the light theme composition without music matches', () => {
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
      assert.equal(normalizeReel(html), normalizeReel(golden('composition-light.html')));
    });
  });
});
