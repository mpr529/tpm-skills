# SKILL: Build a Program Plan

> **Format:** TPM Process Reference (prompt-template / wiki variant)
> For the Claude Code / Cursor / Claude Desktop agent skill version, see `SKILL.md`

**Version:** 1.4.4
**Category:** Discovery & Planning
**PDLC Phases:** Discovery · Planning
**Skill tier:** Foundational
**AI-boost type:** Draft generation · Structuring · Dependency mapping · Tooling alignment

---

## Purpose

A **program plan** is the authoritative description of _how_ a program will deliver: what outcomes matter, what is in scope, who decides what, how work is decomposed, which milestones gate progress, and which dependencies can break the critical path. It is the artifact that makes status reporting, RAID management, and executive communication coherent — every milestone in a weekly status report and every schedule risk in a RAID log should trace back to this plan.

This skill defines how TPMs produce and maintain a program plan in a SaaS delivery model using **JIRA** (Initiative + Epic hierarchy) and **Monday.com** (cross-functional execution boards). The output is consistent enough that two TPMs given the same brief produce structurally aligned plans.

---

## When to use this skill

- At **program kickoff**, after a charter or executive brief exists but before engineering execution is fully committed
- When the program has an approved or **`In Development` Workiva Product Brief** — use prompt template 7 to derive the plan structure directly from the Brief's sections
- When **re-baselining** after a major scope or timeline change
- When **onboarding** a new TPM or lead who needs a single source of truth for the program
- Before standing up **JIRA Initiative structure** and **Monday.com** program boards (plan first, tooling second)
- When the status report skill is invoked but **milestones or Epic mapping are missing or inconsistent**

---

## Upstream artifact: Workiva Product Brief

