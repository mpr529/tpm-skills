---
name: tpm-consensus
description: >-
  Triggers: "run tpm consensus", "/tpm-consensus". Polls one judgment question several ways. Not
  for: artifact review (tpm-critique).
metadata:
  author: TPM Skills Repository <tech-pmo@workiva.com>
  tags: [tpm, program-management, decision-making, multi-agent, cross-cutting]
  version: "1.5.3"
  updated: "2026-12-14"
---

# TPM stochastic multi-agent consensus

Human context, prompt templates and failure modes: [`process-reference.md`](references/process-reference.md). Key definitions (shared context, framing, consensus, split, outlier), framing lines, the run brief, the per-run schema, normalization, aggregation and the report checklist: [`references/consensus_references.md`](references/consensus_references.md). Read it before step 3; its framing lines, brief and schema are required inputs to every run.

## Purpose

- Run **stochastic multi-agent consensus**: **N** independent analyses of one problem (**default N=3**, **maximum N=5**) with **identical shared context** and **slightly different framing** per run.
- Aggregate them into **consensus (strict majority)**, **splits** (no majority), and **outliers** (single-run ideas), and offer to save the report as **`tpm-consensus-[YYYY-MM-DD].md`**.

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
| Poll multiple agents, run consensus, or reduce hallucination on a judgment call | → **Task 1: Full consensus run** |
| Rank options, pick a path, or strategic analysis with variance across runs | → **Task 1** (set output format to ranking or recommendation as inferred) |

It also answers requests such as "poll agents on this", "multi-agent vote", "get multiple opinions on this call", "poll on topic". A finished artifact to stress-test or critique, such as a status report, goes to `tpm-critique`, not here.

## Prerequisites

- **Problem or question** (verbatim or a summary the user approves) and **shared context**: program facts, dates, constraints, excerpts (ask if missing).
- **N**: **3** if not stated; cap a larger ask at **5** and note it in the header unless the user overrides the cap (Quality rule 1).
- **Output shape**: ranking, recommendation + caveats, go/no-go, pros/cons (infer or ask once).
- Sub-agents (Claude Code **Agent**, Cursor **Task**); without them, the sequential fallback in Subagent dispatch applies.

## Examples

- "Poll agents: should we ship the Q1 migration with a feature flag or cut over in one weekend?" Asks for shared context if none was given, runs 3 analyses under 3 framings, and reports consensus with agreement such as 2/3, splits with what would resolve them, and outliers with a next step.
- "Get 8 opinions on whether to delay the launch." Caps the run at 5, notes the cap in the header, and returns the same sections.

## Quality rules

