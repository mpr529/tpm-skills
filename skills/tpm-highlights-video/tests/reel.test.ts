import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

import { FIT_LOWER_THIRD_ABOUT } from '../scripts/core.ts';
import { defaultTiming, lowerThirdWindow } from '../scripts/manifest.ts';

const COMPOSITION = path.join(import.meta.dirname, '..', 'references', 'composition');

interface PlanSegment {
  kind: string;
  dom?: string;
  wrap?: string;
  overlay?: string;
  start: number;
  dur: number;
  wipe?: string;
}

interface Plan {
  id: string;
  transition: number;
  accent: string;
  lowerThird: { in: number; out: number };
  segments: PlanSegment[];
}

interface Cut {
  at: number;
  from: PlanSegment;
  to: PlanSegment;
}

interface Target {
  id?: string;
}

type Vars = Record<string, unknown>;

interface Call {
  op: 'set' | 'to' | 'fromTo';
  target: Target | null;
  from?: Vars;
  vars: Vars;
  at: number;
}

interface Timeline {
  calls: Call[];
  opts?: unknown;
  set(target: Target | null, vars: Vars, at: number): Timeline;
  to(target: Target | null, vars: Vars, at: number): Timeline;
  fromTo(target: Target | null, from: Vars, vars: Vars, at: number): Timeline;
}

interface ReelApi {
  pickSize(fits: (px: number) => boolean, max: number, min: number, step: number): number;
  cutTimes(segments: readonly PlanSegment[]): Cut[];
  lowerThirdWindow(
    dur: number,
    ltIn: number,
    ltOut: number,
    transition: number
  ): { start: number; end: number } | null;
  build(doc: unknown, gsap: { timeline(opts: unknown): Timeline }, plan: Plan): Timeline;
}

// reel.js is a browser script: it sets `module.exports` under CommonJS and `Reel` on the global
// object otherwise, so read whichever one this load produced.
async function loadReel(): Promise<ReelApi> {
  const loaded = (await import(pathToFileURL(path.join(COMPOSITION, 'reel.js')).href)) as {
    default?: ReelApi;
  };
  const api = loaded.default ?? (globalThis as { Reel?: ReelApi }).Reel;
  if (!api) throw new Error('reel.js did not expose its API');
  return api;
}

const reel = await loadReel();

function composition(file: string): string {
  return fs.readFileSync(path.join(COMPOSITION, file), 'utf8');
}

function stripCssComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

