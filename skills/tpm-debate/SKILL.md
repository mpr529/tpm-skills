---
name: tpm-debate
description: >-
  Triggers: "tpm debate", "/tpm-debate". Runs a multi-round persona debate on a decision. Not for:
  reviewing an artifact (tpm-critique).
metadata:
  author: TPM Skills Repository <tech-pmo@workiva.com>
  tags: [tpm, program-management, decision-making, multi-agent, deliberation, cross-cutting]
  version: "1.2.4"
  updated: "2026-12-02"
---

# TPM multi-agent debate

Full human context, copy-paste prompts, wiki context, and failure modes: [`process-reference.md`](references/process-reference.md)

## Purpose

- Run a **shared-room debate**: **N** personas (**default 3**, **minimum 2**, **maximum 5**) discuss the same **topic** for **R** rounds (**default 3**).
- All personas in a round respond in parallel (or in the sequential fallback), each reading the **transcript through the previous round**; optional **user steering** goes between rounds.
- A **synthesizer** merges the thread into a structured answer.
- Why it works: the same model family with **different optimization targets** exposes different failure modes, and **disagreement across rounds** surfaces genuine judgment calls.
- Runs a multi-round TPM persona debate (default 3 personas for 3 rounds, up to 5 personas), parallel per round, then a neutral synthesis. Sequential fallback included for non-parallel environments.

---

<!-- shared-block:judgment-skill-chooser -->

## Which skill?

| Skill | Use it to |
| --- | --- |
| `tpm-critique` | Score an existing artifact before you send it |
| `tpm-consensus` | Poll one judgment question N ways in a single shot |
| `tpm-debate` | Work through a contested decision that needs rebuttal rounds |

<!-- /shared-block:judgment-skill-chooser -->

---

## Task detection

| If the user wants to… | Execute |
| --- | --- |
| Multi-round agent debate, "spawn a room," adversarial deliberation before a decision | → **Task 1: Full debate** |
| Combine tpm-consensus-style framing with **rebuttal rounds** | → **Task 1** (set rounds > 1) |

It also answers requests such as "debate this decision with rebuttals".

---

## Prerequisites

- **Topic / problem** (verbatim or user-approved summary)
- **N** — default **3**; maximum **5** (the persona table has five rows). If the user asks for more than 5, cap at 5 and say so.
- **R** — default **3**
- **Interactive** — default off; enable if the user explicitly asks for steering between rounds
- A host that can spawn subagents (Claude Code **Agent**, Cursor **Task**); without one, the sequential fallback applies.

---

## Reference material

Persona table, transcript rules (including the sequential fallback), and synthesizer sections:

[`references/debate_references.md`](references/debate_references.md)

---

## Key definitions

- **Room** — One debate: single transcript, one topic, shared rules.
- **Round** — All personas speak once each, from the same transcript snapshot (everything through the previous round plus steering).
- **Steering** — User text between rounds to narrow scope or add facts (interactive mode).
- **Synthesizer** — Final neutral pass: agreements, disagreements, recommendation, open questions, interesting moments.

---

## Examples

**Example 1: Default debate**

- Request: "Debate this decision: build the export service in-house or buy a vendor tool."
- Result: Runs 3 personas for 3 rounds, with each round seeing the transcript so far, then a neutral synthesis of agreements, open disagreements and a recommended next step. Offers to save `tpm-debate-[YYYY-MM-DD].md`.

**Example 2: Wrong skill**

- Request: "Debate whether this draft memo is ready to send."
- Result: Suggests `tpm-critique` for scoring a finished draft instead of starting a debate.

## Quality rules

1. **Never fabricate program facts** not supplied by the user or steering text.
2. **Preserve real disagreement** in the synthesis; do not collapse contested points into vague consensus.
3. **Keep transcript canonical** — every persona in round _k_ sees the identical history: rounds `< k` and any steering, never another persona's round-_k_ output.
4. **Confirm cost above the defaults.** If N or R is above 3, state the subagent call count before starting (`N × R` persona calls + 1 synthesis call, e.g. `5 × 5 + 1 = 26`) and wait for the user to confirm.
5. **State the run in the synthesis header** — N, R, and whether steering was applied; for each steering block, the round it followed and its text.
6. **Name the persona behind every position** — each agreement and each disagreement lists the persona labels that held it, not "some agents."
7. **Make open questions answerable** — each open question names what would answer it: a spike, a data point, or a decision-holder.
8. **Make interesting moments specific** — each one cites the round and persona label(s) and names what happened: a position reversal, an agreement between personas that disagreed earlier, or a rebuttal that another persona answered. "There was debate" does not count.
9. After the merged answer, give a **short** summary of **agreements vs disagreements**, **highlight moments**, and **offer** to save **`tpm-debate-[YYYY-MM-DD].md`** (path the user chooses, or project root). If that file exists, append `-2`, `-3`, and so on; never overwrite a prior synthesis.

