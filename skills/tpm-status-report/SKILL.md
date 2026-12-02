---
name: tpm-status-report
description: >-
  Triggers: "status report", "/tpm-status-report". Drafts program status reports with RAG
  health. Not for: decks (tpm-initiative-report).
metadata:
  author: TPM Skills Repository <tech-pmo@workiva.com>
  tags: [tpm, program-management, status-reporting, jira, monday, saas, cross-cutting]
  version: "1.4.6"
  updated: "2026-12-02"
---

# TPM Status Reporting & Program Health

## Purpose

- Draft, update, or analyze a program status report for a SaaS delivery organization that tracks programs in **JIRA** (Initiative tickets with linked Epic tickets) and **Monday.com** project boards.
- Determine which status reporting task the user needs (see Task detection), execute it, and produce output ready for distribution.

---

## Task detection

Identify the user's intent and execute the matching task:

| If the user wants to… | Execute |
| --- | --- |
| Draft the full weekly status report | → Task 1: Draft weekly status report |
| Validate or assign RAG status | → Task 2: Assign and validate RAG status |
| Convert JIRA Epic data into a progress table | → Task 3: Generate Epic progress summary |
| Synthesize Monday.com board into workstream health | → Task 4: Synthesize Monday.com workstream health |
| Write a short version for executives | → Task 5: Write executive summary |
| Spot patterns across multiple weeks | → Task 6: Identify health trends |

It also answers requests such as "write status report", "update program health", "what's the RAG status", "draft the weekly update", "summarize program status".

Do not run it, and say which skill to use instead, when the request is for:

- the TPMO initiative report deck: use `tpm-initiative-report`;
- a share-out for one named initiative: use `tpm-initiative-review-deck`;
- reviewing a draft before sending: use `tpm-critique`;
- a Monday launch-board past-due report: use `tpm-monday-board-launch-report`;
- creating, triaging or summarizing the RAID log, including a RAID summary to paste into this report: use `tpm-raid-log`;
- a share-out of several named initiatives: no skill in this library covers that.

---

## Prerequisites

- Program data supplied by the user (each task lists what it needs). For the full weekly report: the JIRA Initiative key and title, a JIRA Epic summary (Epic keys, names, story points done/total, target dates, blockers), a Monday.com board summary (workstream names, task completion, owners, blocked items), the milestone list with target dates and status, RAID log escalation-flagged items, key events this week, decisions needed from stakeholders, and the prior week's RAG status per dimension.
- No tools are required: the skill works from the data the user pastes or attaches.

---

## Reference material

Full RAG criteria tables, the Epic status assignment rules, the complete status report schema, JIRA and Monday.com field mappings, the distribution matrix, and the RAID escalation criteria are in:

[`references/status_references.md`](references/status_references.md)

It is the canonical source for the RAG thresholds, the overall RAG derivation rule, and the Epic status thresholds. Load it before Tasks 1, 2, 3, and 4; those tasks score against it. Load it for other tasks when you need schema or tooling mapping detail.

Human-oriented process reference (prompt templates, failure modes): [`process-reference.md`](references/process-reference.md)

---

## Key definitions

- **RAG status** — Red/Amber/Green health signal per dimension and overall. Always criteria-derived, never intuitive.
- **Program dimension** — Six independently assessed aspects: Schedule, Scope, Quality, Resources, Dependencies, Risks.
- **Initiative** — Top-level JIRA ticket representing the program. All Epics link to it.
- **Epic** — JIRA ticket representing a major feature or workstream. Epic completion is the primary schedule signal.
- **Milestone** — Named, dated, binary checkpoint. Hit or not — never a percentage.
- **Trend** — ↑ Improving / → Stable / ↓ Declining vs. prior reporting period.

---

## Examples

**Example 1: Weekly report**

- Request: "Draft the weekly status report for Atlas."
- Result: Asks for the Jira initiative key, epic summary, Monday board summary, milestones, escalated RAID items, key events, decisions needed and last week's RAG, then rates the six dimensions from the criteria and outputs the full report as markdown.

**Example 2: Executive summary**

