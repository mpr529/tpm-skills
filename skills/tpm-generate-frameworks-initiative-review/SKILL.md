---
name: tpm-generate-frameworks-initiative-review
description: >-
  Builds the bi-weekly initiative review deck for one Frameworks initiative from live Jira, checks last review's focus against Jira when a previous deck exists, and uploads the result to the Frameworks review folder in Google Drive as Google Slides. Asks for the initiative Jira key.
  Triggers: "generate frameworks initiative review", "frameworks initiative review deck", "initiative review deck for frameworks", "/tpm-generate-frameworks-initiative-review".
  Not for: a share-out for several named initiatives (use tpm-initiative-review) or the curated TPMO portfolio deck (use tpm-initiative-report).
version: 1.0.0
updated: 2026-11-03
author: TPM Skills Repository
tags: [tpm, frameworks, initiative-review, jira, google-slides, google-drive, pptx, pillar-review]
---

# tpm-generate-frameworks-initiative-review

Full human context and failure modes: [process-reference.md](process-reference.md).
Slide order, layout, and naming: [references/deck_contract.md](references/deck_contract.md).
Input shape for the generator: [references/review_data_format.md](references/review_data_format.md).
How to write each judgment field: [references/authoring_guide.md](references/authoring_guide.md).

## Task detection

Run this when a Frameworks TPM or initiative lead wants the initiative review deck for one initiative and can name its Jira key, or is willing to be asked for it.

Do not run it for a share-out covering several named initiatives (`tpm-initiative-review`), the curated TPMO portfolio deck (`tpm-initiative-report`), or a written status report (`tpm-status-report`).

## Requirements

- Jira through the Atlassian MCP server (Claude Code: `mcp__atlassian__<tool>`, for example `mcp__atlassian__jira_batch_get_issues`; Cursor: the same tool name on the Atlassian MCP server). If it is missing or a Jira call fails, stop and tell the user. Do not build a deck from `test/fixtures/` or data left over from an earlier run.
- Node.js and Python 3. `<skill-dir>` below is this skill's folder, the one that contains this `SKILL.md`. The deck is built only by `<skill-dir>/scripts/generate.js` with the PptxGenJS bundle vendored at `<skill-dir>/references/vendor/pptxgenjs/`. Do not write your own PptxGenJS program, `npm install pptxgenjs`, or load it from a CDN.
- For the Drive steps: `rclone` with a remote named `gdrive-full` that has full Drive scope, signed in once (`brew install rclone`, then `rclone config create gdrive-full drive scope=drive`). The review folder is shared, not created by rclone, so a `drive.file` remote cannot see it and lists it as empty; `drive_folder.py` refuses such a remote. Use a separate remote so a `drive.file` remote that other skills use keeps working, or point at another one with `FRAMEWORKS_REVIEW_RCLONE_REMOTE`. Without rclone, skip the Drive steps: the deck is still built and saved locally, and there is no last-review slide.

## Write gate

Writes to **Google Drive** only: one Google Slides file in the Frameworks initiative review folder (`https://drive.google.com/drive/folders/15aDKj11gMozTh4PjZfJjfConwG-7dy7X`), uploaded by `scripts/drive_folder.py upload` after the user approves in Step 9. Nothing is uploaded before that approval. Re-running for the same key and date replaces that file in place and keeps its link. The approval prompt says so when `drive_folder.py check` found an existing file. The skill reads Jira and the Drive folder but never writes to Jira.

## Steps

