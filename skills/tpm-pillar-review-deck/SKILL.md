---
name: tpm-pillar-review-deck
description: >-
  Triggers: "pillar review", "/tpm-pillar-review-deck". Builds a pillar review deck in
  Slides. Not for: one initiative review.
metadata:
  author: TPM Skills Repository <tech-pmo@workiva.com>
  tags: [tpm, pillar-review, google-slides, google-drive, google-sheets, jira, tpmo, leadership]
  version: "1.9.4"
  updated: "2026-12-20"
---

# tpm-pillar-review-deck

## Purpose

- Build a pillar's Pillar Review deck in Google Slides from the last deck, Jira, the Asks sheet, the sign-up sheet, the board update deck and prep meetings, filed in the pillar's Drive folder by year; the TPM approves every row. Slides: launches, board roadmap check, key efforts, asks of the pillar with a cone verdict, last review's actions, key topics, product reviews, demo candidates, L1/L2 appendix.
- Update a deck it built in place, keeping the TPM's edits.

References: human context and failure modes [process-reference.md](references/process-reference.md); each step in full [step_details.md](references/step_details.md); source sub-agents and the trace check [source_agents.md](references/source_agents.md); template ids and tokens [template_contract.md](references/template_contract.md); builder input [review_json.md](references/review_json.md) (sample [assets/example_review.json](assets/example_review.json)); field sources [data_sources.md](references/data_sources.md); Slides flow [slides_flow.md](references/slides_flow.md).

`<skill-dir>` is this skill's folder. Work in a new temporary folder outside `<skill-dir>` (`<WORK>`), never inside it, and run every command from there, so `review.json`, `deck.json` and the relative `work/` folders land in `<WORK>`.

## Task detection

Run this skill when a TPM wants the deck for a Pillar Review: the recurring session where a pillar's leads meet senior P&T leadership. Do not run it, and say which skill to use instead, when the request is for:

- one initiative's share-out: use `tpm-initiative-review-deck`;
- the curated TPMO portfolio deck: use `tpm-initiative-report`;
- a written program status report: use `tpm-status-report`;
- a one-slide sprint review: use `tpm-sprint-review-slide`;
- several named initiatives: no skill in this library covers that.

It also answers requests such as "pillar review deck", "prep the pillar review", "pillar review key topics".

## Prerequisites

