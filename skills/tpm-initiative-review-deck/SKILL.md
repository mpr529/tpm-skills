---
name: tpm-initiative-review-deck
description: >-
  Triggers: "initiative review", "/tpm-initiative-review-deck". Builds one initiative review
  deck. Not for: the portfolio (tpm-initiative-report).
metadata:
  author: TPM Skills Repository <tech-pmo@workiva.com>
  tags: [tpm, initiative-review, jira, google-slides, google-drive, pillar-review]
  version: "1.8.4"
  updated: "2026-12-20"
---

# tpm-initiative-review-deck

## Purpose

- Build the bi-weekly review deck for one TPMO initiative (TPMO-XXXX) from live Jira as Google Slides in the user's Drive folder, checking last review's focus against Jira; optionally with a cross-team asks slide.

References: human context and failure modes [process-reference.md](references/process-reference.md); each step in full, the fetch sub-agent, finalize, troubleshooting [step_details.md](references/step_details.md); slide order and layout [deck_contract.md](references/deck_contract.md); builder input [review_data_format.md](references/review_data_format.md); judgment fields [authoring_guide.md](references/authoring_guide.md); Slides flow [slides_flow.md](references/slides_flow.md); trace check [trace_check.md](references/trace_check.md); asks slide [cross_team_asks.md](references/cross_team_asks.md); risk slide [heads_up.md](references/heads_up.md).

## Task detection

Run this when a TPM or initiative lead wants the review deck for one TPMO initiative ("initiative review deck", "generate initiative review"), and in **finalize** mode when someone says a deck is ready to send ("finalize the TPMO-1436 deck", "clean up the template material") and gives its link.

Do not run it, and say which skill to use instead, when the request is for:

- the curated TPMO portfolio deck: use `tpm-initiative-report`;
- a pillar leadership review: use `tpm-pillar-review-deck`;
- a written program status report: use `tpm-status-report`;
- a stakeholder share-out of several named initiatives: no skill in this library covers that.

## Prerequisites

- Jira through the Atlassian MCP server (Claude Code: `mcp__atlassian__<tool>`; Cursor: the same tool name).
- The Google Drive MCP and the Google Slides MCP, both signed in.
- The initiative key (`TPMO-XXXX`) and the Google Drive folder link for the deck (Step 1).
- Optional, read-only: the Google Sheets MCP (`get_values`, `get_spreadsheet`) for the risk and asks slides; without it, build without them and say so.
- Sub-agents (Claude Code: Agent tool; Cursor: Task tool) for the fetches, the trace check, the slides, and finalize; without them the main agent does each part itself as its reference says.
- Node 26 or newer, which runs the TypeScript scripts directly; nothing is installed. `<skill-dir>` is this skill's folder (the one with this `SKILL.md`).

## Write gate

Writes to **Google Drive** only: one new Google Slides file in the folder the user gave in Step 1 (`FOLDER_ID`), created with the Drive MCP `create_file` tool and filled through the Slides MCP, after the user confirms in Step 9 with an explicit yes. Nothing is created before that confirmation. In that new deck it deletes only the starting slide and, to redo one, a slide it created in this run. It never overwrites, trashes, or shares a file; a deck with the same title is left alone and a new file is made. It never writes to Jira, the asks list or the Heads Up ledger. Finalize mode is the one exception to "never overwrites": on a deck the user names, it edits that deck in place, and only with the changes `finalize_deck.ts` writes.

## Available Scripts

| Script | Purpose |
| --- | --- |
| [`scripts/extract_jira.ts`](scripts/extract_jira.ts) | Saved Jira results to the capability data |
| [`scripts/extract_asks.ts`](scripts/extract_asks.ts) | Cross-team asks that touch the initiative, with slip flags |
| [`scripts/heads_up.ts`](scripts/heads_up.ts) | Heads Up risks for the deck |
| [`scripts/prior_review.ts`](scripts/prior_review.ts) | Focus rows from the previous deck |
| [`scripts/slides_requests.ts`](scripts/slides_requests.ts) | Builds the Slides requests |
| `scripts/review_model.ts`, `scripts/validate.ts`, `scripts/merge_inputs.ts`, `scripts/slide_adapter.ts` | Modules `slides_requests.ts` imports (never run on their own): the review data shape and helpers, its validation, merging the extract with the authored file, and the drawing adapter over `slides_api.ts` |
| `scripts/deck_context.ts`, `scripts/slides_intro.ts`, `scripts/slides_health.ts`, `scripts/slides_risks.ts`, `scripts/slides_voice.ts` | The slide builders `slides_requests.ts` runs in deck order over one shared context (never run on their own) |
| [`scripts/slides_api.ts`](scripts/slides_api.ts) | Drawing helper (identical copy in each Slides skill) |
| [`scripts/compact_requests.ts`](scripts/compact_requests.ts) | Shrinks each batch (the builder runs it) |
| [`scripts/verify_slide.ts`](scripts/verify_slide.ts) | Compares a slide read back with its batch |
| [`scripts/check_order.ts`](scripts/check_order.ts) | Compares the deck's slide order with `plan.json` |
| [`scripts/trace_items.ts`](scripts/trace_items.ts) | Drafted sentences with their Jira facts, for the trace check |
| [`scripts/finalize_deck.ts`](scripts/finalize_deck.ts) | Cleanup requests for a finished deck, and what was uncertain |
| `scripts/cli.ts`, `scripts/dates.ts`, `scripts/package.json`, `scripts/tsconfig.json` | Shared helpers, module marker, strict TypeScript settings |

`run_script` means running the file with `node` in the host shell (Claude Code `Bash`, Cursor `Shell`); it is not a separate tool.

## Instructions

