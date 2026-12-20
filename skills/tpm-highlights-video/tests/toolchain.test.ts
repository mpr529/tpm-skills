import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';

import { hasFields, isArrayOf, isString, parseJson } from '../../../scripts/test-json.ts';
import { main } from '../scripts/assemble.ts';
import {
  EXIT_OK,
  EXIT_TOOLCHAIN,
  HYPERFRAMES_VERSION,
  isInside,
  NODE_MIN_MAJOR,
  pathWhich,
  type Runner,
  SpawnError,
  system,
  type System,
  ToolchainError,
  type Which,
} from '../scripts/core.ts';
import { checkArgv, renderArgv } from '../scripts/ffmpeg.ts';
import { installPlan, runInstall } from '../scripts/install.ts';
import {
  ffmpegVersion,
  hyperframesArgv,
  nodeVersion,
  npmRegistry,
  parseDoctor,
  REQUIRED_DOCTOR_CHECKS,
  resolveMediaTools,
  resolveRenderTools,
} from '../scripts/toolchain.ts';
import {
  cliArgs,
  CORE_TEXT,
  DOCTOR_OK,
  doctorPayload,
  FakeRunner,
  makeExe,
  renderTools,
  result,
  SCRIPT_TEXT,
  stubFfmpeg,
  sysWith,
  tempDir,
  thrown,
} from './assemble_fixtures.ts';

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
    assert.match(CORE_TEXT, /^export const HYPERFRAMES_VERSION = '\d+\.\d+\.\d+';$/m);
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
