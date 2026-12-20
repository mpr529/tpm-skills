import {
  AssembleError,
  BEAT_EPSILON,
  BEAT_SECONDS,
  ERROR_TAIL_LINES,
  RenderError,
  ROUND_HALF_UP,
  type Runner,
  SECONDS_PER_HOUR,
  SECONDS_PER_MINUTE,
  spawnRunner,
  TIME_DECIMALS,
} from './core.ts';
import { asFloat, type Clip, type ClipInfo, clipSpan, type Manifest } from './manifest.ts';
import { isObject, lastLines, pad2, pyRound } from './text_format.ts';
import type { MediaTools } from './toolchain.ts';

// --- Plan ------------------------------------------------------------------------------------

export type SegmentKind = 'title' | 'section' | 'clip' | 'end';

export interface Segment {
  kind: SegmentKind;
  start: number;
  duration: number;
  clipIndex: number | null;
  clip: Clip | null;
  info: ClipInfo | null;
  mediaStart: number;
}

/** A section card or clip segment: one that belongs to a recording. */
export type ClipSegment = Segment & { clipIndex: number; clip: Clip };

export function isClipSegment(segment: Segment): segment is ClipSegment {
  return segment.clip !== null && segment.clipIndex !== null;
}

export function parseProbePayload(payload: string): ClipInfo {
  let data: unknown;
  try {
    data = JSON.parse(payload);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new RenderError(`ffprobe returned unreadable JSON: ${reason}`);
  }
  const top = isObject(data) ? data : {};
  const rawStreams = top['streams'];
  const streams = (Array.isArray(rawStreams) ? rawStreams : []).filter(isObject);
  const video = streams.find((stream) => stream['codec_type'] === 'video');
  const hasAudio = streams.some((stream) => stream['codec_type'] === 'audio');
  if (video === undefined) throw new RenderError('ffprobe found no video stream');

  const format = top['format'];
  let duration = asFloat(isObject(format) ? format['duration'] : undefined, 0.0);
  if (duration <= 0) duration = asFloat(video['duration'], 0.0);
  if (duration <= 0) {
    for (const stream of streams) {
      duration = asFloat(stream['duration'], 0.0);
      if (duration > 0) break;
    }
  }
  if (duration <= 0) throw new RenderError('ffprobe reported no duration');

  const width = Math.trunc(asFloat(video['width'], 0.0));
  const height = Math.trunc(asFloat(video['height'], 0.0));
  if (width <= 0 || height <= 0) throw new RenderError('ffprobe reported no video dimensions');

  return { duration, hasAudio, width, height };
}

export function probeClip({
  tools,
  clip,
  runner = spawnRunner,
}: {
  tools: Pick<MediaTools, 'ffprobe'>;
  clip: string;
  runner?: Runner;
}): ClipInfo {
  const argv = [
    tools.ffprobe,
    '-hide_banner',
    '-loglevel',
    'error',
    '-show_streams',
    '-show_format',
    '-of',
    'json',
    clip,
  ];
  const proc = runner(argv);
  if (proc.status !== 0) {
    const tail = lastLines(proc.stderr, ERROR_TAIL_LINES).join(' ');
    throw new RenderError(`ffprobe failed for ${clip}: ${tail || 'no output'}`);
  }
  return parseProbePayload(proc.stdout);
}

/** Round a card length up to a whole number of beats. */
export function snapToBeat(seconds: number): number {
  return Math.ceil(seconds / BEAT_SECONDS - BEAT_EPSILON) * BEAT_SECONDS;
}

/**
 * Back-to-back segments with absolute start times. Cuts are hidden under a brand-colour wipe
 * instead of overlapping crossfades, so the reel is exactly as long as its segments added
 * together.
 */
export function buildSegmentPlan(manifest: Manifest, infos: readonly ClipInfo[]): Segment[] {
  if (infos.length !== manifest.clips.length) {
    throw new AssembleError(
      `tpm-highlights-video: internal error — ${manifest.clips.length} clips but ` +
        `${infos.length} probe results. Please report this.`
    );
  }
  const timing = manifest.timing;
  const card = (seconds: number): number => (manifest.music ? snapToBeat(seconds) : seconds);

  type Piece = [SegmentKind, number, number | null, Clip | null, ClipInfo | null, number];
  const pieces: Piece[] = [['title', card(timing.title_seconds), null, null, null, 0.0]];
  manifest.clips.forEach((clip, index) => {
    const info = infos[index];
    if (!info) return;
    if (manifest.sectionCards) {
      pieces.push(['section', card(timing.section_seconds), index, clip, info, 0.0]);
    }
    const [mediaStart, playing] = clipSpan(clip, info);
    pieces.push(['clip', playing, index, clip, info, mediaStart]);
  });
  pieces.push(['end', card(timing.end_slate_seconds), null, null, null, 0.0]);

  const segments: Segment[] = [];
  let running = 0.0;
  for (const [kind, duration, clipIndex, clip, info, mediaStart] of pieces) {
    segments.push({
      kind,
      start: pyRound(running, TIME_DECIMALS),
      duration: pyRound(duration, TIME_DECIMALS),
      clipIndex,
      clip,
      info,
      mediaStart: pyRound(mediaStart, TIME_DECIMALS),
    });
    running += duration;
  }
  return segments;
}

export function totalDuration(plan: readonly Segment[]): number {
  const last = plan.at(-1);
  if (!last) return 0.0;
  return pyRound(last.start + last.duration, TIME_DECIMALS);
}

/** Nearest-second timestamp: `m:ss`, or `h:mm:ss` past one hour. */
export function formatTimestamp(seconds: number): string {
  const safe = !Number.isFinite(seconds) || seconds < 0 ? 0.0 : seconds;
  const whole = Math.trunc(safe + ROUND_HALF_UP);
  const hours = Math.floor(whole / SECONDS_PER_HOUR);
  const rem = whole % SECONDS_PER_HOUR;
  const minutes = Math.floor(rem / SECONDS_PER_MINUTE);
  const secondsPart = rem % SECONDS_PER_MINUTE;
  if (hours) return `${hours}:${pad2(minutes)}:${pad2(secondsPart)}`;
  return `${minutes}:${pad2(secondsPart)}`;
}

/** Plain-text rundown a TPM can paste into Slack. One chapter per clip. */
export function chapterSummary(manifest: Manifest, plan: readonly Segment[]): string {
  const lines = [`${manifest.title} — ${formatTimestamp(totalDuration(plan))}`];
  const seen = new Set<number | null>();
  for (const segment of plan) {
    const stamp = formatTimestamp(segment.start);
    if (segment.kind === 'title') {
      lines.push(`${stamp}  Title`);
    } else if ((segment.kind === 'section' || segment.kind === 'clip') && segment.clip !== null) {
      if (seen.has(segment.clipIndex)) continue;
      seen.add(segment.clipIndex);
      lines.push(`${stamp}  ${segment.clip.about} — ${segment.clip.createdBy}`);
    } else if (segment.kind === 'end') {
      lines.push(`${stamp}  End`);
    }
  }
  return `${lines.join('\n')}\n`;
}
