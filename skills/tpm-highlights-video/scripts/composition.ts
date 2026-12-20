import path from 'node:path';

import {
  ADELLE_FACES,
  AssembleError,
  BPM,
  BRAND_DIR,
  CARD_ASPECT_H,
  CARD_ASPECT_W,
  COMPOSITION_SRC,
  DB_PER_DECADE,
  DECIBEL_BASE,
  END_CHIME_OFFSET,
  END_THUD_OFFSET,
  FALLBACK_FACES,
  FALLBACK_SCORE_VOLUME,
  FIT_END_TITLE,
  FIT_LOWER_THIRD_ABOUT,
  FIT_SECTION_ABOUT,
  FIT_TITLE,
  type FontFace,
  isFile,
  MAX_PILLS,
  MAX_PROGRESS_DOTS,
  MAX_WALL_CARDS,
  MIN_SCORE_VOLUME,
  type Theme,
  THEMES,
  TICK_OFFSET,
  TIME_DECIMALS,
  TITLE_CHIME_OFFSET,
  TITLE_SHAPE_GEOMETRY,
  VOLUME_DECIMALS,
  WALL_COPY_HEIGHT_PX,
  WALL_GAP_PX,
  WALL_HEIGHT_PX,
  WALL_MAX_CARD_WIDTH_PX,
  WALL_MAX_COLUMNS,
  WALL_WIDTH_PX,
} from './core.ts';
import { type Manifest, parseDate, pillLabel, scriptJson } from './manifest.ts';
import {
  type ClipSegment,
  isClipSegment,
  type Segment,
  type SegmentKind,
  totalDuration,
} from './plan.ts';
import { fixed, general, isObject, pad2, pyRound, pyStr, readText, words } from './text_format.ts';

// --- Composition -----------------------------------------------------------------------------

export interface SectionColour {
  name?: string;
  fill: string;
  text: string;
}

export interface Tokens {
  themes: Record<Theme, Record<string, string>>;
  sections: SectionColour[];
}

function isTokens(value: unknown): value is Tokens {
  if (!isObject(value) || !isObject(value['themes']) || !Array.isArray(value['sections'])) {
    return false;
  }
  const themes = value['themes'];
  return (
    THEMES.every((theme) => {
      const tokens = themes[theme];
      return isObject(tokens) && Object.values(tokens).every((token) => typeof token === 'string');
    }) &&
    value['sections'].every(
      (section) =>
        isObject(section) &&
        typeof section['fill'] === 'string' &&
        typeof section['text'] === 'string' &&
        (section['name'] === undefined || typeof section['name'] === 'string')
    )
  );
}

export function loadTokens(file: string = path.join(BRAND_DIR, 'tokens.json')): Tokens {
  const parsed: unknown = JSON.parse(readText(file));
  if (!isTokens(parsed))
    throw new AssembleError(`tpm-highlights-video: ${file} is not a valid brand tokens file`);
  return parsed;
}

/** Primary brand colours in rotation, each with the toolkit's text colour for it. */
export function sectionColour(tokens: Tokens, index: number): SectionColour {
  const colour = tokens.sections[index % tokens.sections.length];
  if (!colour) throw new AssembleError('tpm-highlights-video: brand/tokens.json has no sections');
  return colour;
}

function themeColours(tokens: Tokens, theme: Theme): Record<string, string> {
  const values = tokens.themes[theme];
  if (!isObject(values)) {
    throw new AssembleError(`tpm-highlights-video: brand/tokens.json has no ${theme} theme`);
  }
  return values;
}

/** Adelle Sans when its files are present, otherwise the bundled Source Sans 3. */
export function fontFaces(fontsDir: string = path.join(BRAND_DIR, 'fonts')): FontFace[] {
  if (ADELLE_FACES.every(([name]) => isFile(path.join(fontsDir, name)))) return [...ADELLE_FACES];
  return [...FALLBACK_FACES];
}

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/** `2026-09-10` → `September 10, 2026`. */
export function displayDate(date: string): string {
  const parsed = parseDate(date);
  if (parsed === null) return date;
  const [year, month, day] = parsed;
  return `${MONTHS[month - 1]} ${day}, ${year}`;
}

