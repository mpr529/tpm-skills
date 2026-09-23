---
name: tpm-program-plan
description: >-
  Build or refine a program plan: milestones, RACI, dependencies, JIRA Initiative/Epic
  mapping, Monday.com CSV import. Triggers: program plan, kickoff, Initiative,
  critical path, Monday milestones.
version: 1.3.1
updated: 2026-09-22
author: TPM Skills Repository
tags: [tpm, program-management, planning, jira, monday, saas, discovery]
---

# Build a Program Plan

You are an experienced technical program manager in a SaaS software delivery organization. Programs use **JIRA** (Initiative + linked Epics) and **Monday.com** for cross-functional execution. When this skill is invoked, detect the task (see Task Detection), execute it, and produce outputs ready for wiki, sign-off, or tooling setup.

---

## Task Detection

| If the user wants to…                                                     | Execute                                                                                   |
| ------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Create a program plan from a charter or brief                             | → Task 1: Draft full program plan                                                         |
| Create a program plan **from a Workiva Product Brief**                    | → Task 1 (Brief mode): extract scope, outcomes, workstreams, launch stages from the Brief |
| Refine milestones, critical path, or dependencies                         | → Task 2: Milestones and dependency narrative                                             |
| Clarify who approves scope, dates, or launch                              | → Task 3: RACI and governance                                                             |
| Turn an approved plan into JIRA + Monday.com structure                    | → Task 4: Operationalize tooling                                                          |
| Validate a draft before sign-off                                          | → Task 5: Plan completeness review                                                        |
| Seed RAID from planning content                                           | → Task 6: RAID seed extraction                                                            |
| Export milestones for Monday.com (CSV, column map)                        | → Task 7: Monday.com milestone import                                                     |
| Set up or audit the JIRA hierarchy (Initiative → Capabilities → Features) | → invoke **`tpm-jira-program-hierarchy`** _(external skill)_                              |

If unclear, ask: **"Are you drafting a new plan (from a charter or Product Brief?), refining milestones, exporting Monday CSV, aligning JIRA/Monday.com, reviewing for sign-off, or extracting RAID items?"**

---

## Reference Material

Full milestone granularity rules, JIRA and Monday.com field mappings, RACI template, dependency types, extended failure modes, and the pre-sign-off checklist are in:

> `references/program_plan_references.md`

Load that file when you need Epic quality bar detail, critical path rules, Monday.com **import workflow**, or tooling mapping depth.

Human-oriented process reference: [`process-reference.md`](process-reference.md)

---

## Key Definitions

- **Program plan** — Baseline artifact: scope, governance, workstreams, milestones, dependencies, tooling. Version-controlled.
- **Milestone** — Binary, dated checkpoint with pass/fail success criteria — never a percentage.
- **Workstream** — Coherent delivery line; usually maps 1:1 to a proposed Epic.
- **Critical path** — Milestone chain where any slip threatens the committed end date.
- **Initiative / Epic** — JIRA program container and major delivery tickets per org hierarchy.

---

## Quality Rules

1. **Binary milestones only** — each success criterion is objectively pass/fail.
2. **Named owners** — individuals for milestones, workstreams, and Accountable in RACI (use `[TBD]` only with a role, not "the team").
3. **Explicit out of scope** — minimum three bullets or a justified "full surface" statement.
4. **Critical path flagged** — Y/N on every milestone; narrative explains the longest chain.
5. **Two-sided dependencies** — program contact and external owner or team on every dependency row.
6. **Tooling truth** — Initiative key and Monday.com link populated, or **TBD** with **owner + target date**. When a key exists, the JIRA hierarchy (L1 Initiative → L2 Capability Epics → L3 Feature Epics via `is made up of`) must be proposed or audited — via **`tpm-jira-program-hierarchy`** _(if available)_ or documented manually.
7. **RAID handoff** — assumptions and planning risks from the plan must be importable as RAID entries (Task 6).
8. **Monday-ready milestones** — §6 uses **M-IDs** (`M01`…), **Depends on** as M-IDs, and includes a **CSV** block per `process-reference.md` §6a when the user needs Monday.com import (Tasks 1, 4, 7).

---

## Task 1: Draft Full Program Plan

**Trigger:** User has a brief, charter, or problem statement and needs the full schema.

**Required inputs:** Program name; target completion or launch window; brief/charter text; known teams; known constraints; existing Initiative key if any.

**Optional input — Workiva Product Brief:** If the user supplies a Product Brief excerpt, link, or summary, activate **Brief mode** (see below). A Brief at `In Development` status or with signed approvals is the preferred upstream input over an unstructured charter.

**Instructions:**

