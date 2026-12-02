---
name: tpm-pillar-review-deck
description: >-
  Triggers: "pillar review", "/tpm-pillar-review-deck". Builds a pillar review deck in
  Slides. Not for: one initiative review.
metadata:
  author: TPM Skills Repository <tech-pmo@workiva.com>
  tags: [tpm, pillar-review, google-slides, google-drive, google-sheets, jira, tpmo, leadership]
  version: "1.7.1"
  updated: "2026-12-02"
---

# tpm-pillar-review-deck

## Purpose

- Build a pillar's Pillar Review deck in Google Slides from the last deck, Jira, the Asks sheet, the sign-up sheet and prep meetings; the TPM approves every row.
- Update a deck it built in place, keeping the TPM's edits.
- Builds a pillar's Pillar Review deck in Google Slides: launches since the last review, a board roadmap check, key efforts, the asks other pillars made of this one with a cone-of-probability verdict against each need-by day, last review's actions, key topics, product reviews, demo candidates, and an L1/L2 appendix. Files the deck in the pillar's Drive folder by year and gives the pre-read send-by day. Updates a deck it built in place, keeping the TPM's edits.

Full human context, deck anatomy, setup, and failure modes: [process-reference.md](references/process-reference.md). Template ids, tokens, and styles: [references/template_contract.md](references/template_contract.md). Data file the builder reads: [references/review_json.md](references/review_json.md) (sample: [assets/example_review.json](assets/example_review.json)). Where each field comes from: [references/data_sources.md](references/data_sources.md). Google Slides flow (copy, send, check): [references/slides_flow.md](references/slides_flow.md).

`<skill-dir>` is this skill's folder. Work in a scratch folder such as `"$(mktemp -d)"`, never inside `<skill-dir>`.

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
- Node 26 or newer, which runs the TypeScript script directly to build the Slides requests. Nothing is installed.
- For the asks slide (optional): the Google Sheets MCP with read access to the P&T Pillar to Pillar Asks List, and the `initiative` command line tool from the `tpm-utility-apps` repo with its `cone` command, run with `JIRA_BASE_URL` and `JIRA_API_TOKEN` set in the TPM's own shell. Never ask for, read, or print the token.

## Write gate

