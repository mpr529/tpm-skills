# SKILL: RAID Log Management

> **Format:** TPM Process Reference (prompt-template / wiki variant)
> For the Claude Code / Cursor / Claude Desktop agent skill version, see `SKILL.md`

**Version:** 1.3.4
**Category:** Cross-cutting
**PDLC Phases:** All phases
**Skill tier:** Foundational
**AI-boost type:** Draft generation · Triage · Summarization · Escalation flagging

---

## Purpose

A RAID log is the single source of truth for a program's Risks, Assumptions, Issues, and Decisions. This skill covers how to create, maintain, and operationalize a RAID log across the full program lifecycle in a SaaS delivery model.

A well-maintained RAID log surfaces program health proactively, reduces stakeholder surprises, and creates an auditable record of how the program was managed.

---

## When to use this skill

- At program kickoff, to establish the initial RAID log
- Weekly, as part of program status cadence
- After any significant program event (scope change, incident, design decision, missed milestone)
- At program close, to produce a lessons-learned artifact

---

## Definitions

| Category       | Definition                                                                                                                                                            | Examples                                                                             |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| **Risk**       | A potential future event that could negatively impact the program if it occurs. Has not happened yet.                                                                 | Dependency team under-resourced; third-party API deprecation; key engineer attrition |
| **Assumption** | A condition believed to be true for planning purposes. If proven false, the plan may need to change.                                                                  | Infra capacity will be available by Q2; legal review will complete in 2 weeks        |
| **Issue**      | A risk that has materialized, or any active problem currently impacting the program. Requires an owner and resolution plan.                                           | API contract broken by upstream team; test environment unavailable                   |
| **Decision**   | A significant choice made during the program that affects scope, architecture, timeline, or resourcing. Logged to prevent revisiting and to onboard new stakeholders. | Decided to defer feature X to v2; chose vendor Y over Z; agreed to phased rollout    |

---

## RAID Log Schema

Each entry must include the following fields:

### Risk & Issue fields

| Field                          | Description                                                                                                      |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| `ID`                           | Unique identifier, e.g. `R-001`, `I-004`                                                                         |
| `Title`                        | Short, plain-language summary (one sentence)                                                                     |
| `Description`                  | What is the risk/issue, and why does it matter to the program?                                                   |
| `Category`                     | Schedule · Scope · Resource · Technical · Dependency · Compliance                                                |
| `Probability`                  | (Risks only) Low / Medium / High                                                                                 |
| `Impact`                       | Low / Medium / High                                                                                              |
| `Priority`                     | Derived from the Probability × Impact matrix in [`references/raid_references.md`](references/raid_references.md) |
| `Owner`                        | Named individual responsible for mitigation or resolution                                                        |
| `Mitigation / Resolution plan` | Specific actions being taken, not just intent                                                                    |
| `Target resolution date`       | Concrete date, not "TBD"                                                                                         |
| `Status`                       | Open · In progress · Resolved · Accepted                                                                         |
| `Last updated`                 | Date of last meaningful change                                                                                   |
| `Escalation flag`              | Yes / No — should this appear in the executive status report?                                                    |

### Assumption fields

| Field               | Description                                                        |
| ------------------- | ------------------------------------------------------------------ |
| `ID`                | e.g. `A-001`                                                       |
| `Title`             | The assumption stated as a testable claim                          |
| `Owner`             | Who is responsible for validating it                               |
| `Validation method` | How and when will this assumption be confirmed or disproven?       |
| `Validation date`   | Target date for confirmation                                       |
| `Status`            | Unvalidated · Confirmed · Invalidated (→ convert to Risk or Issue) |

### Decision fields

| Field                | Description                                              |
| -------------------- | -------------------------------------------------------- |
| `ID`                 | e.g. `D-001`                                             |
| `Title`              | The decision, stated as a past-tense action              |
| `Context`            | What problem or trade-off prompted this decision?        |
| `Options considered` | What alternatives were evaluated?                        |
| `Rationale`          | Why was this option chosen?                              |
| `Made by`            | Decision-maker(s)                                        |
| `Date`               | When the decision was finalized                          |
| `Implications`       | What downstream changes or constraints does this create? |
| `Revisit trigger`    | Under what conditions should this decision be revisited? |

---

## Quality standards

A RAID log entry meets the bar when:

