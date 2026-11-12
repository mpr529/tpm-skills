---
name: tpm-generate-frameworks-initiative-review
description: >-
  Builds the bi-weekly initiative review deck for one Frameworks initiative from live Jira, checks last review's focus against Jira when a previous deck exists, and builds the result in the Frameworks review folder in Google Drive as Google Slides. Asks for the initiative Jira key.
  Triggers: "generate frameworks initiative review", "frameworks initiative review deck", "initiative review deck for frameworks", "/tpm-generate-frameworks-initiative-review".
  Not for: a share-out for several named initiatives (use tpm-initiative-review) or the curated TPMO portfolio deck (use tpm-initiative-report).
version: 1.0.0
updated: 2026-11-03
author: TPM Skills Repository
tags: [tpm, frameworks, initiative-review, jira, google-slides, google-drive, pillar-review]
---

# tpm-generate-frameworks-initiative-review

Full human context and failure modes: [process-reference.md](process-reference.md).
Slide order, layout, and naming: [references/deck_contract.md](references/deck_contract.md).
Input shape for the builder: [references/review_data_format.md](references/review_data_format.md).
How to write each judgment field: [references/authoring_guide.md](references/authoring_guide.md).
Google Slides flow (create, send, check): [references/slides_flow.md](references/slides_flow.md).

## Task detection

Run this when a Frameworks TPM or initiative lead wants the initiative review deck for one initiative and can name its Jira key, or is willing to be asked for it.

Also run it in **finalize** mode when someone says a deck is ready to send ("finalize the TPMO-1436 deck", "clean up the template material") and gives its link: see Finalize below.

Do not run it for a share-out covering several named initiatives (`tpm-initiative-review`), the curated TPMO portfolio deck (`tpm-initiative-report`), or a written status report (`tpm-status-report`).

## Requirements

- Jira through the Atlassian MCP server (Claude Code: `mcp__atlassian__<tool>`, for example `mcp__atlassian__jira_batch_get_issues`; Cursor: the same tool name on the Atlassian MCP server). If it is missing or a Jira call fails, stop and tell the user. Do not build a deck from `test/fixtures/` or data left over from an earlier run.
- The Google Drive MCP and the Google Slides MCP, both signed in. The deck is built in Google Slides; there is no PPTX fallback. If either is missing, stop and tell the user.
- Node.js and Python 3. `<skill-dir>` below is this skill's folder, the one that contains this `SKILL.md`. The slide requests are written only by `<skill-dir>/scripts/slides_requests.js`. Nothing is installed.

## Write gate

Writes to **Google Drive** only: one new Google Slides file in the Frameworks initiative review folder (`https://drive.google.com/drive/folders/15aDKj11gMozTh4PjZfJjfConwG-7dy7X`, id `15aDKj11gMozTh4PjZfJjfConwG-7dy7X`), created with the Drive MCP `create_file` tool and filled through the Slides MCP, after the user confirms in Step 9 with an explicit yes. Nothing is created before that confirmation. The skill never overwrites, trashes, or shares a file. A deck with the same title is left alone and, if the user wants another, a new file is made. The skill reads Jira, the Drive folder, and the previous deck, but never writes to Jira. Finalize mode is the one exception to "never overwrites": after an explicit yes it edits the named deck in place, and only with the deletions and wording changes that `finalize_deck.py` lists. It never edits any other file.

## Steps