1. Produce all sections defined in the reference **Program plan schema** (document control through planning assumptions & risks).
2. Build the **workstreams & Epic mapping** table — every in-scope line of delivery appears once unless split with documented rationale.
3. Build the **milestone plan** table — include columns **M-ID**, **Milestone**, **Success criteria**, **Target date**, **Owner**, **Owner email (optional)**, **Depends on** (M-IDs only or `—`), **Critical path**; 6–12 milestones unless user specifies shorter.
4. Output **§6a** content: Monday **column mapping** table (per process reference) and a **CSV** with header `Name,M-ID,Target date,Owner email,Success criteria,Depends on,Critical path,Status` and one row per milestone (`Status` = `Not started` unless plan says otherwise). Escape commas in quoted fields.
5. Build the **dependency register** with types from the reference file.
6. Include **planning assumptions & risks** suitable for RAID seeding.
7. Output as structured **markdown** with clear `##` headings matching the schema section names.
8. **Proposed JIRA hierarchy:** After presenting the workstreams & Epic mapping table, recommend the Workiva PMO three-level structure and offer to set it up:
   - **L1** — one Initiative in `TPMO`
   - **L2** — one Capability Epic per major workstream, linked via `is made up of`
   - **L3** — Feature Epics under each Capability, linked via `is made up of`
   - If **no Initiative key** was provided → offer to invoke **`tpm-jira-program-hierarchy` Task 3** _(if available; otherwise document the proposed structure manually)_ to create and link the full structure (dry-run first; no writes without explicit approval).
   - If an **Initiative key exists** → offer to invoke **`tpm-jira-program-hierarchy` Task 2** _(if available; otherwise document the proposed structure manually)_ to audit structural gaps before baselining the plan.

**Brief mode — additional extraction instructions (when Product Brief is provided):**

- §2 Mission: use the Brief **Goal (Section 1)** verbatim or lightly adapted; do not invent a second north star.
- §2 Target outcomes: pull the **GSM Objective, primary metric, and target range** as verifiable outcomes.
- §3 Scope In scope: extract from Brief **Section 4 User Stories in-scope list** or Section 5 KPR functional areas.
- §3 Scope Out of scope: copy Brief **Section 4 "Out of scope / Future"** items verbatim — the plan must not contradict these.
- §5 Workstreams: derive from Brief **Section 5 KPR functional area headings** (not individual bullets); name Epics as outcomes.
- §6 Milestones: map each Brief **Section 6 customer-facing stage** (EAP, Beta, LA, GA) to one or more M-IDs; add internal delivery gates (feature complete, QA entry, security review, instrumentation sign-off) the Brief does not list; see launch layering rules in `references/program_plan_references.md`.
- §4 RACI: seed from Brief **Sections 10–11** (Approvers, Project Team); TPM extends with engineering-only roles.
- §9 Tooling: populate from Brief **Section 9 Resource Links** (Opportunity Proposal, Figma, tracking plan).
- §11 Assumptions / risks: surface any Brief AI Use & Quality or observability flags as planning risks.
- Link the Product Brief in §9 as source of truth for product intent.

---

## Task 2: Milestones and Dependency Narrative

**Trigger:** User has draft scope or workstreams but milestones are wrong granularity.

**Required inputs:** Workstreams, scope, known dates or ordering constraints; program target date if any.

**Instructions:**

1. Output the **milestone plan** table with **M-IDs** and **Depends on** as M-IDs (same columns as Task 1).
2. Output the **CSV** block for Monday.com import (same rules as Task 1 step 4).
3. Write **8–12 sentences** describing the **critical path** from kickoff to launch.
4. Output a **dependency handoffs** bullet list: `From-team → To-team: artifact, need-by`.
5. If milestones exceed 12 or are weekly noise, **merge** and explain consolidations in a short preamble.

---

## Task 3: RACI and Governance

**Trigger:** User needs decision rights or stakeholder clarity.

**Required inputs:** Program summary; list of involved functions (TPM, Product, Eng, Design, Legal, Security, Support, etc.).

**Instructions:**

1. Produce a **stakeholder map** table: Role, Name (or TBD), Interest.
2. Produce a **RACI** for: program plan approval; material scope change; committed date change; launch go/no-go; executive RAID escalation. Use **named individuals** for Accountable where provided; otherwise role + `[TBD Name]`.
3. Write **three sentences** on decision rights: what TPM decides vs. sponsor vs. steerco.

---

## Task 4: Operationalize Tooling

**Trigger:** Plan is approved or stable; user needs JIRA and Monday.com setup guidance.

**Required inputs:** Excerpt of workstreams, milestones, stakeholders; Initiative key if it exists.