1. **Get the initiative key.** If the user did not give a Jira key, ask "Which initiative Jira key should I build the review for?" and stop until they answer. Take one key. Do not pick a key from a dashboard, a pillar, or a label.
2. **Confirm it is an Initiative.** Fetch the key with `jira_batch_get_issues`. If it is not an Initiative, say what it is and stop. Do not walk up to a parent or down into children.
3. **Resolve fields and the link type by name.** Call `jira_get_fields` and `jira_get_link_types`. Use the fallback field ids in [references/deck_contract.md](references/deck_contract.md#jira-fields) only when a name is missing or ambiguous, say so in the delivery note, and pass changed ids to the extractor with `--fields`. An L2 is a `Contents` link on the initiative whose inward issue is an Epic.
4. **Fetch the initiative and its L2 epics together.** Call `jira_batch_get_issues` once with the initiative key plus every L2 key, `expand: "changelog"`, and the fields in the contract. The result is usually too large to read inline and is saved to a file; use that file path. If the result came back inline, write it unchanged to a temporary file. Do not paste or retype Jira data into a file. Check `failed` in the result: if any issue came back with an error such as "Jira authentication failed", fetch just those keys again in smaller batches and pass every result file to the extractor in Step 6.
5. **Set the dates and find the previous deck.** `GENERATED` is today's date (`date +%F`). When Drive is available:

   ```bash
   python3 <skill-dir>/scripts/drive_folder.py fetch --key <KEY> --before <GENERATED> --dest "$WORK/prior"
   ```

   It prints `{"found": false}` when no earlier deck exists; then there is no previous review (`PRIOR_DATE` empty). Otherwise it prints the deck's `date` and downloaded `path`. Run `python3 <skill-dir>/scripts/prior_review.py <path>` to read the focus rows the leads committed to. If that exits 4, treat the deck as having no focus slide, tell the user, and continue without a prior review.

6. **Extract the Jira facts.**

   ```bash
   python3 <skill-dir>/scripts/extract_jira.py --initiative-key <KEY> --generated <GENERATED> [--prior-date <PRIOR_DATE>] [--fields fields.json] --out "$WORK/extract.json" <result files>
   ```

   Exit 3 lists missing keys: fetch them and run again. Exit 2 means the input is not usable: fix it or stop. Read `extract.json`: capabilities, `baseline_date`, and `signals`.

7. **Write the authored file.** Write `$WORK/review.json` in the shape of [references/review_data_format.md](references/review_data_format.md), following [references/authoring_guide.md](references/authoring_guide.md). Every sentence must trace to Jira content or `signals`. Leave the leads' own answers as placeholders. If a prior review exists, fill `prior.rows` from the prior focus rows and set each `outcome` from Jira evidence only; use `[Confirm]` when Jira shows none.
8. **Build the deck.**

   ```bash
   node <skill-dir>/scripts/generate.js --extract "$WORK/extract.json" --authored "$WORK/review.json" --out "$WORK/<KEY> Initiative Review <GENERATED>.pptx"
   ```

   - If it exits 1, fix each `generate:` line in `review.json` and run it again. Do not edit the script to get past a validation error.
   - If it reports the vendored bundle is missing, stop and tell the user to reinstall this skill.
   - Keep the slide list and `warning` lines for the delivery note.
   - Render the PPTX to PDF with LibreOffice (`soffice --headless --convert-to pdf`) and look at the pages for text that overflows its box. If no converter is available, say the visual check was skipped; do not report slides as viewed.

9. **Ask before uploading.** Tell the user the deck is built, and run `python3 <skill-dir>/scripts/drive_folder.py check --key <KEY> --date <GENERATED>`. Ask "Upload `<KEY> Initiative Review <GENERATED>` to the Frameworks review folder as Google Slides?" and add "This replaces the existing file." when `exists` is true. Upload only on a clear yes:

   ```bash
   python3 <skill-dir>/scripts/drive_folder.py upload "<deck>.pptx" --key <KEY> --date <GENERATED>
   ```

   If the user declines, rclone is missing, or the upload fails, give the local PPTX path and the reason. Drive exit codes are in the script header.

10. **Report.** Give the Google Slides link (or the local path), one line per slide, the key and date in the file name, whether a previous deck (with its date) was used, any health that is unset, stale status updates, and a reminder that the bracketed boxes and the "draft from Jira" lines are for the leads to confirm before the review.

## Quality rules

- No Jira key means no deck. No Jira access means no deck.
- The file name and the Drive title are `<KEY> Initiative Review <YYYY-MM-DD>` (the generation date), and every slide footer shows the key and that date.
- Health text is the stored Program Status RAG. An unset value shows "–". The initiative pill is the initiative's own RAG; with none, it is the worst in-progress capability and says "(computed)".
- Every Critical or At Risk capability has a `why` with tags from the fixed list and text drawn from its status update, blockers or risks. On Track and other capabilities get no `why`.
- Slide 1's "Moved since" window starts at the previous deck's date, or 14 days before the generation date when there is no previous deck.
- The last-review slide appears only when a previous deck was found. A prior outcome other than `[Confirm]` cites Jira evidence in `happened`. A `Dropped` outcome is never inferred.
- A row that is Not done carries into the next-2-weeks rows with its `carried` count increased by one.
- Draft content is labeled "draft from Jira" on the slide. Placeholders for the leads stay in brackets. Do not invent a risk, theme, owner or date.
- No Drive write happens before the user approves Step 9.
- The deck uses only the Workiva palette; `scripts/generate.js` enforces it.
