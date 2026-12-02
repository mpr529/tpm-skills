---
name: tpm-initiative-report
description: >-
  Triggers: "generate TPMO initiative report", "/tpm-initiative-report". Builds the TPMO
  initiative deck from Jira. Not for: status reports.
metadata:
  author: TPM Skills Repository <tech-pmo@workiva.com>
  tags: [tpm, program-management, initiative-reporting, jira, google-slides, workiva, cross-cutting]
  version: "2.5.0"
  updated: "2026-12-02"
---

# TPMO Initiative Report Generator

Full human context, dependencies, and failure modes: [process-reference.md](references/process-reference.md).

## Purpose

- Generate a live, Workiva-branded initiative report deck from Jira data: fetch fresh data from Jira, write it to a JSON file, run the builder on that file, and create the deck in the user's Google Drive through the Google Drive and Google Slides MCPs. The Slides flow is in [references/slides_flow.md](references/slides_flow.md).
- The result is a Light Workiva theme deck:
  1. **Cover slide**, dated for the current month
  2. **Group summary tables**: Initiative / Summary / Status / Owner, one per group
  3. **Section splitter slides**: full-color Workiva branded dividers, one per group
  4. **Initiative detail slides**: Overview, Status Update, and Epics table, one per initiative
- Groups, their accent colors, and which initiatives appear are curated in [`assets/initiatives.json`](assets/initiatives.json). Read the ticket list from that file; do not keep a copy anywhere else.

---

## Task detection

