# SKILL: Stochastic Multi-Agent Consensus (TPM)

> **Format:** TPM Process Reference (prompt-template / wiki variant)
> For the Claude Code / Cursor / Claude Desktop agent skill version, see `SKILL.md`

**Version:** 1.2.0
**Category:** Leadership & Influence
**PDLC Phases:** All phases
**Skill tier:** Advanced
**AI-boost type:** Decision support · Strategic analysis · Quality review · Deliberation

---

## Purpose

This skill describes how to use **stochastic multi-agent consensus**: run the same program question through **N** independent analyses (default **3**, maximum **5**), each with identical context and **slightly different framing**, then **aggregate** results into consensus (mode), genuine **splits** (judgment disagreements), and **outliers** (ideas only one agent surfaced).

Why it matters for TPM work: a single LLM pass can overfit to one narrative. Parallel runs exploit sampling variation—similar to polling multiple reviewers. **Mode** dampens one-off hallucinations and idiosyncratic bias. **Splits** flag where experts would disagree and where you need a human decision. **Outliers** capture creative or tail risks a single run often drops.

**Primary deliverable:** A structured **consensus report** (markdown) suitable for attaching to a decision log, RAID discussion, or leadership brief, with an optional save to `consensus_report.md` in the working directory.

---

## When to use this skill

- Ranking options (vendors, milestones, cut lines, sequencing) when the trade space is nuanced
- Strategic or architecture-adjacent questions with no single “right” answer
- **Hallucination-sensitive** synthesis where you want independent corroboration before acting
- Situations where you explicitly want **high-variance ideas** before converging
- After initial analysis, when you want a **second line of defense** before committing in status or RAID

---

## Definitions

| Term                 | Definition                                                                                                                              |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| **Agent run**        | One independent end-to-end analysis of the same problem, produced under one framing variant                                             |
| **Framing variant**  | A small change to role or emphasis in the prompt (e.g. skeptical vs. opportunity-seeking) while keeping facts and constraints identical |
| **Consensus (mode)** | The recommendation, ranking, or conclusion that **≥2 of N** agent runs align on after normalizing wording                               |
| **Split**            | A dimension where agent runs **materially disagree** (not wording-only); signals a judgment call or missing data                        |
| **Outlier**          | A substantive idea or risk raised by **exactly one** agent; treat as hypothesis until validated                                         |
| **Raw idea**         | A bullet-level claim from an agent; used for deduplication counts before aggregation                                                    |

---

## Framework: execution outline

1. **Parse the request** — problem statement, **N** (default 3, cap 5), desired output shape (ranking, recommendation, pros/cons, go/no-go, etc.), and any hard constraints or evidence the agents must use.
2. **Freeze shared context** — one canonical context block (facts, links, dates, scope). All N runs consume the **same** block; only the framing paragraph differs.
3. **Run N independent analyses** — in agent-capable environments, use parallel sub-agents; in chat-only environments, run N sequential passes with explicit “forget prior numbering; fresh analysis” instructions and different framings.
4. **Normalize** — map each run’s key outputs to a common schema (see reference file) before comparing.
5. **Aggregate** — identify mode, splits, outliers; count raw ideas and **deduplicated** themes.
6. **Report** — produce the consensus report structure; offer to write `consensus_report.md`.

Full field schemas, framing presets, and failure modes: see `references/consensus_references.md` (supporting reference for the agent skill).

---

## Consensus report schema (summary)

The final document should include:

| Section                    | Purpose                                                                                                    |
| -------------------------- | ---------------------------------------------------------------------------------------------------------- |
| **Header**                 | Program or topic, date, N agents polled, shared context version (one line)                                 |
| **Executive synthesis**    | 3–6 sentences: what most agents agree on, what is contested, what surprised you                            |
| **Consensus (mode)**       | Bullet list of stable conclusions or top-ranked options with **agreement count** (e.g. 5/5, 4/5, 3/3, 2/3) |
| **Splits**                 | Table or bullets: topic / Agent positions / What would resolve it (data, exec call, spike)                 |
| **Outliers**               | Ideas from a single agent worth validation or explicit rejection                                           |
| **Metrics line**           | e.g. `Agents polled: N                                                                                     | Raw ideas: [n] | Deduplicated themes: [m]` |
| **Recommended next steps** | Owners and timeboxes where possible                                                                        |

Optional file: **`consensus_report.md`** in the project root or path the user specifies.

---

## Quality standards

A consensus exercise meets the bar when:

- **N is explicit** in the report (and respects default 3 / max 5 unless the tooling environment enforces otherwise).
- **Shared context is identical** across runs; framing differs only in perspective, not in facts invented for one run.
- **Consensus is evidence-backed** — agents cite the same supplied context; “mode” is not mere wording overlap on empty claims.
- **Splits name the disagreement**, not “agents differ”; each split ties to a decision or missing input.
- **Outliers are labeled** and paired with a validation step or explicit discard rationale.
- **Counts** (raw ideas, deduplicated themes) appear in the metrics line.
- **No false unanimity** — minority coalitions are surfaced with counts (e.g. 2/3 vs 1/3, or 3/5 vs 2/5), not vague “consensus” without qualification.

