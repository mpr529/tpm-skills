# Program plan — reference material

Supporting detail for [`../SKILL.md`](../SKILL.md). Load when tooling mappings, import workflow, or extended criteria are needed. The plan schema itself, including the §6a Monday CSV, is in [`program_plan_schema.md`](program_plan_schema.md).

## Contents

- Product Brief → Program Plan mapping
- Launch stage layering rule
- JIRA mapping (L1 Initiative → L2 Capability → L3 Feature)
- Monday.com mapping
- Monday.com milestone import (operational)
- Milestone granularity guide
- RACI template (program decisions)
- Critical path identification
- Dependency types (register)
- Quality checklist (pre sign-off)
- Common failure modes (extended)
- Related files

---

## Product Brief → Program Plan mapping

When a Workiva Product Brief (`product-brief-workiva` / `wk-product-brief`) is available, use this table to extract inputs rather than authoring from scratch. The Brief is the source of truth for product intent; the program plan is the source of truth for delivery execution.

**Finding the skill:** Hosted in repo **Workiva/wk-product-skills**, folder **`product-brief-workiva`**, file **`SKILL.md`**. If a deep link goes stale, browse that repo or search for **`name: wk-product-brief`** in YAML frontmatter.

| Product Brief section                                          | Program plan section                    | Extraction guidance                                                                     |
| -------------------------------------------------------------- | --------------------------------------- | --------------------------------------------------------------------------------------- |
| Header: Project Name, Product Owner                            | §1 Document control; §4 Stakeholder map | Align Initiative title; Product Owner = Accountable for scope decisions                 |
| **Section 1: Goal**                                            | §2 Mission                              | Use verbatim or lightly adapted; do not write a second north star                       |
| **Section 3: GSM** — Objective + primary metric + target       | §2 Target outcomes                      | Pull as verifiable outcomes; these become status report RAG anchors                     |
| **Section 4: User Stories** — In scope / Out of scope / Future | §3 Scope                                | In scope → capabilities; Out of scope / Future → explicit exclusions; do not contradict |
| **Section 5: KPRs** — functional area headings                 | §5 Workstreams & Epic mapping           | Use area headings as workstream candidates; name Epics as outcomes, not KPR bullets     |
| **Section 6: Launch Plan** — stage table                       | §6 Milestone plan                       | See launch layering rules below                                                         |
| **Section 10–11: Approvers / Project Team**                    | §4 RACI + §8 Resourcing                 | Align names; TPM extends with engineering roles                                         |
| **Section 9: Resource Links**                                  | §9 Tooling & sources of truth           | Link Opportunity Proposal, Productboard, Figma, Amplitude tracking plan                 |
| **Section 8: Decision Log**                                    | §12 Revision history + RAID D-*         | Import as D-* entries; reference rather than re-argue                                   |

**What stays in the Brief — do not duplicate:**  
Full JTBD narrative, complete GSM / KPR tables, instrumentation plan, LLM evaluation criteria. Reference or quote one sentence; link to the Brief for depth.

---

## Launch stage layering rule

Product Brief Section 6 describes **customer-facing release strategy** (EAP, Beta, LA, GA and any deviations). Program plan §6 must also include **internal delivery gates** that are prerequisites but not customer-visible.

Use this layering pattern for each customer stage:

| Brief stage (customer-facing) | Backing internal M-IDs to add in the plan                                                       |
| ----------------------------- | ----------------------------------------------------------------------------------------------- |
| EAP / Early Access            | Feature complete (scope slice), QA entry, security review initiated, instrumentation signed off |
| Beta                          | Regression complete, partner or CPX readiness confirmed, legal/compliance review closed         |
| Limited Availability          | Launch readiness review signed off, runbook complete, support team trained                      |
| GA                            | All internal gates above closed, go/no-go meeting held, rollout plan confirmed                  |

**Rule:** Every GA-related Brief milestone must have a chain of internal M-IDs feeding it. A program plan that lists only the customer-facing stages is incomplete. The TPM adds the internal gates; the PM does not.

**CPX / partner flags:** If the Brief flags CPX (Customer Partner Experience) involvement or deviations (e.g. "LA before Beta for segment X"), surface these as dependencies in §7 with a named program contact.

