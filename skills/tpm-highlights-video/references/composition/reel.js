/*
 * tpm-highlights-video timeline builder.
 *
 * assemble.py writes the scene markup and a `window.REEL` plan into index.html;
 * this file turns that plan into one paused GSAP timeline, which the inline
 * script in index.html registers at window.__timelines once fonts are ready. Every tween is placed at an absolute plan time,
 * so any frame can be rendered from its timestamp alone (no clocks, no
 * Math.random, no infinite repeats).
 *
 * The pure helpers at the top are exported for `node --test`.
 */
(function (root) {
  'use strict';

  /**
   * Largest size in [min, max] (stepping down by `step`) for which `fits(size)`
   * is true. Falls back to `min` when nothing fits.
   */
  function pickSize(fits, max, min, step) {
    for (let size = max; size >= min; size -= step) {
      if (fits(size)) return size;
    }
    return min;
  }

  /** Cut points between adjacent segments: where each wipe is centred. */
  function cutTimes(segments) {
    const cuts = [];
    for (let i = 0; i < segments.length - 1; i++) {
      cuts.push({
        at: segments[i].start + segments[i].dur,
        from: segments[i],
        to: segments[i + 1],
      });
    }
    return cuts;
  }

  /**
   * When a lower-third is on screen inside a clip of `dur` seconds. It never
   * starts inside the incoming wipe or outlives the clip.
   */
  function lowerThirdWindow(dur, ltIn, ltOut, transition) {
    const start = Math.max(ltIn, transition / 2 + 0.1);
    const latest = dur - transition / 2 - 0.35;
    const end = Math.min(ltOut, latest);
    if (end - start < 0.8) return null;
    return { start, end };
  }

  function fitAll(doc) {
    const nodes = doc.querySelectorAll('[data-fit]');
    for (const el of nodes) {
      const max = Number(el.getAttribute('data-fit-max'));
      const min = Number(el.getAttribute('data-fit-min'));
      const box = el.getBoundingClientRect();
      const limitH = Number(el.getAttribute('data-fit-height')) || box.height;
      const size = pickSize(
        (px) => {
          el.style.fontSize = px + 'px';
          return el.scrollHeight <= limitH + 1 && el.scrollWidth <= el.clientWidth + 1;
        },
        max,
        min,
        2
      );
      el.style.fontSize = size + 'px';
    }
  }

  function q(scope, selector) {
    return Array.prototype.slice.call(scope.querySelectorAll(selector));
  }

  function buildTitle(tl, doc, seg) {
    const t0 = seg.start;
    const scene = doc.getElementById(seg.dom);
    const mark = q(scene, '.wordmark path');
    tl.fromTo(
      mark,
      { strokeDashoffset: 1, fillOpacity: 0 },
      { strokeDashoffset: 0, duration: 1.1, ease: 'power2.inOut' },
      t0 + 0.2
    );
    tl.to(mark, { fillOpacity: 1, duration: 0.5, ease: 'power1.out' }, t0 + 0.95);
    tl.fromTo(
      q(scene, '.shape'),
      { x: 760, opacity: 0 },
      { x: 0, opacity: 1, duration: 1.0, ease: 'expo.out', stagger: 0.09 },
      t0 + 0.25
    );
    tl.fromTo(
      q(scene, '.title-rule'),
      { scaleX: 0, transformOrigin: '0% 50%' },
      { scaleX: 1, duration: 0.55, ease: 'power3.out' },
      t0 + 0.7
    );
    tl.fromTo(
      q(scene, '.title-text .word'),
      { y: 70, opacity: 0 },
      { y: 0, opacity: 1, duration: 0.7, ease: 'power3.out', stagger: 0.07 },
      t0 + 0.85
    );
    tl.fromTo(
      q(scene, '.title-date'),
      { y: 24, opacity: 0 },
      { y: 0, opacity: 1, duration: 0.55, ease: 'power2.out' },
      t0 + 1.45
    );
    tl.fromTo(
      q(scene, '.pill'),
      { y: 36, opacity: 0 },
      { y: 0, opacity: 1, duration: 0.5, ease: 'back.out(1.6)', stagger: 0.06 },
      t0 + 1.8
    );
    const floatFor = seg.dur - 3.0;
    if (floatFor > 1) {
      tl.to(
        q(scene, '.shape'),
        { y: -14, duration: floatFor, ease: 'sine.inOut', stagger: 0.12 },
        t0 + 1.5
      );
    }
  }

  function buildSection(tl, doc, seg) {
    const t0 = seg.start;
    const scene = doc.getElementById(seg.dom);
    tl.fromTo(
      q(scene, '.section-num'),
      { yPercent: 70, opacity: 0 },
      { yPercent: 0, opacity: 1, duration: 0.6, ease: 'power4.out' },
      t0 + 0.25
    );
    tl.fromTo(
      q(scene, '.section-of'),
      { x: -30, opacity: 0 },
      { x: 0, opacity: 0.75, duration: 0.5, ease: 'power3.out' },
      t0 + 0.45
    );
    tl.fromTo(
      q(scene, '.section-about .word'),
      { y: 48, opacity: 0 },
      { y: 0, opacity: 1, duration: 0.55, ease: 'power3.out', stagger: 0.045 },
      t0 + 0.5
    );
    tl.fromTo(
      q(scene, '.section-by'),
      { y: 20, opacity: 0 },
      { y: 0, opacity: 1, duration: 0.5, ease: 'power2.out' },
      t0 + 0.9
    );
    tl.fromTo(
      q(scene, '.dot.is-current'),
      { scaleX: 0.3, transformOrigin: '0% 50%' },
      { scaleX: 1, duration: 0.5, ease: 'power3.out' },
      t0 + 0.9
    );
  }

  function buildClip(tl, doc, seg, plan) {
    const t0 = seg.start;
    const wrap = doc.getElementById(seg.wrap);
    if (!wrap) return;
    // The wrapper is untimed (HyperFrames forbids a timed parent on <video>),
    // so hide it outside this clip or the last frame sits over the next card.
    tl.set(wrap, { autoAlpha: 0 }, 0);
    tl.set(wrap, { autoAlpha: 1 }, t0);
    tl.set(wrap, { autoAlpha: 0 }, t0 + seg.dur);
    tl.fromTo(
      wrap,
      { scale: 0.86, y: 30 },
      { scale: 1, y: 0, duration: 0.9, ease: 'power3.out' },
      t0
    );
    const overlay = doc.getElementById(seg.overlay);
    if (!overlay) return;
    const fill = q(overlay, '.progress-fill.is-current');
    tl.fromTo(
      fill,
      { scaleX: 0, transformOrigin: '0% 50%' },
      { scaleX: 1, duration: seg.dur, ease: 'none' },
      t0
    );
    const lt = q(overlay, '.lt');
    if (!lt.length) return;
    const win = lowerThirdWindow(seg.dur, plan.lowerThird.in, plan.lowerThird.out, plan.transition);
    if (!win) return;
    tl.fromTo(
      lt,
      { x: -90, opacity: 0 },
      { x: 0, opacity: 1, duration: 0.55, ease: 'power3.out' },
      t0 + win.start
    );
    tl.to(lt, { x: -40, opacity: 0, duration: 0.4, ease: 'power2.in' }, t0 + win.end - 0.4);
  }

  function buildEnd(tl, doc, seg) {
    const t0 = seg.start;
    const scene = doc.getElementById(seg.dom);
    tl.fromTo(
      q(scene, '.end-card'),
      { y: 50, opacity: 0 },
      { y: 0, opacity: 1, duration: 0.6, ease: 'power3.out', stagger: 0.07 },
      t0 + 0.3
    );
    tl.fromTo(
      q(scene, '.end-title .word'),
      { y: 50, opacity: 0 },
      { y: 0, opacity: 1, duration: 0.6, ease: 'power3.out', stagger: 0.06 },
      t0 + 0.8
    );
    tl.fromTo(q(scene, '.end-date'), { opacity: 0 }, { opacity: 1, duration: 0.5 }, t0 + 1.2);
    const mark = q(scene, '.end-mark path');
    tl.fromTo(
      mark,
      { strokeDashoffset: 1, fillOpacity: 0 },
      { strokeDashoffset: 0, duration: 1.0, ease: 'power2.inOut' },
      t0 + 0.9
    );
    tl.to(mark, { fillOpacity: 1, duration: 0.5 }, t0 + 1.6);
    const fade = doc.getElementById('fade');
    if (fade && seg.dur > 2.5) {
      tl.fromTo(
        fade,
        { opacity: 0 },
        { opacity: 1, duration: 0.6, ease: 'power1.in' },
        t0 + seg.dur - 0.7
      );
    }
  }

  function buildWipes(tl, doc, plan) {
    const a = doc.getElementById('wipe-a');
    const b = doc.getElementById('wipe-b');
    if (!a || !b) return;
    const half = plan.transition / 2;
    tl.set([a, b], { xPercent: -101 }, 0);
    for (const cut of cutTimes(plan.segments)) {
      // Panel A carries the outgoing colour, panel B the incoming one, so the
      // frame passes through both brand colours while the cut happens under cover.
      const start = cut.at - half;
      tl.set(a, { xPercent: -101, backgroundColor: cut.from.wipe || plan.accent }, start - 0.02);
      tl.set(b, { xPercent: -101, backgroundColor: cut.to.wipe || plan.accent }, start - 0.02);
      tl.to(a, { xPercent: 0, duration: half, ease: 'power2.in' }, start);
      tl.to(b, { xPercent: 0, duration: half * 0.8, ease: 'power2.in' }, start + half * 0.2);
      tl.to(a, { xPercent: 101, duration: half * 0.8, ease: 'power2.out' }, cut.at);
      tl.to(b, { xPercent: 101, duration: half * 0.8, ease: 'power2.out' }, cut.at + half * 0.2);
    }
  }

  function build(doc, gsap, plan) {
    fitAll(doc);
    const tl = gsap.timeline({ paused: true });
    for (const seg of plan.segments) {
      if (seg.kind === 'title') buildTitle(tl, doc, seg);
      else if (seg.kind === 'section') buildSection(tl, doc, seg);
      else if (seg.kind === 'clip') buildClip(tl, doc, seg, plan);
      else if (seg.kind === 'end') buildEnd(tl, doc, seg);
    }
    buildWipes(tl, doc, plan);
    return tl;
  }

  const api = { pickSize, cutTimes, lowerThirdWindow, build };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.Reel = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
