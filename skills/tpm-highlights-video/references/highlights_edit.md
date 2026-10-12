# Highlights reel edit grammar and reference

Supporting material for [`../SKILL.md`](../SKILL.md). Human context and failure
modes live in [`../process-reference.md`](../process-reference.md).

## Contents

- 1. Edit grammar
- 2. Themes and brand tokens
- 3. Layout geometry (1920×1080)
- 4. Motion
- 5. Audio
- 6. Render pipeline
- 7. Manifest field reference
- 8. Troubleshooting

---

## 1. Edit grammar

Every reel is the same shape:

```
title card → (section card? → clip) × n → end slate
```

The title card and end slate always render. `section_cards: false` drops the colour
cards between clips. `lower_thirds: false` leaves each clip without its sliding
callout. Every cut sits under a two-colour brand wipe. The grammar is deliberately
small so that twelve reels made by nine people look like one series.

Segments play back to back. The wipe covers the last half of the outgoing segment's
`transition_seconds` and the first half of the incoming one, so nothing overlaps
and the reel is exactly as long as its segments added together.

### Timing

| Segment      | Default | Content                                                                                                  |
| ------------ | ------- | -------------------------------------------------------------------------------------------------------- |
| Title card   | 5.0 s   | wordmark draw-on, title (word-by-word rise), date, numbered section pills, brand shapes                  |
| Section card | 2.5 s   | full-bleed section colour, `01 / 05` counter, `about` line, `Created by <name>`, progress dots           |
| Clip         | native  | the clip (or its `in`–`out` span) pushed into a rounded frame; lower-third 0.6 s → 5.0 s; progress strip |
| End slate    | 5.0 s   | recap wall of real frames from each clip with creator names, then title, date, and wordmark lockup       |
| Wipe         | 0.6 s   | centred on each cut: the outgoing colour leads in, the incoming colour trails out                        |

When `music` is on, the title, section, and end card lengths round **up** to whole
beats at 120 BPM (0.5 s), so each card's groove starts on its first frame. Clip
lengths never change.

The lower-third never starts inside the incoming wipe and never outlives its clip.
On a clip too short to hold it for 0.8 s it is skipped. The helper is
`lowerThirdWindow` in [`composition/reel.js`](composition/reel.js).

---

## 2. Themes and brand tokens

All colours come from the 2026 Official Workiva Brand Presentation Toolkit and live
in [`brand/tokens.json`](brand/tokens.json). The assembler writes the chosen theme
into the composition as CSS custom properties; no colour is hard-coded in the
template.

| Token         | Light (default)       | Dark                  | Use                                   |
| ------------- | --------------------- | --------------------- | ------------------------------------- |
| `bg`          | Warm Light `#FCF4E8`  | Dark Matter `#232323` | stage behind cards and clips          |
| `surface`     | Paper `#FFFFFF`       | Steel `#333333`       | lower-third panel, pills, recap cards |
| `text`        | Steel `#333333`       | Paper `#FFFFFF`       | headlines and body copy               |
| `muted`       | Storm Cloud `#666666` | Stainless `#B2B2B2`   | secondary copy                        |
| `accent`      | Zesty Neue `#66CC66`  | Zesty Neue `#66CC66`  | rules, progress fill, wordmark stroke |
| `accent_text` | Forest `#104810`      | Zesty Neue `#66CC66`  | date, `Created by`, counters          |
| `frame_bg`    | Steel `#333333`       | Void `#0E0E0E`        | letterbox inside the clip frame       |
| `rule`        | Silver Diva `#EBEBEB` | `#3A3A3A`             | unfilled progress segments            |

Zesty Neue on Warm Light fails contrast for text, so light-theme accent text uses
Forest. Zesty stays on shapes and rules.

**Section colours** rotate through the toolkit's primary colours, each with the
text colour the toolkit pairs with it:

| Section | Fill                          | Text            |
| ------- | ----------------------------- | --------------- |
| 1, 5, … | Link Blue `#0074E8`           | Paper `#FFFFFF` |
| 2, 6, … | Purple Mountain `#8C4CBD`     | Paper `#FFFFFF` |
| 3, 7, … | Presentation Yellow `#FBAD17` | Steel `#333333` |
| 4, 8, … | Zesty Neue `#66CC66`          | Steel `#333333` |

The same colour marks that clip's pill on the title card, its lower-third bar, and
its wipe.