1. **Never exceed N=5** unless the user explicitly overrides the cap; record that override in the report header.
2. **Do not** let framing introduce **new factual claims** absent from shared context.
3. Surface **minority views** (e.g. 2/3 vs 1/3, or 3/5 vs 2/5); do not collapse into false unanimity.
4. Count agreement against **completed** runs. If a run failed after retry, state requested and completed N in the header (e.g. `N: 5 requested, 4 completed`).
5. End the merged output with a **metrics line**: `Agents polled: N | Raw ideas: <n> | Deduplicated themes: <m>`.
6. The executive synthesis names at least one consensus item (or states that none reached a strict majority) and, when any outliers exist, at least one outlier.
7. Every split names the evidence or decision that would resolve it, and every outlier has a next step: validate, adopt, or reject with a reason.
8. After the in-chat report, **offer** to write **`tpm-consensus-[YYYY-MM-DD].md`** (default: workspace or project root, or the user's path). If that file exists, append `-2`, `-3`, and so on; never overwrite a prior report.

<!-- shared-block:subagent-dispatch -->

## Subagent dispatch

Apply these rules to every subagent this skill spawns.

1. **Pick the tool by host.** In Claude Code, use the **Agent** tool. In Cursor, use the **Task** tool. Omit `model` in both hosts so each subagent runs on the host's default model, unless the user names one; never hardcode a model name.
2. **Dispatch in parallel.** Send every subagent for one step in a single message so they run at the same time.
3. **Check each result.** A result is usable only if it contains every section its prompt requires. If a subagent errors or returns malformed output, retry it once with the same prompt. If the retry also fails, mark that subagent as not completed and continue without it.
4. **Require a minimum.** Continue only if at least 2 subagents in the step return usable results (or the only subagent, when the step spawns one). If fewer do, report which ones failed and stop.
5. **Fall back to sequential.** If the host cannot run parallel subagents, run each subagent's prompt yourself in this conversation, one at a time. Before each pass, print a `---` separator and the line "New analyst; do not reuse prior pass wording, numbering, or conclusions; derive this pass only from the input given to this pass." Write "Mode: sequential fallback" in the report header.

<!-- /shared-block:subagent-dispatch -->

In this skill, the step is the set of N analysis runs. A run is usable when it has the three schema sections and a `Choice:` line.

## Instructions

1. Match the request to a task using Task detection.
2. Run that task section below; each task section is self-contained.

## Task 1: Full consensus run

**Inputs:** those under Prerequisites.

1. **Parse** the request into problem, N (2–5, or more on an explicit override per Quality rule 1), and output format. Build one **shared context** block; keep it identical for every run.
2. **Load** `references/consensus_references.md`.
3. **Spawn N subagents** per **Subagent dispatch**, each with the run brief from the reference: the same shared context, **one** framing line by agent index **1…N** in order, and the instruction to use no tools and only that context. Each returns **only** `## Structured findings` in the user's output format (starting with a `Choice:` line in the output format's vocabulary), `## Confidence` and `## If wrong`.
4. **Collect** the usable results. N for counting is the number of completed runs.
5. **Normalize**: count discrete choices from the `Choice:` lines; merge synonymous bullets into themes.
6. **Aggregate** per the reference: **consensus** items with agreement **x/N** (strict majority only); **splits** with each position, its count and what would resolve them; **outliers** with a one-line **next step** (validate, adopt, reject with reason).
7. **Write the merged report** in chat in this order: **Title / Header** → **Executive synthesis** (3–6 sentences) → **Consensus** → **Splits** → **Outliers** → **Metrics line** → **Recommended next steps**.
8. **Offer** to save the full document as **`tpm-consensus-[YYYY-MM-DD].md`**; if the user accepts, write that file.

## Troubleshooting

- **N or the output format is unclear:** ask **one** question: _"Should I run 2–5 parallel analyses (default 3), and do you want a ranked list, a single recommendation, or a go/no-go with conditions?"_
- **A run errors, times out, or returns an invalid answer** (a missing section or `Choice:` line): retry it once, then continue without it and report requested and completed N (Subagent dispatch rule 3, Quality rule 4).
- **Fewer than 2 runs complete:** report which runs failed and stop (Subagent dispatch rule 4).
- **No parallel subagents:** run each framing in turn and mark the header "Mode: sequential fallback" (Subagent dispatch rule 5).

## Limitations

- At most 5 runs unless the user explicitly overrides the cap.
- Every run sees the same frozen context and uses no tools; framing varies the angle, never the facts.
- Agreement measures how stable an answer is, not whether it is correct; a split or outlier needs human validation.
- One judgment question per run; use `tpm-critique` to score an artifact and `tpm-debate` for a decision that needs rebuttal rounds.

## Related skills

- [`tpm-debate`](../tpm-debate/SKILL.md): when consensus returns a split, debate the contested dimension over rounds
- [`tpm-critique`](../tpm-critique/SKILL.md): score a finished artifact instead of polling a question
- [`tpm-status-report`](../tpm-status-report/SKILL.md): poll on a specific contested RAG call or judgment question; to review the finished report, use `tpm-critique`
- [`tpm-raid-log`](../tpm-raid-log/SKILL.md): promote splits to Decisions or Issues, outliers to Risks
- [`tpm-program-plan`](../tpm-program-plan/SKILL.md): apply consensus to milestones, dependencies or scope trade-offs
