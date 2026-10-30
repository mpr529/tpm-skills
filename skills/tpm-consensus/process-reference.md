# tpm-consensus — process reference

> **Format:** TPM Process Reference (prompt-template / wiki variant)
> For the agent skill used in Claude Code and Cursor, see [SKILL.md](SKILL.md).

**Version:** 1.4.0
**Category:** Leadership & Influence
**PDLC Phases:** All phases
**Skill tier:** Advanced
**AI-boost type:** Decision support · Strategic analysis · Quality review · Deliberation

---

## Purpose

This skill describes how to use **stochastic multi-agent consensus**: run the same program question through **N** independent analyses (default **3**, maximum **5**), each with identical context and **slightly different framing**, then **aggregate** results into consensus (strict majority), genuine **splits** (no majority), and **outliers** (ideas only one agent surfaced).

Why it matters for TPM work: a single LLM pass can overfit to one narrative. Parallel runs exploit sampling variation—similar to polling multiple reviewers. **Mode** dampens one-off hallucinations and idiosyncratic bias. **Splits** flag where experts would disagree and where you need a human decision. **Outliers** capture creative or tail risks a single run often drops.

**Primary deliverable:** A structured **consensus report** (markdown) suitable for attaching to a decision log, RAID discussion, or leadership brief, with an optional save to a dated file, `tpm-consensus-[YYYY-MM-DD].md`, in the working directory.

---

## When to use this skill

- Ranking options (vendors, milestones, cut lines, sequencing) when the trade space is nuanced
- Strategic or architecture-adjacent questions with no single “right” answer
- **Hallucination-sensitive** synthesis where you want independent corroboration before acting
- Situations where you explicitly want **high-variance ideas** before converging
- After initial analysis, when you want a **second line of defense** before committing in status or RAID

