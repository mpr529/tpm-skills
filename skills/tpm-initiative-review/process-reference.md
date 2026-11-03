# tpm-initiative-review — process reference

> For the agent skill, see [SKILL.md](SKILL.md).
> Slide order, fields, and card rules: [references/deck_contract.md](references/deck_contract.md).
> Data file shape: [references/live_data_format.md](references/live_data_format.md).

**Version:** 1.1.0

---

## Purpose

A stakeholder share-out for a meeting about specific TPMO initiatives. The TPM names the initiative keys. The deck has a section for each initiative and a slide for each capability nested under it, with room to talk through status, risks, blockers, and a blank line for an ask of leadership.

The deliverable is a local PowerPoint file, not a written status report and not the curated portfolio deck.

## How the deck is built

The agent reads Jira and writes one JSON data file. The committed generator, `scripts/generate.js`, turns that file into the deck with the PptxGenJS bundle vendored in this skill. Layout, slide order, health pills, and the empty-card placeholders live in the script, so they do not change from run to run, and `test/generate-lib.test.js` checks them in CI. `scripts/smoke_generate.sh` builds the synthetic sample in `test/fixtures/` end to end.

To change how a slide looks, edit [references/deck_contract.md](references/deck_contract.md), `scripts/generate.js`, and the tests in the same change.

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
| Empty cards were filled in                 | Risks or blockers appear that are not in those description sections, or an ask was copied out of the ticket            | Set `risks` and `blockers` to the section text or `null` in the data file and rebuild; the generator writes the placeholders        |
| Health was inferred                        | An initiative with no Program Status RAG is shown as On Track, or the cover gives one health for every initiative      | Set `rag` to the stored value or `null` in the data file and rebuild; the generator prints "Health not set"                         |
| A shared capability was dropped or claimed | A capability that also partly makes up another initiative is missing, or presented as if this initiative owns it alone | Keep it under the named initiative and list the other parent keys in `sharedWith`, then rebuild                                     |
| The Slides tool was used to write the deck | The file in Drive is an empty presentation                                                                             | Build a PPTX locally and give the user that file                                                                                    |
| The capability table is clipped            | Header row shows and the body is a thin band, or the last capability is cut off                                        | The deck was not built by `scripts/generate.js`. Rebuild it from the data file with the generator                                   |
| A hand-written generator was used          | Layout differs from the contract: pill over the title, footer under the wordmark, cards in a different order           | Rebuild from the data file with `scripts/generate.js`. Do not patch the script or the PPTX for one run                              |
| The data file was rejected                 | The generator prints `generate:` lines and exits 1, and no PPTX is written                                             | Fix each line in the data file, usually a missing `capabilities: []` or a `statusUpdateDate` that does not match the bracketed date |
| Text was cut to fit                        | A card ends in ` …` and the generator printed a `text trimmed` warning                                                 | Name the slide in the delivery note. The full text stays in Jira                                                                    |

## Related skills

- [`tpm-initiative-report`](../tpm-initiative-report/SKILL.md) — the curated TPMO portfolio deck. Use that when the audience is the standing initiative set, not a named subset.
- [`tpm-status-report`](../tpm-status-report/SKILL.md) — a written program status report with RAG by dimension. Use that when the output is a document, not slides.

## Changelog

| Version | Date       | Author                | Changes                                                                                                                                                                                                                            |
| ------- | ---------- | --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1.1.0   | 2026-10-29 | TPM Skills Repository | Builds the deck with a tested scripts/generate.js from a JSON data file (references/live_data_format.md) instead of a hand-written PptxGenJS program, ships its own vendored PptxGenJS, and the render step defines its variables. |
| 1.0.0   | 2026-10-29 | TPM Skills Repository | Initial release.                                                                                                                                                                                                                   |
