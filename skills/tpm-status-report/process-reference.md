# SKILL: Status Reporting & Program Health

> **Format:** TPM Process Reference (prompt-template / wiki variant)
> For the Claude Code / Cursor / Claude Desktop agent skill version, see `SKILL.md`

**Version:** 1.3.4
**Category:** Cross-cutting
**PDLC Phases:** All phases
**Skill tier:** Foundational
**AI-boost type:** Draft generation · Synthesis · RAG scoring · Trend analysis

---

## Purpose

A program status report is the primary communication artifact between the TPM and program stakeholders. It translates raw delivery data — JIRA Initiative and Epic progress, Monday.com board state, RAID log items, and milestone tracking — into a clear, consistent signal of program health. Done well, it surfaces issues before they escalate, builds stakeholder trust, and creates an auditable record of program trajectory over time.

This skill defines how to produce, maintain, and continuously improve program status reports in a SaaS delivery environment using JIRA and Monday.com as primary data sources.

---

## When to use this skill

- Weekly, as part of the standing program cadence
- After any significant program event: milestone slip, scope change, P1 issue, incident, or executive ask
- At phase transitions (e.g. development → testing, testing → release)
- At program close, as the final health summary feeding the retrospective

---

## Definitions

| Term                  | Definition                                                                                                                                                                          |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **RAG status**        | Red / Amber / Green — a standardized health signal applied at the program level and per dimension. Must be assigned against defined criteria, not subjectively.                     |
| **Program dimension** | A distinct aspect of program health that is assessed independently: Schedule, Scope, Quality, Resources, Dependencies, and Risks.                                                   |
| **Initiative**        | The top-level JIRA ticket representing the program. All Epics are linked to the Initiative.                                                                                         |
| **Epic**              | A JIRA ticket representing a major feature or workstream within the program. Epic completion is the primary schedule signal.                                                        |
| **Monday.com board**  | The program's operational board tracking task-level work, owners, and status across workstreams. Supplements JIRA for non-engineering workstreams (e.g. QA, ops, marketing, legal). |
| **Milestone**         | A named, dated, binary checkpoint in the program plan (e.g. "Design review complete," "Beta launch"). Not a percentage — either hit or not.                                         |
| **Trend**             | The directional change in RAG status over consecutive reporting periods. A stable Green is different from a Green that was Amber last week.                                         |

---

## RAG Status Criteria

RAG status must be assigned against explicit criteria, not intuition. The thresholds for all six dimensions (Schedule, Scope, Quality, Resources, Dependencies, Risks) and the overall RAG derivation rule live in one place: [`references/status_references.md`](references/status_references.md) § RAG Criteria — Full Specification. Apply them consistently; do not copy them into reports or other docs, so they cannot drift.

The overall rule in one line: the worst dimension wins. Any Red → Red; otherwise any Amber → Amber; otherwise Green.

---

## Status Report Schema

Each status report is a single document (page, Confluence doc, or email) covering one reporting period. It must include all of the following sections.

### Header

| Field            | Description                                                   |
| ---------------- | ------------------------------------------------------------- |
| Program name     | Matches the JIRA Initiative ticket name                       |
| JIRA Initiative  | Initiative ticket key and link (e.g. `PROG-001`)              |
| Monday.com board | Link to the program board                                     |
| Report date      | Date of this report                                           |
| Reporting period | e.g. "Week of April 14–18, 2026"                              |
| TPM              | Report author                                                 |
| Overall RAG      | Single RAG status representing the program's composite health |
| Trend            | ↑ Improving / → Stable / ↓ Declining (vs. prior week)         |

### RAG dashboard

A single table showing RAG status and one-line rationale per dimension:

| Dimension    | Status   | Rationale                                                                          |
| ------------ | -------- | ---------------------------------------------------------------------------------- |
| Schedule     | 🟡 Amber | Epic PROJ-42 (Payments integration) at risk; 4 days behind, mitigation in progress |
| Scope        | 🟢 Green | Scope stable this week                                                             |
| Quality      | 🟢 Green | 0 open P1/P2 bugs; test execution on track                                         |
| Resources    | 🟡 Amber | Backend engineer on leave; capacity covered by reallocation through week 3         |
| Dependencies | 🟢 Green | Platform API contract confirmed; no blockers                                       |
| Risks        | 🟡 Amber | R-003 (third-party SLA) P2 open; mitigation plan active                            |

### Milestone tracker