**Type.** The 2026 face is Adelle Sans (Heavy for titles, Regular for body). It is
licensed and has no free download, so the skill ships **Source Sans 3** (SIL OFL,
[`brand/fonts/OFL.txt`](brand/fonts/OFL.txt)) at 400, 600, and 900. Put
`AdelleSans-Regular.woff2` and `AdelleSans-Heavy.woff2` in `brand/fonts/` and the
next render uses them with no code change. Titles are set as typed; the toolkit
writes titles in sentence case, so suggest that in the interview.

**Logo.** [`brand/workiva-wordmark.svg`](brand/workiva-wordmark.svg) and
[`brand/workiva-w.svg`](brand/workiva-w.svg) are the same paths the tpm-utility-apps
dashboard ships. The wordmark is traced with a stroke (`pathLength="1"` plus a dash
offset), then filled. It is never stretched.

**No hand-drawn elements.** The toolkit says not every slide needs one, and a faked
hand-drawn mark would be off brand. Motion comes from colour blocks, rules, pills,
and the logo instead.

---

## 3. Layout geometry (1920×1080)

**Title card.** Copy column at `x=150`, 1080 px wide, vertically centred in
`y=150…930`: wordmark (210 px), a 180 × 10 Zesty rule, the title (fit 104 → 56 px,
≤ 360 px tall), and the date (40 px, 600 weight). Four rounded brand bars bleed off
the right edge. Pills sit along the bottom (`bottom: 88px`), 54 px tall, number
badge in the section colour, label ≤ 30 characters. The label is the clip's `pill`,
or its `about` line when that fits; nothing is cut at render time, because
validation rejects a longer label. Twelve pills at most, then `+N more`.

**Section card.** Full-bleed section colour. Copy column at `x=150`: a 200 px
counter numeral with `/ NN`, the `about` line (fit 76 → 44 px, ≤ 260 px tall),
`Created by <name>` at 38 px, and progress dots.

**Clip.** The recording plays inside a 1728 × 972 frame at `x=96, y=54` with 18 px
corners, scaled to fit (`object-fit: contain`) so nothing is cropped. The
lower-third is a 1180 px panel at `x=140, bottom=96`, with a 12 px section-colour
bar, the `about` line (fit 42 → 30 px, two lines at most), the `NN / NN` counter,
and `Created by <name>`. The progress strip runs along the bottom edge, one segment
per clip.

**End slate.** The recap wall is 1700 × 560 at `y=90`. The assembler picks the
fewest columns whose rows still fit (`wall_layout`), up to twelve cards. Each card
is a real frame from 40% into its clip with the `about` line and the creator. The
lockup below carries the title (fit 72 → 44 px), the date, and the wordmark.

**Text fitting.** Browsers wrap text, so there is no character-count guess. Every
element marked `data-fit` is shrunk from its maximum size in 2 px steps until it
fits its box (`pickSize` in `reel.js`). `hyperframes check` then audits overflow,
overlap, and WCAG contrast before anything renders.

---

## 4. Motion

One paused GSAP timeline, registered at `window.__timelines["reel"]` once fonts have
loaded. Every tween sits at an absolute plan time, so any frame renders from its
timestamp alone.

| Moment       | Motion                                                                                                                                     |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Title        | bars slide in (expo), wordmark traced then filled, rule grows, words rise with a 70 ms stagger, date, pills pop in (back ease), bars drift |
| Section card | numeral rises, `/ NN` slides, `about` words rise, byline, current dot grows                                                                |
| Clip         | frame pushes in from 86% scale; lower-third slides in and out; strip fills linearly across the clip                                        |
| End slate    | recap cards rise with a stagger, title words rise, wordmark traced, final fade to the stage colour                                         |
| Every cut    | two panels sweep left to right: outgoing colour, then incoming colour                                                                      |

The rules HyperFrames enforces are built into the template: reveals are
`fromTo` with opacity in the destination, no CSS transform sits on a tweened node,
videos are never inside a timed wrapper, nothing uses `Math.random`, `Date`, or
`repeat: -1`, and GSAP and fonts load from local files only.

---

## 5. Audio