---

## JIRA mapping (L1 Initiative → L2 Capability → L3 Feature)

Workiva PMO programs use a three-level, link-based hierarchy. Levels are joined by the composition link type **`Contents`**, not by a Parent field.

| Plan artifact               | JIRA object                                | Field / convention                                                                                                          |
| --------------------------- | ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| Program                     | **L1 Initiative** in `TPMO`                | Summary = program name from plan §2. Description = mission + link to program plan wiki.                                     |
| Workstream                  | **L2 Capability** (Jira type usually Epic) | Summary = proposed Epic name from plan §5. Linked to the Initiative with `Contents`: Initiative "is made up of" Capability. |
| Feature within a workstream | **L3 Feature** (Jira type usually Epic)    | One per shippable slice of a Capability. Linked to its Capability with `Contents`: Capability "is made up of" Feature.      |
| Milestone                   | **Not usually a ticket type**              | Represent as fixVersion, label, or linked milestone field if used; otherwise track in plan + status report only.            |
| Delivery date signal        | Epic dates                                 | Target end, sprint, or release field — must reconcile to milestone table monthly.                                           |

**`Contents` link facts (defaults)**

- `jira_get_link_types` on the Workiva site returns name **Contents**, id **10071**, inward **"is made up of"**, outward **"partly makes up"**. Resolve the names from `jira_get_link_types` at run time; if the site returns something different, use what it returns and say so.
- **Reading:** on a child's `issuelinks`, the parent link has `type.name == "Contents"` with `outwardIssue` set; that `outwardIssue` is the parent (the child "partly makes up" the parent). On the parent, each child appears with `inwardIssue` set (the parent "is made up of" the child).

**Creating links**

Run this only after the user approves a dry run of the batch (SKILL.md Task 1 step 8 and Task 4 step 1). That approval covers the orientation check below, including deleting and recreating an inverted first link. Never assume which side of `jira_create_issue_link` gets which description; its documentation contradicts itself. Instead:

1. Create only the **first** link of the batch.
2. Read the child back with `jira_get_issue_links` (or `jira_batch_get_issues` with `issuelinks`). It passes only if the child shows a `Contents` link with `outwardIssue` = the parent ("partly makes up {parent}").
3. If it is inverted, delete that link (`jira_delete_issue_link`), swap `inward_issue` and `outward_issue`, recreate it, and read it back again.
4. Only then create the rest of the batch with the verified orientation. Record the verified orientation in the run output.

**Epic quality bar**

- Epic description states **user or system outcome**, not a task list
- Epic has **one engineering owner** (named individual in plan)
- Epic links **upstream** docs (PRD section, design) when they exist

---

## Monday.com mapping

| Plan artifact          | Monday.com pattern                                                                                                                                    |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Workstream             | **Group** (or board section) per workstream; name matches plan §5                                                                                     |
| Cross-functional tasks | **Items** with owner, status, due date; use for GTM, legal, ops, support readiness                                                                    |
| Milestone              | **One item per milestone** in a **Program milestones** group; **M-ID** in a Text column; **Date** / **Timeline** for target; see import section below |
| RAID surfacing         | Optional **mirror** of escalation-flagged items (one line + link), not full RAID                                                                      |

**Rule:** Engineering granular truth lives in **JIRA**; Monday.com holds **cross-functional** and **non-JIRA** work. If both show the same Epic status, define which is authoritative (usually JIRA for engineering).

---

## Monday.com milestone import (operational)

The CSV header row, column types, and CSV rules are defined once, in [`program_plan_schema.md`](program_plan_schema.md) §6a. This section covers only the import workflow and re-baselining.

**Import workflow (recommended)**

1. Create board (or group) **Program milestones**.
2. Add columns **before** import so types match the column mapping in `program_plan_schema.md` §6a.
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

| Program length (indicative) | Typical milestone count | Examples                                                                                   |
| --------------------------- | ----------------------- | ------------------------------------------------------------------------------------------ |
| ≤ 6 weeks                   | 4–6                     | Kickoff complete · Design signed · Feature complete · QA entry · Launch readiness · Launch |
| 2–4 months                  | 6–10                    | Above + Beta · Security review · Legal sign-off                                            |
| 6+ months                   | 8–12                    | Add phase gates per major release train; avoid >12 unless regulated phases require it      |

