---
name: tpm-pillar-review-deck
description: >-
  Builds a pillar's Pillar Review deck in Google Slides from a clean template: title,
  agenda, milestones achieved since the previous review with data and customer feedback
  on each launch, the previous review's action items, three placeholder key topic slides
  the TPM fills in, a product review rollup, demo candidates for All P&T Product Reveals, a
  blank actions slide for the meeting, and an appendix with one L1/L2 slide per
  initiative, with blank allocation percents and L2s under another pillar's L1. Reads the
  previous review's deck, Jira, and the Product Review Sign-Up Sheet, and copies the
  template into Drive only after the TPM approves the content.
  Triggers: "pillar review deck", "build the pillar review", "prep the pillar review",
  "/tpm-pillar-review-deck".
  Not for: a named-initiative stakeholder share-out (use tpm-initiative-review), the
  curated TPMO portfolio deck (use tpm-initiative-report), a written status report (use
  tpm-status-report), or one team's sprint review slide (use tpm-sprint-review-slide).
version: 1.2.2
updated: 2026-11-16
author: TPM Skills Repository
tags: [tpm, pillar-review, google-slides, google-drive, google-sheets, jira, tpmo, leadership]
---

# tpm-pillar-review-deck

Full human context, deck anatomy, setup, and failure modes: [process-reference.md](process-reference.md).
Template ids, tokens, and styles: [references/template_contract.md](references/template_contract.md).
Data file the builder reads: [references/review_json.md](references/review_json.md) (sample: [references/example_review.json](references/example_review.json)).
Where each field comes from: [references/data_sources.md](references/data_sources.md).
Google Slides flow (copy, send, check): [references/slides_flow.md](references/slides_flow.md).

`<skill-dir>` is this skill's folder. Work in a scratch folder such as `"$(mktemp -d)"`, never inside `<skill-dir>`.

## Task detection

Run this skill when a TPM wants the deck for a Pillar Review: the recurring session where a pillar's leads meet senior P&T leadership. Do not run it for a share-out about named initiatives (`tpm-initiative-review`), the TPMO portfolio deck (`tpm-initiative-report`), a written status report (`tpm-status-report`), or a sprint review (`tpm-sprint-review-slide`).

## Prerequisites

