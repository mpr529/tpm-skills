# tpm-raid-log — process reference

> **Format:** TPM Process Reference (prompt-template / wiki variant)
> For the agent skill (Claude Code and Cursor), see [SKILL.md](SKILL.md).

**Version:** 1.4.1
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

## Definitions and schema

The RAID category definitions, the full entry schema for each category, the Probability × Impact priority matrix, the escalation criteria, and the operating practices (where the log lives, review cadence, closure, stale items) are in one place: [`references/raid_references.md`](references/raid_references.md). The agent skill loads that file; paste from it when you use the prompt templates below by hand.

---

## Quality standards

The pass/fail rules for every RAID entry and output are in [SKILL.md — Quality rules](SKILL.md#quality-rules). Owners, target dates, derived priority, decision rationale, invalidated assumptions, P1 escalation, specific mitigations, and escalation flags are all checked there.

**What "specific" looks like.** "Resource risk" is not an entry. "Q3 API integration blocked by Platform team's current sprint freeze, no capacity committed until week of Oct 14" is an entry.

**Running the log (advice, not a rule).** Review the log in the weekly program sync so stale entries (no update in 2+ weeks) surface early. Keep escalation flags for items that need executive awareness or action: a log where most items are flagged tells stakeholders nothing.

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
| 1.4.1   | 2026-11-03 | TPM Skills Repository | Task Detection hands requests that name Heads Up to tpm-heads-up-read, tpm-heads-up-write or tpm-heads-up-onboarding, and asks "Heads Up or standalone?" once when a request could be either. Clearly standalone requests run as before.                                                                                                                                                                                                                                                                         |
| 1.4.0   | 2026-10-29 | TPM Skills Repository | The escalation flag is set only when an escalation criterion is met. Target dates are never TBD everywhere. The Google Doc write names the Google Drive create_file tool and what happens without it. Definitions, schema and escalation criteria are kept in one place.                                                                                                                                                                                                                                         |
| 1.3.3   | 2026-10-22 | TPM Skills Repository | Adds a Write gate section that names what the skill writes and the approval it waits for first.                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 1.3.2   | 2026-10-21 | TPM Skills Repository | Related skills and the Not for: line no longer point at tpm-ai-writing or tpm-visualize, which were removed from the library.                                                                                                                                                                                                                                                                                                                                                                                    |
| 1.3.1   | 2026-10-06 | TPM Skills Repository | Description rewritten in third person so it reads correctly where hosts list skills. Long reference files open with a contents list so a partial read still shows every section.                                                                                                                                                                                                                                                                                                                                 |
| 1.3.0   | 2026-09-29 | TPM Skills Repository | Priority now comes from one place: the Probability × Impact matrix in `references/raid_references.md`. The process reference no longer states a conflicting shortcut (it put High/Low and Low/High at P3; the matrix makes them P2). Tasks 1–3 load that reference for the schema, matrix, and escalation criteria; Task 3 no longer points at a schema that was not in the skill. Triggers are quoted phrases with a Not for: line; related skills link tpm-ai-writing, tpm-debate, and tpm-visualize both ways |
| 1.2.2   | 2026-09-22 | TPM Skills Repository | Related skill: tpm-monday-board-launch-report (reciprocal)                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 1.2.1   | 2026-09-22 | TPM Skills Repository | Related skills: drop unpublished ghost skills; link in-repo packages by id                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 1.2.0   | 2026-05-05 | TPM Skills Repository | Related skills: Stochastic Multi-Agent Consensus (TPM)                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 1.1.0   | 2026-04-22 | TPM Skills Repository | Related skills: link to Build a Program Plan; fix agent skill path in banner                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 1.0.0   | 2026-04-20 | TPM Skills Repository | Initial version                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
