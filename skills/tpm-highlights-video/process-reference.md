# SKILL: TPM Highlights Video

> **Format:** TPM Process Reference (prompt-template / wiki variant)
> For the Claude Code / Cursor / Claude Desktop agent skill version, see `SKILL.md`

**Version:** 1.1.0

## Overview

`tpm-highlights-video` turns a pile of local screen recordings into one
Workiva-branded highlights reel. The agent interviews you for a reel title, a date,
and — for every clip — who made it and what it shows. It writes those answers to
`manifest.json`, then hands off to `references/assemble.py`, a standard-library
Python script that drives FFmpeg and produces `highlights.mp4`.

The split matters. Conversation belongs to the agent; determinism belongs to the
script. `manifest.json` is the contract between them, which is what makes
"rebuild from an existing manifest" an ordinary task rather than a special case.

The edit grammar (title card → section card? → clip → transition) is borrowed from
Hyperframes as a **design reference only**. The title card always renders; section
cards between clips are optional. Nothing here runs Node, Chromium, or a browser.
The only tool you install is FFmpeg.

## When to Use It

Good fits:

- A demo day, sprint review, or QBR where five people each recorded a two-minute walkthrough
- A release highlights reel that needs consistent titling and attribution
- Any time you would otherwise open a video editor to do the same six operations by hand

Poor fits:

- Clips that need trimming, reordering within a clip, or captions (v1 renders each clip whole)
- Vertical 9:16 social cuts, music beds, or anything that needs a real edit decision list
- Footage that lives in Google Drive or behind a URL — download it locally first

## Prerequisites

You need FFmpeg with the `drawtext` filter, which requires a build linked against
libfreetype. Check with `ffmpeg -hide_banner -filters | grep drawtext`, or let the
script tell you:

```bash
python3 <path-to-this-skill>/references/assemble.py --check
```

| Platform         | Install                              |
| ---------------- | ------------------------------------ |
| macOS (Homebrew) | `brew install ffmpeg-full`           |
| Debian / Ubuntu  | `sudo apt-get install -y ffmpeg`     |
| Fedora / RHEL    | `sudo dnf install -y ffmpeg`         |
| Windows (winget) | `winget install --id Gyan.FFmpeg -e` |

**On macOS, `brew install ffmpeg` is not enough.** Homebrew's policy for the
`ffmpeg` formula is to carry only dependencies that homebrew-core dependents need,
and everything else moves to `ffmpeg-full`. The slim formula has no `freetype`
dependency, so its bottle has no `drawtext` filter and cannot draw a single
character. `ffmpeg-full` is bottled, is one command, and is keg-only — its binaries
stay in `/opt/homebrew/opt/ffmpeg-full/bin/` and never join your `PATH`. The
assembler looks there first and picks the first binary that actually has
`drawtext`, so having both formulas installed is fine and needs no shell changes.

You also need a TrueType or OpenType font. macOS Arial and Helvetica, and the
DejaVu / Liberation / Noto families on Linux, are all found automatically. Override
with `--font-bold` / `--font-regular` or `TPM_HIGHLIGHTS_FONT_BOLD` /
`TPM_HIGHLIGHTS_FONT_REGULAR`.

The script never installs anything on its own. When `--check` fails it exits `2`
and prints the commands. The agent then asks whether to run `--install` for you
(macOS: `brew install ffmpeg-full`, never the slim formula). Say no and it stops
with those commands instead.

## How to Use

**In Cursor or Claude Code:**

- `/tpm-highlights-video`
- "Make a highlights reel from these recordings"
- "Stitch my screen recordings into one video"
- "Rebuild the reel — I fixed a name in the manifest"

## The Interview

The agent asks for the reel title and the date once, then which per-clip chrome
you want: lower-third callouts on the clips, section slides between clips, both,
or neither. The title card always renders and is not offered as a choice.

Then it collects clips. You can point at a **folder** of recordings — the
assembler lists video files in that folder (not nested subfolders) — or hand
files one at a time. Either way it still walks each clip for **who created it**
and **what it is about**, and it will not move on until it has both.

That insistence is the point of the skill. Attribution is the thing everyone
forgets and nobody can reconstruct three weeks later, and "what is this about"
is what becomes the on-screen section card and the burned-in callout. A reel
without them is a pile of clips with a nice font.

