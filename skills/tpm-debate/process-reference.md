# SKILL: TPM Multi-Agent Debate

> **Format:** TPM Process Reference (prompt-template / wiki variant)
> For the Claude Code / Cursor / Claude Desktop agent skill version, see `SKILL.md`

**Version:** 1.0.1
**Category:** Leadership & Influence
**PDLC Phases:** All phases
**Skill tier:** Advanced
**AI-boost type:** Decision support · Adversarial deliberation · Strategic analysis

---

## Purpose

This skill describes how to run a **multi-agent debate**: N AI personas discuss the same program topic for R rounds, each reading the full prior transcript, with optional user steering between rounds. A neutral synthesizer then merges the thread into agreements, disagreements, a recommended path, and open questions.

Why it matters for TPM work: a single LLM pass optimizes for one narrative. Structured adversarial debate forces explicit trade-off articulation — the Contrarian must steel-man the opposing view, the Edge-case finder must stress-test assumptions, and the Pragmatist must ground the conversation in what can actually ship. **Disagreement that survives multiple rounds is meaningful signal.** Convergence, when it happens, is more credible than a single-pass answer.

**Primary deliverable:** A structured **synthesis document** (markdown) with agreements, disagreements, a recommended path, and open questions — suitable for attaching to a RAID decision, program plan, or leadership brief. Optionally saved as `synthesis.md`.

---

## When to use this skill

- Before a high-stakes program decision where a single LLM pass feels insufficient
- When you want adversarial pressure on a plan before it is baselined (scope, milestone ordering, dependency sequencing)
- When a team is polarized and you want to surface and stress-test each side before facilitating a live discussion
- When you need more than one-shot consensus: multi-round rebuttal reveals whether positions hold up under scrutiny
- After tpm-consensus returns a split — use debate to deliberate on exactly the contested dimension
- When preparing an exec narrative and you want a Contrarian and Edge-case finder to attack it before distribution

---

## Definitions

| Term                    | Definition                                                                                                                                                  |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Room**                | One debate session: single transcript, one topic, shared rules                                                                                              |
| **Round**               | All N personas each contribute once, reading the same full transcript snapshot                                                                              |
| **Persona**             | A fixed optimization target (Systems thinker, Pragmatist, Edge-case finder, UX-focused, Contrarian); see persona table in `references/debate_references.md` |
| **Steering**            | Optional user text inserted between rounds; all agents in later rounds treat it as authoritative context                                                    |
| **Synthesizer**         | Final neutral pass — no persona bias; must not introduce facts absent from the transcript                                                                   |
| **Parallel**            | All N agents in a round respond simultaneously (using IDE sub-agents); no agent sees another's round-k response before producing their own                  |
| **Sequential fallback** | When parallel tooling is unavailable; N passes per round with hard separators and explicit reset language                                                   |

---

## Framework: execution outline

1. **Parse the request** — topic, N (default 5, minimum 2), R (default 5), interactive flag.
2. **Load personas** — use the first N rows of the persona table in the reference file; synthesizer is always neutral.
3. **Run R rounds** — for each round, all N agents respond in parallel (or sequential fallback) to the current transcript; append all responses before the next round begins.
4. **Optional steering** — if interactive, prompt the user for steering text after each round before the last; insert as a `user_steering` block.
5. **Synthesize** — run the synthesizer with the full transcript; produce the six required sections in order.
6. **Offer to save** — offer `synthesis.md` in the project root or a user-specified path.

Full persona text, transcript rules, synthesizer section order, and failure modes: see `references/debate_references.md`.

---

## Debate output schema

The synthesizer document must contain these sections in order:

