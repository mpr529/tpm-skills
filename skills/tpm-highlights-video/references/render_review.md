# Manifest, validation, draft review and final render

Companion to [SKILL.md](../SKILL.md#step-3--write-the-manifest). Follow this for Task 1 Steps 3 to 7 and the matching Task 2 steps. Every flag is in `assemble_cli.md`; manifest fields and the example manifest are in `highlights_edit.md` section 7.

## Step 3: write the manifest

Write `manifest.json` next to the clips (or in a folder the user names). `timing` and `audio` default inside the assembler if omitted. The assembler never rewrites this file.

The field list and a complete example manifest are in "7. Manifest field reference" in `references/highlights_edit.md`. Each clip needs `file`, `created_by` and `about`; add `pill`, `in` and `out` only as collected in Step 2.

Use absolute paths to clips inside the folder that holds `manifest.json`; the assembler rejects a clip outside that folder. Write text exactly as typed; the assembler HTML-escapes it, so special characters are safe. Leave `pill` out when the `about` line already fits in 30 characters.

## Step 4: validate

```
node <path-to-this-skill>/scripts/assemble.ts --manifest <path>/manifest.json --validate-only
```

Exit `3` lists every problem at once; fix them together. If the list includes `created_by is required` or `about is required`, ask; never invent a name or write "Unknown". A trim past the end of a recording is reported here too. `too long for its title-card pill` or `the title-card pill holds 30` means a clip needs a shorter `pill` label: ask the user for it.

On success, the run prints the text each title-card pill will show. Show that list to the user before rendering.

## Step 5: render a draft and review it

```
node <path-to-this-skill>/scripts/assemble.ts --manifest <path>/manifest.json --output-dir DIR --output-name NAME --quality draft --snapshots --force
```

The draft renders fast and writes one PNG per key moment to `DIR/snapshots/` (title, every section card, every lower-third, end slate). **Open and look at every snapshot.** Check for text that is cut off or crowded, a lower-third covering the important part of a recording, and a wrong name or date.

- If an `about` line is too long to read comfortably, shorten it with the user and re-run the draft.
- If a lower-third hides something important, offer a trim or `lower_thirds: false`.
- Report anything you cannot fix from the manifest; never edit the generated HTML.

`--force` is fine here because the draft replaces your own draft. Do not use it over a file the user made unless they ask.

## Step 6: render the final reel

```
node <path-to-this-skill>/scripts/assemble.ts --manifest <path>/manifest.json --output-dir DIR --output-name NAME --force
```

Delivery quality extracts video frames as PNG so small UI text stays crisp. Every render, draft or delivery, bakes a settled title frame in as frame 0 and embeds it as cover art so thumbnails aren't blank; the fly-in that follows is unchanged. A draft re-encodes with a fast preset, so it stays quick; a delivery render re-encodes at the final settings.

The run prints the absolute path of the output file as the **last line of stdout**. Read that line; do not guess the path. If a render fails, fix the cause and re-run the same command.

## Step 7: report

Tell the user:

- the path to the output video, its duration, the theme, and whether music is on
- the timestamped rundown (clip order, attribution, chapter times)
- every `warning:` line the assembler printed (silent clip, loudness fallback, re-timed clip, check warnings)
- that the brand font is Source Sans 3 standing in for Adelle Sans, if `--check` said so

Offer to open the file, and open it only after the user says yes.
