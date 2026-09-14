# Highlights reel edit grammar and reference

Supporting material for [`../SKILL.md`](../SKILL.md). Human context and failure
modes live in [`../process-reference.md`](../process-reference.md).

---

## 1. Edit grammar

Every reel is the same shape:

```
title card → (section card? → clip) × n → end slate
```

The title card always renders. `section_cards: false` drops the interstitial cards
between clips. `lower_thirds: false` leaves each clip without a burned-in callout.
The end slate always renders. Adjacent segments still dip to black. There are no
wipes, no kinetic type, no emoji, and no music bed. The grammar is deliberately
small so that twelve reels made by nine people look like one series.

### Timing

| Segment      | Duration | Content                                                            |
| ------------ | -------- | ------------------------------------------------------------------ |
| Title card   | 4.0 s    | reel title (≤ 3 wrapped lines) + date + section pills              |
| Section card | 2.2 s    | X / Y counter + clip `about` (≤ 3 lines) + `Created by <name>`     |
| Clip         | native   | the whole clip; callout visible 0.3 s → 3.5 s (with X / Y counter) |
| End slate    | 2.0 s    | reel title + date                                                  |
| Transition   | 0.4 s    | `xfade=transition=fadeblack` + `acrossfade`                        |

Total duration = `sum(segment durations) − 0.4 × (segment count − 1)`.

The k-th transition sits at `sum(d[0..k-1]) − k × 0.4`. For segments of 4.0 / 2.2 /
6.0 s that is 3.6 s and 5.4 s, and a total of 11.4 s.

Timing is overridable per project through the `timing` block in `manifest.json`.
`transition_seconds` must be shorter than the shortest segment it has to fade
across — the cards _and_ the clips. With the default cards that caps it at the 2.0 s
end slate, but a 1.2 s clip caps it at 1.2 s. The check runs once the clips have been
probed, so `--validate-only` reports it whenever FFmpeg is available.

---

## 2. Brand tokens

Sourced from the Workiva design tokens that `tpm-visualize` uses.

| Token      | Hex       | FFmpeg     | Use in the reel                                   |
| ---------- | --------- | ---------- | ------------------------------------------------- |
| Steel      | `#333333` | `0x333333` | card backgrounds, pillarbox padding, callout band |
| Zesty Neue | `#66CC66` | `0x66CC66` | accent rules, attribution text, date subtitle     |
| Paper      | `#FFFFFF` | `0xFFFFFF` | headline text                                     |

No other colours, no gradients. A clip that is not 16:9 is pillarboxed or
letterboxed in Steel rather than cropped or stretched.

---

## 3. Layout geometry (1920×1080)

**Title card.** Steel field. An 8 × 320 Zesty rule at `x=160, y=380`. Title in bold
84 px Paper at `x=210`, vertically centred with `y=(h-text_h)/2-40` and
`line_spacing=18`. Date in regular 36 px Zesty at `x=210, y=760`.

**Title card pills.** Numbered section pills along the bottom of the title card at
`y=870`, starting at `x=120`. Each pill is 38 px tall with a Steel-lighter
background (`0x4A4A4A`) and a 1 px border (`0x666666`), rendered as filled
`drawbox` rectangles. The number is bold 22 px Zesty (e.g. `01`), the description
is regular 22 px Paper, both at pill-relative `y` centred vertically. Pill width
is computed from the text: `padding_left(12) + number_width + gap(8) +
desc_width + padding_right(12)`. Description text is capped at 25 characters
and truncated with `…` if longer. Pills wrap to a second row if the total width
exceeds 1680 px. Row gap is 10 px.

**Section card.** Steel field. An 8 × 140 Zesty rule at `x=160, y=470`. The counter
is bold 28 px Zesty at `x=210, y=370` in `NN / NN` format (e.g. `01 / 05`).
The `about` text is bold 56 px Paper at `x=210`, `y=(h-text_h)/2-30`,
`line_spacing=14`. `Created by <name>` in regular 32 px Zesty at `x=210, y=780`.

**Lower-third callout.** A 1300 px wide Steel band at 86% alpha with a 6 px Zesty
rule down its left edge, composited at `x=110`. The counter is regular 20 px
Zesty at the top-right of the band (`x=band_width-80, y=LT_PAD_TOP`) in
`NN / NN` format. The `about` text is bold 48 px Paper at band-relative
`x=40, y=34` (≤ 2 lines); `Created by <name>` is regular 32 px Zesty below it.

The band is anchored by its **bottom** edge at `y=950` and grows upward with the
line count, so a two-line callout can never push the attribution out of the box:

| About lines | Band height | Overlay `y` | Byline `y` |
| ----------- | ----------- | ----------- | ---------- |
| 1           | 160         | 790         | 100        |
| 2           | 224         | 726         | 164        |

One line reproduces the approved 160 px band at `y=790` exactly.

