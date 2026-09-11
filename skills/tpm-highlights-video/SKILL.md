---
name: tpm-highlights-video
description: >-
  Assemble local screen recordings into one Workiva-branded highlights reel with
  title cards, per-clip attribution callouts, crossfades, and normalized audio,
  using FFmpeg. Triggers on "highlights reel", "make a demo reel",
  "stitch my screen recordings", "turn these recordings into a video",
  "assemble a reel from clips", "sprint demo video", "rebuild the reel", or any
  request to combine several local video clips into a single branded video with
  titles and credits.
version: 1.0.1
author: TPM Skills Repository
tags: [tpm, video, ffmpeg, highlights, demo, branding]
---

# TPM Highlights Video

You assemble local screen recordings into a single Workiva-branded highlights reel.
Interview the TPM for the reel title, the date, and — per clip — who created it and
what it shows. Write `manifest.json`. Then run the assembler.

**Never compose FFmpeg commands in chat.** Ad-hoc commands bypass validation, the
capability gate, and the build log. Everything goes through
`references/assemble.py`.

Human-oriented process reference: [`process-reference.md`](process-reference.md)

Supporting material under `references/`:
> [`references/assemble.py`](references/assemble.py) — the assembler; the only thing that runs FFmpeg
> [`references/highlights_edit.md`](references/highlights_edit.md) — edit grammar, brand tokens, layout geometry, manifest field reference, troubleshooting

---

## Task Detection

| If the user wants to… | Execute |
|---|---|
| Combine several local recordings into one branded reel | → Task 1: Assemble a Reel |
| Make a demo, sprint review, or release highlights video | → Task 1: Assemble a Reel |
| Rebuild after editing `manifest.json`, or re-render a past project | → Task 2: Rebuild From a Manifest |
| Fix a name, a date, or an `about` line in an existing reel | → Task 2: Rebuild From a Manifest |

If they want trimming, captions, a music bed, vertical 9:16, or clips from Google
Drive or a URL, say those are out of scope for v1 and ask them to download the
files locally and pick the whole-clip edit instead.

---

## Task 1: Assemble a Reel

### Step 1 — Check the toolchain first

```
python3 <path-to-this-skill>/references/assemble.py --check
```

If this exits `2` (no usable FFmpeg, or a slim build without `drawtext`):

1. Tell the user you can install the **full** FFmpeg for them — one command, one time.
   On macOS that is `ffmpeg-full` (libfreetype / `drawtext`). Plain `brew install ffmpeg`
   will not work.
2. If they say no, relay the printed install block **verbatim** and stop.
3. If they say yes, run:
   ```
   python3 <path-to-this-skill>/references/assemble.py --install
   ```
   Then re-run `--check`. If it still exits `2`, relay the printed block and stop.
   Do not invent a `brew`/`apt`/`winget` line — `--install` is the installer.

Do not install anything until they say yes.

### Step 2 — Interview

Ask for the reel title and the date once:

> "What should the reel be called, and what date should it carry?"

Then ask which chrome to burn in — **title card, lower-thirds, both, or neither**:

> "Want a title slide, lower-third callouts on the clips, both, or neither?"

Map the answer to `title_card` and `lower_thirds` in the manifest (`true`/`false`).
Default both to `true` only if they skip the question. Section cards (who / what,
between clips) still render either way.

Then collect clips. Offer a folder **or** one file at a time:

> "Point me at a folder of recordings, or give me the files one by one."

If they name a folder:

```
python3 <path-to-this-skill>/references/assemble.py --list-clips <folder>
```

That prints one absolute path per video in that folder (not nested subfolders),
sorted by name. Confirm the list and the order with them. Then walk **each listed
file** for creator and about — bulk import is the files, not the credits.

If they give files instead, walk them one at a time. For each clip collect:

1. the local file path (`.mp4`, `.mov`, `.m4v`, `.webm`, `.mkv`)
2. **who created it**
3. **what it is about**

> "`onboarding.mov` — who created this clip, and what does it show?"

Rules for the interview:

- Do not proceed to the next clip until you have a named creator and an `about` line.
- Reject `"the team"`, `"us"`, or `"unknown"` as a creator. Ask for a person's name.
- Reject `"the new feature"` as an `about` line. Ask what the viewer will see.
- Keep `about` to roughly eight to twelve words; it becomes on-screen text.
- Confirm the clip order before writing the manifest, and state that clips play whole.

### Step 3 — Write the manifest

Write `manifest.json` next to the clips (or in a folder the user names). Only these
fields are required — `timing` and `audio` are filled in with defaults by the
assembler and written back on save.

```json
{
  "schema_version": 1,
  "title": "Q3 Platform Highlights",
  "date": "2026-09-10",
  "title_card": true,
  "lower_thirds": true,
  "clips": [
    {
      "file": "/Users/you/Desktop/clips/onboarding.mov",
      "created_by": "Dana Reyes",
      "about": "New tenant onboarding flow, first-run experience"
    }
  ]
}
```