When a **[Workiva Product Brief](https://github.com/Workiva/wk-product-skills/blob/master/product-brief-workiva/SKILL.md)** (`product-brief-workiva`) has been written for the program, it is the **preferred upstream input** for the program plan. It provides PM-reviewed, structured inputs for scope, outcomes, workstream candidates, and launch strategy — and reduces rework caused by the TPM and PM deriving scope independently.

**Finding the skill if the link moves:** The canonical home is the **[Workiva/wk-product-skills](https://github.com/Workiva/wk-product-skills)** repository, folder **`product-brief-workiva`**, file **`SKILL.md`**. If the default branch or path changes, browse that repo for `product-brief-workiva` or search the codebase for YAML frontmatter **`name: wk-product-brief`** (the skill’s stable identifier).

**Handoff rule:** Baseline the program plan when the Product Brief reaches **`In Development`** status (Document Status field) or when the Product Owner and Engineering Leader approvals are signed in the Brief's Approvers section — whichever comes first. Do not baseline against an `Early Draft` or `Seeking Feedback` brief; scope and KPRs may still change.

### What the Brief provides and where it maps

| Product Brief section                                          | Maps to program plan                    | What to extract                                                                                                                                        |
| -------------------------------------------------------------- | --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Header: **Project Name**, **Product Owner**                    | §1 Document control; §4 Stakeholder map | Align Initiative title to Project Name; Product Owner is Accountable for scope decisions in RACI                                                       |
| **Section 1: Goal**                                            | §2 Mission / target outcomes            | Use verbatim or lightly adapted as the mission statement; do not invent a separate north star                                                          |
| **Section 3: Measuring Success** — Objective + GSM             | §2 Target outcomes                      | Pull the primary GSM metric and target range as verifiable outcomes; these become RAG anchors in status reporting                                      |
| **Section 4: User Stories** — In scope / Out of scope / Future | §3 Scope                                | Copy in-scope stories as capabilities; copy out-of-scope items verbatim as exclusions; Future → Deferred / future phase                                |
| **Section 5: KPRs** — functional area headings                 | §5 Workstreams & Epic mapping           | Use functional groupings (not individual KPR bullets) as workstream candidates; name Epics as outcomes, not tasks                                      |
| **Section 6: Launch Plan** — stage table (EAP, Beta, LA, GA)   | §6 Milestone plan                       | Map each customer-facing stage to one or more M-IDs; add internal delivery gates the Brief does not list (feature complete, QA entry, security review) |
| **Section 10–11: Approvers / Project Team**                    | §4 RACI + §8 Resourcing                 | Align names; TPM extends with engineering-only roles as needed                                                                                         |
| **Section 9: Resource Links**                                  | §9 Tooling & sources of truth           | Link Opportunity Proposal, Productboard, Figma, Amplitude tracking plan                                                                                |
| **Section 8: Decision Log**                                    | §12 Revision history + RAID D-* seed    | Reference Brief decisions rather than re-arguing them; import as D-* RAID entries                                                                      |

### What stays in the Brief — do not duplicate

- Full JTBD problem statement and solution summary — quote one sentence in the mission, then link
- Complete GSM tables, KPR bullets, and instrumentation tracking plan — link to the Brief
- AI Use & Quality, LLM evaluation, observability requirements — surface as **milestones or planning risks** only (e.g. "Eval framework complete," "Observability dashboard live")
- FAQ answers — use only if an answer resolves a scope boundary; reflect that boundary in §3

---

## Definitions

| Term              | Definition                                                                                                                                                                                        |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Program plan**  | The baseline document (or wiki page set) describing scope, governance, workstreams, milestones, dependencies, and tooling for one program. Version-controlled; updated when the baseline changes. |
| **Initiative**    | The top-level JIRA ticket representing the program. All program Epics link to this Initiative.                                                                                                    |
| **Epic**          | A JIRA ticket representing a major deliverable or workstream slice that spans multiple sprints. Named to match program plan workstreams where possible.                                           |
| **Milestone**     | A **binary**, **dated** checkpoint with explicit success criteria — either met or not. Not a percentage complete. Typically 6–12 per program depending on duration.                               |
| **Workstream**    | A coherent line of work (often maps 1:1 to an Epic, but not always — some workstreams may share an Epic or split into sub-epics by team convention).                                              |
| **Critical path** | The sequence of milestones or dependencies where any slip directly threatens the committed program end date.                                                                                      |
| **RACI**          | Responsible, Accountable, Consulted, Informed — program-level roles for decisions and artifacts, not every task.                                                                                  |
| **Dependency**    | Anything the program does not fully control whose delay can block progress (team, vendor, infra, compliance, data, feature flag platform, etc.).                                                  |

---

## Program plan schema

The full schema lives in one place: [`references/program_plan_schema.md`](references/program_plan_schema.md). It defines every section's fields and rules, and it is the only definition of the §6a Monday.com column mapping and CSV. The agent skill loads it; copy from it when you use the prompt templates below by hand.

A program plan has these sections, in order:

1. Document control
2. Program overview (mission, JIRA Initiative, target outcomes)
3. Scope (in / out / deferred)
4. Stakeholders & governance (stakeholder map, RACI, decision rights)
5. Workstreams & Epic mapping
6. Milestone plan (M-IDs, binary success criteria, Depends on, critical path), with 6a. Monday.com milestone import companion
7. Dependency register
8. Resourcing & capacity
9. Tooling & sources of truth
10. Communication cadence
11. Planning assumptions & risks (seed for RAID)
12. Revision history (optional for v1.0)

---

## Quality standards

A program plan meets the bar when:

- **Every milestone has binary success criteria** — a reviewer can score pass/fail without judgment calls on "% done."
- **Out of scope is explicit** — at least three bullets or an explicit "None — full product surface" statement with rationale.
- **RACI names individuals for Accountable** — not "Leadership" or "PM team."
- **Every workstream has a named lead and a proposed Epic** — no orphan workstreams.
- **Critical path is identified** — at least one milestone chain marked; if none, document why (e.g. fixed-date launch with parallelizable work) in one sentence.
- **Dependencies have owners on both sides** — program contact + external owner or team.
- **JIRA Initiative and Monday.com sections are not blank** — either populated or explicitly flagged "TBD" with **target creation date** and **owner**.
- **JIRA hierarchy proposed or audited** — when a JIRA Initiative key exists, the three-level structure (L1 Initiative → L2 Capability Epics → L3 Feature Epics via `Contents` links: parent "is made up of" child) must be documented in the plan — proposed for a new Initiative, or mapped onto the existing one — before baseline sign-off.
- **Assumptions and planning risks are copied or linked into the RAID log** within one business day of baseline approval.
- **Milestone M-IDs are unique and valid** — every `Depends on` reference resolves to an M-ID in §6; the **Monday.com** CSV row count matches the milestone table.

---

## AI usage guide

### 1. Draft a full program plan from a brief

**When:** Kickoff — you have a charter, PRD excerpt, or executive brief but no structured plan.

**Prompt template:**

```
You are a technical program manager drafting a program plan for a SaaS delivery organization. The plan will drive JIRA Initiative/Epic structure, Monday.com boards, weekly status reporting, and RAID logging. Two TPMs following this schema should produce structurally consistent outputs.

Using the inputs below, produce a complete program plan with all sections:
1. Document control (use placeholders for approvers if unknown)
2. Program overview (mission, Initiative key or "TBD", target outcomes)
3. Scope (in / out / deferred)
4. Stakeholders & governance (stakeholder map, RACI for key decisions, decision rights)
5. Workstreams & Epic mapping table
6. Milestone plan table with **M-ID** column (`M01`…), optional owner email, **Depends on** as M-IDs, and **§6a** Monday.com column mapping + **CSV** (header row + one data row per milestone)
7. Dependency register
8. Resourcing & capacity
9. Tooling & sources of truth (JIRA, Monday.com, RAID, status report)
10. Communication cadence
11. Planning assumptions & risks (seed for RAID)

Rules:
- Milestones must be binary — no "% complete" milestones
- Assign **M-IDs** in order; **Depends on** must reference only valid M-IDs
- Every milestone and workstream has a named owner (use [TBD Name] if unknown, not team names only)
- Call out the critical path explicitly in milestone notes if not obvious
- Include the **§6a** column mapping and CSV block (header + rows) ready for Monday.com import: [paste §6a from references/program_plan_schema.md]

Inputs:

Program name: [name]
Target completion or launch window: [date or quarter]
Brief / charter / problem statement:
[paste]

Known teams involved: [list]
Known constraints (compliance, fixed date, tech stack): [list]
Existing JIRA Initiative key (if any): [key or none]
```

**After the plan is drafted**, recommend the Workiva PMO three-level JIRA structure and document it in the plan:

- **L1** — one Initiative in `TPMO`
- **L2** — one Capability Epic per major workstream, linked with a `Contents` link (Initiative "is made up of" Capability)
- **L3** — Feature Epics under each Capability, linked the same way (Capability "is made up of" Feature)
- No Initiative key → document the proposed L1 → L2 → L3 structure in the plan as the structure to create.
- Initiative key exists → document how each workstream maps onto the Initiative's existing Capabilities and Features, and name any workstream with no matching Epic, before baselining.
- The skill documents the structure and does not create or link Jira issues. If the user asks for issues or links to be created, show a dry run (each issue, link direction, and parent-child pair) and create nothing until they approve it.

### 2. Generate milestone set and dependency graph narrative

**When:** The plan exists in draft but milestones are too granular or too vague.

**Prompt template:**

```
You are a technical program manager refining milestones and dependencies for a program plan.

Given the workstreams and scope below, produce:
1. A milestone plan table (binary success criteria, target dates if provided or [TBD] with ordering)
2. A short narrative (8–12 sentences) describing the critical path from kickoff to launch
3. A bulleted list of **dependency handoffs** — each bullet names: from-team → to-team, what artifact, by when

Rules:
- Prefer 6–12 milestones for a multi-month program; merge noise, split monoliths
- Flag any milestone that is "documentation only" unless it gates compliance or launch — suggest merging if appropriate

Current draft or scope:
[paste workstreams, scope, or rough dates]
Program target date: [date or TBD]
```

### 3. Build RACI and governance section

**When:** Stakeholders are unclear on who approves scope or date changes.

**Prompt template:**

```
You are a technical program manager defining program governance.

For the program below, produce:
1. A stakeholder map (role, name if known, primary interest/concern)
2. A RACI table for these decisions: program plan approval, scope change >1 sprint, committed date change, launch go/no-go, executive escalation of RAID items
3. Three sentences on **decision rights**: what can TPM decide vs. must go to sponsor vs. steerco

Program summary:
[paste]
Key roles: TPM, Product, Engineering, Design, Legal, Security, Support — adjust as needed
```

### 4. Operationalize JIRA Initiative and Monday.com structure

**When:** Plan is approved; you need concrete ticketing and board structure.

**Prompt template:**

```
You are a technical program manager aligning a program plan to JIRA and Monday.com.

Given the approved plan excerpt below, produce:
1. **JIRA**: Proposed Initiative summary (one paragraph). Structure Epics using the Workiva PMO three-level model: **L1** TPMO Initiative → **L2** Capability Epics (one per workstream) → **L3** Feature Epics; each parent "is made up of" its children through a `Contents` link. Produce a table of Epics: Epic title, PMO level (L2/L3), Epic description (one sentence), workstream link, proposed Epic owner, parent key. The Epics table is the hierarchy record: for a new Initiative it is the proposed structure; for an existing one, use the current Initiative, Capability, and Feature keys as parent keys. Do not create or link any Jira issue. If asked to, show a dry run (each issue, link direction, and parent-child pair) and create nothing until it is approved.
2. **Monday.com**: Proposed board group names (workstreams or phases), 3–5 example tasks per group with owners, and which items are **mirrored** from JIRA vs. Monday-only (e.g. GTM, legal)
3. **Milestones**: If milestone data is present, add **M-IDs**, a **Program milestones** group recommendation, and the **§6a** column mapping and **CSV** following these rules: [paste §6a from references/program_plan_schema.md]

Plan excerpt:
[paste workstreams, milestones, stakeholders]
Initiative key (if exists): [key]
```

### 4a. Export milestone plan for Monday.com import only

**When:** Milestones already exist; you only need the import file and column instructions.

**Prompt template:**

```
You are a technical program manager preparing a milestone plan for Monday.com import.

From the milestone table below:
1. Ensure each row has an M-ID (M01, M02, …) and Depends on uses only M-IDs
2. Output the markdown **Monday column mapping** table from §6a below
3. Output a single **CSV block** using the §6a header row and rules below

§6a column mapping, CSV header, and CSV rules:
[paste §6a from references/program_plan_schema.md]

Milestone data:
[paste §6 table or list]
```

### 5. Review an existing program plan for completeness

**When:** Before baseline sign-off or after a major edit.

**Prompt template:**

```
You are a senior technical program manager reviewing a program plan against a quality bar.

Review the plan below. Output:
1. A pass/fail checklist against each quality standard (quote evidence or mark fail)
2. A prioritized list of gaps (P1 must fix before sign-off, P2 should fix, P3 nice-to-have)
3. Five specific edits (sentence-level or table row) to strengthen the plan

Quality standards:
- Binary milestones only; named owners; explicit out-of-scope; RACI with named Accountable; critical path identified; dependencies have two-sided owners; tooling section populated or TBD with owner and date; assumptions suitable for RAID

Program plan:
[paste]
```

### 6. Extract RAID seed entries from the plan

**When:** Baseline is approved; populate or update the RAID log.

**Prompt template:**

```
You are a technical program manager translating planning content into RAID entries.

From the program plan below, produce:
1. **Assumptions** — table: Title, Owner, Validation method, Validation date (A-* IDs optional)
2. **Risks** — table: Title, Description, Category, Probability, Impact, Owner, Mitigation, Target date (R-*)
3. **Decisions** — table: Title, Context, Options, Rationale, Made by (D-*) for any decisions already captured in the plan

Do not invent risks — only derive from stated assumptions, dependencies, or scope. If the plan is silent, say "No additional entries beyond explicit plan content."

Program plan:
[paste]
```

### 7. Draft a program plan from a Workiva Product Brief

**When:** A Workiva Product Brief exists at `In Development` status or with signed Product Owner + Engineering Leader approvals. This is the preferred starting point over an unstructured charter.

**Prompt template:**

```
You are a technical program manager drafting a program plan from a Workiva Product Brief. The Product Brief is the source of truth for product scope and intent — do not contradict its in-scope / out-of-scope / future boundaries or the primary GSM metric.

Produce a complete program plan using the extraction rules below:

Extraction rules:
- §2 Mission: use the Brief Goal (Section 1) verbatim or lightly adapted; do not invent a second north star
- §2 Target outcomes: pull the GSM Objective, primary metric, and target range as verifiable outcomes
- §3 Scope — In scope: extract from Brief Section 4 User Stories in-scope list or Section 5 KPR functional areas
- §3 Scope — Out of scope: copy Brief Section 4 "Out of scope / Future" items verbatim as exclusions
- §5 Workstreams: derive from Brief Section 5 KPR functional area headings, not individual bullets; name Epics as outcomes
- §6 Milestones: map each Brief Section 6 customer-facing stage (EAP, Beta, LA, GA) to one or more M-IDs; add internal delivery gates (feature complete, QA entry, security review, instrumentation sign-off) the Brief does not list; see launch layering rules in the references file
- §4 RACI: seed from Brief Approvers (Section 10) and Project Team (Section 11); TPM extends with engineering roles
- §9 Tooling: populate from Brief Section 9 Resource Links (Opportunity Proposal, Figma, tracking plan, etc.)
- §11 Assumptions / risks: check Brief AI Use & Quality and observability requirements for planning risks

Output all program plan sections in order. Apply M-ID and Monday.com CSV rules as in standard template 1.

Product Brief inputs:
Goal (Section 1): [paste]
GSM Objective + primary metric + target range (Section 3): [paste]
User Stories — in scope / out of scope (Section 4): [paste]
KPR functional area headings (Section 5): [paste]
Launch Plan stages and deviations (Section 6): [paste]
Approvers (Section 10): [paste]
Project Team (Section 11): [paste]
Resource Links (Section 9): [paste]

Additional inputs:
Program name: [name]
Target completion or launch window: [date or quarter]
Known teams involved: [list]
Known constraints (compliance, fixed date, tech stack): [list]
Existing JIRA Initiative key (if any): [key or none]
```

---

## Common failure modes

| Failure mode                                   | Signs                                      | Corrective action                                                                                                               |
| ---------------------------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| **Milestone soup**                             | 25+ milestones or weekly "milestones"      | Consolidate to phase gates; use Monday.com for granular tasks                                                                   |
| **Rubber-band dates**                          | Every milestone "TBD" or identical date    | Sequence milestones; use dependency register to derive need-by dates                                                            |
| **Epic = workstream dumping ground**           | One Epic titled "Program delivery"         | Split along workstreams; each Epic must shippable narrative                                                                     |
| **RACI with committees as Accountable**        | "Steerco" as A for everything              | Name a single accountable executive per decision type                                                                           |
| **Critical path not identified**               | All milestones marked N for critical path  | Re-run sequencing; at minimum mark launch gate and its direct prerequisites                                                     |
| **Plan and JIRA diverge**                      | Epic list doesn't match plan workstreams   | Establish rule: plan change without JIRA update is invalid; reconcile in one session                                            |
| **Assumptions never hit RAID**                 | Plan has "Key assumptions" but RAID empty  | Run prompt template 6 same day as sign-off                                                                                      |
| **Status report references orphan milestones** | Milestones in report not in plan           | Update plan first, then status report                                                                                           |
| **Monday import columns don't match**          | CSV dates or people don't map after import | Recreate Monday columns per §6a in `references/program_plan_schema.md`; re-import with explicit column mapping; use Owner email |

---

## Related skills

- [`tpm-status-report`](../tpm-status-report/process-reference.md) — consumes milestones, Epic progress, and tooling links from this plan
- [`tpm-raid-log`](../tpm-raid-log/process-reference.md) — receives assumptions, risks, and decisions seeded from planning
- [`tpm-consensus`](../tpm-consensus/process-reference.md) — stress-test sequencing, dependency, or scope judgments before baselining
- [`tpm-debate`](../tpm-debate/process-reference.md) — argue out contested scope, milestone ordering, or dependency calls over rebuttal rounds before baselining
- **`product-brief-workiva`** ([Workiva/wk-product-skills](https://github.com/Workiva/wk-product-skills/blob/master/product-brief-workiva/SKILL.md)) — Product Brief skill; use as upstream input when available; see **Upstream artifact** above for extraction rules, handoff point, and how to find the skill if the URL changes

---

## Changelog

| Version | Date       | Author                | Changes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ------- | ---------- | --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1.4.4   | 2026-10-22 | TPM Skills Repository | Adds a Write gate section that names what the skill writes and the approval it waits for first.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| 1.4.3   | 2026-10-21 | TPM Skills Repository | Restored the confirm-first gate for Jira writes that the 1.4.2 change dropped with the hand-off: the skill documents the hierarchy and creates or links nothing until the user approves a dry run. The Task 4 prompt template and the link-creation procedure in `references/program_plan_references.md` are now gated on that approval.                                                                                                                                                                                                                                                                                                                                                                                                       |
| 1.4.2   | 2026-10-21 | TPM Skills Repository | Tasks 1 and 4 and the Tooling truth standard now document the L1 Initiative → L2 Capability → L3 Feature structure in the plan directly instead of offering a hand-off to tpm-jira-program-hierarchy, which was removed from the library; the description's Not for: now names a standalone hierarchy walk or audit and a portfolio orphan-epic scan instead of pointing at that skill, and the Which skill? table drops its row. Related skills: drop tpm-ai-writing, tpm-jira-program-hierarchy, and tpm-visualize.                                                                                                                                                                                                                          |
| 1.4.1   | 2026-10-06 | TPM Skills Repository | Description rewritten in third person so it reads correctly where hosts list skills. Long reference files open with a contents list so a partial read still shows every section.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 1.4.0   | 2026-09-29 | TPM Skills Repository | The plan schema moved to `references/program_plan_schema.md`, and the agent loads it for every task that needs it; it used to live only in this human doc. The §6a Monday column mapping, CSV header, and CSV rules are defined once there instead of five times. The Jira mapping now describes the L1 Initiative → L2 Capability → L3 Feature model joined by `Contents` links ("is made up of" / "partly makes up"), and any link creation reads the first link back to confirm its orientation. Replaced the bare "Initiative" and "kickoff" triggers with specific phrases and added a Not for: line; related skills link tpm-ai-writing, tpm-debate, and tpm-visualize both ways. Old changelog versions normalized to three-part semver |
| 1.3.1   | 2026-09-22 | TPM Skills Repository | Related skills: drop unpublished ghost skills; link in-repo packages by id                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 1.3.0   | 2026-05-15 | TPM Skills Repository | Jira hierarchy integration: Task 1 step 8 (propose L1→L2→L3 after workstreams table), Task 4 §1 (three-level model + hierarchy skill offer), Quality standard (hierarchy must be proposed/audited when key exists), process-reference parity                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 1.2.3   | 2026-05-05 | TPM Skills Repository | Related skills: Stochastic Multi-Agent Consensus (TPM)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 1.2.2   | 2026-05-04 | TPM Skills Repository | Related skills: added JIRA Program Hierarchy (PMO standard)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 1.2.1   | 2026-04-28 | TPM Skills Repository | AI guide: prompt templates 6 (RAID) and 7 (Product Brief) reordered for sequential numbering; added "Finding the skill if the link moves" under Upstream artifact                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 1.2.0   | 2026-04-28 | TPM Skills Repository | Added "Upstream artifact: Workiva Product Brief" section (mapping table, handoff rule); extended "When to use" with Brief path; added prompt template 7 (draft from Brief); added product-brief-workiva to Related skills                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| 1.1.0   | 2026-04-22 | TPM Skills Repository | M-IDs on milestones; §6a Monday.com import companion, CSV convention, prompt 4a                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| 1.0.0   | 2026-04-22 | TPM Skills Repository | Initial version. JIRA Initiative/Epic + Monday.com alignment.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
