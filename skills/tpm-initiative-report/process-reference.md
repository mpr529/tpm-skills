# SKILL: TPMO Initiative Report Generator

> **Format:** TPM Process Reference (prompt-template / wiki variant)
> For the Claude Code / Cursor / Claude Desktop agent skill version, see [`SKILL.md`](SKILL.md)

**Version:** 2.1.0
**Category:** Cross-cutting
**PDLC Phases:** All phases
**Skill tier:** Specialized
**AI-boost type:** Data synthesis · Report generation · Live Jira integration

---

## Purpose

The TPMO runs 20+ active initiatives across GRC, Sustainability, Platform & Infrastructure, Product Experience, and AI & Intelligence. Manually assembling a status deck from Jira every week is slow and error-prone — data goes stale, epics get missed, and formatting is inconsistent.

This skill automates the full pipeline: fetch live status updates and epic data from Jira, generate a Workiva-branded 32-slide PowerPoint, and deliver both PPTX and PDF — in a single command.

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
| **Epic**          | A Jira Epic linked to an Initiative via `issuelinks` (Contents relationship)                                             |
| **Status Update** | The `customfield_24320` field on a Jira ticket — the free-text program health narrative                                  |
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

| Field                          | Source                                                                              |
| ------------------------------ | ----------------------------------------------------------------------------------- |
| Initiative name, status, owner | Jira ticket fields                                                                  |
| Status Update                  | `customfield_24320` on each Jira ticket                                             |
| Epics                          | `issuelinks` on each Jira ticket (Epic issuetype only)                              |
| BYOF description + status      | PRG-165 (not TPMO-47)                                                               |
| Overview / table summary       | Hand-curated in `references/initiative_data.md` — stable, not overwritten from Jira |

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
| Initiative filter                  | In Progress only (Closed, Opportunity, Backlog, Scoping, Discovery excluded) |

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
| `statusUpdate`            | ✅                           |                       |
| `epics` array             | ✅                           |                       |
| `overview`                |                              | ✅                    |
| `tableSummary`            |                              | ✅                    |
| Groupings, colors, layout |                              | ✅                    |

To update hand-curated fields, edit `references/initiative_data.md` and open a PR.

---

## Dependencies

- **Jira MCP** — Workiva org access required to fetch live initiative and epic data
- **slide-deck-generator-beta skill** — provides Workiva brand assets (logos, backgrounds, section slides)
- **Node.js** — `scripts/generate.js` loads vendored PptxGenJS from `references/vendor/pptxgenjs/` (no extra npm install)

---

## Iterating on the skill

**To refresh data only** (status updates + epics): trigger the skill — no code changes needed.

**To update hand-curated content** (overviews, table summaries): edit `references/initiative_data.md`, update `scripts/generate.js` to match, open a PR.

**To change layout or design**: edit `scripts/generate.js` and `SKILL.md`, open a PR. Update this process-reference doc to reflect any design decision changes.

**To add or remove initiatives**: edit the `groups` array in `scripts/generate.js`, update `references/initiative_data.md`, and update the README table row count.

**Curated fields (`overview`, `tableSummary`)**: document in `references/initiative_data.md` and mirror edits into `scripts/generate.js` before merge.

**Initiative membership**: defined by the `groups` array (manual curation), not a runtime Jira status filter.

---

## Verification checklist

1. Brand assets at `TPMO_ASSETS_DIR` (optional for smoke; required for full branding).
2. Jira refresh applied — no `statusUpdate: null` for initiatives in the published deck.
3. `bash scripts/smoke_generate.sh` exits 0 (uses vendored PptxGenJS; no `NODE_PATH`).
4. Spot-check cover month/year, one summary table, and one detail slide in the output PPTX.

---

## Changelog

| Version | Date       | Author                | Changes                                                               |
| ------- | ---------- | --------------------- | --------------------------------------------------------------------- |
| 2.1.0   | 2026-09-24 | TPM Skills Repository | Vendor PptxGenJS + JSZip so generate.js runs without NODE_PATH        |
| 2.0.0   | 2026-09-22 | TPM Skills Repository | Skill id renamed from tpmo-initiative-report to tpm-initiative-report |
| 1.0.0   | 2026-05-21 | TPM Skills Repository | Initial TPMO initiative report generator                              |
