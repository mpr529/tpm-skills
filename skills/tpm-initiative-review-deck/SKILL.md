---
name: tpm-initiative-review-deck
description: >-
  Builds the bi-weekly initiative review deck for one TPMO initiative from live Jira, checks last review's focus against Jira when a previous deck exists, and builds the result as Google Slides in the Google Drive folder the user gives. Asks for the initiative ticket (TPMO-XXXX) and the Drive folder link. Can add a cross-team asks pre-read slide from the P&T Pillar to Pillar Asks List.
  Triggers: "initiative review deck", "generate initiative review", "bi-weekly initiative review", "prepare the initiative review for TPMO", "/tpm-initiative-review-deck".
  Not for: a stakeholder share-out of several named initiatives (no skill in this library covers that), the curated TPMO portfolio deck (use tpm-initiative-report), a pillar leadership review (use tpm-pillar-review-deck) or a written program status report (use tpm-status-report).
version: 1.3.1
updated: 2026-11-20
metadata:
  author: TPM Skills Repository
  tags: [tpm, initiative-review, jira, google-slides, google-drive, pillar-review]
---

# tpm-initiative-review-deck

Full human context and failure modes: [process-reference.md](process-reference.md). Slide order, layout, and naming: [references/deck_contract.md](references/deck_contract.md). Input shape for the builder: [references/review_data_format.md](references/review_data_format.md). How to write each judgment field: [references/authoring_guide.md](references/authoring_guide.md). Google Slides flow (create, send, check): [references/slides_flow.md](references/slides_flow.md). Cross-team asks slide (optional): [references/cross_team_asks.md](references/cross_team_asks.md).

## Task detection

Run this when a TPM or initiative lead wants the initiative review deck for one TPMO initiative and can name its Jira key and the Google Drive folder the deck should go in, or is willing to be asked for them.

Also run it in **finalize** mode when someone says a deck is ready to send ("finalize the TPMO-1436 deck", "clean up the template material") and gives its link: see Finalize below.

Do not run it for a share-out covering several named initiatives (no skill in this library covers that), the curated TPMO portfolio deck (`tpm-initiative-report`), or a written status report (`tpm-status-report`).

## Requirements

- Jira through the Atlassian MCP server (Claude Code: `mcp__atlassian__<tool>`, for example `mcp__atlassian__jira_batch_get_issues`; Cursor: the same tool name on the Atlassian MCP server). If it is missing or a Jira call fails, stop and tell the user. Do not build a deck from `test/fixtures/` or data left over from an earlier run.
- The Google Drive MCP and the Google Slides MCP, both signed in. The deck is built in Google Slides; there is no PPTX fallback. If either is missing, stop and tell the user.
- Optional: the Google Sheets MCP tools `get_values` and `get_spreadsheet` (Claude Code: the claude.ai Google Sheets connector, for example `mcp__<connector id>__get_values`; Cursor: the same tool names on the Google Sheets MCP server), to read the Heads Up risk ledger ([references/heads_up.md](references/heads_up.md)). It is read-only. Without it, or when the initiative is not enrolled in Heads Up, the deck is built without the risk slide and says so.
- Node.js and Python 3. `<skill-dir>` below is this skill's folder, the one that contains this `SKILL.md`. The slide requests are written only by `<skill-dir>/scripts/slides_requests.js`. Nothing is installed.
- Optional, for the cross-team asks slide: the Google Sheets MCP, used read-only on the P&T Pillar to Pillar Asks List. Claude Code: `mcp__google-sheets__get_values`. Cursor: `get_values` on the Google Sheets MCP server. Without it, or when the user does not want the slide, skip the asks part of Step 6 and build without `--asks`.

## Write gate

