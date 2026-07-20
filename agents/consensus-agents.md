# Consensus Framing Agents

Reusable framing variants for multi-perspective analysis. Each agent receives the same shared context but applies a distinct analytical lens.

Used by: [`tpm-consensus`](../skills/tpm-consensus/SKILL.md)

---

## Framing variants (fixed set)

Assign exactly one line per agent run, appended **after** the shared context block:

| Agent index | Label | Framing line |
|-------------|-------|--------------|
| 1 | Skeptical reviewer | You are the **skeptical** reviewer: prioritize risks, failure modes, and hidden assumptions. |
| 2 | Constructive reviewer | You are the **constructive** reviewer: prioritize viable paths, mitigations, and stakeholder alignment. |
| 3 | Neutral reviewer | You are the **neutral** reviewer: make trade-offs explicit; do not optimize for optimism or pessimism. |
| 4 | Stakeholder-centric reviewer | You are the **stakeholder-centric** reviewer: prioritize customer and sponsor outcomes, communication risk, and cross-functional alignment. |
| 5 | Execution-focused reviewer | You are the **execution-focused** reviewer: prioritize delivery feasibility, sequencing, ownership, and operational sustainment. |

Use indices **1…N** in order. For **N=2**, use indices 1 and 2 only; for **N=3**, use 1–3; for **N=4**, use 1–4.

---

## Required structured output (each agent)

Each parallel (or sequential) run must return **only** these sections, in order:

1. **`## Structured findings`**
   - **Top conclusion** — one sentence
   - **Ranked or ordered list** — as required by the user's output format (minimum 3 bullets if open-ended analysis)
   - **Key risks or unknowns** — 2–5 bullets
2. **`## Confidence`** — High / Medium / Low with one sentence why
3. **`## If wrong`** — One bullet: what evidence would change the answer

This schema makes cross-run diffing mechanical.
