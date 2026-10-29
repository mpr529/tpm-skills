# tpm-initiative-review — process reference

> For the agent skill, see [SKILL.md](SKILL.md).
> Slide order, fields, and card rules: [references/deck_contract.md](references/deck_contract.md).

**Version:** 1.0.0

---

## Purpose

A stakeholder share-out for a meeting about specific TPMO initiatives. The TPM names the initiative keys. The deck has a section for each initiative and a slide for each capability nested under it, with room to talk through status, risks, blockers, and a blank line for an ask of leadership.

The deliverable is a local PowerPoint file, not a written status report and not the curated portfolio deck.

## When to use this skill

- A stakeholder review of one or more named initiatives, where each capability needs a few minutes.
- The audience wants the same prompts on every capability: status, risks, blockers, and a blank ask line.
- The ticket list is the meeting, not the whole TPMO portfolio.

Do not use it when the user wants the standing TPMO initiative report, or a narrative status update for one program.

## What the user must provide

One or more TPMO initiative keys. The skill stops and asks when that list is missing. A dashboard link does not select the initiatives.

## Quality standards

Pass/fail rules for a finished deck are in [SKILL.md — Quality Rules](SKILL.md#quality-rules).

## Common failure modes

| Failure mode                               | What it looks like                                                                                                     | What to do                                                                                                             |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Keys were guessed                          | The deck includes initiatives the user never named, often every initiative on a dashboard                              | Stop and ask for the keys                                                                                              |
| A non-initiative was expanded              | An Epic key grew into its parent, or a delivery epic got its own slide                                                 | Say what the key is and wait                                                                                           |
| Empty cards were filled in                 | Risks or blockers appear that are not in those description sections, or an ask was copied out of the ticket            | Replace them with "None recorded" or the blank ask line                                                                |
| Health was inferred                        | An initiative with no Program Status RAG is shown as On Track, or the cover gives one health for every initiative      | Print the stored value, or "Health not set"                                                                            |
| A shared capability was dropped or claimed | A capability that also partly makes up another initiative is missing, or presented as if this initiative owns it alone | Keep it, mark SHARED, and name the other parents                                                                       |
| The Slides tool was used to write the deck | The file in Drive is an empty presentation                                                                             | Build a PPTX locally and give the user that file                                                                       |
| The capability table is clipped            | Header row shows and the body is a thin band, or the last capability is cut off                                        | Set the table height to (L2 count + 1) times the row height, counting the header. Omit the table when there are no L2s |

## Related skills

- [`tpm-initiative-report`](../tpm-initiative-report/SKILL.md) — the curated TPMO portfolio deck. Use that when the audience is the standing initiative set, not a named subset.
- [`tpm-status-report`](../tpm-status-report/SKILL.md) — a written program status report with RAG by dimension. Use that when the output is a document, not slides.

## Changelog

| Version | Date       | Author                | Changes          |
| ------- | ---------- | --------------------- | ---------------- |
| 1.0.0   | 2026-10-29 | TPM Skills Repository | Initial release. |
