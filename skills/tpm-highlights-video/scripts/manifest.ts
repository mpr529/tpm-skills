import { existsSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

import {
  absolute,
  AssembleError,
  CLIP_EXTENSIONS,
  DAYS_IN_MONTH,
  DEFAULT_END_SLATE_SECONDS,
  DEFAULT_FADE_SECONDS,
  DEFAULT_LOWER_THIRD_FADE,
  DEFAULT_LOWER_THIRD_IN,
  DEFAULT_LOWER_THIRD_OUT,
  DEFAULT_OUTPUT_NAME,
  DEFAULT_SECTION_SECONDS,
  DEFAULT_TARGET_I,
  DEFAULT_TARGET_LRA,
  DEFAULT_TARGET_TP,
  DEFAULT_TITLE_SECONDS,
  DEFAULT_TRANSITION_SECONDS,
  expandUser,
  FEBRUARY,
  GENERATED_BY,
  GREGORIAN_CENTURY,
  GREGORIAN_LEAP_CENTURY,
  GREGORIAN_LEAP_CYCLE,
  isFile,
  isInside,
  LEAP_FEBRUARY_DAYS,
  LOWER_THIRD_END_PAD,
  LOWER_THIRD_START_PAD,
  ManifestError,
  MAX_ABOUT_CHARS,
  MAX_CREATED_BY_CHARS,
  MAX_SLUG_CHARS,
  MAX_TITLE_CHARS,
  MAX_WALL_CARDS,
  MIN_CLIP_SECONDS,
  MIN_LOWER_THIRD_SECONDS,
  PILL_MAX_CHARS,
  resolveReal,
  SCHEMA_VERSION,
  suffix,
  type Theme,
  THEMES,
  TRIM_TOLERANCE_SECONDS,
} from './core.ts';
import {
  charCount,
  fixed,
  general,
  isObject,
  type JsonObject,
  parseFloatStrict,
  readText,
  strip,
  words,
} from './text_format.ts';

// --- Manifest --------------------------------------------------------------------------------

export interface Timing {
  title_seconds: number;
  section_seconds: number;
  lower_third_in: number;
  lower_third_out: number;
  lower_third_fade: number;
  transition_seconds: number;
  end_slate_seconds: number;
}

export function defaultTiming(): Timing {
  return {
    title_seconds: DEFAULT_TITLE_SECONDS,
    section_seconds: DEFAULT_SECTION_SECONDS,
    lower_third_in: DEFAULT_LOWER_THIRD_IN,
    lower_third_out: DEFAULT_LOWER_THIRD_OUT,
    lower_third_fade: DEFAULT_LOWER_THIRD_FADE,
    transition_seconds: DEFAULT_TRANSITION_SECONDS,
    end_slate_seconds: DEFAULT_END_SLATE_SECONDS,
  };
}

export const SCHEMA_1_TIMING_DEFAULTS: Readonly<Timing> = {
  title_seconds: 4.0,
  section_seconds: 2.2,
  lower_third_in: 0.3,
  lower_third_out: 3.5,
  lower_third_fade: 0.25,
  transition_seconds: 0.4,
  end_slate_seconds: 2.0,
};

export interface AudioSettings {
  target_i: number;
  target_tp: number;
  target_lra: number;
  fade_seconds: number;
}

export function defaultAudio(): AudioSettings {
  return {
    target_i: DEFAULT_TARGET_I,
    target_tp: DEFAULT_TARGET_TP,
    target_lra: DEFAULT_TARGET_LRA,
    fade_seconds: DEFAULT_FADE_SECONDS,
  };
}

export interface Clip {
  file: string;
  createdBy: string;
  about: string;
  trimIn: number | null;
  trimOut: number | null;
  pill: string;
}

/** Title-card pill text: the `pill` field, else an `about` line short enough to fit. */
export function pillLabel(clip: Clip): string {
  return clip.pill || clip.about;
}

export function clipToDict(clip: Clip): JsonObject {
  const out: JsonObject = { file: clip.file, created_by: clip.createdBy, about: clip.about };
  if (clip.pill) out['pill'] = clip.pill;
  if (clip.trimIn !== null) out['in'] = clip.trimIn;
  if (clip.trimOut !== null) out['out'] = clip.trimOut;
  return out;
}

export interface ClipInfo {
  duration: number;
  hasAudio: boolean;
  width: number;
  height: number;
}

export interface Manifest {
  title: string;
  date: string;
  clips: Clip[];
  slug: string;
  schemaVersion: number;
  timing: Timing;
  audio: AudioSettings;
  titleCard: boolean;
  lowerThirds: boolean;
  sectionCards: boolean;
  theme: Theme;
  music: boolean;
  clipInfos: ClipInfo[];
}

export function manifestToDict(manifest: Manifest): JsonObject {
  return {
    schema_version: SCHEMA_VERSION,
    title: manifest.title,
    date: manifest.date,
    slug: manifest.slug,
    generated_by: GENERATED_BY,
    theme: manifest.theme,
    music: manifest.music,
    title_card: manifest.titleCard,
    lower_thirds: manifest.lowerThirds,
    section_cards: manifest.sectionCards,
    clips: manifest.clips.map(clipToDict),
    timing: { ...manifest.timing },
    audio: { ...manifest.audio },
  };
}

/** `[mediaStart, duration]` of the part of the recording that plays. */
export function clipSpan(clip: Clip, info: ClipInfo): [number, number] {
  const start = clip.trimIn || 0.0;
  const end = clip.trimOut ?? info.duration;
  return [start, Math.max(0.0, Math.min(end, info.duration) - start)];
}

/**
 * On-screen window for a lower third, matching `lowerThirdWindow` in reel.js. Returns `null`
 * when the clip is too short for a readable callout.
 */
export function lowerThirdWindow(playing: number, timing: Timing): [number, number] | null {
  const start = Math.max(
    timing.lower_third_in,
    timing.transition_seconds / 2 + LOWER_THIRD_START_PAD
  );
  const latest = playing - timing.transition_seconds / 2 - LOWER_THIRD_END_PAD;
  const end = Math.min(timing.lower_third_out, latest);
  if (end - start < MIN_LOWER_THIRD_SECONDS) return null;
  return [start, end];
}

function parseSchemaVersion(raw: JsonObject, errors: string[]): number {
  const value = 'schema_version' in raw ? raw['schema_version'] : SCHEMA_VERSION;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) {
    errors.push('schema_version must be a positive integer');
    return SCHEMA_VERSION;
  }
  if (value > SCHEMA_VERSION) {
    errors.push(
      `schema_version ${value} is newer than this assembler ` +
        `(${SCHEMA_VERSION}) — upgrade tpm-highlights-video`
    );
  }
  return value;
}

