---
name: tpm-status-report
description: >-
  Triggers: "status report", "/tpm-status-report". Drafts program status reports with RAG
  health. Not for: decks (tpm-initiative-report).
metadata:
  author: TPM Skills Repository <tech-pmo@workiva.com>
  tags: [tpm, program-management, status-reporting, jira, monday, saas, cross-cutting]
  version: "1.5.2"
  updated: "2026-12-07"
---

# TPM Status Reporting & Program Health

## Purpose

- Draft, update, or analyze a program status report for a SaaS delivery organization that tracks programs in **JIRA** (Initiative tickets with linked Epic tickets) and **Monday.com** project boards.
- Determine which status reporting task the user needs (see Task detection), execute it, and produce output ready for distribution.

## Task detection

| If the user wants to… | Execute |
| --- | --- |
| Draft the full weekly status report | → Task 1: Draft weekly status report |
| Validate or assign RAG status | → Task 2: Assign and validate RAG status |
| Convert JIRA Epic data into a progress table | → Task 3: Generate Epic progress summary |
| Synthesize Monday.com board into workstream health | → Task 4: Synthesize Monday.com workstream health |
| Write a short version for executives | → Task 4: Write executive summary |
| Spot patterns across multiple weeks | → Task 6: Identify health trends |

It also answers requests such as "write status report", "update program health", "what's the RAG status", "draft the weekly update", "summarize program status".

Do not run it, and say which skill to use instead, when the request is for:

- the TPMO initiative report deck: use `tpm-initiative-report`;
- a share-out for one named initiative: use `tpm-initiative-review-deck`;
- reviewing a draft before sending: use `tpm-critique`;
- a live read of a Monday board, or a per-assignee report of what is in progress, past due or upcoming: use `tpm-monday-board-launch-report`. A RAG-rated workstream section from a board summary the user supplies stays here as Task 4;
- creating, triaging or summarizing the RAID log, including a RAID summary to paste into this report: use `tpm-raid-log`;
- a share-out of several named initiatives: no skill in this library covers that.

## Prerequisites

- Program data supplied by the user (each task lists what it needs). For the full weekly report: the JIRA Initiative key and title, a JIRA Epic summary (Epic keys, names, story points done/total, target dates, blockers), a Monday.com board summary (workstream names, task completion, owners, blocked items), the milestone list with target dates and status, RAID log escalation-flagged items, key events this week, decisions needed from stakeholders, and the prior week's RAG status per dimension.
- No tools are required: the skill works from the data the user pastes or attaches. The trace check in Tasks 1 and 5 uses a sub-agent where the host has one.
- A work folder `$WORK` for `inputs.md` and `trace_items.md`: a new temporary folder (for example from `mktemp -d`), never inside the skill folder.

## Reference material

- [`references/task_steps.md`](references/task_steps.md): trigger, inputs and numbered steps for each task. Read the task's section before starting it.
- [`references/status_references.md`](references/status_references.md): the canonical RAG criteria, the overall RAG derivation rule, Epic status rules, report schema, JIRA and Monday.com field mappings, distribution matrix and RAID escalation criteria. Load it before Tasks 1, 2, 3 and 4, which score against it.
- [`references/trace_check.md`](references/trace_check.md): the second-reader brief, item list and fallback for Tasks 1 and 5. Read it before the trace step.
- [`references/process-reference.md`](references/process-reference.md): human context, prompt templates and failure modes.

## Key definitions

- **RAG status**: Red/Amber/Green health per dimension and overall; always criteria-derived, never intuitive.
- **Program dimension**: the six independently assessed aspects: Schedule, Scope, Quality, Resources, Dependencies, Risks.
- **Initiative / Epic**: the top-level JIRA ticket for the program, and the linked tickets for major features; Epic completion is the primary schedule signal.
- **Milestone**: a named, dated, binary checkpoint; hit or not, never a percentage.
- **Trend**: ↑ Improving / → Stable / ↓ Declining vs. the prior reporting period.

## Instructions

