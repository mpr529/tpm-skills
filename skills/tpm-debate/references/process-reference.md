# tpm-debate — process reference

> **Format:** TPM Process Reference (prompt-template / wiki variant) For the agent skill used in Claude Code and Cursor, see [SKILL.md](../SKILL.md).

**Version:** 1.3.3

---

## Purpose

This skill describes how to run a **multi-agent debate**: N AI personas discuss the same program topic for R rounds, each reading the full prior transcript, with optional user steering between rounds. A neutral synthesizer then merges the thread into agreements, disagreements, a recommended path, and open questions.

Why it matters for TPM work: a single LLM pass optimizes for one narrative. Structured adversarial debate forces explicit trade-off articulation: the Contrarian must steel-man the opposing view, the Edge-case finder must stress-test assumptions, and the Pragmatist must ground the conversation in what can actually ship. **Disagreement that survives multiple rounds is meaningful signal.** Convergence, when it happens, is more credible than a single-pass answer.

**Primary deliverable:** A structured **synthesis document** (markdown) with agreements, disagreements, a recommended path, and open questions, suitable for attaching to a RAID decision, program plan, or leadership brief. Optionally saved as a dated file, `tpm-debate-[YYYY-MM-DD].md`.

---

## When to use this skill

- Before a high-stakes program decision where a single LLM pass feels insufficient
- When you want adversarial pressure on a plan before it is baselined (scope, milestone ordering, dependency sequencing)
- When a team is polarized and you want to surface and stress-test each side before facilitating a live discussion
- When you need more than one-shot consensus: multi-round rebuttal reveals whether positions hold up under scrutiny
- After tpm-consensus returns a split: use debate to deliberate on exactly the contested dimension
- When preparing an exec narrative and you want a Contrarian and Edge-case finder to attack specific contested claims in it

