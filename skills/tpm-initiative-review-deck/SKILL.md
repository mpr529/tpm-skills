---
name: tpm-initiative-review-deck
description: >-
  Triggers: "initiative review deck", "generate initiative review", "bi-weekly initiative
  review", "prepare the initiative review for TPMO", "/tpm-initiative-review-deck". Builds the
  bi-weekly initiative review deck for one TPMO initiative from live Jira, checks last review's
  focus against Jira when a previous deck exists, and builds the result as Google Slides in the
  Google Drive folder the user gives. Asks for the initiative ticket (TPMO-XXXX) and the Drive
  folder link. Can add a cross-team asks pre-read slide from the P&T Pillar to Pillar Asks List.
  Not for: a stakeholder share-out of several named initiatives (no skill in this library covers
  that), the curated TPMO portfolio deck (use tpm-initiative-report), a pillar leadership review
  (use tpm-pillar-review-deck) or a written program status report (use tpm-status-report).
version: 1.3.2
updated: 2026-11-24
metadata:
  author: TPM Skills Repository
  tags: [tpm, initiative-review, jira, google-slides, google-drive, pillar-review]
  version: "1.3.2"
  updated: "2026-11-24"
---

# tpm-initiative-review-deck

Full human context and failure modes: [process-reference.md](references/process-reference.md). Slide order, layout, and naming: [references/deck_contract.md](references/deck_contract.md). Input shape for the builder: [references/review_data_format.md](references/review_data_format.md). How to write each judgment field: [references/authoring_guide.md](references/authoring_guide.md). Google Slides flow (create, send, check): [references/slides_flow.md](references/slides_flow.md). Cross-team asks slide (optional): [references/cross_team_asks.md](references/cross_team_asks.md).

## Task detection

Run this when a TPM or initiative lead wants the initiative review deck for one TPMO initiative and can name its Jira key and the Google Drive folder the deck should go in, or is willing to be asked for them.

Also run it in **finalize** mode when someone says a deck is ready to send ("finalize the TPMO-1436 deck", "clean up the template material") and gives its link: see Finalize below.

Do not run it for a share-out covering several named initiatives (no skill in this library covers that), the curated TPMO portfolio deck (`tpm-initiative-report`), or a written status report (`tpm-status-report`).

## Requirements

- Jira through the Atlassian MCP server (Claude Code: `mcp__atlassian__<tool>`, for example `mcp__atlassian__jira_batch_get_issues`; Cursor: the same tool name on the Atlassian MCP server). If it is missing or a Jira call fails, stop and tell the user. Do not build a deck from `tests/fixtures/` or data left over from an earlier run.
- The Google Drive MCP and the Google Slides MCP, both signed in. The deck is built in Google Slides; there is no PPTX fallback. If either is missing, stop and tell the user.
- Optional: the Google Sheets MCP tools `get_values` and `get_spreadsheet` (Claude Code: the claude.ai Google Sheets connector, for example `mcp__<connector id>__get_values`; Cursor: the same tool names on the Google Sheets MCP server), read-only. They serve the Heads Up risk ledger ([references/heads_up.md](references/heads_up.md)) and the cross-team asks slide (the P&T Pillar to Pillar Asks List). Without them, or when the initiative is not enrolled in Heads Up, build without the risk slide (and say so) and skip the asks part of Step 6.
- Node.js and Python 3. `<skill-dir>` below is this skill's folder, the one that contains this `SKILL.md`. The slide requests are written only by `<skill-dir>/scripts/slides_requests.js`. Nothing is installed.

## Write gate

Writes to **Google Drive** only: one new Google Slides file in the folder the user gave in Step 1 (`FOLDER_ID`), created with the Drive MCP `create_file` tool and filled through the Slides MCP, after the user confirms in Step 9 with an explicit yes. Nothing is created before that confirmation, and the skill never overwrites, trashes, or shares a file; a deck with the same title is left alone and a new file is made. It reads Jira, the Drive folder, the previous deck and the asks list, and never writes to Jira or the asks list. Finalize mode is the one exception to "never overwrites": on a deck the user names, it edits that deck in place, and only with the changes `finalize_deck.py` writes.

