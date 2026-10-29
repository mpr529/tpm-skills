# tpm-initiative-report — process reference

> For the agent skill (steps, quality rules, and what the agent may change), see [SKILL.md](SKILL.md). It runs in Claude Code and Cursor.

**Version:** 2.3.0
**Category:** Cross-cutting
**PDLC Phases:** All phases
**Skill tier:** Specialized
**AI-boost type:** Data synthesis · Report generation · Live Jira integration

---

## Purpose

The TPMO runs 20+ active initiatives across GRC, Sustainability, Platform & Infrastructure, Product Experience, and AI & Intelligence. Manually assembling a status deck from Jira every week is slow and error-prone — data goes stale, epics get missed, and formatting is inconsistent.

This skill automates the full pipeline: fetch live status updates and epic data from Jira into a JSON file, generate a Workiva-branded PowerPoint from that file plus the curated initiative list, and deliver both PPTX and PDF — in a single command. A run never edits the generator.

The slides the deck contains and the design decisions behind them are in [SKILL.md — What it produces](SKILL.md#what-it-produces) and [SKILL.md — Design decisions](SKILL.md#design-decisions-do-not-change-without-confirmation).

---

## When to use this skill

- Before a **TPMO SteerCo or leadership review** that needs a current initiative status deck
- When **initiative statuses or epics have changed** and the deck needs to reflect live Jira data
- When **onboarding a new stakeholder** who needs a structured view of the initiative portfolio
- When you need a **PDF snapshot** of the program portfolio at a point in time

Trigger phrases are in the `description` in [SKILL.md](SKILL.md); requests that belong to another skill are in [SKILL.md — Task detection](SKILL.md#task-detection).

---

## Definitions

| Term                       | Meaning                                                                                                                                                                         |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Initiative**             | A TPMO Jira ticket of type `Initiative` representing a major program investment                                                                                                 |
| **Epic**                   | A Jira Epic that is a child of the Initiative: a `Contents` link where the Epic is the `inwardIssue` ("is made up of")                                                          |
| **Status Update**          | The Jira custom field named `Status Update` (resolved by name each run; `customfield_24320` is the fallback)                                                                    |
| **Group**                  | A thematic cluster of initiatives: GRC, Sustainability, Platform & Infrastructure, Product Experience, AI & Intelligence                                                        |
| **Details and epics keys** | The Jira keys an initiative reads its status and its epics from. Usually its own key; the exceptions are in [`references/live_data_format.md`](references/live_data_format.md). |

---

## What gets refreshed vs. what stays stable

| Field                     | Refreshed from Jira each run | Stable (hand-curated) |
| ------------------------- | ---------------------------- | --------------------- |
| `status`                  | ✅                           |                       |
| `statusUpdate`            | ✅                           |                       |
| `epics` array             | ✅                           |                       |
| `name`, `owner`           |                              | ✅                    |
| `overview`                |                              | ✅                    |
| `tableSummary`            |                              | ✅                    |
| Groupings, colors, layout |                              | ✅                    |

Live values reach the generator as a JSON file (`node scripts/generate.js --data <file>`). Its shape, the Jira source of each field, and the validation rules are in [`references/live_data_format.md`](references/live_data_format.md). Hand-curated fields live in [`references/initiatives.json`](references/initiatives.json); how to change them is in [SKILL.md — Data refresh vs. full rebuild](SKILL.md#data-refresh-vs-full-rebuild).

To change layout or design, edit `scripts/generate.js` and the design decisions in `SKILL.md` in the same PR.

---

## Dependencies

- **Atlassian MCP server (Jira tools)** — Workiva org access to fetch live initiative and epic data.
- **slide-deck-generator-beta skill** (separate Workiva skill, optional) — provides Workiva brand assets (logos, backgrounds, section slides).
- **LibreOffice (`soffice`)** — PPTX to PDF conversion.
- **Node.js** — `scripts/generate.js` loads vendored PptxGenJS from `references/vendor/pptxgenjs/` (no extra npm install).

What the agent does when one of these is missing is in [SKILL.md — How to run](SKILL.md#how-to-run).

---

## Quality standards

The pass/fail checks for a delivered deck are in [SKILL.md — Quality rules](SKILL.md#quality-rules).

---

## Common failure modes

- **No `Status Update` field, or more than one.** The run falls back to `customfield_24320`. On a site where that ID is a different field, every detail slide reads "No Status Update in Jira." and the generator prints a `generate: warning` for each initiative. Many warnings in one run usually mean the field was not resolved, not that every owner skipped their update.
- **`generate.js` exits non-zero.** No deck is written. The printed list names each problem, most often an initiative key missing from the data file (for example a new initiative added to `initiatives.json` but not fetched) or an epic without a name or status. Fix the data file and re-run; editing `generate.js` to get past it hides the gap in the deck.
- **Brand assets missing.** The generator skips any image it cannot find, so a wrong or empty `TPMO_ASSETS_DIR` still produces a deck, with no logos, backgrounds, or section art and no error. Check the cover slide for the Workiva logo before you share it.
- **LibreOffice absent.** Only the PPTX is delivered. Install LibreOffice, or export the PDF from PowerPoint or Keynote by hand.
- **Parents counted as epics.** Counting every `Contents` link, or `outwardIssue` entries, puts the initiative's parent program into its epics table. Only child links whose `inwardIssue` is an Epic belong there.
- **Composition link renamed.** If the PMO link type is no longer `Contents` and the run keeps the default, every epics table comes out empty.
- **Deck built from the sample fixture.** `test/fixtures/live_data_sample.json` is a May 2026 snapshot for tests. A deck built from it looks real but is months out of date.

---

## Related skills

- [`tpm-initiative-review`](../tpm-initiative-review/SKILL.md) — a stakeholder share-out for the initiatives the user names, with one slide per nested capability.
- [`tpm-status-report`](../tpm-status-report/SKILL.md) — a written program status report. Use that when the output is a document rather than the portfolio deck.

## Changelog

| Version | Date       | Author                | Changes                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ------- | ---------- | --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2.3.0   | 2026-10-29 | TPM Skills Repository | Adds Task detection and pass/fail Quality rules, stops when the Atlassian MCP server is missing, lists skill-specific failure modes, and keeps the BYOF key mapping in one place.                                                                                                                                                                                                                                                                                             |
| 2.2.2   | 2026-10-29 | TPM Skills Repository | Points a named-initiative stakeholder share-out at tpm-initiative-review.                                                                                                                                                                                                                                                                                                                                                                                                     |
| 2.2.1   | 2026-10-06 | TPM Skills Repository | Description rewritten in third person so it reads correctly where hosts list skills.                                                                                                                                                                                                                                                                                                                                                                                          |
| 2.2.0   | 2026-09-29 | TPM Skills Repository | **Breaking:** `generate.js` now requires `--data <file>`. Automation or saved prompts that ran it bare or edited its inline data must write the live Jira JSON (see `references/live_data_format.md`) and pass it with `--data`. Runs no longer edit `generate.js`. Curated initiatives move to `references/initiatives.json`. Bad data and write failures exit 1. Status Update field resolved by name; epics limited to `Contents` child links; host-neutral PDF conversion |
| 2.1.0   | 2026-09-24 | TPM Skills Repository | Vendor PptxGenJS + JSZip so generate.js runs without NODE_PATH                                                                                                                                                                                                                                                                                                                                                                                                                |
| 2.0.0   | 2026-09-22 | TPM Skills Repository | Skill id renamed from tpmo-initiative-report to tpm-initiative-report                                                                                                                                                                                                                                                                                                                                                                                                         |
| 1.0.0   | 2026-05-21 | TPM Skills Repository | Initial TPMO initiative report generator                                                                                                                                                                                                                                                                                                                                                                                                                                      |