| Milestone              | Target date | Status      | Notes                         |
| ---------------------- | ----------- | ----------- | ----------------------------- |
| Design review complete | Apr 4       | ✅ Done     |                               |
| Engineering kickoff    | Apr 7       | ✅ Done     |                               |
| Feature complete       | May 16      | 🟡 At risk  | PROJ-42 dependency            |
| QA entry               | May 19      | 🟡 At risk  | Dependent on feature complete |
| Beta launch            | Jun 2       | 🟢 On track |                               |
| GA                     | Jun 16      | 🟢 On track |                               |

### Epic progress summary

Derived from JIRA Initiative linked Epics. For each Epic:

| Field             | Description                           |
| ----------------- | ------------------------------------- |
| Epic key & name   | e.g. `PROJ-38 — User authentication`  |
| Owner             | Engineering lead or team              |
| % complete        | Story points: done / total            |
| Target completion | Sprint or date                        |
| Status            | 🟢 On track / 🟡 At risk / 🔴 Blocked |
| Blocker / notes   | One line if amber or red              |

### Highlights

3–5 bullet points. What went well this week? What was completed? What decisions were made? Keep positive — this section builds stakeholder confidence.

### Issues & escalations

Items requiring stakeholder awareness or action. Link to RAID log for full detail. Do not duplicate the RAID log here — summarize and link. Format:

- **[Issue ID] Issue title** — one sentence on impact and current status. Owner: [Name]. Escalation required: Yes/No.

### Key decisions needed

Actions or decisions required from stakeholders before the next reporting period. Be specific about who needs to decide what, and by when.

### Next period plan

3–5 bullets on what the program expects to accomplish in the next reporting period. Sets expectations and creates accountability.

---

## Quality standards

A status report meets the bar when:

- **Overall RAG is derived from dimension RAGs, not assigned top-down.** The worst dimension wins: if any dimension is Red, overall is Red; if none is Red and any is Amber, overall is Amber.
- **Every Amber or Red dimension has a one-line rationale that names the specific Epic, issue, or dependency driving the status.** "Schedule at risk" is not sufficient. "PROJ-42 (Payments integration) is 4 days behind planned sprint completion" is.
- **Milestone tracker reflects current actuals from JIRA and Monday.com, not last week's copy-paste.** Each report is a fresh pull, not an update to a stale table.
- **Issues & escalations section links to RAID log entries, not duplicates them.** The status report is a summary; the RAID log is the source of truth.
- **Highlights and next period plan are specific.** "Good progress this week" is not a highlight. "PROJ-38 (Auth) feature complete; code merged and in QA" is.
- **The report is produced and distributed within 24 hours of the weekly program sync.**
- **Trend is explicitly compared to the prior week.** If status changed, the report explains why.
- **The report is written for a senior engineering and product audience.** Assume readers are time-constrained. Lead with the signal (RAG), follow with the story.

---

## AI usage guide

### 1. Draft the weekly status report from raw inputs

**When:** Weekly, after the program sync, using current JIRA and Monday.com data.

**Prompt template:**

```
You are a technical program manager authoring a weekly program status report for a senior engineering and product audience in a SaaS delivery organization.

Using the inputs below, produce a complete status report following this structure:
1. Header block (program name, report date, reporting period, overall RAG, trend)
2. RAG dashboard table (Schedule, Scope, Quality, Resources, Dependencies, Risks — each with status and one-line rationale)
3. Milestone tracker table (status per milestone)
4. Epic progress summary table (derived from JIRA Epic data below)
5. Highlights (3–5 bullets — completions, decisions, wins)
6. Issues & escalations (summarized from RAID log items flagged for escalation)
7. Key decisions needed (specific asks with named decision-makers and deadlines)
8. Next period plan (3–5 bullets)

RAG assignment rules:
- Overall RAG = worst of all dimension RAGs. If any dimension is Red, overall is Red; otherwise, if any is Amber, overall is Amber.
- Every Amber/Red rationale must name the specific Epic, issue, or dependency driving the status.
- Trend vs. prior week: [paste prior week's overall RAG and key dimension statuses]

Inputs:

JIRA Initiative: [Initiative ticket key and title]
JIRA Epic summary: [paste Epic keys, names, story point completion %, target dates, and any flagged blockers from JIRA]
Monday.com board summary: [paste current board status — workstream names, task completion, owners, any red/blocked items]
Milestones: [paste milestone list with target dates and current status]
RAID log (escalation-flagged items only): [paste relevant RAID entries]
Key events this week: [bullet list of what happened — completions, decisions, blockers surfaced, meetings held]
Decisions needed from stakeholders: [list any open asks]
Prior week RAG: [paste or summarize]
```

### 2. Assign and validate RAG status

**When:** Before finalizing the report, to pressure-test RAG assignments against defined criteria.

**Prompt template:**