- Google Drive, Google Slides, and Google Sheets MCPs, signed in, and the Atlassian MCP for Jira.
- View permission on the template, `1--eGHjAecC0rWWgycTAXSXBXQHG8C74fMQuIhAdYcwY` ("Pillar Review Template (1.4.1)").
- Node 26 or newer, which runs the TypeScript scripts directly. Nothing is installed.
- Sub-agents (Claude Code: Agent tool; Cursor: Task tool) for reading prep meetings and the board deck and for the trace check; without them, the main agent does the same reading one source at a time ([source_agents.md](references/source_agents.md)).
- For the asks slide (optional): read access to the P&T Pillar to Pillar Asks List, and the `initiative` tool's `cone` command run from the TPM's own shell ([data_sources.md](references/data_sources.md#cone-forecast)). Never ask for, read, or print the Jira token.

## Write gate

Writes to **Google Drive** only. A new deck is one Google Slides file, a `copy_file` copy of the template placed in the pillar's folder under the review's year ([data_sources.md](references/data_sources.md#pillar-folder); else the previous review deck's folder, or My Drive), filled through the Slides MCP. Nothing is copied or written until the user approves the Step 10 summary with an explicit yes; a missing year folder is created only on a yes. An update edits only the deck the TPM names, one this skill built, after the TPM approves its change list. The template, the previous deck, the board update deck, and every prep meeting file are read only. The skill never trashes, replaces, or shares a file, never deletes a slide, and never writes to Jira or the Product Review Sign-Up Sheet.

## Available Scripts

| Script | Purpose |
| --- | --- |
| [`scripts/build_requests.ts`](scripts/build_requests.ts) | Builds the Google Slides requests for the Pillar Review deck, or the edits for an existing deck |
| `scripts/review_schema.ts`, `scripts/text_utils.ts`, `scripts/validate.ts`, `scripts/request_utils.ts`, `scripts/table_rows.ts`, `scripts/deck_plans.ts`, `scripts/build_new.ts`, `scripts/snapshot.ts`, `scripts/build_update.ts` | Modules `build_requests.ts` imports (never run on their own): review.json types and limits, date and text helpers, validation, text-style requests, table rows, per-slide plans, the new-deck build, the deck read, and the update build |
| [`scripts/check_deck.ts`](scripts/check_deck.ts) | Flags leftover `{{TOKENS}}` and template placeholders in a filled deck read back from Slides |
| [`scripts/deck_constants.ts`](scripts/deck_constants.ts) | Template slide ids and key topic prompts, shared by the builder and `check_deck.ts` |
| [`scripts/slides_api.ts`](scripts/slides_api.ts) | Drawing helper the builder uses (identical copy in each Slides skill) |
| `scripts/package.json`, `scripts/tsconfig.json` | Module marker, strict TS settings |

## Instructions

Read [references/step_details.md](references/step_details.md) for each step before doing it: procedure, limits, and the tables to show.

1. **Ask for the pillar and the review date** unless both are named; never guess a date. To change an existing deck, use [Update an existing deck](#update-an-existing-deck).
2. **Find the previous review** in the pillar's Drive folder and confirm it; read its date, actions, leads, and leadership. With none, ask for the window start.
3. **Find the pillar's L1s** by its Jira label; the user drops or adds keys. Never guess a label or key.
4. **Read Jira:** the L1s, their L2s, and pillar-labeled L2s under other pillars' L1s; the user confirms the L2 lists. Note `jira_as_of`.
5. **Confirm milestones and collect evidence** for each launch. Press for it; never invent a number or a quote.
6. **Group the work, then the board, asks, and key efforts slides**, each approved in turn. A sub-agent reads the board deck and returns a tile table ([source_agents.md](references/source_agents.md#board-deck-reader)). Leave out an optional slide without data.
7. **Previous actions and product reviews:** ask each action's status; read the sign-up sheet rows in the window.
8. **Propose demo candidates**; the TPM confirms each row, presenter, and ready date.
9. **Key topics from prep meetings.** With none, `key_topics` is `[]`. Otherwise one read-only sub-agent per meeting returns candidates with timestamped quotes ([source_agents.md](references/source_agents.md#meeting-reader)); the TPM picks up to three of five; draft only from the quotes, run the [trace check](references/source_agents.md#key-topic-trace-check), then get the TPM's approval.
10. **Summary and approval.** Write `review.json`, run `node <skill-dir>/scripts/build_requests.ts --data review.json --out-dir work/slides`, show the section tables, and ask "Create this deck in <folder>?". Continue only on a yes.
11. **Create and fill the deck** as [slides_flow.md](references/slides_flow.md) says, then read the filled deck again into `deck-after.json` and run `node <skill-dir>/scripts/check_deck.ts --deck deck-after.json`; fix any leftover by an update in place.
12. **Report** the link, the pre-read send-by day, a Slack draft for the TPM (never post it), one line per slide, and milestones still without evidence.
13. **Allocation percents (only when the TPM asks).** Follow the Allocation section of [data_sources.md](references/data_sources.md): ask for the quarter's dates and a KPI dashboard CSV export, then give the TPM the percents to type in. The skill never writes them into the deck.

## Update an existing deck

For a deck this skill built: read it, run `build_requests.ts --deck deck.json`, show `plan.json` `changes`, and ask "Apply these N changes to <deck title>?"; continue only on a yes. Never build a copy. After the send, read the deck again and run `check_deck.ts`. Steps: [references/step_details.md](references/step_details.md#update-an-existing-deck).

## Examples

**Example 1: New deck**

- Request: "Build the pillar review for the Platform pillar."
- Result: Reads the last deck, Jira, the Asks sheet and the sign-up sheet, shows each proposed row for the TPM to approve, then builds the deck in the pillar's Drive folder and gives the pre-read send-by day.

**Example 2: Update in place**

- Request: "Update the pillar review deck with this week's launches."
- Result: Updates only the sections it built, keeping the TPM's edits, and reports what changed.

## Quality rules

Short form; the full text of each rule is in [references/step_details.md](references/step_details.md#quality-rule-details).

1. Nothing is copied into Drive before the Step 10 yes; the template, previous deck, board update deck, and prep meeting files are never written.
2. Every request sent to Slides comes unchanged from a `batch-NN.json` that `scripts/build_requests.ts` wrote.
3. Every milestone is in the review window and confirmed by the TPM, with the TPM's evidence or listed in its speaker notes as owed. No metric or feedback is invented.
4. Every previous action comes from the previous deck, with a status the TPM gave.
5. Product review rows come from the sign-up sheet, for the confirmed L1s, within the review window.
6. Exactly three key topic slides; a filled one holds a topic the TPM approved after the trace check. Nothing invented, nobody quoted unless the TPM asks, no Jira key.
7. Every board row maps to a confirmed L2 or is another team's tile that waits on the pillar; nothing is called shipped unless Jira or the TPM says so; every board and key effort row sits under an approved group.
8. The appendix has one slide per confirmed pillar L1, then one per other L1 a kept pillar-labeled L2 rolls up to; allocation shows —%, which the TPM fills in (Step 13).
9. Today's actions slide is left for the meeting.
10. No Jira key or source note is printed on a slide; they sit in its speaker notes under `Reference`, and the TPM's text above that line is kept.
11. A slide is reported viewed only when its thumbnail was opened in this run.
12. An update writes only the approved changes, to the deck the TPM named, and never deletes a slide.
13. The asks slide holds only committed asks whose Dependent Pillar is this pillar, each verdict from the cone against the need-by day; the sheet is never written.
14. The deck is the pre-read, filed in the pillar's folder under the review's year; nothing is posted or sent.
15. The filled deck passes `scripts/check_deck.ts`.

## Troubleshooting

Each case in full: [references/step_details.md](references/step_details.md#troubleshooting).

- **Drive or Slides is missing:** stop; there is no PPTX fallback.
- **Jira or Sheets is missing:** say which slides will need manual input and ask whether to continue.
- **`copy_file` fails:** ask the user to get the template shared with them.
- **A script exits non-zero:** fix each line it prints in `review.json` and rerun or update in place; never edit the script or patch elements.
- **A sub-agent does not answer or cannot read a file:** send its brief once more, then continue without that source and say so.
- **A fill stopped part way, the title exists, or the cone is unavailable:** see the step details.
- **A source read fails or the data fails validation:** name the failing source, validate the rows before the TPM approves them, and mark the section unavailable instead of inventing content.

## Limitations

- Writes only as Write gate says; the current review's actions slide is left for the meeting, and nothing is posted.
- One initiative: `tpm-initiative-review-deck`; the curated portfolio: `tpm-initiative-report`; no skill covers several initiatives.

## Related skills

- `tpm-status-report` writes a program status report with RAG health.