Use absolute paths. Do not escape or quote punctuation in `title`, `created_by`, or
`about` — the assembler passes all text through files, so colons, apostrophes,
percent signs, and backslashes are safe as typed.

### Step 4 — Validate before rendering

```
python3 <path-to-this-skill>/references/assemble.py --manifest <path>/manifest.json --validate-only
```

Exit `3` lists every problem at once. Fix them all in one pass. If the list
includes `created_by is required` or `about is required`, go back and ask — do not
invent a name and do not write "Unknown".

Clip durations are measured with `ffprobe`, so they are only checked here when a
usable FFmpeg is available. If the output says `clip durations not checked`, expect
those to surface at render time instead.

### Step 5 — Render

```
python3 <path-to-this-skill>/references/assemble.py --manifest <path>/manifest.json
```

Add `--dry-run` first if the user wants to see the plan without rendering. Use
`--output-dir DIR` when they name a destination; otherwise the project lands in
`~/Desktop/Highlights-<slug>-<date>/`.

The run prints the absolute path of `highlights.mp4` as the **last line of stdout**.
Read that line; do not guess the path.

If a render fails, fix the cause and re-run the same command. The leftover `build/`
directory does not need clearing and does not require `--force`.

### Step 6 — Report

Tell the user:

- the path to `highlights.mp4` and the total duration
- the timestamped rundown (also written to `summary.txt` beside the reel)
- the clip order and the attribution on each section card
- any warning the build log recorded (a silent clip, a loudness fallback)
- that `manifest.json` sits beside the reel and re-running rebuilds it

Offer to open the file. Do not open it without asking.

---

## Task 2: Rebuild From a Manifest

No interview. The manifest already carries every answer.

1. Locate `manifest.json` in the project folder (or wherever the user points).
2. If the user described a change — a corrected name, a new date, a reordered clip,
   a different `about` line — edit that field in place. Leave `timing` and `audio`
   alone unless they asked for a timing change.
3. Validate:
   ```
   python3 <path-to-this-skill>/references/assemble.py --manifest <path>/manifest.json --validate-only
   ```
4. Re-render over the previous output:
   ```
   python3 <path-to-this-skill>/references/assemble.py --manifest <path>/manifest.json --force
   ```
   `--force` is required — the assembler never silently overwrites an existing
   `highlights.mp4`. Without it you get exit `3`.
5. Report the new path, the timestamped rundown, and what changed.

---

## Command Reference

```
python3 <path-to-this-skill>/references/assemble.py --manifest PATH [options]

  --manifest PATH        required (except with --check, --install, or --list-clips)
  --output-dir DIR       default ~/Desktop/Highlights-<slug>-<date>
  --check                report toolchain status and exit
  --install              install a drawtext-capable FFmpeg (ffmpeg-full on macOS)
  --list-clips DIR       print video files in DIR (non-recursive) and exit
  --validate-only        validate the manifest and exit (durations need FFmpeg)
  --dry-run              print every FFmpeg command, render nothing
  --force                overwrite an existing highlights.mp4
  --keep-intermediates   keep build/ for inspection
  --font-bold PATH       override the bold face
  --font-regular PATH    override the regular face
  --ffmpeg PATH          override the ffmpeg binary
  --ffprobe PATH         override the ffprobe binary
  -v, --verbose          stream FFmpeg output
```

---

## Exit Codes

On a non-zero exit, match the code the script printed:

- **2** — offer `--install` (full FFmpeg); if they decline, relay the install block.
  Never run `--install` without a yes. Never suggest `brew install ffmpeg` on macOS.
- **3** — fix every listed item; re-interview if attribution is missing
- **4** — show the failing command and the log tail from `build-log.txt`

The full table lives in [`process-reference.md`](process-reference.md).

---

## What the Reel Looks Like

Title card (optional) → for each clip (section card → clip, with a burned-in
callout if lower-thirds are on) → end slate, with a 0.4 s dip-to-black between
every adjacent pair. Output is 1920×1080, 30 fps, `yuv420p`, H.264, AAC stereo
at 48 kHz. Colours are Steel `#333333`, Zesty Neue `#66CC66`, and Paper `#FFFFFF`
only.

Total duration is `sum(segment durations) − 0.4 × (segment count − 1)`.

Geometry, timing, and the full brand table live in
[`references/highlights_edit.md`](references/highlights_edit.md).

---

## Quality Rules

- Never render a clip whose creator or `about` line is missing or invented.
- Never run `--install` until the user says yes. On macOS install `ffmpeg-full`,
  never the slim `ffmpeg` formula — `--install` already does that.
- Never suggest `brew install ffmpeg` on macOS.
- Never build an FFmpeg command by hand, even to "just check something".
- Never pass `--force` unless the user asked to replace an existing reel.
- Always read the output path from the last line of stdout.
- Always report warnings from `build-log.txt`; a silent clip or a loudness fallback
  is something the user should know before they share the reel.

---

## Related Skills

- **tpm-visualize** — source of the Workiva brand tokens used here; use it for interactive HTML explainers instead of video
