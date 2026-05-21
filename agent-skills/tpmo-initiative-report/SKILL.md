---
name: tpmo-initiative-report
description: Generate, refresh, or rebuild the TPMO initiative report deck. Use when asked to create or update a PowerPoint or PDF report of active TPMO initiatives pulled live from Jira. Triggers on "generate the TPMO initiative report", "refresh the initiative deck", "run the initiative report", "update the program status deck", "pull the latest initiative data", or any request to produce a slide deck summarizing TPMO program initiatives. Fetches live status updates and epics from the TPMO Jira project and PRG project, builds a 32-slide grouped Workiva-branded presentation, and delivers both PPTX and PDF.
version: 1.0.0
author: TPM Skills Repository
tags: [tpm, program-management, initiative-reporting, jira, pptx, workiva, cross-cutting]
---

# TPMO Initiative Report Generator

Generates a live, Workiva-branded initiative report deck from Jira data. When triggered,
fetch fresh data from Jira, update the generator script, run it, and deliver PPTX + PDF.

For the human-readable process reference (wiki / claude.ai), see [`process-reference/tpmo_initiative_report_process.md`](../../process-reference/tpmo_initiative_report_process.md) in the **tpm-skills** repository.

---

## What it produces

A 32-slide deck (Light Workiva theme) structured as:
1. **Cover slide** — dated for the current month
2. **5 group summary tables** — Initiative / Summary / Status / Owner per group
3. **5 section splitter slides** — full-color Workiva branded dividers
4. **21 initiative detail slides** — Overview, Status Update, and Epics table per initiative

## Initiative groups

| Group | Accent | Jira Keys |
|---|---|---|
| GRC | Blue | TPMO-161, 205, 192, 40, 39, 38, 37, 41 |
| Sustainability | Green | TPMO-80, 36, 28 |
| Platform & Infrastructure | Orange | TPMO-44, 50, 49, 51, 48 |
| Product Experience | Purple | TPMO-43, PRG-165/TPMO-47, 35 |
| AI & Intelligence | Blue | TPMO-30, 32 |

---

## How to run

### Step 1 — Extract Workiva slide assets

Required before generating the deck. Run once per session:

```bash
python3 /mnt/skills/organization/slide-deck-generator-beta/assets/stage1_extract.py
```

Verify output shows `✅ All assets ready`.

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

Copy `scripts/generate.js` from this skill to `/home/claude/generate.js`. Then update only these two fields per initiative:
- `statusUpdate` — from `customfield_24320` (clean wiki markup)
- `epics` array — rebuilt from live issuelinks

**Do not overwrite** `overview`, `tableSummary`, or any other field — those are hand-curated. See `references/initiative-data.md` for the source of truth.

### Step 4 — Run the generator

```bash
NODE_PATH=/home/claude/.npm-global/lib/node_modules node /home/claude/generate.js
```

### Step 5 — Convert to PDF and deliver

```bash
python3 /mnt/skills/public/pptx/scripts/office/soffice.py --headless --convert-to pdf \
  /mnt/user-data/outputs/TPMO_Initiative_Report.pptx
cp /home/claude/TPMO_Initiative_Report.pdf /mnt/user-data/outputs/TPMO_Initiative_Report.pdf
```

Use `present_files` to deliver both outputs.

---

## Design decisions (do not change without confirmation)

- **Theme**: Light — warm cream `FCF4E8` background, blue top bar
- **Font sizes**: Overview 10pt · Status Update 10pt · Epic names 7pt (global/consistent)
- **Status pill colors**: 🟠 Orange = In Progress · 🟢 Green = Done/Closed · ⚫ Grey = Open/Not Yet Started
- **Epic sort order**: Done/Closed → In Progress → Open/Not Yet Started
- **Filter**: Only "In Progress" status initiatives included (Closed, Opportunity, Backlog, Scoping, Discovery excluded)
- **BYOF source**: PRG-165 for description and status update; TPMO-47 for epics

## Data refresh vs. full rebuild

- **Quick refresh** (status updates + epics only): fetch `customfield_24320` and `issuelinks`, update those fields in `generate.js`, re-run. ~2 minutes.
- **Full rebuild** (add/remove initiatives, change groups): edit the `groups` array in `generate.js` and update `references/initiative-data.md`.

## Bundled files

- `SKILL.md` — this file
- `scripts/generate.js` — complete pptxgenjs deck generator with all initiative data
- `references/initiative-data.md` — hand-curated overviews and table summaries (source of truth for non-Jira fields)
