import { copyFileSync, linkSync, rmSync } from 'node:fs';
import path from 'node:path';

import {
  AssembleError,
  CANVAS_H,
  CANVAS_W,
  CLIP_SNAP_BACKOFF,
  CLIP_SNAP_LOWER_THIRD_DELAY,
  CLIP_SNAP_MIN,
  END_SNAP_BACKOFF,
  END_SNAP_MAX,
  FADE_DIVISOR,
  FPS,
  POSTER_DELIVERY_CRF,
  POSTER_DRAFT_CRF,
  type Quality,
  type Runner,
  type RunResult,
  SAMPLE_RATE,
  SECTION_SNAP_BACKOFF,
  SECTION_SNAP_MIN,
  SNAPSHOT_DECIMALS,
  SpawnError,
  spawnRunner,
  STILL_FRACTION,
  TIME_DECIMALS,
  TITLE_SNAP_BACKOFF,
  TITLE_SNAP_MIN,
} from './core.ts';
import type { AudioSettings, Manifest } from './manifest.ts';
import type { ClipSegment, Segment } from './plan.ts';
import {
  fixed,
  general,
  isObject,
  type JsonObject,
  parseFloatStrict,
  pyRound,
  pyStr,
  splitLines,
  strip,
  truthy,
} from './text_format.ts';
import { hyperframesArgv, type MediaTools, type RenderTools, runQuiet } from './toolchain.ts';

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
