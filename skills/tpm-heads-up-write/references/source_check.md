# Source check (step 6)

The steps are in [SKILL.md](../SKILL.md#instructions). This check runs after the rows are built and before the plan is shown. A separate agent with a fresh context reads each drafted field next to the source passage it came from and lists the owners, dates and ratings the source does not state. The writer has the whole run in its context and tends to read its own drafts as right; a reader that sees only the field and its passage catches an invented owner, a guessed date or a severity nobody gave.

## Write the evidence file

Save the source as text to `$WORK/source.txt` (the notes, thread or document as you read it). Then write `$WORK/source_check.json`:

```json
{
  "source": "<WORK>/source.txt",
  "items": [
    {"draft": 1, "title": "Platform API may slip the March release", "field": "owners", "value": "Jordan Avery", "passage": "Jordan will chase Platform for a date", "basis": "source"},
    {"draft": 1, "title": "Platform API may slip the March release", "field": "severity", "value": "Major", "passage": "Rated High in the RAID log", "basis": "mapping: High → Major × Likely, shown in the plan for a yes"}
  ]
}
```

One item per filled field of every planned row, except `draft_id`, `target`, `proposed_by`, `proposed_at`, `reason` and `withdrawn`. `passage` is the shortest exact quote from the source that the value rests on, or `""` when there is none. `basis` is `source`, or the mapping or default the plan will show for the user's yes (step 6 of `step_details.md`).

## Start the checker

Start one sub-agent (Claude Code: the Agent tool, general-purpose; Cursor: the Task tool) with the brief below, the path filled in. It needs only file reading; give it no Sheets, Jira or other work. Wait for its answer.

> Read `<WORK>/source_check.json` and the source file it names. For each item, decide whether its `value` is stated by its `passage` and by the source. Report an item only when one of these is true:
>
> - **unsupported**: the source does not state it. Look hardest at owners, dates, severity, likelihood, numbers, `materialized` and `raised_to_l1`: a name, date or rating the source never gives is unsupported, even if it seems likely. An item whose `basis` names a mapping or default is supported when the source states what was mapped (for example "High");
> - **wrong**: the source states something different (another person, date, number or status);
> - **misquoted**: the `passage` is not in the source, or does not say what the value says.
>
> Do not report wording, style or length, and do not suggest new content. Do not quote email addresses. Answer with JSON only: `{"checked": <number of items>, "findings": [{"draft": <n>, "field": "<field>", "problem": "unsupported|wrong|misquoted", "detail": "<one sentence>"}]}`. An empty `findings` list means every item holds.

## Apply the findings

- For each finding, fix the field from the source, or leave it blank (a missing owner or date stays in the main table with the field blank, and the plan says so). A missing cause goes under **Check before drafting** as step 6 says.
- Do not argue a finding away. When the finding is wrong (the passage does state it), keep the value and say so in one line of the plan.
- After fixing, write the changed items only into a new `source_check.json` and send the checker the brief again, once. Stop after that second pass; put anything still reported under **Check before drafting**.
- Then run `validate_rows.ts` on the fixed rows (step 7) and show the plan.

## Without sub-agents

Where the host cannot start a sub-agent, do the check yourself before the plan: go through the items one by one, re-read each passage in the source, and blank or fix every owner, date or rating it does not state. Say in the plan that the check was done in the same context.
