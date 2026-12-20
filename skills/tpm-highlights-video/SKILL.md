---
name: tpm-highlights-video
description: >-
  Triggers: "highlights reel", "/tpm-highlights-video". Assembles screen recordings into a branded
  reel. Not for: videos from sites, PRs or one clip.
metadata:
  author: TPM Skills Repository <tech-pmo@workiva.com>
  tags: [tpm, video, hyperframes, gsap, highlights, demo, branding]
  version: "2.6.28"
  updated: "2026-12-20"
---

# TPM Highlights Video

Full human context, prerequisites, and failure modes: [process reference](references/process-reference.md).

## Purpose

- Assemble local screen recordings into a single Workiva-branded motion reel: animated title card with the Workiva wordmark, colour section cards, sliding lower-third attribution, brand-colour wipes, a recap wall, and an optional synthesized music bed, drawn in code with HyperFrames and GSAP in a light or dark theme.
- Interview the TPM for the reel title, the date, the look, and, per clip, who created it and what it shows; write `manifest.json`; then run the assembler.
- **Never compose FFmpeg or HyperFrames commands in chat, and never hand-edit the generated composition.** Ad-hoc commands bypass validation, the toolchain gate, and the build log. Everything goes through `scripts/assemble.ts`.

## Available Scripts

| Script | Purpose |
| --- | --- |
| [`scripts/assemble.ts`](scripts/assemble.ts) | The assembler; the only thing that runs FFmpeg, Node, or HyperFrames. Node 26 or newer runs it directly, with no package install |
| `scripts/core.ts`, `scripts/text_format.ts`, `scripts/toolchain.ts`, `scripts/manifest.ts`, `scripts/plan.ts`, `scripts/composition.ts`, `scripts/ffmpeg.ts`, `scripts/cli_args.ts`, `scripts/install.ts` | Modules the assembler imports (never run on their own): pins, exit codes and paths; number and text formatting; the toolchain check; manifest validation; the segment plan; the HyperFrames composition; FFmpeg commands; flag parsing; `--install` |
| [`scripts/setup.ts`](scripts/setup.ts) | Installs the pinned GSAP and Source Sans 3 npm packages into the build folder, checking each tarball's sha512; the assembler calls its `installDeps` on every render (it does not run the script) |
| [`scripts/synth.ts`](scripts/synth.ts) | The music bed, synthesized from scratch in Node |
| `scripts/package.json`, `scripts/tsconfig.json` | Module marker and strict TypeScript settings |

`run_script` below means running the file with `node` in the host shell (Claude Code `Bash`, Cursor `Shell`); it is not a separate tool.

Supporting material, each read at the step that names it:

- [`references/toolchain_setup.md`](references/toolchain_setup.md): Step 1, the check, install plan and npm login handling
- [`references/clip_interview.md`](references/clip_interview.md): Step 2, every interview question and rule
- [`references/render_review.md`](references/render_review.md): Steps 3 to 7, manifest rules, validation messages, the draft review, the final render and the report
- [`references/assemble_cli.md`](references/assemble_cli.md): every `assemble.ts` flag
- [`references/highlights_edit.md`](references/highlights_edit.md): edit grammar, timing, themes, geometry, motion, music, manifest fields and an example manifest
- [`references/composition/index.template.html`](references/composition/index.template.html): the HTML/CSS/GSAP template; [`references/brand/tokens.json`](references/brand/tokens.json): 2026 toolkit colours, with the wordmark beside it

## Task detection

| If the user wants to… | Execute |
| --- | --- |
| Combine several local recordings into one branded reel | → Task 1: Assemble a reel |
| Make a demo, sprint review, or release highlights video | → Task 1: Assemble a reel |
| Rebuild after editing `manifest.json`, or re-render a past project | → Task 2: Rebuild from a manifest |
| Fix a name, a date, a theme, or an `about` line in an existing reel | → Task 2: Rebuild from a manifest |

For a video from a website, a pull request, a topic, or a single clip, say this skill does not make those and suggest a general video skill.

It also answers requests such as "workiva highlights reel", "make a demo reel", "stitch these screen recordings", "turn these screen recordings into a reel", "assemble a reel from clips", "sprint demo video".

## Prerequisites

- Screen recordings saved on the local machine; for a clip from Google Drive or a URL, ask the user to download it first.
- Node 26 or newer to run `scripts/assemble.ts`, FFmpeg, and HyperFrames' Chrome. Step 1 checks for them and installs only what is missing, after the user says yes.

## Instructions

1. Match the request to a task using Task detection.
2. Run that task section below; each task section is self-contained.

## Task 1: Assemble a reel

### Step 0 — Check Node before any assembler command

An older Node cannot start the assembler, so it cannot report the problem itself. Run:

```
node -p process.versions.node
```

