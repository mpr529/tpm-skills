# Plan checks

The agent instructions are in [SKILL.md](../SKILL.md). This file holds the checks that run before a plan, a milestone export or a RAID seed is shown: a script for the milestone table and the Monday CSV, a fresh-context reader for Brief consistency and RAID seeds, and the read-only sub-agent that lists an existing Initiative's Epics. Write every file to a work folder (`$WORK`, for example `mktemp -d`); never write into the skill folder.

## Contents

- Milestone check
- Brief and RAID seed check
- Epic reader

## Milestone check

Run it in Tasks 1, 2, 5 and 7, and in Task 4 when it outputs the CSV, after the §6 table and the §6a CSV are drafted and before the user sees them. Quality rules 4 and 8 feed a Monday import, and a broken import is silent until someone opens the board, so a checked file beats a read-through.

1. Write the draft plan (or the §6 table and the CSV block alone) to `$WORK/plan.md`, unchanged. When the CSV lives in its own file, write it to `$WORK/milestones.csv` too.
2. Run `node <skill-dir>/scripts/check_milestones.ts --plan "$WORK/plan.md" [--csv "$WORK/milestones.csv"]`. Without `--csv`, the script checks the first fenced block in the plan whose first line starts with `Name,`. In Task 5, run it on the plan the user gave.
3. Exit `0` prints `check_milestones: OK (...)`. Exit `1` prints one `check_milestones: <where>: <problem>` line per problem: fix each in the draft, rewrite the file and run it again until it exits `0`. Exit `2` means bad input (no file, or no §6 table with M-ID, Milestone and Depends on columns and no CSV): check the file you wrote.
4. In Task 5, report each problem line as evidence against Quality rule 4 or 8 instead of fixing the plan.

What it checks, on the §6 table and on the CSV alike:

- M-IDs are `M01`, `M02`, … (two or more digits), unique, and ascending in table order. Gaps are fine: a merged milestone keeps its M-ID retired.
- Dated milestones are listed in ascending date order (same day is fine); a milestone dated before one listed above it is reported. `TBD` and empty dates are skipped.
- Every **Depends on** entry resolves to an M-ID in the same table, never to itself, and the dependencies form no cycle (the cycle is printed as `M01 → M03 → M02 → M01`).
- No milestone is dated before one it depends on (same day is fine).
- Target dates are real `YYYY-MM-DD` dates; §6 also accepts `TBD`, and the CSV leaves a TBD date empty.
- Critical path is `Y` or `N`.

On the CSV only:

- The header row is exactly the §6a header in `program_plan_schema.md`.
- Every row has the eight fields: a comma inside an unquoted field shifts the row and is reported.
- Quoting follows §6a: a quote inside an unquoted field, text after a closing quote, or a quoted field that never closes is reported.
- **Depends on** is empty when there is no dependency (never `—`), and **Status** is one of the five §6a labels.
- With a §6 table, the CSV has one row per milestone, no extra rows, and the same Name, Target date, Depends on and Critical path as §6.

The script does not judge whether a criterion is binary, an owner is named, or the critical-path narrative holds; those stay with the quality rules.

## Brief and RAID seed check

A second reader with a fresh context compares the drafted text with its source and lists what does not hold. The writer has the whole run in context and tends to read its own sentences as right; a reader that sees only the source and the draft catches a contradicted exclusion, a stage with no gates, or a risk the plan never states.

Run it in Brief mode (Task 1 with a Product Brief) after the plan is drafted and checked, and in Task 6 after the seed tables are drafted.

1. Write the inputs once, unchanged: the Brief text the user gave to `$WORK/brief.md` (Brief mode only), the drafted or given plan to `$WORK/plan.md`, and in Task 6 the drafted seed tables to `$WORK/raid_seeds.md`.
2. Start one sub-agent (Claude Code: the Agent tool, general-purpose; Cursor: the Task tool) with the brief below, filling in the paths and the mode. It needs only file reading; give it no Jira, Monday or other tool work, and no other context from the run. Wait for its answer.
3. Apply the findings as "Apply the findings" below says.

Brief for Brief mode:

