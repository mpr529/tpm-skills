# SKILL: TPMO Initiative Report Generator

> **Format:** TPM Process Reference (prompt-template / wiki variant)
> For the Claude Code / Cursor / Claude Desktop agent skill version, see [`SKILL.md`](SKILL.md)

**Version:** 2.2.2
**Category:** Cross-cutting
**PDLC Phases:** All phases
**Skill tier:** Specialized
**AI-boost type:** Data synthesis · Report generation · Live Jira integration

---

## Purpose

The TPMO runs 20+ active initiatives across GRC, Sustainability, Platform & Infrastructure, Product Experience, and AI & Intelligence. Manually assembling a status deck from Jira every week is slow and error-prone — data goes stale, epics get missed, and formatting is inconsistent.

This skill automates the full pipeline: fetch live status updates and epic data from Jira into a JSON file, generate a Workiva-branded PowerPoint from that file plus the curated initiative list, and deliver both PPTX and PDF — in a single command. A run never edits the generator.

---

## When to use this skill

- Before a **TPMO SteerCo or leadership review** that needs a current initiative status deck
- When **initiative statuses or epics have changed** and the deck needs to reflect live Jira data
- When **onboarding a new stakeholder** who needs a structured view of the initiative portfolio
- When you need a **PDF snapshot** of the program portfolio at a point in time

---

## Definitions

| Term              | Meaning                                                                                                                  |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------ |
| **Initiative**    | A TPMO Jira ticket of type `Initiative` representing a major program investment                                          |
| **Epic**          | A Jira Epic that is a child of the Initiative: a `Contents` link where the Epic is the `inwardIssue` ("is made up of")   |
| **Status Update** | The Jira custom field named `Status Update` (resolved by name each run; `customfield_24320` is the fallback)             |
| **Group**         | A thematic cluster of initiatives: GRC, Sustainability, Platform & Infrastructure, Product Experience, AI & Intelligence |
| **PRG-165**       | The PRG project ticket for BYOF — used instead of TPMO-47 for richer description and status update data                  |

---

## Deck structure

| Slide(s) | Content                                                                         |
| -------- | ------------------------------------------------------------------------------- |
| 1        | Cover — title, subtitle, date                                                   |
| 2–6      | Group summary tables — one per group with Initiative / Summary / Status / Owner |
| 7–11     | Section splitter slides — full-color Workiva branded dividers per group         |
| 12–32    | Per-initiative detail slides — Overview, Status Update, Epics table             |

---

## Data sources

| Field                          | Source                                                                            |
| ------------------------------ | --------------------------------------------------------------------------------- |
| Status                         | Jira `status` on each ticket                                                      |
| Status Update                  | The `Status Update` field on each ticket (fallback `customfield_24320`)           |
| Epics                          | `Contents` child links on each ticket (`inwardIssue` set, Epic issuetype only)    |
| BYOF description + status      | PRG-165 (not TPMO-47); TPMO-47 supplies epics                                     |
| Name, owner, overview, summary | Hand-curated in `references/initiatives.json` — stable, not overwritten from Jira |

Live values reach the generator as a JSON file (`node scripts/generate.js --data <file>`). The shape and validation rules are in [`references/live_data_format.md`](references/live_data_format.md). A malformed or incomplete file stops the run with exit status 1 and a list of problems.

---

## Design decisions

| Decision                           | Value                                                                        |
| ---------------------------------- | ---------------------------------------------------------------------------- |
| Theme                              | Light — warm cream background, blue top bar                                  |
| Overview font                      | 10pt (global)                                                                |
| Status Update font                 | 10pt (global)                                                                |
| Epic name font                     | 7pt (global)                                                                 |
| Status pill — Done/Closed          | 🟢 Green                                                                     |
| Status pill — In Progress          | 🟠 Orange                                                                    |
| Status pill — Open/Not Yet Started | ⚫ Grey                                                                      |
| Epic sort order                    | Done/Closed → In Progress → Open/Not Yet Started                             |
| Initiative set                     | Curated list in `references/initiatives.json`; no runtime Jira status filter |

