---
name: tpm-initiative-review-deck
description: >-
  Triggers: "initiative review", "/tpm-initiative-review-deck". Builds one initiative review
  deck. Not for: the portfolio (tpm-initiative-report).
metadata:
  author: TPM Skills Repository <tech-pmo@workiva.com>
  tags: [tpm, initiative-review, jira, google-slides, google-drive, pillar-review]
  version: "1.6.0"
  updated: "2026-12-01"
---

# tpm-initiative-review-deck

## Purpose

- Build the bi-weekly review deck for one TPMO initiative from live Jira, check last review's focus against Jira when a previous deck exists, and write it as Google Slides in the user's Drive folder.
- Asks for the initiative ticket (TPMO-XXXX) and the Drive folder link; can add a cross-team asks pre-read slide.

Full human context and failure modes: [process-reference.md](references/process-reference.md). Slide order, layout, naming: [references/deck_contract.md](references/deck_contract.md). Builder input: [references/review_data_format.md](references/review_data_format.md). Writing each judgment field: [references/authoring_guide.md](references/authoring_guide.md). Slides flow: [references/slides_flow.md](references/slides_flow.md). Optional asks slide: [references/cross_team_asks.md](references/cross_team_asks.md).

## Task detection

Run this when a TPM or initiative lead wants the review deck for one TPMO initiative and can name its Jira key and the Drive folder for the deck, or is willing to be asked for them.

Also run it in **finalize** mode when someone says a deck is ready to send ("finalize the TPMO-1436 deck", "clean up the template material") and gives its link; see Finalize.

It also answers requests such as "initiative review deck", "generate initiative review".

Do not run it, and say which skill to use instead, when the request is for:

- the curated TPMO portfolio deck: use `tpm-initiative-report`;
- a pillar leadership review: use `tpm-pillar-review-deck`;
- a written program status report: use `tpm-status-report`;
- a stakeholder share-out of several named initiatives: no skill in this library covers that.

## Prerequisites

- Jira through the Atlassian MCP server (Claude Code: `mcp__atlassian__<tool>`, for example `mcp__atlassian__jira_batch_get_issues`; Cursor: the same tool name on the Atlassian MCP server).
- The Google Drive MCP and the Google Slides MCP, both signed in.
- The initiative key (`TPMO-XXXX`) and the Google Drive folder link for the deck (Step 1).
- Optional: the Google Sheets MCP tools `get_values` and `get_spreadsheet` (Claude Code: the claude.ai Google Sheets connector; Cursor: the Google Sheets MCP server), read-only. They serve the Heads Up risk ledger ([references/heads_up.md](references/heads_up.md)) and the cross-team asks slide. Without them, or when the initiative is not enrolled, build without the risk slide (and say so) and skip the asks part of Step 6.
- Node 26 or newer, which runs the TypeScript scripts directly; nothing is installed. `<skill-dir>` is this skill's folder (the one with this `SKILL.md`). Slide requests come only from `<skill-dir>/scripts/slides_requests.ts`.

## Write gate

Writes to **Google Drive** only: one new Google Slides file in the folder the user gave in Step 1 (`FOLDER_ID`), created with the Drive MCP `create_file` tool and filled through the Slides MCP, after the user confirms in Step 9 with an explicit yes. Nothing is created before that confirmation, and the skill never overwrites, trashes, or shares a file; a deck with the same title is left alone and a new file is made. It never writes to Jira, the asks list or the Heads Up ledger. Finalize mode is the one exception to "never overwrites": on a deck the user names, it edits that deck in place, and only with the changes `finalize_deck.ts` writes.

## Available Scripts

| Script | Purpose |
| --- | --- |
| [`scripts/extract_jira.ts`](scripts/extract_jira.ts) | Normalizes saved Jira batch-get results into the capability data the deck builder reads |
| [`scripts/extract_asks.ts`](scripts/extract_asks.ts) | Picks the cross-team asks that touch the initiative and flags the ones that are slipping |
| [`scripts/heads_up.ts`](scripts/heads_up.ts) | Selects and ranks the Heads Up risks that belong in the deck |
| [`scripts/prior_review.ts`](scripts/prior_review.ts) | Reads the "next 2 weeks" focus rows out of the previous review deck |
| [`scripts/slides_requests.ts`](scripts/slides_requests.ts) | Builds the Google Slides requests for the review deck |
| [`scripts/slides_api.ts`](scripts/slides_api.ts) | Drawing helper the builder uses (identical copy in each Slides skill) |
| [`scripts/finalize_deck.ts`](scripts/finalize_deck.ts) | Builds the cleanup requests for a finished deck and reports what was uncertain |
| `scripts/cli.ts`, `scripts/dates.ts`, `scripts/package.json`, `scripts/tsconfig.json` | Shared helpers, module marker and strict TypeScript settings |

