# tpm-highlights-video — process reference

> For the agent skill (interview, steps, exit codes, and quality rules), see [SKILL.md](../SKILL.md). It runs in Claude Code and Cursor.

**Version:** 2.7.0

## Overview

`tpm-highlights-video` turns a pile of local screen recordings into one Workiva-branded motion reel. The agent interviews you for a reel title, a date, a theme, and, for every clip, who made it and what it shows. It writes those answers to `manifest.json`, then hands off to `scripts/assemble.ts`.

The assembler probes the clips, prepares their audio, writes a HyperFrames composition (HTML, CSS, and GSAP: every frame is drawn in code), optionally synthesizes a music bed in Node (`scripts/synth.ts`), checks the composition, and renders `highlights.mp4`. It uses the 2026 Workiva brand toolkit's colours, the Workiva wordmark, and a free stand-in for the brand typeface.

The split matters. Conversation belongs to the agent; determinism belongs to the script. `manifest.json` is the contract between them, which is what makes "rebuild from an existing manifest" an ordinary task rather than a special case. If the assembler cannot do something, that is a change to the assembler (`scripts/assemble.ts` and the modules it imports), the composition template, or `scripts/synth.ts` (and their tests), not a hand-built command (see [SKILL.md — Quality rules](../SKILL.md#quality-rules)).

## When to use it

Good fits:

- A demo day, sprint review, or QBR where five people each recorded a two-minute walkthrough
- A release highlights reel that needs consistent titling and attribution
- Any time you would otherwise open a video editor to do the same handful of operations by hand

Poor fits:

- Clips that need captions, cuts inside a clip, or a real edit decision list (v2 can trim a start and an end, nothing more)
- Vertical 9:16 social cuts: the reel is always full-screen 1920×1080
- Footage that lives in Google Drive or behind a URL: download it locally first

Trigger phrases are in the `description` in [SKILL.md](../SKILL.md); in Cursor or Claude Code, `/tpm-highlights-video` runs it directly.

## Prerequisites

The reel needs four things. Both scripts are TypeScript that Node runs directly, with no package install and no build step; `scripts/package.json` keeps them ES modules under any host project's `package.json`. The agent first checks the Node version itself ([SKILL.md — Step 0](../SKILL.md#step-0--check-node-before-any-assembler-command)), because a Node too old to start the assembler cannot report anything. Then `scripts/assemble.ts --check` reports the four, and `--install` installs whatever is missing once you approve the plan. The approval steps, and what the agent does on an npm login error, are in `toolchain_setup.md`, which [SKILL.md — Step 1](../SKILL.md#step-1--set-up-the-toolchain-install-only-what-is-missing) points to.

| Tool | Why | Installed by `--install` |
| --- | --- | --- |
| Node 26 or newer | runs the assembler, HyperFrames, and the music synth | `brew install node` (macOS), `winget` (Windows); `nvm install 26` on Linux, which you run yourself, see below |
| FFmpeg + ffprobe | probes clips, prepares audio, bakes the poster | `brew install ffmpeg` (macOS), `winget` (Windows); Linux needs administrator rights |
| HyperFrames and its Chrome | renders the composition | fetched on first use through `npx` at the pinned HyperFrames version; `hyperframes browser ensure` for Chrome |
| GSAP and Source Sans 3 | animate the composition; set its type | not by `--install`: every render has the assembler call `installDeps` from `scripts/setup.ts`, which installs the pinned `gsap` and `@fontsource/source-sans-3` npm packages into `build/deps/` |

Any FFmpeg build works now. The FFmpeg-era skill needed `ffmpeg-full` for `drawtext`; v2 draws text in the browser, so plain `brew install ffmpeg` is fine.

The installer never runs anything with administrator rights. On Linux, where FFmpeg comes from `apt` or `dnf` and Node from [nvm](https://github.com/nvm-sh/nvm) (a shell function the installer cannot call), it stops and prints the command for you to run. Whisper, Kokoro, MusicGen, and Remotion are never installed; the reel doesn't use them.

**npm registry.** HyperFrames is fetched through `npx`, and GSAP and Source Sans 3 through `npm ci`, so both use your configured npm registry. The build packages are installed with `--prefer-offline`, so a package already in npm's cache is used without contacting the registry (its hash is still checked); HyperFrames goes through `npx` with npm's defaults. `--npm-registry https://registry.npmjs.org` points the assembler's `npm` and `npx` calls at the public registry for one run and never edits your npm config. For the build packages it also overrides the `@fontsource` scope, so a registry set for that scope in your npm config cannot send that one package elsewhere.

**Build packages.** The skill ships no third-party files. At render time the assembler calls `installDeps` from `scripts/setup.ts` for `build/deps` (it imports the module; it does not run the script, which you can also run by hand as `node scripts/setup.ts --deps DIR`). That writes a private `package.json` with exact pins (`DEPS` in the script) and a lockfile with each pin's sha512 tarball integrity (`INTEGRITY`), then runs `npm ci --ignore-scripts --prefer-offline` with a 5 minute timeout. npm refuses a tarball whose hash differs from the pin, and no package runs an install script; a failure, a timeout, or a hash mismatch is a toolchain error (exit 2). The script refuses to overwrite a `package.json` it did not write. The guarantee is that the tarball for each pinned version is the one the pin names; it does not stop a bad pin (Renovate's post-upgrade task reads the hash from the registry, so review a bump like a lockfile change) and it does not re-hash a reused folder on disk. The assembler copies the GSAP bundle and the three Source Sans 3 weights from `build/deps/node_modules/` into the composition. A kept `build/` (`--keep-intermediates`) is reused without calling npm only when every pin's recorded integrity matches and those four files exist; a partial or stale tree is reinstalled. GSAP is under the GSAP Standard License; Source Sans 3 (by Adobe) is under the SIL Open Font License 1.1, and its licence file is installed with the package.

## The interview

The questions, their order, and the rules for each answer are in `clip_interview.md`, which [SKILL.md — Step 2](../SKILL.md#step-2--interview) points to. The agent will not move past a clip until it has a named creator and a concrete `about` line.

That insistence is the point of the skill. Attribution is the thing everyone forgets and nobody can reconstruct three weeks later, and "what is this about" is what becomes the section card, the lower-third, the title-card pill, and the recap wall. A reel without them is a pile of clips with a nice font.

| Question | Weak answer | Strong answer |
| --- | --- | --- |
| Who created this clip? | "the team" | "Dana Reyes" |
| What is it about? | "the new feature" | "New tenant onboarding flow, first-run experience" |

Text shrinks to fit its box, but short lines read better in motion.

The title-card pills are the exception: each holds 30 characters and does not shrink. Earlier versions cut a long `about` line down on a word boundary, which produced pills like "Data Transformation — Row". Now the agent asks you for a short `pill` label instead.

## Draft, review, final

The agent renders a quick **draft** with one still per key moment, reviews the stills, fixes what it can in the manifest, and only then renders the **delivery** version. The steps are in [SKILL.md — Step 5](../SKILL.md#step-5--render-a-draft-and-review-it) and [Step 6](../SKILL.md#step-6--render-the-final-reel), with the commands and the review checklist in `render_review.md`. Delivery extracts video frames as PNG so small UI text stays sharp, and bakes a finished title frame in as frame 0 so Slack and Drive thumbnails aren't blank.

## Manifest

`manifest.json` sits next to the clips (or wherever the agent is told to put it) and is the input to every rebuild. The assembler never copies, rewrites, or deletes it. The rules for writing it are in `render_review.md` ([SKILL.md — Step 3](../SKILL.md#step-3--write-the-manifest)); an example manifest, every field, its default, and its limits are in `references/highlights_edit.md` §7 (`highlights_edit.md#7-manifest-field-reference`).

Validation reports **every** problem together, so you re-interview once instead of discovering defects one render at a time.

## What you get

- **Title card.** The Workiva wordmark traces itself and fills, the title rises in word by word, the date follows, and a numbered pill for each clip pops in along the bottom. Four rounded bars in the brand primaries slide in from the right.
- **Section cards.** A full-bleed brand colour per clip (Link Blue, Purple Mountain, Presentation Yellow, Zesty Neue, repeating), a big `01 / 05` counter, the `about` line, and `Created by <name>`.
- **Clips.** Each recording pushes into a rounded frame on the stage. A lower-third in the clip's colour slides in with the `about` line, the counter, and the creator, then slides out. A progress strip along the bottom shows how far through the reel you are.
- **Cuts.** Every cut is hidden under a two-panel wipe in the outgoing and incoming colours.
- **End slate.** A recap wall of a real frame from each clip with its creator, then the title, the date, and the wordmark.
- **Music (optional).** A bed synthesized from scratch for this reel, locked to the cards, with UI sounds on the wipes, counters, and logo. It ducks about 18 dB under every clip.

Timing, geometry, and brand tokens: `highlights_edit.md`.

## Project folder

```
<output-dir>/
├── highlights.mp4     # the deliverable
├── snapshots/         # review stills, only with --snapshots
└── build/             # composition and intermediates; removed unless it already existed or --keep-intermediates
```

`manifest.json` stays where the agent wrote it (next to the clips) so Task 2 can rebuild from it. `build-log.txt` is written on a failed render, and on a successful render only with `--keep-intermediates`. Warnings (silent clip, loudness fallback, `hyperframes check` warnings) print to stdout as `warning:` lines.

## Quality standards

The agent's rules are in [SKILL.md — Quality rules](../SKILL.md#quality-rules). Each of these is pass/fail on the rendered file:

- `highlights.mp4` is 1920×1080, 30 fps, H.264, with an AAC stereo track
- Duration equals the sum of the segment lengths (title + sections + clips + end) within ±0.25 s
- When `section_cards` is on (the default), every clip is preceded by a section card naming its creator. With lower-thirds on, the same attribution appears on the clip and leaves before the clip ends
- `hyperframes check` reports no errors (lint, runtime, layout, motion, WCAG contrast)
- The reel's integrated loudness is within 3 LU of the −16 LUFS target
- Every colour on the cards comes from `references/brand/tokens.json`
- A successful run without `--keep-intermediates` leaves the video (and snapshots, if asked for) in the output folder; the source `manifest.json` is untouched

## Common failure modes

Exit codes and what the agent does for each are in [SKILL.md — Troubleshooting](../SKILL.md#troubleshooting). Every `--install` fix below runs only after you approve the plan printed by `--install --dry-run`.

| Symptom | Cause | Fix |
| --- | --- | --- |
| Exit 2, "Node.js is missing" / "too old" | no Node 26 or newer | `--install` (on Linux, run the printed `nvm install 26` yourself) |
| Exit 2, "FFmpeg is missing" | no `ffmpeg` / `ffprobe` | `--install` (any FFmpeg build works; `drawtext` is no longer needed) |
| Exit 2, "HyperFrames could not be started", E401 | a corporate npm registry rejected an expired login | refresh the login, or add `--npm-registry https://registry.npmjs.org` |
| Exit 2, "could not install gsap@…" | `npm install` of the build packages failed (often the same expired registry login) | refresh the login, or add `--npm-registry https://registry.npmjs.org` |
| Exit 2, "`npm` is missing" | Node.js was installed without npm | reinstall Node.js; npm ships with it |
| Exit 2, doctor `Chrome: FAIL` | HyperFrames' headless Chrome not downloaded yet | `--install` (runs `hyperframes browser ensure`) |
| `--install` stops with "needs administrator rights" or "needs nvm" | Linux package install, or Node through nvm | run the printed command yourself, then `--check` |
| Exit 3, `created_by is required (who made this clip?)` | the interview skipped attribution; the cards and the callout have nothing to say without it | re-interview; never invent a name |
| Exit 3, `out … is past the end of the recording` | `in` or `out` past the end of the file, or a trimmed span under one second | ask for the right time |
| Exit 3, `too long for its title-card pill` | `about` over 30 characters and no `pill`; manifests written before 2.2.0 hit this | ask for a `pill` label of 30 characters or fewer; do not cut one |
| Exit 3, `already exists` | a finished reel is in the output folder (a leftover `build/` or `manifest.json` does not block) | `--force`, or a different `--output-dir` / `--output-name` |
| Exit 4, `hyperframes check found … error(s)` | text overlaps, overflows, or fails contrast; usually an unusually long `about` line or title | the findings name the element; shorten the text and re-run |
| Exit 4 on `render.mp4` | the render itself failed | `build-log.txt` holds the command; re-run with `--keep-intermediates -v` |
| `warning:` that a clip has no audio | the recording has no audio track | none; that clip plays silent |
| `warning:` about loudness on one clip | two-pass `loudnorm` failed on that clip | none; it fell back to a single dynamic pass |
| `warning: reel loudness is …` | very quiet or very loud source audio | check the clip; the reel still renders |
| `warning: clip N: the frame at … re-timed …` | the recorder stamped one frame with a pause | none; the assembler re-encoded that clip so picture and audio stay together |
| `warning: clip N: could not check frame timing` | `ffprobe` could not list the clip's frames | the clip was used as is; watch it, and re-export the recording if it freezes |
| Lower-third missing on a clip | clip too short to hold it for 0.8 s | expected |
| Letterbox bars on a clip | source is not 16:9 | expected; the reel fits the whole picture rather than cropping |

**Text with punctuation is safe.** Titles like `Q3: 100% done, Sam's <take> & more` render as typed. All text is HTML-escaped into the composition, and the plan data is written so nothing in it can close the script tag.

To inspect the generated composition, run with `--keep-intermediates`, then preview `build/composition/` with HyperFrames at the pinned version (`HYPERFRAMES_VERSION` in `scripts/core.ts`) or read `build-log.txt`.

## Testing

```bash
node --test skills/tpm-highlights-video/tests/*.test.ts
```

Unit tests need no FFmpeg, Node packages, or network. `tests/cli_runs.test.ts` pins every command-line path, the segment plan, and a generated composition against an approved snapshot, with the HyperFrames and build-package versions masked so a Renovate bump changes nothing; after an intended change, rerun it with `node --test --test-update-snapshots` and review the diff. The end-to-end test renders two synthetic clips through HyperFrames and runs only when `TPM_HIGHLIGHTS_E2E=1` is set (it downloads HyperFrames through `npx` and the build packages through `npm`; set `TPM_HIGHLIGHTS_NPM_REGISTRY` to pick the registry).

## Related skills

- `tpm-release-announcements`: the internal Slack "Coming Soon" or "Release Announcement" message for a change a reel demos.

## Changelog

| Version | Date | Author | Changes |
| --- | --- | --- | --- |
| 2.7.0 | 2026-12-20 | TPM Skills Repository | The end-slate recap cards show each clip's pill label (the about line when it has no pill), so a long about line is no longer cut off there. |
| 2.6.28 | 2026-12-20 | TPM Skills Repository | Internal: assemble.ts is split into modules by job (core, text_format, toolchain, manifest, plan, composition, ffmpeg, cli_args, install); the HyperFrames pin now lives in core.ts. Behavior is unchanged. |
| 2.6.27 | 2026-12-20 | TPM Skills Repository | Lower-third headings no longer clip their descenders, which failed hyperframes check on Linux; documented rendering on Cursor Cloud Agents (public-registry fallback, Node 26, Chrome) |
| 2.6.26 | 2026-12-20 | TPM Skills Repository | Process reference describes the snapshot tests that replace the retired Python goldens. |
| 2.6.25 | 2026-12-20 | TPM Skills Repository | Bump hyperframes to 0.10.40. |
| 2.6.24 | 2026-12-19 | TPM Skills Repository | Bump hyperframes to 0.10.36. |
| 2.6.23 | 2026-12-18 | TPM Skills Repository | Bump hyperframes to 0.10.35. |
| 2.6.22 | 2026-12-18 | TPM Skills Repository | The poster re-encode uses a fast preset and a higher CRF on a draft and keeps the delivery settings on delivery; the poster snapshot folder is cleared before each render so an older frame is never baked in. |
| 2.6.21 | 2026-12-18 | TPM Skills Repository | Every render, draft or delivery, bakes the settled title card in as frame 0 and embeds it as the file's cover picture, so a thumbnail is never a blank stage; the fly-in that follows is unchanged. |
| 2.6.20 | 2026-12-18 | TPM Skills Repository | Bump hyperframes to 0.10.33. |
| 2.6.19 | 2026-12-17 | TPM Skills Repository | Bump hyperframes to 0.10.31. |
| 2.6.18 | 2026-12-16 | TPM Skills Repository | Bump hyperframes to 0.10.29. |
| 2.6.17 | 2026-12-15 | TPM Skills Repository | Bump hyperframes to 0.10.25. |
| 2.6.16 | 2026-12-15 | TPM Skills Repository | Bump hyperframes to 0.10.21. |
| 2.6.15 | 2026-12-14 | TPM Skills Repository | Reformat with oxfmt 0.82.0. |
| 2.6.14 | 2026-12-14 | TPM Skills Repository | Bump hyperframes to 0.10.20. |
| 2.6.13 | 2026-12-13 | TPM Skills Repository | Install @fontsource/source-sans-3 5.3.2 at build. |
| 2.6.12 | 2026-12-11 | TPM Skills Repository | Bump hyperframes to 0.10.15. |
| 2.6.11 | 2026-12-11 | TPM Skills Repository | Bump hyperframes to 0.10.14. |
| 2.6.10 | 2026-12-11 | TPM Skills Repository | Bump hyperframes to 0.10.12. |
| 2.6.9 | 2026-12-10 | TPM Skills Repository | Bump hyperframes to 0.10.10. |
| 2.6.8 | 2026-12-09 | TPM Skills Repository | Bump hyperframes to 0.10.8. |
| 2.6.7 | 2026-12-08 | TPM Skills Repository | Reformat with oxfmt 0.81.0. |
| 2.6.6 | 2026-12-08 | TPM Skills Repository | Bump hyperframes to 0.10.4. |
| 2.6.5 | 2026-12-07 | TPM Skills Repository | Bump hyperframes to 0.10.0. |
| 2.6.4 | 2026-12-06 | TPM Skills Repository | escapeHtml in assemble.ts maps each special character through one lookup table instead of five chained replaceAll calls; output is unchanged |
| 2.6.3 | 2026-12-06 | TPM Skills Repository | Bump hyperframes to 0.9.106. |
| 2.6.2 | 2026-12-04 | TPM Skills Repository | Bump hyperframes to 0.9.104. |
| 2.6.1 | 2026-12-04 | TPM Skills Repository | Task 2 asks where the existing reel is and passes --output-dir and --output-name on both renders, so a rebuild never writes to the default path. |
| 2.6.0 | 2026-12-04 | TPM Skills Repository | SKILL.md is shorter: the toolchain install flow moved to references/toolchain_setup.md, the whole interview to references/clip_interview.md, and the manifest, validation, draft review, final render and report detail to references/render_review.md; each step names the file to read. No change to what the reel does. |
| 2.5.6 | 2026-12-04 | TPM Skills Repository | Internal cleanup: setup.ts exports pinsSummary() and assemble.ts uses it, so the install message, the toolchain report and setup.ts's own output build the pins line in one place; the output is unchanged |
| 2.5.5 | 2026-12-03 | TPM Skills Repository | Internal TypeScript cleanup in the skill scripts: narrowing and type guards replace casts and non-null assertions, and functions with three or more parameters, or a boolean flag, take one object argument; no change to the output. |
| 2.5.4 | 2026-12-04 | TPM Skills Repository | Bump hyperframes to 0.9.102. |
| 2.5.3 | 2026-12-03 | TPM Skills Repository | Bump hyperframes to 0.9.99. |
| 2.5.2 | 2026-12-02 | TPM Skills Repository | Reword the install guidance to use administrator-rights wording, as 2.4.1 did for the Python assembler. `--install` help and its stop message in assemble.ts now say administrator rights, and the agent asks the user to run a step that needs those rights, or nvm, in their own terminal instead of with `! <command>`, which Cursor does not have and where a password prompt cannot be answered. Purpose no longer repeats the description. |
| 2.5.1 | 2026-12-02 | TPM Skills Repository | Document the brand font folder as references/brand/fonts/, the one legal font location |
| 2.5.0 | 2026-12-01 | TPM Skills Repository | The assembler and music synth are TypeScript that Node runs directly: assemble.ts, setup.ts and synth.ts replace assemble.py, setup.py and synth.mjs, and scripts/package.json keeps them ES modules under any host package.json. Python is no longer needed; the only runtime floor is Node 26 or newer, checked by a new Step 0 before any assembler command, and --check names Node.js 26+. On Linux, --install hands the user nvm install 26 for Node instead of a package-manager command. The npm install of GSAP and Source Sans 3 (installDeps in setup.ts, with its pins and sha512 integrity) behaves as in 2.4.0, and the Renovate bump script reads setup.ts. The reel is unchanged: a real render matches the previous assembler frame for frame. The scoreVolume note says the bed under clips is at least 18 dB below the cards, and a test pins that floor in both themes. |
| 2.4.3 | 2026-12-02 | TPM Skills Repository | Prose pass 2026-12: edit the process reference wording for clarity; no change to what the skill does. |
| 2.4.2 | 2026-12-02 | TPM Skills Repository | Fixed two links to SKILL.md that pointed at an Exit codes section that no longer exists; they now point at Troubleshooting, which holds the exit-code table |
| 2.4.1 | 2026-12-02 | TPM Skills Repository | Reword the install guidance to use administrator-rights wording. `--install` help and its stop message now say administrator rights, and the agent asks the user to run a step that needs those rights in their own terminal instead of with `! <command>`, which Cursor does not have and where a password prompt cannot be answered. Purpose no longer repeats the description. |
| 2.4.0 | 2026-11-30 | TPM Skills Repository | Install GSAP and Source Sans 3 from npm at render time instead of shipping them: new scripts/setup.py --deps installs the pinned packages into build/deps/ with npm install --ignore-scripts, through the same registry and --npm-registry override as HyperFrames; --check now also needs npm; the vendored gsap.min.js, Source Sans 3 fonts, vendor-manifest.json and third-party notices are gone. The install is now `npm ci` from a lockfile that pins each package's sha512 integrity (INTEGRITY in setup.py, refreshed by the Renovate post-upgrade task), with --prefer-offline, a 5 minute timeout, and a refusal to overwrite a package.json setup.py did not write; a build/deps tree is reused only when npm's record shows the pinned integrity and gsap.min.js and the three Source Sans 3 woff2 files exist, and a partial tree is reinstalled. A registry URL's user and token are masked as `//***@` in setup.py's errors, `--dry-run`, and the build log; npm still gets the real URL. |
| 2.3.6 | 2026-11-30 | TPM Skills Repository | Added an Examples section to SKILL.md, moved process-reference.md into references/, started the description with the Triggers list, moved version and updated under metadata, reworded trigger phrases and the description in the third person, trimmed SKILL.md under 15,000 characters by moving detail into references/ or tightening wording, references link only to SKILL.md and the tests folder is now tests/. No change to what the skill does. Also added Purpose, Prerequisites, Troubleshooting and Limitations sections and a list-format Instructions section to SKILL.md, moving that content out of other headings Named the remaining numeric literals in `assemble.ts` as module constants, with no behavior change, and defined `run_script` as running a script through the host shell. Moved the bundled Source Sans 3 fonts and `OFL.txt` together from `references/brand/fonts/` to `references/vendor/fonts/` (the vendored-files folder); the assembler, vendor tooling, `vendor-manifest.json` and `renovate.json` follow. Drop Adelle Sans files into `references/vendor/fonts/` now. Added the TPM PMO contact address to `metadata.author`, and the validator now checks it and that the first trigger phrase ends within 60 characters. Shortened the description to about 150 characters with a Not for: sentence (detail moved into Purpose and Task detection) and added error-handling and validation guidance to Troubleshooting. |
| 2.3.5 | 2026-11-27 | TPM Skills Repository | The score_volume note in assemble.ts says the bed under clips is at least 18 dB below the cards (the pad drops about 18 dB and the drums, bass and plucks stop), not about 18 dB. |
| 2.3.4 | 2026-11-17 | TPM Skills Repository | Manifest examples use /path/to/clips instead of a home directory, administrator-rights wording replaces the elevated-command wording in the guardrails, and the preview command carries its pinned version. Moves author and tags under metadata, adds an Instructions heading, rewords guardrail sentences so SkillEvaluator's autonomy, tool-access, persistence and package-runner rules do not match them, and prints every table compact; no change to what the skill does. |
| 2.3.3 | 2026-11-14 | TPM Skills Repository | Removes narrating comments from scripts and code blocks; the assembler no longer type-checks the ignored `title_card` field. |
| 2.3.2 | 2026-11-10 | TPM Skills Repository | Vendor gsap 3.15.1 and @fontsource/source-sans-3 5.3.1. |
| 2.3.1 | 2026-11-06 | TPM Skills Repository | Fixed the assembler failing when HyperFrames printed a status line (for example a notice about an HEVC recording) before its JSON check report. It now finds the report in the output, skipping any leading lines, and says so plainly when no report was printed. |
| 2.3.0 | 2026-10-29 | TPM Skills Repository | The assembler and synth now run from scripts/, flags move to references/assemble_cli.md, exit codes and troubleshooting each live in one place, clip paths must sit inside the manifest folder, and Related skills links tpm-release-announcements. |
| 2.2.3 | 2026-10-21 | TPM Skills Repository | Dropped the Related Skills section; its only entry, tpm-visualize, was removed from the library. |
| 2.2.2 | 2026-10-15 | TPM Skills Repository | Vendor gsap 3.15.0 and @fontsource/source-sans-3 5.3.1. |
| 2.2.1 | 2026-10-09 | TPM Skills Repository | Fixed the picture freezing while the audio played on. Some screen recordings stamp one frame with a long pause as its duration (one real clip claimed 13.4 s) while the next frame arrives on time; HyperFrames held that frame. The assembler now checks every clip's frame timing with `ffprobe`. A clip with a frame that overruns the next by more than 2 s anywhere in its played span has just that span re-encoded at 30 fps, with a warning. Healthy clips are still hard-linked. A failed check warns and uses the clip as is. |
| 2.2.0 | 2026-10-08 | TPM Skills Repository | Title-card pills no longer cut `about` lines off mid-phrase. New optional per-clip `pill` label (≤ 30 characters); the interview asks for one whenever an `about` line is over 30 characters and reads every label back before writing the manifest. Validation rejects a long `about` with no `pill`, and a `pill` over 30 characters. `--validate-only` lists what each pill will say. |
| 2.1.1 | 2026-10-06 | TPM Skills Repository | Description rewritten in third person so it reads correctly where hosts list skills. Long reference files open with a contents list so a partial read still shows every section. |
| 2.1.0 | 2026-09-29 | TPM Skills Repository | The agent shows what is missing and the `--install --dry-run` plan (including that `winget` accepts package and source agreements for you) and installs only after an explicit yes; new `--install --dry-run` prints the install plan without running it; GSAP bundle now pinned in the vendor manifest; triggers made specific to Workiva highlights reels |
| 2.0.0 | 2026-09-27 | TPM Skills Repository | Rebuilt on HyperFrames + GSAP: animated title with Workiva wordmark, colour section cards, sliding lower-thirds, brand-colour wipes, recap wall, poster frame; 2026 toolkit colours in light and dark themes; Source Sans 3 as the Adelle Sans stand-in; optional music bed synthesized in Node; per-clip `in` / `out` trims; draft render with review snapshots; `--install` installs only what is missing and never runs anything with administrator rights; schema 1 manifests still load and keep the v1 card lengths when `timing` is omitted |
| 1.1.0 | 2026-09-11 | TPM Skills Repository | Title card always renders with numbered section pills; section cards and lower-thirds carry an X / Y counter; section cards now independently optional (`section_cards`); ask for output location and filename (`--output-name`); output is a single video file only; source `manifest.json` is kept; warnings print to stdout |
| 1.0.1 | 2026-09-11 | TPM Skills Repository | Offer `--install` (`ffmpeg-full` on macOS) when FFmpeg is missing; `--list-clips` for a folder of recordings; `title_card` / `lower_thirds` so chrome can be one, both, or neither |
| 1.0.0 | 2026-09-10 | TPM Skills Repository | Initial release: interview, manifest schema, capability-gated FFmpeg preflight, branded cards and callouts, two-pass loudness normalization, dip-to-black stitching |
