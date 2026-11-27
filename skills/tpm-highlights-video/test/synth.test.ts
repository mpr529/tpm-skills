import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { cardLevel, encodeWav, renderScore, type Cues } from '../scripts/synth.ts';
import { hasFields, isArrayOf, isNumber, isString, readJson } from './test-json.ts';

const SYNTH = path.join(import.meta.dirname, '..', 'scripts', 'synth.ts');
const GOLDEN = path.join(import.meta.dirname, 'fixtures', 'golden');
const SR = 8000;

interface SampleGolden {
  frames: number;
  left: number[];
  right: number[];
}

// Recorded from synth.mjs before it became synth.ts: every `every`-th 16-bit frame.
const isSampleGolden = hasFields<SampleGolden>({
  frames: isNumber,
  left: isArrayOf(isNumber),
  right: isArrayOf(isNumber),
});
const SAMPLES = readJson(
  path.join(GOLDEN, 'synth-samples.json'),
  hasFields<{
    sampleRate: number;
    every: number;
    themes: Record<'light' | 'dark', SampleGolden>;
    goldenCues: SampleGolden & { sampleRate: number; every: number };
  }>({
    sampleRate: isNumber,
    every: isNumber,
    themes: hasFields<Record<'light' | 'dark', SampleGolden>>({
      light: isSampleGolden,
      dark: isSampleGolden,
    }),
    goldenCues: hasFields<SampleGolden & { sampleRate: number; every: number }>({
      frames: isNumber,
      left: isArrayOf(isNumber),
      right: isArrayOf(isNumber),
      sampleRate: isNumber,
      every: isNumber,
    }),
  }),
  'synth-samples.json'
);

function cues(theme = 'light'): Cues {
  return {
    bpm: 120,
    theme,
    total: 6,
    segments: [
      { kind: 'title', start: 0, dur: 2, index: null },
      { kind: 'clip', start: 2, dur: 2, index: 0 },
      { kind: 'end', start: 4, dur: 2, index: null },
    ],
    hits: [
      { t: 0.95, kind: 'chime' },
      { t: 1.7, kind: 'whoosh' },
      { t: 2.25, kind: 'tick' },
      { t: 3.7, kind: 'whoosh' },
      { t: 4.9, kind: 'thud' },
      { t: 99, kind: 'chime' },
    ],
  };
}

function sampled(wav: Buffer, every: number): SampleGolden {
  const frames = (wav.length - 44) / 4;
  const left: number[] = [];
  const right: number[] = [];
  for (let i = 0; i < frames; i += every) {
    left.push(wav.readInt16LE(44 + i * 4));
    right.push(wav.readInt16LE(46 + i * 4));
  }
  return { frames, left, right };
}

test('renderScore is deterministic for the same cues', () => {
  const a = encodeWav(renderScore(cues(), { sampleRate: SR }));
  const b = encodeWav(renderScore(cues(), { sampleRate: SR }));
  assert.equal(Buffer.compare(a, b), 0);
});

test('renderScore length matches the cue sheet and every sample is finite', () => {
  for (const theme of ['light', 'dark']) {
    const { left, right, sampleRate } = renderScore(cues(theme), { sampleRate: SR });
    assert.equal(sampleRate, SR);
    assert.equal(left.length, Math.ceil(6 * SR));
    assert.equal(right.length, left.length);
    for (let i = 0; i < left.length; i++) {
      assert.ok(Number.isFinite(left[i]) && Number.isFinite(right[i]), `sample ${i} is not finite`);
    }
  }
});

test('renderScore peaks at -1 dBFS', () => {
  const { left, right } = renderScore(cues(), { sampleRate: SR });
  let peak = 0;
  for (let i = 0; i < left.length; i++) {
    peak = Math.max(peak, Math.abs(left[i] ?? 0), Math.abs(right[i] ?? 0));
  }
  const limit = Math.pow(10, -1 / 20);
  assert.ok(peak <= limit + 1e-6, `peak ${peak} exceeds -1 dBFS`);
  assert.ok(peak > limit * 0.99, 'score is normalized up to the ceiling');
});

test('the bed under a clip is much quieter than the cards', () => {
  const { left } = renderScore(cues(), { sampleRate: SR });
  const rms = (from: number, to: number): number => {
    let sum = 0;
    for (let i = Math.round(from * SR); i < Math.round(to * SR); i++) {
      sum += (left[i] ?? 0) * (left[i] ?? 0);
    }
    return Math.sqrt(sum / ((to - from) * SR));
  };
  assert.ok(rms(0.2, 1.5) > rms(2.6, 3.4) * 4, 'card is at least 12 dB above the bed');
});

test('cardLevel is 1 inside a card and 0 in the middle of a clip', () => {
  const segments = cues().segments ?? [];
  assert.equal(cardLevel(segments, 1), 1);
  assert.equal(cardLevel(segments, 3), 0);
  assert.equal(cardLevel(segments, 5), 1);
  const edge = cardLevel(segments, 2);
  assert.ok(edge > 0 && edge < 1, 'level ramps across the cut');
});