/** JSON safe to drop into an inline <script>. */
export function scriptJson(value: unknown): string {
  return JSON.stringify(value)
    .replaceAll('</', '<\\/')
    .replaceAll('\u2028', '\\u2028')
    .replaceAll('\u2029', '\\u2029');
}

export function slugify(text: string): string {
  let slug = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  slug = (slug || 'highlights').slice(0, MAX_SLUG_CHARS).replace(/-+$/, '');
  return slug || 'highlights';
}

export function loadManifest(file: string): JsonObject {
  if (!isFile(file)) throw new ManifestError(`tpm-highlights-video: manifest not found: ${file}`);
  let raw: unknown;
  try {
    raw = JSON.parse(readText(file));
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new ManifestError(`tpm-highlights-video: could not read ${file}: ${reason}`);
  }
  if (!isObject(raw)) {
    throw new ManifestError(`tpm-highlights-video: ${file} must contain a JSON object`);
  }
  return raw;
}

/** Python's `float(value)`, or `null` where it raises. Booleans count as 1 and 0. */
function toFloat(value: unknown): number | null {
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'number') return value;
  if (typeof value === 'string') return parseFloatStrict(value);
  return null;
}

export function asFloat(value: unknown, fallback: number): number {
  if (typeof value === 'boolean') return fallback;
  const result = toFloat(value);
  return result !== null && Number.isFinite(result) ? result : fallback;
}

function clean(value: unknown): string {
  return typeof value === 'string' ? strip(value) : '';
}

