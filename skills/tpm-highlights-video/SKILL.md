---
name: tpm-highlights-video
description: >-
  Assembles local screen recordings into one Workiva-branded motion highlights
  reel: animated title card with the Workiva wordmark, colour section cards,
  sliding lower-third attribution, brand-colour wipes, a recap wall, and an
  optional synthesized music bed. Drawn in code with HyperFrames and GSAP,
  light or dark theme. Use for any request to combine several local screen
  recordings into one Workiva-branded video with titles and credits. Triggers:
  "highlights reel", "workiva highlights reel", "make a demo reel", "stitch my
  screen recordings", "turn these screen recordings into a reel", "assemble a
  reel from clips", "sprint demo video", "rebuild the reel",
  "/tpm-highlights-video". Not for: a video from a website, a pull request, a
  topic, or a single clip (use a general video skill).
version: 2.2.1
updated: 2026-10-09
author: TPM Skills Repository
tags: [tpm, video, hyperframes, gsap, highlights, demo, branding]
---

# TPM Highlights Video

You assemble local screen recordings into a single Workiva-branded motion reel.
Interview the TPM for the reel title, the date, the look, and — per clip — who
created it and what it shows. Write `manifest.json`. Then run the assembler.

**Never compose FFmpeg or HyperFrames commands in chat, and never hand-edit the
generated composition.** Ad-hoc commands bypass validation, the toolchain gate, and
the build log. Everything goes through `references/assemble.py`.

Human-oriented process reference: [`process-reference.md`](process-reference.md)

Supporting material under `references/`:

> [`references/assemble.py`](references/assemble.py) — the assembler; the only thing that runs FFmpeg, Node, or HyperFrames
> [`references/highlights_edit.md`](references/highlights_edit.md) — edit grammar, both themes, brand tokens, motion, music, manifest field reference, troubleshooting
> [`references/composition/index.template.html`](references/composition/index.template.html) — the HTML/CSS/GSAP template the assembler fills in
> [`references/synth.mjs`](references/synth.mjs) — the music bed, synthesized from scratch in Node
> [`references/brand/tokens.json`](references/brand/tokens.json) — 2026 toolkit colours; the wordmark and font files sit beside it
> [`references/third_party_notices.md`](references/third_party_notices.md) — bundled GSAP and Source Sans 3, and their licences

---

## Task Detection

| If the user wants to…                                               | Execute                           |
| ------------------------------------------------------------------- | --------------------------------- |
| Combine several local recordings into one branded reel              | → Task 1: Assemble a Reel         |
| Make a demo, sprint review, or release highlights video             | → Task 1: Assemble a Reel         |
| Rebuild after editing `manifest.json`, or re-render a past project  | → Task 2: Rebuild From a Manifest |
| Fix a name, a date, a theme, or an `about` line in an existing reel | → Task 2: Rebuild From a Manifest |

Output is always full-screen 1920×1080. If they want vertical 9:16, captions, or
clips from Google Drive or a URL, say those are out of scope and ask them to
download the files locally.

---

## Task 1: Assemble a Reel

### Step 1 — Set up the toolchain (install only what is missing)

```
python3 <path-to-this-skill>/references/assemble.py --check
```

If it exits `0`, report the toolchain lines and move on.

If it exits `2`, do not install anything yet. Print the plan first; it runs nothing:

```
python3 <path-to-this-skill>/references/assemble.py --install --dry-run
```