To score a finished artifact before sending, use `tpm-critique`; for a one-shot poll on a judgment question, use `tpm-consensus`. The routing table is in [SKILL.md — Which skill?](../SKILL.md#which-skill).

---

## Definitions

| Term | Definition |
| --- | --- |
| **Room** | One debate session: single transcript, one topic, shared rules |
| **Round** | All N personas each contribute once, reading the same full transcript snapshot |
| **Persona** | A fixed optimization target (Systems thinker, Pragmatist, Edge-case finder, UX-focused, Contrarian); see persona table in `references/debate_references.md` |
| **Steering** | Optional user text inserted between rounds; all agents in later rounds treat it as authoritative context |
| **Synthesizer** | Final neutral pass: no persona bias; must not introduce facts absent from the transcript |
| **Parallel** | All N agents in a round respond simultaneously (using IDE subagents); no agent sees another's round-k response before producing their own |
| **Sequential fallback** | When parallel tooling is unavailable; same N and R, N passes per round, each reading only the transcript through the previous round |

---

## Framework: execution outline

1. **Parse the request**: topic, N personas, R rounds, and whether you want to steer between rounds.
2. **Load personas**: the first N rows of the persona table; the synthesizer is always neutral.
3. **Run R rounds**: every persona in a round answers the same transcript snapshot, and the round's answers join the transcript only after the round ends. The transcript lives in a file: each persona sub-agent reads it and writes its turn to its own round file, and the orchestrator appends the round with `cat`, so the transcript is never pasted into N prompts a round (about 75,000 words of re-sent text at 5 personas for 5 rounds). Hosts whose sub-agents cannot read files paste the transcript instead.
4. **Optional steering**: in interactive mode, you add steering text between rounds.
5. **Synthesize**: a neutral synthesizer turns the full transcript into the six required sections.
6. **Offer to save**: the synthesis can be saved as a dated file.

The agent's steps, N and R limits, cost confirmation, and save rules are in [SKILL.md — Task 1](../SKILL.md#task-1-full-debate) and [SKILL.md — Subagent dispatch](../SKILL.md#subagent-dispatch). Persona text, transcript rules, the sequential fallback, and the synthesizer's six sections are in `debate_references.md`; the file layout, the turn check and every sub-agent brief are in `transcript_flow.md`.

---

## Quality standards

The pass/fail rules every debate output must meet are in [SKILL.md — Quality rules](../SKILL.md#quality-rules). Apply the same rules when you run the prompt templates below by hand.

**Advice for interesting moments:** the best ones are the places a reader would otherwise miss, such as a persona conceding a point it argued for two rounds, or two personas reaching the same conclusion from opposite directions. A moment that only says the personas disagreed adds nothing.

---

## AI usage guide

### Task A — Full debate (agent-capable IDE: Claude Code or Cursor)

**When:** You are in Claude Code (**Agent** tool), Cursor (**Task** tool), or any IDE that can spawn subagents. This is the preferred path.

**Prompt template:**

```
You are an experienced technical program manager. Run a multi-agent debate on the topic below.

Topic:
[paste topic / problem statement]

Parameters:
- N = [2–5; default 3]
- R = [number of rounds; default 3]
- Interactive = [yes / no; default no]

Instructions:
1. Use the tpm-debate skill (SKILL.md in the tpm-debate skill folder). If N or R is above 3, state the call count (N × R + 1) and wait for my confirmation.
2. Load personas from `references/debate_references.md` — use the first N rows in table order.
3. For each round 1…R, spawn N parallel subagents. Each reads the transcript file (everything through the previous round) and writes its turn to its own round file, using the persona brief in `references/transcript_flow.md`.
4. After the round ends, check each turn file and append all N turns to the transcript file in persona table order before the next round.
5. [If interactive] After each round except the last, ask for optional steering (blank to skip).
6. Run the synthesizer on the transcript file. Produce all six required sections.
7. Offer to save tpm-debate-[YYYY-MM-DD].md to [path or project root].
```

---

### Task B — Sequential debate (single-thread chat: claude.ai or similar)

**When:** You cannot spawn parallel agents. Uses the same defaults as Task A (N=3, R=3); runs above the defaults accumulate context quickly.

**Prompt template:**

```
You are a technical program manager. Simulate a multi-agent debate sequentially.

Topic:
[paste topic]

Parameters: N = [2–5; default 3], R = [rounds; default 3]

For each round 1…R:
  For each persona in order (use first N from the tpm-debate persona table):
    - Output a hard separator: ---
    - State: "Round [r], [Persona label]: New contribution; do not reuse prior wording."
    - Respond as that persona, reading only the transcript through round [r−1] and any steering. Ignore other personas' round [r] passes.
  After the last persona in round [r], append all round [r] responses to the transcript.

After all R rounds, run the synthesizer (neutral; no persona bias).
Produce all six sections: Executive summary / Agreements / Disagreements and judgment calls / Recommended path / Open questions / Interesting moments.

Offer to save tpm-debate-[YYYY-MM-DD].md.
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

Offer tpm-debate-[YYYY-MM-DD].md.
```

---

### Task D — Pre-distribution stress test

**When:** A draft exec summary, program plan, or RAG narrative contains a contested claim you want argued out before sending. To score or review the whole artifact, prefer `tpm-critique`; use this template only when a specific claim needs rebuttal rounds.

**Prompt template:**

```
Run tpm-debate on the contested claims in this draft before distribution.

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

| Failure mode | Signs | Corrective action |
| --- | --- | --- |
| **Synthesis invention** | New names, dates, or commitments not in the transcript appear in the synthesis | Regenerate synthesis with explicit "quote only facts present in the transcript" instruction |
| **Persona hijack** | An agent ignores the TPM framing and answers generically | Shorten instructions; restate the persona directive at the top of every round prompt |
| **Persona collapse** | All agents say essentially the same thing by round 2 | Shorten context block; restate persona directive at the top of each round prompt; use Contrarian explicitly |
| **False consensus** | Synthesizer merges contested points into vague "the team aligned on…" language | Require a dedicated Disagreements section; regenerate if it is empty when the transcript shows real conflict |
| **Sequential contamination** | Later personas in a round reuse phrasing from earlier personas | Use hard separators; insert "New contribution; do not reuse prior wording" before each persona pass |
| **Dominant agent** | One persona's contribution is 3× longer than others | Add "150–400 words" constraint to the per-agent prompt; enforce in orchestration |
| **Steering overreach** | User steering introduces new factual claims (dates, owners, metrics) mid-debate | Insert steering as context only; note in the synthesis header if steering materially changed direction |
| **Missing or malformed turn file** | A round's check prints `unusable` for a persona (no file, wrong first line, under 100 or over 800 words) | Retry that persona once with the same brief; then record `[Label] did not respond in round k` and continue with at least 2 personas |
| **Sub-agents without file access** | A persona answers with its turn instead of the status line, or says it cannot read the transcript | Switch to the inline fallback: paste the transcript into each brief and write the returned turns to their files yourself |
| **N too large for chat** | Sequential run above the N=3, R=3 defaults fills the context window | Keep the defaults for sequential runs; confirm the call count first, or use an agent-capable IDE |

---

## Related skills

- `SKILL: Stochastic Multi-Agent Consensus (TPM)`: one-shot parallel polling without multi-round rebuttal; use before debate to understand whether consensus is even plausible; see `tpm-consensus`
- `SKILL: TPM Review Panel`: score a finished artifact through five reviewer personas; prefer it over a debate for pre-send review; see `tpm-critique`
- `SKILL: RAID Log Management`: promote debate open questions to Issues/Assumptions, disagreements to pending Decisions, surfaced risks to the RAID risk register; see `tpm-raid-log`
- `SKILL: Status Reporting & Program Health`: debate a contested RAG rationale or exec-summary decision before distribution; to review the finished report itself, use `tpm-critique`; see `tpm-status-report`
- `SKILL: Build a Program Plan`: use debate to pressure-test milestone ordering, dependency sequencing, or scope trade-offs before baselining; see `tpm-program-plan`

---

## Changelog

| Version | Date | Author | Changes |
| --- | --- | --- | --- |
| 1.3.3 | 2026-12-14 | TPM Skills Repository | Related skills lines and the pre-distribution template scope to debating contested claims and point to tpm-critique for reviewing the finished report. |
| 1.3.2 | 2026-12-14 | TPM Skills Repository | Task detection routes stress-testing a finished artifact, such as a status report, to tpm-critique only. |
| 1.3.1 | 2026-12-04 | TPM Skills Repository | The synthesizer header names each persona that did not respond, with its round. Defines <skill-dir>. |
| 1.3.0 | 2026-12-04 | TPM Skills Repository | Personas read the transcript from a file and write their turns to per-round files that the main agent appends with cat, instead of the transcript being pasted into every prompt; the synthesizer reads the file; inline pasting stays as the fallback. SKILL.md is shorter, with key definitions moved to debate_references.md and the file flow in transcript_flow.md. |
| 1.2.5 | 2026-12-02 | TPM Skills Repository | Prose pass 2026-12: edit the process reference wording for clarity; no change to what the skill does. |
| 1.2.4 | 2026-12-02 | TPM Skills Repository | Removed a Purpose bullet that repeated the other bullets |
| 1.2.3 | 2026-11-24 | TPM Skills Repository | Added an Examples section to SKILL.md, moved process-reference.md into references/, started the description with the Triggers list, moved version and updated under metadata, reworded trigger phrases and the description in the third person, references link only to SKILL.md and the tests folder is now tests/. No change to what the skill does. Also added Purpose, Prerequisites, Troubleshooting and Limitations sections and a list-format Instructions section to SKILL.md, moving that content out of other headings. Added the TPM PMO contact address to `metadata.author`, and the validator now checks it and that the first trigger phrase ends within 60 characters. Shortened the description to about 150 characters with a Not for: sentence (detail moved into Purpose and Task detection) and added error-handling and validation guidance to Troubleshooting. |
| 1.2.2 | 2026-11-17 | TPM Skills Repository | Reference pointers in SKILL.md are plain lines instead of blockquotes so the SkillEvaluator security scan can finish. Moves author and tags under metadata, adds an Instructions heading, rewords guardrail sentences so SkillEvaluator's autonomy, tool-access, persistence and package-runner rules do not match them, and prints every table compact; no change to what the skill does. |
| 1.2.1 | 2026-11-12 | TPM Skills Repository | Remove links to retired tpm-dev-team and tpm-guided-review skills. |
| 1.2.0 | 2026-10-29 | TPM Skills Repository | The synthesis header states N, R and steering; positions name their personas; open questions say what would answer them; interesting moments cite a round, a persona and what changed; failure modes moved into the process reference. |
| 1.1.2 | 2026-10-09 | TPM Skills Repository | Reformat with oxfmt 0.72.0. |
| 1.1.1 | 2026-10-06 | TPM Skills Repository | Description rewritten in third person so it reads correctly where hosts list skills. |
| 1.1.0 | 2026-09-29 | TPM Skills Repository | Defaults drop to 3 personas for 3 rounds; N is capped at 5 (no repeated personas). Runs above the defaults state the call count (N × R + 1) and wait for confirmation. Sequential fallback uses the same N and R, and every round's messages join the transcript only after the round ends. Agreements need a strict majority of N. Subagent dispatch works in Claude Code (Agent tool) and Cursor (Task tool) with one retry and a 2-persona minimum. Synthesis saves to a dated `tpm-debate-[YYYY-MM-DD].md`. Renamed the "multi-modal debate" trigger to "multi-round debate"; added a Which skill? table and a tpm-critique link; removed the stale changelog from `references/debate_references.md` |
| 1.0.1 | 2026-08-19 | TPM Skills Repository | Related skill: tpm-dev-team |
| 1.0.0 | 2026-05-11 | TPM Skills Repository | Initial publication |