```
You are a technical program manager reviewing RAG status assignments for a weekly program status report.

Using the RAG criteria below and the program data provided, validate the proposed RAG status for each dimension. For any dimension where you disagree with the proposed status, explain why and recommend the correct status with rationale.

RAG criteria:
[paste the RAG criteria tables from references/status_references.md]

Program data:
[paste JIRA Epic summary, milestone tracker, RAID log items, and any other relevant context]

Proposed RAG assignments:
- Schedule: [proposed status]
- Scope: [proposed status]
- Quality: [proposed status]
- Resources: [proposed status]
- Dependencies: [proposed status]
- Risks: [proposed status]
- Overall: [proposed status]
```

### 3. Generate Epic progress summary from JIRA data

**When:** Weekly, to convert raw JIRA Epic data into the structured summary table.

**Prompt template:**

```
You are a technical program manager converting raw JIRA data into a structured Epic progress summary for a weekly status report.

For each Epic below, produce a table row with these columns:
- Epic key & name
- Owner (engineering lead or team)
- % complete (story points done / total, expressed as percentage)
- Target completion (sprint name or date)
- Status (🟢 On track / 🟡 At risk / 🔴 Blocked) — use these rules:
  - On track: >80% of planned story points complete for this sprint, no blockers
  - At risk: behind planned velocity for current sprint, or a blocker exists with a mitigation plan
  - Blocked: a blocker exists with no resolution path or owner
- Blocker / notes (one line, only for Amber or Red)

JIRA Epic data:
[paste Epic keys, names, story points done/total, sprint assignments, assignees, and any flagged blockers or comments from JIRA]

Overall program target completion date: [date]
Current sprint: [sprint name and end date]
```

### 4. Synthesize Monday.com board into workstream health summary

**When:** Weekly, to extract non-engineering workstream status from Monday.com for inclusion in the status report.

**Prompt template:**

```
You are a technical program manager synthesizing Monday.com project board data into a workstream health summary for a program status report.

Review the Monday.com board data below and produce:
1. A one-paragraph summary of overall workstream health across non-engineering tracks (QA, ops, marketing, legal, support readiness, etc.)
2. A table listing each workstream with: workstream name, owner, % of tasks complete, RAG status, and one-line note for any Amber or Red workstream
3. A bulleted list of any items on the board that are overdue, unassigned, or blocked

Monday.com board data:
[paste board export, column names and values, or a structured summary of groups, items, owners, statuses, and due dates]

Report date: [date]
Program target completion: [date]
```

### 5. Write the executive summary variant

**When:** When a condensed version of the status report is needed for executive distribution (e.g. leadership newsletter, steering committee).

**Prompt template:**

```
You are a technical program manager writing an executive summary of a program status report for a VP/C-suite audience. This audience is time-constrained and needs signal, not detail.

Write a 150–200 word executive summary that includes:
- Program name and overall RAG status with trend
- One sentence on where the program stands against its delivery date
- The single most important issue or risk, and what is being done about it
- Any decision or action required from leadership, with a clear ask and deadline
- One sentence on what the team accomplishes next

Do not include Epic-level detail, story point counts, or JIRA ticket references. Write in plain business language.

Full status report to summarize:
[paste the full status report]
```

### 6. Identify health trends across multiple reporting periods

**When:** Monthly or at phase transitions, to spot patterns across weekly reports.

**Prompt template:**

```
You are a technical program manager analyzing program health trends over multiple reporting periods.

Review the status reports below (oldest to newest) and identify:
1. Any dimension that has been Amber or Red for 3 or more consecutive weeks — flag as a chronic issue
2. Any dimension where RAG has worsened over the past 2 weeks — flag as a deteriorating trend
3. Any milestone that has slipped from its original target date — note the original and current date
4. Overall assessment: is the program's health trajectory improving, stable, or declining?
5. Recommended focus areas for the TPM to address in the next reporting period

Status reports (oldest first):
[paste 3–6 consecutive weekly status reports or RAG summaries]
```

---

## Common failure modes

