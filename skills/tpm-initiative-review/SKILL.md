---
name: tpm-initiative-review
description: >-
  Builds a stakeholder share-out deck for the TPMO initiatives the user names
  by ticket key. Triggers: "stakeholder share-out", "stakeholder share out deck",
  "initiative review deck", "/tpm-initiative-review". Not for: the curated
  TPMO portfolio deck (use tpm-initiative-report) or a written program status
  report (use tpm-status-report).
version: 1.1.0
updated: 2026-10-29
author: TPM Skills Repository
tags: [tpm, stakeholder, share-out, jira, pptx, initiative, capability]
---

# tpm-initiative-review

Full human context and failure modes: [process-reference.md](process-reference.md).
Slide contract, hierarchy, and Jira fields: [references/deck_contract.md](references/deck_contract.md).
Data file the generator reads: [references/live_data_format.md](references/live_data_format.md).

## Task detection

Run this when the user wants a stakeholder share-out or initiative review deck and names one or more TPMO initiatives.

Do not run it for the curated all-TPMO portfolio deck (`tpm-initiative-report`) or a written status report (`tpm-status-report`). A dashboard URL is context, not a list of initiatives.

## How to run

Jira tools come from the Atlassian MCP server (Claude Code: `mcp__atlassian__<tool>`, for example `mcp__atlassian__jira_batch_get_issues`; Cursor: the same tool name on the Atlassian MCP server). If the Atlassian MCP server is missing or a Jira call fails, stop and tell the user. Do not build the deck without Jira, and do not build it from `test/fixtures/` or data left over from an earlier run.

`<skill-dir>` below is this skill's folder, the one that contains this `SKILL.md`. The deck is built only by `<skill-dir>/scripts/generate.js` with the PptxGenJS bundle vendored at `<skill-dir>/references/vendor/pptxgenjs/`. Node.js is the only other requirement.

## Steps

1. **Require ticket keys.** Collect every TPMO key the user named. If they named none, ask which initiatives to include and stop. Do not choose keys from a dashboard, a pillar, a label, or `tpm-initiative-report`'s curated list.
2. **Confirm each key is an Initiative.** Fetch it with `jira_batch_get_issues`. If a key is not an Initiative, say what it is and stop. Do not walk up to a parent or down into children they did not name. If status and capabilities are split across two keys (the curated report does this for BYOF: PRG-165 holds status, TPMO-47 holds the epics), ask which key holds the status and which holds the capabilities, and stop until the user answers.
3. **Resolve fields and the link type by name** before reading values, with `jira_get_fields` and `jira_get_link_types`. Use the fallbacks in [references/deck_contract.md](references/deck_contract.md#fields) only when the name match is missing or ambiguous, and say so in the delivery note. Do not guess the composition link type.
4. **Fetch each named initiative and its L2 capabilities.** For the initiative, read status, assignee, Program Status RAG, and the Vision and PMO Lead description sections. An L2 is a `Contents` link on the initiative where `inwardIssue` is set and the linked issue type is Epic. Keep the link order Jira returns. Ignore every other link type. Do not fetch or list L3 delivery epics under those capabilities.
5. **Read each L2.** Status, assignee, Status Update, Program Status RAG, description sections (Blockers, Elevated Risks & Issues, leads), milestone date fields, and outward `Contents` links (`partly makes up`) to other initiatives.
6. **Write the data file, then run the generator.** Write one JSON file in the shape of [references/live_data_format.md](references/live_data_format.md) to a temporary path (for example `"$(mktemp -d)/shareout.json"`), with initiatives in the user's order. Then run:

   ```bash
   node <skill-dir>/scripts/generate.js --data <data.json> --out ~/Downloads/Stakeholder_Shareout_<KEYS>.pptx
   ```

   `<KEYS>` is the named keys in the user's order joined by underscores. If Downloads is not writable, write beside the working directory and say where.

   - If it exits non-zero, fix each `generate:` line in the data file and run it again. Do not edit the script to get past a validation error.
   - If it reports the vendored bundle is missing, stop and tell the user to reinstall this skill.
   - Do not write your own PptxGenJS program, `npm install pptxgenjs`, or load it from a CDN.
   - Keep the slide list and the `warning` lines it prints for the delivery note.

7. **Look at the rendered pages.** Render the PPTX to PDF with LibreOffice:

   ```bash
   PPTX=~/Downloads/Stakeholder_Shareout_<KEYS>.pptx   # the --out path from step 6
   OUTDIR="$(dirname "$PPTX")"
   SOFFICE="$(command -v soffice || command -v libreoffice || echo /Applications/LibreOffice.app/Contents/MacOS/soffice)"
   "$SOFFICE" --headless --convert-to pdf --outdir "$OUTDIR" "$PPTX"
   ```

   On claude.ai, where `soffice` is not on `PATH`, use `python3 /mnt/skills/public/pptx/scripts/office/soffice.py --headless --convert-to pdf --outdir "$OUTDIR" "$PPTX"`. Look at the overview and at least one L2 page per initiative. If text overlaps or is cut off, report it in the delivery note with the slide number; do not patch the PPTX by hand. If no converter is available, skip the visual check, say so in the delivery note, and do not report slides as viewed.

8. **Report.** Hand back the local PPTX path only. Do not upload it, and do not write it through the Google Slides MCP (Claude Code: `mcp__google-slides__update_presentation`; Cursor: `update_presentation` on the Google Slides MCP server). Reply with the items in [references/deck_contract.md — Delivery note](references/deck_contract.md#delivery-note), using the generator's slide list for the one line per slide.

## Quality rules

- No ticket keys in the user message means no deck.
- No Atlassian MCP means no deck.
- The PPTX is the output of `scripts/generate.js` run on the data file. No hand-written generator, no hand edits to the PPTX.
- The data file has one initiative per named key, in the order given, and one `capabilities` entry per L2 Epic linked by inward `Contents`, in Jira link order. No other children appear.
- `risks` and `blockers` are the description section text or `null`. Never write a risk, blocker, or ask that is not in that section.
- `rag` is the stored Program Status RAG value, or `null` when unset. Never write a value Jira does not hold, such as On Track.
- An L2 that `partly makes up` another initiative stays under the named initiative, with the other parent keys in `sharedWith`.
- `statusUpdateDate` is the bracketed date at the start of the Status Update, or `null`. Never the issue's updated timestamp.
- The delivered file is a local PPTX. It is not uploaded.
- The delivery note says a slide was viewed only when its rendered page was opened in this run.