The band fades in over 0.25 s starting at 0.3 s and out over 0.25 s starting at
3.25 s. A `trim` / `atrim` pair after the overlay clamps the segment to the clip's
own duration, so the 3.5 s band cannot extend a 2 s clip.

**End slate.** Steel field, title in bold 56 px Paper and date in regular 32 px
Zesty, both horizontally centred, separated by a centred 300 × 8 Zesty rule.

---

## 4. Text wrapping

`drawtext` does not wrap. Wrapping happens in Python against an average-advance
model of `0.52 × font_size` pixels per character, which is deliberately generous
for a proportional sans so the estimate cannot overflow the canvas. Text longer
than the line budget is truncated with a trailing `…`.

| Where        | Font size | Width budget | Max lines |
| ------------ | --------- | ------------ | --------- |
| Title card   | 84 px     | 1480 px      | 3         |
| Section card | 56 px     | 1480 px      | 3         |
| Lower-third  | 48 px     | 1180 px      | 2         |
| End slate    | 56 px     | 1480 px      | 2         |

Vertical centring is delegated to `drawtext`'s own `text_h` expression, so the
estimate only ever affects where lines break, never where the block sits.

---

## 5. Audio

Two-pass EBU R128 `loudnorm` targeting `I=-16`, `TP=-1.5`, `LRA=11`.

Pass 1 runs `loudnorm=…:print_format=json -f null -` and the measurements are
parsed out of the stderr tail. Pass 2 folds them back in with `linear=true`,
followed by `aresample=48000` — required, because `loudnorm` emits 192 kHz
internally — then `aformat=channel_layouts=stereo` to upmix mono, and a 200 ms
`afade` in and out.

A clip with no audio stream gets `anullsrc` silence and skips loudness entirely.
A pass 1 that fails or returns unparseable JSON degrades to a single dynamic
`loudnorm` pass with a warning in the build log.

Cards and slates carry `anullsrc` silence at 48 kHz stereo so the `acrossfade`
chain stays the same length as the `xfade` chain and A/V never drifts.

---

## 6. Render pipeline

Two stages, because `xfade` requires both of its inputs to share resolution, pixel
format, and frame rate.

**Stage 1 — uniform intermediates.** Every segment, synthetic card or user clip of
unknown origin, is re-encoded to 1920×1080 / 30 fps / `yuv420p` H.264 with AAC
stereo at 48 kHz. Clips are scaled with
`force_original_aspect_ratio=decrease` and padded to Steel, then `setsar=1`.

**Stage 2 — stitch.** Segments are joined **pairwise**: each invocation takes
the growing reel and the next intermediate, runs one `xfade` + `acrossfade`,
and writes `join_NN.mp4` (or `highlights.mp4` on the last step). The last
encode is CRF 20, `preset medium`, with `-movflags +faststart`.

A single filter graph that chains every `xfade` looks cheaper, but on FFmpeg 9
it ends the video track at the longest _input file_ while audio continues —
black picture, remaining speech. Pairwise joins do not have that ceiling.
ReplayKit clips also get `tpad=stop_mode=clone` so a shorter video stream
cannot under-run the audio track.

---

## 7. Path and escaping safety

Two rules remove filter-graph escaping as a category of bug:

1. **Every string reaches `drawtext` through `textfile=` with `expansion=none`.**
   Inline `text=` would need escaping for colons, commas, apostrophes, backslashes,
   and percent signs. `textfile=` alone is not sufficient — `drawtext` still runs
   strftime and `%{…}` expansion over the file's contents, so a title like
   `100% done` aborts the render with `Stray %` unless expansion is disabled.

2. **Every FFmpeg process runs with `cwd` set to the build directory and every
   in-graph file reference is a bare relative filename.** Fonts are copied in as
   `font-bold.ttf` and `font-regular.ttf`, so a path like
   `/System/Library/Fonts/Supplemental/Arial Bold.ttf` — which contains a space —
   never reaches the filter parser.

The unit tests assert that no generated graph contains a filesystem path.

---

## 8. Manifest field reference

