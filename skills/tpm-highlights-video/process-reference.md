# SKILL: TPM Highlights Video

> **Format:** TPM Process Reference (prompt-template / wiki variant)
> For the Claude Code / Cursor / Claude Desktop agent skill version, see `SKILL.md`

**Version:** 2.2.3

## Overview

`tpm-highlights-video` turns a pile of local screen recordings into one
Workiva-branded motion reel. The agent interviews you for a reel title, a date, a
theme, and — for every clip — who made it and what it shows. It writes those answers
to `manifest.json`, then hands off to `references/assemble.py`.

The assembler probes the clips, prepares their audio, writes a HyperFrames
composition (HTML, CSS, and GSAP — every frame is drawn in code), optionally
synthesizes a music bed in Node, checks the composition, and renders
`highlights.mp4`. It uses the 2026 Workiva brand toolkit's colours, the Workiva
wordmark, and a free stand-in for the brand typeface.

The split matters. Conversation belongs to the agent; determinism belongs to the
script. `manifest.json` is the contract between them, which is what makes "rebuild
from an existing manifest" an ordinary task rather than a special case.

## When to Use It

Good fits:

- A demo day, sprint review, or QBR where five people each recorded a two-minute walkthrough
- A release highlights reel that needs consistent titling and attribution
- Any time you would otherwise open a video editor to do the same handful of operations by hand

Poor fits:

- Clips that need captions, cuts inside a clip, or a real edit decision list (v2 can trim a start and an end, nothing more)
- Vertical 9:16 social cuts — the reel is always full-screen 1920×1080
- Footage that lives in Google Drive or behind a URL — download it locally first

## Prerequisites

The reel needs three things. The assembler checks them and, once you agree,
installs whatever is missing:

```bash
python3 <path-to-this-skill>/references/assemble.py --check                # report
python3 <path-to-this-skill>/references/assemble.py --install --dry-run    # print the install plan, run nothing
python3 <path-to-this-skill>/references/assemble.py --install              # install only what is missing
```

The agent never installs without asking. When `--check` exits 2 it shows you what is
missing and every command from `--install --dry-run`, and runs `--install` only
after you say yes. On Windows the `winget` commands pass
`--accept-package-agreements --accept-source-agreements`, which accepts the winget
package and source agreements on your behalf; the agent tells you that before you
answer.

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
npm registry. If that registry rejects the login (`E401`), the agent asks whether
to refresh the login or fetch HyperFrames from the public registry for this run
(`--npm-registry https://registry.npmjs.org`). The flag applies to the assembler's
`npx` calls only and never edits your npm config.

## How to Use

**In Cursor or Claude Code:**

- `/tpm-highlights-video`
- "Make a highlights reel from these recordings"
- "Stitch my screen recordings into one video"
- "Rebuild the reel — I fixed a name in the manifest"

## The Interview

The agent asks, in order:

1. the reel title and the date
2. the look — **light** (the 2026 toolkit look: warm light stage, Steel text) or **dark** (Dark Matter stage, Paper text)
3. which per-clip chrome you want — lower-third callouts, section cards, both, or neither
4. whether you want a music bed (off unless you ask)
5. the clips — a folder, or files one at a time
6. for each clip: **who created it**, **what it is about**, a **pill label** when the `about` line is over 30 characters, and optionally where it should start and stop
7. where to save the video and what to call it

The title card and end slate always render. For each clip it will not move on until
it has a named creator and a concrete `about` line.

That insistence is the point of the skill. Attribution is the thing everyone
forgets and nobody can reconstruct three weeks later, and "what is this about" is
what becomes the section card, the lower-third, the title-card pill, and the recap
wall. A reel without them is a pile of clips with a nice font.

| Question               | Weak answer       | Strong answer                                      |
| ---------------------- | ----------------- | -------------------------------------------------- |
| Who created this clip? | "the team"        | "Dana Reyes"                                       |
| What is it about?      | "the new feature" | "New tenant onboarding flow, first-run experience" |

Aim for eight to twelve words. Text shrinks to fit its box, but short lines read
better in motion.

The title-card pills are the exception: each holds 30 characters and does not
shrink. Earlier versions cut a long `about` line down on a word boundary, which
produced pills like "Data Transformation — Row". Now the agent asks for a short
`pill` label as soon as it hears an `about` line over 30 characters, and reads all
the labels back before writing the manifest. `--validate-only` lists what each pill
will say.

## Draft, Review, Final

The agent renders a **draft** first (`--quality draft --snapshots`). It is quick and
writes one still per key moment — the title, every section card, every lower-third,
and the end slate — to `snapshots/`. The agent looks at each one for clipped or
crowded text, a lower-third covering the important part of a recording, and wrong
names or dates, fixes what it can in the manifest, and re-renders. Only then does
it render the **delivery** version, which extracts video frames as PNG so small UI
text stays sharp and bakes a finished title frame in as frame 0 for thumbnails.

## Manifest Schema

`manifest.json` sits next to the clips (or wherever the agent is told to put it)
and is the input to every rebuild. The assembler never copies, rewrites, or deletes
it. `timing` and `audio` are optional.

```json
{
  "schema_version": 2,
  "title": "Q3 Platform Highlights",
  "date": "2026-09-10",
  "theme": "light",
  "music": false,
  "section_cards": true,
  "lower_thirds": true,
  "clips": [
    {
      "file": "/Users/you/Desktop/clips/onboarding.mov",
      "created_by": "Dana Reyes",
      "about": "New tenant onboarding flow, first-run experience",
      "pill": "Tenant onboarding flow"
    },
    {
      "file": "/Users/you/Desktop/clips/export.mp4",
      "created_by": "Priya Rao",
      "about": "Faster export queue with live progress",
      "pill": "Faster export queue",
      "in": 4,
      "out": 52.5
    }
  ]
}
```