Good answers are short and concrete:

| Question               | Weak answer       | Strong answer                                      |
| ---------------------- | ----------------- | -------------------------------------------------- |
| Who created this clip? | "the team"        | "Dana Reyes"                                       |
| What is it about?      | "the new feature" | "New tenant onboarding flow, first-run experience" |

The `about` line is wrapped to at most three lines on the section card and two on
the lower-third callout, so aim for eight to twelve words.

After confirming clip order, the agent asks where to save the finished video
(defaults to the clips folder or `~/Desktop`) and what to name the output file
(defaults to `highlights.mp4`).

## Manifest Schema

`manifest.json` is written next to the clips (or wherever the agent is told to put
it) and is the input to every rebuild. The assembler never copies or deletes it.
`timing` and `audio` are optional; omitted keys take the documented defaults in
memory, so a rebuild of the same file reproduces the same edit.

```json
{
  "schema_version": 1,
  "title": "Q3 Platform Highlights",
  "date": "2026-09-10",
  "slug": "q3-platform-highlights",
  "section_cards": true,
  "lower_thirds": true,
  "clips": [
    {
      "file": "/Users/you/Desktop/clips/onboarding.mov",
      "created_by": "Dana Reyes",
      "about": "New tenant onboarding flow, first-run experience"
    }
  ],
  "timing": {
    "title_seconds": 4.0,
    "section_seconds": 2.2,
    "lower_third_in": 0.3,
    "lower_third_out": 3.5,
    "lower_third_fade": 0.25,
    "transition_seconds": 0.4,
    "end_slate_seconds": 2.0
  },
  "audio": {
    "target_i": -16.0,
    "target_tp": -1.5,
    "target_lra": 11.0,
    "fade_seconds": 0.2
  }
}
```

Full field reference, brand tokens, and layout geometry:
[`references/highlights_edit.md`](references/highlights_edit.md).

### Validation rules

| Field                | Rule                                                                 |
| -------------------- | -------------------------------------------------------------------- |
| `title`              | non-empty, ≤ 120 characters                                          |
| `date`               | `YYYY-MM-DD` and a real date                                         |
| `clips`              | at least one entry                                                   |
| `clips[].file`       | exists, is a file, extension in `.mp4` `.mov` `.m4v` `.webm` `.mkv`  |
| `clips[].created_by` | non-empty, ≤ 80 characters                                           |
| `clips[].about`      | non-empty, ≤ 240 characters                                          |
| clip duration        | ≥ 1.0 s, measured with `ffprobe`                                     |
| `timing.*`           | positive, and `transition_seconds` shorter than the shortest segment |

Validation accumulates **every** problem and reports them together, so you
re-interview once instead of discovering defects one render at a time.

## Project Folder

```
<output-dir>/
├── highlights.mp4     # the deliverable (only file kept on a successful run)
└── build/             # intermediates; removed at the end unless it already existed or --keep-intermediates
```

The only user-facing output is the video file. `manifest.json` stays where the agent
wrote it (next to the clips) so Task 2 can rebuild from it. `build-log.txt` is written
on a failed render, and on a successful render only when `--keep-intermediates` is
set. Warnings (silent clip, loudness fallback) print to stdout as `warning:` lines.

## Quality Standards

Each of these is pass/fail on the rendered file:

- `highlights.mp4` is 1920×1080, 30 fps, `yuv420p`, H.264, with an AAC stereo track at 48 kHz
- Duration equals `sum(segment durations) − 0.4 × (segment count − 1)` within ±0.3 s
- When `section_cards` is on (the default), every clip is preceded by a section card naming its creator. If lower-thirds are
  on, the same attribution is burned in as a callout that does not extend past
  that clip. `section_cards: false` skips the interstitial cards; that is not a defect
- Speech sits at −16 LUFS integrated with true peak at or below −1.5 dBTP
- Only Steel `#333333`, Zesty Neue `#66CC66`, and Paper `#FFFFFF` appear in the synthetic frames
- A successful run without `--keep-intermediates` leaves only the video file in the output folder; the source `manifest.json` is untouched

## Exit Codes

