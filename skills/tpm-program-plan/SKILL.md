---
name: tpm-program-plan
description: >-
  Triggers: "draft a program plan", "/tpm-program-plan". Builds a program plan with milestones and
  RACI. Not for: Jira audits (tpm-jira-hierarchy-scan).
metadata:
  author: TPM Skills Repository <tech-pmo@workiva.com>
  tags: [tpm, program-management, planning, jira, monday, saas, discovery]
  version: "1.6.2"
  updated: "2026-12-09"
---

# Build a Program Plan

## Purpose

- Build or refine a program plan for a SaaS organization on **JIRA** (Initiative + linked Epics) and **Monday.com**: milestones, RACI, dependencies, JIRA mapping, and a Monday.com milestone import, ready for wiki, sign-off, or tooling setup.

## Task detection

| If the user wants to… | Execute |
| --- | --- |
| Create a program plan from a charter or brief | → Task 1: Draft full program plan |
| Create a program plan **from a Workiva Product Brief** | → Task 1 (Brief mode) |
| Refine milestones, critical path, or dependencies | → Task 2: Milestones and dependency narrative |
| Clarify who approves scope, dates, or launch | → Task 3: RACI and governance |
| Turn an approved plan into JIRA + Monday.com structure | → Task 4: Operationalize tooling |
| Validate a draft before sign-off | → Task 5: Plan completeness review |
| Seed RAID from planning content | → Task 6: RAID seed extraction |
| Export milestones for Monday.com (CSV, column map) | → Task 7: Monday.com milestone import |

It also answers requests such as "program kickoff plan", "program plan from product brief", "critical path for this program", "Monday milestones CSV".

## Reference material

- [`references/task_steps.md`](references/task_steps.md): full steps, triggers and inputs of every task, Brief mode included. Read the task's section before running it.
- [`references/program_plan_schema.md`](references/program_plan_schema.md): the plan schema, with the one definition of the **§6a** Monday column mapping, CSV header, and CSV rules. Load it before Tasks 1, 2, 4, 5, and 7.
- [`references/plan_checks.md`](references/plan_checks.md): the milestone check, the Brief and RAID seed check briefs, and the Epic reader brief. Read it before a task's first check.
- [`references/program_plan_references.md`](references/program_plan_references.md): Brief mapping, launch stage layering, granularity, the JIRA `Contents` link model, the import workflow, RACI template, critical path, dependency types.
- Process reference (prompt templates, failure modes): [`process-reference.md`](references/process-reference.md)

## Prerequisites

