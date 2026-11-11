---
name: tpm-initiative-review
description: >-
  Builds a stakeholder share-out deck, as a Google Slides file in the user's
  Drive, for the TPMO initiatives the user names by ticket key. Triggers: "stakeholder share-out", "stakeholder share out deck",
  "initiative review deck", "/tpm-initiative-review". Not for: the curated
  TPMO portfolio deck (use tpm-initiative-report) or a written program status
  report (use tpm-status-report).
version: 1.4.5
updated: 2026-11-11
author: TPM Skills Repository
tags: [tpm, stakeholder, share-out, jira, google-slides, initiative, capability]
---

# tpm-initiative-review

Full human context and failure modes: [process-reference.md](process-reference.md).
Slide contract, hierarchy, and Jira fields: [references/deck_contract.md](references/deck_contract.md).
Data file the builder reads, and the extractor that writes it: [references/live_data_format.md](references/live_data_format.md).
Google Slides flow (create, send, check): [references/slides_flow.md](references/slides_flow.md).

## Task detection

Run this when the user wants a stakeholder share-out or initiative review deck and names one or more TPMO initiatives.

Do not run it for the curated all-TPMO portfolio deck (`tpm-initiative-report`) or a written status report (`tpm-status-report`). A dashboard URL is context, not a list of initiatives.

## How to run

Jira tools come from the Atlassian MCP server (Claude Code: `mcp__atlassian__<tool>`, for example `mcp__atlassian__jira_batch_get_issues`; Cursor: the same tool name on the Atlassian MCP server). If the Atlassian MCP server is missing or a Jira call fails, stop and tell the user. Do not build the deck without Jira, and do not build it from `test/fixtures/` or data left over from an earlier run.

The deck is built in Google Slides through the Google Drive MCP and the Google Slides MCP, both signed in. If either is missing, stop and tell the user; there is no PPTX fallback.

`<skill-dir>` below is this skill's folder, the one that contains this `SKILL.md`. The data file is written only by `<skill-dir>/scripts/extract_jira.js`, and the slide requests only by `<skill-dir>/scripts/slides_requests.js`. Node.js is the only other requirement; nothing is installed.

## Write gate

Writes to **Google Drive** only: one new Google Slides file in the user's My Drive, created with the Drive MCP `create_file` tool and filled through the Slides MCP, after the user confirms in step 7 with an explicit yes. Nothing is created before that confirmation. The skill never overwrites, trashes, or shares a file. A deck with the same title is left alone and a new file is made.

## Steps