function asBool(
  value: unknown,
  { fallback, field, errors }: { fallback: boolean; field: string; errors: string[] }
): boolean {
  if (value === null || value === undefined) return fallback;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const lowered = strip(value).toLowerCase();
    if (['true', 'yes', '1', 'on'].includes(lowered)) return true;
    if (['false', 'no', '0', 'off'].includes(lowered)) return false;
  }
  errors.push(`${field} must be true or false`);
  return fallback;
}

const TIMING_KEYS = Object.keys(defaultTiming()) as (keyof Timing)[];
const AUDIO_KEYS = Object.keys(defaultAudio()) as (keyof AudioSettings)[];

function parseTiming({
  raw,
  errors,
  base,
}: {
  raw: unknown;
  errors: string[];
  base: Readonly<Timing> | null;
}): Timing {
  const timing: Timing = base ? { ...base } : defaultTiming();
  if (raw === null || raw === undefined) return timing;
  if (!isObject(raw)) {
    errors.push('timing must be an object');
    return timing;
  }
  for (const key of TIMING_KEYS) {
    if (key in raw) {
      const value = asFloat(raw[key], -1.0);
      if (value <= 0) errors.push(`timing.${key} must be a positive number`);
      else timing[key] = value;
    }
  }
  if (timing.lower_third_out <= timing.lower_third_in) {
    errors.push('timing.lower_third_out must be greater than timing.lower_third_in');
  }
  const fadeWindow = timing.lower_third_out - timing.lower_third_in;
  if (timing.lower_third_fade > fadeWindow / 2) {
    errors.push(
      'timing.lower_third_fade must fit twice inside ' +
        'timing.lower_third_out - timing.lower_third_in'
    );
  }
  return timing;
}

function parseAudio(raw: unknown, errors: string[]): AudioSettings {
  const audio = defaultAudio();
  if (raw === null || raw === undefined) return audio;
  if (!isObject(raw)) {
    errors.push('audio must be an object');
    return audio;
  }
  for (const key of AUDIO_KEYS) {
    if (key in raw) {
      const value = toFloat(raw[key]);
      if (value === null) {
        errors.push(`audio.${key} must be a number`);
        continue;
      }
      if (!Number.isFinite(value)) {
        errors.push(`audio.${key} must be a finite number`);
        continue;
      }
      audio[key] = value;
    }
  }
  if (audio.fade_seconds <= 0) errors.push('audio.fade_seconds must be a positive number');
  if (audio.target_lra <= 0) errors.push('audio.target_lra must be a positive number');
  return audio;
}

function parseTrim({
  entry,
  label,
  errors,
}: {
  entry: JsonObject;
  label: string;
  errors: string[];
}): [number | null, number | null] {
  const trims: { in: number | null; out: number | null } = { in: null, out: null };
  for (const key of ['in', 'out'] as const) {
    if (entry[key] === null || entry[key] === undefined) continue;
    const value = asFloat(entry[key], -1.0);
    if (value < 0) errors.push(`${label}: ${key} must be a number of seconds, 0 or more`);
    else trims[key] = value;
  }
  if (trims.in !== null && trims.out !== null && trims.out <= trims.in) {
    errors.push(`${label}: out must be greater than in`);
  }
  return [trims.in, trims.out];
}

export type Probe = (file: string) => ClipInfo;

