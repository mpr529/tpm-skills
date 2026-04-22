# SKILL: Build a Program Plan
> **Format:** TPM Process Reference (prompt-template / wiki variant)
> For the Claude Code / Cursor / Claude Desktop agent skill version, see `agent-skills/tpm-program-plan/SKILL.md`

**Version:** 1.1
**Category:** Discovery & Planning
**PDLC Phases:** Discovery · Planning
**Skill tier:** Foundational
**AI-boost type:** Draft generation · Structuring · Dependency mapping · Tooling alignment

---

## Purpose

A **program plan** is the authoritative description of *how* a program will deliver: what outcomes matter, what is in scope, who decides what, how work is decomposed, which milestones gate progress, and which dependencies can break the critical path. It is the artifact that makes status reporting, RAID management, and executive communication coherent — every milestone in a weekly status report and every schedule risk in a RAID log should trace back to this plan.

This skill defines how TPMs produce and maintain a program plan in a SaaS delivery model using **JIRA** (Initiative + Epic hierarchy) and **Monday.com** (cross-functional execution boards). The output is consistent enough that two TPMs given the same brief produce structurally aligned plans.

---

## When to use this skill

- At **program kickoff**, after a charter or executive brief exists but before engineering execution is fully committed
- When **re-baselining** after a major scope or timeline change
- When **onboarding** a new TPM or lead who needs a single source of truth for the program
- Before standing up **JIRA Initiative structure** and **Monday.com** program boards (plan first, tooling second)
- When the status report skill is invoked but **milestones or Epic mapping are missing or inconsistent**

---

## Definitions

| Term | Definition |
|---|---|
| **Program plan** | The baseline document (or wiki page set) describing scope, governance, workstreams, milestones, dependencies, and tooling for one program. Version-controlled; updated when the baseline changes. |
| **Initiative** | The top-level JIRA ticket representing the program. All program Epics link to this Initiative. |
| **Epic** | A JIRA ticket representing a major deliverable or workstream slice that spans multiple sprints. Named to match program plan workstreams where possible. |
| **Milestone** | A **binary**, **dated** checkpoint with explicit success criteria — either met or not. Not a percentage complete. Typically 6–12 per program depending on duration. |
| **Workstream** | A coherent line of work (often maps 1:1 to an Epic, but not always — some workstreams may share an Epic or split into sub-epics by team convention). |
| **Critical path** | The sequence of milestones or dependencies where any slip directly threatens the committed program end date. |
| **RACI** | Responsible, Accountable, Consulted, Informed — program-level roles for decisions and artifacts, not every task. |
| **Dependency** | Anything the program does not fully control whose delay can block progress (team, vendor, infra, compliance, data, feature flag platform, etc.). |

---

## Program plan schema

The program plan must include **all** sections below. Optional subsections are marked.

### 1. Document control
| Field | Description |
|---|---|
| Program name | Plain-language name, aligned with JIRA Initiative title |
| Document version | e.g. `1.0`, `1.1` after baseline changes |
| Last updated | Date |
| Author | TPM |
| Approvers | Names/roles who signed off on this baseline (sponsor, product, engineering) |

### 2. Program overview
- **Mission** — 2–4 sentences: what problem this program solves and for whom
- **JIRA Initiative** — Key + link (or "To be created" with proposed summary)
- **Target outcomes** — 3–5 bullet outcomes; at least one should be verifiable (launch, metric, compliance sign-off, etc.)

### 3. Scope
| Subsection | Content |
|---|---|
| **In scope** | Bulleted capabilities, geographies, user segments, or technical areas |
| **Out of scope** | Explicit exclusions — prevents scope creep arguments later |
| **Deferred / future phase** | Items acknowledged but not this program |

### 4. Stakeholders & governance
- **Stakeholder map** — Role, name, interest (table)
- **RACI** — For: program plan approval, scope change approval, milestone acceptance, go/no-go launch, RAID escalation to exec (use standard RACI table)
- **Decision rights** — Who can approve date slip, scope add, or resource trade-off at each tier

### 5. Workstreams & Epic mapping
Table:

| Workstream | Description | Lead (name) | Proposed Epic name | Proposed Epic owner | Notes |
|---|---|---|---|---|---|

Rules:
- Every **in-scope** major delivery line appears in exactly one row unless intentionally split (document why)
- Epic names are **specific** — not "Engineering work"

### 6. Milestone plan
Table:

| M-ID | Milestone | Success criteria (binary pass/fail) | Target date | Owner | Owner email (optional) | Depends on (M-IDs) | Critical path? (Y/N) |

Rules:
- **M-ID** — Stable identifier for each milestone: `M01`, `M02`, … in schedule order. Used for Monday.com imports, dependency columns, and status-report cross-references. Do not renumber without recording a mapping in §12.
- **No percentage milestones** — use binary criteria ("Integration tests green in staging," "Legal sign-off received")
- Every milestone has **one named owner**
- **Depends on** — List parent M-IDs only (e.g. `M01, M02`) or `—` if none. Enables machine-readable critical path and **Monday.com** dependency columns.
- **Owner email (optional)** — Work email for the person column when importing to Monday; omit if unknown and backfill during import.
- **Critical path** flag is mandatory — TPM must identify Y/N for each

### 6a. Monday.com milestone import companion

Maintain this alongside §6 so milestones can be **imported or pasted** into Monday.com without retyping.

**Recommended board pattern**
- One board (or one **group** on an existing program board) named **Program milestones** — one **item** per milestone row in §6.
- Engineering execution detail stays in **JIRA**; this group is the **dated gate layer** the TPM and steerco track.

**Column mapping (create on the board before import)**

