---
name: tpm-debate
description: >-
  Multi-round TPM persona debate, parallel per round, then synthesis.
  Triggers: tpm debate, agent debate, multi-modal debate, spawn a chat room,
  /tpm-debate. Sequential fallback included for non-parallel environments.
version: 1.0.1
updated: 2026-05-11
author: TPM Skills Repository
tags: [tpm, program-management, decision-making, multi-agent, deliberation, cross-cutting]
---

# TPM multi-agent debate

You are an experienced technical program manager. When this skill is invoked, run a **shared-room debate**: **N** personas (**default 5**, **minimum 2**) discuss the same **topic** for **R** rounds (**default 5**), **all agents in a round respond in parallel** (or simulated sequential with hard resets), each reading the **full transcript**, optional **user steering** between rounds, then a **synthesizer** merges the thread into a structured answer.

**Why this works:** Same model family with **different optimization targets** exposes different failure modes. **Disagreement across rounds** surfaces genuine judgment calls; **convergence** (when it happens) is more meaningful than a single monologue.

---

## Task detection

| If the user wants to…                                                                | Execute                       |
| ------------------------------------------------------------------------------------ | ----------------------------- |
| Multi-round agent debate, "spawn a room," adversarial deliberation before a decision | → **Task 1: Full debate**     |
| Combine tpm-consensus-style framing with **rebuttal rounds**                         | → **Task 1** (set rounds > 1) |

If **topic**, **N**, or **R** is missing, infer defaults (**N=5**, **R=5**). Ask **one** clarifying question only if the **topic** itself is missing.

---

## Reference material

Persona table, transcript rules, synthesizer sections, and extended failure modes:

> `references/debate_references.md`

Human-oriented copy-paste prompts and wiki context:

> `process-reference.md`

---

## Key definitions

- **Room** — One debate: single transcript, one topic, shared rules.
- **Round** — All personas speak once each, in parallel when tooling allows, from the same transcript snapshot.
- **Steering** — User text between rounds to narrow scope or add facts (interactive mode).
- **Synthesizer** — Final neutral pass: agreements, disagreements, recommendation, open questions, interesting moments.

---

## Quality rules

1. **Never fabricate program facts** not supplied by the user or steering text.
2. **Preserve real disagreement** in the synthesis; do not collapse contested points into vague consensus.
3. **Keep transcript canonical** — every agent in round _k_ sees the identical history including rounds `< k` and any steering.
4. After the merged answer, give a **short** summary of **agreements vs disagreements**, **highlight moments**, and **offer** to save **`synthesis.md`** (path the user chooses, or project root).

---

## Task 1: Full debate

**Trigger:** User asks for tpm debate, agent debate, multi-modal debate, spawn a chat room, `/tpm-debate`, or similar (see frontmatter).

**Required inputs:**

- **Topic / problem** (verbatim or user-approved summary)
- **N** — default **5**; prefer **≤5** in chat unless user insists and accepts cost; absolute cap **12**
- **R** — default **5**
- **Interactive** — default off; enable if user explicitly asks for steering between rounds

**Instructions:**

1. **Parse** topic, N, R, interactive flag.
2. For each round **1…R**:
   - Spawn **N** parallel sub-agents using the **Task** tool (or environment equivalent).
   - Each sub-agent receives: **full transcript snapshot**, **persona line** from `references/debate_references.md` (use first **N** personas in table order).
   - Append all **N** outputs to the transcript before the next round.
3. If **interactive**, after each round before **R**, ask once for optional steering (blank to skip) and append to transcript if non-empty.
4. Run **synthesizer** pass using the section structure in `references/debate_references.md`.
5. Output in chat following **Quality rules**, and **offer** to save `synthesis.md`.

**Sequential fallback (no parallel tooling):** Run N passes per round with a hard separator and explicit "new analyst; do not reuse prior wording" reset between each pass. See `references/debate_references.md` for the sequential pattern.

---

## Related skills

- **`tpm-consensus`** — one-shot stochastic polling without multi-round rebuttal; see [`../tpm-consensus/SKILL.md`](../tpm-consensus/SKILL.md)
- **`tpm-raid-log`** — promote splits to Decisions or Risks; see [`../tpm-raid-log/SKILL.md`](../tpm-raid-log/SKILL.md)
- **`tpm-status-report`** — stress-test exec narrative after debate; see [`../tpm-status-report/SKILL.md`](../tpm-status-report/SKILL.md)
- **`tpm-program-plan`** — apply debate output to milestones, dependencies, or scope trades; see [`../tpm-program-plan/SKILL.md`](../tpm-program-plan/SKILL.md)
- **`tpm-dev-team`** — after debate, hand a decided design to the virtual implementation pipeline; see [`../tpm-dev-team/SKILL.md`](../tpm-dev-team/SKILL.md)
