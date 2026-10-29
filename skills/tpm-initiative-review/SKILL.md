---
name: tpm-initiative-review
description: >-
  Builds a stakeholder share-out deck for the TPMO initiatives the user names
  by ticket key. Triggers: "stakeholder share-out", "stakeholder share out deck",
  "initiative review deck", "/tpm-initiative-review". Not for: the curated
  TPMO portfolio deck (use tpm-initiative-report) or a written program status
  report (use tpm-status-report).
version: 1.0.0
updated: 2026-10-29
author: TPM Skills Repository
tags: [tpm, stakeholder, share-out, jira, pptx, initiative, capability]
---

# tpm-initiative-review

Full human context and failure modes: [process-reference.md](process-reference.md).
Slide contract, hierarchy, and Jira fields: [references/deck_contract.md](references/deck_contract.md).

## Task Detection

Run this when the user wants a stakeholder share-out or initiative review deck and names one or more TPMO initiatives.

Do not run it for the curated all-TPMO portfolio deck (`tpm-initiative-report`) or a written status report (`tpm-status-report`). A dashboard URL is context, not a list of initiatives.

## Steps

1. **Require ticket keys.** Collect every TPMO key the user named. If they named none, ask which initiatives to include and stop. Do not choose keys from a dashboard, a pillar, a label, or `tpm-initiative-report`'s curated list.
2. **Confirm each key is an Initiative.** Fetch it with the Atlassian MCP (Claude Code: `mcp__atlassian__jira_batch_get_issues`; Cursor: `jira_batch_get_issues` on the Atlassian MCP server). If those tools are not available, stop and tell the user. Do not build the deck without Jira. If a key is not an Initiative, say what it is and stop. Do not walk up to a parent or down into children they did not name. If status and capabilities are split across two keys (the curated report does this for BYOF: PRG-165 holds status, TPMO-47 holds the epics), ask which key holds the status and which holds the capabilities, and stop until the user answers.
3. **Resolve fields by name** before reading values. Use `jira_get_fields` and `jira_get_link_types` (Claude Code: `mcp__atlassian__jira_get_fields` and `mcp__atlassian__jira_get_link_types`; Cursor: the same names on the Atlassian MCP server). Use the fallbacks in [references/deck_contract.md](references/deck_contract.md) only when the name match is missing or ambiguous, and say so in the delivery note.
4. **Fetch each named initiative and its L2 capabilities.** An L2 is a `Contents` link on the initiative where `inwardIssue` is set and the linked issue type is Epic. Keep the link order Jira returns. Ignore every other link type. Do not make slides for L3 delivery epics under those capabilities.
5. **Read each L2.** Status, assignee, Status Update, Program Status RAG, description sections (Vision, Scope, Blockers, Elevated Risks & Issues, leads), and milestone date fields. Also note outward `Contents` links (`partly makes up`) to other initiatives.
6. **Build one widescreen PPTX** that follows [references/deck_contract.md](references/deck_contract.md). Require PptxGenJS from this skill's own directory, the folder that contains `SKILL.md`:

   `<skill-dir>/../tpm-initiative-report/references/vendor/pptxgenjs/pptxgen.cjs.js`

   Pass that absolute path into the script. A relative require from a file written under `~/Downloads` will not find it. If the file is missing, stop and tell the user to install `tpm-initiative-report`. Do not install `pptxgenjs` and do not load it from a CDN. Hand back the local PPTX path only. Do not upload it, and do not write it through the Google Slides MCP (`update_presentation`; Claude Code: `mcp__google-slides__update_presentation`).

7. **Check the file before calling it done.** Confirm the slide count matches the contract and the capability table height is `(L2 count + 1) × rowH`, counting the header. Then render pages with LibreOffice, the same way `tpm-initiative-report` does:

   ```bash
   SOFFICE="$(command -v soffice || command -v libreoffice || echo /Applications/LibreOffice.app/Contents/MacOS/soffice)"
   "$SOFFICE" --headless --convert-to pdf --outdir "$TPMO_OUTPUT_DIR" "$PPTX"
   ```

   On claude.ai, where `soffice` is not on `PATH`, use `python3 /mnt/skills/public/pptx/scripts/office/soffice.py --headless --convert-to pdf "$PPTX"`. Look at the rendered pages and fix overlaps between the title and the health pill, and between the footer and the wordmark. If no converter is available, skip the visual check. Say that in the delivery note, and do not report slides as viewed.

8. **Save and report.** Write `~/Downloads/Stakeholder_Shareout_<KEYS>.pptx`, keys in the user's order joined by underscores. If Downloads is not writable, write beside the working directory and say where. Reply with the path, one line per slide, which slides were visually checked, the Roboto-for-Adelle-Sans swap, and the data caveats in the contract.

## Quality Rules

- No ticket keys in the user message means no deck.
- No Atlassian MCP means no deck.
- One section per named Initiative, in the order given. One slide per L2 Epic linked by inward `Contents`. No other children get slides. There is no asks rollup slide.
- An empty Blockers section or Elevated Risks section stays empty. Write "None recorded" and the contract's placeholder. Do not invent a risk or blocker.
- The asks card is only the placeholder. Do not fill it from the ticket.
- Health text is the Program Status RAG value. Unset stays "Health not set". `N/A` stays "Not started". Do not infer On Track.
- An L2 that `partly makes up` another initiative stays on the named initiative's section and is marked SHARED, with the other parent keys named.
- A Status Update date is the bracketed date at the start of that field. If it is not there, omit the date.
- The cover does not state one health for the whole deck.
- The delivered file is a local PPTX. Do not upload it.