/**
 * `[columns, cardWidthPx]` for the end-slate recap wall. Picks the fewest columns whose rows
 * still fit the 560 px wall height, so a three-clip reel gets big cards and a twelve-clip reel
 * still fits.
 */
export function wallLayout(count: number): [number, number] {
  const width = WALL_WIDTH_PX;
  const height = WALL_HEIGHT_PX;
  const gap = WALL_GAP_PX;
  const copyH = WALL_COPY_HEIGHT_PX;
  const cards = Math.max(1, Math.min(count, MAX_WALL_CARDS));
  for (let columns = 1; columns <= WALL_MAX_COLUMNS; columns += 1) {
    const rows = Math.ceil(cards / columns);
    const cardW = (width - gap * (columns - 1)) / columns;
    const cardH = (cardW * CARD_ASPECT_H) / CARD_ASPECT_W + copyH;
    if (rows * cardH + gap * (rows - 1) <= height && cardW <= WALL_MAX_CARD_WIDTH_PX) {
      return [columns, Math.trunc(cardW)];
    }
  }
  const columns = WALL_MAX_COLUMNS;
  return [columns, Math.trunc((width - gap * (columns - 1)) / columns)];
}

export const WORDMARK_VIEWBOX = '0 0 97 24';

const HTML_ENTITIES: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#x27;',
};

