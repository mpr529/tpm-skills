import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';

import { hasFields, isArrayOf, isString, parseJson } from '../../../scripts/test-json.ts';
import {
  BuildLog,
  installBuildDeps,
  main,
  reclaimBuildDir,
  renderReel,
  type Steps,
} from '../scripts/assemble.ts';
import {
  EXIT_OK,
  EXIT_TOOLCHAIN,
  FALLBACK_FACES,
  FONT_PACKAGE,
  FPS,
  GSAP_FILE,
  pathWhich,
  type Runner,
  SpawnError,
  spawnRunner,
  ToolchainError,
} from '../scripts/core.ts';
import {
  checkFrameTiming,
  clipAudioCommand,
  clipAudioFilter,
  type Command,
  findFrameOverrun,
  FrameTimingUnknown,
  linkOrCopy,
  loudnormPass1Argv,
  measureLoudness,
  parseLoudnormJson,
  posterCommand,
  retimeVideoCommand,
  stillCommand,
} from '../scripts/ffmpeg.ts';
import { defaultAudio } from '../scripts/manifest.ts';
import { buildSegmentPlan, type ClipSegment, totalDuration } from '../scripts/plan.ts';
import {
  DEPS,
  INTEGRITY,
  type NpmResult,
  type NpmRunner,
  REQUIRED_FILES,
  SetupError,
} from '../scripts/setup.ts';
import type { JsonObject } from '../scripts/text_format.ts';
import type { Toolchain } from '../scripts/toolchain.ts';
import {
  ClipFixture,
  fakeModules,
  goodManifest,
  info,
  mediaTools,
  renderTools,
  result,
  SCRIPT_TEXT,
  tempDir,
  thrown,
} from './assemble_fixtures.ts';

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
