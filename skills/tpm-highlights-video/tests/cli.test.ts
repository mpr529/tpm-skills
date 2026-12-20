import assert from 'node:assert/strict';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';

import { main } from '../scripts/assemble.ts';
import { parseArgs } from '../scripts/cli_args.ts';
import { EXIT_MANIFEST, EXIT_OK, HYPERFRAMES_VERSION, type Runner } from '../scripts/core.ts';
import { splitLines } from '../scripts/text_format.ts';
import type { Args } from '../scripts/toolchain.ts';
import {
  clipAt,
  ClipFixture,
  FakeRunner,
  goodManifest,
  makeExe,
  noWhich,
  PINS_PATTERN,
  quietMain,
  result,
  stubFfmpeg,
  tempDir,
} from './assemble_fixtures.ts';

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