| Monday column type | Maps from plan field | Notes |
|---|---|---|
| Name (item title) | Milestone | Primary item name; keep concise |
| Text | M-ID | e.g. `M04`; use for filters and formulas |
| Date | Target date | Use **Date** or **Timeline** (single-day span) per org standard |
| People | Owner | Map from **Owner email** on CSV import when Monday prompts; else assign manually |
| Status | *(import default)* | Pre-create labels: `Not started`, `On track`, `At risk`, `Done`, `Missed` — set imported items to `Not started` unless plan says otherwise |
| Text | Success criteria | Long text; paste from plan if not using Monday Long Text column |
| Text | Depends on | Comma-separated M-IDs; optional **Link** column to other items if you use item linking |
| Text | Critical path | `Y` / `N` |

**CSV export (for Monday “Import items”)**

Use a header row **exactly** as below so column mapping is one-to-one. Dates in **ISO format** `YYYY-MM-DD`. Wrap fields that contain commas in double quotes.

```text
Name,M-ID,Target date,Owner email,Success criteria,Depends on,Critical path,Status
```

After import: attach the board link in §9 Tooling; verify **People** and **Date** columns parsed correctly.

### 7. Dependency register
| ID | Type (Internal / Vendor / Infra / Compliance / Data / Other) | Description | Program contact | External owner | Need-by date | Status | Link to RAID? |
|---|---|---|---|---|---|---|---|

### 8. Resourcing & capacity
- **Core team** — Roles and named individuals or hiring status
- **Capacity assumptions** — FTE equivalence, known leaves, shared-resource constraints
- **Budget or vendor constraints** — If applicable (high level)

### 9. Tooling & sources of truth
| Artifact | System | Location / link pattern |
|---|---|---|
| Program plan | Wiki / Doc | |
| Delivery (Epics, stories) | JIRA | Initiative key |
| Cross-functional tasks | Monday.com | Board name / link |
| RAID log | | |
| Status report | | |

### 10. Communication cadence
- Standing meetings (program sync, steerco, design reviews) with purpose and owners
- Status report rhythm (e.g. weekly Monday) and distribution list

### 11. Planning assumptions & risks (seed for RAID)
- **Assumptions** — Testable statements that must hold for the plan to be valid (copy into RAID as `A-*` entries)
- **Known planning risks** — Pre-mortem items not yet materialized (copy into RAID as `R-*`)

### 12. Revision history (optional for v1.0)
Short table: Version / Date / What changed / Why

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
- Include the **§6a** CSV block (headers + rows) ready for Monday.com import

Inputs:

Program name: [name]
Target completion or launch window: [date or quarter]
Brief / charter / problem statement:
[paste]

Known teams involved: [list]
Known constraints (compliance, fixed date, tech stack): [list]
Existing JIRA Initiative key (if any): [key or none]
```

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
1. **JIRA**: Proposed Initiative summary (one paragraph), and a table of Epics to create: Epic title, Epic description (one sentence), workstream link, proposed Epic owner, link to parent Initiative
2. **Monday.com**: Proposed board group names (workstreams or phases), 3–5 example tasks per group with owners, and which items are **mirrored** from JIRA vs. Monday-only (e.g. GTM, legal)
3. **Milestones**: If milestone data is present, add **M-IDs**, a **Program milestones** group recommendation, and a **CSV** (headers: Name,M-ID,Target date,Owner email,Success criteria,Depends on,Critical path,Status) with Status=`Not started` for each row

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
2. Output a markdown **Monday column mapping** table (Name, Text M-ID, Date, People, Status, Success criteria, Depends on, Critical path) per the program plan skill §6a
3. Output a single **CSV block** with header: Name,M-ID,Target date,Owner email,Success criteria,Depends on,Critical path,Status
   - Dates: YYYY-MM-DD or empty if TBD
   - Status: Not started for all rows unless the plan marks complete
   - Escape commas in text fields with double quotes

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

---

## Common failure modes

| Failure mode | Signs | Corrective action |
|---|---|---|
| **Milestone soup** | 25+ milestones or weekly "milestones" | Consolidate to phase gates; use Monday.com for granular tasks |
| **Rubber-band dates** | Every milestone "TBD" or identical date | Sequence milestones; use dependency register to derive need-by dates |
| **Epic = workstream dumping ground** | One Epic titled "Program delivery" | Split along workstreams; each Epic must shippable narrative |
| **RACI with committees as Accountable** | "Steerco" as A for everything | Name a single accountable executive per decision type |
| **Critical path not identified** | All milestones marked N for critical path | Re-run sequencing; at minimum mark launch gate and its direct prerequisites |
| **Plan and JIRA diverge** | Epic list doesn't match plan workstreams | Establish rule: plan change without JIRA update is invalid; reconcile in one session |
| **Assumptions never hit RAID** | Plan has "Key assumptions" but RAID empty | Run prompt template 6 same day as sign-off |
| **Status report references orphan milestones** | Milestones in report not in plan | Update plan first, then status report |
| **Monday import columns don't match** | CSV dates or people don't map after import | Recreate Monday columns per §6a types; re-import with explicit column mapping; use Owner email |

---

## Related skills

- `SKILL: Status Reporting & Program Health` — consumes milestones, Epic progress, and tooling links from this plan
- `SKILL: RAID Log Management` — receives assumptions, risks, and decisions seeded from planning
- `SKILL: TPM Skill Authoring` — meta-skill used to author and maintain this package
- `SKILL: Requirements Intake & Scoping` — (planned) upstream; scope boundaries in this plan should align with intake outputs when that skill exists

---

## Changelog

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.1 | 2026-04-22 | — | M-IDs on milestones; §6a Monday.com import companion, CSV convention, prompt 4a |
| 1.0 | 2026-04-22 | — | Initial version. JIRA Initiative/Epic + Monday.com alignment. |