| If the user wants to… | Do |
| --- | --- |
| Generate or refresh the TPMO initiative deck from live Jira | Run Steps 1–6 below. |
| Add or remove an initiative, or change a group, owner, `overview`, or `tableSummary` | Do not run the deck. Follow [Data refresh vs. full rebuild](#data-refresh-vs-full-rebuild) (a PR to `assets/initiatives.json`). |
| Write a status report or RAG summary for one program | Stop and point the user to `tpm-status-report`. |
| Build a share-out for one named initiative | Stop and point the user to `tpm-initiative-review-deck`. |
| Build a share-out for several named initiatives | Stop. No skill in this library covers a share-out of several initiatives. |

It also answers requests such as "refresh initiative deck", "run initiative report", "update program status deck", "pull latest initiative data".

---

## Write gate

Writes to **Google Drive** only: one new Google Slides file in the user's My Drive, created with the Drive MCP `create_file` tool and filled through the Slides MCP, after the user confirms in Step 6 with an explicit yes. Nothing is created before that confirmation. The skill never overwrites, trashes, or shares a file; a deck with the same title is left alone and a new file is made.

---

## Prerequisites

- The Atlassian MCP server for Jira (Claude Code: `mcp__atlassian__<tool>`, e.g. `mcp__atlassian__jira_batch_get_issues`; Cursor: the same tool name on the Atlassian MCP server). Take parameter names from the tool schemas in the host's tool list.
- The Google Drive and Google Slides MCPs, to create and fill the deck.
- Node 26 or newer to run `scripts/slides_requests.ts` directly; nothing is installed.
- Optional: a small JSON file mapping brand image names to public `https` URLs, for logos and backgrounds (Step 1).

---

## Available Scripts

| Script | Purpose |
| --- | --- |
| [`scripts/slides_requests.ts`](scripts/slides_requests.ts) | Builds the Google Slides requests for the deck from the curated data and the live data file |
| [`scripts/slides_api.ts`](scripts/slides_api.ts) | Drawing helper the builder uses (identical copy in each Slides skill) |
| `scripts/package.json`, `scripts/tsconfig.json` | Module marker and strict TypeScript settings |

## Instructions

Run Steps 1 to 6 in order. Do not edit `scripts/slides_requests.ts` or `assets/initiatives.json` during a run.

### Step 1 — Brand images (optional)

Slides can only load an image from a public `https` URL, so the deck has brand images only when the user gives you a small JSON file that maps image names to URLs, for example `{"workiva-logo-steel.png": "https://…"}`. The names it accepts are listed as `ASSET_FILES` in `scripts/slides_requests.ts`; any name left out is skipped. Use the file the user names, and pass it as `--assets` in Step 5. With no such file, skip this step (see Troubleshooting).

### Step 2 — Resolve field and link names

1. **Status Update field:** call `jira_get_fields` and pick the field whose name is exactly `Status Update`. Field IDs vary by Jira site, so do not assume one. If no field or more than one matches, fall back to `customfield_24320` and say so in chat.
2. **Composition link:** call `jira_get_link_types` and find the PMO composition type. Default: name **`Contents`** (id `10071`), inward **"is made up of"**, outward **"partly makes up"**. If the site returns something different, use what it returns and tell the user.

### Step 3 — Fetch live Jira data

Collect every Jira key in `assets/initiatives.json`: each initiative's `detailsKey` and `epicsKey`, falling back to `key` (which key supplies which field: [`references/live_data_format.md`](references/live_data_format.md)). Fetch them with `jira_batch_get_issues`, requesting `status`, `issuelinks`, and the Status Update field from Step 2.

**Epics:** an initiative's epics are its **child** composition links only. On the initiative's `issuelinks`, keep entries where `type.name` is the composition link from Step 2 (default `Contents`) **and** `inwardIssue` is set **and** `inwardIssue.fields.issuetype.name` is `Epic`. Ignore every other link type and every `outwardIssue` (those are parents or unrelated links).

### Step 4 — Write the live data file

Write the fetched data to `${TPMO_OUTPUT_DIR}/tpmo_live_data.json` in the shape defined in [`references/live_data_format.md`](references/live_data_format.md): an `issues` object keyed by Jira key, with `status`, raw `statusUpdate` (or `null`), and `epics` (`name`, `status`).

### Step 5 — Build the Slides requests

From this skill directory (`skills/tpm-initiative-report/`). Requires Node 26 or newer, which runs the TypeScript scripts in `scripts/` directly. No package install is needed.

```bash
export TPMO_OUTPUT_DIR="${TPMO_OUTPUT_DIR:-${TMPDIR:-/tmp}/tpm-initiative-report}"
mkdir -p "$TPMO_OUTPUT_DIR"
node scripts/slides_requests.ts --data "$TPMO_OUTPUT_DIR/tpmo_live_data.json" \
  --out-dir "$TPMO_OUTPUT_DIR/slides" [--assets <urls.json>]
```

Outputs `plan.json` and one `batch-NN.json` per slide in `${TPMO_OUTPUT_DIR}/slides`.

A non-zero exit means nothing was written (see Troubleshooting). Lines starting `slides_requests: warning` name initiatives with an empty Status Update and any table that runs past the bottom margin. Report them to the user.

### Step 6 — Confirm, create the deck, and deliver

Tell the user the deck title (`title` in `plan.json`) and its slide count, and ask: "Create this Google Slides deck in your My Drive?" Wait for a yes. Then follow [references/slides_flow.md](references/slides_flow.md): create the empty deck, send every `batch-NN.json` in order, delete the starting slide, and check each slide's thumbnail. A deck for the full curated set is about 30 slides, so send the batches one after another and keep the checklist file. Deliver the Google Slides link and the one-line-per-slide check results.

---

## Design decisions (change only after the user confirms)

- **Theme**: Light — warm cream `FCF4E8` background, blue top bar
- **Font**: Roboto stands in for Adelle Sans (see Limitations)
- **Font sizes**: Overview 10pt · Status Update 10pt · Epic names one size per section: the largest from 7 to 15pt that fits the section's longest epic name, the same on every detail slide in that section (sections with long names come out at 7pt)
- **Status pill colors**: 🟠 Orange = In Progress · 🟢 Green = Done/Closed · ⚫ Grey = Open/Not Yet Started
- **Epic sort order**: Done/Closed → In Progress → Open/Not Yet Started
- **Initiative set**: The `groups` array in `assets/initiatives.json` is **manually curated** (which initiatives appear in the deck). Jira `status` is shown on pills and tables only. There is **no runtime filter** on Jira status. Membership changes are a PR to that file.

## Troubleshooting

- **The Atlassian MCP server is missing or a Jira call fails:** stop and tell the user. Do not build a deck from `tests/fixtures/live_data_sample.json` or from data left over from an earlier run.
- **The user has no brand image file:** skip Step 1 and tell them the deck builds without logos, backgrounds, or section art. Do not look for images on disk or in another skill.
- **`scripts/slides_requests.ts` exits non-zero:** nothing was written. The script prints each problem (missing issue key, malformed epics, invalid JSON, a bad `--assets` file). Fix the data file and re-run; never work around a failure by editing `slides_requests.ts`.
- **No Status Update field, or more than one, matches:** fall back to `customfield_24320` and say so in chat (Step 2).
- **The composition link differs from the default:** use what the site returns and tell the user (Step 2).
- **A Jira call fails or returns an error:** report the failing call, validate that every initiative returned the expected fields, and mark any missing initiative in the deck instead of omitting it silently.

## Limitations

- It creates one new Google Slides file in My Drive and changes nothing else (see Write gate).
- Adelle Sans is not available in Google Slides, so Roboto stands in; say so in the delivery note.
- Brand images load only from public `https` URLs the user supplies in a JSON file.
- The initiative set is curated by hand in `assets/initiatives.json`; Jira status is shown, never used as a filter.
- A status report for one program belongs to `tpm-status-report`, and a share-out for one initiative to `tpm-initiative-review-deck`; none covers several initiatives.

## Data refresh vs. full rebuild

- **Quick refresh** (status, status updates, epics): Steps 2–6. No file in this skill changes. ~2 minutes.
- **Curated change** (add/remove initiatives, change groups, owners, `overview`, `tableSummary`): edit `assets/initiatives.json` and open a PR. `tests/initiative-data.test.ts` checks it.

## Bundled files

- `SKILL.md` — this file
- `scripts/slides_requests.ts` — deck builder; reads curated data plus `--data <file>` and writes Google Slides requests
- `scripts/slides_api.ts` — the drawing helper the builder uses (an identical copy in each Slides skill, checked by the repo's `scripts/skill-packages.test.ts`)
- `scripts/package.json` — marks the scripts as ES modules, so they run the same under any host project's `package.json`
- `references/slides_flow.md` — create, send, and check the deck through the Google MCPs
- `assets/initiatives.json` — curated groups, initiative keys, owners, overviews, and table summaries
- `references/live_data_format.md` — live data file shape and validation rules
- `tests/fixtures/live_data_sample.json` — sample live data (May 2026 snapshot) for tests only

## Examples

**Example 1: Full refresh**

- Request: "Generate the TPMO initiative report."
- Result: Fetches live Jira data for each curated initiative, builds the Slides requests, and after the user confirms with an explicit yes creates one new Google Slides deck in Drive and links it.

**Example 2: Curated change**

- Request: "Add TPMO-9003 to the Platform group."
- Result: Does not run the deck. Points the user to a pull request that edits `assets/initiatives.json`.

## Quality rules

Check each before you deliver the deck:

1. The data file came from Jira calls made in this run, not from `tests/fixtures/live_data_sample.json`.
2. `node scripts/slides_requests.ts --data …` exited 0, and every `slides_requests: warning` line (an initiative with an empty Status Update, a table past the margin) was named to the user.
3. If no `--assets` file was passed, the user was told the deck has no logos, backgrounds, or section art.
4. Every request sent to Slides came from a `batch-NN.json` the script wrote. None was written by hand.
5. Nothing was created in Drive before the user confirmed in Step 6, and no existing file was overwritten.
6. The cover slide shows the current month and year, and the delivery lists one line per slide: thumbnail viewed or not viewed. Slides that were not viewed are not reported as checked.
7. `scripts/slides_requests.ts` and `assets/initiatives.json` are unchanged after the run.

After a change to `scripts/slides_requests.ts` or `assets/initiatives.json`, `node --test tests/*.test.ts` from this skill folder exits 0.

## Related skills

- [`tpm-status-report`](../tpm-status-report/SKILL.md) — a written status report or RAG summary for one program.