> Read `<WORK>/brief.md` (a Workiva Product Brief) and `<WORK>/plan.md` (a program plan drafted from it). Report only where the plan does not hold against the Brief: **contradicts** (§2 Mission states a different goal from the Brief's Section 1 Goal, or a second north star; §3 puts in scope something the Brief's Section 4 marks out of scope or future); **missing** (a Brief out-of-scope or future item is absent from §3's exclusions, or §9 does not link the Brief); **unbacked** (a customer-facing stage in the Brief's Section 6 (EAP, Beta, LA, GA) has no M-ID in §6, or its M-ID depends on no internal delivery gate). Do not report style, length or wording, and do not suggest new content. Answer with JSON only: `{"checked": ["§2", "§3", "§6", "§9"], "findings": [{"section": "§2|§3|§6|§9", "problem": "contradicts|missing|unbacked", "brief": "<the Brief line, quoted>", "plan": "<the plan line, quoted, or none>", "detail": "<one sentence>"}]}`. An empty `findings` list means the plan holds.

Brief for Task 6:

> Read `<WORK>/plan.md` (a program plan) and `<WORK>/raid_seeds.md` (Assumptions, Risks and Decisions drafted from it). For each seed row, decide whether the plan states it. Report a row only when it is **invented** (no plan line states it, or it adds an owner, date, probability, impact, mitigation or option the plan does not state) or **changed** (it contradicts the plan line it comes from). Also report **dropped** for a planning assumption or risk in plan §11, or a decision the plan states, with no seed row. Your own knowledge is not a source. Answer with JSON only: `{"checked": <number of seed rows>, "findings": [{"id": "<A-/R-/D- id or row title>", "problem": "invented|changed|dropped", "plan": "<the plan line, quoted, or none>", "detail": "<one sentence>"}]}`.

### Apply the findings

- Fix each finding from the source line it quotes, or delete the row or sentence. A seed with no plan source is removed, never kept with a guessed value; a missing field stays `[TBD]`.
- Do not argue a finding away. When the finding is wrong (the source does say it), keep the text and list it in the output as "plan check: kept <section or id>, <reason>".
- When there were findings, rewrite the files and send the checker only the changed sections or rows once more. Stop after that second pass; list anything still reported as an open question.
- End the output with one line: how many items were checked and how many were fixed, deleted or kept.

### Without sub-agents

Where the host cannot start a sub-agent, do the same comparison yourself: put the Brief (or the plan) and the draft side by side, and for each §2, §3, §6 and §9 claim, or each seed row, quote the source line it rests on or mark it unsupported. This is weaker, because the same context wrote the draft, so say in the output: "Brief check (or RAID seed check) done by the drafting agent, not a fresh reader."

## Epic reader

With an existing Initiative key, the Task 1 hierarchy step and Task 4 need the Initiative's Capability (L2) and Feature (L3) Epics. Reading them one by one fills the main context with full Jira records, so one read-only sub-agent reads them and returns a compact table.

Start one sub-agent (Claude Code: the Agent tool, general-purpose; Cursor: the Task tool) with the brief below. It uses only Atlassian MCP read tools; never give it a tool that creates, links, edits or deletes an issue.

> Read Jira issue `<KEY>` (an Initiative) with `jira_get_issue_links` or `jira_batch_get_issues` with `issuelinks` (Atlassian MCP; Claude Code: `mcp__atlassian__<tool>`; Cursor: the same tool name on the Atlassian MCP server). Its children are the issues on a `Contents` link where the Initiative "is made up of" them (`inwardIssue` on the Initiative's links). Those are Capabilities (L2). Read each Capability's links the same way; its `Contents` children are Features (L3). Read the summary and assignee of each with `jira_batch_get_issues` in batches. Read only: never create, link, edit, transition or delete anything. Answer with a Markdown table only, one row per Epic, Capabilities first, each followed by its Features: `| Key | Level | Summary | Parent | Owner |` with Level `L2` or `L3`, Parent the parent key, and Owner the assignee display name or `none`. After the table, one line: `read: <n> L2, <n> L3; failed: <keys that could not be read, or none>`.

Then:

- Check the answer: the table header is exact, every L3 row's Parent is an L2 key in the table, and the counts line matches the rows. If it fails, send the same brief once more; if it fails again, read the Epics yourself.
- Map each workstream onto the table and name any workstream with no matching Epic before baselining (the Task 1 hierarchy step). In Task 4 the table's keys are the parent keys.
- List every key on the `failed` line as an open question; never guess its summary or owner.
- Without sub-agents, read the Initiative and its Epics yourself with the same tools and build the same table before mapping.
- Without the Atlassian MCP server, ask the user to paste the Initiative's linked Epics and say in the output that Jira was not read.