- **Risks and issues are specific.** "Resource risk" is not an entry. "Q3 API integration blocked by Platform team's current sprint freeze, no capacity committed until week of Oct 14" is an entry.
- **Every open item has a named owner.** Not a team. A person.
- **Every open item has a concrete target date.** "TBD" is not acceptable after kickoff.
- **Priority is derived, not gut-feel.** Use the Probability × Impact matrix in [`references/raid_references.md`](references/raid_references.md) consistently.
- **Decisions capture the rationale, not just the choice.** Future TPMs and stakeholders need to understand _why_, not just _what_.
- **The log is reviewed and updated weekly.** Stale entries (>2 weeks without an update) should be flagged.
- **Escalation flags are used sparingly.** Reserve for items that require executive awareness or action. Over-flagging dilutes signal.

---

## Escalation criteria

Escalate an item when any of the following are true:

1. Priority is P1 and no mitigation plan exists or is not progressing
2. The item will cause a milestone slip of 1+ sprint if unresolved
3. Resolution requires a decision or resource commitment from Director level or above
4. The issue has been open for 2+ weeks with no progress
5. An assumption has been invalidated and the plan has not yet been adjusted

---

## Operationalizing the RAID log

- **Home:** The RAID log lives in the program's preferred artifact: a Confluence wiki page, Google Doc, or Markdown file committed to the program repo. Link it from the program plan and status report.
- **Cadence:** Review in the weekly program sync. Each owner verbally confirms status. TPM updates the log live or within 24 hours.
- **Status report integration:** P1 items and escalation-flagged items roll up automatically into the weekly status report. Do not copy-paste — link to the RAID log entry.
- **Closure:** Resolved items are not deleted — they are marked `Resolved` with a resolution summary. This creates the audit trail used in retrospectives.
- **Invalidated assumptions:** When an assumption is invalidated, immediately convert it to a Risk or Issue and assign an owner.

---

## AI usage guide

Use Claude to accelerate the following RAID log tasks:

### 1. Generate initial RAID log from program context

**When:** At kickoff, before the first program sync.

**Prompt template:**

```
You are a technical program manager. Based on the program context below, generate an initial RAID log.

For Risks: identify at least 5–8 likely risks across schedule, scope, technical, dependency, and resource categories. For each, assign a probability (Low/Medium/High), impact (Low/Medium/High), and a suggested mitigation.
For Assumptions: identify 3–5 assumptions embedded in the plan that need validation.
For Decisions: if any decisions are described in the context, log them.

Also ask: where should this RAID log be saved? Options: (1) Confluence wiki page, (2) Google Doc, or (3) Markdown file. Deliver the output formatted for the chosen artifact — Confluence wiki markup in a fenced code block, Google Doc heading structure (H1 title / H2 per category), or a fenced markdown block with a suggested filename.

Output as a structured table for each RAID category.

Program context:
[Paste: program name, objective, timeline, key milestones, teams involved, known dependencies, technology stack, any known constraints]
[Also specify: preferred artifact format — Confluence wiki page, Google Doc, or Markdown file]
```

### 2. Triage and prioritize an existing RAID log

**When:** Weekly, before the program sync, or when the log has grown unwieldy.

**Prompt template:**

```
Review the RAID log below and do the following:
1. Flag any items that should be escalated based on these criteria: [paste the Escalation Criteria from references/raid_references.md]
2. Identify any items missing an owner or target date
3. Identify any risks that may have increased in probability based on the program context update below
4. Suggest whether any open risks should be promoted to issues
5. Identify assumptions that are now overdue for validation

RAID log: [paste current log]
Program context update: [paste any new developments, milestone changes, team updates]
```

### 3. Draft a risk mitigation plan

**When:** A new P1 or P2 risk is identified and the owner needs a structured mitigation.

**Prompt template:**

```
I am a TPM managing the following risk on a SaaS feature delivery program:

Risk: [describe the risk]
Context: [describe the program, timeline, teams involved]
Constraints: [any known constraints on mitigation options]

Draft a mitigation plan with:
- 3–4 concrete mitigation actions with suggested owners and sequencing
- A contingency plan if the risk materializes despite mitigation
- A recommended escalation trigger
```

### 4. Summarize RAID log for a status report

**When:** Weekly, when preparing the program status update.

**Prompt template:**

```
Based on the RAID log below, write a 3–5 sentence RAID summary suitable for a program status report for a senior engineering and product audience.

Lead with the most critical items. Use plain language. Flag any items requiring executive attention. Do not use bullet points — write in prose.

RAID log: [paste current log or export]
```

### 5. Generate a RAID close-out summary

**When:** At program completion, to feed the retrospective and lessons learned.

**Prompt template:**

