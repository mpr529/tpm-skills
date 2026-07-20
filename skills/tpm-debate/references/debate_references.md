# TPM Debate reference

> Supporting reference for `tpm-debate` agent skill.  
> Load when you need transcript rules, synthesizer sections, or failure-mode detail.  
> Persona definitions and synthesizer role live in [`../../../agents/debate-agents.md`](../../../agents/debate-agents.md).

---

## Personas and Synthesizer

See [`../../../agents/debate-agents.md`](../../../agents/debate-agents.md) for the default persona table and synthesizer role definition.

---

## Transcript rules

1. **Single history** — After every round, append **all** agent messages in that round to the transcript before any next round begins.
2. **User steering** — If present, insert as a dedicated `user_steering` block with the round index it follows; all agents in later rounds must treat it as authoritative user input (but may still disagree on implications).
3. **Citation discipline** — Agents reference each other by **label**, not by invented names.
4. **Length** — Default target 150–400 words per agent per round unless the topic demands more.

---

## Sequential fallback pattern (no parallel tooling)

When the host environment cannot spawn parallel sub-agents, run N sequential passes per round:

- Before pass 1: state "New analyst; begin fresh."
- Between every subsequent pass: output a hard separator (`---`), then: "New analyst; do not reuse prior pass wording, numbering, or conclusions; derive this pass only from the transcript above."
- Assign personas in order (first N rows of the table above).
- Append all N outputs to the transcript before starting the next round.

---

## Synthesizer output (required sections)

The synthesizer markdown must follow this order:

1. `# Executive summary`
2. `# Agreements (with brief evidence from the debate)`
3. `# Disagreements and judgment calls`
4. `# Recommended path (conditional if needed)`
5. `# Open questions / validation items`
6. `# Interesting moments` — 2–5 bullets

---

## Tooling hints

| Capability | Typical tools |
|------------|----------------|
| Parallel agents per round | `task` / sub-agents (environment-specific) |
| Read prior artifacts | `read`, `grep`, `glob` |
| Persist synthesis | `write` / editor patch |

---

## Extended failure modes

| Failure mode | Signs | Corrective action |
|--------------|-------|-------------------|
| **Synthesis invention** | New names, dates, or commitments not in transcript | Regenerate synthesis with explicit "quote-only facts" instruction |
| **Persona hijack** | Agent ignores TPM framing and answers generically | Shorten instructions; restate persona directive at the top of every round prompt |
| **Dominant agent** | One voice is far longer than others | Add per-agent max words; truncate in orchestration if needed |
| **Sequential contamination** | Pass 2 reuses phrasing from pass 1 | Use hard separators; "New analyst; do not reuse prior wording" |
| **False consensus** | Synthesizer merges contested points into vague agreement | Require a dedicated Disagreements section; enforce it in the synthesizer prompt |

---

## Changelog

| Version | Date | Changes |
|---------|------|---------|
| 1.0.0 | 2026-05-11 | Initial release |
