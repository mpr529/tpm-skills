# tpm-critique — process reference

> **Format:** TPM Process Reference (prompt-template / wiki variant)
> For the agent skill used in Claude Code and Cursor, see [SKILL.md](SKILL.md).

**Version:** 1.1.5
**Category:** Cross-cutting
**PDLC Phases:** All phases
**Skill tier:** Advanced
**AI-boost type:** Multi-agent review · Structured feedback · Quality assurance

---

## Purpose

This skill gives a TPM on-demand, multi-perspective review of any artifact they are producing — status reports, stakeholder updates, PRDs, exec briefs, RAID summaries, or any written work product. It simulates a panel of five expert reviewers, each with a distinct lens and blunt feedback style, so the author receives honest, specific critique before sending. A well-executed review produces five independent assessments, a cross-persona synthesis identifying recurring themes, and a ranked action list the author can act on immediately.

---

## When to use this skill

- Before sending a stakeholder update or status report to a broad audience
- Before presenting an exec brief or seeking leadership approval
- After drafting a PRD, program plan, or RAID summary and wanting an honest gut-check
- When you want to stress-test a document before a high-stakes review meeting
- When you suspect a document is unclear but can't pinpoint why
- When you want to anticipate the hard questions before they come from real stakeholders

Use `tpm-consensus` instead for a one-shot poll on a judgment question, and `tpm-debate` for a contested decision that needs rebuttal rounds. For code pull requests, use the host's code review. The routing table is in [SKILL.md — Which skill?](SKILL.md#which-skill).

---

## Definitions

| Term                        | Definition                                                                                                                                            |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Artifact**                | Any written TPM work product subject to review: status report, stakeholder update, PRD, exec brief, RAID summary, program plan, or similar            |
| **Persona**                 | One of five expert reviewer roles, each with a distinct professional lens, set of priorities, and feedback tone                                       |
| **Panel**                   | The full set of five personas reviewing the same artifact independently                                                                               |
| **Synthesis**               | A cross-persona table that maps recurring themes to the personas that flagged them, used to identify the highest-leverage improvement areas           |
| **Prioritized action list** | A ranked list of the most impactful changes the author should make before the next revision, ordered by impact and urgency                            |
| **Overall rating**          | A score out of 100 with a letter grade (A through F), assigned by each persona independently, reflecting their assessment of the artifact's readiness |

---

## Review output schema

A complete panel review consists of three parts delivered in sequence:

### Part 1: Individual persona reviews (5 total)

Delivered in order: Engineering Manager → Product Manager → UX Designer → VP/Sponsor → Technical Program Manager.

Each review contains:

| Section                      | Description                                                                         |
| ---------------------------- | ----------------------------------------------------------------------------------- |
| **Overall Rating**           | Score out of 100 with letter grade (see `references/tpm_critique_references.md`)    |
| **What's Working**           | Bulleted list of specific strengths — references actual content, not generalities   |
| **What Needs Improvement**   | Bulleted list of gaps, risks, or weaknesses — direct and specific                   |
| **Specific Suggested Edits** | Numbered list of concrete, actionable changes — quotes or references exact sections |

### Part 2: Cross-persona synthesis table

A table mapping issue themes to the personas that flagged them. See `references/tpm_critique_references.md` for the full format, signal legend, and priority derivation rules.

### Part 3: Prioritized action list

A numbered list, highest priority first. Each item states the specific action, why it matters, and which persona(s) flagged it.

---

## Canonical reference

Persona prompt templates, the rating scale, artifact calibrations, synthesis format, and action list format are maintained in one source:

> **[`references/tpm_critique_references.md`](references/tpm_critique_references.md)**

When using prompts manually, copy them from the canonical reference to ensure you are using the latest version. Do not maintain separate copies.

---

## Quality standards

