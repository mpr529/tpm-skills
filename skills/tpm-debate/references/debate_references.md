# TPM Debate reference

> Supporting reference for `tpm-debate` agent skill.  
> Load when you need persona text, transcript rules, synthesizer sections, or failure-mode detail.

---

## Personas (default set)

Use the first **N** rows in order (default N=3: Systems thinker, Pragmatist, Edge-case finder). N is capped at 5 because the table has five personas; do not repeat personas.

| Order | `agent_id`         | Label            | Directive                                                                              |
| ----: | ------------------ | ---------------- | -------------------------------------------------------------------------------------- |
|     1 | `systems_thinker`  | Systems thinker  | Map feedback loops, dependencies, and second-order effects; call out structural risks. |
|     2 | `pragmatist`       | Pragmatist       | Optimize for what can ship and be governed next; favor reversible decisions.           |
|     3 | `edge_case_finder` | Edge-case finder | Stress-test assumptions with corner cases, failure modes, and boundary conditions.     |
|     4 | `ux_focused`       | UX-focused       | Center operator and customer experience; surface communication and adoption risks.     |
|     5 | `contrarian`       | Contrarian       | Steel-man the opposing view; force explicit trade-offs; avoid false consensus.         |

**Synthesizer** (final pass only): neutral integrator — no persona bias; must not invent facts absent from the transcript.

---

## Transcript rules

1. **Single history** — Each persona in round _k_ reads the transcript through round _k_−1 plus steering, never another persona's round-_k_ output. After every persona in round _k_ has spoken, append **all** round-_k_ messages to the transcript, in persona table order, before round _k_+1 begins. This rule is the same for parallel and sequential runs.
2. **User steering** — If present, insert as a dedicated `user_steering` block with the round index it follows; all agents in later rounds must treat it as authoritative user input (but may still disagree on implications).
3. **Citation discipline** — Agents reference each other by **label**, not by invented names.
4. **Length** — Default target 150–400 words per agent per round unless the topic demands more.

---

## Sequential fallback pattern (no parallel tooling)

When the host cannot spawn parallel subagents, run the same N and R as a parallel run (defaults N=3, R=3), with N sequential passes per round:

- Before each pass: output a hard separator (`---`), then: "New analyst; do not reuse prior pass wording, numbering, or conclusions; derive this pass only from the input given to this pass."
- The input for every pass in round _k_ is the transcript through round _k_−1 plus steering. Ignore the same-round passes printed above it.
- Assign personas in order (first N rows of the table above).
- Append all N round-_k_ outputs to the transcript after the last pass of round _k_ (Transcript rule 1).
- Sequential runs above the defaults fill the context window quickly; the cost confirmation in `SKILL.md` Quality rule 4 applies here too.

---

## Synthesizer output (required sections)

The synthesizer markdown must follow this order:

1. `# Executive summary`
2. `# Agreements (with brief evidence from the debate)`
3. `# Disagreements and judgment calls`
4. `# Recommended path (conditional if needed)`
5. `# Open questions / validation items`
6. `# Interesting moments` — 2–5 bullets

An **agreement** is a position held by a strict majority of the N personas (more than N/2: 2 of 2, 2 of 3, 3 of 4, 3 of 5) by the end of the debate. Anything less goes under Disagreements.

---

## Tooling hints

| Capability                | Typical tools                                                   |
| ------------------------- | --------------------------------------------------------------- |
| Parallel agents per round | Claude Code **Agent** tool; Cursor **Task** tool (omit `model`) |
| Read prior artifacts      | `read`, `grep`, `glob`                                          |
| Persist synthesis         | `write` / editor patch                                          |

---

## Extended failure modes

| Failure mode                 | Signs                                                    | Corrective action                                                                |
| ---------------------------- | -------------------------------------------------------- | -------------------------------------------------------------------------------- |
| **Synthesis invention**      | New names, dates, or commitments not in transcript       | Regenerate synthesis with explicit "quote-only facts" instruction                |
| **Persona hijack**           | Agent ignores TPM framing and answers generically        | Shorten instructions; restate persona directive at the top of every round prompt |
| **Dominant agent**           | One voice is far longer than others                      | Add per-agent max words; truncate in orchestration if needed                     |
| **Sequential contamination** | Pass 2 reuses phrasing from pass 1                       | Use hard separators; "New analyst; do not reuse prior wording"                   |
| **False consensus**          | Synthesizer merges contested points into vague agreement | Require a dedicated Disagreements section; enforce it in the synthesizer prompt  |