| Exit | Meaning                      | What to do                                                                 |
| ---- | ---------------------------- | -------------------------------------------------------------------------- |
| 0    | success                      | the last line of stdout is the path to `highlights.mp4`                    |
| 1    | unexpected internal error    | read the traceback; do not retry blindly                                   |
| 2    | FFmpeg toolchain unusable    | the agent offers `--install`; decline and run the printed command yourself |
| 3    | invalid manifest or inputs   | fix every listed item; re-interview if attribution is missing              |
| 4    | an FFmpeg render step failed | read the failing command and the log tail                                  |

## Failure Modes

**A slim FFmpeg without `drawtext`.** Every card and callout in this skill is
`drawtext`, so a build without libfreetype cannot render anything. The most common
cause is `brew install ffmpeg` on macOS. Exit 2 names the binary it found, its
version, and the command that fixes it.

**A capable FFmpeg shadowed by a slim one.** With both formulas installed, `PATH`
resolves the useless binary. The assembler probes candidates in order — `--ffmpeg`,
`TPM_HIGHLIGHTS_FFMPEG`, the `ffmpeg-full` keg, then `PATH` — and takes the first
that reports `drawtext`, so this resolves itself.

**Missing attribution.** A clip with no `created_by` or no `about` fails validation
with `clip 3: created_by is required (who made this clip?)`. This is deliberate:
the section card and the callout have nothing to say without it. Re-interview.

**A clip shorter than one second.** Rejected during validation, before any encode.
A sub-second clip cannot carry a 0.4 s transition on both sides and a 3.5 s callout.

**A clip with no audio track.** Allowed. The assembler inserts silence for that
segment, skips loudness measurement, and prints a `warning:` line — it does not
fail the reel.

**Loudness measurement fails on one clip.** The two-pass `loudnorm` degrades to a
single dynamic pass with a `warning:` line on stdout. A slightly less precise reel
beats no reel.

**An existing reel in the output folder.** A finished output file (default
`highlights.mp4`) stops the run at exit 3. Re-run with `--force`, or point
`--output-dir` / `--output-name` somewhere else. A leftover `build/` or a
`manifest.json` sitting in that folder does not block.

Leftovers from a failed render never block a retry: `build/` is scratch space, and
the source `manifest.json` is not in the output folder. Re-running after a failed
render — which leaves `build/` and `build-log.txt` and no reel — just works.
Rebuilding in place needs `--force` only once the reel exists. A `build/` directory
that already existed before this run is left in place; only a `build/` this run
created is removed at the end.

**Text with punctuation.** Titles like `Q3: 100% done, Sam's take` are safe. All
text reaches FFmpeg through files with expansion disabled, never inline in a filter
graph, so colons, commas, apostrophes, backslashes, and percent signs cannot
corrupt a render.

## AI Usage Guidance

The agent must run the assembler rather than composing FFmpeg commands in chat.
Ad-hoc commands skip validation, skip the capability gate, and skip the commands
recorded in `build-log.txt` on a failed (or `--keep-intermediates`) run. If the
assembler cannot do something, that is a change to `assemble.py` and its tests.

## Testing

```bash
python3 -m unittest discover -s skills/tpm-highlights-video/test -p 'test_*.py' -v
```

Unit tests need no FFmpeg. The integration test renders two synthetic clips end to
end and skips automatically when no `drawtext`-capable binary is present.

## Related Skills

- **tpm-visualize** — source of the Workiva brand tokens this skill renders with; use it for interactive HTML explainers rather than video

## Changelog

| Version | Change                                                                                                                                                                                                                                                                                                                         |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1.1.0   | Title card always renders with numbered section pills; section cards and lower-thirds carry an X / Y counter; section cards now independently optional (`section_cards`); ask for output location and filename (`--output-name`); output is a single video file only; source `manifest.json` is kept; warnings print to stdout |
| 1.0.1   | Offer `--install` (`ffmpeg-full` on macOS) when FFmpeg is missing; `--list-clips` for a folder of recordings; `title_card` / `lower_thirds` so chrome can be one, both, or neither                                                                                                                                             |
| 1.0.0   | Initial release: interview, manifest schema, capability-gated FFmpeg preflight, branded cards and callouts, two-pass loudness normalization, dip-to-black stitching                                                                                                                                                            |
