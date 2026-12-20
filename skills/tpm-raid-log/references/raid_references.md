# RAID Log Reference

> Supporting reference for the `tpm-raid-log` agent skill ([SKILL.md](../SKILL.md)). Loaded on demand when detailed definitions, schema, escalation criteria or the JSON shape for `check_raid.ts` are needed. Task steps live in `task_steps.md`; failure modes and prompt templates live in `process-reference.md`.

## Contents

- RAID Category Definitions
- Risk Priority Matrix
- Full Entry Schema
- Escalation Criteria
- Operationalizing the RAID Log
- JSON log for check_raid.ts

---

## RAID Category Definitions

| Category | Definition | Has materialized? | Examples |
| --- | --- | --- | --- |
| **Risk** | A potential future event that could negatively impact the program | No | Dependency team under-resourced; third-party API deprecation; key engineer attrition |
| **Assumption** | A condition believed to be true for planning purposes. If proven false, the plan may need to change | N/A | Infra capacity available by Q2; legal review completes in 2 weeks |
| **Issue** | A risk that has materialized, or any active problem currently impacting the program | Yes | API contract broken by upstream team; test environment unavailable |
| **Decision** | A significant choice made during the program affecting scope, architecture, timeline, or resourcing | N/A | Deferred feature X to v2; chose vendor Y over Z; agreed to phased rollout |

---

## Risk Priority Matrix

Derive priority from Probability × Impact. Never assign priority by gut feel.

|  | **Low impact** | **Medium impact** | **High impact** |
| --- | --- | --- | --- |
| **High probability** | P2 | P2 | P1 |
| **Medium probability** | P3 | P2 | P2 |
| **Low probability** | P3 | P3 | P2 |

**P1** — Requires immediate mitigation plan and escalation review. **P2** — Requires an active mitigation plan with a named owner and target date. **P3** — Monitor; revisit at next weekly sync.

---

## Full Entry Schema

### Risk entry

| Field | Required | Acceptable values / format |
| --- | --- | --- |
| ID | Yes | `R-001`, `R-002`, … |
| Title | Yes | One sentence, ≤15 words |
| Description | Yes | What is the risk and why does it matter to this program? |
| Category | Yes | Schedule · Scope · Resource · Technical · Dependency · Compliance |
| Probability | Yes | Low · Medium · High |
| Impact | Yes | Low · Medium · High |
| Priority | Yes | P1 · P2 · P3 (derived from matrix above — never manually overridden) |
| Owner | Yes | Named individual (first + last name). Never a team name. |
| Mitigation plan | Yes | Specific actions with owners. "Monitor closely" is not acceptable. |
| Target resolution date | Yes | Specific date. Never "TBD". |
| Status | Yes | Open · In progress · Resolved · Accepted |
| Last updated | Yes | Date of last meaningful change |
| Escalation flag | Yes | Yes · No |

### Issue entry

Same schema as Risk, with these differences:

- ID prefix: `I-001`, `I-002`, …
- No `Probability` field (it has already materialized)
- `Mitigation plan` field becomes `Resolution plan`
- Add `Date materialized` field
- Optional `Promoted from` field: the Risk ID the issue materialized from, which the close-out ratio counts

### Assumption entry

| Field | Required | Acceptable values / format |
| --- | --- | --- |
| ID | Yes | `A-001`, `A-002`, … |
| Title | Yes | Stated as a testable claim: "We assume that X will be true by Y" |
| Owner | Yes | Named individual responsible for validation |
| Validation method | Yes | How and when will this be confirmed or disproven? |
| Validation date | Yes | Target date for confirmation |
| Status | Yes | Unvalidated · Confirmed · Invalidated |
| Last updated | No | Date of last meaningful change (optional in JSON; checked for staleness when present) |
| Notes | No | If Invalidated: describe impact and link to resulting Risk or Issue entry |

### Decision entry