---

## Trigger phrases

Say any of the following to invoke this skill:

- _"Generate the TPMO initiative report."_
- _"Refresh the initiative deck."_
- _"Run the initiative report."_
- _"Update the program status deck."_
- _"Pull the latest initiative data and build the deck."_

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

To update hand-curated fields, edit `references/initiatives.json` and open a PR.

---

## Dependencies

- **Jira MCP** — Workiva org access required to fetch live initiative and epic data
- **slide-deck-generator-beta skill** (separate Workiva skill, optional) — provides Workiva brand assets (logos, backgrounds, section slides). Without it the deck builds with no brand images.
- **LibreOffice (`soffice`)** — PPTX to PDF conversion; without it only the PPTX is delivered
- **Node.js** — `scripts/generate.js` loads vendored PptxGenJS from `references/vendor/pptxgenjs/` (no extra npm install)

---

## Iterating on the skill

**To refresh data only** (status, status updates, epics): trigger the skill. The agent writes a live data file and runs the generator on it. No file in the skill changes.

**To update hand-curated content** (owners, overviews, table summaries): edit `references/initiatives.json`, open a PR.

**To change layout or design**: edit `scripts/generate.js` and `SKILL.md`, open a PR. Update this process-reference doc to reflect any design decision changes.

**To add or remove initiatives**: edit the `groups` array in `references/initiatives.json`. `test/initiative-data.test.js` fails on duplicate keys or missing curated text.

**Initiative membership**: defined by the `groups` array (manual curation), not a runtime Jira status filter.

---

## Verification checklist

1. Brand assets at `TPMO_ASSETS_DIR` (optional for smoke; required for full branding).
2. Generator exited 0; any `generate: warning` lines (empty Status Update) were reviewed.
3. `bash scripts/smoke_generate.sh` exits 0 (uses vendored PptxGenJS and `test/fixtures/live_data_sample.json`; no `NODE_PATH` or Jira).
4. Spot-check cover month/year, one summary table, and one detail slide in the output PPTX.

---

## Related skills

- [`tpm-initiative-review`](../tpm-initiative-review/SKILL.md) — a stakeholder share-out for the initiatives the user names, with one slide per nested capability.
- [`tpm-status-report`](../tpm-status-report/SKILL.md) — a written program status report. Use that when the output is a document rather than the portfolio deck.

## Changelog

| Version | Date       | Author                | Changes                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ------- | ---------- | --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2.2.2   | 2026-10-29 | TPM Skills Repository | Points a named-initiative stakeholder share-out at tpm-initiative-review.                                                                                                                                                                                                                                                                                                                                                                                                     |
| 2.2.1   | 2026-10-06 | TPM Skills Repository | Description rewritten in third person so it reads correctly where hosts list skills.                                                                                                                                                                                                                                                                                                                                                                                          |
| 2.2.0   | 2026-09-29 | TPM Skills Repository | **Breaking:** `generate.js` now requires `--data <file>`. Automation or saved prompts that ran it bare or edited its inline data must write the live Jira JSON (see `references/live_data_format.md`) and pass it with `--data`. Runs no longer edit `generate.js`. Curated initiatives move to `references/initiatives.json`. Bad data and write failures exit 1. Status Update field resolved by name; epics limited to `Contents` child links; host-neutral PDF conversion |
| 2.1.0   | 2026-09-24 | TPM Skills Repository | Vendor PptxGenJS + JSZip so generate.js runs without NODE_PATH                                                                                                                                                                                                                                                                                                                                                                                                                |
| 2.0.0   | 2026-09-22 | TPM Skills Repository | Skill id renamed from tpmo-initiative-report to tpm-initiative-report                                                                                                                                                                                                                                                                                                                                                                                                         |
| 1.0.0   | 2026-05-21 | TPM Skills Repository | Initial TPMO initiative report generator                                                                                                                                                                                                                                                                                                                                                                                                                                      |