| Failure mode                                        | Signs                                                                                                   | Corrective action                                                                                                          |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| **RAG assigned by feel, not criteria**              | Amber status with no named Epic or issue driving it; status seems optimistic relative to milestone data | Apply RAG criteria tables explicitly; if in doubt, assign the more conservative status                                     |
| **Status report is a copy-paste of last week's**    | Milestone dates, Epic percentages, and highlights unchanged week-over-week                              | Pull fresh data from JIRA and Monday.com before drafting; treat each report as a new document                              |
| **JIRA and Monday.com data not reconciled**         | Engineering workstreams say Green in JIRA but Monday.com shows blocked QA tasks                         | Cross-reference both sources before finalizing; surface any discrepancies in the report                                    |
| **Issues section duplicates the RAID log**          | Full risk descriptions copied into the status report                                                    | Summarize in one sentence and link to the RAID log entry; the status report is a pointer, not a source of truth            |
| **Report distributed late**                         | Status reports arriving Thursday/Friday for a Monday sync                                               | Set a hard distribution SLA (e.g. by EOD Tuesday for a Monday sync); use the AI draft templates to compress authoring time |
| **Overall RAG more optimistic than dimension RAGs** | Overall is Green while any dimension is Amber, or Amber while any is Red                                | Apply the derivation rule strictly: overall = worst dimension                                                              |
| **Highlights are generic**                          | "Good progress across all workstreams this week"                                                        | Each highlight must reference a specific deliverable, decision, or completion with an Epic or milestone name               |
| **Executive audience receives full report**         | Executives forwarding the full report asking for a summary                                              | Maintain two distribution variants: full report for program team, executive summary for leadership                         |

---

## Related skills

- [`tpm-raid-log`](../tpm-raid-log/process-reference.md) — the RAID log is the source of truth for the Issues & Escalations and Risks dimension of the status report
- [`tpm-release-announcements`](../tpm-release-announcements/process-reference.md) — releases announced to GTM can feed the status report's accomplishments
- [`tpm-consensus`](../tpm-consensus/process-reference.md) — stress-test RAG rationale or exec narrative with parallel analyses
- [`tpm-debate`](../tpm-debate/process-reference.md) — argue out a contested claim in the exec narrative before distribution
- [`tpm-critique`](../tpm-critique/process-reference.md) — five-persona review of a drafted report before distribution
- [`tpm-program-plan`](../tpm-program-plan/process-reference.md) — milestones in the status report are defined in the program plan
- [`tpm-dev-team`](../tpm-dev-team/SKILL.md) — include PRs from the virtual implementation pipeline in status updates
- [`tpm-async-standup-threads`](../tpm-async-standup-threads/process-reference.md) — daily/weekly Slack swim-lane chatter that can feed into the rolled-up status report
- [`tpm-monday-board-launch-report`](../tpm-monday-board-launch-report/process-reference.md) — launch-board per-person reminders that can feed status sections
- [`tpm-initiative-review`](../tpm-initiative-review/SKILL.md) — a slide share-out for named TPMO initiatives and their capabilities

---

## Changelog

| Version | Date       | Author                | Changes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ------- | ---------- | --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1.3.4   | 2026-10-29 | TPM Skills Repository | Points a stakeholder share-out deck at tpm-initiative-review.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| 1.3.3   | 2026-10-21 | TPM Skills Repository | Related skills and the Not for: line no longer point at tpm-ai-writing or tpm-visualize, which were removed from the library.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| 1.3.2   | 2026-10-14 | TPM Skills Repository | Related skills: link tpm-release-announcements both ways.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| 1.3.1   | 2026-10-06 | TPM Skills Repository | Description rewritten in third person so it reads correctly where hosts list skills. Long reference files open with a contents list so a partial read still shows every section.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 1.3.0   | 2026-09-29 | TPM Skills Repository | One overall RAG rule: the worst dimension wins, so a single Amber with no Red makes overall Amber (the old wording left one Amber undefined). RAG thresholds now live only in `references/status_references.md`; the process reference links to them instead of repeating tables, which also fixes Dependencies Green to read "no blocked critical-path items". Tasks 1–4 load that reference instead of pointing at "criteria above". Related skills: tpm-critique uses five perspectives, not four; added tpm-ai-writing, tpm-debate, tpm-critique, and tpm-visualize both ways. Replaced the bare "executive summary" trigger with "write the executive status summary" and added a Not for: line |
| 1.2.4   | 2026-09-22 | TPM Skills Repository | Related skill: tpm-monday-board-launch-report (reciprocal)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 1.2.3   | 2026-09-22 | TPM Skills Repository | Related skills: drop unpublished ghost skills; link in-repo packages by id                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 1.2.2   | 2026-09-14 | TPM Skills Repository | Related skill: tpm-async-standup-threads                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 1.2.1   | 2026-08-19 | TPM Skills Repository | Related skill: tpm-dev-team                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 1.2.0   | 2026-05-05 | TPM Skills Repository | Related skills: Stochastic Multi-Agent Consensus (TPM)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 1.1.0   | 2026-04-22 | TPM Skills Repository | Agent skill path in banner; related skill Build a Program Plan now published                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 1.0.0   | 2026-04-20 | TPM Skills Repository | Initial version. JIRA Initiative/Epic hierarchy and Monday.com board as primary data sources.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
