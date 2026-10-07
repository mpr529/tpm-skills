# RAID Log Reference

> Supporting reference for `tpm-raid-log` agent skill.
> Loaded on demand when detailed definitions, schema, or escalation criteria are needed.

## Contents

- RAID Category Definitions
- Risk Priority Matrix
- Full Entry Schema
- Escalation Criteria
- Operationalizing the RAID Log
- Common Failure Modes

---

## RAID Category Definitions

| Category       | Definition                                                                                          | Has materialized? | Examples                                                                             |
| -------------- | --------------------------------------------------------------------------------------------------- | ----------------- | ------------------------------------------------------------------------------------ |
| **Risk**       | A potential future event that could negatively impact the program                                   | No                | Dependency team under-resourced; third-party API deprecation; key engineer attrition |
| **Assumption** | A condition believed to be true for planning purposes. If proven false, the plan may need to change | N/A               | Infra capacity available by Q2; legal review completes in 2 weeks                    |
| **Issue**      | A risk that has materialized, or any active problem currently impacting the program                 | Yes               | API contract broken by upstream team; test environment unavailable                   |
| **Decision**   | A significant choice made during the program affecting scope, architecture, timeline, or resourcing | N/A               | Deferred feature X to v2; chose vendor Y over Z; agreed to phased rollout            |

---

## Risk Priority Matrix

Derive priority from Probability × Impact. Never assign priority by gut feel.

|                        | **Low impact** | **Medium impact** | **High impact** |
| ---------------------- | -------------- | ----------------- | --------------- |
| **High probability**   | P2             | P2                | P1              |
| **Medium probability** | P3             | P2                | P2              |
| **Low probability**    | P3             | P3                | P2              |

**P1** — Requires immediate mitigation plan and escalation review.
**P2** — Requires an active mitigation plan with a named owner and target date.
**P3** — Monitor; revisit at next weekly sync.

---

## Full Entry Schema

### Risk entry

| Field                  | Required | Acceptable values / format                                           |
| ---------------------- | -------- | -------------------------------------------------------------------- |
| ID                     | Yes      | `R-001`, `R-002`, …                                                  |
| Title                  | Yes      | One sentence, ≤15 words                                              |
| Description            | Yes      | What is the risk and why does it matter to this program?             |
| Category               | Yes      | Schedule · Scope · Resource · Technical · Dependency · Compliance    |
| Probability            | Yes      | Low · Medium · High                                                  |
| Impact                 | Yes      | Low · Medium · High                                                  |
| Priority               | Yes      | P1 · P2 · P3 (derived from matrix above — never manually overridden) |
| Owner                  | Yes      | Named individual (first + last name). Never a team name.             |
| Mitigation plan        | Yes      | Specific actions with owners. "Monitor closely" is not acceptable.   |
| Target resolution date | Yes      | Specific date. "TBD" is not acceptable after kickoff.                |
| Status                 | Yes      | Open · In progress · Resolved · Accepted                             |
| Last updated           | Yes      | Date of last meaningful change                                       |
| Escalation flag        | Yes      | Yes · No                                                             |

### Issue entry

Same schema as Risk, with these differences:

- ID prefix: `I-001`, `I-002`, …
- No `Probability` field (it has already materialized)
- `Mitigation plan` field becomes `Resolution plan`
- Add `Date materialized` field

### Assumption entry

| Field             | Required | Acceptable values / format                                                |
| ----------------- | -------- | ------------------------------------------------------------------------- |
| ID                | Yes      | `A-001`, `A-002`, …                                                       |
| Title             | Yes      | Stated as a testable claim: "We assume that X will be true by Y"          |
| Owner             | Yes      | Named individual responsible for validation                               |
| Validation method | Yes      | How and when will this be confirmed or disproven?                         |
| Validation date   | Yes      | Target date for confirmation                                              |
| Status            | Yes      | Unvalidated · Confirmed · Invalidated                                     |
| Notes             | No       | If Invalidated: describe impact and link to resulting Risk or Issue entry |

### Decision entry

| Field              | Required | Acceptable values / format                               |
| ------------------ | -------- | -------------------------------------------------------- |
| ID                 | Yes      | `D-001`, `D-002`, …                                      |
| Title              | Yes      | Past-tense action: "Decided to…", "Agreed to…", "Chose…" |
| Context            | Yes      | What problem or trade-off prompted this decision?        |
| Options considered | Yes      | What alternatives were evaluated? (minimum two)          |
| Rationale          | Yes      | Why was this option chosen over the alternatives?        |
| Made by            | Yes      | Named decision-maker(s)                                  |
| Date               | Yes      | Date decision was finalized                              |
| Implications       | Yes      | What downstream changes or constraints does this create? |
| Revisit trigger    | Yes      | Under what conditions should this decision be revisited? |

---

## Escalation Criteria

Escalate an item (set `Escalation flag: Yes`) when any of the following are true:

1. Priority is P1 and no mitigation plan exists or is not progressing
2. The item will cause a milestone slip of 1+ sprint if unresolved
3. Resolution requires a decision or resource commitment from Director level or above
4. The issue has been open for 2+ weeks with no progress
5. An assumption has been invalidated and the program plan has not yet been adjusted

Use escalation flags sparingly. Over-flagging dilutes the signal for stakeholders.

---

## Operationalizing the RAID Log

| Practice                      | Standard                                                                                                                                                                       |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Home**                      | Lives in the program's preferred artifact: a Confluence wiki page, Google Doc, or Markdown file committed to the program repo. Linked from the program plan and status report. |
| **Cadence**                   | Reviewed in the weekly program sync. Each owner verbally confirms status. TPM updates within 24 hours.                                                                         |
| **Status report integration** | P1 items and escalation-flagged items roll up into the weekly status report. Link to entries — do not copy-paste.                                                              |
| **Closure**                   | Resolved items are marked `Resolved` with a resolution summary — never deleted. This creates the audit trail for retrospectives.                                               |
| **Invalidated assumptions**   | Immediately converted to a Risk or Issue with a named owner assigned.                                                                                                          |
| **Stale items**               | Any open item with no update in 2+ weeks is flagged at the next sync.                                                                                                          |

---

## Common Failure Modes

| Failure mode                 | Signs                                          | Corrective action                                                                     |
| ---------------------------- | ---------------------------------------------- | ------------------------------------------------------------------------------------- |
| Log not maintained           | Items with no updates for 2+ weeks             | Make RAID review a fixed agenda item; TPM updates live during sync                    |
| Issues masquerading as risks | Items described as risks but already happening | Audit entries weekly; re-categorize promptly                                          |
| Missing owners               | "Team X" listed as owner                       | Push for a named individual; escalate if team won't commit                            |
| Vague mitigations            | "Monitor closely" or "TBD" as mitigation       | Require specific actions, owners, and dates for every P1/P2                           |
| Log used as a dumping ground | 50+ open items, nothing ever closes            | Apply triage weekly; close or accept stale low-priority items                         |
| Decisions not logged         | Stakeholders relitigating past decisions       | Establish norm: any decision affecting scope/timeline/architecture is logged same day |