function validateClips({
  rawClips,
  errors,
  baseDir,
  probe,
}: {
  rawClips: unknown;
  errors: string[];
  baseDir: string | null;
  probe: Probe | null;
}): [Clip[], ClipInfo[]] {
  const clips: Clip[] = [];
  const infos: ClipInfo[] = [];
  if (!Array.isArray(rawClips) || !rawClips.length) {
    errors.push('at least one clip is required');
    return [clips, infos];
  }

  for (const [position, entry] of rawClips.entries()) {
    const label = `clip ${position + 1}`;
    if (!isObject(entry)) {
      errors.push(`${label}: each clip must be an object`);
      continue;
    }

    const rawFile = clean(entry['file']);
    const createdBy = clean(entry['created_by']);
    const about = clean(entry['about']);
    const [trimIn, trimOut] = parseTrim({ entry, label, errors });

    if (!createdBy) {
      errors.push(`${label}: created_by is required (who made this clip?)`);
    } else if (charCount(createdBy) > MAX_CREATED_BY_CHARS) {
      errors.push(`${label}: created_by must be ${MAX_CREATED_BY_CHARS} characters or fewer`);
    }
    if (!about) {
      errors.push(`${label}: about is required (what is this clip about?)`);
    } else if (charCount(about) > MAX_ABOUT_CHARS) {
      errors.push(`${label}: about must be ${MAX_ABOUT_CHARS} characters or fewer`);
    }
    const pill = words(clean(entry['pill'])).join(' ');
    const aboutChars = charCount(about);
    if (charCount(pill) > PILL_MAX_CHARS) {
      errors.push(
        `${label}: pill is ${charCount(pill)} characters; the title-card pill holds ${PILL_MAX_CHARS} ` +
          '(ask for a shorter label)'
      );
    } else if (!pill && PILL_MAX_CHARS < aboutChars && aboutChars <= MAX_ABOUT_CHARS) {
      errors.push(
        `${label}: about is ${aboutChars} characters, too long for its title-card pill — ` +
          `ask for a pill label of ${PILL_MAX_CHARS} characters or fewer`
      );
    }

    if (!rawFile) {
      errors.push(`${label}: file is required (path to the recording)`);
      continue;
    }

    let file = expandUser(rawFile);
    if (baseDir !== null) {
      const root = resolveReal(baseDir);
      file = resolveReal(path.isAbsolute(file) ? file : path.join(root, file));
      if (!isInside({ root, candidate: file })) {
        errors.push(`${label}: file must stay inside the manifest directory (${file})`);
        continue;
      }
    } else if (!path.isAbsolute(file)) {
      file = resolveReal(file);
    }
    const stat = statSync(file, { throwIfNoEntry: false });
    if (!stat) {
      errors.push(`${label}: file not found: ${file}`);
      continue;
    }
    if (!stat.isFile()) {
      errors.push(`${label}: not a file: ${file}`);
      continue;
    }
    const ext = suffix(file);
    if (!CLIP_EXTENSIONS.has(ext.toLowerCase())) {
      errors.push(
        `${label}: unsupported file type ${ext || '(none)'} — ` +
          `use one of ${[...CLIP_EXTENSIONS].sort().join(', ')}`
      );
      continue;
    }

    const clip: Clip = { file, createdBy, about, trimIn, trimOut, pill };
    if (probe !== null) {
      let info: ClipInfo;
      try {
        info = probe(file);
      } catch (error) {
        if (!(error instanceof AssembleError)) throw error;
        errors.push(`${label}: ${error.message}`);
        continue;
      }
      if (trimIn !== null && trimIn >= info.duration) {
        errors.push(
          `${label}: in (${general(trimIn)}s) is past the end of the recording (${general(info.duration)}s)`
        );
        continue;
      }
      if (trimOut !== null && trimOut > info.duration + TRIM_TOLERANCE_SECONDS) {
        errors.push(
          `${label}: out (${general(trimOut)}s) is past the end of the recording (${general(info.duration)}s)`
        );
        continue;
      }
      const [, playing] = clipSpan(clip, info);
      if (playing < MIN_CLIP_SECONDS) {
        errors.push(
          `${label}: duration ${general(playing)}s is too short (minimum ${fixed(MIN_CLIP_SECONDS, 1)}s)`
        );
        continue;
      }
      infos.push(info);
    }

    clips.push(clip);
  }
  if (clips.length > MAX_WALL_CARDS) {
    errors.push(
      `at most ${MAX_WALL_CARDS} clips — the title pills and the end slate show each one`
    );
  }
  return [clips, infos];
}

const STRPTIME_DATE = /^(\d{4})-(1[0-2]|0[1-9]|[1-9])-(3[01]|[12]\d|0[1-9]|[1-9]| [1-9])$/;

/** `[year, month, day]` when `text` passes Python's `strptime(text, "%Y-%m-%d")`. */
export function parseDate(text: string): [number, number, number] | null {
  const match = text.match(STRPTIME_DATE);
  if (!match) return null;
  const [, yearText, monthText, dayText] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(strip(dayText ?? ''));
  const leap =
    (year % GREGORIAN_LEAP_CYCLE === 0 && year % GREGORIAN_CENTURY !== 0) ||
    year % GREGORIAN_LEAP_CENTURY === 0;
  const days = month === FEBRUARY && leap ? LEAP_FEBRUARY_DAYS : (DAYS_IN_MONTH[month - 1] ?? 0);
  if (year < 1 || day > days) return null;
  return [year, month, day];
}

