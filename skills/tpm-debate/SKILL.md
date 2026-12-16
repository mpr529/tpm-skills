---
name: tpm-debate
description: >-
  Triggers: "tpm debate", "/tpm-debate". Runs a multi-round persona debate on a decision. Not for:
  reviewing an artifact (tpm-critique).
metadata:
  author: TPM Skills Repository <tech-pmo@workiva.com>
  tags: [tpm, program-management, decision-making, multi-agent, deliberation, cross-cutting]
  version: "1.3.3"
  updated: "2026-12-14"
---

# TPM multi-agent debate

Human context and failure modes: [`process-reference.md`](references/process-reference.md). Definitions, personas, transcript rules, sequential fallback, synthesis sections: [`references/debate_references.md`](references/debate_references.md). Transcript files, checks and sub-agent briefs: [`references/transcript_flow.md`](references/transcript_flow.md).

## Purpose

- Run a **shared-room debate**: **N** personas (**default 3**, **minimum 2**, **maximum 5**) argue one **topic** for **R** rounds (**default 3**), each round reading the **transcript through the previous round**, with optional **user steering** between rounds; a neutral **synthesizer** then merges the thread.
- Personas with **different optimization targets** expose different failure modes, and **disagreement that survives rounds** marks a real judgment call.

<!-- shared-block:judgment-skill-chooser -->

## Which skill?

| Skill | Use it to |
| --- | --- |
| `tpm-critique` | Score an existing artifact before you send it |
| `tpm-consensus` | Poll one judgment question N ways in a single shot |
| `tpm-debate` | Work through a contested decision that needs rebuttal rounds |

<!-- /shared-block:judgment-skill-chooser -->

## Task detection

| If the user wants to… | Execute |
| --- | --- |
| Multi-round agent debate, "spawn a room," adversarial deliberation before a decision | → **Task 1: Full debate** |
| Combine tpm-consensus-style framing with **rebuttal rounds** | → **Task 1** (set rounds > 1) |

It also answers requests such as "debate this decision with rebuttals". A finished artifact to stress-test or critique, such as a status report, goes to `tpm-critique`, not here.

## Prerequisites

- **Topic** (verbatim or a summary the user approves); **N**, default **3**, maximum **5** (the persona table has five rows; cap a larger ask at 5 and say so); **R**, default **3**; **interactive** steering, off unless asked.
- Sub-agents (Claude Code **Agent**, Cursor **Task**) and a shell for the transcript files; without sub-agents, the sequential fallback applies.
- `<skill-dir>` is this skill's folder; give sub-agents its absolute path in every brief.

## Examples

- "Debate this decision: build the export service in-house or buy a vendor tool." Runs 3 personas for 3 rounds, then a synthesis of agreements, open disagreements and a recommended next step, and offers to save `tpm-debate-[YYYY-MM-DD].md`.
- "Debate whether this draft memo is ready to send." Suggests `tpm-critique` for scoring a finished draft instead.

## Quality rules