---

## AI usage guide

### Task A — Full stochastic consensus (agent-capable IDE)

**When:** You use Claude Code, Cursor, or another environment that can spawn parallel sub-agents with the **Task** tool (or equivalent).

**Prompt template:**

```
You are a technical program manager. Run stochastic multi-agent consensus on this question.

Shared context (identical for every agent — do not alter facts):
[paste context]

Question to analyze:
[paste question]

Parameters:
- N = [2–5; default 3; never more than 5]
- Output shape each agent must use: [ranked list | recommendation + caveats | go/no-go + conditions | other]

Instructions:
1. Spawn N parallel sub-agents. Each gets the same shared context plus ONE of these framing lines only (use Agent 1…N in order; wording must match `references/consensus_references.md`):
   - Agent 1: You are the **skeptical** reviewer: prioritize risks, failure modes, and hidden assumptions.
   - Agent 2: You are the **constructive** reviewer: prioritize viable paths, mitigations, and stakeholder alignment.
   - Agent 3: You are the **neutral** reviewer: make trade-offs explicit; do not optimize for optimism or pessimism.
   - Agent 4: You are the **stakeholder-centric** reviewer: prioritize customer and sponsor outcomes, communication risk, and cross-functional alignment.
   - Agent 5: You are the **execution-focused** reviewer: prioritize delivery feasibility, sequencing, ownership, and operational sustainment.
   (If N=2, use Agent 1 and Agent 2 only; if N=3, use 1–3; if N=4, use 1–4.)
2. Require each agent to output ONLY the structured sections defined in the tpm-consensus reference schema.
3. Merge: consensus (mode), splits, outliers; add metrics line (agents polled, raw ideas, deduplicated themes).
4. Offer to save the full report as consensus_report.md in [path or project root].
```

---

### Task B — Sequential consensus (chat / no parallel agents)

**When:** Single-thread chat (e.g. claude.ai) where you cannot spawn sub-agents.

**Prompt template:**

```
You are a technical program manager. Simulate N independent analyses sequentially (N = 2–5; default 3).

Shared context:
[paste once]

Question:
[paste]

For EACH pass 1…N:
- Before Pass 1: state you are a fresh analyst; use only the shared context.
- Before Pass 2 through Pass N: output a hard separator line, then: "New analyst; do not reuse prior pass wording, numbering, or conclusions; derive this pass only from the shared context above."
- Apply framing in order: Pass 1 — skeptical | Pass 2 — constructive | Pass 3 — neutral | Pass 4 — stakeholder-centric | Pass 5 — execution-focused
(For N=2, run Pass 1 and Pass 2 only; for N=3, through Pass 3; stop after Pass N.)

After all N structured outputs, aggregate: mode, splits, outliers, and the metrics line.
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

| Failure mode                 | Signs                                         | Corrective action                                                          |
| ---------------------------- | --------------------------------------------- | -------------------------------------------------------------------------- |
| **Context drift**            | Each “agent” was given different facts        | Freeze one context block; diff before running                              |
| **Fake consensus**           | “All agree” but outputs are vague paraphrases | Require structured fields; demand disagreement if evidence is thin         |
| **N > 5 without reason**     | Diminishing returns, cost noise               | Cap at 5 unless human TPM explicitly overrides policy in the report header |
| **Outliers ignored**         | Single-agent risks dropped silently           | Log outliers in RAID or follow-up list with owner                          |
| **Splits buried**            | Report reads like a single opinion            | Pull splits to their own section with resolution path                      |
| **Sequential contamination** | Pass 2 copies phrasing from Pass 1            | Use hard separators: “New analyst; do not reuse prior wording”             |

---

## Related skills

- `SKILL: Status Reporting & Program Health` — consensus output can tighten exec summaries and RAG rationale; see `../tpm-status-report/process-reference.md`
- `SKILL: RAID Log Management` — splits and outliers seed Risks, Issues, or Decisions; see `../tpm-raid-log/process-reference.md`
- `SKILL: Build a Program Plan` — use consensus for milestone sequencing or dependency calls; see `../tpm-program-plan/process-reference.md`

---

## Changelog

| Version | Date       | Author | Changes                                                                                                            |
| ------- | ---------- | ------ | ------------------------------------------------------------------------------------------------------------------ |
| 1.2.0   | 2026-05-06 | —      | Task A framing aligned with agent reference; Task B explicit per-pass reset; duplicate related-skill entry removed |
| 1.1.0   | 2026-05-06 | —      | Maximum parallel analyses increased from 3 to 5 (default remains 3); framing presets extended                      |
| 1.0.0   | 2026-05-05 | —      | Initial publication                                                                                                |
