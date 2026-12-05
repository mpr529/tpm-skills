# Trace check

The agent instructions are in [SKILL.md](../SKILL.md). This file is the second-reader check that closes Task 1 (the weekly report) and Task 5 (the executive summary): a separate agent with a fresh context reads each drafted claim next to the input fact it rests on and lists the ones that do not hold. It enforces Quality rules 2, 3 and 6. The writer has the whole conversation in its context and tends to read its own sentences as right; a reader that sees only the claim and the inputs catches a wrong date, an invented cause, a generic highlight or a row copied from last week.

## Write the inputs and the item list

- `$WORK/inputs.md` holds the pasted inputs, written once and unchanged at the start of the task, one `##` heading per source (for Task 5, the full report under `## Full report`). Do not edit it after drafting starts.
- Write `$WORK/trace_items.md` after the draft: one row per claim in a table `| id | kind | text | source |`. `id` counts from 1. `kind` is one of `rag` (each RAG dashboard rationale, named by dimension), `highlight` (each highlight bullet), `milestone` (each milestone tracker row: name, date and status) or `exec` (each sentence of the executive summary). `text` is the claim exactly as it appears in the draft. `source` is the input heading and a short quote of the fact the claim rests on, for example `Milestones: "Beta exit 2026-11-20, slipped to 2026-12-04"`, or `none` when no input states it.
- Task 1 lists every `rag`, `highlight` and `milestone` item; Task 5 lists every `exec` sentence. Leave out the header, fixed labels and bracketed placeholders.

## Start the checker

Start one sub-agent (Claude Code: the Agent tool, general-purpose; Cursor: the Task tool) with the brief below, filling in the paths. It needs only file reading of those two files; give it no Jira, Monday.com, web or write tools, and say so in the brief where the host cannot restrict them. Wait for its answer.

> Read `<WORK>/inputs.md` and `<WORK>/trace_items.md`; use no other file or tool. For each row of `trace_items.md`, decide whether its `text` holds against the inputs. The `source` column is the writer's pointer; check it, and read the rest of `inputs.md` too. Your own knowledge is not a source. Report a row only when one of these is true:
>
> - **unsupported**: no input states it; or it adds a cause, owner, date, number or plan no input states; or a `rag` row that is Amber or Red names no specific Epic, issue or dependency; or a `highlight` names no deliverable, decision or Epic ("good progress" and the like);
> - **wrong**: it contradicts an input (a date, percentage, status, owner, count or RAG colour is different);
> - **stale**: it is copied from last week: it repeats the prior week's report or RAG where this week's inputs give a different or newer value, or a `milestone` row matches the prior report but not this week's milestone list.
>
> Do not report style, length or wording, and do not suggest new content. Answer with JSON only: `{"checked": <number of rows>, "findings": [{"id": <row id>, "problem": "unsupported|wrong|stale", "source": "<the input heading and fact you compared, or none>", "detail": "<one sentence: what does not hold>"}]}`. An empty `findings` list means every row holds.

## Apply the findings

- For each finding, fix the claim in the draft from the input the finding names, or delete it. A RAG rationale that cannot be sourced gets a bracketed ask for the missing fact, such as `[Confirm the Epic behind the Schedule slip]`; never invent one. A milestone row reported as stale is redone from this week's milestone list.
- Never argue a finding away. When the finding is itself wrong (the fact is in the input it names), keep the text and list it in the delivery note as "trace check: kept <id>, <reason>".
- When there were findings, update `trace_items.md` and send the checker only the changed rows, by id. Stop after that second pass; list anything still reported in the delivery note.
- Report in the delivery note how many items were checked and how many were fixed, deleted or kept.

## Without sub-agents

Where the host cannot start a sub-agent, run a weaker self-check: re-read `inputs.md`, then go through `trace_items.md` row by row against the same three problems and fix what fails. Say in the delivery note "trace check: self-check only, no second reader", because the writer checking its own draft misses more than a fresh reader does.
