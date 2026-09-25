---
name: tpm-initiative-report
description: >-
  Generate or refresh the TPMO initiative report deck (PPTX + PDF) from live Jira:
  status updates, epics, and grouped summaries for active TPMO initiatives.
  Triggers: generate TPMO initiative report, refresh initiative deck, run initiative
  report, update program status deck, pull latest initiative data.
version: 2.1.0
updated: 2026-09-24
author: TPM Skills Repository
tags: [tpm, program-management, initiative-reporting, jira, pptx, workiva, cross-cutting]
---

> **TPM process reference (full context, prompts, quality bar):**  
> Human-oriented process reference: [`process-reference.md`](process-reference.md)

# TPMO Initiative Report Generator

Generates a live, Workiva-branded initiative report deck from Jira data. When triggered,
fetch fresh data from Jira, update the generator script, run it, and deliver PPTX + PDF.

---

## What it produces

A 32-slide deck (Light Workiva theme) structured as:

1. **Cover slide** — dated for the current month
2. **5 group summary tables** — Initiative / Summary / Status / Owner per group
3. **5 section splitter slides** — full-color Workiva branded dividers
4. **21 initiative detail slides** — Overview, Status Update, and Epics table per initiative

## Initiative groups

| Group                     | Accent | Jira Keys                              |
| ------------------------- | ------ | -------------------------------------- |
| GRC                       | Blue   | TPMO-161, 205, 192, 40, 39, 38, 37, 41 |
| Sustainability            | Green  | TPMO-80, 36, 28                        |
| Platform & Infrastructure | Orange | TPMO-44, 50, 49, 51, 48                |
| Product Experience        | Purple | TPMO-43, PRG-165/TPMO-47, 35           |
| AI & Intelligence         | Blue   | TPMO-30, 32                            |

---

## How to run

### Step 1 — Extract Workiva slide assets

Required before generating the deck. Run once per session (path varies by host; Claude Code example below):

```bash
python3 /mnt/skills/organization/slide-deck-generator-beta/assets/stage1_extract.py
```

Verify output shows `✅ All assets ready`. Set **`TPMO_ASSETS_DIR`** to the directory that contains the extracted assets (defaults to `~/assets` when unset).

### Step 2 — Fetch live Jira data

Use the Jira MCP to fetch all 21 initiative tickets plus PRG-165. Fields needed:

- `summary`, `status`, `assignee`, `customfield_24320` (Status Update), `issuelinks`

Tickets:

```
TPMO-161, TPMO-205, TPMO-192, TPMO-40, TPMO-39, TPMO-38, TPMO-37, TPMO-41,
TPMO-80, TPMO-36, TPMO-28, TPMO-44, TPMO-50, TPMO-49, TPMO-51, TPMO-48,
TPMO-43, TPMO-47, TPMO-35, TPMO-30, TPMO-32, PRG-165
```

**BYOF special case:** Use PRG-165 for description and status update; use TPMO-47 for epic links.

Epics come from `issuelinks` where `issuetype.name === "Epic"` — check both `inwardIssue` and `outwardIssue`.

### Step 3 — Update scripts/generate.js

Edit **`scripts/generate.js`** in this skill folder (do not copy elsewhere). Update only these two fields per initiative:

- `statusUpdate` — from `customfield_24320` (clean wiki markup). Replace any `null` values — the committed snapshot may ship with `statusUpdate: null` until refreshed.
- `epics` array — rebuilt from live issuelinks

**Do not overwrite** `overview`, `tableSummary`, or any other field — those are hand-curated.

**Curated field source of truth:** `references/initiative_data.md` documents `overview` and `tableSummary`. When you change those fields, update **both** the reference file and the matching initiative objects in `generate.js` so the deck and docs stay aligned.

### Step 4 — Run the generator

From this skill directory (`skills/tpm-initiative-report/`). `scripts/generate.js` loads vendored PptxGenJS from `references/vendor/pptxgenjs/` (no `NODE_PATH` or npm install).

```bash
export TPMO_ASSETS_DIR="${TPMO_ASSETS_DIR:-$HOME/assets}"
export TPMO_OUTPUT_DIR="${TPMO_OUTPUT_DIR:-.}"   # or /mnt/user-data/outputs on Claude Code
node scripts/generate.js
```

Outputs: `${TPMO_OUTPUT_DIR}/TPMO_Initiative_Report.pptx`.

### Step 5 — Convert to PDF and deliver

Convert the PPTX under **`TPMO_OUTPUT_DIR`** (host-specific soffice path; Claude Code example):

```bash
python3 /mnt/skills/public/pptx/scripts/office/soffice.py --headless --convert-to pdf \
  "${TPMO_OUTPUT_DIR}/TPMO_Initiative_Report.pptx"
```

Use `present_files` (or equivalent) to deliver both PPTX and PDF from **`TPMO_OUTPUT_DIR`**.

---

## Design decisions (do not change without confirmation)

- **Theme**: Light — warm cream `FCF4E8` background, blue top bar
- **Font sizes**: Overview 10pt · Status Update 10pt · Epic names 7pt (global/consistent)
- **Status pill colors**: 🟠 Orange = In Progress · 🟢 Green = Done/Closed · ⚫ Grey = Open/Not Yet Started
- **Epic sort order**: Done/Closed → In Progress → Open/Not Yet Started
- **Initiative set**: The `groups` array is **manually curated** (which initiatives appear in the deck). The `status` field on each initiative is informational for pills/tables — there is **no runtime filter** on Jira status today. Remove or add initiatives by editing `groups` when portfolio membership changes.
- **BYOF source**: PRG-165 for description and status update; TPMO-47 for epics

## Data refresh vs. full rebuild

- **Quick refresh** (status updates + epics only): fetch `customfield_24320` and `issuelinks`, update those fields in `generate.js`, re-run. ~2 minutes.
- **Full rebuild** (add/remove initiatives, change groups): edit the `groups` array in `generate.js` and update `references/initiative_data.md`.

## Bundled files

- `SKILL.md` — this file
- `scripts/generate.js` — complete pptxgenjs deck generator with all initiative data
- `scripts/smoke_generate.sh` — minimal smoke test (no brand assets required)
- `references/initiative_data.md` — hand-curated overviews and table summaries (source of truth for non-Jira fields)
- `references/vendor/pptxgenjs/` — vendored PptxGenJS + JSZip (see `references/third_party_notices.md`)
- `vendor-manifest.json` — sha256 pins for the vendored files

> `references/third_party_notices.md`

## Verification (before publishing)

1. Brand assets extracted → `TPMO_ASSETS_DIR` points at the asset folder (optional for smoke; required for full branding).
2. Jira refresh applied → no `statusUpdate: null` left for initiatives in the deck.
3. `bash scripts/smoke_generate.sh` from this skill folder → exits 0 and writes `TPMO_Initiative_Report.pptx` under a temp `TPMO_OUTPUT_DIR`.
4. Open the PPTX and spot-check cover date (current month/year), one group table, and one detail slide.
