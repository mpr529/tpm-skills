# tpm-initiative-review — process reference

> For the agent skill, see [SKILL.md](SKILL.md).
> Slide order, fields, and card rules: [references/deck_contract.md](references/deck_contract.md).
> Data file shape: [references/live_data_format.md](references/live_data_format.md).

**Version:** 1.2.1

---

## Purpose

A stakeholder share-out for a meeting about specific TPMO initiatives. The TPM names the initiative keys. The deck has a section for each initiative and a slide for each capability nested under it, with room to talk through status, risks, blockers, and a blank line for an ask of leadership.

The deliverable is a Google Slides deck in the user's Drive, not a written status report and not the curated portfolio deck.

## How the deck is built

The agent reads Jira and writes one JSON data file. The committed builder, `scripts/slides_requests.js`, turns that file into Google Slides `batchUpdate` requests, one batch file per slide, using `scripts/slides_api.js` for the geometry. The agent creates an empty deck through the Google Drive MCP, sends each batch through the Google Slides MCP unchanged, and checks every slide's thumbnail ([references/slides_flow.md](references/slides_flow.md)). Layout, slide order, health pills, and the empty-card placeholders live in the script, so they do not change from run to run, and `test/slides_requests.test.js` checks them in CI. Nothing is vendored or installed.

To change how a slide looks, edit [references/deck_contract.md](references/deck_contract.md), `scripts/slides_requests.js`, and the tests in the same change. `scripts/slides_api.js` is shared with `tpm-initiative-report` and `tpm-sprint-review-slide`; a change there goes into all three copies.

## When to use this skill

- A stakeholder review of one or more named initiatives, where each capability needs a few minutes.
- The audience wants the same prompts on every capability: status, risks, blockers, and a blank ask line.
- The ticket list is the meeting, not the whole TPMO portfolio.

Do not use it when the user wants the standing TPMO initiative report, or a narrative status update for one program.

## What the user must provide

One or more TPMO initiative keys. The skill stops and asks when that list is missing. A dashboard link does not select the initiatives.

## Quality standards

Pass/fail rules for a finished deck are in [SKILL.md — Quality rules](SKILL.md#quality-rules).

## Common failure modes

| Failure mode                               | What it looks like                                                                                                     | What to do                                                                                                                          |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Keys were guessed                          | The deck includes initiatives the user never named, often every initiative on a dashboard                              | Stop and ask for the keys                                                                                                           |
| A non-initiative was expanded              | An Epic key grew into its parent, or a delivery epic got its own slide                                                 | Say what the key is and wait                                                                                                        |
| Empty cards were filled in                 | Risks or blockers appear that are not in those description sections, or an ask was copied out of the ticket            | Set `risks` and `blockers` to the section text or `null` in the data file and rebuild; the builder writes the placeholders          |
| Health was inferred                        | An initiative with no Program Status is shown as On Track, or the cover gives one health for every initiative          | Set `rag` to the stored value or `null` in the data file and rebuild; the builder prints "Health not set"                           |
| A shared capability was dropped or claimed | A capability that also partly makes up another initiative is missing, or presented as if this initiative owns it alone | Keep it under the named initiative and list the other parent keys in `sharedWith`, then rebuild                                     |
| Slides requests were written by hand       | A slide is missing elements, or the API rejected a request the agent composed                                          | Rebuild with `scripts/slides_requests.js` and send its `batch-NN.json` files unchanged; the builder is the only source of requests  |
| The capability table runs long             | Many L2s on one initiative; the builder printed an overview-table warning                                              | The font steps down to 7 pt and the rows to their minimum height; say so in the delivery note, since the table can reach the footer |
| A slide spills or a shape covers text      | The API accepts any geometry, so nothing fails at send time                                                            | View every thumbnail before reporting; fix the data file and rebuild instead of patching elements                                   |
| The data file was rejected                 | The builder prints `slides_requests:` lines and exits 1, and no batch is written                                       | Fix each line in the data file, usually a missing `capabilities: []` or a `statusUpdateDate` that does not match the bracketed date |
| Text was cut to fit                        | A card ends in ` …` and the builder printed a `text trimmed` warning                                                   | Name the slide in the delivery note. The full text stays in Jira                                                                    |

## Related skills

- [`tpm-initiative-report`](../tpm-initiative-report/SKILL.md) — the curated TPMO portfolio deck. Use that when the audience is the standing initiative set, not a named subset.
- [`tpm-status-report`](../tpm-status-report/SKILL.md) — a written program status report with RAG by dimension. Use that when the output is a document, not slides.

## Changelog

| Version | Date       | Author                | Changes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------- | ---------- | --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1.2.1   | 2026-11-11 | TPM Skills Repository | Export resolveOutDir and writeOutputFile from shared slides_api.js                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 1.2.0   | 2026-11-05 | TPM Skills Repository | **Breaking:** the skill no longer saves a local `.pptx`; it creates a Google Slides file in the requester's Drive and returns its link, only after a manual yes, so unattended runs stop at that confirmation and need the Drive and Slides MCPs signed in. Saved prompts and automation that expect a local file must expect the link instead (File > Download in Slides gives a `.pptx`); `generate.js --out` is replaced by `slides_requests.js --data <file> --out-dir <dir>`. Build the deck as a Google Slides file through the Google Drive and Google Slides MCPs (slides_requests.js writes the batchUpdate requests) instead of a PptxGenJS .pptx saved locally. Removes the vendored PptxGenJS/JSZip; adds a confirm-first Write gate for the Drive file. Health pills take their color from Jira's Program Status options such as At Risk (Yellow). |
| 1.1.0   | 2026-10-29 | TPM Skills Repository | Builds the deck with a tested scripts/generate.js from a JSON data file (references/live_data_format.md) instead of a hand-written PptxGenJS program, ships its own vendored PptxGenJS, and the render step defines its variables.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 1.0.0   | 2026-10-29 | TPM Skills Repository | Initial release.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