**Speech.** Each clip's audio (or its trimmed span) gets a two-pass EBU R128
`loudnorm` to `I=-16`, `TP=-1.5`, `LRA=11`, a 200 ms fade in and out, and is
written as a 48 kHz stereo WAV next to the composition. A clip with no audio stream
plays silent with a `warning:` line. A pass 1 that fails degrades to single-pass
dynamic `loudnorm` with a warning.

**Music (optional, off by default).** [`synth.mjs`](synth.mjs) synthesizes the bed
from scratch in Node — no samples, no dependencies — from `cues.json`, which the
assembler writes from the same plan the picture uses.

| Theme | Key     | Sound                                                                 |
| ----- | ------- | --------------------------------------------------------------------- |
| light | F major | round kick, clap, hats, bouncy bass, marimba pluck, soft triangle pad |
| dark  | A minor | 808 kick, clap, hats, sustained bass, saw pad, softer pluck           |

- The groove plays on cards only and restarts on each card's first frame.
- Under clips the drums stop and the pad drops about 18 dB, so narration stays clear.
- UI sounds land on the picture's frames: a whoosh on every wipe, a tick on each
  section counter, a chime as the title wordmark fills, and a thud and chime on the
  end lockup.
- Pads and bass duck under each kick (sidechain), a Schroeder reverb adds space,
  `tanh` soft-clips, and the file is peak-normalized to -1 dBFS.
- The assembler measures the title card's loudness and sets the bed's gain so the
  cards sit at the reel's `-16 LUFS` target. It never boosts above unity.

The finished reel is measured with `ebur128`; a result more than 3 LU from the
target prints a `warning:` line.

---

## 6. Render pipeline

1. **Validate and probe.** Every clip is probed with `ffprobe`; trims are checked
   against the real length.
2. **Prepare assets** in `build/composition/assets/`: the recordings hard-linked
   (copied across filesystems), per-clip speech WAVs, recap stills, GSAP, fonts,
   the template CSS and JS, and `score.wav` when music is on. A recording with a
   frame that claims to last more than 2 s past the next frame has its played span
   re-encoded at 30 fps instead of being linked, so its picture can't freeze while
   the audio plays on.
3. **Write `index.html`** from
   [`composition/index.template.html`](composition/index.template.html). The root
   `data-duration` is written in, because HyperFrames reads it before any script runs.
4. **`hyperframes check`** runs lint, runtime, layout, motion, and contrast. Any
   error stops the render with the findings listed (exit 4). Warnings go to the log.
5. **`--snapshots`** captures the review frames.
6. **`hyperframes render`**: draft uses JPEG frame extraction and draft encode;
   delivery uses PNG extraction (crisp UI text) at delivery quality.
7. **Poster frame** (delivery only). A settled title frame is snapshotted and baked
   in as frame 0, so Slack and Drive thumbnails aren't a blank stage.
8. **Verify.** Duration within 0.25 s of the plan, an audio stream when one is
   expected, and integrated loudness.

HyperFrames runs through `npx -y hyperframes@<pinned version>` — no global install.
The pin is `HYPERFRAMES_VERSION` in `assemble.py`.

---

## 7. Manifest field reference