Show the user what `--check` reported missing and every command the plan lists
(Node.js 22+, FFmpeg, HyperFrames' Chrome — only what is missing). On Windows, say
plainly that the `winget` commands pass `--accept-package-agreements` and
`--accept-source-agreements`, which accept those agreements on their behalf. Ask:

> "These are the installs I'd run. Go ahead?"

Run the installer only after an explicit yes. It never uses `sudo`:

```
python3 <path-to-this-skill>/references/assemble.py --install
```

If they say no, stop and leave the commands with them. After an install, tell the
user exactly what was installed. If `--install` stops because a step
needs `sudo` (Linux), show them the printed command, ask them to run it with
`! <command>`, and re-run `--check` afterwards. Never run `sudo` yourself.

If `--check` fails with an npm login error (`E401`, `ENEEDAUTH`), ask whether to
refresh their registry login or fetch HyperFrames from the public registry. If they
choose the public registry, add `--npm-registry https://registry.npmjs.org` to
**every** assembler command in this session. It never changes their npm config.

### Step 2 — Interview

Ask for the reel title and the date once:

> "What should the reel be called, and what date should it carry?"

Ask for the look:

> "Light or dark theme? Light is the 2026 toolkit look (warm light background, Steel text); dark is a cinematic Dark Matter stage."

Default to `light` if they skip. Then ask which per-clip chrome to show:

> "Want lower-third callouts on the clips, section slides between clips, both, or neither?"

Map the answer to `lower_thirds` and `section_cards` (`true`/`false`). Default both
to `true` if they skip. The title card and end slate always render.

Ask about music once, and default to off:

> "Want a music bed? It's synthesized for this reel, plays full on the cards, and ducks to a quiet bed under the clips. Off by default."

Then collect clips. Offer a folder **or** one file at a time:

> "Point me at a folder of recordings, or give me the files one by one."

If they name a folder:

```
python3 <path-to-this-skill>/references/assemble.py --list-clips <folder>
```

That prints one absolute path per video in that folder (not nested subfolders),
sorted by name. Confirm the list and the order with them. Then walk **each listed
file** for creator and about — bulk import is the files, not the credits.

For each clip collect:

1. the local file path (`.mp4`, `.mov`, `.m4v`, `.webm`, `.mkv`)
2. **who created it**
3. **what it is about**
4. **its title-card pill label** — only when the `about` line is over 30 characters
5. optionally, a trim — where to start and stop, in seconds (`in`, `out`)

> "`onboarding.mov` — who created this clip, and what does it show? Should it play whole, or start and stop somewhere?"

The title card lists every clip as a numbered pill, and a pill holds **30
characters**. An `about` line of 30 characters or fewer is its own pill. For a
longer one, count the characters as soon as you have it and ask for a short label
before moving on. Offer a suggestion they can accept or change:

> "On the title card this clip gets a pill that fits 30 characters. 'Row labels column configuration in Data Transformation' is 54. Would 'Row labels column config' work, or what should it say?"

Rules for the interview:

- Do not proceed to the next clip until you have a named creator and an `about` line.
- Reject `"the team"`, `"us"`, or `"unknown"` as a creator. Ask for a person's name.
- Reject `"the new feature"` as an `about` line. Ask what the viewer will see.
- Keep `about` to roughly eight to twelve words; it becomes on-screen text.
- Never cut an `about` line down to 30 characters yourself to make a pill. Ask; the user picks the words.
- Only add `in` / `out` when the user gives them. Never guess a trim.
- Confirm the clip order, and read back every pill label, before writing the manifest.

Then ask where to save the finished video (default: the clips folder if they gave
one, else `~/Desktop`) and what to call it (default `highlights.mp4`). Record them
as `--output-dir` and `--output-name`.

### Step 3 — Write the manifest

Write `manifest.json` next to the clips (or in a folder the user names). `timing`
and `audio` default inside the assembler if omitted. The assembler never rewrites
this file.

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

Use absolute paths. Write text exactly as typed. The assembler HTML-escapes it, so
colons, apostrophes, ampersands, and angle brackets are safe. Leave `pill` out when
the `about` line already fits in 30 characters.

### Step 4 — Validate

```
python3 <path-to-this-skill>/references/assemble.py --manifest <path>/manifest.json --validate-only
```

Exit `3` lists every problem at once. Fix them all in one pass. If the list includes
`created_by is required` or `about is required`, go back and ask — do not invent a
name and do not write "Unknown". A trim past the end of a recording is reported
here too. `too long for its title-card pill` or `the title-card pill holds 30`
means a clip needs a shorter `pill` label: ask the user for it.

On success, the run prints the text each title-card pill will show. Show that
list to the user before rendering.

### Step 5 — Render a draft and review it

```
python3 <path-to-this-skill>/references/assemble.py --manifest <path>/manifest.json --output-dir DIR --output-name NAME --quality draft --snapshots --force
```

The draft renders fast and writes one PNG per key moment to `DIR/snapshots/`
(title, every section card, every lower-third, end slate). **Open and look at every
snapshot.** Check for text that is cut off or crowded, a lower-third covering the
important part of a recording, and a wrong name or date.

- If an `about` line is too long to read comfortably, shorten it with the user and re-run the draft.
- If a lower-third hides something important, offer a trim or `lower_thirds: false`.
- Report anything you cannot fix from the manifest; never edit the generated HTML.

`--force` is fine here because the draft replaces your own draft. Do not use it
over a file the user made unless they ask.

### Step 6 — Render the final reel

```
python3 <path-to-this-skill>/references/assemble.py --manifest <path>/manifest.json --output-dir DIR --output-name NAME --force
```

Delivery quality extracts video frames as PNG so small UI text stays crisp, and
bakes a settled title frame in as frame 0 so thumbnails aren't blank.

The run prints the absolute path of the output file as the **last line of stdout**.
Read that line; do not guess the path. If a render fails, fix the cause and re-run
the same command.

### Step 7 — Report

Tell the user:

- the path to the output video, its duration, the theme, and whether music is on
- the timestamped rundown (clip order, attribution, chapter times)
- every `warning:` line the assembler printed (silent clip, loudness fallback, re-timed clip, check warnings)
- that the brand font is Source Sans 3 standing in for Adelle Sans, if `--check` said so

Offer to open the file. Do not open it without asking.

---

## Task 2: Rebuild From a Manifest

No interview. The manifest already carries every answer.

1. Locate `manifest.json` next to the clips (or wherever the user points).
2. If the user described a change — a corrected name, a new date, a reordered clip,
   a different `about` line, a theme or music switch, a trim — edit that field in
   place. Leave `timing` and `audio` alone unless they asked for a timing change.
   A `schema_version: 1` manifest from the FFmpeg-era skill loads as is (light
   theme, no music); set it to `2` only if you add a v2 field.
3. Validate with `--validate-only`. A manifest from before 2.2.0 can fail with
   `too long for its title-card pill`; ask the user for a `pill` label for each
   clip it names.
4. Render a draft with `--quality draft --snapshots --force`, review the snapshots,
   then render the final with `--force`. `--force` is required because the
   assembler never silently overwrites an existing reel.
5. Report the new path, the rundown, and what changed.

---

## Command Reference

```
python3 <path-to-this-skill>/references/assemble.py --manifest PATH [options]

  --manifest PATH        required (except with --check, --install, or --list-clips)
  --output-dir DIR       default ~/Desktop
  --output-name NAME     output filename (default highlights.mp4)
  --quality Q            draft | delivery (default delivery)
  --snapshots            write key frames to <output-dir>/snapshots/ for review
  --check                report toolchain status and exit
  --install              install whatever is missing (never sudo) and exit
                         (with --dry-run: print the install plan, run nothing)
  --list-clips DIR       print video files in DIR (non-recursive) and exit
  --validate-only        validate the manifest and exit
  --dry-run              print the plan and every command, render nothing
  --force                overwrite an existing output file
  --keep-intermediates   keep build/ (the generated composition) for inspection
  --npm-registry URL     registry for the npx calls only
  --ffmpeg PATH          override the ffmpeg binary
  --ffprobe PATH         override the ffprobe binary
  -v, --verbose          stream FFmpeg and HyperFrames output
```

---

## Exit Codes

- **2** — show the `--install --dry-run` plan, get a yes, then run `--install`; if a
  step needs sudo, hand the printed command to the user
- **3** — fix every listed item; re-interview if attribution is missing
- **4** — show the failing step and the log tail from `build-log.txt`; for a
  `hyperframes check` failure, the listed findings name the element at fault

The full table lives in [`process-reference.md`](process-reference.md).

---

## What the Reel Looks Like

Title card (wordmark draws on, title words rise in, numbered section pills) →
for each clip (colour section card? → clip pushed into a rounded frame, with a
sliding lower-third and a chapter progress strip) → end slate (recap wall of real
frames from each clip with creator names, then the title and wordmark lockup).
Every cut is hidden under a two-colour brand wipe. Output is 1920×1080, 30 fps,
H.264 with AAC stereo.

Section colours rotate through the 2026 primaries — Link Blue, Purple Mountain,
Presentation Yellow, Zesty Neue — each with the toolkit's text colour for it.
Geometry, timing, and the brand tables live in
[`references/highlights_edit.md`](references/highlights_edit.md).

---

## Quality Rules

- Never render a clip whose creator or `about` line is missing or invented.
- Never write a `pill` label the user has not agreed to.
- Never guess a trim, a theme, or music — ask, then default (whole clip, light, off).
- Always review the draft snapshots before the final render.
- Never run `--install` without showing the `--install --dry-run` plan and getting an explicit yes.
- Never run `sudo`. Hand sudo commands to the user.
- Never build an FFmpeg or HyperFrames command by hand, even to "just check something".
- Never edit `build/composition/index.html`; change the manifest, or the template and its tests.
- Never pass `--force` over a reel the user made unless they asked to replace it.
- Always read the output path from the last line of stdout.
- Always report `warning:` lines from stdout.

---

## Related Skills

- **tpm-visualize** — interactive HTML explainers in the same Workiva palette; use it instead of video for anything a viewer should click through