Writes to **Google Drive** only: one new Google Slides file in the folder the user gave in Step 1 (`FOLDER_ID`), created with the Drive MCP `create_file` tool and filled through the Slides MCP, after the user confirms in Step 9 with an explicit yes. Nothing is created before that confirmation. The skill never overwrites, trashes, or shares a file. A deck with the same title is left alone and, if the user wants another, a new file is made. The skill reads Jira, the Drive folder, the previous deck and, for the asks slide, the asks list, but never writes to Jira or to the asks list. Finalize mode is the one exception to "never overwrites": when the user asks for it on a named deck, it edits that deck in place, and only with the fill, tag, note and wording changes that `finalize_deck.py` writes. It never edits any other file.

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

1. **Get the initiative key and the output folder.** Both are required input. If either is missing, ask in one message "Which initiative ticket (TPMO-XXXX) should I build the review for, and which Google Drive folder (link) should the deck go in?" and stop until they answer. Take one key and check it matches `^TPMO-\d+$` before it goes into any Drive query; otherwise ask again. Do not pick it from a dashboard, a pillar, or a label. Take the folder id from the link (`https://drive.google.com/drive/folders/<FOLDER_ID>`, optionally ending in `?usp=...`); a link that is not a Drive folder link (a file, a Doc, a shortcut) is not accepted, so ask again. Confirm the folder with the Drive `get_file_metadata` tool: `mimeType` must be `application/vnd.google-apps.folder`, `trashed` false, and `capabilities.canAddChildren` true (a folder you can add to often has `canEdit` false, so do not test `canEdit`). If not, say so and stop. Never fall back to a default folder or My Drive root.
2. **Confirm it is an Initiative.** Fetch the key with `jira_batch_get_issues`. If it is not an Initiative, say what it is and stop. Do not walk up to a parent or down into children.
3. **Resolve fields and the link type by name.** Call `jira_get_fields` and `jira_get_link_types`. Use the fallback field ids in [references/deck_contract.md](references/deck_contract.md#jira-fields) only when a name is missing or ambiguous, say so in the delivery note, and pass changed ids to the extractor with `--fields`. The changelog moves match fields by display name (`EAP Date`, `GA Date`, `Program Status`, `status`); if the site names them differently, add `eap_name`, `ga_name`, `rag_names` (a list) or `status_name` to the same file. The extractor warns when no changelog entry matched. An L2 is a `Contents` link on the initiative whose inward issue is an Epic.
4. **Fetch the initiative and its L2 epics together.** Call `jira_batch_get_issues` once with the initiative key plus every L2 key, `expand: "changelog"`, and the fields in the contract. The result is usually too large to read inline and is saved to a file; use that file path. If the result came back inline, write it unchanged to a temporary file. Do not paste or retype Jira data into a file. Check `failed` in the result: if any issue came back with an error such as "Jira authentication failed", fetch just those keys again in smaller batches and pass every result file to the extractor in Step 6.
5. **Set the dates and find the previous deck.** `GENERATED` is today's date (`date +%F`). Search the output folder with the Drive search tool (`search_files` on the claude.ai Google Drive connector) for Google Slides files whose title contains `<KEY> Initiative Review` with `FOLDER_ID` as the parent. Decks are titled `<KEY> Initiative Review <YYYY-MM-DD>`; take the newest whose date is strictly before `GENERATED`, ignoring any other title.
   - With none, there is no previous review (`PRIOR_DATE` empty).
   - Otherwise `PRIOR_DATE` is that deck's date. Call `read_presentation` for it with `fields` `["slides.objectId","slides.pageElements.shape.text.textElements.textRun.content","slides.pageElements.table.tableRows.tableCells.text.textElements.textRun.content"]`, save the result unchanged to `$WORK/prior.json` (it is usually saved to a file for you; otherwise write it unchanged), and run `python3 <skill-dir>/scripts/prior_review.py "$WORK/prior.json"` to read the focus rows the leads committed to. If that exits 4, treat the deck as having no focus slide, tell the user, and continue without a prior review.
6. **Extract the Jira facts.**

   ```bash
   python3 <skill-dir>/scripts/extract_jira.py --initiative-key <KEY> --generated <GENERATED> [--prior-date <PRIOR_DATE>] [--fields fields.json] --out "$WORK/extract.json" <result files>
   ```

   Exit 3 lists missing keys: fetch them and run again. Exit 2 means the input is not usable: fix it or stop. Read `extract.json`: capabilities, `baseline_date`, and `signals`. Keep each `extract_jira: warning:` line for the delivery note; a retired-heading warning names the ticket and the heading the TPM should rename in Jira.

   **Cross-team asks (optional).** Do this when the user wants the asks slide or gives the asks list link. Read the `Asks` tab of the P&T Pillar to Pillar Asks List (`11qE_BugVS6ao2hIgr6GsItBhmIJwr4o7SHCq-uDUzd8`, or the sheet the user names) with `get_values` (Claude Code: `mcp__google-sheets__get_values`; Cursor: `get_values` on the Google Sheets MCP server) and the range `Asks`, and save the result unchanged to `$WORK/asks_tab.json`; if it came back inline, write it unchanged, never retyped. The initiative's pillar and the teams that work on it decide which asks are "asked of us": if the user has not named them, ask once, in one message, and ask in the same message whether their pillar tags its asks with a Jira label (for example `df-ask`). There is no default label. Then list the tickets to check:

   **Heads Up risks (optional, after Step 6).** Follow [references/heads_up.md](references/heads_up.md): read the Heads Up `Ledgers` and `Risks` tabs with `get_values` (see Requirements for the tool names), save each unchanged (blocks of one tab as several files), and run `python3 <skill-dir>/scripts/heads_up.py --l1-key <KEY> --app-url "<APP_URL>" --ledgers "$WORK/ledgers.json" --risks "$WORK/risks.json" --out "$WORK/heads_up.json"`. If the Sheets MCP is missing, a read fails, or the script exits 2, say so and continue without it. If it reports the initiative is not enrolled, keep `heads_up.json` anyway: the deck then says so. Never write to the ledger. In Step 7, set `heads_up` on every theme and every `why` entry from `open_risks` as [references/heads_up.md](references/heads_up.md#writing-the-matches) says; ones with no match become yellow gaps, which the leads resolve.

   ```bash
   python3 <skill-dir>/scripts/extract_asks.py --extract "$WORK/extract.json" --asks "$WORK/asks_tab.json" --pillar "<PILLAR>" [--teams "<TEAM>,<TEAM>"] [--label <LABEL>] --list-tickets
   ```

   Fetch the printed `keys` with `jira_batch_get_issues` (Claude Code: `mcp__atlassian__jira_batch_get_issues`; Cursor: the same name on the Atlassian MCP server; fields `summary`, `status`, `labels`, `issuelinks`) and, with a label, run the printed `jql` with `jira_search_issues` (Claude Code: `mcp__atlassian__jira_search_issues`; Cursor: the same name; same fields). Save each result unchanged, then run the same command without `--list-tickets`, adding `--jira <result files> --sheet-url <asks list link> --out "$WORK/asks.json"`. Exit 2 means the tab or an input is not usable: say why and build the deck without `--asks`. Keep each `extract_asks: warning:` line for the delivery note. What each flag means is in [references/cross_team_asks.md](references/cross_team_asks.md).

7. **Write the authored file.** Write `$WORK/review.json` in the shape of [references/review_data_format.md](references/review_data_format.md), following [references/authoring_guide.md](references/authoring_guide.md). Every sentence must trace to Jira content or `signals`. Leave the leads' own answers as placeholders. If a prior review exists, fill `prior.rows` from the prior focus rows and set each `outcome` from Jira evidence only; use `[Confirm]` when Jira shows none. With `asks.json`, also write `ask_points` for every red or orange ask on the slide, as [references/authoring_guide.md](references/authoring_guide.md#ask_points-and-ask_short) says.
8. **Build the Slides requests.**

   ```bash
   node <skill-dir>/scripts/slides_requests.js --extract "$WORK/extract.json" --authored "$WORK/review.json" [--asks "$WORK/asks.json"] --out-dir "$WORK/slides" [--heads-up "$WORK/heads_up.json"]
   ```

   - If it exits 1, fix each `slides_requests:` line in `review.json` and run it again. A line that starts with `asks` (not `ask_points` or `ask_short`) means `asks.json` is wrong, not `review.json`: rerun `extract_asks.py` for this initiative, or build without `--asks`. For a `heads_up.` line, the data is wrong, not `review.json`: rerun `heads_up.py` for this initiative (a `heads_up.json` left from another one has the wrong `l1_key`), or build without `--heads-up`. Do not edit the script to get past a validation error.
   - Do not write Slides requests by hand and do not build the deck from another library.
   - Keep the slide list and the `warning` lines it prints for the delivery note.

9. **Confirm, then create the deck.** Tell the user the deck title (`title` in `$WORK/slides/plan.json`, `<KEY> Initiative Review <GENERATED>`) and its slide count. If the folder search showed a deck with that title, say so and that this run adds another file and never replaces it. Ask "Create this Google Slides deck in <folder name>?" (name the folder from the metadata in Step 1) and wait for a yes. Then follow [references/slides_flow.md](references/slides_flow.md) with `parentId` `FOLDER_ID`: create the empty deck, send every `batch-NN.json` in order, delete the starting slide, and check each slide's thumbnail. Then add the speaker notes as in step 4 of the flow, for the slide named in `$WORK/slides/speaker-notes.json`, with that file's `text`. These notes tell leads how to clear the template material.
10. **Report.** Give the Google Slides link, one line per slide from the flow's check step, the key and date in the file name, whether a previous deck (with its date) was used, any health that is unset, whether Heads Up was read (open risks, how many raised to L1, and any not shown), stale status updates, each `extract_jira: warning:` line, each `extract_asks: warning:` line, with an asks slide each flag shown and its meaning (`flag_meanings` in `asks.json`) and the labelled tickets missing from the list, the Roboto-for-Adelle-Sans swap, and a reminder that every yellow item (bracketed boxes and the "draft from Jira" lines) is for the leads to resolve before the review, and that saying "finalize the deck" with its link clears the yellow and the template material afterwards. Say a slide was viewed only when its thumbnail was opened in this run.

## Finalize

For a deck whose leads say it is ready ("finalize the deck", "run cleanup"). The deck marks every open item with a pale yellow fill and a purple `TO DO` tag. Finalize clears all of it in one pass; the leads do not clear anything by hand. Asking for it is the go-ahead: no second confirmation.

1. **Read the deck.** Call `read_presentation` with the deck id and field mask `title,slides.objectId,slides.pageElements.objectId,slides.pageElements.shape.shapeProperties,slides.pageElements.shape.text.textElements.textRun.content,slides.pageElements.table.tableRows.tableCells.tableCellProperties,slides.pageElements.table.tableRows.tableCells.text.textElements.textRun.content`. Save the result to `$WORK/deck.json` unchanged.
2. **Build the cleanup.** Run `python3 <skill-dir>/scripts/finalize_deck.py --deck "$WORK/deck.json" --out "$WORK/cleanup.json"`. It first checks the deck is an initiative review deck (title `<KEY> Initiative Review <date>` and the footer marker); if not it exits 4 and changes nothing, so stop and tell the user. Otherwise it clears the yellow on drafted boxes and cells (white fill, no dashed outline), drops every `TO DO` tag and the "confirm or delete" line while leaving the text, deletes the intro "Before you send" note, and replaces the template wording (the footer clause, the "· draft" column labels). Bracketed text is never cleared or deleted, and its box stays yellow so an unanswered placeholder does not look finished. Say in one line what it is about to change (its first output line) before step 3; this is a heads-up, not a question.
3. **Apply.** Send `$WORK/cleanup.json` as one `update_presentation` call to that deck.
4. **Report what was uncertain, in your reply, not in the deck.** Read the script's output and give the user two short lists: what was cleared without a sign-off (drafts that still carried the "confirm or delete" tag, and drafted table cells), and what is left for a lead (bracketed text, still yellow). Run the script again with `--strict` on a fresh read; exit 3 means bracketed text remains. Report the link, and say a slide was viewed only when its thumbnail was opened in this run.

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