function stripJsComments(js: string): string {
  return js.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

const TRANSFORM_PROPERTY = /(?<![\w-])(transform|translate|scale|rotate)\s*:/g;
const NONDETERMINISTIC = /Math\.random|Date\.now|new Date\b|performance\.now|repeat\s*:\s*-1/;

function fakeElement(id: string): Target & Record<string, unknown> {
  return { id, querySelectorAll: () => [], getBoundingClientRect: () => ({ height: 0 }) };
}

function fakeDoc(): unknown {
  const elements = new Map<string, Target>();
  return {
    querySelectorAll: () => [],
    getElementById(id: string) {
      if (id === 'fade') return null;
      if (!elements.has(id)) elements.set(id, fakeElement(id));
      return elements.get(id);
    },
  };
}

function fakeGsap(): { timeline(opts: unknown): Timeline } {
  const calls: Call[] = [];
  const tl: Timeline = {
    calls,
    set(target, vars, at) {
      calls.push({ op: 'set', target, vars, at });
      return tl;
    },
    to(target, vars, at) {
      calls.push({ op: 'to', target, vars, at });
      return tl;
    },
    // oxlint-disable-next-line eslint/max-params -- mirrors GSAP's own fromTo(target, from, vars, at) signature
    fromTo(target, from, vars, at) {
      calls.push({ op: 'fromTo', target, from, vars, at });
      return tl;
    },
  };
  return {
    timeline: (opts) => {
      tl.opts = opts;
      return tl;
    },
  };
}

function samplePlan(): Plan {
  return {
    id: 'reel',
    transition: 0.6,
    accent: '#66CC66',
    lowerThird: { in: 0.6, out: 5 },
    segments: [
      { kind: 'title', dom: 's-title', start: 0, dur: 5, wipe: '#66CC66' },
      { kind: 'section', dom: 's-sec-01', start: 5, dur: 2.5, wipe: '#0074E8' },
      {
        kind: 'clip',
        dom: 's-clip-01',
        wrap: 'vw-01',
        overlay: 'ov-01',
        start: 7.5,
        dur: 8,
        wipe: '#0074E8',
      },
      { kind: 'end', dom: 's-end', start: 15.5, dur: 5, wipe: '#66CC66' },
    ],
  };
}

test('pickSize returns the largest size that fits', () => {
  assert.equal(
    reel.pickSize((px) => px <= 50, 100, 20, 2),
    50
  );
  assert.equal(
    reel.pickSize(() => true, 100, 20, 2),
    100
  );
});

test('pickSize falls back to the minimum when nothing fits', () => {
  assert.equal(
    reel.pickSize(() => false, 100, 20, 2),
    20
  );
});

test('cutTimes marks the end of every segment but the last', () => {
  const cuts = reel.cutTimes(samplePlan().segments);
  assert.deepEqual(
    cuts.map((c) => c.at),
    [5, 7.5, 15.5]
  );
  assert.equal(cuts[0]?.from.kind, 'title');
  assert.equal(cuts[0]?.to.kind, 'section');
  assert.deepEqual(reel.cutTimes([{ kind: 'title', start: 0, dur: 3 }]), []);
});

test('lowerThirdWindow clamps to the clip and the wipes', () => {
  assert.deepEqual(reel.lowerThirdWindow(10, 0.6, 5, 0.6), { start: 0.6, end: 5 });
  assert.equal(reel.lowerThirdWindow(10, 0.1, 5, 0.6)?.start, 0.4);
  const win = reel.lowerThirdWindow(4, 0.6, 5, 0.6);
  assert.equal(win?.start, 0.6);
  assert.ok(Math.abs((win?.end ?? 0) - 3.35) < 1e-9);
});

test('lowerThirdWindow skips clips too short for a readable callout', () => {
  assert.equal(reel.lowerThirdWindow(1.5, 0.6, 5, 0.6), null);
  assert.deepEqual(reel.lowerThirdWindow(3, 0.5, 1.5, 0.6), { start: 0.5, end: 1.5 });
  assert.equal(reel.lowerThirdWindow(3, 0.5, 1.25, 0.6), null);
});

test('lowerThirdWindow in reel.js agrees with the assembler that plans the clip', () => {
  const seen = { skipped: 0, drawn: 0 };
  for (const playing of [0.5, 1.2, 1.6, 2, 3, 5.4, 12]) {
    for (const ltIn of [0.1, 0.3, 0.6]) {
      for (const ltOut of [3.5, 5]) {
        for (const transition of [0.4, 0.6, 1.2]) {
          const timing = {
            ...defaultTiming(),
            lower_third_in: ltIn,
            lower_third_out: ltOut,
            transition_seconds: transition,
          };
          const planned = lowerThirdWindow(playing, timing);
          const drawn = reel.lowerThirdWindow(playing, ltIn, ltOut, transition);
          const label = `${playing}s in ${ltIn} out ${ltOut} wipe ${transition}`;
          if (planned === null) {
            assert.equal(drawn, null, label);
            seen.skipped += 1;
          } else {
            assert.ok(drawn, label);
            assert.ok(Math.abs(planned[0] - drawn.start) < 1e-9, label);
            assert.ok(Math.abs(planned[1] - drawn.end) < 1e-9, label);
            seen.drawn += 1;
          }
        }
      }
    }
  }
  assert.ok(seen.skipped > 0 && seen.drawn > 0, 'the grid covers both outcomes');
});

test('build returns one paused timeline', () => {
  const tl = reel.build(fakeDoc(), fakeGsap(), samplePlan());
  assert.deepEqual(tl.opts, { paused: true });
});

test('a clip frame is hidden outside its own window', () => {
  const plan = samplePlan();
  const clip = plan.segments.find((s) => s.kind === 'clip');
  assert.ok(clip);
  const tl = reel.build(fakeDoc(), fakeGsap(), plan);
  const shown = tl.calls.find(
    (c) =>
      c.op === 'set' &&
      c.target?.id === clip.wrap &&
      c.vars['autoAlpha'] === 1 &&
      c.at === clip.start
  );
  const hidden = tl.calls.find(
    (c) =>
      c.op === 'set' &&
      c.target?.id === clip.wrap &&
      c.vars['autoAlpha'] === 0 &&
      c.at === clip.start + clip.dur
  );
  assert.ok(shown, 'clip frame appears at the clip start');
  assert.ok(hidden, 'clip frame hides when the clip ends');
});

test('build places both wipe panels across every cut', () => {
  const plan = samplePlan();
  const tl = reel.build(fakeDoc(), fakeGsap(), plan);
  const half = plan.transition / 2;
  for (const cut of reel.cutTimes(plan.segments)) {
    const inA = tl.calls.find(
      (c) =>
        c.op === 'to' &&
        c.target?.id === 'wipe-a' &&
        c.vars['xPercent'] === 0 &&
        c.at === cut.at - half
    );
    const outA = tl.calls.find(
      (c) =>
        c.op === 'to' && c.target?.id === 'wipe-a' && c.vars['xPercent'] === 101 && c.at === cut.at
    );
    const inB = tl.calls.find(
      (c) => c.op === 'to' && c.target?.id === 'wipe-b' && c.vars['xPercent'] === 0
    );
    assert.ok(inA, `wipe-a covers the cut at ${cut.at}`);
    assert.ok(outA, `wipe-a leaves at ${cut.at}`);
    assert.ok(inB, 'wipe-b enters');
    const colours = tl.calls.filter((c) => c.op === 'set' && c.at === cut.at - half - 0.02);
    assert.deepEqual(
      colours.map((c) => [c.target?.id, c.vars['backgroundColor']]),
      [
        ['wipe-a', cut.from.wipe],
        ['wipe-b', cut.to.wipe],
      ]
    );
  }
});

test('build never schedules a tween past the end of the reel', () => {
  const plan = samplePlan();
  const tl = reel.build(fakeDoc(), fakeGsap(), plan);
  const last = plan.segments.at(-1);
  assert.ok(last);
  const end = last.start + last.dur;
  for (const call of tl.calls) {
    const duration = typeof call.vars['duration'] === 'number' ? call.vars['duration'] : 0;
    assert.ok(call.at + duration <= end + 1e-9, `${call.op} at ${call.at} runs past ${end}`);
  }
});

test('build animates the clip wrapper, not the timed video', () => {
  const tl = reel.build(fakeDoc(), fakeGsap(), samplePlan());
  const wrap = tl.calls.find(
    (c) => c.op === 'fromTo' && c.target?.id === 'vw-01' && c.vars['scale'] === 1
  );
  assert.ok(wrap);
  assert.equal(wrap.at, 7.5);
  assert.equal(
    tl.calls.some((c) => typeof c.target?.id === 'string' && c.target?.id.startsWith('v-')),
    false
  );
});

test('theme.css and the template leave every transform to GSAP', () => {
  for (const file of ['theme.css', 'index.template.html']) {
    const found = stripCssComments(composition(file)).match(TRANSFORM_PROPERTY);
    assert.equal(found, null, `${file} declares ${found?.join(', ')}`);
  }
});

test('the lower-third heading is capped at its fit height and keeps descenders', () => {
  const css = stripCssComments(composition('theme.css'));
  const rule = /\.lt-about\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
  assert.match(rule, /font-size/);
  assert.match(rule, new RegExp(`max-height:\\s*${FIT_LOWER_THIRD_ABOUT.heightPx}px`));
  assert.match(rule, /overflow:\s*clip;/);
  assert.doesNotMatch(rule, /overflow\s*:\s*hidden/);
  const margin = /overflow-clip-margin:\s*(\d+)px/.exec(rule)?.[1];
  assert.ok(margin !== undefined && Number(margin) >= 6, `overflow-clip-margin is ${margin}`);
});

test('reel.js and the template stay deterministic: no randomness, clocks, or infinite repeats', () => {
  for (const file of ['reel.js', 'index.template.html']) {
    const found = stripJsComments(composition(file)).match(NONDETERMINISTIC);
    assert.equal(found, null, `${file} uses ${found?.[0]}`);
  }
});

// A colour literal: #hex in a CSS value or a JS string, or rgb()/hsl(). Transparent black, as in
// a drop shadow, is not a brand colour and is allowed.
const COLOUR_LITERAL =
  /(?:[:\s,(]|['"`])#[0-9A-Fa-f]{3,8}\b|\b(?:rgba?|hsla?)\((?!\s*0\s*,\s*0\s*,\s*0\s*,)/;
const REMOTE_LOAD =
  /(?:\b(?:src|href)\s*=\s*['"]?|\burl\(\s*['"]?|@import\s+['"]?|\bfetch\(\s*['"`]|\bimport\s*\(?\s*['"`])https?:\/\//;

function stripComments(source: string): string {
  return stripJsComments(source.replace(/<!--[\s\S]*?-->/g, ''));
}

test('composition sources hard-code no colours and load nothing remote', () => {
  for (const file of ['theme.css', 'index.template.html', 'reel.js']) {
    const source = stripComments(composition(file));
    assert.equal(source.match(COLOUR_LITERAL), null, `${file} hard-codes a colour`);
    assert.equal(source.match(REMOTE_LOAD), null, `${file} loads a remote URL`);
  }
});

test('the colour and remote-load checks catch what they should and nothing else', () => {
  for (const bad of [
    'color: #333333;',
    "fill: '#66cc66'",
    'color: rgb(1, 2, 3);',
    'hsl(120 50% 50%)',
  ]) {
    assert.match(stripComments(bad), COLOUR_LITERAL, bad);
  }
  for (const ok of [
    '#fade { }',
    '&#8212;',
    'box-shadow: 0 1px 4px rgba(0, 0, 0, 0.28);',
    'a { color: var(--text); }',
  ]) {
    assert.doesNotMatch(stripComments(ok), COLOUR_LITERAL, ok);
  }
  for (const bad of [
    '<script src="https://cdn.example.com/x.js">',
    "@import 'https://fonts.example.com/a.css';",
    "url('https://x.example.com/a.png')",
    "fetch('https://x.example.com')",
  ]) {
    assert.match(bad, REMOTE_LOAD, bad);
  }
  for (const ok of [
    '<svg xmlns="http://www.w3.org/2000/svg">',
    '<!-- see https://gsap.com -->',
    '// docs: https://example.com',
  ]) {
    assert.doesNotMatch(stripComments(ok), REMOTE_LOAD, ok);
  }
});
