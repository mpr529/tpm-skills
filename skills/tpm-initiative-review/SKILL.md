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
2. **Confirm each key is an Initiative.** Fetch it. If a key is not an Initiative, say what it is and stop. Do not walk up to a parent or down into children they did not name.
3. **Resolve fields by name** before reading values. Use the fallbacks in [references/deck_contract.md](references/deck_contract.md) only when the name match is missing or ambiguous, and say so in the delivery note.
4. **Fetch each named initiative and its L2 capabilities.** An L2 is a `Contents` link on the initiative where `inwardIssue` is set and the linked issue type is Epic. Keep the link order Jira returns. Ignore every other link type. Do not make slides for L3 delivery epics under those capabilities.
5. **Read each L2.** Status, assignee, Status Update, Program Status RAG, description sections (Vision, Scope, Blockers, Elevated Risks & Issues, leads), milestone date fields, and any demo, recording, walkthrough, or prototype link. Also note outward `Contents` links (`partly makes up`) to other initiatives.
6. **Build one widescreen PPTX** that follows [references/deck_contract.md](references/deck_contract.md). Load PptxGenJS from `../tpm-initiative-report/references/vendor/pptxgenjs/pptxgen.cjs.js` when that file exists. Do not call the Google Slides `update_presentation` tool. Do not upload the file unless the user asks.
7. **Check the file before calling it done.** Confirm the slide count matches the contract, the capability table frame height equals its row heights, and no text box overlaps the health pill or the footer. Fix and rebuild until that check is clean.
8. **Save and report.** Write `~/Downloads/Stakeholder_Shareout_<KEYS>.pptx`, keys in the user's order joined by underscores. If Downloads is not writable, write beside the working directory and say where. Reply with the path, one line per slide, which slides were visually checked, the Roboto-for-Adelle-Sans swap, and the data caveats in the contract.

## Quality Rules

- No ticket keys in the user message means no deck.
- One section per named Initiative, in the order given. One slide per L2 Epic linked by inward `Contents`. No other children get slides.
- An empty Blockers section, Elevated Risks section, or ask stays empty. Write "None recorded" and the contract's placeholder. Do not invent a risk, blocker, or ask to fill the card.
- Health text is the Program Status RAG value. Unset stays "Health not set". `N/A` stays "Not started". Do not infer On Track.
- An L2 that `partly makes up` another initiative stays on the named initiative's section and is marked SHARED, with the other parent keys named.
- A demo callout appears only when the ticket links a demo, recording, walkthrough, or prototype. Do not add one because the work sounds demoable.
- A passed milestone date goes on the status card. It becomes an asks-rollup line only as a confirmation, and that line says it is not an ask.
- The cover does not state one health for the whole deck.
