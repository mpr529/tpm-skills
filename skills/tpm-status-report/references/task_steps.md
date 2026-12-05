# Task steps

The agent instructions are in [SKILL.md](../SKILL.md). This file holds the trigger, required inputs and numbered steps for each of the six tasks; read the matching task section before starting it. RAG thresholds, the report schema and the escalation criteria are in `status_references.md`; the trace check that closes Tasks 1 and 5 is in `trace_check.md`.

## Task 1: Draft Weekly Status Report

**Trigger:** User needs the full weekly status report produced.

**Required inputs:** the weekly-report data listed under Prerequisites in SKILL.md; ask for what is missing.

**Instructions:**

1. Write the pasted inputs once, unchanged, to `$WORK/inputs.md`, one `##` heading per source (Jira Initiative, Jira Epic summary, Monday.com board summary, Milestones, RAID escalations, Key events, Decisions needed, Prior week RAG and any prior report). Draft from that file; never retype a figure from memory.
2. Assign RAG status for each of the six dimensions using the **RAG Criteria — Full Specification** in `status_references.md`. Apply the **Overall RAG Derivation Rule** from the same file to set overall RAG.
3. Determine trend by comparing to prior week's RAG.
4. Build each section in the order given under **Report sections** in `status_references.md`.
5. For every Amber or Red dimension, write a rationale that names the specific Epic, issue, or dependency.
6. Flag any items in Issues & escalations that meet the **RAID escalation criteria** in `status_references.md`.
7. Run the trace check in `trace_check.md` over every RAG rationale, highlight and milestone row, and fix what it reports.
8. Output the complete report as a formatted markdown document ready for distribution, with the trace-check counts in a short delivery note after it.

---

## Task 2: Assign and Validate RAG Status

**Trigger:** User wants to pressure-test or validate proposed RAG assignments.

**Required inputs:** Program data (Epic summary, milestone tracker, RAID items) and proposed RAG status per dimension.

**Instructions:**

1. For each dimension, compare the proposed status against the **RAG Criteria — Full Specification** in `status_references.md`.
2. Where the proposed status does not match the criteria, state the correct status and explain the discrepancy in one sentence.
3. Apply the **Overall RAG Derivation Rule** from the same file and flag if the proposed overall is more optimistic than the worst dimension.
4. Output a validation table: Dimension / Proposed / Validated / Rationale.

---

## Task 3: Generate Epic Progress Summary

**Trigger:** User needs to convert raw JIRA Epic data into the structured progress table.

**Required inputs:** JIRA Epic data — Epic keys, names, story points done/total, sprint assignments, assignees, blockers or comments. Overall program target date and current sprint name/end date.

**Instructions:**

1. For each Epic, calculate % complete from story points (done ÷ total).
2. Assign status (🟢 On track / 🟡 At risk / 🔴 Blocked) using the **Epic status assignment rules** in `status_references.md`; load it if you have not.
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
4. Apply the same RAG thresholds from `status_references.md` as engineering — do not use softer standards for non-engineering tracks.

---

## Task 5: Write Executive Summary

**Trigger:** User needs a condensed version for VP or C-suite distribution.

**Required inputs:** The full status report (from Task 1 or existing).

**Instructions:**

1. Write the full report once to `$WORK/inputs.md` under a `## Full report` heading: the pasted report, or the final Task 1 report appended to the inputs file that task wrote.
2. Write 150–200 words.
3. Include: program name and overall RAG with trend; one sentence on delivery date standing; the single most important issue or risk and what is being done; any decision or action required from leadership with a clear ask and deadline; one sentence on what the team accomplishes next.
4. Do not include Epic-level detail, story point counts, or JIRA ticket references.
5. Write in plain business language — no acronyms without definition, no jargon.
6. Run the trace check in `trace_check.md` over every sentence of the summary, and fix what it reports.
7. Output as a standalone document with a header: **[Program Name] — Executive Status Update — [Date]**, with the trace-check counts in a short delivery note after it.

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