| Section                               | Purpose                                                                                            |
| ------------------------------------- | -------------------------------------------------------------------------------------------------- |
| **Executive summary**                 | 3–5 sentences: what was debated, whether convergence or split dominated, headline recommendation   |
| **Agreements**                        | Points where ≥3 of 5 personas aligned, with brief transcript evidence                              |
| **Disagreements and judgment calls**  | Contested dimensions with each side stated clearly; do not collapse into vague middle ground       |
| **Recommended path**                  | Conditional if needed; must be traceable to transcript content — no synthesizer-invented facts     |
| **Open questions / validation items** | Unresolved questions the debate surfaced; suitable for RAID Issues or follow-up spikes             |
| **Interesting moments**               | 2–5 bullets: unexpected agreements, sharpest rebuttals, moments where the debate changed direction |

Optional file: **`synthesis.md`** in the project root or path the user specifies.

---

## Quality standards

A debate output meets the bar when:

- **N and R are explicit** in the synthesis header.
- **Persona identities are preserved** — the synthesis references which persona held which position, not just "some agents."
- **Real disagreements are preserved** — contested dimensions have both sides stated; synthesis does not paper over them with vague language.
- **Synthesizer adds no new facts** — all claims in the synthesis are traceable to transcript content.
- **Steering is marked** — if user steering was applied, the synthesis notes the round and the steering text.
- **Open questions are specific** — each item names what would answer it (a spike, a data point, a decision-holder).
- **Interesting moments are genuinely interesting** — not just "there was debate"; they mark moments of surprise, reversal, or sharp insight.

---

## AI usage guide

### Task A — Full debate (agent-capable IDE: Claude Code or Cursor)

**When:** You are in Claude Code, Cursor, or any IDE with sub-agent (Task tool) capability. This is the preferred path.

**Prompt template:**

```
You are an experienced technical program manager. Run a multi-agent debate on the topic below.

Topic:
[paste topic / problem statement]

Parameters:
- N = [2–12; default 5]
- R = [number of rounds; default 5]
- Interactive = [yes / no; default no]

Instructions:
1. Use the tpm-debate skill at SKILL.md (or the installed copy at ~/.claude/skills/tpm-debate/SKILL.md).
2. Load personas from `references/debate_references.md` — use the first N rows in table order.
3. For each round 1…R, spawn N parallel sub-agents. Each receives the full current transcript and one persona line.
4. Append all N responses to the transcript before the next round.
5. [If interactive] After each round except the last, ask for optional steering (blank to skip).
6. Run the synthesizer with the full transcript. Produce all six required sections.
7. Offer to save synthesis.md to [path or project root].
```

---

### Task B — Sequential debate (single-thread chat: claude.ai or similar)

**When:** You cannot spawn parallel agents. Suitable for 2–3 round debates; longer runs accumulate context quickly.

**Prompt template:**

```
You are a technical program manager. Simulate a multi-agent debate sequentially.

Topic:
[paste topic]

Parameters: N = [2–5; default 5], R = [rounds; default 3 for sequential]

For each round 1…R:
  For each persona in order (use first N from the tpm-debate persona table):
    - Output a hard separator: ---
    - State: "Round [r], [Persona label]: New contribution; do not reuse prior wording."
    - Respond as that persona, reading the full transcript above.
    - Append the response to the transcript before the next persona's pass.

After all R rounds, run the synthesizer (neutral; no persona bias).
Produce all six sections: Executive summary / Agreements / Disagreements and judgment calls / Recommended path / Open questions / Interesting moments.

Offer to save synthesis.md.
```

---

### Task C — Targeted debate on a contested dimension

**When:** tpm-consensus returned a split, or a team discussion has surfaced one specific contested decision. Run 2–3 personas for 2–3 rounds on just that dimension.

**Prompt template:**

```
Run a focused tpm-debate on this specific contested question:
[paste the split or contested decision]

Context:
[paste program context, existing consensus report excerpt, or RAID entry]

Parameters: N = 3 (Pragmatist, Edge-case finder, Contrarian), R = 3, interactive = no.

Synthesize: focus the Agreements and Disagreements sections entirely on this question. Keep Recommended path under 100 words. Skip Interesting moments if the debate is narrow.

Offer synthesis.md.
```

---

### Task D — Pre-distribution stress test

