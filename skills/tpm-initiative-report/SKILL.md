---
name: tpm-initiative-report
description: >-
  Triggers: "generate TPMO initiative report", "/tpm-initiative-report". Builds the TPMO
  initiative deck from Jira. Not for: status reports.
metadata:
  author: TPM Skills Repository <tech-pmo@workiva.com>
  tags: [tpm, program-management, initiative-reporting, jira, google-slides, workiva, cross-cutting]
  version: "2.6.3"
  updated: "2026-12-11"
---

# TPMO Initiative Report Generator

Full human context, dependencies, and failure modes: [process-reference.md](references/process-reference.md).

## Purpose

- Generate a live, Workiva-branded initiative report deck from Jira: fetch fresh data, extract it to a JSON file, build the Slides requests from it, and create the deck in the user's Google Drive through the Google Drive and Google Slides MCPs.
- The deck (Light Workiva theme): a **cover slide** dated for the current month, one **group summary table** and one **section splitter** per group, and one **initiative detail slide** (Overview, Status Update, Epics table) per initiative. Design decisions change only after the user confirms: [references/run_details.md](references/run_details.md#design-decisions).
- Groups, their accent colors, and which initiatives appear are curated in [`assets/initiatives.json`](assets/initiatives.json). Read the ticket list from that file; do not keep a copy anywhere else.

## Task detection

| If the user wants to… | Do |
| --- | --- |
| Generate or refresh the TPMO initiative deck from live Jira | Run Steps 1–6 below. |
| Add or remove an initiative, or change a group, owner, `overview`, or `tableSummary` | Do not run the deck. Point the user to a PR to `assets/initiatives.json` ([data refresh vs. full rebuild](references/run_details.md#data-refresh-vs-full-rebuild)). |
| Write a status report or RAG summary for one program | Stop and point the user to `tpm-status-report`. |
| Build a share-out for one named initiative | Stop and point the user to `tpm-initiative-review-deck`. |
| Build a share-out for several named initiatives | Stop. No skill in this library covers a share-out of several initiatives. |

It also answers requests such as "refresh initiative deck", "run initiative report", "update program status deck", "pull latest initiative data".

## Write gate

Writes to **Google Drive** only: one new Google Slides file in the user's My Drive, created with the Drive MCP `create_file` tool and filled through the Slides MCP, after the user confirms in Step 6 with an explicit yes. Nothing is created before that confirmation. Sub-agents started after the yes only send this run's batch files into that new deck. In it the skill deletes only the starting slide and, to redo one, a slide it created in this run. It never overwrites, trashes, or shares a file; a deck with the same title is left alone and a new file is made.

## Prerequisites

- The Atlassian MCP server for Jira (Claude Code: `mcp__atlassian__<tool>`; Cursor: the same tool name on the Atlassian MCP server). Take parameter names from the tool schemas.
- The Google Drive and Google Slides MCPs, to create and fill the deck. Check both are present and signed in before Step 1; if either is not, stop before fetching Jira (see Troubleshooting).
- Node 26 or newer to run the scripts in `scripts/` directly; nothing is installed.
- Sub-agents (Claude Code: the Agent tool; Cursor: the Task tool) to send and check the slides; without them the main agent does it slide by slide.
- Optional: a small JSON file mapping brand image names to public `https` URLs, for logos and backgrounds (Step 1).

## Available Scripts

| Script | Purpose |
| --- | --- |
| [`scripts/extract_live_data.ts`](scripts/extract_live_data.ts) | Lists the Jira keys to fetch, and writes the live data file from the saved Jira batch-get results |
| [`scripts/slides_requests.ts`](scripts/slides_requests.ts) | Builds the Google Slides requests (`batch-NN.json`, `plan.json`, `order.json`) from the curated data and the live data file |
| [`scripts/compact_requests.ts`](scripts/compact_requests.ts) | Makes each batch smaller without changing what Slides draws (run by the builder) |
| [`scripts/verify_slide.ts`](scripts/verify_slide.ts) | Compares a slide read back from Google Slides with the batch that built it |
| [`scripts/check_order.ts`](scripts/check_order.ts) | Compares the finished deck's slide order with `plan.json` |
| [`scripts/slides_api.ts`](scripts/slides_api.ts) | Drawing helper the builder uses (identical copy in each Slides skill) |
| `scripts/package.json`, `scripts/tsconfig.json` | Module marker and strict TypeScript settings |

## Instructions

Run Steps 1 to 6 in order from this skill directory. Do not edit `scripts/` or `assets/initiatives.json` during a run. Read [references/run_details.md](references/run_details.md) before Step 1: it holds the detail of Steps 1 to 5, including where `TPMO_OUTPUT_DIR` points.

1. **Brand images (optional).** Use the URL file the user names, passed as `--assets` in Step 5. With none, skip this step and say the deck has no logos or art.
2. **Resolve field and link names.** `jira_get_fields` for the field named exactly `Status Update` (fall back to `customfield_24320` and say so), and `jira_get_link_types` for the composition link (default `Contents`; use what the site returns and tell the user).
3. **Fetch live Jira data.** Run `node scripts/extract_live_data.ts --list-keys` and fetch those keys with `jira_batch_get_issues`, requesting `status`, `issuelinks`, and the Status Update field. Use the saved result file; if it came back inline, write it unchanged to a file. Never retype Jira data.
4. **Write the live data file.** Run `node scripts/extract_live_data.ts [--status-field <id>] [--link-type <name>] --out "$TPMO_OUTPUT_DIR/tpmo_live_data.json" <result files>`. On exit 3, fetch the keys it lists and run again with every result file. The shape is in [references/live_data_format.md](references/live_data_format.md).
5. **Build the Slides requests.** Run `node scripts/slides_requests.ts --data "$TPMO_OUTPUT_DIR/tpmo_live_data.json" --out-dir "$TPMO_OUTPUT_DIR/slides" [--assets <urls.json>]`. It writes `plan.json`, one `batch-NN.json` per slide, and `order.json`. Report every `slides_requests: warning` line to the user.
6. **Confirm, create the deck, and deliver.** Tell the user the deck title (`title` in `plan.json`) and its slide count, and ask: "Create this Google Slides deck in your My Drive?" Wait for a yes. Then follow [references/slides_flow.md](references/slides_flow.md): create the empty deck; sub-agents, 3 slides each, send each batch unchanged, run `verify_slide.ts` and view the thumbnail; redo failures by its rules, send `order.json`, delete the starting slide, and confirm the order with `check_order.ts`. Deliver the link, one line per slide, and the order check line.

## Troubleshooting

- **The Google Drive or Google Slides MCP is missing or not signed in:** stop and tell the user before fetching Jira; there is no PPTX fallback.
- **The Atlassian MCP server is missing or a Jira call fails:** stop and tell the user. Do not build a deck from `tests/fixtures/live_data_sample.json` or from data left over from an earlier run.
- **`extract_live_data.ts` exits 3 or 2:** exit 3 lists keys to fetch; exit 2 names an unusable input (fetch with `status` and `issuelinks`, or fix the Status Update field id).
- **`scripts/slides_requests.ts` exits non-zero:** nothing was written. Fix the data and re-run; never work around a failure by editing a script ([details](references/run_details.md#step-5-build-the-slides-requests)).
- **No Status Update field, or more than one, matches:** fall back to `customfield_24320` and say so in chat (Step 2).
- **`check_order.ts` exits 3:** follow [references/run_details.md](references/run_details.md#checking-the-slide-order).
- **A sub-agent reports `not sent` or a `verify_slide` difference:** follow the redo rules in [references/slides_flow.md](references/slides_flow.md#main-agent), at most two attempts per slide, then report the slide.
- **A Jira call fails or returns an error:** report the failing call and fetch it again once. If `extract_live_data.ts` exits 3, fetch the keys it lists and rerun it with every result file; if they still cannot be fetched, stop before building and name those initiatives. Never build a deck that leaves one out silently.

## Limitations

- It creates one new Google Slides file in My Drive and changes nothing else (see Write gate).
- Adelle Sans is not available in Google Slides, so Roboto stands in; say so in the delivery note.
- Brand images load only from public `https` URLs the user supplies in a JSON file.
- The initiative set is curated by hand in `assets/initiatives.json`; Jira status is shown, never used as a filter.
- A status report for one program belongs to `tpm-status-report`, and a share-out for one initiative to `tpm-initiative-review-deck`; none covers several initiatives.

## Examples

**Example 1: Full refresh**

- Request: "Generate the TPMO initiative report."
- Result: Fetches live Jira data for each curated initiative, extracts it, builds the Slides requests, and after the user confirms with an explicit yes creates one new Google Slides deck in Drive, checked slide by slide, and links it.

**Example 2: Curated change**

- Request: "Add TPMO-9003 to the Platform group."
- Result: Does not run the deck. Points the user to a pull request that edits `assets/initiatives.json`.

## Quality rules

Check each before you deliver the deck:

1. The data file was written by `extract_live_data.ts` from Jira calls made in this run, not from `tests/fixtures/live_data_sample.json` and not typed by hand.
2. `node scripts/slides_requests.ts --data …` exited 0, and every `slides_requests: warning` line (an initiative with an empty Status Update, a table past the margin) was named to the user.
3. If no `--assets` file was passed, the user was told the deck has no logos, backgrounds, or section art.
4. Every request sent to Slides came from a `batch-NN.json` or `order.json` the script wrote. None was written by hand.
5. Nothing was created in Drive before the user confirmed in Step 6, and no existing file was overwritten.
6. The cover slide shows the current month and year, and the delivery lists one line per slide from the checklist: verified and thumbnail viewed, or not viewed and why. Slides that were not viewed are not reported as checked.
7. `scripts/` and `assets/initiatives.json` are unchanged after the run.

After a change to `scripts/` or `assets/initiatives.json`, `node --test tests/*.test.ts` from this skill folder exits 0.

## Related skills

- [`tpm-status-report`](../tpm-status-report/SKILL.md) — a written status report or RAG summary for one program.
