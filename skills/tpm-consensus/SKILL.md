---
name: tpm-consensus
description: >-
  Triggers: "run tpm consensus", "/tpm-consensus". Polls one judgment question several ways. Not
  for: artifact review (tpm-critique).
metadata:
  author: TPM Skills Repository <tech-pmo@workiva.com>
  tags: [tpm, program-management, decision-making, multi-agent, cross-cutting]
  version: "1.4.2"
  updated: "2026-11-24"
---

# TPM stochastic multi-agent consensus

Full human context, prompt templates, and failure modes: [`process-reference.md`](references/process-reference.md)

## Purpose

- Run **stochastic multi-agent consensus**: **N** independent analyses of one problem (**default N=3**, **maximum N=5**) with **identical shared context** and **slightly different framing** per run.
- Aggregate them into **consensus (strict majority)**, **splits** (no majority), and **outliers** (single-run ideas).
- Offer to save the merged report as **`tpm-consensus-[YYYY-MM-DD].md`** unless the user opts out.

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
| Poll multiple agents, run consensus, or reduce hallucination on a judgment call | → **Task 1: Full consensus run** |
| Rank options, pick a path, or strategic analysis with variance across runs | → **Task 1** (set output format to ranking or recommendation as inferred) |

It also answers requests such as "poll agents on this", "multi-agent vote", "get multiple opinions on this call", "poll on topic".

---

## Prerequisites

- **Problem or question** (verbatim or user-supplied summary they approve)
- **Shared context** — program facts, dates, constraints, links, excerpts (ask if missing)
- **N** — if not stated, use **3**; if the user asks for more than **5**, cap at **5** and note it in the report header unless they override the cap (Quality rule 1)
- **Output shape** — rankings, recommendation + caveats, go/no-go, pros/cons, etc. (infer or ask once)
- A host that can spawn subagents (Claude Code **Agent**, Cursor **Task**); without one, the sequential fallback in Subagent dispatch applies.

---

## Reference material

Framing presets, per-agent **required output schema**, normalization and aggregation rules, and the report checklist:

> [`references/consensus_references.md`](references/consensus_references.md)

Load it before spawning runs; the framing lines and output schema in it are required inputs to every run.

---

## Key definitions

- **Shared context** — One frozen fact block every run receives verbatim; do not vary facts between runs.
- **Framing variant** — One fixed **role line** per agent index (up to five presets); see reference file for exact strings.
- **Consensus (mode)** — Theme or choice supported by a **strict majority** of completed runs after normalization: more than N/2 (2 of 2, 2 of 3, 3 of 4, 3 of 5).
- **Split** — A decision-relevant theme or choice with **no strict majority**: ties (2 of 4 against 2 of 4) and positions backed by at least 2 runs but not more than N/2. Not wording noise.
- **Outlier** — Substantive point from **exactly one** run that is not a position in a split; tag for validation or explicit discard.

---

## Examples

**Example 1: Default poll**

- Request: "Poll agents: should we ship the Q1 migration with a feature flag or cut over in one weekend?"
- Result: Asks for shared context if none was given, runs 3 parallel analyses under 3 different framings, and reports consensus items with agreement such as 2/3, splits with what would resolve them, and outliers with a next step.

**Example 2: Capped panel**

- Request: "Get 8 opinions on whether to delay the launch."
- Result: Caps the run at 5 analyses, notes the cap in the report header, and returns the same Consensus, Splits and Outliers sections.

## Quality rules

1. **Never exceed N=5** unless the user explicitly overrides the cap; record that override in the report header.
2. **Do not** let framing introduce **new factual claims** absent from shared context.
3. Surface **minority views** (e.g. 2/3 vs 1/3, or 3/5 vs 2/5); do not collapse into false unanimity.
4. Count agreement against **completed** runs. If a run failed after retry, state requested and completed N in the header (e.g. `N: 5 requested, 4 completed`).
5. End the merged output with a **metrics line**: `Agents polled: N | Raw ideas: <n> | Deduplicated themes: <m>`.
6. The executive synthesis names at least one consensus item (or states that none reached a strict majority) and, when any outliers exist, at least one outlier.
7. Every split names the evidence or decision that would resolve it, and every outlier has a next step: validate, adopt, or reject with a reason.
8. After the in-chat report, **offer** to write **`tpm-consensus-[YYYY-MM-DD].md`** (default: workspace or project root; use an explicit path if the user provides one). If that file exists, append `-2`, `-3`, and so on; never overwrite a prior report.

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

