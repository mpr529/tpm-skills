---
name: tpm-async-standup-threads
description: >-
  Triggers: "post async standup threads", "/tpm-async-standup-threads". Posts swim-lane standup
  threads. Not for: status reports (tpm-status-report).
metadata:
  author: TPM Skills Repository <tech-pmo@workiva.com>
  tags: [tpm, jira, slack, mcp, standup, sprint]
  version: "1.4.0"
  updated: "2026-12-04"
---

> **TPM process reference (full context, prompts, quality bar):** [`process-reference.md`](references/process-reference.md)

# Async standup threads (Jira swim lanes → Slack)

## Purpose

- Post one Slack thread-starter message per **swim lane** in a Jira project's active sprint: a bare message like `Global Companion GA 🧵` that people reply to in-thread with their update for that lane, plus a standing **Async Stand Up** lane posted first.
- **Swim lanes are epics, not a Jira field.** A lane is any epic with at least one ticket in the project's pinned active sprint, derived from the Epic Link field (and the parent epic for sub-tasks), not from the board's swimlane config, which the API does not expose.

## Task detection

| If the user wants to… | Do this |
| --- | --- |
| Post this sprint's swim-lane thread starters to a Slack channel | Run the **Algorithm** (Steps 0–5) |
| Post a fresh set mid-sprint after new epics were pulled in | Run the **Algorithm** from a fresh sprint query; give the duplicate-thread warning |
| Repeat the post on a cadence (for example every Friday) | Do one interactive run, then set up **Scheduled mode** |
| Run that a recurring task started with `mode: scheduled` | Follow **Scheduled mode** |

Not this skill: posting ticket lists or ticket-level detail into Slack, or the weekly rolled-up status report (use tpm-status-report).

It also answers requests such as "generate swim lane threads", "post the sprint swim lanes to Slack", "standup thread starters".

## Prerequisites

**Integrations:** the Atlassian MCP server and a Slack MCP server (Cursor has no Slack MCP unless the user has connected one). Never guess tool names or parameters: read each tool's descriptor before calling it. This file uses bare tool names.

- **Jira** (Atlassian MCP server): `jira_get_fields`, `jira_search_issues`, and the server's sprint-listing tool. Claude Code: `mcp__atlassian__jira_get_fields`, `mcp__atlassian__jira_search_issues`; Cursor: the same names on the Atlassian MCP server.
- **Slack** (Slack MCP server): `post_message` to post and `get_channel_history` to read back. Claude Code: `mcp__slack__post_message`, `mcp__slack__get_channel_history`; Cursor: the same names on the Slack MCP server.

**Inputs** (ask for any not given): the **Jira project key** (e.g. `AIEI`), and the **Slack channel** ID or name. **Always confirm the channel explicitly before the first real (non-test) send**; a wrong-channel post is hard to walk back.

Node 26 or newer runs `scripts/group_lanes.ts` directly; nothing is installed.

Optional: a **sprint id or board id** to pin the query (otherwise Step 2 finds the one open sprint; scheduled mode takes a board id, never a sprint id). **Lead lane:** `Async Stand Up` posted first with 🥁 unless the user says to skip it. **Epic lane emoji:** 🧵.

- `<skill-dir>` is this skill's folder; give sub-agents its absolute path in every brief.

## Available Scripts

| Script | Purpose |
| --- | --- |
| [`scripts/group_lanes.ts`](scripts/group_lanes.ts) | Groups saved sprint search pages into epic lanes and prints each lane's ticket count |
| `scripts/package.json`, `scripts/tsconfig.json` | Module marker, strict TS settings |

## Write gate

Writes to **Slack**: one thread-starter per lane. Before the first real post, confirm the channel (quality rule 2) and get an explicit go after the lane preview (rule 3); post nothing without both. Only **Scheduled mode** replaces them, with the prompt's pre-authorization of one channel ID.

## Instructions

Work through Steps 0 to 5 in order.

- Read [`references/jira_lanes.md`](references/jira_lanes.md) before Step 1: it holds the field schemas, the pagination loop, the grouping rules and the command that groups a saved sprint result into lanes.
- In a run whose prompt says `mode: scheduled`, read `references/scheduled_setup.md` first and follow its run steps around these.

### Step 0 — Confirm the Slack and Jira tools exist

Before any Jira call, confirm `post_message` and `get_channel_history` (Slack) and `jira_get_fields` and `jira_search_issues` (Jira) exist, and read their parameters. If any is missing, **stop** without fetching Jira or posting, and tell the user which MCP server (Slack or Atlassian) the host lacks.

### Step 1 — Resolve the Epic Link / Epic Name field IDs

Call `jira_get_fields` with a filter of `"epic"` and read off the Epic Link and Epic Name field IDs by schema, once per session and project (`references/jira_lanes.md`).

### Step 2 — Pin the sprint, paginate issues, group by epic

Pin one sprint (a user-supplied id, else the single open sprint; ask if several), run `jira_search_issues` with `project = {KEY} AND sprint = {id}`, and paginate until a page comes back short. Group issues by Epic Link, through the parent for sub-tasks; skip an issue with no epic on itself or its parent. For a result saved to a file, run the grouping command in `references/jira_lanes.md`, which prints each lane's ticket count without opening the raw file.

### Step 3 — Resolve epic names and order the lanes