1. **Require ticket keys.** Collect every TPMO key the user named. If they named none, ask which initiatives to include and stop. Do not choose keys from a dashboard, a pillar, a label, or `tpm-initiative-report`'s curated list.
2. **Confirm each key is an Initiative.** Fetch it with `jira_batch_get_issues`. If a key is not an Initiative, say what it is and stop. Do not walk up to a parent or down into children they did not name. If status and capabilities are split across two keys (the curated report does this for BYOF: PRG-165 holds status, TPMO-47 holds the epics), ask which key holds the status and which holds the capabilities, and stop until the user answers.
3. **Resolve fields and the link type by name** before reading values, with `jira_get_fields` and `jira_get_link_types`. Use the fallbacks in [references/deck_contract.md](references/deck_contract.md#fields) only when the name match is missing or ambiguous, and say so in the delivery note. Do not guess the composition link type. Write every id that differs from a fallback, and the Next Milestone id when that field exists, to a `fields.json` for step 5 ([live_data_format.md — Extractor](references/live_data_format.md#extractor) lists the names).
4. **Fetch the named initiatives, then their L2 capabilities.** Call `jira_batch_get_issues` with every named key and the fields in [references/deck_contract.md](references/deck_contract.md#fields) plus `summary`, `status`, `issuetype`, `assignee`, `description`, and `issuelinks`. An L2 is a `Contents` link on an initiative where `inwardIssue` is set and the linked issue type is Epic. A linked issue often has no `issuetype` in the response; treat it as a candidate, and the extractor drops it once its own fetch shows a type other than Epic. If the step 2 fetch did not request all of these fields, fetch the initiatives again. Then call `jira_batch_get_issues` with every L2 key and the same fields. Do not fetch L3 delivery epics. Keep each result as a file: a large result is already saved to a file, so use that path; if a result came back inline, write it unchanged to a temporary file. Do not paste or retype Jira data. If any issue in `failed` came back with an error, fetch just those keys again and keep that result file too.
5. **Extract the data file.** Do not write the data file by hand:

   ```bash
   node <skill-dir>/scripts/extract_jira.js --keys <KEY1,KEY2> --pulled "$(date +%F)" [--fields fields.json] --out "$(mktemp -d)/shareout.json" <result files>
   ```

   `--keys` is the named keys in the user's order. Exit 3 names the issues missing from the result files: fetch them and run again. Exit 2 means the input is not usable (for example a key is not an Initiative): say why and stop. Keep any `retired heading` warning it prints on stderr for the delivery note: the ticket still uses an old template heading, and that section is missing from the deck until the owner renames it. Keep any `no issue type` warning too: an L2's outward Contents link has no issue type, so the L2 is not marked SHARED; fetch the linked issue with the others and run again.

6. **Build the Slides requests.** Optionally pass `--assets <urls.json>`, a JSON object mapping `workiva-logo-steel.png` and `workiva-logo-white.png` to public `https` image URLs; Slides cannot take a local file, so without it the slides show the text wordmark.

   ```bash
   node <skill-dir>/scripts/slides_requests.js --data <data.json> --out-dir <work>/slides [--assets <urls.json>]
   ```

   `<data.json>` is the `--out` file from step 5.

   - If it exits non-zero, fix each `slides_requests:` line in the data file's source and run again: for a Jira problem, fetch again and rerun the extractor. Do not edit the data file, the extractor, or the builder to get past a validation error.
   - Do not write Slides requests by hand and do not build the deck from another library.
   - Keep the slide list and the `warning` lines it prints for the delivery note. They include In Progress capabilities whose Status Update is more than 14 days old (or whose Status Update date could not be read, so its age was not checked), and open capabilities whose EAP or GA date has passed.

7. **Confirm, then create the deck.** Tell the user the deck title (`title` in `<work>/slides/plan.json`) and its slide count, and ask: "Create this Google Slides deck in your My Drive?" Wait for a yes. Then follow [references/slides_flow.md](references/slides_flow.md): create the empty deck, send every `batch-NN.json` in order, delete the starting slide, and check each slide's thumbnail.

8. **Report.** Reply with the items in [references/deck_contract.md — Delivery note](references/deck_contract.md#delivery-note): the deck link, and one line per slide from the flow's check step.

## Quality rules

- No ticket keys in the user message means no deck.
- No Atlassian MCP means no deck.
- Every request sent to Slides comes from a `batch-NN.json` that `scripts/slides_requests.js` wrote from the data file, and the data file is the output of `scripts/extract_jira.js` run on saved Jira results. No hand-written data file or requests, no hand edits to the deck.
- Nothing is created in Drive before the user confirms in step 7, and an existing file is never overwritten.
- The data file has one initiative per named key, in the order given, and one `capabilities` entry per L2 Epic linked by inward `Contents`, in Jira link order. No other children appear.
- `risks` and `blockers` are the description section text or `null`. Never write a risk, blocker, or ask that is not in that section.
- `rag`: write the Program Status value exactly as Jira holds it, or `null` when unset; never fill in a health the field does not hold.
- An L2 that `partly makes up` another initiative stays under the named initiative, with the other parent keys in `sharedWith`.
- `statusUpdateDate` is the bracketed date at the start of the Status Update, or `null`. Never the issue's updated timestamp.
- The delivered file is a Google Slides deck, private to its owner. It is not shared.
- The delivery note says a slide was viewed only when its thumbnail was opened in this run.