- Google Drive, Google Slides, and Google Sheets MCPs, signed in, and the Atlassian MCP for Jira. If Drive or Slides is missing, stop: there is no PPTX fallback. If Jira or Sheets is missing, say which slides will need manual input and ask whether to continue.
- View permission on the template, `1Z3m1_leBdJw4NPmSxaabJ5eFQyhdv2SDpTRqPulVNGo` ("Pillar Review Template (1.2.0)"). If `copy_file` says not found or permission denied, ask the user to get that file shared with them.
- `node` (the repo's `.nvmrc` major or newer) to build the Slides requests. Nothing is installed.

## Write gate

Writes to **Google Drive** only: one new Google Slides file, a `copy_file` copy of the template placed in the previous review deck's folder (or My Drive), filled through the Slides MCP. Nothing is copied or written until the user approves the Step 8 summary with an explicit yes. The template and the previous deck are read only. The skill never overwrites, trashes, or shares a file. If the title already exists, Step 8 asks, and an approved rebuild goes into a new file titled `<title> (2)`. The same `(N)` suffix applies after a failed fill: ask the TPM to trash or rename the partly filled copy, fix `review.json`, rerun Step 8, and only then copy into `<title> (2)` or the next free suffix. It never writes to Jira or the Product Review Sign-Up Sheet.

## Steps

1. **Ask for the pillar and the review date** unless the request names both. The review date defaults to the next meeting the user names; do not guess one.
2. **Find the previous review.** Search Drive as in [data_sources.md](references/data_sources.md#previous-pillar-review-deck) and confirm the deck with the user. Read `previous_review_date`, the previous actions, the leads, and leadership from it. With no previous deck, ask for the window start.
3. **Find the pillar's L1s.** Look the pillar up in the [Pillar → Jira label table](references/data_sources.md#pillar--jira-label) and search TPMO Initiatives with that label. Show the list (key, name, status) and let the user drop initiatives or add keys. A pillar not in the table needs its label or explicit L1 keys from the user; never guess either.
4. **Read Jira.** Resolve fields by name, then fetch the confirmed L1s and their L2s as in [data_sources.md](references/data_sources.md#jira). Also fetch pillar-labeled L2s that roll up to an L1 the pillar does not own, as in [data_sources.md](references/data_sources.md#l2s-under-another-pillars-l1). Show that second list (parent L1, owning pillar, L2 key, name, status). Preselect every L2 that is not Done, plus any Done L2 with a C0, EAP, or GA date in the review window, and let the user drop L2s or add keys. Each L2 name must be 32 characters or fewer on one appendix line (after the key). When a Jira name is longer, propose a shorter name and use the confirmed short name in `review.json`. Each L2's Customer Zero date is in its description, under the `Customer Zero Date` heading. Note today's date as `jira_as_of`. Build the appendix `capabilities` and the milestone candidates for the review window from both sets. An L2 listed on two slides is still one milestone row per gate.
5. **Confirm milestones and collect evidence.** Show the candidate milestones (L2, gate, date). Ask the TPM to add or drop rows, then, for each launch, ask for data, metrics, or customer feedback. This step matters most: press for evidence, and leave `evidence` empty only when the TPM has none yet. Never invent a number or a quote.
6. **Previous actions and product reviews.** Ask the status of each previous action (Done, In progress, Blocked, Dropped). Read the pillar's tab of the Product Review Sign-Up Sheet for the review window as in [data_sources.md](references/data_sources.md#product-review-sign-up-sheet).
7. **Propose demo candidates.** Offer a list with a one-line reason each, as in [data_sources.md](references/data_sources.md#demo-candidates). The TPM confirms each row, the presenter, and the ready date. Do not propose, draft, or ask about key topics: the TPM writes slides 5–7 in the deck after it is built, and the build leaves bracketed prompts there.
8. **Summary and approval.** Write `review.json` as in [review_json.md](references/review_json.md), then run:

   ```bash
   node <skill-dir>/scripts/build_requests.js --data review.json --out-dir "$WORK/slides"
   ```

   If it exits non-zero, fix each `build_requests:` line in `review.json` and rerun; do not edit the script. Then search the target folder for the `plan.json` title. Show one table per section (milestones with evidence or "pending", previous actions with status, product reviews, demo candidates, pillar L1s with their L2 counts, and any other-pillar L1s with the pillar L2s on each) plus the deck title, slide count, and folder. Ask: "Create this deck in <folder>?" If the title exists, ask instead whether to create `<title> (2)`. Apply the edits, rebuild, and do not continue without a yes.

9. **Create and fill the deck.** Follow [slides_flow.md](references/slides_flow.md): copy the template, check its slide ids, send every batch in `plan.json` order, and view every slide's thumbnail.
10. **Report.** The deck link, one line per slide from the check, the milestones still marked Data/feedback pending, a reminder that slides 5–7 and the agenda's key topic titles are for the TPM to fill in, and that slide 10 is captured live and becomes the next review's action check.

## Quality rules

1. Nothing is copied into Drive before the user says yes to the Step 8 summary, and the template and previous deck receive no writes.
2. Every request sent to Slides comes from a `batch-NN.json` that `scripts/build_requests.js` wrote. None is hand-written or edited.
3. Every milestone falls inside the review window and was confirmed by the TPM. Each one has evidence from the TPM or shows Data/feedback pending. No metric or feedback is invented.
4. Every previous action comes from the previous deck, with a status the TPM gave.
5. Product review rows come from the sign-up sheet's pillar tab within the review window.
6. The deck has exactly three key topic slides holding only the template's bracketed prompts; the agent suggests no key topics.
7. The appendix has one slide per confirmed pillar L1, with that L1's L2s, then one slide per other L1 that a kept pillar-labeled L2 rolls up to. That later slide lists every kept pillar L2 that rolls up to it, including an L2 that also appears on a pillar L1 slide, and no other children of that L1. Each slide shows allocation as —% on that L1 and on each listed L2. The TPM types over a placeholder in the deck when they have a percent.
8. Slide 10 (actions from the current review) is left for the meeting.
9. The report says a slide was viewed only when its thumbnail was opened in this run.

## Related skills

- `tpm-initiative-review` reads the same L1/L2 hierarchy for a named-initiative share-out.
- `tpm-status-report` writes a program status report with RAG health.
