---
name: tpm-initiative-review
description: >-
  Builds a stakeholder share-out deck, as a Google Slides file in the user's
  Drive, for the TPMO initiatives the user names by ticket key. Triggers: "stakeholder share-out", "stakeholder share out deck",
  "initiative review deck", "/tpm-initiative-review". Not for: the curated
  TPMO portfolio deck (use tpm-initiative-report) or a written program status
  report (use tpm-status-report).
version: 1.2.0
updated: 2026-11-05
author: TPM Skills Repository
tags: [tpm, stakeholder, share-out, jira, google-slides, initiative, capability]
---

# tpm-initiative-review

Full human context and failure modes: [process-reference.md](process-reference.md).
Slide contract, hierarchy, and Jira fields: [references/deck_contract.md](references/deck_contract.md).
Data file the builder reads: [references/live_data_format.md](references/live_data_format.md).
Google Slides flow (create, send, check): [references/slides_flow.md](references/slides_flow.md).

## Task detection

Run this when the user wants a stakeholder share-out or initiative review deck and names one or more TPMO initiatives.

Do not run it for the curated all-TPMO portfolio deck (`tpm-initiative-report`) or a written status report (`tpm-status-report`). A dashboard URL is context, not a list of initiatives.

## How to run

Jira tools come from the Atlassian MCP server (Claude Code: `mcp__atlassian__<tool>`, for example `mcp__atlassian__jira_batch_get_issues`; Cursor: the same tool name on the Atlassian MCP server). If the Atlassian MCP server is missing or a Jira call fails, stop and tell the user. Do not build the deck without Jira, and do not build it from `test/fixtures/` or data left over from an earlier run.

The deck is built in Google Slides through the Google Drive MCP and the Google Slides MCP, both signed in. If either is missing, stop and tell the user; there is no PPTX fallback.

`<skill-dir>` below is this skill's folder, the one that contains this `SKILL.md`. The slide requests are written only by `<skill-dir>/scripts/slides_requests.js`. Node.js is the only other requirement; nothing is installed.

## Write gate

Writes to **Google Drive** only: one new Google Slides file in the user's My Drive, created with the Drive MCP `create_file` tool and filled through the Slides MCP, after the user confirms in step 7 with an explicit yes. Nothing is created before that confirmation. The skill never overwrites, trashes, or shares a file. A deck with the same title is left alone and a new file is made.

## Steps

1. **Require ticket keys.** Collect every TPMO key the user named. If they named none, ask which initiatives to include and stop. Do not choose keys from a dashboard, a pillar, a label, or `tpm-initiative-report`'s curated list.
2. **Confirm each key is an Initiative.** Fetch it with `jira_batch_get_issues`. If a key is not an Initiative, say what it is and stop. Do not walk up to a parent or down into children they did not name. If status and capabilities are split across two keys (the curated report does this for BYOF: PRG-165 holds status, TPMO-47 holds the epics), ask which key holds the status and which holds the capabilities, and stop until the user answers.
3. **Resolve fields and the link type by name** before reading values, with `jira_get_fields` and `jira_get_link_types`. Use the fallbacks in [references/deck_contract.md](references/deck_contract.md#fields) only when the name match is missing or ambiguous, and say so in the delivery note. Do not guess the composition link type.
4. **Fetch each named initiative and its L2 capabilities.** For the initiative, read status, assignee, Program Status (health), and the Vision and PMO Lead description sections. An L2 is a `Contents` link on the initiative where `inwardIssue` is set and the linked issue type is Epic. Keep the link order Jira returns. Ignore every other link type. Do not fetch or list L3 delivery epics under those capabilities.
5. **Read each L2.** Status, assignee, Status Update, Program Status (health), description sections (Blockers, Elevated Risks & Issues, leads), milestone date fields, and outward `Contents` links (`partly makes up`) to other initiatives.
6. **Write the data file, then build the Slides requests.** Write one JSON file in the shape of [references/live_data_format.md](references/live_data_format.md) to a temporary path (for example `"$(mktemp -d)/shareout.json"`), with initiatives in the user's order. Then run:

   ```bash
   node <skill-dir>/scripts/slides_requests.js --data <data.json> --out-dir <work>/slides
   ```

   - If it exits non-zero, fix each `slides_requests:` line in the data file and run it again. Do not edit the script to get past a validation error.
   - Do not write Slides requests by hand and do not build the deck from another library.
   - Keep the slide list and the `warning` lines it prints for the delivery note.

7. **Confirm, then create the deck.** Tell the user the deck title (`title` in `<work>/slides/plan.json`) and its slide count, and ask: "Create this Google Slides deck in your My Drive?" Wait for a yes. Then follow [references/slides_flow.md](references/slides_flow.md): create the empty deck, send every `batch-NN.json` in order, delete the starting slide, and check each slide's thumbnail.

8. **Report.** Reply with the items in [references/deck_contract.md — Delivery note](references/deck_contract.md#delivery-note): the deck link, and one line per slide from the flow's check step.

## Quality rules

- No ticket keys in the user message means no deck.
- No Atlassian MCP means no deck.
- Every request sent to Slides comes from a `batch-NN.json` that `scripts/slides_requests.js` wrote from the data file. No hand-written requests, no hand edits to the deck.
- Nothing is created in Drive before the user confirms in step 7, and an existing file is never overwritten.
- The data file has one initiative per named key, in the order given, and one `capabilities` entry per L2 Epic linked by inward `Contents`, in Jira link order. No other children appear.
- `risks` and `blockers` are the description section text or `null`. Never write a risk, blocker, or ask that is not in that section.
- `rag` is the stored Program Status value (for example `At Risk (Yellow)`), or `null` when unset. Never write a value Jira does not hold, such as On Track.
- An L2 that `partly makes up` another initiative stays under the named initiative, with the other parent keys in `sharedWith`.
- `statusUpdateDate` is the bracketed date at the start of the Status Update, or `null`. Never the issue's updated timestamp.
- The delivered file is a Google Slides deck, private to its owner. It is not shared.
- The delivery note says a slide was viewed only when its thumbnail was opened in this run.