Look up each epic's Epic Name (`key in (...)`, or reuse fetched data) and order the lanes `[lead lane] + epic lanes sorted by descending ticket count`, a proxy for the board's order (see Limitations).

### Step 3b — Preview lanes and wait for explicit go

**Do not post yet.** Show the pinned sprint id (and board, if known); the ordered lanes with ticket counts (lead lane n/a); the confirmed channel; and the duplicate-thread warning: this run posts a **new** top-level set, old threads stay, and say so if channel history already has matching starters. Wait for an explicit go before Step 4. In scheduled mode, record the preview in the run output and continue (see **Scheduled mode**).

### Step 4 — Post the threads

For each lane, in order, call `post_message` (channel = the confirmed target, no thread/reply parameter set, so each is its own top-level thread anchor):

```
{Lane Name} {emoji}
```

Use the **full epic name** as-is. Post one message per lane as separate sequential calls (not parallel) so they land in the intended order.

### Step 5 — Verify

Read back the channel with `get_channel_history`, confirm every lane posted with the right text, emoji and order, and show the user the final list.

## Examples

- "Post async standup threads for project ATLAS in #atlas-standup." Finds the epics with tickets in the active ATLAS sprint (for example "Global Companion GA" and "Billing Cleanup"), previews the lanes and waits for a go, then posts "Async Stand Up" first and one bare starter per epic, such as "Global Companion GA 🧵".
- "Start today's standup threads in Slack." Asks once for the Jira project key and the Slack channel, and posts nothing until both are known.

## Quality rules

1. **Abort without the Slack post and read tools or the Jira tools** before any Jira fetch (Step 0).
2. **Confirm the channel before the first real send.** Repeat test-channel runs need no re-confirmation, but the first send to any new (non-test) channel does. In scheduled mode, the prompt's pre-authorization of that exact channel ID is the confirmation.
3. **Require a lane preview (names + ticket counts) and an explicit go** before Step 4. Scheduled mode skips only the go; it still builds and records the preview.
4. **Never hardcode Epic Link/Epic Name field IDs.** Resolve them live per Jira site (Step 1).
5. **Pin one sprint.** Do not query `sprint in openSprints()`.
6. **Paginate Jira search to exhaustion.** A page that fills `max_results` is not complete; warn if truncated.
7. **Don't rely on a `fields`-narrowing parameter working.** Treat the saved-file path (Step 2) as the expected case: read a saved result in full, never approximate it.
8. **Bare thread-starters only.** No ticket lists in the message text unless the user explicitly asks for that instead.
9. **Full epic names, no shortening**, unless the user asks for shortened labels.
10. **Sequential posts, not parallel**, so channel order matches lane order.
11. **State the ordering limitation** (Step 3) when relevant; never imply the posted order matches the live board's swimlane order.
12. **Warn that re-runs duplicate threads**; old top-level messages stay.
13. **Scheduled mode only when the prompt declares it.** An interactive session never skips a gate, even if the user says "just post".
14. **Sub-tasks are not dropped.** A sprint issue with no Epic Link is grouped through its parent (Step 2); only an issue with no epic on itself or its parent is skipped.
15. **Read back after posting.** Every run ends with Step 5's channel-history check.

## Troubleshooting

- **The Slack post or read tool, or a Jira tool, is missing:** stop at Step 0 and name the missing MCP server (Slack or Atlassian); lanes cannot be derived without Jira.
- **The sprint result was saved to a file:** run the grouping command in `references/jira_lanes.md` over every page file; never open the raw file. Look up the parents on its `unresolved parent` line (each `<sub-task>:<parent>`) before Step 3.
- **The search will not return a further page:** warn that the result is truncated and do not present the lane list as complete.
- **A tool call returns an error or the lane list fails validation:** stop before posting, name the failing call and its error, and validate that every lane is an epic with a ticket in the active sprint; never post a guessed or partial lane list.

## Limitations

- Lanes follow ticket count, not the board's manual swimlane rank, which the Jira REST/JQL API does not expose (neither default order nor `ORDER BY Rank ASC` reproduces it). To match the board, ask the user to read the order off it and pass it explicitly.
- Each run posts a new top-level set of threads; it never reuses or deletes earlier ones.
- Messages are bare thread starters; ticket lists and the weekly rolled-up status report belong to `tpm-status-report`.
- An issue with no epic on itself or its parent is skipped; it is not its own lane.

## Scheduled mode

A recurring run (for example every Friday) has no one to answer a question, so it runs in **scheduled mode**. Use it only when the run's prompt says `mode: scheduled`; never enter it from an interactive session. Read [`references/scheduled_setup.md`](references/scheduled_setup.md) before setting one up and at the start of every scheduled run: it lists what the prompt must carry (board id, pre-authorized channel ID), the run's steps, when it aborts without posting, and the gates table (the channel pre-authorization stands in for rule 2; only rule 3's go is skipped; every other rule applies unchanged).

## Related skills

- **`tpm-status-report`** — a companion ritual: standup threads surface daily lane-level chatter, status reports roll it up weekly. See [`../tpm-status-report/SKILL.md`](../tpm-status-report/SKILL.md).
- **`tpm-sprint-review-slide`** — at the end of the same sprint, builds the one-slide review of goals versus results. See [`../tpm-sprint-review-slide/SKILL.md`](../tpm-sprint-review-slide/SKILL.md).
