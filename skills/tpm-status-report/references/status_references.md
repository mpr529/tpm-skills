# Status Reporting Reference

> Supporting reference for `tpm-status-report` agent skill.
> Loaded on demand when detailed RAG criteria, schema, tooling guidance, or failure modes are needed.

## Contents

- RAG Criteria — Full Specification
- Full Status Report Schema
- JIRA Data Mapping
- Monday.com Data Mapping
- Distribution Matrix
- Quality Checklist
- Common Failure Modes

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

Maintain two distribution variants. Never send the full report to an executive audience expecting a summary.

---

## Quality Checklist

Before distributing any status report, verify:

- [ ] Overall RAG derived from dimension RAGs using the derivation rule — not assigned top-down
- [ ] Every Amber or Red dimension has a rationale naming the specific Epic, issue, or dependency
- [ ] Milestone tracker reflects current actuals pulled from JIRA and Monday.com this week
- [ ] Issues & escalations section links to RAID log entries — does not duplicate them in full
- [ ] Highlights reference specific deliverables, decisions, or Epic names — no generic language
- [ ] Trend compared explicitly to prior week; any status change explained
- [ ] Report written for senior engineering and product audience — leads with signal
- [ ] Executive summary produced as a separate document if required by distribution matrix

---

## Common Failure Modes

| Failure mode                                | Signs                                                                                | Corrective action                                                                                            |
| ------------------------------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| RAG assigned by feel                        | Amber status with no named Epic or issue; status seems optimistic vs. milestone data | Apply RAG criteria tables explicitly; default to the more conservative status when in doubt                  |
| Copy-paste from last week                   | Milestone dates, Epic percentages, highlights unchanged week-over-week               | Pull fresh data from JIRA and Monday.com before drafting; treat each report as a new document                |
| JIRA and Monday.com not reconciled          | Engineering Green in JIRA but blocked QA tasks in Monday.com                         | Cross-reference both sources before finalizing; surface discrepancies in the report                          |
| Issues section duplicates RAID log          | Full risk descriptions copied into the status report                                 | Summarize in one sentence and link to the RAID log entry                                                     |
| Report distributed late                     | Status reports arriving Thursday/Friday for a Monday sync                            | Set a hard SLA (e.g. EOD Tuesday for a Monday sync); use agent skill to compress authoring time              |
| Overall RAG more optimistic than dimensions | Overall is Green while any dimension is Amber, or Amber while any is Red             | Apply the derivation rule — enforce in every report review                                                   |
| Highlights are generic                      | "Good progress across all workstreams this week"                                     | Each highlight must reference a specific deliverable, decision, or completion with an Epic or milestone name |
| Executive audience receives full report     | Executives forwarding the report asking for a summary                                | Maintain two distribution variants per the distribution matrix above                                         |
