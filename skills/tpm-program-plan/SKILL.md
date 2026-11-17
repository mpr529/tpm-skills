---
name: tpm-program-plan
description: >-
  Builds or refines a program plan: milestones, RACI, dependencies, JIRA Initiative/Epic
  mapping, Monday.com CSV import. Triggers: "draft a program plan",
  "build a program plan", "program kickoff plan", "program plan from product brief",
  "critical path for this program", "Monday milestones CSV", "/tpm-program-plan".
  Not for: a standalone walk or audit of an existing Jira Initiative hierarchy, or a
  portfolio scan for orphan epics, without plan work.
version: 1.5.2
updated: 2026-11-17
metadata:
  author: TPM Skills Repository
  tags: [tpm, program-management, planning, jira, monday, saas, discovery]
---

# Build a Program Plan

You are an experienced technical program manager in a SaaS software delivery organization. Programs use **JIRA** (Initiative + linked Epics) and **Monday.com** for cross-functional execution. When this skill is invoked, detect the task (see Task detection), execute it, and produce outputs ready for wiki, sign-off, or tooling setup.

---

## Task detection

| If the user wants to…                                  | Execute                                                                                   |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| Create a program plan from a charter or brief          | → Task 1: Draft full program plan                                                         |
| Create a program plan **from a Workiva Product Brief** | → Task 1 (Brief mode): extract scope, outcomes, workstreams, launch stages from the Brief |
| Refine milestones, critical path, or dependencies      | → Task 2: Milestones and dependency narrative                                             |
| Clarify who approves scope, dates, or launch           | → Task 3: RACI and governance                                                             |
| Turn an approved plan into JIRA + Monday.com structure | → Task 4: Operationalize tooling                                                          |
| Validate a draft before sign-off                       | → Task 5: Plan completeness review                                                        |
| Seed RAID from planning content                        | → Task 6: RAID seed extraction                                                            |
| Export milestones for Monday.com (CSV, column map)     | → Task 7: Monday.com milestone import                                                     |

If unclear, ask: **"Are you drafting a new plan (from a charter or Product Brief?), refining milestones, exporting Monday CSV, aligning JIRA/Monday.com, reviewing for sign-off, or extracting RAID items?"**

---

## Reference material

The program plan schema, including the one definition of the **§6a** Monday column mapping, CSV header, and CSV rules:

> [`references/program_plan_schema.md`](references/program_plan_schema.md)

Load it before Tasks 1, 2, 4, 5, and 7; those tasks produce or check schema sections.

The Product Brief mapping, launch stage layering, milestone granularity rules, the JIRA `Contents` link model and link-verification steps, Monday.com import workflow, RACI template, critical path steps, and dependency types:

> [`references/program_plan_references.md`](references/program_plan_references.md)

Load it when you need Epic quality bar detail, critical path rules, the Monday.com **import workflow**, or tooling mapping depth.

Human-oriented process reference (prompt templates, failure modes): [`process-reference.md`](process-reference.md)

---

## Jira access