If the command is not found, or the number before the first dot is below 26, stop here. Tell the user the reel needs Node 26 or newer and give them the command for their system: `brew install node` (macOS), `winget install --id OpenJS.NodeJS.LTS -e` (Windows), or `nvm install 26` (Linux, with [nvm](https://github.com/nvm-sh/nvm)). Ask the user to run it themselves, then run this check again. Run an assembler command only once it prints 26 or higher.

### Step 1 — Set up the toolchain (install only what is missing)

Follow `references/toolchain_setup.md`: run `--check`; on exit `2`, show the `--install --dry-run` plan, ask "These are the installs I'd run. Go ahead?", and run `--install` only after an explicit yes. Hand any step that needs administrator rights to the user.

### Step 2 — Interview

Follow `references/clip_interview.md`: the reel title and date, theme (default `light`), lower-thirds and section cards (default both `true`), music (default off), then each clip's file, named creator, `about` line, pill label when `about` is over 30 characters, and optional trim, then the output folder and file name. Do not move to the next clip until it has a named creator and an `about` line. Confirm the clip order, and read back every pill label, before writing the manifest.

### Step 3 — Write the manifest

Write `manifest.json` next to the clips (or in a folder the user names) with the fields in `references/highlights_edit.md` section 7 and the rules in `references/render_review.md`: absolute clip paths inside that folder, text exactly as typed, `pill`, `in` and `out` only as collected.

### Step 4 — Validate

```
node <path-to-this-skill>/scripts/assemble.ts --manifest <path>/manifest.json --validate-only
```

Exit `3` lists every problem at once; fix them together, and ask for a missing creator, `about` line or pill label; never invent one. On success, show the user the pill list it prints before rendering.

### Step 5 — Render a draft and review it

Render with `--quality draft --snapshots --force` (command in `references/render_review.md`). **Open and look at every snapshot** for cut-off or crowded text, a lower-third covering the important part of a recording, and a wrong name or date; fix what the manifest can fix and re-run, and report the rest.

### Step 6 — Render the final reel

Render with `--force` and no `--quality` flag. Read the output path from the **last line of stdout**; do not guess it. If a render fails, fix the cause and re-run the same command.

### Step 7 — Report

Give the output path, duration, theme and music setting; the timestamped rundown; every `warning:` line; and the Source Sans 3 note if `--check` gave it (list in `references/render_review.md`). Offer to open the file, and open it only after the user says yes.

## Task 2: Rebuild from a manifest

No interview. The manifest already carries every answer.

1. Run Task 1 Step 0 (the Node check), then locate `manifest.json` next to the clips (or wherever the user points).
2. If the user described a change (a corrected name, a new date, a reordered clip, a different `about` line, a theme or music switch, a trim), edit that field in place. Leave `timing` and `audio` alone unless they asked for a timing change. A `schema_version: 1` manifest from the FFmpeg-era skill loads as is (light theme, no music); set it to `2` only if you add a v2 field.
3. Validate with `--validate-only`. A manifest from before 2.2.0 can fail with `too long for its title-card pill`; ask the user for a `pill` label for each clip it names.
4. Ask where the existing reel is and what it is called (the manifest does not record it), and pass them as `--output-dir` and `--output-name` on both renders, as in `references/render_review.md`. Render a draft with `--quality draft --snapshots --force`, review the snapshots, then render the final with `--force`. `--force` is required because the assembler never silently overwrites an existing reel; it replaces only the reel at that path.
5. Report the new path, the rundown, and what changed.

## Troubleshooting

Match the exit code `assemble.ts` returned.

| Exit | Meaning | What to do |
| --- | --- | --- |
| 0 | success | Read the output path from the last line of stdout. |
| 1 | unexpected internal error | Show the user the error and its stack trace. Do not retry blindly. |
| 2 | toolchain unusable | Show the `--install --dry-run` plan, get a yes, then run `--install`; hand any step that needs administrator rights to the user. |
| 3 | invalid manifest or inputs | Fix every listed item in one pass; re-interview if attribution or a pill label is missing. |
| 4 | a render step failed | Show the failing step and the log tail from `build-log.txt`; for `hyperframes check`, the findings name the element at fault. |

- **An npm login error (`E401`, `E403`, `ENEEDAUTH`) or `EINTEGRITY`:** see `references/toolchain_setup.md`.
- **Rendering on a Cursor Cloud Agent (Linux):** pass `--npm-registry https://registry.npmjs.org` on every assembler command and check for Node 26 or newer first; see the Cursor Cloud Agents section of `references/toolchain_setup.md`.
- **`too long for its title-card pill`:** ask the user for a shorter `pill` label (Step 4).
- **An older manifest that fails validation:** see Task 2 step 3.
- **A clip is invalid or the assembly step fails:** report the failing clip or script error, validate the clip list before assembling, and stop rather than render a reel with a missing section.

## Limitations

- Output is always full-screen 1920×1080; vertical 9:16 and captions are out of scope.
- Clips must be local files inside the folder that holds `manifest.json`.
- It makes reels from several local screen recordings, nothing else.

## Examples

- "Turn these five screen recordings into a sprint demo reel." Checks the toolchain and installs only what is missing, interviews for clip names, dates and theme, writes and validates the manifest, then renders a draft for review and the final 1920x1080 reel.
- "Fix the date on the title card and rebuild the reel." Skips the interview, edits the date in `manifest.json`, validates, renders a draft to review, then the final reel with `--force`, and reports what changed.

## Quality rules

- Never render a clip whose creator or `about` line is missing or invented.
- Never write a `pill` label the user has not agreed to.
- Never guess a trim, a theme, or music — ask, then default (whole clip, light, off).
- Always review the draft snapshots before the final render.
- Never run `--install` without showing the `--install --dry-run` plan and getting an explicit yes.
- Never build an FFmpeg or HyperFrames command by hand, even to "just check something".
- Never edit `build/composition/index.html`; change the manifest, or the template and its tests.
- Never pass `--force` over a reel the user made unless they asked to replace it.
- Always report `warning:` lines from stdout.

## Related skills

- [`tpm-release-announcements`](../tpm-release-announcements/SKILL.md) — the internal Slack "Coming Soon" or "Release Announcement" message for a change a reel demos.