`run_script` below means running the file with `node` in the host shell (Claude Code `Bash`, Cursor `Shell`); it is not a separate tool.

## Instructions

1. **Get the initiative key and the output folder.** Both are required; if either is missing, ask for it and stop until they answer. The key must match `^TPMO-\d+$` before it goes into any Drive query, and the folder must be a Drive folder link, confirmed with `get_file_metadata` (`mimeType` a folder, `trashed` false, `capabilities.canAddChildren` true). Never fall back to a default folder or My Drive root. Checks: [references/step_details.md](references/step_details.md#step-1-get-the-initiative-key-and-the-output-folder).
2. **Confirm it is an Initiative.** Fetch the key with `jira_batch_get_issues`. If it is not an Initiative, say what it is and stop; do not walk up or down.
3. **Resolve fields and the link type by name.** Call `jira_get_fields` and `jira_get_link_types`. Use the fallback field ids in [references/deck_contract.md](references/deck_contract.md#jira-fields) only when a name is missing or ambiguous, say so in the delivery note, and pass changed ids to the extractor with `--fields`. An L2 is a `Contents` link on the initiative whose inward issue is an Epic. Changelog field names and overrides: [references/step_details.md](references/step_details.md#step-3-resolve-fields-and-the-link-type-by-name).
4. **Fetch the initiative and its L2 epics together.** Call `jira_batch_get_issues` once with the initiative key plus every L2 key, `expand: "changelog"`, and the fields in the contract. The result is usually too large to read inline and is saved to a file; use that file path. If the result came back inline, write it unchanged to a temporary file. Do not paste or retype Jira data into a file. Check `failed` in the result (see Troubleshooting).
5. **Set the dates and find the previous deck.** `GENERATED` is today's date (`date +%F`). Search the output folder for Google Slides files titled `<KEY> Initiative Review <YYYY-MM-DD>` and take the newest whose date is strictly before `GENERATED`; with none, `PRIOR_DATE` is empty. Otherwise save that deck from `read_presentation` unchanged to `$WORK/prior.json` and run `node <skill-dir>/scripts/prior_review.ts "$WORK/prior.json"`; on exit 4, continue without a prior review and tell the user. Details: [references/step_details.md](references/step_details.md#step-5-set-the-dates-and-find-the-previous-deck).
6. **Extract the Jira facts.** Run `node <skill-dir>/scripts/extract_jira.ts --initiative-key <KEY> --generated <GENERATED> [--prior-date <PRIOR_DATE>] [--fields fields.json] --out "$WORK/extract.json" <result files>`. Read `extract.json` and keep each `extract_jira: warning:` line for the delivery note. Two optional parts follow; commands for both are in [references/step_details.md](references/step_details.md#step-6-extract-the-jira-facts):
   - **Cross-team asks:** for the asks slide, read the `Asks` tab with `get_values` and run `extract_asks.ts` to write `asks.json`.
   - **Heads Up risks:** read the `Ledgers` and `Risks` tabs with `get_values` and run `heads_up.ts` to write `heads_up.json`; set `heads_up` on themes and `why` entries as [references/heads_up.md](references/heads_up.md#writing-the-matches) says.
   - Never write to the asks list or the ledger.
7. **Write the authored file.** Write `$WORK/review.json` in the shape of [references/review_data_format.md](references/review_data_format.md), following [references/authoring_guide.md](references/authoring_guide.md). Every sentence must trace to Jira content or `signals`. Leave the leads' own answers as placeholders. When `extract.json` has `groups`, the L1 sets the grouping: leave `groups` out, write only the Slipped bullet and `group_status`, and report each group warning ([Step 7](references/step_details.md#step-7-write-the-authored-file)). If a prior review exists, fill `prior.rows` from the prior focus rows and set each `outcome` from Jira evidence only; use `[Confirm]` when Jira shows none. With `asks.json`, also write `ask_points` as the guide says.
8. **Build the Slides requests.** Run `node <skill-dir>/scripts/slides_requests.ts --extract "$WORK/extract.json" --authored "$WORK/review.json" [--asks "$WORK/asks.json"] --out-dir "$WORK/slides" [--heads-up "$WORK/heads_up.json"]`. Do not edit the script, write Slides requests by hand, or use another library. Keep the slide list and the `warning` lines for the delivery note.
9. **Confirm, then create the deck.** Tell the user the deck title (`title` in `$WORK/slides/plan.json`) and its slide count, and say when the folder already holds a deck with that title (this run adds another file and never replaces it). Ask "Create this Google Slides deck in <folder name>?" and wait for a yes. Then follow [references/slides_flow.md](references/slides_flow.md) with `parentId` `FOLDER_ID` and add the speaker notes from `$WORK/slides/speaker-notes.json`.
10. **Report.** Give the Google Slides link, one line per slide from the flow's check step, the key and date in the file name, and every `extract_jira: warning:` and `extract_asks: warning:` line. Remind the user that every yellow item is for the leads to resolve before the review, and that "finalize the deck" with its link clears the yellow afterwards. Say a slide was viewed only when its thumbnail was opened in this run. Full list: [references/step_details.md](references/step_details.md#step-10-report).

## Finalize

For a deck whose leads say it is ready ("finalize the deck", "run cleanup"). Asking is the go-ahead, with no second confirmation. Read the deck with `read_presentation` into `$WORK/deck.json`, run `scripts/finalize_deck.ts` on it, say in one line what it is about to change, send `cleanup.json` as one `update_presentation` call, and report what was cleared without sign-off and what bracketed text is left for a lead. Commands, fields, behavior, and the `--strict` check: [references/step_details.md](references/step_details.md#finalize).

## Troubleshooting

- **The Atlassian, Drive or Slides MCP is missing, or a Jira call fails:** stop and tell the user; there is no PPTX fallback. Do not build a deck from `tests/fixtures/` or data left over from an earlier run.
- **The key or the folder is missing:** ask "Which initiative ticket (TPMO-XXXX) should I build the review for, and which Google Drive folder (link) should the deck go in?" and stop until they answer (Step 1).
- **`failed` in the Jira result lists an issue** (for example "Jira authentication failed"): fetch just those keys again in smaller batches and pass every result file to the extractor in Step 6.
- **A script exits non-zero** (`extract_jira.ts` 2 or 3, `extract_asks.ts` 2, `heads_up.ts` 2, `slides_requests.ts` 1): the fix is in [Step 6](references/step_details.md#step-6-extract-the-jira-facts) and [Step 8](references/step_details.md#step-8-build-the-slides-requests) of the step details. For a failed asks or Heads Up part, continue without it and say so.
- **`finalize_deck.ts` exits 4:** the file is not an initiative review deck; stop.
- **A tool call returns an error:** report it and validate the extracted data (key, dates, owners) before building; never build on invalid data.

## Limitations

- It builds a review for one named initiative; no skill covers a share-out across several initiatives. For the curated TPMO portfolio deck use `tpm-initiative-report`, and for a written status report `tpm-status-report`.
- Draft content comes only from Jira and `signals`; the leads' own answers stay as placeholders.

## Examples

**Example 1: New review deck**

- Request: "Prepare the initiative review for TPMO-9001; the Drive folder is <link>."
- Result: Pulls the initiative, its capabilities and epics from Jira, checks last review's focus against Jira when a previous deck exists, and builds the Slides deck in the given folder.

**Example 2: Finalize**

- Request: "Finalize the TPMO-9001 deck." with its link.
- Result: Runs finalize mode with no second confirmation: clears the yellow fill and `TO DO` tags in one pass, then reports what was cleared and which bracketed text is left for a lead.

## Quality rules

- No Jira key, output folder link, Jira access, or Drive and Slides MCP means no deck.
- Every request sent to Slides comes from a `batch-NN.json` that `scripts/slides_requests.ts` wrote from `extract.json` and `review.json`. No hand-written requests, no hand edits to the deck.
- The file name and the Drive title are `<KEY> Initiative Review <YYYY-MM-DD>` (the generation date), and every slide footer shows the key and that date.
- Health text is the stored Program Status RAG; unset shows "–". The initiative pill is its own RAG, else the worst in-progress capability, marked "(computed)".
- Every Critical or At Risk capability has a `why` with tags from the fixed list and text drawn from its status update, blockers or risks. On Track and other capabilities get no `why`.
- Every Jira key on a slide links to its issue when the extract has a `jira_base_url`, including short-list numbers that are tickets in this deck and the theme reference lines; `scripts/slides_requests.ts` adds the links. Each drafted sentence restates one Jira source and never joins facts from two issues.
- Slide 1 is the fixed "How to use this deck" slide and is never edited per initiative. "Moved since" starts at the previous deck's date, or 14 days before the generation date.
- The last-review slide appears only when a previous deck was found. A prior outcome other than `[Confirm]` cites Jira evidence in `happened`; `Dropped` is never inferred.
- A row that is Not done carries into the next-2-weeks rows with its `carried` count increased by one.
- Draft content is labeled "draft from Jira"; placeholders for the leads stay in brackets. Do not invent a risk, theme, owner or date.
- The deck uses only the Workiva palette; `scripts/slides_requests.ts` enforces it.
- The asks slide shows only what `scripts/extract_asks.ts` read from the asks list and Jira; every red or orange ask has an `ask_points` talking point.