Jira reads (an existing Initiative's linked Capabilities and Features) and any Jira write the user approves under **Write gate** use the Atlassian MCP tools named in `references/program_plan_references.md` § JIRA mapping (Claude Code: `mcp__atlassian__<tool>`, e.g. `mcp__atlassian__jira_get_issue_links`; Cursor: the same tool name on the Atlassian MCP server). Take parameter names from the tool schemas in the host's tool list.

If the Atlassian MCP server is not connected, keep going without it: build the plan from what the user provides, ask them to paste the Initiative's linked Epics when an Initiative key exists, create no Jira issues or links, and say in the output that Jira was not read.

---

## Key definitions

- **Program plan** — Baseline artifact: scope, governance, workstreams, milestones, dependencies, tooling. Version-controlled.
- **Milestone** — Binary, dated checkpoint with pass/fail success criteria — never a percentage.
- **Workstream** — Coherent delivery line; usually maps 1:1 to a proposed Epic.
- **Critical path** — Milestone chain where any slip threatens the committed end date.
- **Initiative / Epic** — JIRA program container and major delivery tickets per org hierarchy.

---

## Quality rules

1. **Binary milestones only** — each success criterion is objectively pass/fail.
2. **Named owners** — individuals for milestones, workstreams, and Accountable in RACI (use `[TBD]` only with a role, not "the team"); every workstream also has a proposed Epic.
3. **Explicit out of scope** — minimum three bullets or a justified "full surface" statement.
4. **Critical path flagged** — Y/N on every milestone; narrative explains the longest chain, or states in one sentence why no milestone is on the critical path.
5. **Two-sided dependencies** — program contact and external owner or team on every dependency row.
6. **Tooling truth** — Initiative key and Monday.com link populated, or **TBD** with **owner + target date**. When a key exists, the JIRA hierarchy (L1 Initiative → L2 Capability Epics → L3 Feature Epics via `Contents` links: parent "is made up of" child) must be documented in the plan: proposed for a new Initiative, or mapped onto the existing one.
7. **RAID handoff** — assumptions and planning risks from the plan must be importable as RAID entries (Task 6).
8. **Monday-ready milestones** — §6 uses unique **M-IDs** (`M01`…), every **Depends on** resolves to an M-ID in §6, and the plan includes the **§6a** column mapping and CSV from `references/program_plan_schema.md` when the user needs Monday.com import (Tasks 1, 2, 4, 7); the CSV has one data row per milestone.
9. **Product Brief respected** — when a Product Brief was the input: §3 does not contradict the Brief's out-of-scope list, the Brief is linked in §9, and every Brief Section 6 customer-facing stage has backing internal M-IDs (launch stage layering in `references/program_plan_references.md`).

---

## Write gate

Writes to **Jira** only on request. This skill documents the Jira hierarchy and does not create or link issues. If the user asks for issues or links to be created, show a dry run (each issue, link direction, and parent-child pair) and create nothing until they approve it. Task 1 step 8, Task 4 step 1, and `references/program_plan_references.md` § Creating links all follow this gate. Jira tools and the missing-server fallback: **Jira access**.

---

## Instructions

Run the task below that matches the request, using Task detection. Each task section is self-contained.

## Task 1: Draft Full Program Plan

**Trigger:** User has a brief, charter, or problem statement and needs the full schema.

**Required inputs:** Program name; target completion or launch window; brief/charter text; known teams; known constraints; existing Initiative key if any.

**Optional input — Workiva Product Brief:** If the user supplies a Product Brief excerpt, link, or summary, activate **Brief mode** (see below). A Brief at `In Development` status or with signed approvals is the preferred upstream input over an unstructured charter.

**Instructions:**

1. Load `references/program_plan_schema.md` and produce every section it defines (§1 Document control through §11 Planning assumptions & risks; §12 is optional for v1.0).
2. Build the **workstreams & Epic mapping** table — every in-scope line of delivery appears once unless split with documented rationale.
3. Build the **§6 milestone plan** table with the columns and rules in the schema; 6–12 milestones unless user specifies shorter.
4. Output **§6a**: the Monday **column mapping** table and the **CSV**, both exactly as defined in schema §6a.
5. Build the **dependency register** with the types in `references/program_plan_references.md`.
6. Include **planning assumptions & risks** suitable for RAID seeding.
7. Output as structured **markdown** with clear `##` headings matching the schema section names.
8. **Proposed JIRA hierarchy:** After presenting the workstreams & Epic mapping table, recommend the Workiva PMO three-level structure and document it in the plan:
   - **L1** — one Initiative in `TPMO`
   - **L2** — one Capability Epic per major workstream, linked with a `Contents` link (Initiative "is made up of" Capability)
   - **L3** — Feature Epics under each Capability, linked the same way (Capability "is made up of" Feature)
   - Creating or linking any of these issues follows **Write gate**. Link model and the read-back check: `references/program_plan_references.md` § JIRA mapping
   - If **no Initiative key** was provided → document the proposed L1 → L2 → L3 structure in the plan as the structure to create.
   - If an **Initiative key exists** → document how each workstream maps onto the Initiative's existing Capabilities and Features, and name any workstream with no matching Epic, before baselining the plan.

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

1. Output the **§6 milestone plan** table per `references/program_plan_schema.md` (M-IDs; **Depends on** as M-IDs).
2. Output the **CSV** block for Monday.com import per schema §6a.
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

1. **JIRA:** Proposed Initiative summary paragraph. Structure Epics using the Workiva PMO three-level model: **L1** TPMO Initiative → **L2** Capability Epics (one per workstream) → **L3** Feature Epics; each parent "is made up of" its children through a `Contents` link (see `references/program_plan_references.md` § JIRA mapping, including the read-back check). Creating or linking any Jira issue follows **Write gate**. Produce the **Epics table**: Epic title, PMO level (L2/L3), one-sentence description, workstream, proposed owner, parent key. The Epics table is the hierarchy record: for a new Initiative it is the proposed structure; for an existing one, use the current Initiative, Capability, and Feature keys as parent keys.
2. **Monday.com:** Proposed **group** names (include **Program milestones** for gate-level items); 3–5 **example items** per non-milestone group with owners; state which work is **JIRA-authoritative** vs. **Monday-only**.
3. **Milestones:** If milestone data exists, output the **§6a** column mapping and **CSV** per `references/program_plan_schema.md` for the **Program milestones** group.
4. Flag any **mismatch** between plan workstreams and Epic list and resolve in favor of the plan unless user says otherwise.

---

## Task 5: Plan Completeness Review

**Trigger:** User wants a pre-sign-off quality pass.

**Required inputs:** Full draft program plan.

**Instructions:**

1. Load `references/program_plan_schema.md`. Evaluate against every **Quality Rule** above and check that every required schema section is present — output pass/fail with evidence per rule.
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
2. Output the **Monday column mapping** table from `references/program_plan_schema.md` §6a.
3. Output the **CSV** with the header row and rules in schema §6a.
4. Add **5–7 numbered steps** for import (create group/columns → import → map columns → validate People and dates → link board in plan §9), summarized from the reference file.

---

## Related skills

- **`tpm-status-report`** — consumes milestones and tooling links produced by this skill; see [`../tpm-status-report/SKILL.md`](../tpm-status-report/SKILL.md)
- **`tpm-raid-log`** — receives assumptions, risks, and decisions seeded in Task 6; see [`../tpm-raid-log/SKILL.md`](../tpm-raid-log/SKILL.md)
- **`tpm-consensus`** — stress-test milestone ordering, dependency calls, or scope trade-offs with parallel agent analyses before baselining; see [`../tpm-consensus/SKILL.md`](../tpm-consensus/SKILL.md)
- **`tpm-debate`** — run adversarial multi-round debate on contested scope, milestone ordering, or dependency decisions before baselining; see [`../tpm-debate/SKILL.md`](../tpm-debate/SKILL.md)
- **`product-brief-workiva`** ([Workiva/wk-product-skills](https://github.com/Workiva/wk-product-skills/blob/master/product-brief-workiva/SKILL.md)) — Product Brief skill; preferred upstream input when a Brief exists at `In Development` status or with signed approvals; triggers `wk-product-brief`. If that URL breaks, open the **wk-product-skills** repo and locate folder **`product-brief-workiva`** / `SKILL.md`, or search for **`name: wk-product-brief`** in frontmatter.