Read [references/step_details.md](references/step_details.md) for each step before doing it: commands, checks, exit codes, and what to report.

1. **Get the initiative key and the output folder.** Both are required; if either is missing, ask and stop until they answer. The key must match `^TPMO-\d+$`; confirm the folder with `get_file_metadata`. Never fall back to a default folder or My Drive root.
2. **Confirm it is an Initiative** with `jira_batch_get_issues`; if not, say what it is and stop.
3. **Resolve fields and the link type by name** (`jira_get_fields`, `jira_get_link_types`); use the fallback ids in [deck_contract.md](references/deck_contract.md#jira-fields) only when a name is missing, and say so.
4. **Fetch the initiative and its L2 epics together**, with changelog, in one batch. A fetch sub-agent saves the result to a file and answers with the path and any failed keys ([Fetch sub-agent](references/step_details.md#fetch-sub-agent)). Never retype Jira data.
5. **Set the dates and find the previous deck.** `GENERATED` is today; the newest earlier `<KEY> Initiative Review <YYYY-MM-DD>` deck in the folder sets `PRIOR_DATE`, and `prior_review.ts` reads its focus rows.
6. **Extract the Jira facts** with `extract_jira.ts`. Optional: the asks slide (`extract_asks.ts`) and the Heads Up risks (`heads_up.ts`), whose sheet reads the fetch sub-agent saves. Never write to the asks list or the ledger.
7. **Write the authored file** `$WORK/review.json` ([review_data_format.md](references/review_data_format.md), [authoring_guide.md](references/authoring_guide.md)); every sentence traces to Jira or `signals`, and the leads' answers stay placeholders. Then run the [trace check](references/trace_check.md): a fresh sub-agent, or the in-context check without one.
8. **Build the Slides requests** with `slides_requests.ts`. Do not edit the script.
9. **Confirm, then create the deck.** Give the title and slide count, ask "Create this Google Slides deck in <folder name>?", and wait for a yes. Then follow [slides_flow.md](references/slides_flow.md) with `parentId` `FOLDER_ID`: sub-agents send and check the batches, 3 slides each in parallel; you never read a batch; `check_order.ts` confirms the final order.
10. **Report** the link, one line per slide, the order check, the trace-check counts, and every script warning; remind the user that "finalize the deck" clears the yellow items.

## Finalize

For a deck whose leads say it is ready. Asking is the go-ahead, with no second confirmation. Say in one line what will change, then one sub-agent reads the deck, runs `finalize_deck.ts`, sends `cleanup.json` as one `update_presentation` call, reads the deck again, and runs `--strict`; it answers with the summary and what is left. Report what was cleared without sign-off and what bracketed text is left. Brief and fallback: [step_details.md](references/step_details.md#finalize).

## Troubleshooting

Each case, with the fix for every exit code: [step_details.md](references/step_details.md#troubleshooting).

- **An MCP is missing or a Jira call fails:** stop and tell the user; no PPTX fallback, and never build from `tests/fixtures/` or old data.
- **The key or the folder is missing:** ask for both in one message and stop.
- **A `verify_slide` problem, a bad thumbnail, or `check_order.ts` exit 3:** follow [slides_flow.md](references/slides_flow.md#main-agent) steps 5 and 9; never patch elements.
- **`failed` Jira keys or a `not saved` fetch:** fetch those again in smaller batches.
- **A script exits non-zero or a tool call errors:** report it and never build on invalid data; continue without a failed asks or Heads Up part and say so.

## Limitations

- It builds a review for one named initiative (see Task detection for the other cases).
- Draft content comes only from Jira and `signals`; the leads' own answers stay as placeholders.

## Examples

**Example 1: New review deck**

- Request: "Prepare the initiative review for TPMO-9001; the Drive folder is <link>."
- Result: Pulls the initiative and its capabilities from Jira, checks last review's focus when a previous deck exists, and builds the deck in the folder.

**Example 2: Finalize**

- Request: "Finalize the TPMO-9001 deck." with its link.
- Result: Finalize mode, no second confirmation: clears the yellow fill and `TO DO` tags, then reports what was cleared and which bracketed text is left.

## Quality rules

Short form; the full text of each rule is in [step_details.md](references/step_details.md#quality-rule-details).

1. No Jira key, folder link, Jira access, or Drive and Slides MCP means no deck.
2. Every Slides request comes unchanged from a file `scripts/slides_requests.ts` wrote; every slide passes `verify_slide.ts` and the order passes `check_order.ts`. No hand-written requests or hand edits.
3. The file name and Drive title are `<KEY> Initiative Review <YYYY-MM-DD>`, and every footer shows the key and that date.
4. Health text is the stored Program Status RAG ("–" when unset); a computed initiative pill says "(computed)".
5. Every Critical or At Risk capability has a `why` from its status update, blockers or risks, with fixed tags; others get none.
6. Every Jira key on a slide links to its issue when there is a `jira_base_url`; each drafted sentence restates one Jira source.
7. Slide 1 is the fixed "How to use this deck" slide; "Moved since" starts at the previous deck's date or 14 days back.
8. The last-review slide appears only with a previous deck; outcomes cite Jira or say `[Confirm]`, and `Dropped` is never inferred.
9. A Not done row carries into the next-2-weeks rows with `carried` increased by one.
10. Drafts are labeled "draft from Jira"; leads' placeholders stay in brackets; no risk, theme, owner or date is invented.
11. The deck uses only the Workiva palette.
12. The asks slide shows only what `scripts/extract_asks.ts` read; every red or orange ask has an `ask_points` talking point.
13. Results reach the scripts as saved files, never retyped; finalize sends only `finalize_deck.ts` output and re-checks the deck.
