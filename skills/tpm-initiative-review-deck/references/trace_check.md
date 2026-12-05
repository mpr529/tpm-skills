# Trace check

The agent instructions are in [SKILL.md](../SKILL.md). This file is the second-reader check that runs after the authored file is written and before the deck is built (Step 7): a separate agent with a fresh context reads every drafted sentence against the Jira facts and lists the ones that do not hold. The writer has the whole run in its context and tends to read its own sentences as right; a reader that sees only the sentence and its facts catches a wrong date, a joined fact or an invented owner.

## Prepare the evidence pack

```bash
node <skill-dir>/scripts/trace_items.ts --extract "$WORK/extract.json" --authored "$WORK/review.json" [--asks "$WORK/asks.json"] [--heads-up "$WORK/heads_up.json"] [--prior "$WORK/prior_rows.json"] --out "$WORK/trace.json"
```

`--prior` is the output of `prior_review.ts` saved to a file, when Step 5 found a previous deck. `trace.json` holds every sentence a reader sees (`items`, each with an `id`, its `path` in `review.json`, its `text` and the Jira `keys` it is about) and the facts it may draw on: the initiative and every capability by key (`facts`), `signals`, the L1's `groups` when it has them (a `group_status` line is tied to its group's capabilities), and the asks, Heads Up and prior rows when given. Bracketed placeholders for the leads and fixed labels are not items.

## Start the checker

Start one sub-agent (Claude Code: the Agent tool, general-purpose; Cursor: the Task tool) with the brief below, filling in the path. It needs only file reading; give it no Jira, Drive or Slides work. Wait for its answer. Where the host cannot start a sub-agent, run the [in-context check](#without-a-sub-agent) instead; never skip the check.

> Read `<WORK>/trace.json`. For each entry in `items`, decide whether its `text` is supported by the facts in the same file: the `facts` records for its `keys` first, then any other record, `signals`, `asks`, `heads_up` or `prior_rows`. A field such as `status_update`, `risks`, `blockers`, `moves`, `co`, `eap`, `ga`, `rag`, `roles` or `update` counts as a source; your own knowledge does not. Report an item only when one of these is true:
>
> - **unsupported**: no field states it, or it adds a cause, owner, date, number or plan that no field states;
> - **wrong**: it contradicts a field (a date, health, status, owner or count is different);
> - **joined**: it combines facts from two issues into one claim that neither states (two keys in one sentence is fine when each part restates its own issue);
> - **stale**: it states as current something a newer status update or move has replaced.
>
> Dates in the text are short (`12/31`, `1/31/27`); compare them with the ISO dates in the facts. A `{TPMO-123}` token stands for that ticket's name. Do not report style, length or wording, and do not suggest new content. Answer with JSON only: `{"checked": <number of items>, "findings": [{"id": <item id>, "path": "<path>", "problem": "unsupported|wrong|joined|stale", "source": "<the fact you compared, as KEY.field, or none>", "detail": "<one sentence: what does not hold>"}]}`. An empty `findings` list means every item holds.

## Apply the findings

- For each finding, open the field at `path` in `review.json` and fix it from the source the finding names, or delete the sentence. A `why` entry or a theme that cannot be sourced is left out, and a capability that then has no `why` gets the bracketed placeholder for the leads.
- Do not argue a finding away. When the finding is wrong (the fact is in the source it names), keep the text and list it in the delivery note as "trace check: kept <path>, <reason>".
- When there were findings, run `trace_items.ts` again and send the checker only the changed items, named by `path`, with their ids from the new `trace.json`: ids are positions and shift when a sentence is deleted or split. Stop after that second pass; list anything still reported in the delivery note.
- Report in the delivery note how many items were checked and how many were fixed, deleted or kept.

## Without a sub-agent

A writer checking its own sentences is a weaker reader than a fresh one, so this is a fallback, not an equal. It still catches most wrong dates and joined facts, because it compares each sentence with the record instead of with memory.

1. Run `trace_items.ts` as above and work from `trace.json` only: do not check an item against what you remember of the run or of Jira.
2. Go through `items` in order. For each one, read its `text`, then the `facts` records for its `keys` (and `signals`, `asks`, `heads_up` or `prior_rows` when it draws on them), and apply the four tests in the brief: unsupported, wrong, joined, stale. Compare dates as the brief says.
3. Write each finding to `$WORK/trace_findings.json` in the brief's answer shape (`checked` and `findings`) as you go, so the list does not depend on holding the whole pass in mind.
4. Apply the findings as [Apply the findings](#apply-the-findings) says, run `trace_items.ts` again, and check only the changed items once more the same way.
5. In the delivery note, say the trace check ran in this context without a second reader, with the same counts.