- A brief, charter, or problem statement; the program name, launch window, teams, constraints, and the Initiative key if any.
- Optional: the Atlassian MCP server, for Jira reads (an existing Initiative's linked Capabilities and Features) and any Jira write approved under **Write gate**. Tools: `references/program_plan_references.md` § JIRA mapping (Claude Code: `mcp__atlassian__<tool>`; Cursor: the same name on the Atlassian MCP server).
- Node 26 or newer for `scripts/check_milestones.ts`. Sub-agents (Claude Code: the Agent tool; Cursor: the Task tool) run the fresh-context checks; without them, use the fallback in `references/plan_checks.md`.

## Key definitions

- **Milestone** — binary, dated checkpoint with pass/fail criteria, never a percentage. **Workstream** — coherent delivery line, usually one proposed Epic. **Critical path** — the milestone chain where any slip threatens the end date.

## Examples

**Example 1: Plan from a brief**

- Request: "Draft a program plan from this product brief."
- Result: Drafts the full plan from the Brief, checks the milestones and Brief consistency, and lists assumptions and open questions for sign-off.

**Example 2: Monday import**

- Request: "Export the milestones as a Monday CSV."
- Result: Runs Task 7, checks the table and CSV with `check_milestones.ts`, and outputs the CSV with its column map.

## Quality rules

1. **Binary milestones only** — each success criterion is objectively pass/fail.
2. **Named owners** — individuals for milestones, workstreams, and Accountable in RACI (`[TBD]` only with a role, not "the team"); every workstream also has a proposed Epic.
3. **Explicit out of scope** — minimum three bullets or a justified "full surface" statement.
4. **Critical path flagged** — Y/N on every milestone; narrative explains the longest chain, or states in one sentence why no milestone is on the critical path.
5. **Two-sided dependencies** — program contact and external owner or team on every dependency row.
6. **Tooling truth** — Initiative key and Monday.com link populated, or **TBD** with **owner + target date**. When a key exists, the plan documents the JIRA hierarchy (L1 Initiative → L2 Capability Epics → L3 Feature Epics via `Contents` links), proposed for a new Initiative or mapped onto the existing one.
7. **RAID handoff** — assumptions and planning risks from the plan must be importable as RAID entries (Task 6), and every seed comes from the plan.
8. **Monday-ready milestones** — §6 uses unique **M-IDs** (`M01`…), every **Depends on** resolves to an M-ID in §6, and the plan includes the **§6a** column mapping and CSV (one data row per milestone) from `references/program_plan_schema.md` when the user needs Monday.com import. `scripts/check_milestones.ts` exits `0` on them before they are shown.
9. **Product Brief respected** — when a Product Brief was the input: §3 does not contradict the Brief's out-of-scope list, the Brief is linked in §9, and every Brief Section 6 customer-facing stage has backing internal M-IDs (launch stage layering in `references/program_plan_references.md`).

## Write gate

Writes to **Jira** only on request. This skill documents the Jira hierarchy and does not create or link issues. If the user asks for them, show a dry run (each issue, link direction, and parent-child pair) and create nothing until they approve it. The Task 1 hierarchy step, Task 4 step 1, and `references/program_plan_references.md` § Creating links follow this gate. Tools: **Prerequisites**. Sub-agents only read: never give the Epic reader a tool that creates, links or edits an issue.

## Instructions

1. Match the request to a task using Task detection.
2. Read that task's section in `references/task_steps.md`, then run the steps below.

## Task 1: Draft Full Program Plan

1. Load `references/program_plan_schema.md`; produce §1–§11 (§12 optional) under matching `##` headings, with 6–12 milestones in §6 and §6a exactly as defined. **Brief mode:** take §2, §3, §6, §9 and §11 from the Brief (`references/task_steps.md` § Brief mode).
2. Run `scripts/check_milestones.ts` (`references/plan_checks.md` § Milestone check); fix and re-run until it exits `0`.
3. Add the dependency register, the assumptions & risks for RAID, and the proposed L1 → L2 → L3 JIRA hierarchy. With an Initiative key, the read-only Epic reader sub-agent returns the existing Epics as a table; map each workstream onto it and name any with no Epic.
4. **Brief mode:** before showing the plan, a fresh-context sub-agent runs the Brief check (rule 9).

## Task 2: Milestones and Dependency Narrative

1. Output the §6 table and §6a CSV, checked with `scripts/check_milestones.ts` until it exits `0`; then 8–12 critical-path sentences and a `From-team → To-team: artifact, need-by` list. Merge past 12 milestones and explain.

## Task 3: RACI and Governance

1. Produce the stakeholder map, the RACI for the five program decisions, and three sentences on decision rights.

## Task 4: Operationalize Tooling

1. Produce the Initiative summary, the Epics table (Epic reader for an existing key; any create or link follows **Write gate**), Monday.com groups and items, and the **Program milestones** CSV checked with `scripts/check_milestones.ts`. Resolve any plan/Epic mismatch in favor of the plan unless the user says otherwise.

## Task 5: Plan Completeness Review

1. Load `references/program_plan_schema.md` and run `scripts/check_milestones.ts` on the plan as given; output pass/fail with evidence per Quality rule and schema section (its lines are the evidence for rules 4 and 8), P1 / P2 / P3 gaps, and five concrete edits.

## Task 6: RAID Seed Extraction

1. Output Assumptions, Risks and Decisions tables derived only from plan content (or say there is none); before showing them, a fresh-context sub-agent runs the RAID seed check.

## Task 7: Monday.com Milestone Import

1. Validate M-IDs and Depends on, output the column mapping and CSV exactly as `references/program_plan_schema.md` §6a defines, run `scripts/check_milestones.ts` until it exits `0`, then add 5–7 import steps.

## Available Scripts

| Script | Purpose |
| --- | --- |
| [`scripts/check_milestones.ts`](scripts/check_milestones.ts) | Checks the §6 milestone table and the §6a Monday CSV: M-IDs, dependencies, cycles, dates, header, quoting and row match |
| `scripts/package.json`, `scripts/tsconfig.json` | Module marker and strict TypeScript settings |

## Troubleshooting

- **The request is unclear:** ask **"Are you drafting a plan, refining milestones, exporting Monday CSV, aligning JIRA/Monday.com, reviewing for sign-off, or extracting RAID items?"**
- **The Atlassian MCP server is missing:** build from what the user provides, ask them to paste the Initiative's linked Epics when a key exists, create nothing in Jira, and say Jira was not read.
- **A Jira lookup fails or the plan fails validation:** report the failing call, validate against `references/program_plan_schema.md` before export, and list unresolved items as open questions instead of guessing.
- **`check_milestones.ts` exits `1`:** fix each printed problem and run it again; exit `2` means it found no §6 table or CSV in the file passed.
- **The host cannot start a sub-agent:** do the check yourself and say so in the output (`references/plan_checks.md` § Without sub-agents).

## Limitations

- It documents the Jira hierarchy and creates no issues or links unless the user asks and approves a dry run (**Write gate**).
- Milestones are binary and dated; a milestone plan has 6–12 entries unless the user asks for fewer.
- Status reporting belongs to `tpm-status-report` and RAID upkeep to `tpm-raid-log`.

## Related skills

- **`tpm-status-report`** — consumes the milestones and tooling links; see [`../tpm-status-report/SKILL.md`](../tpm-status-report/SKILL.md)
- **`tpm-raid-log`** — receives the Task 6 seeds; see [`../tpm-raid-log/SKILL.md`](../tpm-raid-log/SKILL.md)
- **`tpm-consensus`** — parallel analyses of ordering or scope trade-offs; see [`../tpm-consensus/SKILL.md`](../tpm-consensus/SKILL.md)
- **`tpm-debate`** — debate contested scope or ordering before baselining; see [`../tpm-debate/SKILL.md`](../tpm-debate/SKILL.md)
- **`tpm-jira-park-epic`** — parks an unfunded epic as Inactive under its L2, or reopens one; see [`../tpm-jira-park-epic/SKILL.md`](../tpm-jira-park-epic/SKILL.md)
- **`tpm-jira-hierarchy-scan`** — scans projects for epics that roll up wrong, and audits a team's portfolio hierarchy; see [`../tpm-jira-hierarchy-scan/SKILL.md`](../tpm-jira-hierarchy-scan/SKILL.md)
- **`tpm-jira-epic-description`** — drafts Scope and Done-when for the L2 and L3 epics a plan creates; see [`../tpm-jira-epic-description/SKILL.md`](../tpm-jira-epic-description/SKILL.md)
- **`product-brief-workiva`** ([Workiva/wk-product-skills](https://github.com/Workiva/wk-product-skills/blob/master/product-brief-workiva/SKILL.md)) — Product Brief skill (`wk-product-brief`); preferred upstream input once a Brief is `In Development` or signed. If the URL breaks: `references/process-reference.md` § Upstream artifact.