test('encodeWav writes a 16-bit stereo PCM header', () => {
  const n = 10;
  const buf = encodeWav({
    left: new Float32Array(n).fill(0.5),
    right: new Float32Array(n).fill(-2),
    sampleRate: 48000,
  });
  assert.equal(buf.toString('ascii', 0, 4), 'RIFF');
  assert.equal(buf.toString('ascii', 8, 12), 'WAVE');
  assert.equal(buf.readUInt16LE(20), 1);
  assert.equal(buf.readUInt16LE(22), 2);
  assert.equal(buf.readUInt32LE(24), 48000);
  assert.equal(buf.readUInt32LE(28), 48000 * 4);
  assert.equal(buf.readUInt16LE(34), 16);
  assert.equal(buf.readUInt32LE(40), n * 4);
  assert.equal(buf.length, 44 + n * 4);
  assert.equal(buf.readInt16LE(44), Math.round(0.5 * 32767));
  assert.equal(buf.readInt16LE(46), -32767, 'out-of-range samples are clamped');
});

test('renderScore rejects a non-positive length', () => {
  assert.throws(() => renderScore({ ...cues(), total: 0 }), /positive/);
  assert.throws(() => renderScore({ ...cues(), total: -3 }), /positive/);
});

test('renderScore rejects an unknown theme or hit kind', () => {
  assert.throws(
    () => renderScore({ ...cues(), theme: 'neon' }, { sampleRate: SR }),
    /unknown theme/
  );
  assert.throws(
    () => renderScore({ ...cues(), theme: 'constructor' }, { sampleRate: SR }),
    /unknown theme/
  );
  assert.throws(
    () => renderScore({ ...cues(), hits: [{ t: 1, kind: 'boom' }] }, { sampleRate: SR }),
    /unknown hit kind/
  );
});

test('encodeWav rejects mismatched channel lengths', () => {
  assert.throws(
    () =>
      encodeWav({
        left: new Float32Array(4),
        right: new Float32Array(2),
        sampleRate: 48000,
      }),
    /channels differ/
  );
});

test('the score matches what synth.mjs rendered, sample for sample', () => {
  for (const theme of ['light', 'dark'] as const) {
    const wav = encodeWav(renderScore(cues(theme), { sampleRate: SAMPLES.sampleRate }));
    assert.deepEqual(sampled(wav, SAMPLES.every), SAMPLES.themes[theme], theme);
  }
});

test('the golden cue sheet renders the score synth.mjs rendered at 48 kHz', () => {
  const golden = readJson(
    path.join(GOLDEN, 'composition', 'cues.json'),
    hasFields<Cues>({ total: isNumber, theme: isString }),
    'composition/cues.json'
  );
  const wav = encodeWav(renderScore(golden));
  assert.deepEqual(sampled(wav, SAMPLES.goldenCues.every), {
    frames: SAMPLES.goldenCues.frames,
    left: SAMPLES.goldenCues.left,
    right: SAMPLES.goldenCues.right,
  });
});

test('the command line writes the WAV and prints its path', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'synth-cli-'));
  try {
    const cuesPath = path.join(dir, 'cues.json');
    const out = path.join(dir, 'score.wav');
    const short = { ...cues(), total: 1, segments: [{ kind: 'title', start: 0, dur: 1 }] };
    writeFileSync(cuesPath, JSON.stringify(short));
    const proc = spawnSync(process.execPath, [SYNTH, cuesPath, out], { encoding: 'utf8' });
    assert.equal(proc.status, 0, proc.stderr);
    assert.equal(proc.stdout, `${out}\n`);
    assert.equal(readFileSync(out).toString('ascii', 0, 4), 'RIFF');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the command line exits 3 with usage when an argument is missing', () => {
  const proc = spawnSync(process.execPath, [SYNTH, 'cues.json'], { encoding: 'utf8' });
  assert.equal(proc.status, 3);
  assert.equal(proc.stderr, 'usage: node synth.ts cues.json score.wav\n');
  assert.equal(proc.stdout, '');
});

test('the bed under a clip is at least 18 dB quieter than on a card, in both themes', () => {
  // The pad alone drops by BED_GAIN (0.125, about 18 dB) and the drums, bass and plucks stop,
  // so the whole bed drops by more; how much more depends on the window, so this is a floor.
  const rms = (channels: Float32Array[], from: number, to: number): number => {
    let sum = 0;
    let count = 0;
    for (const channel of channels) {
      for (const sample of channel.subarray(Math.round(from * SR), Math.round(to * SR))) {
        sum += sample * sample;
        count++;
      }
    }
    return Math.sqrt(sum / count);
  };
  for (const theme of ['light', 'dark']) {
    const { left, right } = renderScore(
      {
        bpm: 120,
        theme,
        total: 12,
        segments: [
          { kind: 'title', start: 0, dur: 4, index: null },
          { kind: 'clip', start: 4, dur: 4, index: 0 },
          { kind: 'end', start: 8, dur: 4, index: null },
        ],
        hits: [],
      },
      { sampleRate: SR }
    );
    // Windows sit inside each section, clear of the transitions and the reverb tail.
    const card = rms([left, right], 1, 3);
    const clip = rms([left, right], 5, 7.5);
    const dropDb = 20 * Math.log10(card / clip);
    assert.ok(dropDb >= 18, `${theme}: the bed drops only ${dropDb.toFixed(1)} dB under the clip`);
  }
});
