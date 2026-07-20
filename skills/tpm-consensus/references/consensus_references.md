# Consensus reference

> Supporting reference for `tpm-consensus` agent skill.  
> Load when you need aggregation rules, tool hints, or extended failure modes.  
> For per-agent output schemas and framing presets, see [`consensus-agents.md`](../../../agents/consensus-agents.md).

---

## Recommended tooling (when available)

Prefer tools aligned with repository automation expectations:

| Capability | Typical tools |
|------------|----------------|
| Read codebase or docs | `read`, `grep`, `glob` |
| Run checks or scripts | `bash` |
| Parallel independent analyses | `task` (sub-agents), `generalPurpose` or `explore` as appropriate |
| Persist report | `write` / editor `apply_patch` (per host environment) |

If a tool is unavailable, fall back to **sequential** simulated passes (see process reference Task B).

---

## Parse rules (from user message)

| Input | Rule |
|-------|------|
| **Problem / question** | Required; quote it verbatim in the report header |
| **N** | Default **3**. User may say “poll 2 agents”, “N=2”, etc. **Maximum 5** for this skill unless the TPM explicitly documents an exception in the report |
| **Output format** | Infer from request: rankings, recommendation + caveats, go/no-go, pros/cons table, risk list, etc. If unclear, ask **one** clarifying question |
| **Save path** | Default offer: `consensus_report.md` in workspace root; honor user path if given |

---

## Framing variants (fixed set)

Extracted to [`consensus-agents.md`](../../../agents/consensus-agents.md) -- see the **Framing variants** section there.

---

## Required structured output (each agent)

Extracted to [`consensus-agents.md`](../../../agents/consensus-agents.md) -- see the **Required structured output** section there.

---

## Normalization before aggregation

- Strip near-duplicate bullets (same claim, different wording) into **one theme**; keep a representative phrasing.
- Map **go/no-go** answers to `{Go, No-go, Conditional}` for mode counting.
- For **rankings**, compare **top-1** and **top-2** sets; treat order inversion inside top-2 as a **split** if rationales conflict.

---

## Aggregation definitions

| Concept | Operational rule |
|---------|-------------------|
| **Consensus (mode)** | Same theme or same discrete choice appears in **≥2/N** runs after normalization |
| **Split** | Material conflict on a **decision-relevant** dimension (not tone). Document each position by agent index or framing label |
| **Outlier** | A substantive bullet or option appears in **exactly 1/N** runs and is not a trivial restatement of a consensus theme |
| **Raw ideas** | Count bullets across all runs before deduplication |
| **Deduplicated themes** | Count after merging synonymous bullets |

---

## Final report checklist

- [ ] Header: topic, date, **N**, output format
- [ ] Metrics: `Agents polled: N | Raw ideas: x | Deduplicated themes: y`
- [ ] **Consensus** section with agreement counts (e.g. 5/5, 4/5, 3/3, 2/3)
- [ ] **Splits** with suggested resolution (data, spike, exec decision)
- [ ] **Outliers** with validate / adopt / discard next step
- [ ] **Executive synthesis** (3–6 sentences)
- [ ] Offer **`consensus_report.md`** write if user has not declined

---

## Extended failure modes

| Failure mode | Signs | Corrective action |
|--------------|-------|---------------------|
| **Hollow mode** | High agreement on vague phrases (“communicate more”) | Demand one concrete artifact per consensus bullet |
| **Framing drives facts** | Skeptical run invents failures not in context | Re-ground all runs; forbid new factual claims not in shared context |
| **Outlier spam** | Single agent lists dozens of micro-points | Cap outlier list to top 5 by impact; rest as appendix |
| **Wrong N** | User asked for **more than 5** agents | Respond: skill caps at 5; note in report; offer second wave with new context if needed |
| **Tool mismatch** | `task` unavailable | Switch to sequential Task B pattern from process reference |

---

## Related skills (agent paths)

- [`tpm-status-report`](../../tpm-status-report/SKILL.md) — consume consensus for exec summary or RAG narrative
- [`tpm-raid-log`](../../tpm-raid-log/SKILL.md) — log splits as decisions/issues, outliers as risks
- [`tpm-program-plan`](../../tpm-program-plan/SKILL.md) — use consensus for milestone or dependency judgment