| Field                       | Type   | Default              | Notes                                                                           |
| --------------------------- | ------ | -------------------- | ------------------------------------------------------------------------------- |
| `schema_version`            | int    | `2`                  | `1` (the FFmpeg-era reel) still loads and renders as a light, music-off reel    |
| `title`                     | string | —                    | required, ≤ 120 characters                                                      |
| `date`                      | string | —                    | required, `YYYY-MM-DD`; shown as `September 10, 2026`                           |
| `theme`                     | string | `"light"`            | `light` or `dark`                                                               |
| `music`                     | bool   | `false`              | synthesized bed; see §5                                                         |
| `title_card`                | bool   | `true`               | always `true`; the field is accepted but `false` is ignored                     |
| `section_cards`             | bool   | `true`               | colour cards between clips                                                      |
| `lower_thirds`              | bool   | `true`               | sliding callout on each clip                                                    |
| `slug`                      | string | derived from `title` | always `slugify`'d (lowercase letters, digits, hyphens; max 64)                 |
| `clips[].file`              | string | —                    | path inside the manifest directory; `.mp4` `.mov` `.m4v` `.webm` `.mkv`         |
| `clips[].created_by`        | string | —                    | required, ≤ 80 characters                                                       |
| `clips[].about`             | string | —                    | required, ≤ 240 characters                                                      |
| `clips[].pill`              | string | the `about` line     | title-card pill label, ≤ 30 characters; required when `about` is over 30        |
| `clips[].in`                | float  | start of file        | seconds into the recording to start playing                                     |
| `clips[].out`               | float  | end of file          | seconds into the recording to stop; must be after `in` and within the recording |
| `timing.title_seconds`      | float  | `5.0`                | title card                                                                      |
| `timing.section_seconds`    | float  | `2.5`                | section card                                                                    |
| `timing.lower_third_in`     | float  | `0.6`                | seconds into the clip the callout arrives                                       |
| `timing.lower_third_out`    | float  | `5.0`                | seconds into the clip the callout has left                                      |
| `timing.lower_third_fade`   | float  | `0.3`                | kept for schema 1 compatibility; must fit twice inside the callout window       |
| `timing.transition_seconds` | float  | `0.6`                | wipe length; must be shorter than the shortest segment                          |
| `timing.end_slate_seconds`  | float  | `5.0`                | end slate                                                                       |
| `audio.target_i`            | float  | `-16.0`              | integrated loudness, LUFS                                                       |
| `audio.target_tp`           | float  | `-1.5`               | true peak ceiling, dBTP                                                         |
| `audio.target_lra`          | float  | `11.0`               | loudness range                                                                  |
| `audio.fade_seconds`        | float  | `0.2`                | speech fade in and out                                                          |

Omitted keys take these defaults in memory. A schema 1 manifest keeps the v1 card
lengths (title 4.0, section 2.2, lower-third 0.3–3.5, wipe 0.4, end slate 2.0)
unless it sets `timing` itself. At most 12 clips. A clip must be long enough for
the lower third when that callout is on.

---

## 8. Troubleshooting

Every `--install` fix below runs only after the user approves the plan printed by
`--install --dry-run`.

| Symptom                                          | Cause                                           | Fix                                                                           |
| ------------------------------------------------ | ----------------------------------------------- | ----------------------------------------------------------------------------- |
| Exit 2, "Node.js is missing" / "too old"         | no Node 22+                                     | `--install`                                                                   |
| Exit 2, "FFmpeg is missing"                      | no `ffmpeg` / `ffprobe`                         | `--install` (any FFmpeg build works; `drawtext` is no longer needed)          |
| Exit 2, "HyperFrames could not be started", E401 | npm can't log in to the configured registry     | refresh the login, or add `--npm-registry https://registry.npmjs.org`         |
| Exit 2, doctor `Chrome: FAIL`                    | HyperFrames' headless Chrome not downloaded yet | `--install` (runs `hyperframes browser ensure`)                               |
| `--install` stops with "needs sudo"              | Linux package install                           | the user runs the printed command, then `--check`                             |
| Exit 3, `created_by is required`                 | the interview skipped attribution               | ask; do not invent a name                                                     |
| Exit 3, `out … is past the end of the recording` | trim beyond the clip                            | ask for the right time                                                        |
| Exit 3, `too long for its title-card pill`       | `about` over 30 characters and no `pill`        | ask for a `pill` label of 30 characters or fewer; do not cut one yourself     |
| Exit 3, `already exists`                         | a finished reel is in the output folder         | `--force`, or a different `--output-dir` / `--output-name`                    |
| Exit 4, `hyperframes check found … error(s)`     | text overlaps, overflows, or fails contrast     | the findings name the element; usually an over-long `about` line — shorten it |
| Exit 4 on `render.mp4`                           | the render itself failed                        | `build-log.txt` holds the command; re-run with `--keep-intermediates -v`      |
| Lower-third missing on a clip                    | clip too short to hold it for 0.8 s             | expected                                                                      |
| Letterbox bars on a clip                         | source is not 16:9                              | expected; the reel fits the whole picture rather than cropping                |
| `warning: reel loudness is …`                    | very quiet or very loud source audio            | check the clip; the reel still renders                                        |
| `warning: clip N: the frame at … re-timed …`     | the recorder stamped one frame with a pause     | none; the assembler re-encoded that clip so picture and audio stay together   |
| `warning: clip N: could not check frame timing`  | `ffprobe` could not list the clip's frames      | the clip was used as is; watch it, and re-export the recording if it freezes  |

To inspect the generated composition, run with `--keep-intermediates`, then open
`build/composition/` with `npx hyperframes preview` or read `build-log.txt`.
