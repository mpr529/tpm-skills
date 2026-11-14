# tpm-highlights-video — process reference

> For the agent skill (interview, steps, exit codes, and quality rules), see [SKILL.md](SKILL.md). It runs in Claude Code and Cursor.

**Version:** 2.3.3

## Overview

`tpm-highlights-video` turns a pile of local screen recordings into one
Workiva-branded motion reel. The agent interviews you for a reel title, a date, a
theme, and — for every clip — who made it and what it shows. It writes those answers
to `manifest.json`, then hands off to `scripts/assemble.py`.

The assembler probes the clips, prepares their audio, writes a HyperFrames
composition (HTML, CSS, and GSAP — every frame is drawn in code), optionally
synthesizes a music bed in Node (`scripts/synth.mjs`), checks the composition, and
renders `highlights.mp4`. It uses the 2026 Workiva brand toolkit's colours, the
Workiva wordmark, and a free stand-in for the brand typeface.

The split matters. Conversation belongs to the agent; determinism belongs to the
script. `manifest.json` is the contract between them, which is what makes "rebuild
from an existing manifest" an ordinary task rather than a special case. If the
assembler cannot do something, that is a change to `scripts/assemble.py`, the
composition template, or `scripts/synth.mjs` — and their tests — not a hand-built
command (see [SKILL.md — Quality rules](SKILL.md#quality-rules)).

## When to use it

Good fits:

- A demo day, sprint review, or QBR where five people each recorded a two-minute walkthrough
- A release highlights reel that needs consistent titling and attribution
- Any time you would otherwise open a video editor to do the same handful of operations by hand

Poor fits:

- Clips that need captions, cuts inside a clip, or a real edit decision list (v2 can trim a start and an end, nothing more)
- Vertical 9:16 social cuts — the reel is always full-screen 1920×1080
- Footage that lives in Google Drive or behind a URL — download it locally first

Trigger phrases are in the `description` in [SKILL.md](SKILL.md); in Cursor or
Claude Code, `/tpm-highlights-video` runs it directly.

## Prerequisites

The reel needs three things. `scripts/assemble.py --check` reports them, and
`--install` installs whatever is missing once you approve the plan. The approval
steps, and what the agent does on an npm login error, are in
[SKILL.md — Step 1](SKILL.md#step-1--set-up-the-toolchain-install-only-what-is-missing).

| Tool                       | Why                                            | Installed by `--install`                                                       |
| -------------------------- | ---------------------------------------------- | ------------------------------------------------------------------------------ |
| Node.js 22+                | runs HyperFrames and the music synth           | `brew install node` (macOS), `winget` (Windows); Linux needs sudo, see below   |
| FFmpeg + ffprobe           | probes clips, prepares audio, bakes the poster | `brew install ffmpeg` (macOS), `winget` (Windows); Linux needs sudo            |
| HyperFrames and its Chrome | renders the composition                        | fetched by `npx -y hyperframes@<pin>`; `hyperframes browser ensure` for Chrome |

Any FFmpeg build works now. The FFmpeg-era skill needed `ffmpeg-full` for `drawtext`;
v2 draws text in the browser, so plain `brew install ffmpeg` is fine.

The installer never uses `sudo`. On Linux, where FFmpeg and Node come from `apt` or
`dnf`, it stops and prints the command for you to run. Whisper, Kokoro, MusicGen,
and Remotion are never installed; the reel doesn't use them.

**npm registry.** HyperFrames is fetched through `npx`, which uses your configured
npm registry. `--npm-registry https://registry.npmjs.org` points the assembler's
`npx` calls at the public registry for one run and never edits your npm config.

## The interview

The questions, their order, and the rules for each answer are in
[SKILL.md — Step 2](SKILL.md#step-2--interview). The agent will not move past a
clip until it has a named creator and a concrete `about` line.

That insistence is the point of the skill. Attribution is the thing everyone
forgets and nobody can reconstruct three weeks later, and "what is this about" is
what becomes the section card, the lower-third, the title-card pill, and the recap
wall. A reel without them is a pile of clips with a nice font.

| Question               | Weak answer       | Strong answer                                      |
| ---------------------- | ----------------- | -------------------------------------------------- |
| Who created this clip? | "the team"        | "Dana Reyes"                                       |
| What is it about?      | "the new feature" | "New tenant onboarding flow, first-run experience" |

Text shrinks to fit its box, but short lines read better in motion.

The title-card pills are the exception: each holds 30 characters and does not
shrink. Earlier versions cut a long `about` line down on a word boundary, which
produced pills like "Data Transformation — Row". Now the agent asks you for a short
`pill` label instead.

## Draft, review, final

The agent renders a quick **draft** with one still per key moment, reviews the
stills, fixes what it can in the manifest, and only then renders the **delivery**
version. The steps are in
[SKILL.md — Step 5](SKILL.md#step-5--render-a-draft-and-review-it) and
[Step 6](SKILL.md#step-6--render-the-final-reel). Delivery extracts video frames as
PNG so small UI text stays sharp, and bakes a finished title frame in as frame 0 so
Slack and Drive thumbnails aren't blank.

## Manifest

`manifest.json` sits next to the clips (or wherever the agent is told to put it)
and is the input to every rebuild. The assembler never copies, rewrites, or deletes
it. An example is in [SKILL.md — Step 3](SKILL.md#step-3--write-the-manifest); every
field, its default, and its limits are in
[`references/highlights_edit.md` §7](references/highlights_edit.md#7-manifest-field-reference).

Validation reports **every** problem together, so you re-interview once instead of
discovering defects one render at a time.

## What you get

- **Title card.** The Workiva wordmark traces itself and fills, the title rises in
  word by word, the date follows, and a numbered pill for each clip pops in along
  the bottom. Four rounded bars in the brand primaries slide in from the right.
- **Section cards.** A full-bleed brand colour per clip (Link Blue, Purple Mountain,
  Presentation Yellow, Zesty Neue, repeating), a big `01 / 05` counter, the `about`
  line, and `Created by <name>`.
- **Clips.** Each recording pushes into a rounded frame on the stage. A lower-third
  in the clip's colour slides in with the `about` line, the counter, and the
  creator, then slides out. A progress strip along the bottom shows how far through
  the reel you are.
- **Cuts.** Every cut is hidden under a two-panel wipe in the outgoing and incoming
  colours.
- **End slate.** A recap wall of a real frame from each clip with its creator,
  then the title, the date, and the wordmark.
- **Music (optional).** A bed synthesized from scratch for this reel, locked to the
  cards, with UI sounds on the wipes, counters, and logo. It ducks about 18 dB under
  every clip.

Timing, geometry, and brand tokens: [`references/highlights_edit.md`](references/highlights_edit.md).

## Project folder

```
<output-dir>/
├── highlights.mp4     # the deliverable
├── snapshots/         # review stills, only with --snapshots
└── build/             # composition and intermediates; removed unless it already existed or --keep-intermediates
```

`manifest.json` stays where the agent wrote it (next to the clips) so Task 2 can
rebuild from it. `build-log.txt` is written on a failed render, and on a successful
render only with `--keep-intermediates`. Warnings (silent clip, loudness fallback,
`hyperframes check` warnings) print to stdout as `warning:` lines.

## Quality standards

The agent's rules are in [SKILL.md — Quality rules](SKILL.md#quality-rules). Each of
these is pass/fail on the rendered file:

- `highlights.mp4` is 1920×1080, 30 fps, H.264, with an AAC stereo track
- Duration equals the sum of the segment lengths (title + sections + clips + end) within ±0.25 s
- When `section_cards` is on (the default), every clip is preceded by a section card naming its creator. With lower-thirds on, the same attribution appears on the clip and leaves before the clip ends
- `hyperframes check` reports no errors (lint, runtime, layout, motion, WCAG contrast)
- The reel's integrated loudness is within 3 LU of the −16 LUFS target
- Every colour on the cards comes from `references/brand/tokens.json`
- A successful run without `--keep-intermediates` leaves the video (and snapshots, if asked for) in the output folder; the source `manifest.json` is untouched

## Common failure modes

Exit codes and what the agent does for each are in
[SKILL.md — Exit codes](SKILL.md#exit-codes). Every `--install` fix below runs only
after you approve the plan printed by `--install --dry-run`.

| Symptom                                                | Cause                                                                                           | Fix                                                                          |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Exit 2, "Node.js is missing" / "too old"               | no Node 22+                                                                                     | `--install`                                                                  |
| Exit 2, "FFmpeg is missing"                            | no `ffmpeg` / `ffprobe`                                                                         | `--install` (any FFmpeg build works; `drawtext` is no longer needed)         |
| Exit 2, "HyperFrames could not be started", E401       | a corporate npm registry rejected an expired login                                              | refresh the login, or add `--npm-registry https://registry.npmjs.org`        |
| Exit 2, doctor `Chrome: FAIL`                          | HyperFrames' headless Chrome not downloaded yet                                                 | `--install` (runs `hyperframes browser ensure`)                              |
| `--install` stops with "needs sudo"                    | Linux package install                                                                           | run the printed command yourself, then `--check`                             |
| Exit 3, `created_by is required (who made this clip?)` | the interview skipped attribution; the cards and the callout have nothing to say without it     | re-interview; never invent a name                                            |
| Exit 3, `out … is past the end of the recording`       | `in` or `out` past the end of the file, or a trimmed span under one second                      | ask for the right time                                                       |
| Exit 3, `too long for its title-card pill`             | `about` over 30 characters and no `pill`; manifests written before 2.2.0 hit this               | ask for a `pill` label of 30 characters or fewer; do not cut one             |
| Exit 3, `already exists`                               | a finished reel is in the output folder (a leftover `build/` or `manifest.json` does not block) | `--force`, or a different `--output-dir` / `--output-name`                   |
| Exit 4, `hyperframes check found … error(s)`           | text overlaps, overflows, or fails contrast; usually an unusually long `about` line or title    | the findings name the element; shorten the text and re-run                   |
| Exit 4 on `render.mp4`                                 | the render itself failed                                                                        | `build-log.txt` holds the command; re-run with `--keep-intermediates -v`     |
| `warning:` that a clip has no audio                    | the recording has no audio track                                                                | none; that clip plays silent                                                 |
| `warning:` about loudness on one clip                  | two-pass `loudnorm` failed on that clip                                                         | none; it fell back to a single dynamic pass                                  |
| `warning: reel loudness is …`                          | very quiet or very loud source audio                                                            | check the clip; the reel still renders                                       |
| `warning: clip N: the frame at … re-timed …`           | the recorder stamped one frame with a pause                                                     | none; the assembler re-encoded that clip so picture and audio stay together  |
| `warning: clip N: could not check frame timing`        | `ffprobe` could not list the clip's frames                                                      | the clip was used as is; watch it, and re-export the recording if it freezes |
| Lower-third missing on a clip                          | clip too short to hold it for 0.8 s                                                             | expected                                                                     |
| Letterbox bars on a clip                               | source is not 16:9                                                                              | expected; the reel fits the whole picture rather than cropping               |

**Text with punctuation is safe.** Titles like `Q3: 100% done, Sam's <take> & more`
render as typed. All text is HTML-escaped into the composition, and the plan data
is written so nothing in it can close the script tag.

To inspect the generated composition, run with `--keep-intermediates`, then open
`build/composition/` with `npx hyperframes preview` or read `build-log.txt`.

## Testing

```bash
python3 -m unittest discover -s skills/tpm-highlights-video/test -p 'test_*.py' -v
node --test skills/tpm-highlights-video/test/*.test.js
```

Unit tests need no FFmpeg, Node packages, or network. The end-to-end test renders
two synthetic clips through HyperFrames and runs only when
`TPM_HIGHLIGHTS_E2E=1` is set (it downloads HyperFrames through `npx`; set
`TPM_HIGHLIGHTS_NPM_REGISTRY` to pick the registry).

## Related skills

- [`tpm-release-announcements`](../tpm-release-announcements/SKILL.md) — the internal Slack "Coming Soon" or "Release Announcement" message for a change a reel demos.

## Changelog

| Version | Date       | Author                | Changes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------- | ---------- | --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2.3.3   | 2026-11-14 | TPM Skills Repository | Removes narrating comments from scripts and code blocks; the assembler no longer type-checks the ignored `title_card` field.                                                                                                                                                                                                                                                                                                                                                                                                            |
| 2.3.2   | 2026-11-10 | TPM Skills Repository | Vendor gsap 3.15.1 and @fontsource/source-sans-3 5.3.1.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 2.3.1   | 2026-11-06 | TPM Skills Repository | Fixed the assembler failing when HyperFrames printed a status line (for example a notice about an HEVC recording) before its JSON check report. It now finds the report in the output, skipping any leading lines, and says so plainly when no report was printed.                                                                                                                                                                                                                                                                      |
| 2.3.0   | 2026-10-29 | TPM Skills Repository | The assembler and synth now run from scripts/, flags move to references/assemble_cli.md, exit codes and troubleshooting each live in one place, clip paths must sit inside the manifest folder, and Related skills links tpm-release-announcements.                                                                                                                                                                                                                                                                                     |
| 2.2.3   | 2026-10-21 | TPM Skills Repository | Dropped the Related Skills section; its only entry, tpm-visualize, was removed from the library.                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| 2.2.2   | 2026-10-15 | TPM Skills Repository | Vendor gsap 3.15.0 and @fontsource/source-sans-3 5.3.1.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 2.2.1   | 2026-10-09 | TPM Skills Repository | Fixed the picture freezing while the audio played on. Some screen recordings stamp one frame with a long pause as its duration (one real clip claimed 13.4 s) while the next frame arrives on time; HyperFrames held that frame. The assembler now checks every clip's frame timing with `ffprobe`. A clip with a frame that overruns the next by more than 2 s anywhere in its played span has just that span re-encoded at 30 fps, with a warning. Healthy clips are still hard-linked. A failed check warns and uses the clip as is. |
| 2.2.0   | 2026-10-08 | TPM Skills Repository | Title-card pills no longer cut `about` lines off mid-phrase. New optional per-clip `pill` label (≤ 30 characters); the interview asks for one whenever an `about` line is over 30 characters and reads every label back before writing the manifest. Validation rejects a long `about` with no `pill`, and a `pill` over 30 characters. `--validate-only` lists what each pill will say.                                                                                                                                                |
| 2.1.1   | 2026-10-06 | TPM Skills Repository | Description rewritten in third person so it reads correctly where hosts list skills. Long reference files open with a contents list so a partial read still shows every section.                                                                                                                                                                                                                                                                                                                                                        |
| 2.1.0   | 2026-09-29 | TPM Skills Repository | The agent shows what is missing and the `--install --dry-run` plan (including that `winget` accepts package and source agreements for you) and installs only after an explicit yes; new `--install --dry-run` prints the install plan without running it; GSAP bundle now pinned in the vendor manifest; triggers made specific to Workiva highlights reels                                                                                                                                                                             |
| 2.0.0   | 2026-09-27 | TPM Skills Repository | Rebuilt on HyperFrames + GSAP: animated title with Workiva wordmark, colour section cards, sliding lower-thirds, brand-colour wipes, recap wall, poster frame; 2026 toolkit colours in light and dark themes; Source Sans 3 as the Adelle Sans stand-in; optional music bed synthesized in Node; per-clip `in` / `out` trims; draft render with review snapshots; `--install` installs only what is missing and never sudo; schema 1 manifests still load and keep the v1 card lengths when `timing` is omitted                         |
| 1.1.0   | 2026-09-11 | TPM Skills Repository | Title card always renders with numbered section pills; section cards and lower-thirds carry an X / Y counter; section cards now independently optional (`section_cards`); ask for output location and filename (`--output-name`); output is a single video file only; source `manifest.json` is kept; warnings print to stdout                                                                                                                                                                                                          |
| 1.0.1   | 2026-09-11 | TPM Skills Repository | Offer `--install` (`ffmpeg-full` on macOS) when FFmpeg is missing; `--list-clips` for a folder of recordings; `title_card` / `lower_thirds` so chrome can be one, both, or neither                                                                                                                                                                                                                                                                                                                                                      |
| 1.0.0   | 2026-09-10 | TPM Skills Repository | Initial release: interview, manifest schema, capability-gated FFmpeg preflight, branded cards and callouts, two-pass loudness normalization, dip-to-black stitching                                                                                                                                                                                                                                                                                                                                                                     |
