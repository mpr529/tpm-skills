# Clip interview

Companion to [`SKILL.md`](../SKILL.md#step-2--interview). Follow this whole file in Step 2, in order: the reel questions, the clips, then the output location.

## Reel questions

Ask for the reel title and the date once:

> "What should the reel be called, and what date should it carry?"

Ask for the look:

> "Light or dark theme? Light is the 2026 toolkit look (warm light background, Steel text); dark is a cinematic Dark Matter stage."

Default to `light` if they skip. Then ask which per-clip chrome to show:

> "Want lower-third callouts on the clips, section slides between clips, both, or neither?"

Map the answer to `lower_thirds` and `section_cards` (`true`/`false`). Default both to `true` if they skip. The title card and end slate always render.

Ask about music once, and default to off:

> "Want a music bed? It's synthesized for this reel, plays full on the cards, and ducks to a quiet bed under the clips. Off by default."

## Clips

Offer a folder **or** one file at a time:

> "Point me at a folder of recordings, or give me the files one by one."

If they name a folder:

```
node <path-to-this-skill>/scripts/assemble.ts --list-clips <folder>
```

That prints one absolute path per video in that folder (not nested subfolders), sorted by name. Confirm the list and the order with them. Then walk **each listed file** for creator and about — bulk import is the files, not the credits.

For each clip collect:

1. the local file path (`.mp4`, `.mov`, `.m4v`, `.webm`, `.mkv`)
2. **who created it**
3. **what it is about**
4. **its title-card pill label** — only when the `about` line is over 30 characters
5. optionally, a trim — where to start and stop, in seconds (`in`, `out`)

> "`onboarding.mov` — who created this clip, and what does it show? Should it play whole, or start and stop somewhere?"

The title card lists every clip as a numbered pill, and the end slate's recap card shows the same label; a pill holds **30 characters**. An `about` line of 30 characters or fewer is its own pill. For a longer one, ask for a short label before moving on, with a suggestion they can accept or change:

> "On the title card this clip gets a pill that fits 30 characters. 'Row labels column configuration in Data Transformation' is 54. Would 'Row labels column config' work, or what should it say?"

Rules for the interview:

- Do not proceed to the next clip until you have a named creator and an `about` line.
- Reject `"the team"`, `"us"`, or `"unknown"` as a creator. Ask for a person's name.
- Reject `"the new feature"` as an `about` line. Ask what the viewer will see.
- Suggest eight to twelve words for `about`; it becomes on-screen text and shrinks to fit its box.
- Confirm the clip order, and read back every pill label, before writing the manifest.

## Output location

Then ask where to save the finished video (default: the clips folder if they gave one, else `~/Desktop`) and what to call it (default `highlights.mp4`). Record them as `--output-dir` and `--output-name`.
