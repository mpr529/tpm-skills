---
name: tpm-program-plan
description: >-
  Triggers: "draft a program plan", "build a program plan", "program kickoff plan", "program
  plan from product brief", "critical path for this program", "Monday milestones CSV",
  "/tpm-program-plan". Builds or refines a program plan: milestones, RACI, dependencies, JIRA
  Initiative/Epic mapping, Monday.com CSV import. Not for: a standalone walk or audit of an
  existing Jira Initiative hierarchy, or a portfolio scan for orphan epics, without plan work.
version: 1.5.2
updated: 2026-11-24
metadata:
  author: TPM Skills Repository <tech-pmo@workiva.com>
  tags: [tpm, program-management, planning, jira, monday, saas, discovery]
  version: "1.5.2"
  updated: "2026-11-24"
---

# Build a Program Plan

## Purpose

- Build or refine a program plan for a SaaS delivery organization whose programs use **JIRA** (Initiative + linked Epics) and **Monday.com**: milestones, RACI, dependencies, JIRA mapping, and a Monday.com milestone import.
- Detect the task (see Task detection) and produce outputs ready for wiki, sign-off, or tooling setup.

## Task detection

| If the user wants to… | Execute |
| --- | --- |
| Create a program plan from a charter or brief | → Task 1: Draft full program plan |
| Create a program plan **from a Workiva Product Brief** | → Task 1 (Brief mode): extract scope, outcomes, workstreams, launch stages from the Brief |
| Refine milestones, critical path, or dependencies | → Task 2: Milestones and dependency narrative |
| Clarify who approves scope, dates, or launch | → Task 3: RACI and governance |
| Turn an approved plan into JIRA + Monday.com structure | → Task 4: Operationalize tooling |
| Validate a draft before sign-off | → Task 5: Plan completeness review |
| Seed RAID from planning content | → Task 6: RAID seed extraction |
| Export milestones for Monday.com (CSV, column map) | → Task 7: Monday.com milestone import |

## Reference material

- [`references/program_plan_schema.md`](references/program_plan_schema.md): the program plan schema, with the one definition of the **§6a** Monday column mapping, CSV header, and CSV rules. Load it before Tasks 1, 2, 4, 5, and 7.
- [`references/program_plan_references.md`](references/program_plan_references.md): the Product Brief mapping, launch stage layering, milestone granularity rules, the JIRA `Contents` link model and link-verification steps, Monday.com import workflow, RACI template, critical path steps, and dependency types. Load it for Epic quality bar detail, critical path rules, the import workflow, or tooling mapping depth.
- Process reference (prompt templates, failure modes): [`process-reference.md`](references/process-reference.md)

## Prerequisites

