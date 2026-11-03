# Program plan schema

Supporting reference for [`../SKILL.md`](../SKILL.md). This is the canonical program plan schema, including the one definition of the §6a Monday.com CSV. Load it before drafting, reviewing, or exporting a plan. Human context and prompt templates: [`../process-reference.md`](../process-reference.md).

The program plan must include **all** sections below. Optional subsections are marked.

## Contents

- 1. Document control
- 2. Program overview
- 3. Scope
- 4. Stakeholders & governance
- 5. Workstreams & Epic mapping
- 6. Milestone plan
- 6a. Monday.com milestone import companion
- 7. Dependency register
- 8. Resourcing & capacity
- 9. Tooling & sources of truth
- 10. Communication cadence
- 11. Planning assumptions & risks (seed for RAID)
- 12. Revision history (optional for v1.0)

---

## 1. Document control

| Field            | Description                                                                 |
| ---------------- | --------------------------------------------------------------------------- |
| Program name     | Plain-language name, aligned with JIRA Initiative title                     |
| Document version | e.g. `1.0`, `1.1` after baseline changes                                    |
| Last updated     | Date                                                                        |
| Author           | TPM                                                                         |
| Approvers        | Names/roles who signed off on this baseline (sponsor, product, engineering) |

## 2. Program overview

- **Mission** — 2–4 sentences: what problem this program solves and for whom
- **JIRA Initiative** — Key + link (or "To be created" with proposed summary)
- **Target outcomes** — 3–5 bullet outcomes; at least one should be verifiable (launch, metric, compliance sign-off, etc.)

## 3. Scope

| Subsection                  | Content                                                               |
| --------------------------- | --------------------------------------------------------------------- |
| **In scope**                | Bulleted capabilities, geographies, user segments, or technical areas |
| **Out of scope**            | Explicit exclusions — prevents scope creep arguments later            |
| **Deferred / future phase** | Items acknowledged but not this program                               |

## 4. Stakeholders & governance

- **Stakeholder map** — Role, name, interest (table)
- **RACI** — For: program plan approval, scope change approval, milestone acceptance, go/no-go launch, RAID escalation to exec (use the RACI template in [`program_plan_references.md`](program_plan_references.md))
- **Decision rights** — Who can approve date slip, scope add, or resource trade-off at each tier

## 5. Workstreams & Epic mapping

Table:

| Workstream | Description | Lead (name) | Proposed Epic name | Proposed Epic owner | Notes |
| ---------- | ----------- | ----------- | ------------------ | ------------------- | ----- |

Rules:

- Every **in-scope** major delivery line appears in exactly one row unless intentionally split (document why)
- Epic names are **specific** — not "Engineering work"

## 6. Milestone plan

Table:

| M-ID | Milestone | Success criteria (binary pass/fail) | Target date | Owner | Owner email (optional) | Depends on (M-IDs) | Critical path? (Y/N) |
| ---- | --------- | ----------------------------------- | ----------- | ----- | ---------------------- | ------------------ | -------------------- |

Rules:

- **M-ID** — Stable identifier for each milestone: `M01`, `M02`, … in schedule order. Used for Monday.com imports, dependency columns, and status-report cross-references. Do not renumber without recording a mapping in §12.
- **No percentage milestones** — use binary criteria ("Integration tests green in staging," "Legal sign-off received")
- Every milestone has **one named owner**
- **Depends on** — List parent M-IDs only (e.g. `M01, M02`) or `—` if none. Enables machine-readable critical path and **Monday.com** dependency columns.
- **Owner email (optional)** — Work email for the person column when importing to Monday; omit if unknown and backfill during import.
- **Critical path** flag is mandatory — TPM must identify Y/N for each

## 6a. Monday.com milestone import companion

Maintain this alongside §6 so milestones can be **imported or pasted** into Monday.com without retyping. This section is the single definition of the Monday column mapping and CSV; every task and template that outputs them uses it.

**Recommended board pattern**

- One board (or one **group** on an existing program board) named **Program milestones** — one **item** per milestone row in §6.
- Engineering execution detail stays in **JIRA**; this group is the **dated gate layer** the TPM and steerco track.

**Column mapping (create on the board before import)**

| CSV column       | Monday column type | Maps from plan field | Notes                                                                                                                                      |
| ---------------- | ------------------ | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Name             | Name (item title)  | Milestone            | Primary item name; required; keep concise                                                                                                  |
| M-ID             | Text               | M-ID                 | e.g. `M04`; use for filters, formulas, and joins to the status report                                                                      |
| Target date      | Date               | Target date          | Use **Date** for single-day gates, or **Timeline** (single-day span) if the org standard requires it                                       |
| Owner email      | People             | Owner                | Use work email; Monday matches users on import when the column is mapped to People; else assign manually                                   |
| Success criteria | Text or Long Text  | Success criteria     | Paste binary criteria verbatim                                                                                                             |
| Depends on       | Text               | Depends on           | Comma-separated M-IDs; optionally upgrade to an **Item link** column later                                                                 |
| Critical path    | Text               | Critical path        | `Y` or `N`                                                                                                                                 |
| Status           | Status             | _(import default)_   | Pre-create labels: `Not started`, `On track`, `At risk`, `Done`, `Missed` — set imported items to `Not started` unless plan says otherwise |

**CSV (for Monday "Import items")**

Header row, exactly:

```text
Name,M-ID,Target date,Owner email,Success criteria,Depends on,Critical path,Status
```

Rules:

- One data row per §6 milestone, in M-ID order. Row count equals the milestone count.
- Dates in ISO format `YYYY-MM-DD`; leave empty if TBD.
- `Depends on` holds M-IDs only (quote the field when it lists more than one); leave empty when §6 shows `—`.
- `Critical path` is `Y` or `N`.
- `Status` is `Not started` unless the plan or user marks a milestone otherwise.
- Wrap any field that contains a comma in double quotes; double any embedded double quote.

After import: attach the board link in §9 Tooling; verify **People** and **Date** columns parsed correctly. The step-by-step import workflow and re-baseline rules are in [`program_plan_references.md`](program_plan_references.md) § Monday.com milestone import.

## 7. Dependency register

| ID  | Type (Internal / Vendor / Infra / Compliance / Data / Other) | Description | Program contact | External owner | Need-by date | Status | Link to RAID? |
| --- | ------------------------------------------------------------ | ----------- | --------------- | -------------- | ------------ | ------ | ------------- |

## 8. Resourcing & capacity

- **Core team** — Roles and named individuals or hiring status
- **Capacity assumptions** — FTE equivalence, known leaves, shared-resource constraints
- **Budget or vendor constraints** — If applicable (high level)

## 9. Tooling & sources of truth

| Artifact                  | System     | Location / link pattern |
| ------------------------- | ---------- | ----------------------- |
| Program plan              | Wiki / Doc |                         |
| Delivery (Epics, stories) | JIRA       | Initiative key          |
| Cross-functional tasks    | Monday.com | Board name / link       |
| RAID log                  |            |                         |
| Status report             |            |                         |

## 10. Communication cadence

- Standing meetings (program sync, steerco, design reviews) with purpose and owners
- Status report rhythm (e.g. weekly Monday) and distribution list

## 11. Planning assumptions & risks (seed for RAID)

- **Assumptions** — Testable statements that must hold for the plan to be valid (copy into RAID as `A-*` entries)
- **Known planning risks** — Pre-mortem items not yet materialized (copy into RAID as `R-*`)

## 12. Revision history (optional for v1.0)

Short table: Version / Date / What changed / Why