| Field                       | Type   | Default              | Notes                                                                                                                |
| --------------------------- | ------ | -------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `schema_version`            | int    | `1`                  | reserved for future per-clip trimming                                                                                |
| `title`                     | string | —                    | required, ≤ 120 characters                                                                                           |
| `date`                      | string | —                    | required, `YYYY-MM-DD`                                                                                               |
| `title_card`                | bool   | `true`               | opening title slide. Always `true`; the field is accepted but `false` is ignored                                     |
| `section_cards`             | bool   | `true`               | interstitial section slides between clips. `false` skips them                                                        |
| `lower_thirds`              | bool   | `true`               | burned-in callout on each clip. `false` leaves the picture clean                                                     |
| `slug`                      | string | derived from `title` | always `slugify`'d (lowercase letters, digits, hyphens; max 64). Path segments like `../` cannot escape `~/Desktop`. |
| `clips[].file`              | string | —                    | absolute path; `.mp4` `.mov` `.m4v` `.webm` `.mkv`                                                                   |
| `clips[].created_by`        | string | —                    | required, ≤ 80 characters                                                                                            |
| `clips[].about`             | string | —                    | required, ≤ 240 characters                                                                                           |
| `timing.title_seconds`      | float  | `4.0`                | title card duration                                                                                                  |
| `timing.section_seconds`    | float  | `2.2`                | section card duration                                                                                                |
| `timing.lower_third_in`     | float  | `0.3`                | callout fade-in start                                                                                                |
| `timing.lower_third_out`    | float  | `3.5`                | callout fully gone by here                                                                                           |
| `timing.lower_third_fade`   | float  | `0.25`               | callout fade length                                                                                                  |
| `timing.transition_seconds` | float  | `0.4`                | crossfade length                                                                                                     |
| `timing.end_slate_seconds`  | float  | `2.0`                | end slate duration                                                                                                   |
| `audio.target_i`            | float  | `-16.0`              | integrated loudness, LUFS                                                                                            |
| `audio.target_tp`           | float  | `-1.5`               | true peak ceiling, dBTP                                                                                              |
| `audio.target_lra`          | float  | `11.0`               | loudness range                                                                                                       |
| `audio.fade_seconds`        | float  | `0.2`                | speech fade in and out                                                                                               |

Omitted `timing` and `audio` keys take the documented defaults in memory. The
assembler does not rewrite `manifest.json`.

---

## 9. FFmpeg capability matrix

The reel needs `drawtext`, which needs a build linked against libfreetype. Also
required, and present in every build below: `drawbox`, `overlay`, `fade`, `afade`,
`xfade`, `acrossfade`, `loudnorm`, `libx264`, `aac`.

| Platform        | Package                              | `drawtext`?                                              |
| --------------- | ------------------------------------ | -------------------------------------------------------- |
| macOS           | `brew install ffmpeg`                | **No** — homebrew-core dropped the `freetype` dependency |
| macOS           | `brew install ffmpeg-full`           | Yes — keg-only at `/opt/homebrew/opt/ffmpeg-full/bin/`   |
| Debian / Ubuntu | `apt-get install ffmpeg`             | Yes                                                      |
| Fedora / RHEL   | `dnf install ffmpeg`                 | Yes                                                      |
| Windows         | `winget install --id Gyan.FFmpeg -e` | Yes                                                      |

Binaries are resolved in this order, and the first one that actually reports
`drawtext` wins: `--ffmpeg` → `TPM_HIGHLIGHTS_FFMPEG` →
`/opt/homebrew/opt/ffmpeg-full/bin/ffmpeg` →
`/usr/local/opt/ffmpeg-full/bin/ffmpeg` → `PATH`. `ffprobe` is taken from the same
directory as the selected `ffmpeg`.

Selecting by capability rather than by `PATH` order is what makes
`brew install ffmpeg-full` sufficient on its own: the keg is not linked onto
`PATH`, so on a machine with both formulas the `PATH` binary is the useless one.

---

## 10. Troubleshooting

| Symptom                                                    | Cause                                   | Fix                                                                                             |
| ---------------------------------------------------------- | --------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Exit 2, "cannot render text"                               | FFmpeg built without libfreetype        | `brew install ffmpeg-full` (macOS); the assembler finds the keg automatically                   |
| Exit 2, "no usable FFmpeg was found"                       | nothing on `PATH` or in the keg         | install per the table above                                                                     |
| Exit 2, "no usable font"                                   | no candidate face on this machine       | `--font-bold` / `--font-regular`, or `TPM_HIGHLIGHTS_FONT_BOLD` / `TPM_HIGHLIGHTS_FONT_REGULAR` |
| Exit 3, `created_by is required`                           | the interview skipped attribution       | ask; do not invent a name                                                                       |
| Exit 3, `duration 0.4s is too short`                       | clip under 1.0 s                        | drop it or re-record                                                                            |
| Exit 3, `already exists`                                   | a finished reel is in the output folder | `--force`, or a different `--output-dir` / `--output-name`                                      |
| Exit 4 on `seg_NN.mp4`                                     | one segment failed to encode            | `build-log.txt` holds the exact command (written on failure); re-run it from `build/`           |
| Callout text truncated with `…`                            | `about` longer than two wrapped lines   | shorten it to eight to twelve words                                                             |
| Audio jumps between clips                                  | pass 1 fell back to single-pass         | check the `warning:` line on stdout; usually a very short or near-silent track                  |
| Black picture, audio keeps going after the first long clip | chained `xfade` in one graph (FFmpeg 9) | pairwise stitch; rebuild with `--force`                                                         |
| Black bars on a clip                                       | source is not 16:9                      | expected; the reel pillarboxes in Steel rather than cropping                                    |

Reproduce any failing step by hand:

```bash
cd ~/Desktop/Highlights-<slug>-<date>/build
# paste the command from build-log.txt
```

Run with `--keep-intermediates` first so `build/` survives the run.
