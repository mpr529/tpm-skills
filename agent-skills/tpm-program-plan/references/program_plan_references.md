# Program plan — reference material

Supporting detail for `agent-skills/tpm-program-plan/SKILL.md`. Load when field-level schemas, tooling mappings, or extended criteria are needed.

---

## JIRA mapping (Initiative → Epic)

| Plan artifact | JIRA object | Field / convention |
|---|---|---|
| Program | **Initiative** | Summary = program name from plan §2. Description = mission + link to program plan wiki. |
| Workstream | **Epic** | Summary = proposed Epic name from plan §5. Parent = Initiative (link type per org standard). |
| Milestone | **Not usually a ticket type** | Represent as fixVersion, label, or linked milestone field if used; otherwise track in plan + status report only. |
| Delivery date signal | Epic dates | Target end, sprint, or release field — must reconcile to milestone table monthly. |

**Epic quality bar**
- Epic description states **user or system outcome**, not a task list
- Epic has **one engineering owner** (named individual in plan)
- Epic links **upstream** docs (PRD section, design) when they exist

---

## Monday.com mapping

| Plan artifact | Monday.com pattern |
|---|---|
| Workstream | **Group** (or board section) per workstream; name matches plan §5 |
| Cross-functional tasks | **Items** with owner, status, due date; use for GTM, legal, ops, support readiness |
| Milestone | **One item per milestone** in a **Program milestones** group; **M-ID** in a Text column; **Date** / **Timeline** for target; see import section below |
| RAID surfacing | Optional **mirror** of escalation-flagged items (one line + link), not full RAID |

**Rule:** Engineering granular truth lives in **JIRA**; Monday.com holds **cross-functional** and **non-JIRA** work. If both show the same Epic status, define which is authoritative (usually JIRA for engineering).

---

## Monday.com milestone import (operational)

**Canonical CSV columns** (header row for Monday **Import items** or external spreadsheet → paste):

`Name,M-ID,Target date,Owner email,Success criteria,Depends on,Critical path,Status`

| Column | Monday type | Import tip |
|---|---|---|
| Name | Item name | Primary column; required |
| M-ID | Text | Filter/sort; join to status report |
| Target date | Date or Timeline | Prefer **Date** for single-day gates; Timeline if org standard requires it |
| Owner email | People | Use work email; Monday matches to users on import when column mapped to People |
| Success criteria | Text or Long Text | Paste binary criteria verbatim |
| Depends on | Text | Comma-separated M-IDs; upgrade to **Item link** column later if desired |
| Critical path | Text | `Y` or `N` |
| Status | Status | Pre-define labels; default import value `Not started` |

**Import workflow (recommended)**
1. Create board (or group) **Program milestones**.
2. Add columns **before** import so types match the table in `program_plan_process.md` §6a.
3. Import CSV → map each file column to the correct Monday column.
4. Validate: row count = milestone count; dates not blank for committed baselines; People column populated or manually fixed.
5. Paste board URL into program plan §9.

**Re-baseline after plan change**
- **Minor edit:** Update items in place; keep M-IDs stable.
- **Add milestone:** Add new M-ID (next integer); append CSV row and import or add manually.
- **Remove or merge milestone:** Mark item **Deprecated** in Status (custom label) or archive; document mapping in §12 revision history — do not reuse old M-IDs for new meaning.

**Status labels (suggested set)**  
`Not started` · `On track` · `At risk` · `Done` · `Missed` · `Deferred` — align with status report milestone language where possible.

---

## Milestone granularity guide

| Program length (indicative) | Typical milestone count | Examples |
|---|---|---|
| ≤ 6 weeks | 4–6 | Kickoff complete · Design signed · Feature complete · QA entry · Launch readiness · Launch |
| 2–4 months | 6–10 | Above + Beta · Security review · Legal sign-off |
| 6+ months | 8–12 | Add phase gates per major release train; avoid >12 unless regulated phases require it |

**Bad milestone examples (reject or rewrite)**
- "Engineering 50% complete" → use "Feature complete: all Epics in scope merged to release branch"
- "Weekly sprint end" → use sprint hygiene in JIRA, not program milestones

**Good milestone examples**
- "Production infra approved for region X (ticket INFRA-#### closed)"
- "Accessibility audit complete — no open P1 findings"

---

## RACI template (program decisions)

Use for **program-level** decisions only. Expand in wiki if needed.

| Activity / deliverable | Sponsor | Product | Engineering | TPM | Legal/Sec (if applicable) |
|---|---|---|---|---|---|
| Program plan baseline approval | A | C | C | R | I |
| Scope change (material) | A | R | C | R | C |
| Committed date change | A | C | R | R | I |
| Launch go / no-go | A | R | R | R | C |
| RAID executive escalation | A | I | I | R | I |

Legend: **R** Responsible, **A** Accountable, **C** Consulted, **I** Informed — adjust to org norms.

---

## Critical path identification

1. List milestones with **Depends on** filled.
2. From **launch or fixed commitment**, walk backward through dependencies.
3. Any milestone that appears on **every** path to launch is critical path (mark **Y**).
4. If parallel work dominates, mark the **longest** dependency chain as critical path and note parallel tracks in §5 narrative.

---

## Dependency types (register)

| Type | Description | Typical external owner |
|---|---|---|
| Internal | Another engineering team or platform | That team's EM or TPM |
| Vendor | Third-party SaaS, API, or contractor | Vendor PM or internal procurement lead |
| Infra | Cloud, networking, capacity | Infra/SRE lead |
| Compliance | Legal, security, privacy sign-off | Named counsel or security partner |
| Data | Schema, migration, warehouse | Data engineering lead |

---

## Quality checklist (pre sign-off)

- [ ] Binary success criteria on every milestone
- [ ] **M-IDs** assigned; **Depends on** references valid M-IDs only
- [ ] **Monday.com** CSV row count matches milestone count (when using §6a)
- [ ] Named owner on every milestone and workstream
- [ ] Out of scope has explicit bullets
- [ ] Critical path Y/N on every milestone
- [ ] Dependency register has program + external owner
- [ ] Initiative key present or TBD with owner + target date
- [ ] Monday.com board link or TBD with owner + target date
- [ ] Assumptions / planning risks ready for RAID import

---

## Common failure modes (extended)

| Failure mode | Signs | Corrective action |
|---|---|---|
| **Plan as wishful fiction** | Dates evenly spaced with no dependency basis | Build dependency register first; derive dates second |
| **Hidden single points of failure** | One person's name on >6 milestones | Redistribute accountability; flag capacity risk in RAID |
| **Scope paragraph only** | No explicit out of scope | Run facilitated scope session; document exclusions |
| **Tooling section generic** | "We use JIRA" | Initiative key, board links, RAID doc link required or TBD with owner |
| **No revision discipline** | v1.0 plan outdated mid-program | Bump version on baseline change; note changes in §12 |

---

## Related files

- Process reference: `process-reference/program_plan_process.md`
- Status reporting: `process-reference/status_reporting_process.md`
- RAID: `process-reference/raid_log_process.md`
