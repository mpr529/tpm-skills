import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';

import { BuildLog, emitLogWarnings, execute, reclaimBuildDir } from '../scripts/assemble.ts';
import { AssembleError, RenderError, type Runner } from '../scripts/core.ts';
import {
  buildSegmentPlan,
  chapterSummary,
  formatTimestamp,
  parseProbePayload,
  probeClip,
  snapToBeat,
  totalDuration,
} from '../scripts/plan.ts';
import { splitLines } from '../scripts/text_format.ts';
import {
  clipAt,
  ClipFixture,
  goodManifest,
  info,
  makeExe,
  mediaTools,
  result,
  tempDir,
  thrown,
} from './assemble_fixtures.ts';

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
