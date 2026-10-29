# Status Reporting Reference

> Supporting reference for `tpm-status-report` agent skill.
> Loaded on demand when detailed RAG criteria, schema, tooling guidance, or escalation criteria are needed.
> Failure modes and prompt templates live in [`../process-reference.md`](../process-reference.md); quality rules live in [`../SKILL.md`](../SKILL.md#quality-rules).

## Contents

- RAG Criteria — Full Specification
- Full Status Report Schema
- JIRA Data Mapping
- Monday.com Data Mapping
- Distribution Matrix
- RAID escalation criteria

---

## RAG Criteria — Full Specification

Apply these thresholds consistently across all programs. Never assign RAG status intuitively.

### Schedule

| Status   | Criteria                                                                                                                                        |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| 🟢 Green | All milestones on track. No Epic more than 3 days behind planned completion.                                                                    |
| 🟡 Amber | 1–2 Epics at risk of slipping. Overall milestone impact contained within current sprint. No committed delivery date at risk.                    |
| 🔴 Red   | A committed milestone has slipped or is at high risk of slipping within the next sprint. Delivery date impact likely without corrective action. |

### Scope

| Status   | Criteria                                                                                              |
| -------- | ----------------------------------------------------------------------------------------------------- |
| 🟢 Green | Scope stable. Any changes are additive with no timeline impact, or are approved reductions.           |
| 🟡 Amber | Scope change request in flight. Impact assessment in progress. No committed deliverable yet affected. |
| 🔴 Red   | Unapproved scope added, or approved scope change has created unresolved timeline or resource impact.  |

### Quality

| Status   | Criteria                                                                                                                 |
| -------- | ------------------------------------------------------------------------------------------------------------------------ |
| 🟢 Green | Defect counts within target. Test coverage on track. No open P1/P2 bugs older than SLA.                                  |
| 🟡 Amber | Defect count trending above target, or 1–2 P2 bugs approaching SLA breach. Test plan execution behind schedule.          |
| 🔴 Red   | Open P1 bug(s) in scope. Test execution significantly behind. Exit criteria at risk of not being met for next milestone. |

### Resources

| Status   | Criteria                                                                                             |
| -------- | ---------------------------------------------------------------------------------------------------- |
| 🟢 Green | All planned resources available and allocated. No unplanned attrition or capacity gaps.              |
| 🟡 Amber | A resource gap exists but is covered by a mitigation plan (backfill, reallocation, scope reduction). |
| 🔴 Red   | Resource gap with no mitigation plan. Critical-path work at risk due to capacity.                    |

### Dependencies

| Status   | Criteria                                                                                       |
| -------- | ---------------------------------------------------------------------------------------------- |
| 🟢 Green | All dependencies on track or resolved. No blocked critical-path items.                         |
| 🟡 Amber | 1–2 dependencies at risk. Owners engaged and mitigation in progress. Not yet on critical path. |
| 🔴 Red   | A critical-path dependency is blocked with no resolution timeline. Program delivery at risk.   |

### Risks

| Status   | Criteria                                                                               |
| -------- | -------------------------------------------------------------------------------------- |
| 🟢 Green | No P1 risks open. P2 risks have active mitigation plans.                               |
| 🟡 Amber | 1–2 P2 risks with incomplete or at-risk mitigation plans.                              |
| 🔴 Red   | P1 risk open with no mitigation plan, or a risk has materialized into an active issue. |

### Overall RAG Derivation Rule

> **Overall = worst of all six dimension RAGs.**
> If any dimension is Red → Overall is Red.
> If no dimension is Red and at least one is Amber → Overall is Amber.
> Only if all six dimensions are Green → Overall is Green.
> Never assign an overall status more optimistic than the worst-performing dimension.

---

## Full Status Report Schema

Each status report is a single document (page, Confluence doc, or email) covering one reporting period.

### Report sections

Build these sections in this order:

1. **Header** — the header fields below
2. **RAG dashboard** — status and one-line rationale per dimension
3. **Milestone tracker** — one row per milestone from the program plan
4. **Epic progress summary** — one row per Epic linked to the Initiative
5. **Highlights** — 3–5 bullets: completions, decisions made, wins
6. **Issues & escalations** — one bullet per item: `**[Issue ID] Issue title** — one sentence on impact and current status. Owner: [Name]. Escalation required: Yes/No.` Summarize and link to the RAID log entry; do not duplicate it
7. **Key decisions needed** — who needs to decide what, and by when, before the next reporting period
8. **Next period plan** — 3–5 bullets on what the program expects to accomplish next period

### Header fields

| Field            | Description                                           |
| ---------------- | ----------------------------------------------------- |
| Program name     | Matches the JIRA Initiative ticket name exactly       |
| JIRA Initiative  | Initiative ticket key and hyperlink (e.g. `PROG-001`) |
| Monday.com board | Direct link to the program board                      |
| Report date      | Date this report was produced                         |
| Reporting period | e.g. "Week of April 14–18, 2026"                      |
| TPM              | Report author (full name)                             |
| Overall RAG      | Derived composite health signal                       |
| Trend            | ↑ Improving / → Stable / ↓ Declining vs. prior week   |

### RAG dashboard (example)

| Dimension    | Status   | Rationale                                                                  |
| ------------ | -------- | -------------------------------------------------------------------------- |
| Schedule     | 🟡 Amber | Epic PROJ-42 (Payments integration) 4 days behind; mitigation in progress  |
| Scope        | 🟢 Green | Scope stable this week                                                     |
| Quality      | 🟢 Green | 0 open P1/P2 bugs; test execution on track                                 |
| Resources    | 🟡 Amber | Backend engineer on leave; capacity covered by reallocation through week 3 |
| Dependencies | 🟢 Green | Platform API contract confirmed; no blockers                               |
| Risks        | 🟡 Amber | R-003 (third-party SLA) P2 open; mitigation plan active                    |

### Milestone tracker (example)

| Milestone              | Target date | Status      | Notes                         |
| ---------------------- | ----------- | ----------- | ----------------------------- |
| Design review complete | Apr 4       | ✅ Done     |                               |
| Engineering kickoff    | Apr 7       | ✅ Done     |                               |
| Feature complete       | May 16      | 🟡 At risk  | PROJ-42 dependency            |
| QA entry               | May 19      | 🟡 At risk  | Dependent on feature complete |
| Beta launch            | Jun 2       | 🟢 On track |                               |
| GA                     | Jun 16      | 🟢 On track |                               |

### Milestone tracker fields

| Field        | Values                                          |
| ------------ | ----------------------------------------------- |
| Milestone    | Named checkpoint from the program plan          |
| Target date  | Original committed date                         |
| Revised date | If slipped; blank if on track                   |
| Status       | ✅ Done · 🟢 On track · 🟡 At risk · 🔴 Slipped |
| Notes        | One line for At risk or Slipped milestones only |

### Epic progress summary fields

| Field             | Description                                        |
| ----------------- | -------------------------------------------------- |
| Epic key & name   | e.g. `PROJ-38 — User authentication`               |
| Owner             | Engineering lead (named individual)                |
| % complete        | Story points done ÷ total, expressed as percentage |
| Target completion | Sprint name or specific date                       |
| Status            | 🟢 On track · 🟡 At risk · 🔴 Blocked              |
| Blocker / notes   | One line for Amber or Red only                     |

### Epic status assignment rules

- 🟢 **On track** — >80% of planned story points complete for current sprint, no active blockers
- 🟡 **At risk** — Behind planned velocity for current sprint, or a blocker exists with a mitigation plan
- 🔴 **Blocked** — A blocker exists with no resolution path or named owner

---

## JIRA Data Mapping

| Status report field  | JIRA source                                            |
| -------------------- | ------------------------------------------------------ |
| Program name         | Initiative ticket Summary field                        |
| Initiative link      | Initiative ticket URL                                  |
| Epic key & name      | Epic ticket key + Summary field                        |
| % complete           | Epic story points: Done ÷ (Done + To Do + In Progress) |
| Target completion    | Epic Fix Version or due date field                     |
| Blocker              | Epic linked blocking issues or flagged tickets         |
| Overall schedule RAG | Derived from Epic completion status vs. sprint plan    |

**Pull JIRA data fresh each week.** Never copy-paste Epic percentages from the prior report.

---

## Monday.com Data Mapping

| Status report field | Monday.com source                                   |
| ------------------- | --------------------------------------------------- |
| Workstream name     | Board group name                                    |
| Owner               | Person column                                       |
| % tasks complete    | Count of Done items ÷ total items in group          |
| Blocked items       | Items with Status = Stuck or flagged                |
| Overdue items       | Items with due date in the past and status not Done |

Monday.com covers non-engineering workstreams not tracked in JIRA: QA coordination, ops readiness, marketing, legal review, support enablement, and documentation. Apply the same RAG thresholds — do not use softer standards for non-engineering tracks.

**Reconcile JIRA and Monday.com before publishing.** If engineering shows Green in JIRA but QA shows blocked items in Monday.com, the Quality dimension should reflect the Monday.com signal.

---

## Distribution Matrix

| Audience                                   | Report variant                             | Turnaround                     |
| ------------------------------------------ | ------------------------------------------ | ------------------------------ |
| Program team (engineering, QA, PM, design) | Full status report                         | Within 24 hours of weekly sync |
| Senior engineering & product leadership    | Full status report                         | Within 24 hours of weekly sync |
| VP / C-suite                               | Executive summary (150–200 words)          | Same day as full report        |
| Steering committee                         | Executive summary + milestone tracker only | Per steering cadence           |

Maintain two distribution variants. Never send the full report to an executive audience expecting a summary. Turnaround times are team targets for the TPM, not checks the skill makes.

---

## RAID escalation criteria

Flag an item in Issues & escalations as `Escalation required: Yes` when any of the following are true. This list is a copy of the escalation criteria in tpm-raid-log; the copies must stay identical.

<!-- shared-block:raid-escalation-criteria -->

1. Priority is P1 and no mitigation plan exists or is not progressing
2. The item will cause a milestone slip of 1+ sprint if unresolved
3. Resolution requires a decision or resource commitment from Director level or above
4. The issue has been open for 2+ weeks with no progress
5. An assumption has been invalidated and the program plan has not yet been adjusted

<!-- /shared-block:raid-escalation-criteria -->