Use `tpm-critique` instead to score a finished artifact before you send it, and `tpm-debate` when the decision is contested enough to need rebuttal rounds. The routing table is in [SKILL.md — Which skill?](SKILL.md#which-skill).

---

## Definitions

| Term                 | Definition                                                                                                                                 |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| **Agent run**        | One independent end-to-end analysis of the same problem, produced under one framing variant                                                |
| **Framing variant**  | A small change to role or emphasis in the prompt (e.g. skeptical vs. opportunity-seeking) while keeping facts and constraints identical    |
| **Consensus (mode)** | The recommendation, ranking, or conclusion that a **strict majority** (more than N/2) of completed runs align on after normalizing wording |
| **Split**            | A decision-relevant dimension with **no strict majority**, including ties; signals a judgment call or missing data                         |
| **Outlier**          | A substantive idea or risk raised by **exactly one** agent; treat as hypothesis until validated                                            |
| **Raw idea**         | A bullet-level claim from an agent; used for deduplication counts before aggregation                                                       |

---

## Framework: execution outline

1. **Parse the request** — problem statement, **N**, desired output shape (ranking, recommendation, pros/cons, go/no-go, etc.), and any hard constraints or evidence the agents must use.
2. **Freeze shared context** — one canonical context block (facts, links, dates, scope). All N runs consume the **same** block; only the framing line differs.
3. **Run N independent analyses** — parallel subagents where the host supports them, sequential passes with a "new analyst" reset where it does not.
4. **Normalize and aggregate** — map each run's outputs to a common schema, then identify consensus, splits, and outliers and count raw ideas and deduplicated themes.
5. **Report** — produce the consensus report and offer to save it.

The agent's steps, N limits, and save rules are in [SKILL.md — Task 1](SKILL.md#task-1-full-consensus-run) and [SKILL.md — Subagent dispatch](SKILL.md#subagent-dispatch). Framing presets, the per-run output schema, aggregation rules, and the report checklist are in [`references/consensus_references.md`](references/consensus_references.md).

---

## Consensus report

The report's section order is in [SKILL.md — Task 1](SKILL.md#task-1-full-consensus-run) step 7, and the item-by-item checklist is in [`references/consensus_references.md` — Final report checklist](references/consensus_references.md#final-report-checklist). A good report reads as one decision aid: what most runs agreed on, what is contested and what would settle it, and which single-run ideas deserve a follow-up.

---

## Quality standards

The pass/fail rules the agent applies are in [SKILL.md — Quality rules](SKILL.md#quality-rules). When you review a report by hand, also check that each consensus item rests on the supplied shared context rather than agreement on vague wording (see **Hollow mode** below).

---

## AI usage guide

### Task A — Full stochastic consensus (agent-capable IDE)

**When:** You use Claude Code (**Agent** tool), Cursor (**Task** tool), or another environment that can spawn parallel subagents.

**Prompt template:**

```
You are a technical program manager. Run stochastic multi-agent consensus on this question.

Shared context (identical for every agent — do not alter facts):
[paste context]

Question to analyze:
[paste question]

Parameters:
- N = [2–5; default 3; more than 5 only if I explicitly override the cap]
- Output shape each agent must use: [ranked list | recommendation + caveats | go/no-go + conditions | other]

Instructions:
1. Spawn N parallel sub-agents. Each gets the same shared context plus ONE of these framing lines only (use Agent 1…N in order; wording must match `references/consensus_references.md`):
   - Agent 1: You are the **skeptical** reviewer: prioritize risks, failure modes, and hidden assumptions.
   - Agent 2: You are the **constructive** reviewer: prioritize viable paths, mitigations, and stakeholder alignment.
   - Agent 3: You are the **neutral** reviewer: make trade-offs explicit; do not optimize for optimism or pessimism.
   - Agent 4: You are the **stakeholder-centric** reviewer: prioritize customer and sponsor outcomes, communication risk, and cross-functional alignment.
   - Agent 5: You are the **execution-focused** reviewer: prioritize delivery feasibility, sequencing, ownership, and operational sustainment.
   (If N=2, use Agent 1 and Agent 2 only; if N=3, use 1–3; if N=4, use 1–4. Above 5, start again at Agent 1: Agent 6 uses Agent 1's line.)
2. Require each agent to output ONLY the structured sections defined in the tpm-consensus reference schema.
3. Merge: consensus (strict majority, more than N/2), splits (no majority, including ties), outliers (one run); add metrics line (agents polled, raw ideas, deduplicated themes).
4. Offer to save the full report as tpm-consensus-[YYYY-MM-DD].md in [path or project root].
```

---

### Task B — Sequential consensus (chat / no parallel agents)

**When:** Single-thread chat (e.g. claude.ai) where you cannot spawn sub-agents.

**Prompt template:**

```
You are a technical program manager. Simulate N independent analyses sequentially (N = 2–5; default 3; more than 5 only if I explicitly override the cap).

Shared context:
[paste once]

Question:
[paste]

For EACH pass 1…N:
- Before Pass 1: state you are a fresh analyst; use only the shared context.
- Before Pass 2 through Pass N: output a hard separator line, then: "New analyst; do not reuse prior pass wording, numbering, or conclusions; derive this pass only from the shared context above."
- Apply framing in order: Pass 1 — skeptical | Pass 2 — constructive | Pass 3 — neutral | Pass 4 — stakeholder-centric | Pass 5 — execution-focused
(For N=2, run Pass 1 and Pass 2 only; for N=3, through Pass 3; stop after Pass N. Above 5, start again at Pass 1's framing.)

After all N structured outputs, aggregate: consensus (more than N/2 passes agree), splits (no majority, including ties), outliers (one pass only), and the metrics line.
End with a one-page consensus report. Use the same section headings each pass.
```

---

### Task C — Decision pre-read before RAID or status

**When:** You need defensible language for a RAID entry or status report without yet committing.

**Prompt template:**

```
Run tpm-consensus (default N=3, up to N=5) on whether we should [decision]. Context: [RAID excerpt or plan excerpt].

Output: consensus recommendation, minority views, and 2–3 sentences suitable for a RAID Decision draft or status "awaiting decision" callout—no invented stakeholders or dates.
```

---

### Task D — Option ranking with explicit ties

**When:** Comparing 3–6 options (tools, dates, vendors, milestone orders).

**Prompt template:**

```
Shared context: [constraints and scoring dimensions]

Options to rank: [list]

Run tpm-consensus (default N=3, up to N=5). Each agent returns a ranked table (rank, option, one-line rationale) plus bottom pick with reason.

Aggregate: modal top-2, any rank inversions (splits), and outlier options that only one agent put in top 2.
```

---

## Common failure modes

| Failure mode                 | Signs                                                              | Corrective action                                                                                                                                        |
| ---------------------------- | ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Context drift**            | Each “agent” was given different facts                             | Freeze one context block; diff before running                                                                                                            |
| **Fake consensus**           | “All agree” but outputs are vague paraphrases                      | Require structured fields; demand disagreement if evidence is thin                                                                                       |
| **N > 5 without reason**     | Diminishing returns, cost noise; user asked for more than 5 agents | Cap at 5 unless the user explicitly overrides it, per [SKILL.md — Quality rules](SKILL.md#quality-rules); offer a second wave with new context if needed |
| **Outliers ignored**         | Single-agent risks dropped silently                                | Log outliers in RAID or follow-up list with owner                                                                                                        |
| **Splits buried**            | Report reads like a single opinion                                 | Pull splits to their own section with resolution path                                                                                                    |
| **Sequential contamination** | Pass 2 copies phrasing from Pass 1                                 | Use hard separators: “New analyst; do not reuse prior wording”                                                                                           |
| **Hollow mode**              | High agreement on vague phrases ("communicate more")               | Demand one concrete artifact per consensus bullet                                                                                                        |
| **Framing drives facts**     | Skeptical run invents failures not in context                      | Re-ground all runs; forbid new factual claims not in shared context                                                                                      |
| **Outlier spam**             | Single agent lists dozens of micro-points                          | Cap the outlier list to the top 5 by impact; put the rest in an appendix                                                                                 |
| **Tool mismatch**            | No parallel subagent tool in the host                              | Use the sequential fallback in [SKILL.md — Subagent dispatch](SKILL.md#subagent-dispatch)                                                                |

---

## Related skills

- `SKILL: Status Reporting & Program Health` — consensus output can tighten exec summaries and RAG rationale; see `../tpm-status-report/process-reference.md`
- `SKILL: RAID Log Management` — splits and outliers seed Risks, Issues, or Decisions; see `../tpm-raid-log/process-reference.md`
- `SKILL: Build a Program Plan` — use consensus for milestone sequencing or dependency calls; see `../tpm-program-plan/process-reference.md`
- `SKILL: TPM Multi-Agent Debate` — when consensus returns a split, deliberate on that dimension with rebuttal rounds; see `../tpm-debate/process-reference.md`
- `SKILL: TPM Review Panel` — score a finished artifact through five reviewer personas instead of polling a question; see `../tpm-critique/process-reference.md`

---

## Changelog

| Version | Date       | Author                | Changes                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ------- | ---------- | --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1.4.0   | 2026-10-29 | TPM Skills Repository | The N=5 cap needs an explicit user override recorded in the report header, and the steps and templates allow it; the synthesis must name a consensus item and an outlier; splits and outliers carry a resolution or next step; subagents use the host default model; failure modes moved into the process reference.                                                                                                                           |
| 1.3.1   | 2026-10-06 | TPM Skills Repository | Description rewritten in third person so it reads correctly where hosts list skills. Long reference files open with a contents list so a partial read still shows every section.                                                                                                                                                                                                                                                               |
| 1.3.0   | 2026-09-29 | TPM Skills Repository | Consensus now needs a strict majority (more than N/2); ties and sub-majority positions are splits. Subagent dispatch works in Claude Code (Agent tool) and Cursor (Task tool) with one retry, a 2-run minimum, and a sequential fallback. Report saves to a dated `tpm-consensus-[YYYY-MM-DD].md` instead of overwriting `consensus_report.md`. Added a Which skill? table, specific trigger phrases, and links to tpm-debate and tpm-critique |
| 1.2.0   | 2026-05-06 | TPM Skills Repository | Task A framing aligned with agent reference; Task B explicit per-pass reset; duplicate related-skill entry removed                                                                                                                                                                                                                                                                                                                             |
| 1.1.0   | 2026-05-06 | TPM Skills Repository | Maximum parallel analyses increased from 3 to 5 (default remains 3); framing presets extended                                                                                                                                                                                                                                                                                                                                                  |
| 1.0.0   | 2026-05-05 | TPM Skills Repository | Initial publication                                                                                                                                                                                                                                                                                                                                                                                                                            |
