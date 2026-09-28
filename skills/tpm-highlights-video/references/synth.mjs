#!/usr/bin/env node
/*
 * Music bed for tpm-highlights-video. Pure Node, no dependencies, no samples.
 *
 *   node synth.mjs cues.json score.wav
 *
 * cues.json is written by assemble.py from the same segment plan the picture
 * uses, so every card's groove starts on that card's first frame and every UI
 * sound (wipe whoosh, counter tick, logo chime) lands on its action.
 *
 * - Cards (title, section, end) get the full arrangement: kick, clap, hats,
 *   bass, chords, and a pluck motif.
 * - Under clips the drums stop and the pad drops to a quiet bed (about -18 dB)
 *   so narration stays clear.
 * - Light theme: F major, round kick, marimba-like pluck. Dark theme: A minor,
 *   808 kick, saw pads.
 *
 * Output is 48 kHz stereo 16-bit PCM, peak-normalized to -1 dBFS.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const TAU = Math.PI * 2;
const BED_GAIN = 0.125; // about -18 dB under clips
const RAMP = 0.35; // seconds to move between card and bed levels

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

function finite(name, x) {
  if (!Number.isFinite(x)) throw new Error(`synth: non-finite sample in ${name}`);
  return x;
}

/** Attack then exponential decay; `t` is seconds since the note started. */
function adEnv(t, attack, decay) {
  if (t < 0) return 0;
  if (t < attack) return clamp01(t / attack);
  return Math.exp(-(t - attack) / decay);
}

const MOODS = {
  light: {
    // F – C – Dm – Bb, one chord per bar.
    chords: [
      [53, 57, 60, 65],
      [48, 52, 55, 60],
      [50, 53, 57, 62],
      [46, 50, 53, 58],
    ],
    roots: [41, 36, 38, 34],
    kick: { start: 150, end: 55, decay: 0.12, gain: 0.9 },
    padWave: 'triangle',
    padGain: 0.07,
    pluckGain: 0.16,
    bassPattern: [0, 0.75, 1.5, 2, 2.75, 3.5], // bouncy; onsets in beats within a bar
  },
  dark: {
    // Am – F – C – G.
    chords: [
      [57, 60, 64, 69],
      [53, 57, 60, 65],
      [48, 52, 55, 60],
      [55, 59, 62, 67],
    ],
    roots: [33, 29, 36, 31],
    kick: { start: 120, end: 42, decay: 0.32, gain: 1.0 },
    padWave: 'saw',
    padGain: 0.06,
    pluckGain: 0.11,
    bassPattern: [0, 2],
  },
};

function osc(wave, phase) {
  const p = phase - Math.floor(phase);
  if (wave === 'saw') return 2 * p - 1;
  if (wave === 'triangle') return 1 - 4 * Math.abs(p - 0.5);
  return Math.sin(TAU * p);
}

/** Level of the full arrangement at time t: 1 on cards, 0 under clips, ramped. */
export function cardLevel(segments, t) {
  let level = 0;
  for (const seg of segments) {
    if (seg.kind === 'clip') continue;
    const inside = Math.min(
      clamp01((t - seg.start + RAMP / 2) / RAMP),
      clamp01((seg.start + seg.dur + RAMP / 2 - t) / RAMP)
    );
    if (inside > level) level = inside;
  }
  return level;
}

/** The card a time falls in, so its groove can be anchored to the card's start. */
function cardAt(segments, t) {
  for (const seg of segments) {
    if (seg.kind !== 'clip' && t >= seg.start && t < seg.start + seg.dur) return seg;
  }
  return null;
}

class Mixer {
  constructor(sampleRate, seconds) {
    this.sr = sampleRate;
    this.n = Math.max(1, Math.ceil(seconds * sampleRate));
    this.dry = [new Float32Array(this.n), new Float32Array(this.n)];
    this.send = new Float32Array(this.n);
  }

  add(i, left, right, send = 0) {
    if (i < 0 || i >= this.n) return;
    this.dry[0][i] += left;
    this.dry[1][i] += right;
    this.send[i] += send;
  }

  /** Render a one-shot voice starting at `t0` for `length` seconds. */
  voice(t0, length, fn, { pan = 0, send = 0 } = {}) {
    const start = Math.max(0, Math.round(t0 * this.sr));
    const end = Math.min(this.n, Math.round((t0 + length) * this.sr));
    const gl = Math.cos(((pan + 1) * Math.PI) / 4);
    const gr = Math.sin(((pan + 1) * Math.PI) / 4);
    for (let i = start; i < end; i++) {
      const x = fn(i / this.sr - t0);
      this.add(i, x * gl, x * gr, x * send);
    }
  }
}

