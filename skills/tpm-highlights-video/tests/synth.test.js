'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { test } = require('node:test');

const SYNTH = pathToFileURL(path.join(__dirname, '..', 'scripts', 'synth.mjs')).href;
const SR = 8000;

function cues(theme = 'light') {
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

test('renderScore is deterministic for the same cues', async () => {
  const { renderScore, encodeWav } = await import(SYNTH);
  const a = encodeWav(renderScore(cues(), { sampleRate: SR }));
  const b = encodeWav(renderScore(cues(), { sampleRate: SR }));
  assert.equal(Buffer.compare(a, b), 0);
});

test('renderScore length matches the cue sheet and every sample is finite', async () => {
  const { renderScore } = await import(SYNTH);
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

test('renderScore peaks at -1 dBFS', async () => {
  const { renderScore } = await import(SYNTH);
  const { left, right } = renderScore(cues(), { sampleRate: SR });
  let peak = 0;
  for (let i = 0; i < left.length; i++)
    peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
  const limit = Math.pow(10, -1 / 20);
  assert.ok(peak <= limit + 1e-6, `peak ${peak} exceeds -1 dBFS`);
  assert.ok(peak > limit * 0.99, 'score is normalized up to the ceiling');
});

test('the bed under a clip is much quieter than the cards', async () => {
  const { renderScore } = await import(SYNTH);
  const { left } = renderScore(cues(), { sampleRate: SR });
  const rms = (from, to) => {
    let sum = 0;
    for (let i = Math.round(from * SR); i < Math.round(to * SR); i++) sum += left[i] * left[i];
    return Math.sqrt(sum / ((to - from) * SR));
  };
  assert.ok(rms(0.2, 1.5) > rms(2.6, 3.4) * 4, 'card is at least 12 dB above the bed');
});

test('cardLevel is 1 inside a card and 0 in the middle of a clip', async () => {
  const { cardLevel } = await import(SYNTH);
  const segments = cues().segments;
  assert.equal(cardLevel(segments, 1), 1);
  assert.equal(cardLevel(segments, 3), 0);
  assert.equal(cardLevel(segments, 5), 1);
  const edge = cardLevel(segments, 2);
  assert.ok(edge > 0 && edge < 1, 'level ramps across the cut');
});

test('encodeWav writes a 16-bit stereo PCM header', async () => {
  const { encodeWav } = await import(SYNTH);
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

test('renderScore rejects a non-positive length', async () => {
  const { renderScore } = await import(SYNTH);
  assert.throws(() => renderScore({ ...cues(), total: 0 }), /positive/);
  assert.throws(() => renderScore({ ...cues(), total: -3 }), /positive/);
});

test('renderScore rejects an unknown theme or hit kind', async () => {
  const { renderScore } = await import(SYNTH);
  assert.throws(
    () => renderScore({ ...cues(), theme: 'neon' }, { sampleRate: SR }),
    /unknown theme/
  );
  assert.throws(
    () => renderScore({ ...cues(), hits: [{ t: 1, kind: 'boom' }] }, { sampleRate: SR }),
    /unknown hit kind/
  );
});

test('encodeWav rejects mismatched channel lengths', async () => {
  const { encodeWav } = await import(SYNTH);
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

test('the bed under a clip is at least 18 dB quieter than on a card, in both themes', async () => {
  // The pad alone drops by BED_GAIN (0.125, about 18 dB) and the drums, bass and plucks stop,
  // so the whole bed drops by more; how much more depends on the window, so this is a floor.
  const { renderScore } = await import(SYNTH);
  const rms = (channels, from, to) => {
    let sum = 0;
    let count = 0;
    for (const channel of channels) {
      for (let i = Math.round(from * SR); i < Math.round(to * SR); i++) {
        sum += channel[i] * channel[i];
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