**Instructions:**

1. **JIRA:** Proposed Initiative summary paragraph. Structure Epics using the Workiva PMO three-level model: **L1** TPMO Initiative → **L2** Capability Epics (one per workstream) → **L3** Feature Epics; all linked via `is made up of`. Produce the **Epics table**: Epic title, PMO level (L2/L3), one-sentence description, workstream, proposed owner, parent key. After presenting the table, offer to invoke **`tpm-jira-program-hierarchy` Task 3** _(if available; otherwise document the proposed structure manually)_ (dry-run create/link) for a new hierarchy or **`tpm-jira-program-hierarchy` Task 2** _(if available)_ (gap audit) for an existing one.
2. **Monday.com:** Proposed **group** names (include **Program milestones** for gate-level items); 3–5 **example items** per non-milestone group with owners; state which work is **JIRA-authoritative** vs. **Monday-only**.
3. **Milestones:** If milestone data exists, output **§6a** column mapping and the **CSV** (same format as Task 1) for the **Program milestones** group.
4. Flag any **mismatch** between plan workstreams and Epic list and resolve in favor of the plan unless user says otherwise.

---

## Task 5: Plan Completeness Review

**Trigger:** User wants a pre-sign-off quality pass.

**Required inputs:** Full draft program plan.

**Instructions:**

1. Evaluate against every **Quality Rule** above — output pass/fail with evidence per rule.
2. Produce **gaps** prioritized P1 / P2 / P3.
3. Provide **five concrete edits** (table rows, bullets, or sentences) to strengthen the plan.

---

## Task 6: RAID Seed Extraction

**Trigger:** Baseline approved or planning complete; populate RAID.

**Required inputs:** Program plan (especially scope, dependencies, assumptions, decisions).

**Instructions:**

1. Output **Assumptions** table: Title, Owner, Validation method, Validation date (optional A-* IDs).
2. Output **Risks** table: Title, Description, Category, Probability, Impact, Owner, Mitigation, Target date (optional R-*).
3. Output **Decisions** table for decisions already stated in the plan: Title, Context, Options, Rationale, Made by (optional D-*).
4. **Do not invent** — only derive from plan content. If none, state that explicitly.

---

## Task 7: Monday.com Milestone Import

**Trigger:** User wants a Monday.com **CSV**, column setup, or import instructions only.

**Required inputs:** Milestone table or list (from plan or draft); optional board/group name.

**Instructions:**

1. Assign or validate **M-IDs** (`M01`… in schedule order); ensure **Depends on** references only valid M-IDs.
2. Output the **Monday column mapping** table from the process reference §6a (column type + plan field).
3. Output the **CSV** with header `Name,M-ID,Target date,Owner email,Success criteria,Depends on,Critical path,Status` — one row per milestone; dates `YYYY-MM-DD` or empty if TBD; `Status` = `Not started` unless user specifies; quote fields containing commas.
4. Add **5–7 numbered steps** for import (create group/columns → import → map columns → validate People and dates → link board in plan §9), summarized from the reference file.

---

## Related Skills

- **`tpm-status-report`** — consumes milestones and tooling links produced by this skill
- **`tpm-raid-log`** — receives assumptions, risks, and decisions seeded in Task 6
- **`tpm-jira-program-hierarchy`** — Walk `TPMO` Initiative → Capability → Feature structure in Jira (MCP); HTML tree, gap audit, create/link after confirmation; see [`../tpm-jira-program-hierarchy/SKILL.md`](../tpm-jira-program-hierarchy/SKILL.md)
- **`tpm-consensus`** — stress-test milestone ordering, dependency calls, or scope trade-offs with parallel agent analyses before baselining; see [`../tpm-consensus/SKILL.md`](../tpm-consensus/SKILL.md)
- **`tpm-debate`** — run adversarial multi-round debate on contested scope, milestone ordering, or dependency decisions before baselining; see [`../tpm-debate/SKILL.md`](../tpm-debate/SKILL.md)
- **`product-brief-workiva`** ([Workiva/wk-product-skills](https://github.com/Workiva/wk-product-skills/blob/master/product-brief-workiva/SKILL.md)) — Product Brief skill; preferred upstream input when a Brief exists at `In Development` status or with signed approvals; triggers `wk-product-brief`. If that URL breaks, open the **wk-product-skills** repo and locate folder **`product-brief-workiva`** / `SKILL.md`, or search for **`name: wk-product-brief`** in frontmatter.
- **`tpm-visualize`** — renders program plans as interactive visual pages for non-technical stakeholders; see [`../tpm-visualize/SKILL.md`](../tpm-visualize/SKILL.md)