- A brief, charter, or problem statement, plus the program name, target completion or launch window, known teams, known constraints, and the existing Initiative key if any (each task lists its own inputs).
- Optional: the Atlassian MCP server, for Jira reads (an existing Initiative's linked Capabilities and Features) and any Jira write approved under **Write gate**. It uses the tools named in `references/program_plan_references.md` § JIRA mapping (Claude Code: `mcp__atlassian__<tool>`, e.g. `mcp__atlassian__jira_get_issue_links`; Cursor: the same tool name on the Atlassian MCP server).

## Key definitions

- **Milestone** — Binary, dated checkpoint with pass/fail success criteria — never a percentage.
- **Workstream** — Coherent delivery line; usually maps 1:1 to a proposed Epic.
- **Critical path** — Milestone chain where any slip threatens the committed end date.

## Examples

**Example 1: Plan from a brief**

- Request: "Draft a program plan from this product brief."
- Result: Extracts scope, outcomes, workstreams and launch stages, then drafts milestones, dependencies, RACI and JIRA mapping, and lists assumptions and open questions for sign-off.

**Example 2: Monday import**

- Request: "Export the milestones as a Monday CSV."
- Result: Runs Task 7 and outputs the milestone CSV with its column map.

## Quality rules

1. **Binary milestones only** — each success criterion is objectively pass/fail.
2. **Named owners** — individuals for milestones, workstreams, and Accountable in RACI (`[TBD]` only with a role, not "the team"); every workstream also has a proposed Epic.
3. **Explicit out of scope** — minimum three bullets or a justified "full surface" statement.
4. **Critical path flagged** — Y/N on every milestone; narrative explains the longest chain, or states in one sentence why no milestone is on the critical path.
5. **Two-sided dependencies** — program contact and external owner or team on every dependency row.
6. **Tooling truth** — Initiative key and Monday.com link populated, or **TBD** with **owner + target date**. When a key exists, the plan documents the JIRA hierarchy (L1 Initiative → L2 Capability Epics → L3 Feature Epics via `Contents` links), proposed for a new Initiative or mapped onto the existing one.
7. **RAID handoff** — assumptions and planning risks from the plan must be importable as RAID entries (Task 6).
8. **Monday-ready milestones** — §6 uses unique **M-IDs** (`M01`…), every **Depends on** resolves to an M-ID in §6, and the plan includes the **§6a** column mapping and CSV (one data row per milestone) from `references/program_plan_schema.md` when the user needs Monday.com import.
9. **Product Brief respected** — when a Product Brief was the input: §3 does not contradict the Brief's out-of-scope list, the Brief is linked in §9, and every Brief Section 6 customer-facing stage has backing internal M-IDs (launch stage layering in `references/program_plan_references.md`).

## Write gate

Writes to **Jira** only on request. This skill documents the Jira hierarchy and does not create or link issues. If the user asks for them, show a dry run (each issue, link direction, and parent-child pair) and create nothing until they approve it. Task 1 step 8, Task 4 step 1, and `references/program_plan_references.md` § Creating links follow this gate. Tools: **Prerequisites**.

## Instructions

1. Match the request to a task using Task detection.
2. Run that task section below.

## Task 1: Draft Full Program Plan

**Trigger:** User has a brief, charter, or problem statement and needs the full schema.

**Required inputs:** the program name, window, brief or charter, teams, constraints and Initiative key listed under Prerequisites.

**Optional input — Workiva Product Brief:** If the user supplies a Brief excerpt, link, or summary, activate **Brief mode** (below). A Brief at `In Development` status or with signed approvals beats an unstructured charter.

**Instructions:**

1. Load `references/program_plan_schema.md` and produce every section it defines (§1 Document control through §11 Planning assumptions & risks; §12 is optional for v1.0).
2. Build the **workstreams & Epic mapping** table — every in-scope line of delivery appears once unless split with documented rationale.
3. Build the **§6 milestone plan** table with the columns and rules in the schema; 6–12 milestones unless user specifies shorter.
4. Output **§6a**: the Monday **column mapping** table and the **CSV**, both exactly as defined in schema §6a.
5. Build the **dependency register** with the types in `references/program_plan_references.md`.
6. Include **planning assumptions & risks** suitable for RAID seeding.
7. Output as structured **markdown** with clear `##` headings matching the schema section names.
8. **Proposed JIRA hierarchy:** After presenting the workstreams & Epic mapping table, recommend the Workiva PMO three-level structure and document it in the plan:
   - **L1** — one Initiative in `TPMO`; **L2** — one Capability Epic per major workstream; **L3** — Feature Epics under each Capability. Each parent is linked to its children with a `Contents` link ("is made up of"). The link model and the read-back check are in `references/program_plan_references.md` § JIRA mapping, and creating or linking any issue follows **Write gate**.
   - If **no Initiative key** was provided, document the proposed L1 → L2 → L3 structure as the structure to create.
   - If an **Initiative key exists**, document how each workstream maps onto the Initiative's existing Capabilities and Features, and name any workstream with no matching Epic, before baselining the plan.

**Brief mode:** take the inputs from the Product Brief → Program Plan mapping table in `references/program_plan_references.md` instead of authoring them: the Brief's Goal is §2 Mission (never a second north star), its out-of-scope items are §3 (never contradict them), and §6 maps each customer-facing stage (EAP, Beta, LA, GA) to M-IDs plus the internal delivery gates (launch layering rules in the same file). §11 surfaces any Brief AI Use & Quality or observability flags as planning risks, and §9 links the Brief as the source of truth for product intent.

## Task 2: Milestones and Dependency Narrative

**Trigger:** User has draft scope or workstreams but milestones are wrong granularity.

**Required inputs:** Workstreams, scope, known dates or ordering constraints; program target date if any.

**Instructions:**

1. Output the **§6 milestone plan** table per `references/program_plan_schema.md` (M-IDs; **Depends on** as M-IDs).
2. Output the **CSV** block for Monday.com import per schema §6a.
3. Write **8–12 sentences** describing the **critical path** from kickoff to launch.
4. Output a **dependency handoffs** bullet list: `From-team → To-team: artifact, need-by`.
5. If milestones exceed 12 or are weekly noise, **merge** and explain consolidations in a short preamble.

## Task 3: RACI and Governance

**Trigger:** User needs decision rights or stakeholder clarity.

**Required inputs:** Program summary; list of involved functions (TPM, Product, Eng, Design, Legal, Security, Support, etc.).

**Instructions:**

1. Produce a **stakeholder map** table: Role, Name (or TBD), Interest.
2. Produce a **RACI** for: program plan approval; material scope change; committed date change; launch go/no-go; executive RAID escalation. Use **named individuals** for Accountable where provided; otherwise role + `[TBD Name]`.
3. Write **three sentences** on decision rights: what TPM decides vs. sponsor vs. steerco.

## Task 4: Operationalize Tooling

**Trigger:** Plan is approved or stable; user needs JIRA and Monday.com setup guidance.

**Required inputs:** Excerpt of workstreams, milestones, stakeholders; Initiative key if it exists.

**Instructions:**

1. **JIRA:** Proposed Initiative summary paragraph. Structure Epics with the three-level model from Task 1 step 8 (creating or linking any issue follows **Write gate**). Produce the **Epics table** (Epic title, PMO level L2/L3, one-sentence description, workstream, proposed owner, parent key) as the hierarchy record: proposed for a new Initiative, or using the existing keys as parent keys.
2. **Monday.com:** Proposed **group** names (include **Program milestones** for gate-level items); 3–5 **example items** per non-milestone group with owners; say which work is **JIRA-authoritative** vs. **Monday-only**.
3. **Milestones:** If milestone data exists, output the **§6a** column mapping and **CSV** per `references/program_plan_schema.md` for the **Program milestones** group.
4. Flag any **mismatch** between plan workstreams and Epic list and resolve in favor of the plan unless user says otherwise.

## Task 5: Plan Completeness Review

**Trigger:** User wants a pre-sign-off quality pass.

**Required inputs:** Full draft program plan.

**Instructions:**

1. Load `references/program_plan_schema.md`. Evaluate against every **Quality Rule** above and check that every required schema section is present — output pass/fail with evidence per rule.
2. Produce **gaps** prioritized P1 / P2 / P3.
3. Provide **five concrete edits** (table rows, bullets, or sentences) to strengthen the plan.

## Task 6: RAID Seed Extraction

**Trigger:** Baseline approved or planning complete; populate RAID.

**Required inputs:** Program plan (especially scope, dependencies, assumptions, decisions).

**Instructions:**

1. Output **Assumptions** table: Title, Owner, Validation method, Validation date (optional A-* IDs).
2. Output **Risks** table: Title, Description, Category, Probability, Impact, Owner, Mitigation, Target date (optional R-*).
3. Output **Decisions** table for decisions already stated in the plan: Title, Context, Options, Rationale, Made by (optional D-*).
4. **Do not invent** — only derive from plan content. If none, state that explicitly.

## Task 7: Monday.com Milestone Import

**Trigger:** User wants a Monday.com **CSV**, column setup, or import instructions only.

**Required inputs:** Milestone table or list (from plan or draft); optional board/group name.

**Instructions:**

1. Assign or validate **M-IDs** (`M01`… in schedule order); ensure **Depends on** references only valid M-IDs.
2. Output the **Monday column mapping** table from `references/program_plan_schema.md` §6a.
3. Output the **CSV** with the header row and rules in schema §6a.
4. Add **5–7 numbered steps** for import, summarized from the reference file.

## Troubleshooting

- **The request is unclear:** ask **"Are you drafting a plan, refining milestones, exporting Monday CSV, aligning JIRA/Monday.com, reviewing for sign-off, or extracting RAID items?"**
- **The Atlassian MCP server is missing:** build the plan from what the user provides, ask them to paste the Initiative's linked Epics when an Initiative key exists, create no Jira issues or links, and say in the output that Jira was not read.

## Limitations

- It documents the Jira hierarchy and creates no issues or links unless the user asks and approves a dry run (**Write gate**).
- Milestones are binary and dated; a milestone plan has 6–12 entries unless the user asks for fewer.
- Status reporting belongs to `tpm-status-report` and RAID upkeep to `tpm-raid-log`.

## Related skills

- **`tpm-status-report`** — consumes milestones and tooling links produced by this skill; see [`../tpm-status-report/SKILL.md`](../tpm-status-report/SKILL.md)
- **`tpm-raid-log`** — receives assumptions, risks, and decisions seeded in Task 6; see [`../tpm-raid-log/SKILL.md`](../tpm-raid-log/SKILL.md)
- **`tpm-consensus`** — poll parallel analyses on milestone ordering or scope trade-offs before baselining; see [`../tpm-consensus/SKILL.md`](../tpm-consensus/SKILL.md)
- **`tpm-debate`** — debate contested scope, ordering, or dependency decisions before baselining; see [`../tpm-debate/SKILL.md`](../tpm-debate/SKILL.md)
- **`product-brief-workiva`** ([Workiva/wk-product-skills](https://github.com/Workiva/wk-product-skills/blob/master/product-brief-workiva/SKILL.md)) — Product Brief skill; preferred upstream input when a Brief exists at `In Development` status or with signed approvals; triggers `wk-product-brief`. If that URL breaks, find folder **`product-brief-workiva`** in the **wk-product-skills** repo.