## Available Scripts

| Script | Purpose |
| --- | --- |
| [`scripts/extract_jira.py`](scripts/extract_jira.py) | Normalizes saved Jira batch-get results into the capability data the deck builder reads |
| [`scripts/extract_asks.py`](scripts/extract_asks.py) | Picks the cross-team asks that touch the initiative and flags the ones that are slipping |
| [`scripts/heads_up.py`](scripts/heads_up.py) | Selects and ranks the Heads Up risks that belong in the deck |
| [`scripts/prior_review.py`](scripts/prior_review.py) | Reads the "next 2 weeks" focus rows out of the previous review deck |
| [`scripts/slides_requests.js`](scripts/slides_requests.js) | Builds the Google Slides requests for the review deck |
| [`scripts/slides_api.js`](scripts/slides_api.js) | Drawing helper the builder uses (identical copy in each Slides skill) |
| [`scripts/finalize_deck.py`](scripts/finalize_deck.py) | Builds the cleanup requests for a finished deck and reports what was uncertain |

## Instructions

1. **Get the initiative key and the output folder.** Both are required. If either is missing, ask in one message "Which initiative ticket (TPMO-XXXX) should I build the review for, and which Google Drive folder (link) should the deck go in?" and stop until they answer. The key must match `^TPMO-\d+$` before it goes into any Drive query, and the folder must be a Drive folder link, confirmed with `get_file_metadata` (`mimeType` a folder, `trashed` false, `capabilities.canAddChildren` true). Never fall back to a default folder or My Drive root. Checks: [references/step_details.md](references/step_details.md#step-1-get-the-initiative-key-and-the-output-folder).
2. **Confirm it is an Initiative.** Fetch the key with `jira_batch_get_issues`. If it is not an Initiative, say what it is and stop. Do not walk up to a parent or down into children.
3. **Resolve fields and the link type by name.** Call `jira_get_fields` and `jira_get_link_types`. Use the fallback field ids in [references/deck_contract.md](references/deck_contract.md#jira-fields) only when a name is missing or ambiguous, say so in the delivery note, and pass changed ids to the extractor with `--fields`. An L2 is a `Contents` link on the initiative whose inward issue is an Epic. Changelog field names and overrides: [references/step_details.md](references/step_details.md#step-3-resolve-fields-and-the-link-type-by-name).
4. **Fetch the initiative and its L2 epics together.** Call `jira_batch_get_issues` once with the initiative key plus every L2 key, `expand: "changelog"`, and the fields in the contract. The result is usually too large to read inline and is saved to a file; use that file path. If the result came back inline, write it unchanged to a temporary file. Do not paste or retype Jira data into a file. Check `failed` in the result: if any issue came back with an error such as "Jira authentication failed", fetch just those keys again in smaller batches and pass every result file to the extractor in Step 6.
5. **Set the dates and find the previous deck.** `GENERATED` is today's date (`date +%F`). Search the output folder for Google Slides files titled `<KEY> Initiative Review <YYYY-MM-DD>` and take the newest whose date is strictly before `GENERATED`; with none, `PRIOR_DATE` is empty. Otherwise read that deck with `read_presentation`, save it unchanged to `$WORK/prior.json`, and run `python3 <skill-dir>/scripts/prior_review.py "$WORK/prior.json"`; if it exits 4, continue without a prior review and tell the user. Fields and search details: [references/step_details.md](references/step_details.md#step-5-set-the-dates-and-find-the-previous-deck).
6. **Extract the Jira facts.** Run `python3 <skill-dir>/scripts/extract_jira.py --initiative-key <KEY> --generated <GENERATED> [--prior-date <PRIOR_DATE>] [--fields fields.json] --out "$WORK/extract.json" <result files>`. Exit 3 lists missing keys: fetch them and run again. Exit 2 means the input is not usable. Read `extract.json` and keep each `extract_jira: warning:` line for the delivery note. Two optional parts follow, and the full commands for both are in [references/step_details.md](references/step_details.md#step-6-extract-the-jira-facts):
   - **Cross-team asks:** when the user wants the asks slide, read the `Asks` tab with `get_values`, run `extract_asks.py` with `--list-tickets`, fetch the printed tickets from Jira, and run it again to write `asks.json`. If it exits 2, build without `--asks`. Never write to the asks list.
   - **Heads Up risks:** read the `Ledgers` and `Risks` tabs with `get_values`, run `heads_up.py` to write `heads_up.json`, and set `heads_up` on themes and `why` entries as [references/heads_up.md](references/heads_up.md#writing-the-matches) says. If a read fails or the script exits 2, continue without it. Never write to the ledger.
7. **Write the authored file.** Write `$WORK/review.json` in the shape of [references/review_data_format.md](references/review_data_format.md), following [references/authoring_guide.md](references/authoring_guide.md). Every sentence must trace to Jira content or `signals`. Leave the leads' own answers as placeholders. If a prior review exists, fill `prior.rows` from the prior focus rows and set each `outcome` from Jira evidence only; use `[Confirm]` when Jira shows none. With `asks.json`, also write `ask_points` for every red or orange ask on the slide, as [references/authoring_guide.md](references/authoring_guide.md#ask_points-and-ask_short) says.
8. **Build the Slides requests.** Run `node <skill-dir>/scripts/slides_requests.js --extract "$WORK/extract.json" --authored "$WORK/review.json" [--asks "$WORK/asks.json"] --out-dir "$WORK/slides" [--heads-up "$WORK/heads_up.json"]`. If it exits 1, fix each `slides_requests:` line in `review.json` and run it again; an `asks` or `heads_up.` line means that data file is wrong, not `review.json`. Do not edit the script, write Slides requests by hand, or use another library. Keep the slide list and the `warning` lines for the delivery note.
9. **Confirm, then create the deck.** Tell the user the deck title (`title` in `$WORK/slides/plan.json`) and its slide count, and say when the folder already holds a deck with that title (this run adds another file and never replaces it). Ask "Create this Google Slides deck in <folder name>?" and wait for a yes. Then follow [references/slides_flow.md](references/slides_flow.md) with `parentId` `FOLDER_ID` and add the speaker notes from `$WORK/slides/speaker-notes.json`.
10. **Report.** Give the Google Slides link, one line per slide from the flow's check step, the key and date in the file name, whether a previous deck was used, any unset health, whether Heads Up was read, stale status updates, and every `extract_jira: warning:` and `extract_asks: warning:` line (with each asks flag's meaning). Remind the user that every yellow item is for the leads to resolve before the review, and that "finalize the deck" with its link clears the yellow afterwards. Say a slide was viewed only when its thumbnail was opened in this run. Full list: [references/step_details.md](references/step_details.md#step-10-report).

## Finalize

For a deck whose leads say it is ready ("finalize the deck", "run cleanup"). Asking is the go-ahead, with no second confirmation. Read the deck with `read_presentation` into `$WORK/deck.json`, run `python3 <skill-dir>/scripts/finalize_deck.py --deck "$WORK/deck.json" --out "$WORK/cleanup.json"` (exit 4 means it is not an initiative review deck: stop), say in one line what it is about to change, send `cleanup.json` as one `update_presentation` call, and report in your reply what was cleared without sign-off and what bracketed text is left for a lead. Fields, behavior, and the `--strict` check: [references/step_details.md](references/step_details.md#finalize).

## Examples

**Example 1: New review deck**

- Request: "Prepare the initiative review for TPMO-9001; the Drive folder is <link>."
- Result: Pulls the initiative, its capabilities and epics from Jira, checks last review's focus against Jira when a previous deck exists, and builds the Slides deck in the given folder.

**Example 2: Finalize**

- Request: "Finalize the TPMO-9001 deck." with its link.
- Result: Runs finalize mode with no second confirmation: clears the yellow fill and `TO DO` tags in one pass, then reports what was cleared without sign-off and which bracketed text is left for a lead.

## Quality rules

- No Jira key means no deck. No output folder link means no deck. No Jira access means no deck. No Drive or Slides MCP means no deck.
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
- The cross-team asks slide shows only what `scripts/extract_asks.py` read from the asks list and Jira. Every red or orange ask on it has an `ask_points` talking point; other flags get none. Nothing is written to the asks list or to Jira.