/** Python's `html.escape(text, quote=True)`. */
export function escapeHtml(text: unknown): string {
  return pyStr(text).replace(/[&<>"']/g, (char) => HTML_ENTITIES[char] ?? char);
}

const e = escapeHtml;

/** Wrap each word in a span so GSAP can stagger them in. */
function wordSpans(text: string): string {
  return words(text)
    .map((word) => `<span class="word">${e(word)}</span>`)
    .join(' ');
}

function fit({
  maxPx,
  minPx,
  heightPx,
}: {
  maxPx: number;
  minPx: number;
  heightPx: number;
}): string {
  return `data-fit data-fit-max="${maxPx}" data-fit-min="${minPx}" data-fit-height="${heightPx}"`;
}

function timed(segment: Segment): string {
  return `data-start="${fixed(segment.start, TIME_DECIMALS)}" data-duration="${fixed(segment.duration, TIME_DECIMALS)}"`;
}

export function wordmarkPath(): string {
  const svg = readText(path.join(BRAND_DIR, 'workiva-wordmark.svg'));
  const match = svg.match(/\sd="([^"]+)"/);
  if (!match?.[1]) {
    throw new AssembleError('tpm-highlights-video: brand/workiva-wordmark.svg has no path');
  }
  return match[1];
}

function wordmark(cls: string): string {
  return (
    `<svg class="${cls}" viewBox="${WORDMARK_VIEWBOX}" aria-hidden="true">` +
    `<path pathLength="1" stroke-dasharray="1" d="${wordmarkPath()}"/></svg>`
  );
}

export function titleMarkup({
  manifest,
  segment,
  tokens,
}: {
  manifest: Manifest;
  segment: Segment;
  tokens: Tokens;
}): string {
  const shapes = TITLE_SHAPE_GEOMETRY.map(([top, width], index) => {
    const colour = sectionColour(tokens, index).fill;
    return `<span class="shape" style="top:${top}px;width:${width}px;background:${colour}"></span>`;
  });
  const pills = manifest.clips.slice(0, MAX_PILLS).map((clip, index) => {
    const colour = sectionColour(tokens, index);
    return (
      `<span class="pill"><span class="pill-num" style="background:${colour.fill};color:${colour.text}">` +
      `${pad2(index + 1)}</span>${e(pillLabel(clip))}</span>`
    );
  });
  const extra = manifest.clips.length - MAX_PILLS;
  if (extra > 0) pills.push(`<span class="pill">+${extra} more</span>`);
  return `
      <section id="s-title" class="clip scene" ${timed(segment)}>
        <div class="fill"></div>
        <div class="shapes">${shapes.join('')}</div>
        <div class="title-copy">
          ${wordmark('wordmark')}
          <span class="title-rule"></span>
          <h1 class="display title-text" ${fit(FIT_TITLE)}>${wordSpans(manifest.title)}</h1>
          <p class="title-date">${e(displayDate(manifest.date))}</p>
        </div>
        <div class="pills">${pills.join('')}</div>
      </section>`;
}

export function sectionMarkup({
  manifest,
  segment,
  tokens,
}: {
  manifest: Manifest;
  segment: ClipSegment;
  tokens: Tokens;
}): string {
  const index = segment.clipIndex;
  const total = manifest.clips.length;
  const colour = sectionColour(tokens, index);
  let dots = '';
  for (let i = 0; i < Math.min(total, MAX_PROGRESS_DOTS); i += 1) {
    dots += `<span class="dot${i === index ? ' is-current' : ''}"></span>`;
  }
  return `
      <section id="s-sec-${pad2(index + 1)}" class="clip scene" ${timed(segment)} style="color:${colour.text}">
        <span class="section-block" style="background:${colour.fill}"></span>
        <div class="section-copy">
          <p class="section-counter"><span class="section-num">${pad2(index + 1)}</span><span class="section-of">/ ${pad2(total)}</span></p>
          <h2 class="display section-about" ${fit(FIT_SECTION_ABOUT)}>${wordSpans(segment.clip.about)}</h2>
          <p class="section-by">Created by ${e(segment.clip.createdBy)}</p>
          <div class="dots">${dots}</div>
        </div>
      </section>`;
}

export interface ClipMarkupOptions {
  videoSrc: string;
  audioSrc: string | null;
  videoStart?: number | null;
}

export function clipMarkup({
  manifest,
  segment,
  tokens,
  videoSrc,
  audioSrc,
  videoStart = null,
}: { manifest: Manifest; segment: ClipSegment; tokens: Tokens } & ClipMarkupOptions): string {
  const start = videoStart ?? segment.mediaStart;
  const index = segment.clipIndex;
  const n = index + 1;
  const total = manifest.clips.length;
  const colour = sectionColour(tokens, index);
  let audio = '';
  if (audioSrc) {
    audio = `<audio id="a-${pad2(n)}" src="${e(audioSrc)}" ${timed(segment)} data-volume="1"></audio>`;
  }
  let lowerThird = '';
  if (manifest.lowerThirds) {
    lowerThird = `
          <div class="lt">
            <span class="lt-bar" style="background:${colour.fill}"></span>
            <div class="lt-body">
              <div class="lt-top">
                <h3 class="lt-about" ${fit(FIT_LOWER_THIRD_ABOUT)}>${e(segment.clip.about)}</h3>
                <p class="lt-counter">${pad2(n)} / ${pad2(total)}</p>
              </div>
              <p class="lt-by">Created by ${e(segment.clip.createdBy)}</p>
            </div>
          </div>`;
  }
  const progress: string[] = [];
  for (let i = 0; i < total; i += 1) {
    let fill = '';
    if (i < index) fill = '<span class="progress-fill"></span>';
    else if (i === index) fill = '<span class="progress-fill is-current"></span>';
    progress.push(`<span class="progress-seg">${fill}</span>`);
  }
  return `
      <section id="s-clip-${pad2(n)}" class="clip scene clip-bg" ${timed(segment)}><div class="fill"></div></section>
      <div class="vwrap" id="vw-${pad2(n)}">
        <video id="v-${pad2(n)}" src="${e(videoSrc)}" ${timed(segment)} data-media-start="${fixed(start, TIME_DECIMALS)}" muted playsinline></video>
      </div>
      ${audio}
      <section id="ov-${pad2(n)}" class="clip scene overlay" ${timed(segment)}>${lowerThird}
        <div class="progress">${progress.join('')}</div>
      </section>`;
}

export function endMarkup({
  manifest,
  segment,
  stills,
}: {
  manifest: Manifest;
  segment: Segment;
  stills: readonly string[];
}): string {
  const count = Math.min(manifest.clips.length, stills.length, MAX_WALL_CARDS);
  const cards = manifest.clips.slice(0, count).map((clip, index) => {
    const still = stills[index] ?? '';
    return (
      `<figure class="end-card"><img src="${e(still)}" alt="" />` +
      `<figcaption class="end-card-copy"><p class="end-card-about">${e(pillLabel(clip))}</p>` +
      `<p class="end-card-by">${e(clip.createdBy)}</p></figcaption></figure>`
    );
  });
  const [columns, cardW] = wallLayout(cards.length);
  return `
      <section id="s-end" class="clip scene" ${timed(segment)}>
        <div class="fill"></div>
        <div class="end-wall" style="grid-template-columns:repeat(${columns},${cardW}px);justify-content:center">${cards.join('')}</div>
        <div class="end-lockup">
          <div class="end-copy">
            <h2 class="display end-title" ${fit(FIT_END_TITLE)}>${wordSpans(manifest.title)}</h2>
            <p class="end-date">${e(displayDate(manifest.date))}</p>
          </div>
          ${wordmark('end-mark')}
        </div>
      </section>`;
}

function wipeColour({
  segment,
  tokens,
  accent,
}: {
  segment: Segment;
  tokens: Tokens;
  accent: string;
}): string {
  if ((segment.kind === 'section' || segment.kind === 'clip') && segment.clipIndex !== null) {
    return sectionColour(tokens, segment.clipIndex).fill;
  }
  return accent;
}

export interface ReelSegment {
  kind: SegmentKind;
  start: number;
  dur: number;
  wipe: string;
  dom: string;
  wrap?: string;
  overlay?: string;
}

export interface ReelPlan {
  id: 'reel';
  transition: number;
  accent: string;
  lowerThird: { in: number; out: number };
  segments: ReelSegment[];
}

/** The data `reel.js` builds the GSAP timeline from. */
export function reelPlan({
  manifest,
  plan,
  tokens,
}: {
  manifest: Manifest;
  plan: readonly Segment[];
  tokens: Tokens;
}): ReelPlan {
  const accent = themeColours(tokens, manifest.theme)['accent'] ?? '';
  const segments = plan.map((segment): ReelSegment => {
    const entry: ReelSegment = {
      kind: segment.kind,
      start: segment.start,
      dur: segment.duration,
      wipe: wipeColour({ segment, tokens, accent }),
      dom: 's-end',
    };
    const n = pad2((segment.clipIndex ?? 0) + 1);
    if (segment.kind === 'title') entry.dom = 's-title';
    else if (segment.kind === 'section') entry.dom = `s-sec-${n}`;
    else if (segment.kind === 'clip') {
      entry.dom = `s-clip-${n}`;
      entry.wrap = `vw-${n}`;
      entry.overlay = `ov-${n}`;
    }
    return entry;
  });
  return {
    id: 'reel',
    transition: manifest.timing.transition_seconds,
    accent,
    lowerThird: { in: manifest.timing.lower_third_in, out: manifest.timing.lower_third_out },
    segments,
  };
}

export function themeVars(tokens: Tokens, theme: Theme): string {
  return Object.entries(themeColours(tokens, theme))
    .map(([key, value]) => `        --${key.replaceAll('_', '-')}: ${value};`)
    .join('\n');
}

export function fontFaceCss(faces: readonly FontFace[]): string {
  return faces
    .map(
      ([name, weight]) =>
        `      @font-face { font-family: 'Brand Sans'; src: url('assets/fonts/${name}') format('woff2'); ` +
        `font-weight: ${weight}; font-style: normal; font-display: block; }`
    )
    .join('\n');
}

export interface ClipAssets {
  video: string;
  audio: string | null;
  still: string;
  videoStart?: number | null;
}

/**
 * Gain that puts the music's card sections at the reel's loudness target. Inside the score the bed
 * under clips is at least 18 dB below the cards: the pad drops about 18 dB and the drums, bass and
 * plucks stop. So one static gain keeps narration clear. Never boosts past unity.
 */
export function scoreVolume(cardLufs: number | null, targetI: number): number {
  if (cardLufs === null || !Number.isFinite(cardLufs)) return FALLBACK_SCORE_VOLUME;
  const gain = DECIBEL_BASE ** ((targetI - cardLufs) / DB_PER_DECADE);
  return pyRound(Math.max(MIN_SCORE_VOLUME, Math.min(1.0, gain)), VOLUME_DECIMALS);
}

export interface CompositionOptions {
  tokens: Tokens;
  faces: readonly FontFace[];
  score: string | null;
  scoreGain?: number;
}

export function compositionHtml({
  manifest,
  plan,
  assets,
  tokens,
  faces,
  score,
  scoreGain = 1.0,
}: {
  manifest: Manifest;
  plan: readonly Segment[];
  assets: readonly ClipAssets[];
} & CompositionOptions): string {
  let template = readText(path.join(COMPOSITION_SRC, 'index.template.html'));
  const stills = assets.map((asset) => asset.still);
  const scenes: string[] = [];
  for (const segment of plan) {
    if (segment.kind === 'title') {
      scenes.push(titleMarkup({ manifest, segment, tokens }));
    } else if (segment.kind === 'end') {
      scenes.push(endMarkup({ manifest, segment, stills }));
    } else if (!isClipSegment(segment)) {
      throw new AssembleError(`tpm-highlights-video: ${segment.kind} segment has no clip`);
    } else if (segment.kind === 'section') {
      scenes.push(sectionMarkup({ manifest, segment, tokens }));
    } else {
      const clipAssets = assets[segment.clipIndex];
      if (!clipAssets) {
        throw new AssembleError(
          `tpm-highlights-video: no assets for clip ${segment.clipIndex + 1}`
        );
      }
      scenes.push(
        clipMarkup({
          manifest,
          segment,
          tokens,
          videoSrc: clipAssets.video,
          audioSrc: clipAssets.audio,
          videoStart: clipAssets.videoStart ?? null,
        })
      );
    }
  }
  const total = totalDuration(plan);
  if (score) {
    scenes.push(
      `\n      <audio id="score" src="${e(score)}" data-start="0" data-duration="${fixed(total, TIME_DECIMALS)}" data-volume="${general(scoreGain)}"></audio>`
    );
  }
  scenes.push('\n      <div class="fade" id="fade" data-layout-ignore></div>');
  const replacements: [string, string][] = [
    ['@@TITLE@@', e(manifest.title)],
    ['@@FONT_FACES@@', fontFaceCss(faces)],
    ['@@THEME_VARS@@', themeVars(tokens, manifest.theme)],
    ['@@DURATION@@', fixed(total, TIME_DECIMALS)],
    ['@@SCENES@@', scenes.join('')],
    ['@@REEL@@', scriptJson(reelPlan({ manifest, plan, tokens }))],
  ];
  for (const [marker, value] of replacements) {
    template = template.replaceAll(marker, () => value);
  }
  return template;
}

export interface CueSheet {
  bpm: number;
  theme: Theme;
  total: number;
  segments: { kind: SegmentKind; start: number; dur: number; index: number | null }[];
  hits: { t: number; kind: 'whoosh' | 'tick' | 'chime' | 'thud' }[];
}

/** Timing the synth locks the music and UI sounds to. Shared with the picture. */
export function cueSheet(manifest: Manifest, plan: readonly Segment[]): CueSheet {
  const half = manifest.timing.transition_seconds / 2;
  const segments = plan.map((s) => ({
    kind: s.kind,
    start: s.start,
    dur: s.duration,
    index: s.clipIndex,
  }));
  const hits: CueSheet['hits'] = [];
  for (const segment of plan.slice(1)) {
    hits.push({ t: pyRound(segment.start - half, TIME_DECIMALS), kind: 'whoosh' });
    if (segment.kind === 'section')
      hits.push({ t: pyRound(segment.start + TICK_OFFSET, TIME_DECIMALS), kind: 'tick' });
  }
  const title = plan[0];
  const end = plan.at(-1);
  if (!title || !end) throw new AssembleError('tpm-highlights-video: the plan has no segments');
  hits.push({ t: pyRound(title.start + TITLE_CHIME_OFFSET, TIME_DECIMALS), kind: 'chime' });
  hits.push({ t: pyRound(end.start + END_THUD_OFFSET, TIME_DECIMALS), kind: 'thud' });
  hits.push({ t: pyRound(end.start + END_CHIME_OFFSET, TIME_DECIMALS), kind: 'chime' });
  return {
    bpm: BPM,
    theme: manifest.theme,
    total: totalDuration(plan),
    segments,
    hits: hits.sort((a, b) => a.t - b.t),
  };
}