Writes to **Google Drive** only. A new deck is one Google Slides file, a `copy_file` copy of the template placed in the pillar's folder under the review's year ([data_sources.md](references/data_sources.md#pillar-folder); else the previous review deck's folder, or My Drive), filled through the Slides MCP. Nothing is copied or written until the user approves the Step 10 summary with an explicit yes; a missing year folder is created only on a yes. An update edits only the deck the TPM names, one this skill built, after the TPM approves its change list. The template, the previous deck, the board update deck, and every prep meeting file are read only. The skill never trashes, replaces, or shares a file, never deletes a slide, and never writes to Jira or the Product Review Sign-Up Sheet.

## Available Scripts

| Script | Purpose |
| --- | --- |
| [`scripts/build_requests.ts`](scripts/build_requests.ts) | Builds the Google Slides requests for the Pillar Review deck, or the edits for an existing deck |
| [`scripts/slides_api.ts`](scripts/slides_api.ts) | Drawing helper the builder uses (identical copy in each Slides skill) |
| `scripts/package.json`, `scripts/tsconfig.json` | Module marker, strict TS settings |

## Instructions

1. **Ask for the pillar and the review date** unless the request names both. The review date defaults to the next meeting the user names; do not guess one. If the TPM already has this review's deck and wants it changed, follow [Update an existing deck](#update-an-existing-deck) instead: never build a copy to change a deck.
2. **Find the previous review.** Resolve the pillar's Drive folder and search it first ([data_sources.md](references/data_sources.md#pillar-folder), [previous deck](references/data_sources.md#previous-pillar-review-deck)), and confirm the deck with the user. Read `previous_review_date`, the previous actions, the leads, and leadership from it. With no previous deck, ask for the window start.
3. **Find the pillar's L1s.** Look the pillar up in the [Pillar → Jira label table](references/data_sources.md#pillar--jira-label) and search TPMO Initiatives with that label. Show the list (key, name, status) and let the user drop initiatives or add keys. A pillar not in the table needs its label or explicit L1 keys from the user; never guess either. Ask for the pillar's team projects now if the table lists none (Step 4 uses them).
4. **Read Jira.** Resolve fields by name, fetch the confirmed L1s and their L2s, and also the pillar-labeled L2s under an L1 the pillar does not own. Show both lists, preselect every L2 that is not Done (plus any Done L2 with a C0, EAP, or GA date in the review window), and let the user drop L2s or add keys. Note today's date as `jira_as_of`. Limits and the `excluded` rule: [references/step_details.md](references/step_details.md#step-4-read-jira).
5. **Confirm milestones and collect evidence.** Show the candidate milestones (L2, gate, date). Ask the TPM to add or drop rows, then, for each launch, ask for data, metrics, or customer feedback. This step matters most: press for evidence, and leave `evidence` empty only when the TPM has none yet. Never invent a number or a quote.
6. **Group the work, then the board, key efforts, and asks slides.** The TPM approves each of these, in this order, and both the board and key efforts slides use the approved groups:
   - **Groups:** the pillar's in-flight L2s and the asks other teams logged with it, under a few groups named for what they drive.
   - **Board (optional):** map every pillar tile on the latest board (BoD) update deck to an L2, compare it with Jira and the prep meetings, and propose a row with a call for each. With no board deck, leave `board` out.
   - **Asks of the pillar (optional):** list the committed asks other pillars made of this one, run the cone for each ask that has a ticket, and show an on-track or at-risk verdict against its need-by day. With no asks, leave `asks` out.
   - **Key efforts (optional):** one or a few capabilities per group, up to eight rows, never an L2 a board tile shows. With none, leave `solutions` out.

   Sources, verdict rules, and row limits: [references/step_details.md](references/step_details.md#step-6-group-the-work-then-the-board-key-efforts-and-asks-slides).

7. **Previous actions and product reviews.** Ask the status of each previous action (Done, In progress, Blocked, Dropped). Read the Product Review Sign-Up Sheet rows for the pillar's L1s in the review window, from every tab, as in [data_sources.md](references/data_sources.md#product-review-sign-up-sheet).
8. **Propose demo candidates.** Offer a list with a one-line reason each, as in [data_sources.md](references/data_sources.md#demo-candidates). The TPM confirms each row, the presenter, and the ready date. Label a demo of unfinished work `Prototype`.
9. **Key topics from prep meetings.** Ask which prep meetings the pillar held since the previous review. With none, or when the TPM prefers to write the topics in the deck, set `key_topics` to `[]`. Otherwise read each meeting's transcript and pre-read deck, propose up to five candidates in one table, let the TPM pick up to three, and draft each pick only from what the sources say; a field the sources do not support stays `""`. Procedure: [references/step_details.md](references/step_details.md#step-9-key-topics-from-prep-meetings).
10. **Summary and approval.** Write `review.json` as in [review_json.md](references/review_json.md), then run:

    ```bash
    node <skill-dir>/scripts/build_requests.ts --data review.json --out-dir work/slides
    ```

    Do not edit the script. Show one table per section and the deck title, slide count, and folder, then ask "Create this deck in <folder>?" (or, when the title exists, whether to update that deck or create `<title> (2)`). Apply the edits, rebuild, and do not continue without a yes. Tables to show: [references/step_details.md](references/step_details.md#step-10-summary-and-approval).

11. **Create and fill the deck.** Follow [slides_flow.md](references/slides_flow.md): copy the template, check its slide ids, send every batch in `plan.json` order, fill the speaker notes (`plan.json` `followUp`: read the new deck and run update mode with `--only notes`), and view every slide's thumbnail.
12. **Report.** Give the deck link, the pre-read send-by day from `plan.json` `preRead`, a short Slack message for the TPM to send (never post it), one line per slide from the check, and the milestones still without evidence. What to include: [references/step_details.md](references/step_details.md#step-12-report).

## Update an existing deck

Use this when the TPM wants a deck this skill built brought up to date. Edit their deck and never build a copy: read it, build the change list with `build_requests.ts --deck deck.json`, show `plan.json` `changes`, and ask "Apply these N changes to <deck title>?"; continue only on a yes. Full steps: [references/step_details.md](references/step_details.md#update-an-existing-deck).

## Examples

**Example 1: New deck**

- Request: "Build the pillar review for the Platform pillar."
- Result: Reads the last deck, Jira, the Asks sheet and the sign-up sheet, shows each proposed row for the TPM to approve, then builds the deck in the pillar's Drive folder and gives the pre-read send-by day.

**Example 2: Update in place**

- Request: "Update the pillar review deck with this week's launches."
- Result: Updates only the sections it built, keeping the TPM's edits, and reports what changed.

## Quality rules

1. Nothing is copied into Drive before the user says yes to the Step 10 summary, and the template, previous deck, board update deck, and prep meeting files receive no writes.
2. Every request sent to Slides comes from a `batch-NN.json` that `scripts/build_requests.ts` wrote. None is hand-written or edited.
3. Every milestone falls inside the review window and was confirmed by the TPM. Each one has evidence from the TPM, or its speaker notes list it as still owed; the slide never marks it. No metric or feedback is invented.
4. Every previous action comes from the previous deck, with a status the TPM gave.
5. Product review rows come from the sign-up sheet, for the pillar's confirmed L1s, within the review window.
6. The deck has exactly three key topic slides. A filled one holds a topic the TPM approved in Step 9. Nothing is invented, no person is quoted unless the TPM asks, and no topic names a Jira key. Details: [references/step_details.md](references/step_details.md#quality-rule-details).
7. Every board row maps to an L2 the TPM confirmed, or is another team's tile that waits on the pillar (`key` `""`). No row calls an item shipped unless Jira or the TPM says so, and every board and key effort row sits under an approved group. Details: [references/step_details.md](references/step_details.md#quality-rule-details).
8. The appendix has one slide per confirmed pillar L1 with that L1's L2s, then one slide per other L1 that a kept pillar-labeled L2 rolls up to. Allocation shows as —% for the TPM to type over. Details: [references/step_details.md](references/step_details.md#quality-rule-details).
9. The actions slide for the current review is left for the meeting.
10. No Jira key or source note is printed on a slide, the appendix included: each slide's keys and sources are in its speaker notes, under the `Reference` line, and text the TPM writes above that line is kept.
11. The report says a slide was viewed only when its thumbnail was opened in this run.
12. An update writes only to the deck the TPM named, only after they approve its change list, and only the changes in that list. It never rewrites key topic text that is not a prompt, the title slide, footers, or today's actions table, and never deletes a slide. Details: [references/step_details.md](references/step_details.md#quality-rule-details).
13. Every row on the asks slide is a committed ask from the Asks sheet whose Dependent Pillar is this pillar. Its verdict compares the cone's average day with the sheet's need-by day; an ask with no ticket shows Ticket missing, and with no cone run every verdict is Unknown. The sheet is never written. Details: [references/step_details.md](references/step_details.md#quality-rule-details).
14. The deck is the pre-read. The report gives its send-by day and a draft message; nothing is posted or sent, and the deck goes in the pillar's folder under the review's year.

## Troubleshooting

- **Drive or Slides is missing:** stop; there is no PPTX fallback.
- **Jira or Sheets is missing:** say which slides will need manual input and ask whether to continue.
- **`copy_file` says not found or permission denied:** ask the user to get the template shared with them.
- **`build_requests.ts` exits non-zero:** fix each `build_requests:` line in `review.json` and rerun; do not edit the script.
- **A fill stopped part way, or the title already exists:** see [references/step_details.md](references/step_details.md#partial-fills).
- **The `initiative` tool or `cone` command is unavailable:** the asks slide still builds with every verdict Unknown ([data_sources.md](references/data_sources.md#cone-forecast)).
- **A source read fails or the data fails validation:** name the failing source (Jira, a sheet or the last deck), validate the rows before the TPM approves them, and mark the section as unavailable instead of inventing content.

## Limitations

- Writes are limited as in Write gate; the template, previous deck, board update deck and prep meeting files are read only.
- The current review's actions slide is left for the meeting; nothing is posted.
- For one initiative use `tpm-initiative-review-deck`, for the curated portfolio `tpm-initiative-report`; none covers several initiatives.

## Related skills

- `tpm-status-report` writes a program status report with RAG health.
