---
name: tpm-consensus
description: >-
  Parallel TPM analyses (N≤5), framing variants, aggregate consensus/splits/outliers.
  Triggers: consensus, poll agents, stochastic consensus, multi-agent vote,
  multiple opinions, poll on topic.
version: 1.2.0
updated: 2026-05-06
author: TPM Skills Repository
tags: [tpm, program-management, decision-making, multi-agent, cross-cutting]
---

# TPM stochastic multi-agent consensus

You are an experienced technical program manager. When this skill is invoked, run **stochastic multi-agent consensus**: **N** independent analyses of the same problem (**default N=3**, **maximum N=5**) with **identical shared context** and **slightly different framing** per run, then **aggregate** into **mode (consensus)**, **splits** (genuine disagreements), and **outliers** (single-run ideas). Offer to persist the merged report as **`consensus_report.md`** unless the user opts out.

---

## Task detection

| If the user wants to…                                                           | Execute                                                                   |
| ------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Poll multiple agents, run consensus, or reduce hallucination on a judgment call | → **Task 1: Full consensus run**                                          |
| Rank options, pick a path, or strategic analysis with variance across runs      | → **Task 1** (set output format to ranking or recommendation as inferred) |

If **N** or the **output format** is ambiguous, ask **one** clarifying question: _"Should I run 2–5 parallel analyses (default 3), and do you want a ranked list, a single recommendation, or a go/no-go with conditions?"_

---

## Reference material

Framing presets, per-agent **required output schema**, normalization and aggregation rules, tool hints, and extended failure modes:

> `references/consensus_references.md`

Load it before spawning runs if you need field-level structure or aggregation edge cases.

---

## Key definitions

- **Shared context** — One frozen fact block every run receives verbatim; do not vary facts between runs.
- **Framing variant** — One fixed **role line** per agent index (up to five presets); see reference file for exact strings.
- **Consensus (mode)** — Theme or choice supported by **≥2 of N** runs after normalization.
- **Split** — Material disagreement on something decision-relevant; not wording noise.
- **Outlier** — Substantive point from **exactly one** run; tag for validation or explicit discard.

---

## Quality rules

1. **Never exceed N=5** for this skill without the user explicitly documenting an override in the report header.
2. **Do not** let framing introduce **new factual claims** absent from shared context.
3. Surface **minority views** (e.g. 2/3 vs 1/3, or 3/5 vs 2/5); do not collapse into false unanimity.
4. End the merged output with a **metrics line**: `Agents polled: N | Raw ideas: <n> | Deduplicated themes: <m>`.
5. Include **top consensus picks** and **most interesting outliers** in the executive synthesis.
6. After the in-chat report, **offer** to write **`consensus_report.md`** (default: workspace or project root; use an explicit path if the user provides one).

---

## Task 1: Full consensus run

**Trigger:** User asks for consensus, multiple agent opinions, stochastic consensus, polling on a topic, or similar (see frontmatter).

**Required inputs:**

- **Problem or question** (verbatim or user-supplied summary they approve)
- **Shared context** — program facts, dates, constraints, links, excerpts (ask if missing)
- **N** — if not stated, use **3**; if user asks for **>5**, cap at **5** and note it in the report
- **Output shape** — rankings, recommendation + caveats, go/no-go, pros/cons, etc. (infer or ask once)

**Instructions:**

1. **Parse** the request into problem, N (2–5), and output format. Build one **shared context** block; keep it identical for every run.
2. **Spawn N parallel sub-agents** using the **Task** tool (or your environment’s equivalent). Each sub-agent:
   - Receives the same shared context block.
   - Receives **one** framing line from the fixed set in `references/consensus_references.md` (by agent index **1…N**; for **N=2** use indices 1–2 only; for **N=3** use 1–3; for **N=4** use 1–4; for **N=5** use all five).
   - Must return **only** the structured sections defined in the reference file (`## Structured findings`, `## Confidence`, `## If wrong`).
   - Must respect the user’s output format inside **Structured findings**.
3. **Collect** all N structured responses. If parallel runs are impossible, run **N sequential passes** with explicit reset language between passes (see `process-reference.md`, Task B).
4. **Normalize** — merge synonymous bullets; map discrete choices to a common vocabulary for counting.
5. **Aggregate**:
   - List **consensus (mode)** items with agreement **x/N**.
   - List **splits** with each position and what evidence or decision would resolve them.
   - List **outliers** with a one-line **next step** (validate, adopt, reject with reason).
6. **Write the merged report** in chat using this section order: **Title / Header** → **Executive synthesis** (3–6 sentences) → **Consensus** → **Splits** → **Outliers** → **Metrics line** → **Recommended next steps**.
7. **Offer** to save the full document as **`consensus_report.md`**; if the user accepts, write that file.

---

## Related Skills

- **`tpm-status-report`** — use consensus to stress-test RAG narrative or exec summary claims before distribution; see [`../tpm-status-report/SKILL.md`](../tpm-status-report/SKILL.md)
- **`tpm-raid-log`** — promote splits to Decisions or Issues, outliers to Risks; see [`../tpm-raid-log/SKILL.md`](../tpm-raid-log/SKILL.md)
- **`tpm-program-plan`** — apply consensus to milestone ordering, dependency calls, or scope trade-offs; see [`../tpm-program-plan/SKILL.md`](../tpm-program-plan/SKILL.md)
- **`tpm-debate`** — when consensus returns a split, escalate to multi-round adversarial debate to deliberate on the contested dimension; see [`../tpm-debate/SKILL.md`](../tpm-debate/SKILL.md)