- Request: "Write the executive status summary."
- Result: Writes 150 to 200 words with overall RAG and trend, the one issue that matters most and the ask for leadership, with no epic-level detail or ticket references.

## Quality rules

Apply these rules to every output you produce:

1. Overall RAG is **derived** with the **Overall RAG Derivation Rule** in `references/status_references.md` (the worst dimension wins), never assigned top-down
2. Every Amber/Red rationale **names the specific Epic, issue, or dependency** — "Schedule at risk" alone is never acceptable
3. Highlights are **specific** — reference a named deliverable, decision, or Epic; never use generic language like "good progress"
4. Issues & escalations **summarize and link** to the RAID log — do not duplicate RAID entries in full
5. The report **leads with signal**: the header (overall RAG and trend) and the RAG dashboard come before Highlights or any other narrative section
6. Milestone tracker reflects **current actuals** — never copy-paste from the prior week without verifying
7. Trend is **explicitly compared** to prior week — if status changed, explain why

---

## Instructions

1. Match the request to a task using Task detection.
2. Run that task section below; each task section is self-contained.

## Task 1: Draft Weekly Status Report

**Trigger:** User needs the full weekly status report produced.

**Required inputs:** the weekly-report data listed under Prerequisites; ask for what is missing.

**Instructions:**

1. Assign RAG status for each of the six dimensions using the **RAG Criteria — Full Specification** in `references/status_references.md`. Apply the **Overall RAG Derivation Rule** from the same file to set overall RAG.
2. Determine trend by comparing to prior week's RAG.
3. Build each section in the order given under **Report sections** in `references/status_references.md`.
4. For every Amber or Red dimension, write a rationale that names the specific Epic, issue, or dependency.
5. Flag any items in Issues & escalations that meet the **RAID escalation criteria** in `references/status_references.md`.
6. Output the complete report as a formatted markdown document ready for distribution.

---

## Task 2: Assign and Validate RAG Status

**Trigger:** User wants to pressure-test or validate proposed RAG assignments.

**Required inputs:** Program data (Epic summary, milestone tracker, RAID items) and proposed RAG status per dimension.

**Instructions:**

1. For each dimension, compare the proposed status against the **RAG Criteria — Full Specification** in `references/status_references.md`.
2. Where the proposed status does not match the criteria, state the correct status and explain the discrepancy in one sentence.
3. Apply the **Overall RAG Derivation Rule** from the same file and flag if the proposed overall is more optimistic than the worst dimension.
4. Output a validation table: Dimension / Proposed / Validated / Rationale.

---

## Task 3: Generate Epic Progress Summary

**Trigger:** User needs to convert raw JIRA Epic data into the structured progress table.

**Required inputs:** JIRA Epic data — Epic keys, names, story points done/total, sprint assignments, assignees, blockers or comments. Overall program target date and current sprint name/end date.

**Instructions:**

1. For each Epic, calculate % complete from story points (done ÷ total).
2. Assign status (🟢 On track / 🟡 At risk / 🔴 Blocked) using the **Epic status assignment rules** in `references/status_references.md`; load it if you have not.
3. For any Amber or Red Epic, write a one-line blocker/notes entry naming the specific blocker.
4. Output as a markdown table: Epic key + name / Owner / % complete / Target date / Status / Blocker or notes.

---

## Task 4: Synthesize Monday.com Workstream Health

**Trigger:** User needs to extract non-engineering workstream status from Monday.com for the status report.

**Required inputs:** Monday.com board data — group names, item names, owners, statuses, due dates, any flagged or blocked items. Report date and program target completion date.

**Instructions:**

1. Write a one-paragraph summary of overall workstream health across non-engineering tracks (QA, ops, marketing, legal, support readiness, etc.).
2. Produce a workstream table: Workstream / Owner / % tasks complete / RAG status / Notes (Amber/Red only).
3. List any items that are overdue, unassigned, or blocked as a bulleted list.
4. Apply the same RAG thresholds from `references/status_references.md` as engineering — do not use softer standards for non-engineering tracks.

---

## Task 5: Write Executive Summary

**Trigger:** User needs a condensed version for VP or C-suite distribution.

**Required inputs:** The full status report (from Task 1 or existing).

**Instructions:**

