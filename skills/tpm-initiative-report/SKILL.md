---
name: tpm-initiative-report
description: >-
  Generates or refreshes the TPMO initiative report deck (PPTX + PDF) from live Jira:
  status updates, epics, and grouped summaries for the curated TPMO initiatives.
  Triggers: "generate TPMO initiative report", "refresh initiative deck",
  "run initiative report", "update program status deck", "pull latest initiative data",
  "/tpm-initiative-report". Not for: a written status report or RAG summary for one
  program (use tpm-status-report), or a stakeholder share-out of named initiatives
  (use tpm-initiative-review).
version: 2.3.0
updated: 2026-10-29
author: TPM Skills Repository
tags: [tpm, program-management, initiative-reporting, jira, pptx, workiva, cross-cutting]
---

# TPMO Initiative Report Generator

Full human context, dependencies, and failure modes: [process-reference.md](process-reference.md).

Generates a live, Workiva-branded initiative report deck from Jira data. When triggered,
fetch fresh data from Jira, write it to a JSON file, run the generator on that file, and
deliver PPTX + PDF. Do not edit `scripts/generate.js` or `references/initiatives.json` during
a run.

---

## Task detection

| If the user wants to…                                                                | Do                                                                                                                                  |
| ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| Generate or refresh the TPMO initiative deck from live Jira                          | Run Steps 1–6 below.                                                                                                                |
| Add or remove an initiative, or change a group, owner, `overview`, or `tableSummary` | Do not run the deck. Follow [Data refresh vs. full rebuild](#data-refresh-vs-full-rebuild) (a PR to `references/initiatives.json`). |
| Write a status report or RAG summary for one program                                 | Stop and point the user to `tpm-status-report`.                                                                                     |
| Build a stakeholder share-out for initiatives the user names                         | Stop and point the user to `tpm-initiative-review`.                                                                                 |

---

## What it produces

A Light Workiva theme deck:

1. **Cover slide** — dated for the current month
2. **Group summary tables** — Initiative / Summary / Status / Owner, one per group
3. **Section splitter slides** — full-color Workiva branded dividers, one per group
4. **Initiative detail slides** — Overview, Status Update, and Epics table, one per initiative

Groups, their accent colors, and which initiatives appear are curated in
[`references/initiatives.json`](references/initiatives.json). Read the ticket list from that
file; do not keep a copy anywhere else.

---

## How to run

Use the Atlassian MCP tools named below (Claude Code: `mcp__atlassian__<tool>`, e.g.
`mcp__atlassian__jira_batch_get_issues`; Cursor: the same tool name on the Atlassian MCP
server). Take parameter names from the tool schemas in the host's tool list.

**If the Atlassian MCP server is missing or a Jira call fails:** stop and tell the user. Do not
build a deck from `test/fixtures/live_data_sample.json` or from data left over from an earlier run.

### Step 1 — Extract Workiva slide assets (optional dependency)

Brand images come from the separate Workiva **`slide-deck-generator-beta`** skill, which is not
part of this package. Run its extractor once per session:

- claude.ai: `python3 /mnt/skills/organization/slide-deck-generator-beta/assets/stage1_extract.py`
- Claude Code / Cursor: run `assets/stage1_extract.py` from wherever that skill is installed.

Verify the output shows `✅ All assets ready`, then set **`TPMO_ASSETS_DIR`** to the directory
that contains the extracted assets (defaults to `~/assets` when unset).

**If `slide-deck-generator-beta` is not installed:** skip this step and tell the user. The deck
still builds, without logos, backgrounds, or section art.

### Step 2 — Resolve field and link names

1. **Status Update field:** call `jira_get_fields` and pick the field whose name is exactly
   `Status Update`. Field IDs vary by Jira site, so do not assume one. If no field or more than
   one matches, fall back to `customfield_24320` and say so in chat.
2. **Composition link:** call `jira_get_link_types` and find the PMO composition type. Default:
   name **`Contents`** (id `10071`), inward **"is made up of"**, outward **"partly makes up"**. If
   the site returns something different, use what it returns and tell the user.

### Step 3 — Fetch live Jira data

Collect every Jira key in `references/initiatives.json`: each initiative's `detailsKey` and
`epicsKey`, falling back to `key` (which key supplies which field:
[`references/live_data_format.md`](references/live_data_format.md)). Fetch them with
`jira_batch_get_issues`, requesting `status`, `issuelinks`, and the Status Update field from
Step 2.

**Epics:** an initiative's epics are its **child** composition links only. On the initiative's
`issuelinks`, keep entries where `type.name` is the composition link from Step 2 (default
`Contents`) **and** `inwardIssue` is set **and** `inwardIssue.fields.issuetype.name` is `Epic`.
Ignore every other link type and every `outwardIssue` (those are parents or unrelated links).

### Step 4 — Write the live data file

Write the fetched data to `${TPMO_OUTPUT_DIR}/tpmo_live_data.json` in the shape defined in
[`references/live_data_format.md`](references/live_data_format.md): an `issues` object keyed by
Jira key, with `status`, raw `statusUpdate` (or `null`), and `epics` (`name`, `status`).

### Step 5 — Run the generator

From this skill directory (`skills/tpm-initiative-report/`). `scripts/generate.js` loads vendored
PptxGenJS from `references/vendor/pptxgenjs/` (no `NODE_PATH` or npm install).

```bash
export TPMO_ASSETS_DIR="${TPMO_ASSETS_DIR:-$HOME/assets}"
export TPMO_OUTPUT_DIR="${TPMO_OUTPUT_DIR:-${TMPDIR:-/tmp}/tpm-initiative-report}"  # claude.ai: /mnt/user-data/outputs
mkdir -p "$TPMO_OUTPUT_DIR"
node scripts/generate.js --data "$TPMO_OUTPUT_DIR/tpmo_live_data.json"
```

Outputs: `${TPMO_OUTPUT_DIR}/TPMO_Initiative_Report.pptx`.

A non-zero exit means no deck was built. The script prints each problem (missing issue key,
malformed epics, invalid JSON). Fix the data file and re-run. Never work around a failure by
editing `generate.js`. Lines starting `generate: warning` name initiatives with an empty Status
Update. Report them to the user.

### Step 6 — Convert to PDF and deliver

Find LibreOffice on `PATH`, with the macOS app bundle as the fallback:

```bash
SOFFICE="$(command -v soffice || command -v libreoffice || echo /Applications/LibreOffice.app/Contents/MacOS/soffice)"
"$SOFFICE" --headless --convert-to pdf --outdir "$TPMO_OUTPUT_DIR" \
  "$TPMO_OUTPUT_DIR/TPMO_Initiative_Report.pptx"
```

On claude.ai, where `soffice` is not on `PATH`, use
`python3 /mnt/skills/public/pptx/scripts/office/soffice.py --headless --convert-to pdf "$TPMO_OUTPUT_DIR/TPMO_Initiative_Report.pptx"`.
If no converter is available, deliver the PPTX alone and say the PDF was skipped.

Deliver both files from **`TPMO_OUTPUT_DIR`**: `present_files` on claude.ai; in Claude Code or
Cursor, give the absolute paths.

---

## Design decisions (do not change without confirmation)

- **Theme**: Light — warm cream `FCF4E8` background, blue top bar
- **Font sizes**: Overview 10pt · Status Update 10pt · Epic names 7pt (global/consistent)
- **Status pill colors**: 🟠 Orange = In Progress · 🟢 Green = Done/Closed · ⚫ Grey = Open/Not Yet Started
- **Epic sort order**: Done/Closed → In Progress → Open/Not Yet Started
- **Initiative set**: The `groups` array in `references/initiatives.json` is **manually curated**
  (which initiatives appear in the deck). Jira `status` is shown on pills and tables only. There
  is **no runtime filter** on Jira status. Membership changes are a PR to that file.

## Data refresh vs. full rebuild

- **Quick refresh** (status, status updates, epics): Steps 2–6. No file in this skill changes. ~2 minutes.
- **Curated change** (add/remove initiatives, change groups, owners, `overview`, `tableSummary`):
  edit `references/initiatives.json` and open a PR. `test/initiative-data.test.js` checks it.

## Bundled files

- `SKILL.md` — this file
- `scripts/generate.js` — PptxGenJS deck generator; reads curated data plus `--data <file>`
- `scripts/smoke_generate.sh` — smoke test using the sample live data (no brand assets or Jira)
- `references/initiatives.json` — curated groups, initiative keys, owners, overviews, and table summaries
- `references/live_data_format.md` — live data file shape and validation rules
- `test/fixtures/live_data_sample.json` — sample live data (May 2026 snapshot) for tests only
- `references/vendor/pptxgenjs/` — vendored PptxGenJS + JSZip (see `references/third_party_notices.md`)
- `vendor-manifest.json` — sha256 pins for the vendored files

> `references/third_party_notices.md`

## Quality rules

Check each before you deliver the deck:

1. The data file came from Jira calls made in this run, not from `test/fixtures/live_data_sample.json`.
2. `node scripts/generate.js --data …` exited 0, and every `generate: warning` line (an initiative with an empty Status Update) was named to the user.
3. If `TPMO_ASSETS_DIR` was not set to extracted brand assets, or Step 1 was skipped, the user was told the deck has no logos, backgrounds, or section art.
4. The cover slide shows the current month and year, and one group table and one detail slide were opened and checked.
5. Both `TPMO_Initiative_Report.pptx` and the PDF were delivered from `TPMO_OUTPUT_DIR`, or the user was told the PDF was skipped and why.
6. `scripts/generate.js` and `references/initiatives.json` are unchanged after the run.

After a change to `scripts/generate.js` or `references/initiatives.json`, `bash scripts/smoke_generate.sh` from this skill folder exits 0 and writes `TPMO_Initiative_Report.pptx` under a temp `TPMO_OUTPUT_DIR`.

## Related skills

- [`tpm-status-report`](../tpm-status-report/SKILL.md) — a written status report or RAG summary for one program.
- [`tpm-initiative-review`](../tpm-initiative-review/SKILL.md) — a stakeholder share-out for the initiatives the user names.