A `schema_version: 1` manifest from the FFmpeg-era skill still loads. It renders as
a light, music-off reel; any `timing` values it set are kept.

Full field reference, brand tokens, geometry, motion, and music:
[`references/highlights_edit.md`](references/highlights_edit.md).

### Validation rules

| Field                | Rule                                                                 |
| -------------------- | -------------------------------------------------------------------- |
| `title`              | non-empty, ≤ 120 characters                                          |
| `date`               | `YYYY-MM-DD` and a real date                                         |
| `theme`              | `light` or `dark`                                                    |
| `music`              | `true` or `false`                                                    |
| `clips`              | at least one entry                                                   |
| `clips[].file`       | exists, is a file, extension in `.mp4` `.mov` `.m4v` `.webm` `.mkv`  |
| `clips[].created_by` | non-empty, ≤ 80 characters                                           |
| `clips[].about`      | non-empty, ≤ 240 characters                                          |
| `clips[].pill`       | ≤ 30 characters; required when `about` is over 30 characters         |
| `clips[].in` / `out` | seconds ≥ 0; `out` after `in`; both inside the recording             |
| playing length       | ≥ 1.0 s after trimming, measured with `ffprobe`                      |
| `timing.*`           | positive, and `transition_seconds` shorter than the shortest segment |

Validation accumulates **every** problem and reports them together, so you
re-interview once instead of discovering defects one render at a time.

## What You Get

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

## Project Folder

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

## Quality Standards

Each of these is pass/fail on the rendered file:

- `highlights.mp4` is 1920×1080, 30 fps, H.264, with an AAC stereo track
- Duration equals the sum of the segment lengths (title + sections + clips + end) within ±0.25 s
- When `section_cards` is on (the default), every clip is preceded by a section card naming its creator. With lower-thirds on, the same attribution appears on the clip and leaves before the clip ends
- `hyperframes check` reports no errors (lint, runtime, layout, motion, WCAG contrast)
- Speech sits near −16 LUFS integrated; the reel as a whole is within 3 LU of the target
- Every colour on the cards comes from `brand/tokens.json`
- A successful run without `--keep-intermediates` leaves the video (and snapshots, if asked for) in the output folder; the source `manifest.json` is untouched

## Exit Codes

| Exit | Meaning                    | What to do                                                                                                 |
| ---- | -------------------------- | ---------------------------------------------------------------------------------------------------------- |
| 0    | success                    | the last line of stdout is the path to the reel                                                            |
| 1    | unexpected internal error  | read the traceback; do not retry blindly                                                                   |
| 2    | toolchain unusable         | review the `--install --dry-run` plan, say yes, then `--install` runs; a sudo step is handed to you to run |
| 3    | invalid manifest or inputs | fix every listed item; re-interview if attribution is missing                                              |
| 4    | a render step failed       | read the failing step and the log tail; check findings name the element                                    |

## Failure Modes

**Node, FFmpeg, or HyperFrames' Chrome missing.** Exit 2 names what is missing.
`--install` fixes it without sudo on macOS and Windows, after you approve the
`--install --dry-run` plan.

**npm can't log in.** Corporate npm registries sometimes reject an expired login.
Exit 2 says so and suggests `--npm-registry https://registry.npmjs.org`. The agent
asks before using it.

**Missing attribution.** A clip with no `created_by` or no `about` fails validation
with `clip 3: created_by is required (who made this clip?)`. This is deliberate:
the cards and the callout have nothing to say without it. Re-interview.

**An `about` line too long for its pill.** An `about` line over 30 characters with
no `pill` label fails validation with `clip 3: about is 54 characters, too long for
its title-card pill`. The agent asks for a label rather than cutting one. Manifests
written before 2.2.0 can hit this on a rebuild.

**A trim that doesn't fit.** `in` past the end of the file, `out` past the end, or a
trimmed span under one second is rejected during validation, before any render.

**A clip with no audio track.** Allowed. That clip plays silent and a `warning:`
line says so.

**Loudness measurement fails on one clip.** The two-pass `loudnorm` degrades to a
single dynamic pass with a `warning:` line. A slightly less precise reel beats no
reel.

**`hyperframes check` finds an error.** The render stops before encoding with the
findings listed — for example two text blocks overlapping. The template is tested
against the checks, so in practice this means an unusually long `about` line or
title. Shorten it and re-run.

**An existing reel in the output folder.** A finished output file stops the run at
exit 3. Re-run with `--force`, or point `--output-dir` / `--output-name` somewhere
else. A leftover `build/` or a `manifest.json` in that folder does not block.

**Text with punctuation.** Titles like `Q3: 100% done, Sam's <take> & more` are
safe. All text is HTML-escaped into the composition, and the plan data is written so
nothing in it can close the script tag.

## AI Usage Guidance

The agent must run the assembler rather than composing FFmpeg or HyperFrames
commands in chat, and must never hand-edit the generated `index.html`. Ad-hoc
commands skip validation, skip `hyperframes check`, and skip the build log. If the
assembler cannot do something, that is a change to `assemble.py`, the composition
template, or the synth — and their tests.

## Testing

```bash
python3 -m unittest discover -s skills/tpm-highlights-video/test -p 'test_*.py' -v
node --test skills/tpm-highlights-video/test/*.test.js
```

Unit tests need no FFmpeg, Node packages, or network. The end-to-end test renders
two synthetic clips through HyperFrames and runs only when
`TPM_HIGHLIGHTS_E2E=1` is set (it downloads HyperFrames through `npx`; set
`TPM_HIGHLIGHTS_NPM_REGISTRY` to pick the registry).

## Changelog

| Version | Date       | Author                | Changes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------- | ---------- | --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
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
