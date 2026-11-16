# tpm-initiative-report — process reference

> For the agent skill (steps, quality rules, and what the agent may change), see [SKILL.md](SKILL.md). It runs in Claude Code and Cursor.

**Version:** 2.4.4
**Category:** Cross-cutting
**PDLC Phases:** All phases
**Skill tier:** Specialized
**AI-boost type:** Data synthesis · Report generation · Live Jira integration

---

## Purpose

The TPMO runs 20+ active initiatives across GRC, Sustainability, Platform & Infrastructure, Product Experience, and AI & Intelligence. Manually assembling a status deck from Jira every week is slow and error-prone — data goes stale, epics get missed, and formatting is inconsistent.

This skill automates the full pipeline: fetch live status updates and epic data from Jira into a JSON file, build a Workiva-branded Google Slides deck from that file plus the curated initiative list, and hand back the Slides link. A run never edits the builder.

The slides the deck contains and the design decisions behind them are in [SKILL.md — What it produces](SKILL.md#what-it-produces) and [SKILL.md — Design decisions](SKILL.md#design-decisions-do-not-change-without-confirmation).

---

## When to use this skill

- Before a **TPMO SteerCo or leadership review** that needs a current initiative status deck
- When **initiative statuses or epics have changed** and the deck needs to reflect live Jira data
- When **onboarding a new stakeholder** who needs a structured view of the initiative portfolio
- When you need a **shareable snapshot** of the program portfolio at a point in time (a Google Slides deck, which can be exported to PDF from Slides)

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

Live values reach the builder as a JSON file (`node scripts/slides_requests.js --data <file> --out-dir <dir>`). Its shape, the Jira source of each field, and the validation rules are in [`references/live_data_format.md`](references/live_data_format.md). Hand-curated fields live in [`references/initiatives.json`](references/initiatives.json); how to change them is in [SKILL.md — Data refresh vs. full rebuild](SKILL.md#data-refresh-vs-full-rebuild).

To change layout or design, edit `scripts/slides_requests.js` and the design decisions in `SKILL.md` in the same PR. `scripts/slides_api.js` is an identical copy in each Slides skill; a change there goes into every copy.

---

## Dependencies

- **Atlassian MCP server (Jira tools)** — Workiva org access to fetch live initiative and epic data.
- **Google Drive MCP and Google Slides MCP** — create the deck and send the Slides requests. The flow, and what the Slides version cannot match, are in [references/slides_flow.md](references/slides_flow.md).
- **Brand image URLs** (optional) — a small JSON file mapping image names to public `https` URLs, passed as `--assets`. Slides cannot load a local file.
- **Node.js** — runs `scripts/slides_requests.js`. Nothing is installed or vendored.

What the agent does when one of these is missing is in [SKILL.md — How to run](SKILL.md#how-to-run).

---

## Quality standards

The pass/fail checks for a delivered deck are in [SKILL.md — Quality rules](SKILL.md#quality-rules).

---

## Common failure modes

- **No `Status Update` field, or more than one.** The run falls back to `customfield_24320`. On a site where that ID is a different field, every detail slide reads "No Status Update in Jira." and the builder prints a `slides_requests: warning` for each initiative. Many warnings in one run usually mean the field was not resolved, not that every owner skipped their update.
- **`slides_requests.js` exits non-zero.** Nothing is written. The printed list names each problem, most often an initiative key missing from the data file (for example a new initiative added to `initiatives.json` but not fetched) or an epic without a name or status. Fix the data file and re-run; editing the script to get past it hides the gap in the deck.
- **Brand images missing.** Without an `--assets` file the deck has no logos, backgrounds, or section art, and the script only warns. Say so before the user shares it.
- **A slide spills or a table runs long.** The API accepts any geometry, so nothing fails at send time. The agent views every thumbnail; a table that passes the bottom margin is named in a warning and in the delivery note.
- **Slides requests written by hand.** A hand-composed request fails on a malformed field mask or leaves a slide half built. Send only the `batch-NN.json` files the script wrote.
- **Parents counted as epics.** Counting every `Contents` link, or `outwardIssue` entries, puts the initiative's parent program into its epics table. Only child links whose `inwardIssue` is an Epic belong there.
- **Composition link renamed.** If the PMO link type is no longer `Contents` and the run keeps the default, every epics table comes out empty.
- **Deck built from the sample fixture.** `test/fixtures/live_data_sample.json` is a May 2026 snapshot for tests. A deck built from it looks real but is months out of date.

---

## Related skills

- [`tpm-status-report`](../tpm-status-report/SKILL.md) — a written program status report. Use that when the output is a document rather than the portfolio deck.

## Changelog

| Version | Date       | Author                | Changes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------- | ---------- | --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2.4.4   | 2026-11-16 | TPM Skills Repository | Drops the hand-off to the multi-initiative stakeholder share-out this library no longer ships.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 2.4.3   | 2026-11-14 | TPM Skills Repository | Removes narrating comments from scripts and code blocks; no change to behavior.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 2.4.2   | 2026-11-11 | TPM Skills Repository | Stop linking the sample fixture from live_data_format.md; the published plugin does not ship test/.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 2.4.1   | 2026-11-11 | TPM Skills Repository | Export resolveOutDir and writeOutputFile from shared slides_api.js                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 2.4.0   | 2026-11-05 | TPM Skills Repository | **Breaking:** the skill no longer writes a local `.pptx` or `.pdf`. It creates a Google Slides file in the requester's Drive and returns its link, only after a manual yes, so scheduled or unattended runs stop at that confirmation and need the Drive and Slides MCPs signed in. Saved prompts and automation that expect a local file must expect the link instead (File > Download in Slides gives a `.pptx` or `.pdf`); `generate.js`, `--out`, and the local brand-asset directory are gone, replaced by `slides_requests.js --data <file> --out-dir <dir> [--assets <urls.json>]`. Build the deck as a Google Slides file through the Google Drive and Google Slides MCPs (slides_requests.js writes the batchUpdate requests) instead of a PptxGenJS .pptx and PDF. Removes the vendored PptxGenJS/JSZip, smoke_generate.sh, and the local brand-asset directory; optional brand images come from an --assets file of public URLs. Adds a confirm-first Write gate for the Drive file. |
| 2.3.0   | 2026-10-29 | TPM Skills Repository | Adds Task detection and pass/fail Quality rules, stops when the Atlassian MCP server is missing, lists skill-specific failure modes, and keeps the BYOF key mapping in one place.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 2.2.2   | 2026-10-29 | TPM Skills Repository | Points a named-initiative stakeholder share-out at tpm-initiative-review.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 2.2.1   | 2026-10-06 | TPM Skills Repository | Description rewritten in third person so it reads correctly where hosts list skills.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| 2.2.0   | 2026-09-29 | TPM Skills Repository | **Breaking:** `generate.js` now requires `--data <file>`. Automation or saved prompts that ran it bare or edited its inline data must write the live Jira JSON (see `references/live_data_format.md`) and pass it with `--data`. Runs no longer edit `generate.js`. Curated initiatives move to `references/initiatives.json`. Bad data and write failures exit 1. Status Update field resolved by name; epics limited to `Contents` child links; host-neutral PDF conversion                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 2.1.0   | 2026-09-24 | TPM Skills Repository | Vendor PptxGenJS + JSZip so generate.js runs without NODE_PATH                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 2.0.0   | 2026-09-22 | TPM Skills Repository | Skill id renamed from tpmo-initiative-report to tpm-initiative-report                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 1.0.0   | 2026-05-21 | TPM Skills Repository | Initial TPMO initiative report generator                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
