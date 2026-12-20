import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';

import { hasFields, isArrayOf, isString, parseJson } from '../../../scripts/test-json.ts';
import {
  BuildLog,
  prepareComposition,
  renderReel,
  type Steps,
  summarizeCheck,
} from '../scripts/assemble.ts';
import {
  type ClipAssets,
  compositionHtml,
  cueSheet,
  displayDate,
  fontFaceCss,
  fontFaces,
  loadTokens,
  reelPlan,
  scoreVolume,
  sectionColour,
  themeVars,
  wallLayout,
  wordmarkPath,
} from '../scripts/composition.ts';
import {
  ADELLE_FACES,
  BPM,
  BRAND_DIR,
  COMPOSITION_SRC,
  FALLBACK_FACES,
  FONT_PACKAGE,
  GSAP_FILE,
  REFERENCES,
  RenderError,
  type Runner,
} from '../scripts/core.ts';
import {
  type Command,
  FrameTimingUnknown,
  measureIntegrated,
  type Overrun,
  posterTime,
  snapshotTimes,
} from '../scripts/ffmpeg.ts';
import type { Manifest } from '../scripts/manifest.ts';
import { buildSegmentPlan, type Segment, totalDuration } from '../scripts/plan.ts';
import { DEPS, REQUIRED_FILES } from '../scripts/setup.ts';
import { pyRound } from '../scripts/text_format.ts';
import { extractJsonReport, parseDoctor, type Toolchain } from '../scripts/toolchain.ts';
import {
  clipAt,
  ClipFixture,
  clipsOf,
  DOCTOR_OK,
  fakeModules,
  FakeRunner,
  goodManifest,
  info,
  mediaTools,
  renderTools,
  result,
  tempDir,
} from './assemble_fixtures.ts';