**Bad milestone examples (reject or rewrite)**

- "Engineering 50% complete" → use "Feature complete: all Epics in scope merged to release branch"
- "Weekly sprint end" → use sprint hygiene in JIRA, not program milestones

**Good milestone examples**

- "Production infra approved for region X (ticket INFRA-#### closed)"
- "Accessibility audit complete — no open P1 findings"

---

## RACI template (program decisions)

Use for **program-level** decisions only. Expand in wiki if needed.

| Activity / deliverable         | Sponsor | Product | Engineering | TPM | Legal/Sec (if applicable) |
| ------------------------------ | ------- | ------- | ----------- | --- | ------------------------- |
| Program plan baseline approval | A       | C       | C           | R   | I                         |
| Scope change (material)        | A       | R       | C           | R   | C                         |
| Committed date change          | A       | C       | R           | R   | I                         |
| Launch go / no-go              | A       | R       | R           | R   | C                         |
| RAID executive escalation      | A       | I       | I           | R   | I                         |

Legend: **R** Responsible, **A** Accountable, **C** Consulted, **I** Informed — adjust to org norms.

---

## Critical path identification

1. List milestones with **Depends on** filled.
2. From **launch or fixed commitment**, walk backward through dependencies.
3. Any milestone that appears on **every** path to launch is critical path (mark **Y**).
4. If parallel work dominates, mark the **longest** dependency chain as critical path and note parallel tracks in §5 narrative.

---

## Dependency types (register)

| Type       | Description                          | Typical external owner                 |
| ---------- | ------------------------------------ | -------------------------------------- |
| Internal   | Another engineering team or platform | That team's EM or TPM                  |
| Vendor     | Third-party SaaS, API, or contractor | Vendor PM or internal procurement lead |
| Infra      | Cloud, networking, capacity          | Infra/SRE lead                         |
| Compliance | Legal, security, privacy sign-off    | Named counsel or security partner      |
| Data       | Schema, migration, warehouse         | Data engineering lead                  |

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
- [ ] If a Product Brief exists: §3 Scope does not contradict Brief out-of-scope; Brief is linked in §9 Tooling; all Brief Section 6 customer stages have backing internal M-IDs

---

## Common failure modes (extended)

| Failure mode                              | Signs                                                                            | Corrective action                                                                                                                       |
| ----------------------------------------- | -------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| **Plan as wishful fiction**               | Dates evenly spaced with no dependency basis                                     | Build dependency register first; derive dates second                                                                                    |
| **Hidden single points of failure**       | One person's name on >6 milestones                                               | Redistribute accountability; flag capacity risk in RAID                                                                                 |
| **Scope paragraph only**                  | No explicit out of scope                                                         | Run facilitated scope session; document exclusions                                                                                      |
| **Tooling section generic**               | "We use JIRA"                                                                    | Initiative key, board links, RAID doc link required or TBD with owner                                                                   |
| **No revision discipline**                | v1.0 plan outdated mid-program                                                   | Bump version on baseline change; note changes in §12                                                                                    |
| **Plan scope contradicts Product Brief**  | §3 includes items the Brief marks out-of-scope, or omits Brief in-scope features | Reconcile with PM before baseline; the Brief's scope perimeter is authoritative — do not override without a signed scope change         |
| **Launch milestones = Brief stages only** | §6 milestone list is a copy-paste of Brief Section 6 with no internal gates      | Apply launch stage layering: add feature complete, QA entry, security review, and launch readiness M-IDs for each customer-facing stage |

---

## Related files

- Process reference: `../process-reference.md`
- Program plan schema (including §6a Monday CSV): `program_plan_schema.md`
- Status reporting: `../../tpm-status-report/process-reference.md`
- RAID: `../../tpm-raid-log/process-reference.md`
- Product Brief skill (upstream): [`product-brief-workiva/SKILL.md`](https://github.com/Workiva/wk-product-skills/blob/master/product-brief-workiva/SKILL.md) in [Workiva/wk-product-skills](https://github.com/Workiva/wk-product-skills) — see **Finding the skill** at the top of this file if the path changes
