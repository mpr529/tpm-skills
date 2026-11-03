# Consensus reference

> Supporting reference for `tpm-consensus` agent skill.  
> Load when you need per-agent output schemas, framing presets, aggregation rules, or tool hints. Failure modes are in [`process-reference.md`](../process-reference.md#common-failure-modes).

## Contents

- Recommended tooling (when available)
- Parse rules (from user message)
- Framing variants (fixed set)
- Required structured output (each agent)
- Normalization before aggregation
- Aggregation definitions
- Final report checklist

---

## Recommended tooling (when available)

Prefer tools aligned with repository automation expectations:

| Capability                    | Typical tools                                                              |
| ----------------------------- | -------------------------------------------------------------------------- |
| Read codebase or docs         | `read`, `grep`, `glob`                                                     |
| Run checks or scripts         | `bash`                                                                     |
| Parallel independent analyses | Subagents: Claude Code **Agent** tool; Cursor **Task** tool (omit `model`) |
| Persist report                | `write` / editor `apply_patch` (per host environment)                      |

Dispatch, retry, minimum-success, and sequential-fallback rules live in `SKILL.md` § Subagent dispatch.

---

## Parse rules (from user message)

| Input                  | Rule                                                                                                                                           |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| **Problem / question** | Required; quote it verbatim in the report header                                                                                               |
| **N**                  | Default **3**. User may say “poll 2 agents”, “N=2”, etc. Cap: [`SKILL.md` Quality rule 1](../SKILL.md#quality-rules)                           |
| **Output format**      | Infer from request: rankings, recommendation + caveats, go/no-go, pros/cons table, risk list, etc. If unclear, ask **one** clarifying question |
| **Save path**          | Default offer: `tpm-consensus-[YYYY-MM-DD].md` in workspace root (add `-2`, `-3` if taken); honor user path if given                           |

---

## Framing variants (fixed set)

Assign exactly one line per agent run, appended **after** the shared context block:

| Agent index | Framing line                                                                                                                                |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| 1           | You are the **skeptical** reviewer: prioritize risks, failure modes, and hidden assumptions.                                                |
| 2           | You are the **constructive** reviewer: prioritize viable paths, mitigations, and stakeholder alignment.                                     |
| 3           | You are the **neutral** reviewer: make trade-offs explicit; do not optimize for optimism or pessimism.                                      |
| 4           | You are the **stakeholder-centric** reviewer: prioritize customer and sponsor outcomes, communication risk, and cross-functional alignment. |
| 5           | You are the **execution-focused** reviewer: prioritize delivery feasibility, sequencing, ownership, and operational sustainment.            |

Use indices **1…N** in order. For **N=2**, use indices 1 and 2 only; for **N=3**, use 1–3; for **N=4**, use 1–4. Above **5** (an explicit cap override), start again at index 1: agent 6 uses framing 1, agent 7 framing 2, and so on.

---

## Required structured output (each agent)

Each parallel (or sequential) run must return **only** these sections, in order:

1. **`## Structured findings`**
   - **Top conclusion** — one sentence
   - **Ranked or ordered list** — as required by the user’s output format (minimum 3 bullets if open-ended analysis)
   - **Key risks or unknowns** — 2–5 bullets
2. **`## Confidence`** — High / Medium / Low with one sentence why
3. **`## If wrong`** — One bullet: what evidence would change the answer

This schema makes cross-run diffing mechanical.

---

## Normalization before aggregation

- Strip near-duplicate bullets (same claim, different wording) into **one theme**; keep a representative phrasing.
- Map **go/no-go** answers to `{Go, No-go, Conditional}` for mode counting.
- For **rankings**, compare **top-1** and **top-2** sets; treat order inversion inside top-2 as a **split** if rationales conflict.

---

## Aggregation definitions

| Concept                 | Operational rule                                                                                                                                                                                                                                         |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Consensus (mode)**    | Same theme or same discrete choice appears in **more than N/2** completed runs after normalization (2/2, 2/3, 3/4, 3/5)                                                                                                                                  |
| **Split**               | A **decision-relevant** dimension (not tone) where no position has a strict majority: ties (2/4 vs 2/4, 1/2 vs 1/2) and positions backed by 2 or more runs but not more than N/2. Document each position with its count and agent index or framing label |
| **Outlier**             | A substantive bullet or option appears in **exactly 1/N** runs, is not a position in a split, and is not a trivial restatement of a consensus theme                                                                                                      |
| **Raw ideas**           | Count bullets across all runs before deduplication                                                                                                                                                                                                       |
| **Deduplicated themes** | Count after merging synonymous bullets                                                                                                                                                                                                                   |

---

## Final report checklist

- [ ] Header: topic, date, **N**, output format
- [ ] Metrics: `Agents polled: N | Raw ideas: x | Deduplicated themes: y`
- [ ] **Consensus** section with agreement counts, strict majority only (e.g. 5/5, 4/5, 3/5, 3/3, 2/3)
- [ ] **Splits** with suggested resolution (data, spike, exec decision)
- [ ] **Outliers** with validate / adopt / discard next step
- [ ] **Executive synthesis** (3–6 sentences)
- [ ] **Recommended next steps** with owners and timeboxes where the shared context names them
- [ ] Offer **`tpm-consensus-[YYYY-MM-DD].md`** write if user has not declined