export interface ValidateOptions {
  probe?: Probe | null;
  baseDir?: string | null;
}

/**
 * The manifest and every problem with it, found in a single pass.
 *
 * Accepts schema 1 (the FFmpeg-era reel) and upgrades it in memory: theme defaults to light,
 * music to off, and omitted timing keeps the v1 card lengths.
 */
export function validateManifest(
  raw: JsonObject,
  { probe = null, baseDir = null }: ValidateOptions = {}
): { manifest: Manifest; errors: string[] } {
  const errors: string[] = [];

  const schemaVersion = parseSchemaVersion(raw, errors);

  const title = clean(raw['title']);
  if (!title) errors.push('title is required');
  else if (charCount(title) > MAX_TITLE_CHARS) {
    errors.push(`title must be ${MAX_TITLE_CHARS} characters or fewer`);
  }

  const date = clean(raw['date']);
  if (!date) errors.push('date is required (YYYY-MM-DD)');
  else if (parseDate(date) === null) errors.push('date must be YYYY-MM-DD');

  const timing = parseTiming({
    raw: raw['timing'],
    errors,
    base: schemaVersion === 1 ? SCHEMA_1_TIMING_DEFAULTS : null,
  });
  const audio = parseAudio(raw['audio'], errors);
  const lowerThirds = asBool(raw['lower_thirds'], {
    fallback: true,
    field: 'lower_thirds',
    errors,
  });
  const sectionCards = asBool(raw['section_cards'], {
    fallback: true,
    field: 'section_cards',
    errors,
  });
  const music = asBool(raw['music'], { fallback: false, field: 'music', errors });

  const rawTheme = 'theme' in raw ? raw['theme'] : 'light';
  let theme: Theme = 'light';
  const lowered = typeof rawTheme === 'string' ? strip(rawTheme).toLowerCase() : '';
  if (lowered === 'light' || lowered === 'dark') theme = lowered;
  else errors.push(`theme must be one of ${THEMES.join(', ')}`);

  const [clips, infos] = validateClips({ rawClips: raw['clips'], errors, baseDir, probe });
  const pairs = clips.slice(0, infos.length).map((clip, i) => [clip, infos[i]] as const);

  const segmentSeconds = [timing.end_slate_seconds, timing.title_seconds];
  if (sectionCards) segmentSeconds.push(timing.section_seconds);
  for (const [clip, info] of pairs) if (info) segmentSeconds.push(clipSpan(clip, info)[1]);
  const shortest = Math.min(...segmentSeconds);
  if (timing.transition_seconds >= shortest) {
    errors.push(
      `timing.transition_seconds must be < ${fixed(shortest, 1)} ` +
        '(the shortest segment it has to wipe across)'
    );
  }
  if (lowerThirds) {
    for (const [position, [clip, info]] of pairs.entries()) {
      if (!info) continue;
      const playing = clipSpan(clip, info)[1];
      if (lowerThirdWindow(playing, timing) === null) {
        errors.push(
          `clip ${position + 1}: ${general(playing)}s is too short for the lower third ` +
            '(lengthen the clip or turn lower_thirds off)'
        );
      }
    }
  }

  const slug = slugify(clean(raw['slug']) || title);

  const manifest: Manifest = {
    title,
    date,
    clips,
    slug,
    schemaVersion,
    timing,
    audio,
    titleCard: true,
    lowerThirds,
    sectionCards,
    theme,
    music,
    clipInfos: infos,
  };
  return { manifest, errors };
}

export function resolveOutputDir(outputDir: string | null): string {
  return absolute(outputDir || path.join(homedir(), 'Desktop'));
}

/** Refuse to clobber an existing output file without `--force`. */
export function guardExistingOutput(
  outputDir: string,
  { force, outputName = DEFAULT_OUTPUT_NAME }: { force: boolean; outputName?: string }
): void {
  if (force) return;
  const output = path.join(outputDir, outputName);
  if (existsSync(output)) {
    throw new ManifestError(
      `tpm-highlights-video: ${output} already exists.\n\n` +
        '  Re-run with --force to replace it, or pass a different --output-dir.'
    );
  }
}