function schroeder(input, sr) {
  const combs = [1557, 1617, 1491, 1422].map((d) => ({
    buf: new Float32Array(Math.round((d * sr) / 44100)),
    i: 0,
  }));
  const allpasses = [225, 556].map((d) => ({
    buf: new Float32Array(Math.round((d * sr) / 44100)),
    i: 0,
  }));
  const out = new Float32Array(input.length);
  for (let n = 0; n < input.length; n++) {
    let acc = 0;
    for (const c of combs) {
      const y = c.buf[c.i];
      c.buf[c.i] = input[n] + y * 0.8;
      c.i = (c.i + 1) % c.buf.length;
      acc += y;
    }
    let y = acc * 0.25;
    for (const a of allpasses) {
      const b = a.buf[a.i];
      const v = y + b * 0.5;
      a.buf[a.i] = v;
      a.i = (a.i + 1) % a.buf.length;
      y = b - v * 0.5;
    }
    out[n] = y;
  }
  return out;
}

/**
 * Render the score for a cue sheet. Returns `{ left, right, sampleRate }`.
 * Deterministic: the same cues always give the same samples.
 */
export function renderScore(cues, { sampleRate = 48000, seed = 20260910 } = {}) {
  const total = Number(cues.total);
  if (!(total > 0)) throw new Error('synth: cues.total must be a positive number of seconds');
  const segments = cues.segments || [];
  const mood = MOODS[cues.theme];
  if (!mood) throw new Error(`synth: unknown theme ${cues.theme}`);
  const beat = 60 / (cues.bpm || 120);
  const bar = beat * 4;
  const rnd = mulberry32(seed);
  const mix = new Mixer(sampleRate, total);
  const sr = sampleRate;

  // Kick times: every beat inside each card, anchored to the card's start.
  const kicks = [];
  for (const seg of segments) {
    if (seg.kind === 'clip') continue;
    for (let t = seg.start; t < seg.start + seg.dur - 0.05; t += beat) kicks.push(t);
  }

  // Sidechain envelope from the kicks (cards only).
  const duck = new Float32Array(mix.n).fill(1);
  for (const k of kicks) {
    const s = Math.round(k * sr);
    const len = Math.round(0.28 * sr);
    for (let i = 0; i < len && s + i < mix.n; i++) {
      const t = i / sr;
      const g = 1 - 0.55 * Math.exp(-t / 0.09);
      if (g < duck[s + i]) duck[s + i] = g;
    }
  }

  // Pads and bass run for the whole reel; the card level decides how loud.
  const level = new Float32Array(mix.n);
  for (let i = 0; i < mix.n; i++) level[i] = cardLevel(segments, i / sr);

  let lp = [0, 0];
  for (let i = 0; i < mix.n; i++) {
    const t = i / sr;
    const chordIndex = Math.floor(t / bar) % mood.chords.length;
    const chord = mood.chords[chordIndex];
    const gain = BED_GAIN + (1 - BED_GAIN) * level[i];
    const side = level[i] > 0 ? 1 - (1 - duck[i]) * level[i] : 1;
    let l = 0;
    let r = 0;
    for (let v = 0; v < chord.length; v++) {
      const f = mtof(chord[v]);
      const detune = 1 + (v % 2 ? 0.0035 : -0.0035);
      l += osc(mood.padWave, t * f * detune);
      r += osc(mood.padWave, (t * f) / detune);
    }
    // One-pole low-pass keeps the pad soft and out of the speech band's way.
    const a = 0.06;
    lp[0] += a * (l - lp[0]);
    lp[1] += a * (r - lp[1]);
    const pad = mood.padGain * gain * side;
    // Bass follows the chord root; only audible on cards.
    const root = mtof(mood.roots[chordIndex]);
    const card = cardAt(segments, t);
    let bass = 0;
    if (card && level[i] > 0) {
      const local = t - card.start;
      const inBar = local % bar;
      for (const onset of mood.bassPattern) {
        const since = inBar - onset * beat;
        if (since >= 0 && since < beat * 0.7)
          bass += Math.sin(TAU * root * since) * adEnv(since, 0.005, 0.18);
      }
      bass *= 0.22 * level[i] * side;
    }
    mix.add(
      i,
      finite('pad', lp[0] * pad + bass),
      finite('pad', lp[1] * pad + bass),
      lp[0] * pad * 0.6
    );
  }

  // Drums and pluck motif on cards.
  for (const seg of segments) {
    if (seg.kind === 'clip') continue;
    const end = seg.start + seg.dur - 0.05;
    let step = 0;
    for (let t = seg.start; t < end; t += beat / 2, step++) {
      const onBeat = step % 2 === 0;
      const beatNo = Math.floor(step / 2) % 4;
      if (onBeat) {
        const k = mood.kick;
        mix.voice(t, 0.7, (x) => {
          const f = k.end + (k.start - k.end) * Math.exp(-x / 0.03);
          return k.gain * 0.55 * Math.sin(TAU * f * x) * adEnv(x, 0.002, k.decay);
        });
      }
      if (onBeat && (beatNo === 1 || beatNo === 3)) {
        let hp = 0;
        mix.voice(
          t,
          0.25,
          (x) => {
            const n = rnd() * 2 - 1;
            hp = n - hp * 0.2;
            return 0.18 * hp * adEnv(x, 0.001, 0.06);
          },
          { send: 0.25 }
        );
      }
      // Hats on the off-beats.
      if (!onBeat) {
        let prev = 0;
        mix.voice(
          t,
          0.06,
          (x) => {
            const n = rnd() * 2 - 1;
            const y = n - prev;
            prev = n;
            return 0.05 * y * adEnv(x, 0.001, 0.015);
          },
          { pan: 0.3 }
        );
      }
      // Pluck motif: chord tones up an octave, every eighth.
      const chord = mood.chords[Math.floor(t / bar) % mood.chords.length];
      const note = chord[(step * 3) % chord.length] + 12;
      const f = mtof(note);
      mix.voice(
        t,
        0.6,
        (x) => {
          const env = adEnv(x, 0.003, cues.theme === 'dark' ? 0.2 : 0.12);
          return (
            mood.pluckGain *
            env *
            (Math.sin(TAU * f * x) + 0.3 * Math.sin(TAU * 2 * f * x) * Math.exp(-x / 0.05))
          );
        },
        { pan: step % 2 ? -0.35 : 0.35, send: 0.35 }
      );
    }
  }

  // UI sound kit, on the frames the picture uses.
  for (const hit of cues.hits || []) {
    const t = Number(hit.t);
    if (!Number.isFinite(t) || t < 0 || t >= total) continue;
    if (hit.kind === 'whoosh') {
      let bp = 0;
      let lpState = 0;
      mix.voice(
        t,
        0.55,
        (x) => {
          const n = rnd() * 2 - 1;
          const sweep = 0.02 + 0.3 * clamp01(x / 0.35);
          lpState += sweep * (n - lpState);
          bp = lpState - bp * 0.3;
          const env = Math.sin(Math.PI * clamp01(x / 0.55));
          return 0.22 * bp * env;
        },
        { send: 0.3 }
      );
    } else if (hit.kind === 'tick') {
      mix.voice(t, 0.08, (x) => 0.2 * Math.sin(TAU * 1800 * x) * adEnv(x, 0.001, 0.012), {
        pan: -0.2,
      });
    } else if (hit.kind === 'chime') {
      const root = mtof(mood.chords[0][3] + 12);
      mix.voice(
        t,
        2.2,
        (x) =>
          0.13 *
          adEnv(x, 0.004, 0.7) *
          (Math.sin(TAU * root * x) + 0.5 * Math.sin(TAU * root * 2.76 * x) * Math.exp(-x / 0.3)),
        { send: 0.6 }
      );
    } else if (hit.kind === 'thud') {
      mix.voice(
        t,
        0.8,
        (x) => 0.5 * Math.sin(TAU * (40 + 60 * Math.exp(-x / 0.05)) * x) * adEnv(x, 0.002, 0.25),
        { send: 0.2 }
      );
    } else {
      throw new Error(`synth: unknown hit kind ${hit.kind}`);
    }
  }

  // Reverb send, soft clip, fades, and peak normalization to -1 dBFS.
  const wetL = schroeder(mix.send, sr);
  const wetR = schroeder(
    mix.send.map((v, i, arr) => (i > 23 ? arr[i - 23] : 0)),
    sr
  );
  const left = new Float32Array(mix.n);
  const right = new Float32Array(mix.n);
  let peak = 0;
  const fadeIn = Math.round(0.05 * sr);
  const fadeOut = Math.round(Math.min(1.2, total / 4) * sr);
  for (let i = 0; i < mix.n; i++) {
    let g = 1;
    if (i < fadeIn) g = i / fadeIn;
    if (i > mix.n - fadeOut) g = Math.min(g, (mix.n - i) / fadeOut);
    const l = Math.tanh((mix.dry[0][i] + wetL[i] * 0.35) * 1.2) * g;
    const r = Math.tanh((mix.dry[1][i] + wetR[i] * 0.35) * 1.2) * g;
    left[i] = finite('master', l);
    right[i] = finite('master', r);
    peak = Math.max(peak, Math.abs(l), Math.abs(r));
  }
  const target = Math.pow(10, -1 / 20);
  const norm = peak > 0 ? target / peak : 1;
  for (let i = 0; i < mix.n; i++) {
    left[i] *= norm;
    right[i] *= norm;
  }
  return { left, right, sampleRate };
}

/** 16-bit PCM stereo WAV bytes. */
export function encodeWav({ left, right, sampleRate }) {
  if (left.length !== right.length) {
    throw new Error(`synth: stereo channels differ (${left.length} vs ${right.length})`);
  }
  const n = left.length;
  const buf = Buffer.alloc(44 + n * 4);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + n * 4, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(2, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 4, 28);
  buf.writeUInt16LE(4, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) {
    buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, left[i])) * 32767), 44 + i * 4);
    buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, right[i])) * 32767), 46 + i * 4);
  }
  return buf;
}

function main(argv) {
  const [cuesPath, outPath] = argv;
  if (!cuesPath || !outPath) {
    process.stderr.write('usage: node synth.mjs cues.json score.wav\n');
    process.exit(3);
  }
  const cues = JSON.parse(readFileSync(cuesPath, 'utf8'));
  writeFileSync(outPath, encodeWav(renderScore(cues)));
  process.stdout.write(`${outPath}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2));
}