---

<!-- shared-block:subagent-dispatch -->

## Subagent dispatch

Apply these rules to every subagent this skill spawns.

1. **Pick the tool by host.** In Claude Code, use the **Agent** tool. In Cursor, use the **Task** tool. Omit `model` in both hosts so each subagent runs on the host's default model, unless the user names one; never hardcode a model name.
2. **Dispatch in parallel.** Send every subagent for one step in a single message so they run at the same time.
3. **Check each result.** A result is usable only if it contains every section its prompt requires. If a subagent errors or returns malformed output, retry it once with the same prompt. If the retry also fails, mark that subagent as not completed and continue without it.
4. **Require a minimum.** Continue only if at least 2 subagents in the step return usable results (or the only subagent, when the step spawns one). If fewer do, report which ones failed and stop.
5. **Fall back to sequential.** If the host cannot run parallel subagents, run each subagent's prompt yourself in this conversation, one at a time. Before each pass, print a `---` separator and the line "New analyst; do not reuse prior pass wording, numbering, or conclusions; derive this pass only from the input given to this pass." Write "Mode: sequential fallback" in the report header.

<!-- /shared-block:subagent-dispatch -->

In this skill, each round is one step, and the synthesizer is a step with one subagent. When a persona does not complete a round, add `[Label] did not respond in round k` to the transcript in its place.

---

## Instructions

1. Match the request to a task using Task detection.
2. Run that task section below; each task section is self-contained.

## Task 1: Full debate

**Trigger:** User asks for tpm debate, agent debate, a multi-round debate, spawn a chat room, `/tpm-debate`, or similar (see frontmatter).

**Inputs:** the topic, N, R and interactive flag listed under Prerequisites.

**Instructions:**

1. **Parse** topic, N, R, interactive flag. If N or R is above the default, apply Quality rule 4 before continuing.
2. **Load** `references/debate_references.md` and take the first **N** personas in table order.
3. For each round **1…R**:
   - Spawn **N** persona subagents per **Subagent dispatch**.
   - Each receives the **transcript snapshot** (rounds before this one plus steering) and its **persona line**.
   - After every persona in the round has returned, append all round outputs to the transcript per the **Transcript rules** in the reference file.
4. If **interactive**, after each round before **R**, ask once for optional steering (blank to skip) and append to transcript if non-empty.
5. Run the **synthesizer** as one subagent with the full transcript, using the section structure in `references/debate_references.md`.
6. Output in chat following **Quality rules**, and **offer** to save `tpm-debate-[YYYY-MM-DD].md`.

**Sequential fallback:** use the same N and R as a parallel run, and follow **Sequential fallback pattern** in `references/debate_references.md`.

---

## Troubleshooting

- **N or R is missing:** use the defaults (**N=3**, **R=3**). Ask **one** clarifying question only if the **topic** itself is missing.
- **The user wants a draft reviewed before sending:** suggest `tpm-critique` instead.
- **A persona does not complete a round:** add `[Label] did not respond in round k` to the transcript in its place and continue (Subagent dispatch rules 3 and 4).
- **The host cannot run parallel subagents:** follow **Sequential fallback pattern** in `references/debate_references.md` with the same N and R.
- **The synthesis file already exists:** append `-2`, `-3`, and so on; never overwrite a prior synthesis (Quality rule 9).
- **A participant fails or returns an invalid turn:** say which persona and round failed, validate each turn against the round format, and continue the synthesis only with valid turns, naming the gap.

---

## Limitations

- Between 2 and 5 personas, and cost grows as `N × R + 1` subagent calls; above the defaults, confirm the call count first (Quality rule 4).
- Personas share one model family and only the facts the user supplied; the synthesis is a structured argument, not evidence.
- One topic per room; a draft that needs reviewing before sending belongs to `tpm-critique`, and one-shot polling to `tpm-consensus`.

---

## Related skills

- **`tpm-consensus`** — one-shot stochastic polling without multi-round rebuttal; see [`../tpm-consensus/SKILL.md`](../tpm-consensus/SKILL.md)
- **`tpm-critique`** — score a finished artifact through five reviewer personas; prefer it over a debate for pre-send review; see [`../tpm-critique/SKILL.md`](../tpm-critique/SKILL.md)
- **`tpm-raid-log`** — promote splits to Decisions or Risks; see [`../tpm-raid-log/SKILL.md`](../tpm-raid-log/SKILL.md)
- **`tpm-status-report`** — stress-test exec narrative after debate; see [`../tpm-status-report/SKILL.md`](../tpm-status-report/SKILL.md)
- **`tpm-program-plan`** — apply debate output to milestones, dependencies, or scope trades; see [`../tpm-program-plan/SKILL.md`](../tpm-program-plan/SKILL.md)