/** WCAG 2.x contrast ratio between two `#RRGGBB` colours. */
function contrastRatio(foreground: string, background: string): number {
  const luminance = (hex: string): number => {
    const [r = 0, g = 0, b = 0] = [0, 2, 4].map((i) => {
      const c = Number.parseInt(hex.replace('#', '').slice(i, i + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [lighter = 0, darker = 0] = [luminance(foreground), luminance(background)].sort(
    (a, b) => b - a
  );
  return (lighter + 0.05) / (darker + 0.05);
}

describe('brand', () => {
  test('display date', () => {
    assert.equal(displayDate('2026-09-10'), 'September 10, 2026');
    assert.equal(displayDate('2026-01-02'), 'January 2, 2026');
    assert.equal(displayDate('soon'), 'soon');
  });

  test('wall layout fits every count from one to twelve', () => {
    for (let count = 1; count < 13; count += 1) {
      const [columns, cardW] = wallLayout(count);
      const rows = Math.ceil(count / columns);
      const height = rows * ((cardW * 9) / 16 + 72) + 22 * (rows - 1);
      assert.ok(height <= 561, `${count} cards overflow the wall`);
      assert.ok(columns * cardW + 22 * (columns - 1) <= 1701);
      assert.ok(cardW <= 560);
    }
  });

  test('wall layout uses fewer columns for fewer clips', () => {
    assert.ok(wallLayout(2)[0] <= wallLayout(12)[0]);
  });

  test('section colours rotate through the primaries', () => {
    const tokens = loadTokens();
    assert.deepEqual(
      [0, 1, 2, 3, 4].map((i) => sectionColour(tokens, i).fill),
      ['#0074E8', '#8C4CBD', '#FBAD17', '#66CC66', '#0074E8']
    );
    assert.equal(sectionColour(tokens, 2).text, '#333333');
    assert.equal(sectionColour(tokens, 0).text, '#FFFFFF');
  });

  test('both themes define the same tokens', () => {
    const { themes } = loadTokens();
    assert.deepEqual(Object.keys(themes.light).sort(), Object.keys(themes.dark).sort());
  });

  test('every theme token is written as a CSS variable', () => {
    const tokens = loadTokens();
    for (const theme of ['light', 'dark'] as const) {
      const css = themeVars(tokens, theme);
      for (const [key, value] of Object.entries(tokens.themes[theme])) {
        assert.ok(css.includes(`--${key.replaceAll('_', '-')}: ${value};`), `${theme} ${key}`);
      }
    }
  });

  test('text, muted and accent text meet AA contrast in both themes', () => {
    for (const [theme, values] of Object.entries(loadTokens().themes)) {
      for (const key of ['text', 'muted', 'accent_text']) {
        const ratio = contrastRatio(values[key] ?? '', values['bg'] ?? '');
        assert.ok(ratio >= 4.5, `${theme} ${key} on bg is ${ratio.toFixed(2)}:1`);
      }
    }
  });

  test('text uses accent text, never the fill accent', () => {
    const css = readFileSync(path.join(COMPOSITION_SRC, 'theme.css'), 'utf8');
    assert.ok(css.includes('var(--accent-text)'));
    assert.equal(/(?<![\w-])color\s*:\s*var\(--accent\)/.test(css), false);
  });

  test('installed Source Sans covers every documented weight', () => {
    assert.deepEqual(
      FALLBACK_FACES.map(([, weight]) => weight),
      [400, 600, 900]
    );
    const required = REQUIRED_FILES.filter(([name]) => name === FONT_PACKAGE).map(([, rel]) => rel);
    for (const [name] of FALLBACK_FACES) {
      assert.ok(required.includes(`files/${name}`), name);
    }
  });

  test('font faces fall back to source sans', () => {
    const dir = tempDir();
    try {
      assert.deepEqual(fontFaces(dir), [...FALLBACK_FACES]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('font faces switch to adelle when both files exist', () => {
    const dir = tempDir();
    try {
      writeFileSync(path.join(dir, 'AdelleSans-Regular.woff2'), 'x');
      assert.deepEqual(fontFaces(dir), [...FALLBACK_FACES]);
      writeFileSync(path.join(dir, 'AdelleSans-Heavy.woff2'), 'x');
      assert.deepEqual(fontFaces(dir), [...ADELLE_FACES]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('brand files exist and nothing is vendored', () => {
    assert.ok(wordmarkPath().startsWith('M'));
    assert.equal(existsSync(path.join(REFERENCES, 'vendor')), false);
    for (const [name] of FALLBACK_FACES) {
      assert.equal(existsSync(path.join(BRAND_DIR, 'fonts', name)), false, name);
    }
  });

  test('the build deps pin gsap and the stand-in font', () => {
    assert.ok(GSAP_FILE[0] in DEPS);
    assert.ok(FONT_PACKAGE in DEPS);
  });

  test('font face css declares every weight', () => {
    const css = fontFaceCss(FALLBACK_FACES);
    for (const [name, weight] of FALLBACK_FACES) {
      assert.ok(css.includes(`assets/fonts/${name}`));
      assert.ok(css.includes(`font-weight: ${weight}`));
    }
    assert.equal(css.split("font-family: 'Brand Sans'").length - 1, FALLBACK_FACES.length);
  });
});

interface Scan {
  root: Record<string, string> | null;
  videos: [Record<string, string>, boolean][];
  audios: Record<string, string>[];
  scripts: number;
  titleText: string;
}

const VOID_TAGS = new Set(['img', 'br', 'meta', 'link', 'input', 'source', 'hr', 'wbr']);
const TAG = /<(\/?)([a-zA-Z][\w-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
const ATTRIBUTE = /([^\s=/]+)(?:\s*=\s*"([^"]*)")?/g;

function decodeEntities(text: string): string {
  return text
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#x27;', "'")
    .replaceAll('&amp;', '&');
}

/** Media elements and whether any ancestor below the root is timed, as Python's HTMLParser saw them. */
function scanHtml(html: string): Scan {
  const scan: Scan = { root: null, videos: [], audios: [], scripts: 0, titleText: '' };
  const stack: Record<string, string>[] = [];
  let rawUntil = -1;
  let titleStart = -1;
  for (const match of html.matchAll(TAG)) {
    const index = match.index;
    if (index < rawUntil) continue;
    const [whole, closing, rawTag = '', rawAttrs = ''] = match;
    const tag = rawTag.toLowerCase();
    if (closing) {
      if (tag === 'title' && titleStart >= 0) {
        scan.titleText += decodeEntities(html.slice(titleStart, index));
        titleStart = -1;
      }
      if (!VOID_TAGS.has(tag) && stack.length) stack.pop();
      continue;
    }
    const attrs: Record<string, string> = {};
    for (const attr of rawAttrs.matchAll(ATTRIBUTE)) {
      const [, name = '', value = ''] = attr;
      attrs[name.toLowerCase()] = decodeEntities(value);
    }
    if (tag === 'video') {
      const timed = stack.some((a) => 'data-start' in a && !('data-composition-id' in a));
      scan.videos.push([attrs, timed]);
    } else if (tag === 'audio') {
      scan.audios.push(attrs);
    } else if (tag === 'script' || tag === 'style') {
      if (tag === 'script') scan.scripts += 1;
      const end = html.indexOf(`</${tag}>`, index + whole.length);
      rawUntil = end === -1 ? html.length : end;
    } else if (tag === 'title') {
      titleStart = index + whole.length;
    }
    if ('data-composition-id' in attrs && scan.root === null) scan.root = attrs;
    const selfClosing = rawAttrs.trimEnd().endsWith('/');
    if (!VOID_TAGS.has(tag) && !selfClosing) stack.push(attrs);
  }
  return scan;
}

function reelJson(html: string): string {
  const marker = 'window.REEL = ';
  const start = html.indexOf(marker) + marker.length;
  return html.slice(start, html.indexOf(';\n', start));
}

describe('composition', () => {
  let fx: ClipFixture;
  beforeEach(() => {
    fx = new ClipFixture(['a.mp4', 'b.mov', 'c.mp4']);
  });
  afterEach(() => fx.cleanup());

  function build({
    music = false,
    title,
    about,
    pill,
    theme = 'light',
    ...overrides
  }: {
    music?: boolean;
    title?: string;
    about?: string;
    pill?: string;
    theme?: string;
    [key: string]: unknown;
  } = {}): { manifest: Manifest; plan: Segment[]; html: string; scan: Scan } {
    const raw = goodManifest(fx.clips, { music, theme, ...overrides });
    if (title !== undefined) raw['title'] = title;
    if (about !== undefined) clipAt(raw, 0)['about'] = about;
    if (pill !== undefined) clipAt(raw, 0)['pill'] = pill;
    Object.assign(clipAt(raw, 2), { in: 1.0, out: 4.0 });
    const infos = [
      info({ duration: 6.0 }),
      info({ duration: 5.0, hasAudio: false, width: 1440 }),
      info({ duration: 8.0 }),
    ];
    const { manifest, errors } = fx.validate(raw, { infos });
    assert.deepEqual(errors, []);
    const plan = buildSegmentPlan(manifest, manifest.clipInfos);
    const assets: ClipAssets[] = manifest.clipInfos.map((inf, i) => ({
      video: `assets/clips/clip${String(i + 1).padStart(2, '0')}.mp4`,
      audio: inf.hasAudio ? `assets/audio/clip${String(i + 1).padStart(2, '0')}.wav` : null,
      still: `assets/stills/clip${String(i + 1).padStart(2, '0')}.jpg`,
    }));
    const html = compositionHtml({
      manifest,
      plan,
      assets,
      tokens: loadTokens(),
      faces: fontFaces(),
      score: music ? 'assets/audio/score.wav' : null,
      scoreGain: 0.72,
    });
    return { manifest, plan, html, scan: scanHtml(html) };
  }

  test('no template markers are left', () => {
    assert.ok(!build().html.includes('@@'));
  });

  test('root duration equals the plan total', () => {
    const { plan, scan } = build();
    assert.equal(scan.root?.['data-composition-id'], 'reel');
    assert.equal(Number(scan.root?.['data-duration']), totalDuration(plan));
    assert.deepEqual([scan.root?.['data-width'], scan.root?.['data-height']], ['1920', '1080']);
  });

  test('one muted inline video per clip with its media start', () => {
    const { plan, scan } = build();
    const clips = plan.filter((s) => s.kind === 'clip');
    assert.equal(scan.videos.length, clips.length);
    scan.videos.forEach(([attrs], i) => {
      const segment = clips[i];
      assert.ok(segment);
      assert.ok('muted' in attrs);
      assert.ok('playsinline' in attrs);
      assert.ok(!('crossorigin' in attrs));
      assert.equal(Number(attrs['data-media-start']), segment.mediaStart);
      assert.equal(Number(attrs['data-start']), segment.start);
      assert.equal(Number(attrs['data-duration']), segment.duration);
    });
    assert.equal(Number(scan.videos[2]?.[0]['data-media-start']), 1.0);
    assert.equal(Number(scan.videos[2]?.[0]['data-duration']), 3.0);
  });

  test('no video sits inside a timed wrapper', () => {
    const { scan } = build();
    assert.ok(scan.videos.length);
    assert.ok(!scan.videos.some(([, timed]) => timed));
  });

  test('audio only for clips with sound', () => {
    const { scan } = build();
    assert.deepEqual(
      scan.audios.map((a) => a['id']),
      ['a-01', 'a-03']
    );
    assert.ok(scan.audios.every((a) => a['src']));
  });

  test('music adds one score track across the whole reel', () => {
    const { plan, scan } = build({ music: true });
    const score = scan.audios.filter((a) => a['id'] === 'score');
    assert.equal(score.length, 1);
    assert.equal(Number(score[0]?.['data-start']), 0.0);
    assert.equal(Number(score[0]?.['data-duration']), totalDuration(plan));
    assert.equal(score[0]?.['data-volume'], '0.72');
  });

  test('user text is html escaped everywhere', () => {
    const nasty = `</script><b>&"'`;
    const { html, scan } = build({ title: nasty, about: `About ${nasty}` });
    assert.ok(!html.includes('<b>'));
    assert.ok(html.includes('&lt;/script&gt;&lt;b&gt;&amp;&quot;&#x27;'));
    assert.equal(scan.titleText, nasty);
    assert.equal(scan.scripts, 4);
  });

  test('reel json is valid and script safe', () => {
    const { plan, html } = build({ title: '</script> tricky' });
    const raw = reelJson(html);
    assert.ok(!raw.includes('</'));
    const data = parseJson(
      raw,
      hasFields<{ id: string; segments: { kind: string }[] }>({
        id: isString,
        segments: isArrayOf(hasFields<{ kind: string }>({ kind: isString })),
      }),
      'window.REEL'
    );
    assert.equal(data.id, 'reel');
    assert.deepEqual(
      data.segments.map((s) => s.kind),
      plan.map((s) => s.kind)
    );
  });

  test('theme variables follow the manifest', () => {
    const light = build().html;
    const dark = build({ theme: 'dark' }).html;
    assert.ok(light.includes('--bg: #FCF4E8;'));
    assert.ok(light.includes('--accent-text: #104810;'));
    assert.ok(dark.includes('--bg: #232323;'));
  });

  test('every scene is present', () => {
    const { manifest, html } = build();
    for (const dom of [
      's-title',
      's-sec-01',
      's-clip-01',
      'ov-01',
      'vw-01',
      's-sec-03',
      's-end',
      'wipe-a',
      'wipe-b',
      'fade',
    ]) {
      assert.ok(html.includes(`id="${dom}"`), dom);
    }
    assert.equal(html.split('class="end-card"').length - 1, manifest.clips.length);
    assert.equal(html.split('class="pill"').length - 1, manifest.clips.length);
  });

  test('the title pill and the end card show the pill label; the lower third keeps the about line', () => {
    const about = 'Subcell XBRL tagging in Data Transformation';
    const { html } = build({ about, pill: 'Subcell XBRL tagging' });
    assert.ok(html.includes('</span>Subcell XBRL tagging</span>'));
    const cards = [...html.matchAll(/<p class="end-card-about">([^<]*)<\/p>/g)].map((m) => m[1]);
    assert.equal(cards[0], 'Subcell XBRL tagging');
    assert.ok(!cards.includes(about));
    assert.match(html, new RegExp(`<h3 class="lt-about"[^>]*>${about}</h3>`));
  });

  test('lower thirds off drops the callout', () => {
    const { html } = build({ lower_thirds: false });
    assert.ok(!html.includes('class="lt"'));
    assert.ok(html.includes('class="progress"'));
  });

  test('reel plan wipe colours', () => {
    const { manifest, plan } = build();
    const reel = reelPlan({ manifest, plan, tokens: loadTokens() });
    const wipes = reel.segments.map((s) => [s.kind, s.wipe]);
    assert.deepEqual(wipes[0], ['title', '#66CC66']);
    assert.deepEqual(wipes[1], ['section', '#0074E8']);
    assert.deepEqual(wipes[2], ['clip', '#0074E8']);
    assert.deepEqual(wipes[4], ['clip', '#8C4CBD']);
    assert.deepEqual(wipes.at(-1), ['end', '#66CC66']);
    const clip = reel.segments[2];
    assert.deepEqual([clip?.dom, clip?.wrap, clip?.overlay], ['s-clip-01', 'vw-01', 'ov-01']);
    assert.equal(reel.transition, manifest.timing.transition_seconds);
  });

  test('cue sheet hits are sorted with a whoosh at every cut', () => {
    const { manifest, plan } = build({ music: true });
    const cues = cueSheet(manifest, plan);
    const times = cues.hits.map((h) => h.t);
    assert.deepEqual(
      times,
      [...times].sort((a, b) => a - b)
    );
    const half = manifest.timing.transition_seconds / 2;
    assert.deepEqual(
      cues.hits.filter((h) => h.kind === 'whoosh').map((h) => h.t),
      plan.slice(1).map((s) => pyRound(s.start - half, 3))
    );
    assert.equal(cues.hits.filter((h) => h.kind === 'tick').length, manifest.clips.length);
    assert.equal(cues.total, totalDuration(plan));
    assert.equal(cues.bpm, BPM);
    assert.equal(cues.segments.length, plan.length);
  });

  test('snapshot times land inside their segments', () => {
    const { manifest, plan } = build();
    const times = snapshotTimes(manifest, plan);
    assert.equal(times.length, plan.length);
    times.forEach((t, i) => {
      const segment = plan[i];
      assert.ok(segment);
      assert.ok(t >= segment.start);
      assert.ok(t < segment.start + segment.duration);
    });
  });

  test('poster time is a settled title frame', () => {
    const { plan } = build();
    const t = posterTime(plan);
    assert.ok(t > 0);
    assert.ok(t < (plan[0]?.duration ?? 0));
  });

  test('a dollar sign in user text survives the template replacement', () => {
    const { html, scan } = build({ title: "Saved $& $1 $' $$ in Q3" });
    assert.equal(scan.titleText, "Saved $& $1 $' $$ in Q3");
    assert.ok(html.includes('<span class="word">$&amp;</span>'));
  });
});

describe('score and check', () => {
  test('score volume brings cards to the target', () => {
    assert.ok(Math.abs(scoreVolume(-12.5, -16.0) - pyRound(10 ** (-3.5 / 20), 3)) < 1e-7);
  });

  test('score volume never boosts and has a floor', () => {
    assert.equal(scoreVolume(-40.0, -16.0), 1.0);
    assert.equal(scoreVolume(20.0, -16.0), 0.05);
  });

  test('score volume defaults when unmeasured', () => {
    assert.equal(scoreVolume(null, -16.0), 0.6);
    assert.equal(scoreVolume(Number.NaN, -16.0), 0.6);
  });

  test('summarize check counts errors and warnings', () => {
    const payload = JSON.stringify({
      ok: false,
      layout: {
        findings: [
          { code: 'content_overlap', severity: 'error', message: 'Two text blocks overlap' },
        ],
      },
      lint: { findings: [{ severity: 'warning', code: 'x', message: 'y' }] },
    });
    assert.deepEqual(summarizeCheck(payload), {
      errors: 1,
      warnings: 1,
      messages: ['error: content_overlap Two text blocks overlap', 'warning: x y'],
      parsed: true,
    });
  });

  test('summarize check ignores studio only advice', () => {
    const payload = JSON.stringify({
      lint: {
        findings: [
          { severity: 'warning', code: 'nested_structure_needs_subcomposition', message: 'm' },
        ],
      },
    });
    assert.deepEqual(summarizeCheck(payload), {
      errors: 0,
      warnings: 0,
      messages: [],
      parsed: true,
    });
  });

  test('summarize check tolerates garbage', () => {
    assert.deepEqual(summarizeCheck('nope'), {
      errors: 0,
      warnings: 0,
      messages: [],
      parsed: false,
    });
  });

  test('summarize check skips a status line before the report', () => {
    const report = JSON.stringify(
      { lint: { findings: [{ severity: 'error', code: 'c', message: 'm' }] } },
      null,
      2
    );
    const stdout = `Detected HEVC recording; using the software decoder.\n${report}\n`;
    assert.deepEqual(summarizeCheck(stdout), {
      errors: 1,
      warnings: 0,
      messages: ['error: c m'],
      parsed: true,
    });
  });

  test('summarize check skips several leading lines', () => {
    const report = JSON.stringify({ ok: true, lint: { findings: [] } });
    const stdout = `\nhevc: transcoding clip 1\n[info] {not json}\n  { indented: braces }\n${report}\ntrailing note\n`;
    assert.deepEqual(summarizeCheck(stdout), {
      errors: 0,
      warnings: 0,
      messages: [],
      parsed: true,
    });
  });

  test('summarize check reads a compact report after a status line', () => {
    const stdout = 'status: HEVC\n{"lint": {"findings": [{"severity": "warning", "code": "w"}]}}\n';
    assert.deepEqual(summarizeCheck(stdout), {
      errors: 0,
      warnings: 1,
      messages: ['warning: w'],
      parsed: true,
    });
  });

  test('summarize check does not mistake nested braces for a report', () => {
    const truncated = '{\n  "lint": {\n    "findings": [\n';
    assert.deepEqual(summarizeCheck(`status\n${truncated}`), {
      errors: 0,
      warnings: 0,
      messages: [],
      parsed: false,
    });
  });

  test('summarize check reports no report for status lines only', () => {
    const none = { errors: 0, warnings: 0, messages: [], parsed: false };
    assert.deepEqual(summarizeCheck('HEVC detected\nall done\n'), none);
    assert.deepEqual(summarizeCheck(''), none);
  });

  test('extract json report ignores non object json', () => {
    assert.equal(extractJsonReport('status\n[1, 2]\n'), null);
    assert.deepEqual(extractJsonReport('status\n{"a": 1}'), { a: 1 });
  });

  test('parse doctor skips leading status lines', () => {
    const rows = parseDoctor(`Detected HEVC recording\nanother notice\n${DOCTOR_OK}`);
    assert.deepEqual(rows, parseDoctor(DOCTOR_OK));
    assert.ok(rows.length);
  });

  test('measure integrated reads the ebur128 summary', () => {
    const stderr =
      '[Parsed_ebur128_0] t: 1.0 M: -20.0 S: -20.0 I: -19.0 LUFS\n' +
      '[Parsed_ebur128_0] Summary:\n\n  Integrated loudness:\n    I:         -16.3 LUFS\n' +
      '    Threshold: -26.5 LUFS\n';
    const calls: string[][] = [];
    const runner: Runner = (argv) => {
      calls.push([...argv]);
      return result({ status: 0, stdout: '', stderr });
    };
    assert.equal(
      measureIntegrated({ tools: mediaTools(), file: '/x.wav', start: 1.0, duration: 5.0, runner }),
      -16.3
    );
    assert.deepEqual(calls[0]?.slice(3, 7), ['-ss', '1.000', '-t', '5.000']);
  });

  test('measure integrated returns none on failure', () => {
    assert.equal(
      measureIntegrated({
        tools: mediaTools(),
        file: '/x.wav',
        runner: () => result({ status: 1 }),
      }),
      null
    );
  });

  test('json reports and summaries read the same with crlf line endings', () => {
    const report = JSON.stringify(
      { lint: { findings: [{ severity: 'error', code: 'c', message: 'm' }] } },
      null,
      2
    );
    const crlf = `HEVC notice\r\n${report.replaceAll('\n', '\r\n')}\r\n`;
    assert.deepEqual(summarizeCheck(crlf), {
      errors: 1,
      warnings: 0,
      messages: ['error: c m'],
      parsed: true,
    });
    assert.deepEqual(parseDoctor(`notice\r\n${DOCTOR_OK}\r\n`), parseDoctor(DOCTOR_OK));
    const stderr =
      '[Parsed_ebur128_0] Summary:\r\n\r\n  Integrated loudness:\r\n    I:         -16.3 LUFS\r\n';
    assert.equal(
      measureIntegrated({
        tools: mediaTools(),
        file: '/x.wav',
        runner: () => result({ status: 0, stdout: '', stderr }),
      }),
      -16.3
    );
  });
});

describe('prepare composition', () => {
  let fx: ClipFixture;
  beforeEach(() => {
    fx = new ClipFixture();
  });
  afterEach(() => fx.cleanup());

  function prepare(timing: (name: string) => Overrun | null): {
    html: string;
    warnings: string[];
    executed: Command[];
    linked: [string, string][];
  } {
    const raw = goodManifest(fx.clips);
    for (const clip of clipsOf(raw)) clip['in'] = 1.0;
    const { manifest, errors } = fx.validate(raw, { infos: [info(), info()] });
    assert.deepEqual(errors, []);
    const plan = buildSegmentPlan(manifest, manifest.clipInfos);
    const tc: Toolchain = { media: mediaTools(), render: renderTools() };
    const log = new BuildLog(path.join(fx.root, 'build-log.txt'));
    const executed: Command[] = [];
    const linked: [string, string][] = [];
    const steps: Steps = {
      runner: new FakeRunner().run,
      checkFrameTiming: (_tools, segment) => timing(path.basename(segment.clip.file)),
      execute: ({ command }) => executed.push(command),
      linkOrCopy: (src, dest) => linked.push([path.basename(src), path.basename(dest)]),
      measureLoudness: () => null,
      measureIntegrated: () => null,
      installBuildDeps: () => modules,
      prepareComposition,
    };
    const modules = fakeModules(path.join(fx.root, 'deps', 'node_modules'));
    const comp = path.join(fx.root, 'comp');
    prepareComposition({ tc, manifest, plan, comp, log, verbose: false, steps, modules });
    const assets = path.join(comp, 'assets');
    assert.equal(readFileSync(path.join(assets, 'js', 'gsap.min.js'), 'utf8'), 'gsap');
    for (const [name] of FALLBACK_FACES) {
      assert.equal(readFileSync(path.join(assets, 'fonts', name), 'utf8'), name);
    }
    return {
      html: readFileSync(path.join(comp, 'index.html'), 'utf8'),
      warnings: log.warnings(),
      executed,
      linked,
    };
  }

  test('an overrunning clip is retimed and played from zero', () => {
    const { html, warnings, executed, linked } = prepare((name) =>
      name === 'a.mp4' ? [15.275, 13.425] : null
    );
    assert.ok(executed.map((c) => c.label).includes('clip01.mp4'));
    assert.deepEqual(linked, [['b.mov', 'clip02.mov']]);
    assert.match(
      html,
      /<video id="v-01" src="assets\/clips\/clip01\.mp4"[^>]*data-media-start="0\.000"/
    );
    assert.match(
      html,
      /<video id="v-02" src="assets\/clips\/clip02\.mov"[^>]*data-media-start="1\.000"/
    );
    assert.ok(warnings.some((w) => w.startsWith('clip 1: the frame at 15.28s')));
  });

  test('a failed timing probe links the clip and warns', () => {
    const { html, warnings, executed, linked } = prepare((name) => {
      if (name === 'b.mov') throw new FrameTimingUnknown('ffprobe exited 1');
      return null;
    });
    assert.deepEqual(linked, [
      ['a.mp4', 'clip01.mp4'],
      ['b.mov', 'clip02.mov'],
    ]);
    assert.ok(!executed.map((c) => c.label).includes('clip02.mp4'));
    assert.match(
      html,
      /<video id="v-02" src="assets\/clips\/clip02\.mov"[^>]*data-media-start="1\.000"/
    );
    assert.ok(
      warnings.some((w) => w.startsWith('clip 2: could not check frame timing (ffprobe exited 1)'))
    );
  });
});

describe('check report', () => {
  let fx: ClipFixture;
  beforeEach(() => {
    fx = new ClipFixture();
  });
  afterEach(() => fx.cleanup());

  function runCheck(stdout: string, status = 0): [string, string[]] {
    const { manifest, errors } = fx.validate(goodManifest(fx.clips), { infos: [info(), info()] });
    assert.deepEqual(errors, []);
    const plan = buildSegmentPlan(manifest, manifest.clipInfos);
    const tc: Toolchain = { media: mediaTools(), render: renderTools() };
    const out = path.join(fx.root, 'out');
    mkdirSync(path.join(out, 'build'), { recursive: true });
    const rendered: string[] = [];
    const steps: Steps = {
      runner: () => result({ status, stdout }),
      installBuildDeps: () => path.join(fx.root, 'node_modules'),
      prepareComposition: () => undefined,
      execute: ({ command }: { command: Command }) => {
        rendered.push(command.label);
        if (command.label === 'render.mp4') throw new RenderError('stop after check');
      },
      checkFrameTiming: () => null,
      measureLoudness: () => null,
      measureIntegrated: () => null,
      linkOrCopy: () => undefined,
    };
    try {
      renderReel({
        tc,
        manifest,
        plan,
        outputDir: out,
        args: {
          force: false,
          verbose: false,
          quality: 'draft',
          snapshots: false,
          keepIntermediates: false,
        },
        emit: () => undefined,
        steps,
      });
    } catch (error) {
      if (error instanceof RenderError) return [error.message, rendered];
      throw error;
    }
    return ['', rendered];
  }

  test('a status line before the report does not block the render', () => {
    const report = JSON.stringify({ ok: true, lint: { findings: [] } }, null, 2);
    const [message, rendered] = runCheck(`HEVC recording detected\n${report}\n`);
    assert.equal(message, 'stop after check');
    assert.deepEqual(rendered, ['render.mp4']);
  });

  test('leading lines do not hide a real check error', () => {
    const report = JSON.stringify({
      lint: { findings: [{ severity: 'error', code: 'bad', message: 'broken' }] },
    });
    const [message, rendered] = runCheck(`one\ntwo\nthree\n${report}`, 1);
    assert.ok(message.includes('found 1 error(s)'));
    assert.ok(message.includes('error: bad broken'));
    assert.deepEqual(rendered, []);
  });

  test('no report at all is a clear error', () => {
    const [message, rendered] = runCheck('HEVC recording detected\n');
    assert.ok(message.includes('printed no JSON report'));
    assert.ok(!message.includes('found blocking error'));
    assert.ok(message.includes('HEVC recording detected'));
    assert.deepEqual(rendered, []);
  });
});