In this skill, the step is the set of N analysis runs.

---

## Instructions

1. Match the request to a task using Task detection.
2. Run that task section below; each task section is self-contained.

## Task 1: Full consensus run

**Trigger:** User asks for consensus, multiple agent opinions, stochastic consensus, polling on a topic, or similar (see frontmatter).

**Inputs:** the problem, shared context, N and output shape listed under Prerequisites.

**Instructions:**

1. **Parse** the request into problem, N (2–5, or more on an explicit override per Quality rule 1), and output format. Build one **shared context** block; keep it identical for every run.
2. **Load** `references/consensus_references.md`.
3. **Spawn N subagents** per **Subagent dispatch**. Each subagent:
   - Receives the same shared context block.
   - Receives **one** framing line from the fixed set in the reference file, by agent index **1…N** in order.
   - Must return **only** the structured sections defined in the reference file (`## Structured findings`, `## Confidence`, `## If wrong`).
   - Must respect the user's output format inside **Structured findings**.
4. **Collect** the usable results. N for counting is the number of completed runs.
5. **Normalize** — merge synonymous bullets; map discrete choices to a common vocabulary for counting.
6. **Aggregate** using the rules in the reference file:
   - List **consensus** items with agreement **x/N** (strict majority only).
   - List **splits** with each position, its count, and what evidence or decision would resolve them.
   - List **outliers** with a one-line **next step** (validate, adopt, reject with reason).
7. **Write the merged report** in chat using this section order: **Title / Header** → **Executive synthesis** (3–6 sentences) → **Consensus** → **Splits** → **Outliers** → **Metrics line** → **Recommended next steps**.
8. **Offer** to save the full document as **`tpm-consensus-[YYYY-MM-DD].md`**; if the user accepts, write that file.

---

## Troubleshooting

- **N or the output format is unclear:** ask **one** clarifying question: _"Should I run 2–5 parallel analyses (default 3), and do you want a ranked list, a single recommendation, or a go/no-go with conditions?"_
- **A subagent errors or returns malformed output:** retry it once, then continue without it and report requested and completed N (Subagent dispatch rule 3, Quality rule 4).
- **Fewer than 2 runs complete:** report which runs failed and stop (Subagent dispatch rule 4).
- **The host cannot run parallel subagents:** run each framing in turn in this conversation and mark the header "Mode: sequential fallback" (Subagent dispatch rule 5).
- **The report file already exists:** append `-2`, `-3`, and so on; never overwrite a prior report (Quality rule 8).
- **A subagent fails, times out or returns an invalid answer:** report which analysis failed, validate each answer against the requested format, and aggregate only the valid ones; say how many of the planned analyses completed.

---

## Limitations

- At most 5 runs unless the user explicitly overrides the cap.
- Every run sees the same frozen context; framing varies the angle, never the facts.
- Agreement across runs measures how stable an answer is, not whether it is correct; a split or outlier needs human validation.
- One judgment question per run; use `tpm-critique` to score a finished artifact and `tpm-debate` for a contested decision that needs rebuttal rounds.

---

## Related skills

- **`tpm-debate`** — when consensus returns a split, escalate to multi-round adversarial debate on the contested dimension; see [`../tpm-debate/SKILL.md`](../tpm-debate/SKILL.md)
- **`tpm-critique`** — score a finished artifact through five reviewer personas instead of polling a question; see [`../tpm-critique/SKILL.md`](../tpm-critique/SKILL.md)
- **`tpm-status-report`** — use consensus to stress-test RAG narrative or exec summary claims before distribution; see [`../tpm-status-report/SKILL.md`](../tpm-status-report/SKILL.md)
- **`tpm-raid-log`** — promote splits to Decisions or Issues, outliers to Risks; see [`../tpm-raid-log/SKILL.md`](../tpm-raid-log/SKILL.md)
- **`tpm-program-plan`** — apply consensus to milestone ordering, dependency calls, or scope trade-offs; see [`../tpm-program-plan/SKILL.md`](../tpm-program-plan/SKILL.md)