| Field | Required | Acceptable values / format |
| --- | --- | --- |
| ID | Yes | `D-001`, `D-002`, … |
| Title | Yes | Past-tense action: "Decided to…", "Agreed to…", "Chose…" |
| Context | Yes | What problem or trade-off prompted this decision? |
| Options considered | Yes | What alternatives were evaluated? (minimum two) |
| Rationale | Yes | Why was this option chosen over the alternatives? |
| Made by | Yes | Named decision-maker(s) |
| Date | Yes | Date decision was finalized |
| Implications | Yes | What downstream changes or constraints does this create? |
| Revisit trigger | Yes | Under what conditions should this decision be revisited? |

---

## Escalation Criteria

Escalate an item (set `Escalation flag: Yes`) when any of the following are true, and only then:

<!-- shared-block:raid-escalation-criteria -->

1. Priority is P1 and no mitigation plan exists or is not progressing
2. The item will cause a milestone slip of 1+ sprint if unresolved
3. Resolution requires a decision or resource commitment from Director level or above
4. The issue has been open for 2+ weeks with no progress
5. An assumption has been invalidated and the program plan has not yet been adjusted

<!-- /shared-block:raid-escalation-criteria -->

`tpm-status-report` keeps a copy of this list; the copies must stay identical.

---

## Operationalizing the RAID Log

| Practice | Standard |
| --- | --- |
| **Home** | Lives in the program's preferred artifact: a Confluence wiki page, Google Doc, or Markdown file committed to the program repo. Linked from the program plan and status report. |
| **Cadence** | Reviewed in the weekly program sync. Each owner verbally confirms status. TPM updates within 24 hours. |
| **Status report integration** | P1 items and escalation-flagged items roll up into the weekly status report. Link to entries — do not copy-paste. |
| **Closure** | Resolved items are marked `Resolved` with a resolution summary — never deleted. This creates the audit trail for retrospectives. |
| **Invalidated assumptions** | Immediately converted to a Risk or Issue with a named owner assigned. |
| **Stale items** | Any open item with no update in 2+ weeks is flagged at the next sync. |

---

## JSON log for check_raid.ts

`scripts/check_raid.ts` reads the log as one JSON object with four lists. Each entry uses the schema fields above in `snake_case`; leave out or leave empty a value the log does not have, and keep "TBD" as written so the check reports it. Dates are `YYYY-MM-DD`.

```json
{
  "program": "Atlas",
  "risks": [{"id": "R-001", "title": "...", "category": "Dependency", "probability": "High", "impact": "High", "priority": "P1", "owner": "Pat Example", "mitigation": "...", "target_date": "2026-12-15", "status": "Open", "last_updated": "2026-12-01", "escalation": "No"}],
  "issues": [{"id": "I-001", "title": "...", "category": "Dependency", "impact": "High", "priority": "P1", "owner": "Pat Example", "resolution": "...", "target_date": "2026-12-08", "status": "Open", "last_updated": "2026-12-03", "escalation": "Yes", "date_materialized": "2026-12-02", "from_risk": "R-004"}],
  "assumptions": [{"id": "A-001", "title": "We assume ...", "owner": "Lee Placeholder", "validation_method": "...", "validation_date": "2026-11-30", "status": "Unvalidated", "notes": "", "last_updated": "2026-11-15"}],
  "decisions": [{"id": "D-001", "title": "Decided to ...", "context": "...", "options": ["A", "B"], "rationale": "...", "made_by": "Pat Example", "date": "2026-11-20", "implications": "...", "revisit_trigger": "..."}]
}
```

| JSON field | Schema field |
| --- | --- |
| `mitigation` / `resolution` | Mitigation plan (risk) / Resolution plan (issue) |
| `target_date` | Target resolution date |
| `last_updated` | Last updated (optional on assumptions; checked for staleness when present) |
| `escalation` | Escalation flag: `Yes` or `No` |
| `from_risk` | Promoted from (issues only, optional) |
| `validation_method`, `validation_date` | Validation method, Validation date |
| `options`, `made_by`, `revisit_trigger` | Options considered, Made by, Revisit trigger |

The script's copy of the Risk Priority Matrix must match the table above; the skill's tests compare the two. Statuses `Resolved` and `Accepted` close a risk or issue; only `Unvalidated` assumptions are open. An item is stale when its `last_updated` is 14 or more days before `--today`.