```
The program below has completed. Using the RAID log history, generate a close-out summary that includes:
1. Total counts of Risks, Issues, Assumptions, and Decisions logged
2. How many risks materialized into issues
3. Which P1/P2 risks were successfully mitigated
4. Which assumptions were invalidated and what the impact was
5. 3–5 key lessons for future programs based on the RAID history

RAID log (full history): [paste]
Program summary: [paste]
```

---

## Common failure modes

| Failure mode                     | Signs                                          | Corrective action                                                                         |
| -------------------------------- | ---------------------------------------------- | ----------------------------------------------------------------------------------------- |
| **Log not maintained**           | Items with no updates for 2+ weeks             | Make RAID review a fixed agenda item; TPM updates live during sync                        |
| **Issues masquerading as risks** | Items described as risks but already happening | Audit entries weekly; re-categorize promptly                                              |
| **Missing owners**               | "Team X" listed as owner                       | Push for a named individual; escalate if team won't commit                                |
| **Vague mitigations**            | "Monitor closely" or "TBD"                     | Require specific actions, owners, and dates for every P1/P2                               |
| **Log used as a dumping ground** | 50+ open items, nothing ever closes            | Apply triage weekly; close or accept stale low-priority items                             |
| **Decisions not logged**         | Stakeholders relitigating past decisions       | Establish a norm: any decision affecting scope/timeline/architecture gets logged same day |

---

## Related skills

- [`tpm-heads-up-read`](../tpm-heads-up-read/process-reference.md) and [`tpm-heads-up-write`](../tpm-heads-up-write/process-reference.md) — risks that live in Heads Up (the Initiative Risk Ledger) are read and drafted there, not in a standalone log; if a request does not say which, ask once
- [`tpm-status-report`](../tpm-status-report/process-reference.md) — RAID items feed the status report
- [`tpm-consensus`](../tpm-consensus/process-reference.md) — poll multiple analyses before hard-committing RAID entries on judgment-heavy topics
- [`tpm-program-plan`](../tpm-program-plan/process-reference.md) — planning assumptions, dependencies, and decisions seed the RAID log
- [`tpm-monday-board-launch-report`](../tpm-monday-board-launch-report/process-reference.md) — past-due or stuck launch-board items may become RAID risks or actions
- [`tpm-debate`](../tpm-debate/process-reference.md) — debate open questions become Issues or Assumptions; unresolved disagreements become pending Decisions

---

## Changelog

| Version | Date       | Author                | Changes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------- | ---------- | --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1.3.4   | 2026-11-03 | TPM Skills Repository | Task Detection hands requests that name Heads Up to tpm-heads-up-read, tpm-heads-up-write or tpm-heads-up-onboarding, and asks "Heads Up or standalone?" once when a request could be either. Clearly standalone requests run as before.                                                                                                                                                                                                                                                                         |
| 1.3.3   | 2026-10-22 | TPM Skills Repository | Adds a Write gate section that names what the skill writes and the approval it waits for first.                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 1.3.2   | 2026-10-21 | TPM Skills Repository | Related skills and the Not for: line no longer point at tpm-ai-writing or tpm-visualize, which were removed from the library.                                                                                                                                                                                                                                                                                                                                                                                    |
| 1.3.1   | 2026-10-06 | TPM Skills Repository | Description rewritten in third person so it reads correctly where hosts list skills. Long reference files open with a contents list so a partial read still shows every section.                                                                                                                                                                                                                                                                                                                                 |
| 1.3.0   | 2026-09-29 | TPM Skills Repository | Priority now comes from one place: the Probability × Impact matrix in `references/raid_references.md`. The process reference no longer states a conflicting shortcut (it put High/Low and Low/High at P3; the matrix makes them P2). Tasks 1–3 load that reference for the schema, matrix, and escalation criteria; Task 3 no longer points at a schema that was not in the skill. Triggers are quoted phrases with a Not for: line; related skills link tpm-ai-writing, tpm-debate, and tpm-visualize both ways |
| 1.2.2   | 2026-09-22 | TPM Skills Repository | Related skill: tpm-monday-board-launch-report (reciprocal)                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 1.2.1   | 2026-09-22 | TPM Skills Repository | Related skills: drop unpublished ghost skills; link in-repo packages by id                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 1.2.0   | 2026-05-05 | TPM Skills Repository | Related skills: Stochastic Multi-Agent Consensus (TPM)                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 1.1.0   | 2026-04-22 | TPM Skills Repository | Related skills: link to Build a Program Plan; fix agent skill path in banner                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 1.0.0   | 2026-04-20 | TPM Skills Repository | Initial version                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