1. Write 150–200 words.
2. Include: program name and overall RAG with trend; one sentence on delivery date standing; the single most important issue or risk and what is being done; any decision or action required from leadership with a clear ask and deadline; one sentence on what the team accomplishes next.
3. Do not include Epic-level detail, story point counts, or JIRA ticket references.
4. Write in plain business language — no acronyms without definition, no jargon.
5. Output as a standalone document with a header: **[Program Name] — Executive Status Update — [Date]**

---

## Task 6: Identify Health Trends

**Trigger:** User wants to analyze program health patterns across multiple reporting periods.

**Required inputs:** 3–6 consecutive weekly status reports or RAG summaries, ordered oldest to newest.

**Instructions:**

1. Identify any dimension that has been Amber or Red for 3+ consecutive weeks — flag as a **chronic issue**.
2. Identify any dimension that has worsened over the past 2 weeks — flag as a **deteriorating trend**.
3. Identify any milestone that has slipped from its original target date — note original and current date.
4. Assess overall trajectory: Improving / Stable / Declining — with a one-sentence rationale.
5. Recommend 2–3 focus areas for the TPM to prioritize in the next reporting period, grounded in the trend data.
6. Output as a trend analysis summary with a RAG-by-dimension heat table across all periods provided.

---

## Troubleshooting

- **The intent is unclear:** ask **"Are you drafting the full weekly report, preparing an executive summary, or doing something else with program health data?"**
- **Required inputs are missing:** ask for them; never fill a RAG, date, or count from guesswork.
- **A proposed RAG is more optimistic than the criteria allow:** state the correct status and the one-sentence discrepancy (Task 2), and apply the worst-dimension rule to overall RAG.
- **Fewer than 3 reporting periods are supplied for trends:** say a trend needs 3–6 consecutive periods (Task 6).
- **A data source fails or its data is invalid:** report the failing call, validate each RAG input before scoring, and mark the section as unavailable instead of estimating a rating.

## Limitations

- It works from the data the user supplies; it does not read Jira or Monday.com itself, so every figure is only as current as the input.
- RAG is derived from the criteria in `references/status_references.md`, never assigned by judgment.
- The TPMO initiative report deck belongs to `tpm-initiative-report`, and the per-person Monday board report to `tpm-monday-board-launch-report`.

---

## Related skills

- **`tpm-program-plan`** — status reports consume milestones and tooling links from program plans; see [`../tpm-program-plan/SKILL.md`](../tpm-program-plan/SKILL.md)
- **`tpm-release-announcements`** — releases announced to GTM can feed the status report's accomplishments; see [`../tpm-release-announcements/SKILL.md`](../tpm-release-announcements/SKILL.md)
- **`tpm-raid-log`** — risk summaries in status reports pull from the RAID log; see [`../tpm-raid-log/SKILL.md`](../tpm-raid-log/SKILL.md)
- **`tpm-consensus`** — stress-test executive summary or RAG rationale with parallel analyses before distribution; see [`../tpm-consensus/SKILL.md`](../tpm-consensus/SKILL.md)
- **`tpm-debate`** — run a pre-distribution adversarial debate to surface fragile claims in the exec narrative before sending; see [`../tpm-debate/SKILL.md`](../tpm-debate/SKILL.md)
- **`tpm-critique`** — run tpm-critique on a drafted status report before distribution to validate clarity and stakeholder readiness across five expert perspectives; see [`../tpm-critique/SKILL.md`](../tpm-critique/SKILL.md)
- **`tpm-async-standup-threads`** — daily/weekly Slack swim-lane chatter that can feed into the rolled-up status report; see [`../tpm-async-standup-threads/SKILL.md`](../tpm-async-standup-threads/SKILL.md)
- **`tpm-monday-board-launch-report`** — launch-board per-person reminders that can feed status sections; see [`../tpm-monday-board-launch-report/SKILL.md`](../tpm-monday-board-launch-report/SKILL.md)
- **`tpm-initiative-report`** — the TPMO initiative report deck; use it instead of this skill for that deck; see [`../tpm-initiative-report/SKILL.md`](../tpm-initiative-report/SKILL.md)
