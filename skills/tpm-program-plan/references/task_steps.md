# Task steps

The agent instructions are in [SKILL.md](../SKILL.md). This file holds the full steps of each task; SKILL.md keeps one line per step and says when to read this file. The schema is in `program_plan_schema.md`, the tooling detail in `program_plan_references.md`, and the checks in `plan_checks.md`.

## Contents

- Task 1: Draft full program plan
- Brief mode
- Task 2: Milestones and dependency narrative
- Task 3: RACI and governance
- Task 4: Operationalize tooling
- Task 5: Plan completeness review
- Task 6: RAID seed extraction
- Task 7: Monday.com milestone import

## Task 1: Draft full program plan

**Trigger:** the user has a brief, charter, or problem statement and needs the full schema.

**Required inputs:** the program name, window, brief or charter, teams, constraints and Initiative key listed under Prerequisites in SKILL.md.

**Optional input, a Workiva Product Brief:** if the user supplies a Brief excerpt, link, or summary, activate **Brief mode** (below). A Brief at `In Development` status or with signed approvals beats an unstructured charter.

1. Load `program_plan_schema.md` and produce every section it defines (§1 Document control through §11 Planning assumptions & risks; §12 is optional for v1.0).
2. Build the **workstreams & Epic mapping** table: every in-scope line of delivery appears once unless split with documented rationale.
3. Build the **§6 milestone plan** table with the columns and rules in the schema; 6–12 milestones unless the user specifies fewer.
4. Output **§6a**: the Monday **column mapping** table and the **CSV**, both exactly as defined in schema §6a. Then run the milestone check in `plan_checks.md` and fix every problem it prints before going on.
5. Build the **dependency register** with the types in `program_plan_references.md`.
6. Include **planning assumptions & risks** suitable for RAID seeding.
7. Output as structured **markdown** with clear `##` headings matching the schema section names.
8. **Proposed JIRA hierarchy:** after the workstreams & Epic mapping table, recommend the Workiva PMO three-level structure (**L1** one Initiative in `TPMO`; **L2** one Capability Epic per major workstream; **L3** Feature Epics under each Capability, each parent linked to its children with a `Contents` link) and document it in the plan. With **no Initiative key**, document it as the structure to create. With an **Initiative key**, get the Initiative's existing Capabilities and Features from the Epic reader in `plan_checks.md` (one read-only sub-agent returns `| Key | Level | Summary | Parent | Owner |`; without sub-agents, read them yourself), map each workstream onto them, and name any workstream with no matching Epic before baselining. The link model and read-back check are in `program_plan_references.md` § JIRA mapping; creating or linking any issue follows the Write gate in SKILL.md.
9. In Brief mode, run the Brief check in `plan_checks.md` before presenting the plan.

## Brief mode

Take the inputs from the Product Brief → Program Plan mapping table in `program_plan_references.md` instead of authoring them:

- The Brief's Goal is §2 Mission (never a second north star).
- Its out-of-scope items are §3 (never contradict them).
- §6 maps each customer-facing stage (EAP, Beta, LA, GA) to M-IDs plus the internal delivery gates (launch layering rules in the same file).
- §11 surfaces any Brief AI Use & Quality or observability flags as planning risks.
- §9 links the Brief as the source of truth for product intent.

After drafting, a fresh-context sub-agent checks that §2, §3, §6 and §9 hold against the Brief (Quality rule 9): the Brief check in `plan_checks.md`, with its fallback when sub-agents are unavailable.

## Task 2: Milestones and dependency narrative

**Trigger:** the user has draft scope or workstreams but the milestones are the wrong granularity.

**Required inputs:** workstreams, scope, known dates or ordering constraints; the program target date if any.

1. Output the **§6 milestone plan** table per `program_plan_schema.md` (M-IDs; **Depends on** as M-IDs).
2. Output the **CSV** block for Monday.com import per schema §6a, then run the milestone check in `plan_checks.md` and fix every problem before presenting.
3. Write **8–12 sentences** describing the **critical path** from kickoff to launch.
4. Output a **dependency handoffs** bullet list: `From-team → To-team: artifact, need-by`.
5. If milestones exceed 12 or are weekly noise, **merge** and explain the consolidations in a short preamble.