**When:** You have a draft exec summary, program plan, or RAG narrative and want adversarial review before sending.

**Prompt template:**

```
Run tpm-debate to stress-test this draft before distribution.

Draft:
[paste document]

Parameters: N = 3 (Edge-case finder, Contrarian, UX-focused), R = 2, interactive = no.

After synthesis, append an **optional** seventh section:

### Pre-distribution risks
Specific language or claims the debate surfaced as fragile, unsupported, or likely to draw pushback, each paired with a suggested revision.
```

---

### Task E — Promote debate output to RAID and plan

**When:** Debate synthesis is complete and you want to convert open questions and disagreements into actionable RAID entries.

**Prompt template:**

```
The debate on [topic] is complete. Synthesis is attached.

Convert the output to RAID entries:
1. Each item in "Open questions / validation items" → RAID Assumption or Issue (your judgment; state rationale).
2. Each item in "Disagreements and judgment calls" with no clear winner → RAID Decision (status: Pending; decision-holder: [name or TBD]).
3. Any risk mentioned by the Edge-case finder or Systems thinker that did not appear in the existing RAID log → RAID Risk (assign Probability and Impact using the tpm-raid-log matrix).

Output as four markdown tables matching the tpm-raid-log schema.
```

---

## Common failure modes

| Failure mode                 | Signs                                                                           | Corrective action                                                                                            |
| ---------------------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| **Synthesis invention**      | New names, dates, or commitments not in the transcript appear in the synthesis  | Regenerate synthesis with explicit "quote only facts present in the transcript" instruction                  |
| **Persona collapse**         | All agents say essentially the same thing by round 2                            | Shorten context block; restate persona directive at the top of each round prompt; use Contrarian explicitly  |
| **False consensus**          | Synthesizer merges contested points into vague "the team aligned on…" language  | Require a dedicated Disagreements section; regenerate if it is empty when the transcript shows real conflict |
| **Sequential contamination** | Later personas in a round reuse phrasing from earlier personas                  | Use hard separators; insert "New contribution; do not reuse prior wording" before each persona pass          |
| **Dominant agent**           | One persona's contribution is 3× longer than others                             | Add "150–400 words" constraint to the per-agent prompt; enforce in orchestration                             |
| **Steering overreach**       | User steering introduces new factual claims (dates, owners, metrics) mid-debate | Insert steering as context only; note in the synthesis header if steering materially changed direction       |
| **N too large for chat**     | Sequential run with N=5, R=5 fills context window                               | Cap sequential runs at N=3, R=3; use agent-capable IDE for larger debates                                    |

---

## Related skills

- `SKILL: Stochastic Multi-Agent Consensus (TPM)` — one-shot parallel polling without multi-round rebuttal; use before debate to understand whether consensus is even plausible; see `../tpm-consensus/process-reference.md` / `../tpm-consensus/SKILL.md`
- `SKILL: RAID Log Management` — promote debate open questions to Issues/Assumptions, disagreements to pending Decisions, surfaced risks to the RAID risk register; see `../tpm-raid-log/process-reference.md` / `../tpm-raid-log/SKILL.md`
- `SKILL: Status Reporting & Program Health` — stress-test exec summary or RAG rationale with a pre-distribution debate before distribution; see `../tpm-status-report/process-reference.md` / `../tpm-status-report/SKILL.md`
- `SKILL: Build a Program Plan` — use debate to pressure-test milestone ordering, dependency sequencing, or scope trade-offs before baselining; see `../tpm-program-plan/process-reference.md` / `../tpm-program-plan/SKILL.md`
- `SKILL: tpm-dev-team` — after debate, hand a decided design to the virtual implementation pipeline; see `../tpm-dev-team/SKILL.md`

---

## Changelog

| Version | Date       | Author | Changes                     |
| ------- | ---------- | ------ | --------------------------- |
| 1.0.1   | 2026-08-19 | —      | Related skill: tpm-dev-team |
| 1.0.0   | 2026-05-11 | —      | Initial publication         |