1. **Get the initiative key.** If the user did not give a Jira key, ask "Which initiative Jira key should I build the review for?" and stop until they answer. Take one key. Do not pick a key from a dashboard, a pillar, or a label.
2. **Confirm it is an Initiative.** Fetch the key with `jira_batch_get_issues`. If it is not an Initiative, say what it is and stop. Do not walk up to a parent or down into children.
3. **Resolve fields and the link type by name.** Call `jira_get_fields` and `jira_get_link_types`. Use the fallback field ids in [references/deck_contract.md](references/deck_contract.md#jira-fields) only when a name is missing or ambiguous, say so in the delivery note, and pass changed ids to the extractor with `--fields`. The changelog moves match fields by display name (`EAP Date`, `GA Date`, `Program Status`, `status`); if the site names them differently, add `eap_name`, `ga_name`, `rag_names` (a list) or `status_name` to the same file. The extractor warns when no changelog entry matched. An L2 is a `Contents` link on the initiative whose inward issue is an Epic.
4. **Fetch the initiative and its L2 epics together.** Call `jira_batch_get_issues` once with the initiative key plus every L2 key, `expand: "changelog"`, and the fields in the contract. The result is usually too large to read inline and is saved to a file; use that file path. If the result came back inline, write it unchanged to a temporary file. Do not paste or retype Jira data into a file. Check `failed` in the result: if any issue came back with an error such as "Jira authentication failed", fetch just those keys again in smaller batches and pass every result file to the extractor in Step 6.
5. **Set the dates and find the previous deck.** `GENERATED` is today's date (`date +%F`). Search the Frameworks folder with the Drive search tool (`search_files` on the claude.ai Google Drive connector) for Google Slides files whose title contains `<KEY> Initiative Review` with the folder id above as the parent. Decks are titled `<KEY> Initiative Review <YYYY-MM-DD>`; take the newest whose date is strictly before `GENERATED`, ignoring any other title.
   - With none, there is no previous review (`PRIOR_DATE` empty).
   - Otherwise `PRIOR_DATE` is that deck's date. Call `read_presentation` for it with `fields` `["slides.objectId","slides.pageElements.shape.text.textElements.textRun.content","slides.pageElements.table.tableRows.tableCells.text.textElements.textRun.content"]`, save the result unchanged to `$WORK/prior.json` (it is usually saved to a file for you; otherwise write it unchanged), and run `python3 <skill-dir>/scripts/prior_review.py "$WORK/prior.json"` to read the focus rows the leads committed to. If that exits 4, treat the deck as having no focus slide, tell the user, and continue without a prior review.
6. **Extract the Jira facts.**

   ```bash
   python3 <skill-dir>/scripts/extract_jira.py --initiative-key <KEY> --generated <GENERATED> [--prior-date <PRIOR_DATE>] [--fields fields.json] --out "$WORK/extract.json" <result files>
   ```

   Exit 3 lists missing keys: fetch them and run again. Exit 2 means the input is not usable: fix it or stop. Read `extract.json`: capabilities, `baseline_date`, and `signals`.

7. **Write the authored file.** Write `$WORK/review.json` in the shape of [references/review_data_format.md](references/review_data_format.md), following [references/authoring_guide.md](references/authoring_guide.md). Every sentence must trace to Jira content or `signals`. Leave the leads' own answers as placeholders. If a prior review exists, fill `prior.rows` from the prior focus rows and set each `outcome` from Jira evidence only; use `[Confirm]` when Jira shows none.
8. **Build the Slides requests.**

   ```bash
   node <skill-dir>/scripts/slides_requests.js --extract "$WORK/extract.json" --authored "$WORK/review.json" --out-dir "$WORK/slides"
   ```

   - If it exits 1, fix each `slides_requests:` line in `review.json` and run it again. Do not edit the script to get past a validation error.
   - Do not write Slides requests by hand and do not build the deck from another library.
   - Keep the slide list and the `warning` lines it prints for the delivery note.

9. **Confirm, then create the deck.** Tell the user the deck title (`title` in `$WORK/slides/plan.json`, `<KEY> Initiative Review <GENERATED>`) and its slide count. If the folder search showed a deck with that title, say so and that this run adds another file and never replaces it. Ask "Create this Google Slides deck in the Frameworks review folder?" and wait for a yes. Then follow [references/slides_flow.md](references/slides_flow.md) with `parentId` `15aDKj11gMozTh4PjZfJjfConwG-7dy7X`: create the empty deck, send every `batch-NN.json` in order, delete the starting slide, and check each slide's thumbnail. Then add the speaker notes: read the deck with `read_presentation` and field mask `slides.objectId,slides.slideProperties.notesPage.notesProperties.speakerNotesObjectId`, take the notes object id of the slide named in `$WORK/slides/speaker-notes.json`, and send `insertText` with that file's `text` into it. These notes tell leads how to clear the template material.
10. **Report.** Give the Google Slides link, one line per slide from the flow's check step, the key and date in the file name, whether a previous deck (with its date) was used, any health that is unset, stale status updates, the Roboto-for-Adelle-Sans swap, and a reminder that every yellow item (bracketed boxes and the "draft from Jira" lines) is for the leads to resolve before the review, and that saying "finalize the deck" with its link cleans up the template material afterwards. Say a slide was viewed only when its thumbnail was opened in this run.

## Finalize

For a deck whose leads say it is ready. The deck marks every open item with a pale yellow fill and, on bracketed boxes, a purple `TO DO` tag; a lead clears the yellow when they confirm a draft.

1. **Read the deck.** Call `read_presentation` with the deck id and field mask `slides.objectId,slides.pageElements.objectId,slides.pageElements.shape.shapeProperties,slides.pageElements.shape.text.textElements.textRun.content,slides.pageElements.table.tableRows.tableCells.tableCellProperties,slides.pageElements.table.tableRows.tableCells.text.textElements.textRun.content`. Save the result to `$WORK/deck.json` unchanged.
2. **Report.** Run `python3 <skill-dir>/scripts/finalize_deck.py --deck "$WORK/deck.json" --out "$WORK/cleanup.json"`. Show the user the per-slide list: items that need a lead (drafts still yellow, text with brackets) and the unfilled boxes and intro note that the cleanup would delete. Do not touch a draft or bracket item; tell the user which leads still have them.
   If the user wants the yellow cleared for them rather than by each lead, add `--clear-yellow`. It turns every listed draft white, drops its dashed outline and its "TO DO confirm or delete" tag, and keeps the text. Say plainly that anything a lead never looked at will lose its yellow too, so the list you show is the last check. Bracketed text stays flagged.
3. **Confirm, then clean.** Ask "Apply this cleanup to the deck?" (with `--clear-yellow`: "Clear the yellow on these N items and apply the cleanup?") and wait for an explicit yes. Then send `$WORK/cleanup.json` as one `update_presentation` call to that deck. It deletes unfilled boxes and the intro "Before you send" note, replaces the template wording (the footer clause, the "· draft" column labels), and with `--clear-yellow` also clears the yellow.
4. **Check.** Read the deck again and run the script with `--strict`. Exit 3 means a lead still has something open; list it. Report the link, what was deleted, and what remains. Say a slide was viewed only when its thumbnail was opened in this run.

## Quality rules

- No Jira key means no deck. No Jira access means no deck. No Drive or Slides MCP means no deck.
- Every request sent to Slides comes from a `batch-NN.json` that `scripts/slides_requests.js` wrote from `extract.json` and `review.json`. No hand-written requests, no hand edits to the deck.
- The file name and the Drive title are `<KEY> Initiative Review <YYYY-MM-DD>` (the generation date), and every slide footer shows the key and that date.
- Health text is the stored Program Status RAG. An unset value shows "–". The initiative pill is the initiative's own RAG; with none, it is the worst in-progress capability and says "(computed)".
- Every Critical or At Risk capability has a `why` with tags from the fixed list and text drawn from its status update, blockers or risks. On Track and other capabilities get no `why`.
- Every Jira key on a slide links to its issue when the extract has a `jira_base_url`; `scripts/slides_requests.js` adds the links. Each drafted sentence restates one Jira source and never joins facts from two issues.
- Slide 1 is the fixed "How to use this deck" slide and is never edited per initiative. The "Moved since" window on the status slide starts at the previous deck's date, or 14 days before the generation date when there is no previous deck.
- The last-review slide appears only when a previous deck was found. A prior outcome other than `[Confirm]` cites Jira evidence in `happened`. A `Dropped` outcome is never inferred.
- A row that is Not done carries into the next-2-weeks rows with its `carried` count increased by one.
- Draft content is labeled "draft from Jira" on the slide. Placeholders for the leads stay in brackets. Do not invent a risk, theme, owner or date.
- Nothing is created in Drive before the user confirms in Step 9, and an existing file is never overwritten.
- The deck uses only the Workiva palette; `scripts/slides_requests.js` enforces it.