## Task 3: RACI and governance

**Trigger:** the user needs decision rights or stakeholder clarity.

**Required inputs:** program summary; the list of involved functions (TPM, Product, Eng, Design, Legal, Security, Support, etc.).

1. Produce a **stakeholder map** table: Role, Name (or TBD), Interest.
2. Produce a **RACI** for: program plan baseline approval; material scope change; committed date change; launch go/no-go; RAID executive escalation. Use **named individuals** for Accountable where provided; otherwise role + `[TBD Name]`.
3. Write **three sentences** on decision rights: what the TPM decides vs. the sponsor vs. the steerco.

## Task 4: Operationalize tooling

**Trigger:** the plan is approved or stable; the user needs JIRA and Monday.com setup guidance.

**Required inputs:** excerpt of workstreams, milestones, stakeholders; the Initiative key if it exists.

1. **JIRA:** proposed Initiative summary paragraph. Structure Epics with the three-level model from Task 1 step 8 (with an existing key, use the Epic reader in `plan_checks.md`; creating or linking any issue follows the Write gate). Produce the **Epics table** (Epic title, PMO level L2/L3, one-sentence description, workstream, proposed owner, parent key) as the hierarchy record: proposed for a new Initiative, or using the existing keys as parent keys.
2. **Monday.com:** proposed **group** names (include **Program milestones** for gate-level items); 3–5 **example items** per non-milestone group with owners; say which work is **JIRA-authoritative** vs. **Monday-only**.
3. **Milestones:** if milestone data exists, output the **§6a** column mapping and **CSV** per `program_plan_schema.md` for the **Program milestones** group, and run the milestone check in `plan_checks.md`.
4. Flag any **mismatch** between plan workstreams and the Epic list and resolve it in favor of the plan unless the user says otherwise.

## Task 5: Plan completeness review

**Trigger:** the user wants a pre-sign-off quality pass.

**Required inputs:** the full draft program plan.

1. Load `program_plan_schema.md`. Run the milestone check in `plan_checks.md` on the plan as given. Evaluate against every Quality rule in SKILL.md and check that every required schema section is present; output pass/fail with evidence per rule, using the check's problem lines as evidence for rules 4 and 8.
2. Produce **gaps** prioritized P1 / P2 / P3.
3. Provide **five concrete edits** (table rows, bullets, or sentences) to strengthen the plan.

## Task 6: RAID seed extraction

**Trigger:** the baseline is approved or planning is complete; populate RAID.

**Required inputs:** the program plan (especially scope, dependencies, assumptions, decisions).

1. Output an **Assumptions** table: Title, Owner, Validation method, Validation date (optional A-* IDs).
2. Output a **Risks** table: Title, Description, Category, Probability, Impact, Owner, Mitigation, Target date (optional R-*).
3. Output a **Decisions** table for decisions already stated in the plan: Title, Context, Options, Rationale, Made by (optional D-*).
4. **Do not invent**: derive only from plan content. If there is none, state that explicitly.
5. Before presenting, run the RAID seed check in `plan_checks.md`: a fresh-context sub-agent confirms every seed comes from the plan.

## Task 7: Monday.com milestone import

**Trigger:** the user wants a Monday.com **CSV**, column setup, or import instructions only.

**Required inputs:** a milestone table or list (from the plan or a draft); optional board or group name.

1. Assign or validate **M-IDs** (`M01`… in schedule order); ensure **Depends on** references only valid M-IDs.
2. Output the **Monday column mapping** table from `program_plan_schema.md` §6a.
3. Output the **CSV** with the header row and rules in schema §6a.
4. Run the milestone check in `plan_checks.md` on the table and the CSV, fix every problem, and run it again until it exits `0`.
5. Add **5–7 numbered steps** for import, summarized from `program_plan_references.md` § Monday.com milestone import.