1. **Never fabricate program facts** not supplied by the user or steering text.
2. **Preserve real disagreement**; never collapse contested points into vague consensus.
3. **Keep transcript canonical** — every persona in round _k_ sees the identical history: rounds `< k` and any steering, never another persona's round-_k_ output.
4. **Confirm cost above the defaults.** If N or R is above 3, state the subagent call count before starting (`N × R` persona calls + 1 synthesis call, e.g. `5 × 5 + 1 = 26`) and wait for the user to confirm.
5. **The synthesis header states** N, R, whether steering was applied, and each steering block's round and text.
6. **Name the persona behind every position**: persona labels, not "some agents."
7. **Each open question names what would answer it**: a spike, a data point, or a decision-holder.
8. **Each interesting moment cites** its round, persona label(s) and what happened (a reversal, a late agreement, an answered rebuttal); "there was debate" does not count.
9. After the synthesis, give a **short** summary of agreements vs disagreements and highlight moments, and **offer** to save **`tpm-debate-[YYYY-MM-DD].md`** (the user's path, or project root); if it exists, append `-2`, `-3`, and so on; never overwrite a prior synthesis.

<!-- shared-block:subagent-dispatch -->

## Subagent dispatch

Apply these rules to every subagent this skill spawns.

1. **Pick the tool by host.** In Claude Code, use the **Agent** tool. In Cursor, use the **Task** tool. Omit `model` in both hosts so each subagent runs on the host's default model, unless the user names one; never hardcode a model name.
2. **Dispatch in parallel.** Send every subagent for one step in a single message so they run at the same time.
3. **Check each result.** A result is usable only if it contains every section its prompt requires. If a subagent errors or returns malformed output, retry it once with the same prompt. If the retry also fails, mark that subagent as not completed and continue without it.
4. **Require a minimum.** Continue only if at least 2 subagents in the step return usable results (or the only subagent, when the step spawns one). If fewer do, report which ones failed and stop.
5. **Fall back to sequential.** If the host cannot run parallel subagents, run each subagent's prompt yourself in this conversation, one at a time. Before each pass, print a `---` separator and the line "New analyst; do not reuse prior pass wording, numbering, or conclusions; derive this pass only from the input given to this pass." Write "Mode: sequential fallback" in the report header.

<!-- /shared-block:subagent-dispatch -->

In this skill, each round is one step and the synthesizer is a step with one subagent. A persona's result is usable when its turn file starts with `## Round <k>: <Label>` and has 100 to 800 words; the synthesis, when it has the six section headings (checks in `references/transcript_flow.md`). A persona that does not complete a round gets the turn `[Label] did not respond in round k`.

## Instructions

1. Match the request to a task using Task detection.
2. Run that task section below; each task section is self-contained.

## Task 1: Full debate

**Inputs:** those under Prerequisites. Read `references/transcript_flow.md` before step 2: it holds the commands and briefs for steps 2 to 6.

1. **Parse** topic, N, R and the interactive flag; above the defaults, apply Quality rule 4 first.
2. **Set up.** Take the first **N** personas from `references/debate_references.md`, make the work folder, and write `transcript.md` with the topic verbatim.
3. **Each round 1…R:** spawn **N** persona subagents per **Subagent dispatch**. Each reads `transcript.md` and writes its turn to `round-<k>/<agent_id>.md`, answering one status line. Check the turn files, then append the round to `transcript.md` in persona table order with `cat`. Do not read the turns.
4. **Interactive only:** after each round before **R**, show its turns, ask once for steering (blank skips), and append a non-empty answer as a `user_steering` block.
5. **Synthesize** with one subagent that reads `transcript.md` and writes `synthesis.md` in the six sections.
6. Read `synthesis.md` once, give it in chat per **Quality rules**, and **offer** to save `tpm-debate-[YYYY-MM-DD].md` by copying the file.

**Inline fallback:** where sub-agents cannot read or write files, paste the transcript snapshot into each brief instead (`references/transcript_flow.md`). **Sequential fallback:** use the same N and R as a parallel run, and follow **Sequential fallback pattern** in `references/debate_references.md`.

## Troubleshooting

- **N or R is missing:** use the defaults (**N=3**, **R=3**); ask **one** question only if the **topic** is missing.
- **A turn file fails the check:** retry once, then write its `did not respond` turn and continue (Subagent dispatch rules 3 and 4); name the gap in the synthesis.
- **A sub-agent cannot read or write files:** use the inline fallback for the rest of the run.
- **No parallel subagents:** follow **Sequential fallback pattern** with the same N and R.
- **The user wants a draft reviewed before sending:** suggest `tpm-critique`.

## Limitations

- 2 to 5 personas; cost is `N × R + 1` subagent calls, confirmed above the defaults (Quality rule 4).
- Personas share one model family and only the user's facts; the synthesis is a structured argument, not evidence.
- One topic per room; pre-send review belongs to `tpm-critique`, one-shot polling to `tpm-consensus`.

## Related skills

- [`tpm-consensus`](../tpm-consensus/SKILL.md): one-shot polling, no rebuttal rounds
- [`tpm-critique`](../tpm-critique/SKILL.md): score a finished artifact before sending
- [`tpm-raid-log`](../tpm-raid-log/SKILL.md): promote splits to Decisions or Risks
- [`tpm-status-report`](../tpm-status-report/SKILL.md): debate a specific contested RAG call or exec-narrative decision; to review the finished report, use `tpm-critique`
- [`tpm-program-plan`](../tpm-program-plan/SKILL.md): apply the outcome to milestones, dependencies or scope