The pass/fail rules every panel review must meet are in [SKILL.md — Quality rules](SKILL.md#quality-rules). Apply the same rules when you run the persona prompts by hand.

---

## AI usage guide

### 1. Engineering Manager review

**When:** Before sending any artifact where technical credibility or engineering scope is visible.

**Prompt:** Copy the Engineering Manager prompt template from `references/tpm_critique_references.md`. Substitute `[AUDIENCE]`, `[PURPOSE]`, `[CONCERNS]`, and `[ARTIFACT]` before sending. Set `[ARTIFACT_TYPE_CALIBRATION]` to the "General" calibration block — artifact-type-specific calibration is handled automatically in the agent skill version (`/tpm-critique`).

---

### 2. Product Manager review

**When:** Before sending any artifact where business value, customer impact, or product strategy is relevant.

**Prompt:** Copy the Product Manager prompt template from `references/tpm_critique_references.md`. Substitute `[AUDIENCE]`, `[PURPOSE]`, `[CONCERNS]`, and `[ARTIFACT]` before sending. Set `[ARTIFACT_TYPE_CALIBRATION]` to the "General" calibration block — artifact-type-specific calibration is handled automatically in the agent skill version (`/tpm-critique`).

---

### 3. UX Designer review

**When:** Before sending any artifact that will be read by non-technical stakeholders, or where user impact needs to be visible.

**Prompt:** Copy the UX Designer prompt template from `references/tpm_critique_references.md`. Substitute `[AUDIENCE]`, `[PURPOSE]`, `[CONCERNS]`, and `[ARTIFACT]` before sending. Set `[ARTIFACT_TYPE_CALIBRATION]` to the "General" calibration block — artifact-type-specific calibration is handled automatically in the agent skill version (`/tpm-critique`).

---

### 4. VP / Project Sponsor review

**When:** Before sending any artifact to leadership, seeking approval, or communicating program status upward.

**Prompt:** Copy the VP / Project Sponsor prompt template from `references/tpm_critique_references.md`. Substitute `[AUDIENCE]`, `[PURPOSE]`, `[CONCERNS]`, and `[ARTIFACT]` before sending. Set `[ARTIFACT_TYPE_CALIBRATION]` to the "General" calibration block — artifact-type-specific calibration is handled automatically in the agent skill version (`/tpm-critique`).

---

### 5. Technical Program Manager review

**When:** Before sending any program artifact where operational rigor, ownership clarity, or execution readiness needs a second set of TPM eyes — especially status reports, program plans, and RAID logs.

**Prompt:** Copy the Technical Program Manager prompt template from `references/tpm_critique_references.md`. Substitute `[AUDIENCE]`, `[PURPOSE]`, `[CONCERNS]`, and `[ARTIFACT]` before sending. Set `[ARTIFACT_TYPE_CALIBRATION]` to the "General" calibration block — artifact-type-specific calibration is handled automatically in the agent skill version (`/tpm-critique`).

---

### 6. Cross-persona synthesis and prioritized action list

**When:** After running the persona prompts (at least two), to consolidate findings and identify the highest-leverage improvements.

**Prompt:** Copy the synthesis format and priority derivation rules from `references/tpm_critique_references.md` (sections "Cross-Persona Synthesis Format" and "Prioritized Action List Format"). Paste every persona review you have into the prompt and ask the model to produce both outputs; mark any persona you skipped with `—` in the table.

---

## Common failure modes

| Failure mode                              | Signs                                                                                                        | Corrective action                                                                                                                                                                                                |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Generic feedback**                      | Suggested edits say "be clearer" or "add more detail" without referencing specific content                   | Update the persona prompt template in `references/tpm_critique_references.md` to include: "Every suggested edit must quote or reference a specific section of the artifact"                                      |
| **Inflated scores**                       | Every persona gives a 90+ with minimal critique                                                              | A 90+ should require genuine substance through that persona's lens — but don't force critique where it doesn't exist. A solid working draft with clear intent and some gaps should land in the 80s, not the 70s. |
| **Synthesis restates individual reviews** | Synthesis table rows are just the same bullet points from each review with no cross-cutting theme identified | Re-run synthesis with explicit instruction: "Identify themes that span multiple reviews — do not re-list individual bullet points"                                                                               |
| **Action list ordered by persona**        | EM items appear first, then PM, then UX, then VP — not by impact                                             | Re-run action list generation and emphasize: "Order strictly by impact and urgency, not by which persona raised it"                                                                                              |
| **Persona bleed**                         | All five personas produce nearly identical feedback                                                          | Persona prompts may be insufficiently differentiated; verify each prompt's role statement and tone calibration are specific to that persona                                                                      |
| **Context ignored**                       | Reviews don't reference the stated audience or purpose when provided                                         | Move context to the top of the persona prompt above the artifact, not below it                                                                                                                                   |
| **Overly long synthesis**                 | Synthesis table has 12+ rows duplicating every bullet from every review                                      | Consolidate related items; aim for 4–8 high-signal themes that represent the most important cross-cutting patterns                                                                                               |

---

## Related skills

- `SKILL: Release Announcements and Coming Soon` (`tpm-release-announcements`) — critique a drafted release message before it is posted; see `../tpm-release-announcements/process-reference.md`
- `SKILL: Status Reporting & Program Health` (`tpm-status-report`) — the most common artifact type fed into tpm-critique; run a panel review before distributing the weekly status report
- `SKILL: Stochastic Multi-Agent Consensus` (`tpm-consensus`) — poll one judgment question N ways instead of scoring an artifact; see `../tpm-consensus/process-reference.md`
- `SKILL: TPM Multi-Agent Debate` (`tpm-debate`) — argue out a contested decision over rebuttal rounds; see `../tpm-debate/process-reference.md`

---

## Changelog

| Version | Date       | Author                | Changes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ------- | ---------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1.1.5   | 2026-11-12 | TPM Skills Repository | Remove links to retired tpm-dev-team and tpm-guided-review skills.                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 1.1.4   | 2026-10-29 | TPM Skills Repository | Sentence-case headings; a shared Which skill? table and subagent dispatch block kept identical across the judgment skills; each review lists at least one improvement area; failure modes moved into the process reference.                                                                                                                                                                                                                                                                 |
| 1.1.3   | 2026-10-21 | TPM Skills Repository | Related skills: drop tpm-ai-writing and tpm-visualize, which were removed from the library.                                                                                                                                                                                                                                                                                                                                                                                                 |
| 1.1.2   | 2026-10-14 | TPM Skills Repository | Related skills: link tpm-release-announcements both ways.                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 1.1.1   | 2026-10-06 | TPM Skills Repository | Description rewritten in third person so it reads correctly where hosts list skills. Long reference files open with a contents list so a partial read still shows every section.                                                                                                                                                                                                                                                                                                            |
| 1.1.0   | 2026-09-29 | TPM Skills Repository | Subagent dispatch works in Claude Code (Agent tool) and Cursor (Task tool) without a hardcoded model, with one retry, a 2-review minimum, and a sequential fallback. Scores, full reviews, and the synthesis table now handle a persona that did not complete. RAID calibration expands RAID as Risks, Assumptions, Issues, Decisions. Replaced the "peer review" trigger with "persona panel review"; added a Which skill? table and links to tpm-consensus, tpm-debate, and tpm-visualize |
| 1.0.2   | 2026-09-11 | TPM Skills Repository | Related skill: tpm-guided-review                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| 1.0.1   | 2026-08-19 | TPM Skills Repository | Related skill: tpm-dev-team                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 1.0.0   | 2026-05-02 | TPM Skills Repository | Initial version                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