1. Match the request to a task using Task detection, then read that task's section in [`references/task_steps.md`](references/task_steps.md); ask for any required input that is missing.
2. **Task 1, weekly report:** write the pasted inputs once to `$WORK/inputs.md`, rate the six dimensions from the criteria, derive overall RAG and trend, build the sections in schema order, then run the trace check ([`references/trace_check.md`](references/trace_check.md)) over every RAG rationale, highlight and milestone row before output.
3. **Task 2, validate RAG:** compare each proposed status with the criteria and output the validation table.
4. **Task 3, Epic progress:** compute % complete and Epic status from the rules, and output the progress table.
5. **Task 4, Monday.com health:** summarize the workstreams with the same RAG thresholds as engineering, and list overdue, unassigned or blocked items.
6. **Task 5, executive summary:** write the full report once to `$WORK/inputs.md`, write 150 to 200 words, then run the trace check over every sentence before output.
7. **Task 6, trends:** flag chronic and deteriorating dimensions and slipped milestones across 3 to 6 periods, and output the heat table.
8. In the trace check, a fresh-context sub-agent (Claude Code: Agent tool; Cursor: Task tool) that only reads those files reports each item as unsupported, wrong or stale; fix every finding, re-check the changed items once, and give the counts in the delivery note. Without sub-agents, run the self-check in the same file and say so.

## Examples

**Example 1: Weekly report**

- Request: "Draft the weekly status report for Atlas."
- Result: Asks for the Jira initiative key, epic summary, Monday board summary, milestones, escalated RAID items, key events, decisions needed and last week's RAG, rates the six dimensions from the criteria, has a second reader trace each claim to the inputs, and outputs the full report as markdown with the trace-check counts.

**Example 2: Executive summary**

- Request: "Write the executive status summary."
- Result: Writes 150 to 200 words with overall RAG and trend, the one issue that matters most and the ask for leadership, with no epic-level detail or ticket references, each sentence traced to the full report.

## Quality rules

Apply these rules to every output you produce:

1. Overall RAG is **derived** with the **Overall RAG Derivation Rule** in `references/status_references.md` (the worst dimension wins), never assigned top-down
2. Every Amber/Red rationale **names the specific Epic, issue, or dependency** — "Schedule at risk" alone is never acceptable
3. Highlights are **specific** — reference a named deliverable, decision, or Epic; never use generic language like "good progress"
4. Issues & escalations **summarize and link** to the RAID log — do not duplicate RAID entries in full
5. The report **leads with signal**: the header (overall RAG and trend) and the RAG dashboard come before Highlights or any other narrative section
6. Milestone tracker reflects **current actuals** — never copy-paste from the prior week without verifying
7. Trend is **explicitly compared** to prior week — if status changed, explain why

## Troubleshooting

- **The intent is unclear:** ask **"Are you drafting the full weekly report, preparing an executive summary, or doing something else with program health data?"**
- **Required inputs are missing:** ask for them; never fill a RAG, date, or count from guesswork.
- **A proposed RAG is more optimistic than the criteria allow:** state the correct status and the one-sentence discrepancy (Task 2), and apply the worst-dimension rule to overall RAG.
- **Fewer than 3 reporting periods are supplied for trends:** say a trend needs 3–6 consecutive periods (Task 6).
- **A data source fails or its data is invalid:** report the failing call, validate each RAG input before scoring, and mark the section as unavailable instead of estimating a rating.
- **The trace checker returns invalid JSON, or still reports items after the second pass:** list the remaining items in the delivery note; never argue a finding away ([`references/trace_check.md`](references/trace_check.md)).

## Limitations

- It works from the data the user supplies; it does not read Jira or Monday.com itself, so every figure is only as current as the input.
- RAG is derived from the criteria in `references/status_references.md`, never assigned by judgment.
- The TPMO initiative report deck belongs to `tpm-initiative-report`, and the per-person Monday board report to `tpm-monday-board-launch-report`.

## Related skills

- [`tpm-program-plan`](../tpm-program-plan/SKILL.md): milestones and tooling links come from the program plan.
- [`tpm-release-announcements`](../tpm-release-announcements/SKILL.md): releases announced to GTM feed accomplishments.
- [`tpm-raid-log`](../tpm-raid-log/SKILL.md): risk summaries pull from the RAID log.
- [`tpm-consensus`](../tpm-consensus/SKILL.md): stress-test the exec summary or a RAG rationale with parallel analyses.
- [`tpm-debate`](../tpm-debate/SKILL.md): surface fragile claims in the exec narrative before sending.
- [`tpm-critique`](../tpm-critique/SKILL.md): five-perspective review of a drafted report before distribution.
- [`tpm-async-standup-threads`](../tpm-async-standup-threads/SKILL.md): Slack swim-lane chatter that feeds the report.
- [`tpm-monday-board-launch-report`](../tpm-monday-board-launch-report/SKILL.md): launch-board per-person reminders that feed status sections.
- [`tpm-initiative-report`](../tpm-initiative-report/SKILL.md): the TPMO initiative report deck; use it instead of this skill for that deck.
