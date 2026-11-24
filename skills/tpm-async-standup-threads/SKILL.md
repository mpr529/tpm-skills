---
name: tpm-async-standup-threads
description: >-
  Triggers: "post async standup threads", "generate swim lane threads", "start today's standup
  threads in Slack", "post the sprint swim lanes to Slack", "standup thread starters",
  "/tpm-async-standup-threads". Posts one Slack thread-starter message per swim lane in a Jira
  project's active sprint, to anchor an async standup where people reply in-thread with their
  update for that lane. Swim lanes are epics with at least one ticket in the active sprint (not
  a literal Jira field), plus a standing "Async Stand Up" lane posted first that isn't tied to
  Jira. Each message is bare (e.g. "Global Companion GA 🧵") — no pulled-in ticket lists. Needs a
  Jira project key and a target Slack channel; asks for both if not given. Requires a Slack MCP
  in the host and stops if none is connected (Cursor usually has none today). Supports a
  scheduled mode for recurring runs.
version: 1.2.4
updated: 2026-11-24
metadata:
  author: TPM Skills Repository <tech-pmo@workiva.com>
  tags: [tpm, jira, slack, mcp, standup, sprint]
  version: "1.2.4"
  updated: "2026-11-24"
---

> **TPM process reference (full context, prompts, quality bar):** [`process-reference.md`](references/process-reference.md)

# Async standup threads (Jira swim lanes → Slack)

## Purpose

- Post one Slack thread-starter message per **swim lane** in a Jira project's active sprint: a bare message like `Global Companion GA 🧵` that people reply to in-thread with their update for that lane, plus a standing **Async Stand Up** lane posted first.
- **Swim lanes are epics, not a Jira field.** A lane is any epic with at least one ticket currently in the project's pinned active sprint, derived from the Epic Link field (and the parent epic for sub-tasks), not from the board's own swimlane config, which the API does not expose.

---

## Task detection

| If the user wants to… | Do this |
| --- | --- |
| Post this sprint's swim-lane thread starters to a Slack channel | Run the **Algorithm** (Steps 0–5) |
| Post a fresh set mid-sprint after new epics were pulled in | Run the **Algorithm** from a fresh sprint query; give the duplicate-thread warning |
| Repeat the post on a cadence (for example every Friday) | Do one interactive run, then set up **Scheduled mode** |
| Run that a recurring task started with `mode: scheduled` | Follow **Scheduled mode** |

Not this skill: posting ticket lists or ticket-level detail into Slack, or the weekly rolled-up status report (use tpm-status-report).

---

## Prerequisites

**Integrations:** the Atlassian MCP server and a Slack MCP server (Cursor has no Slack MCP unless the user has connected one). Never guess tool names or parameters: read each tool's descriptor before calling it. This file uses bare tool names.

- **Jira** (Atlassian MCP server): `jira_get_fields`, `jira_search_issues`, and the server's sprint-listing tool. Claude Code: `mcp__atlassian__jira_get_fields`, `mcp__atlassian__jira_search_issues`; Cursor: the same tool names on the Atlassian MCP server.
- **Slack** (Slack MCP server): `post_message` to post and `get_channel_history` to read back. Claude Code: `mcp__slack__post_message`, `mcp__slack__get_channel_history`; Cursor: the same tool names on the Slack MCP server.

**Inputs:** ask for whichever of these the user didn't already give:

1. **Jira project key** (e.g. `AIEI`) — the project whose active sprint has the swim lanes.
2. **Slack channel** — a channel ID or name to post into. **Always confirm this explicitly before the first real (non-test) send** — posting to the wrong channel is hard to walk back cleanly.

Optional:

- **Sprint id or board id** — pin the query to one sprint. If omitted, discover open sprints for the project and pin to a single `sprint = {id}`, never `sprint in openSprints()` (it mixes every open sprint on every board). If more than one is open, ask which. Scheduled mode takes a board id, never a sprint id (see **Scheduled mode**).
- **Lead lane:** `Async Stand Up` posted first with 🥁, before the epic lanes. Skip it only if the user says not to include it.
- **Epic lane emoji:** 🧵 for every epic-derived lane.

---

## Write gate

Writes to **Slack**: one thread-starter per lane. Before the first real post, confirm the channel (quality rule 2) and get an explicit go after the lane preview (rule 3); post nothing without both. Only **Scheduled mode** replaces them, with the prompt's pre-authorization of one channel ID.

---

## Instructions

Work through Steps 0 to 5 in order.

### Step 0 — Confirm the Slack and Jira tools exist

**Before any Jira call:** confirm these tools exist and read their parameters from the descriptors (tool names per host are under Prerequisites):

- Slack: `post_message` (Step 4) and `get_channel_history` (Step 5).
- Jira: `jira_get_fields` and `jira_search_issues` (Steps 1–3).

If any is missing, **stop** without fetching Jira or posting, and tell the user which MCP server (Slack or Atlassian) the host lacks.

### Step 1 — Resolve the Epic Link / Epic Name field IDs

Epic Link and Epic Name field IDs are per Jira site, not universal. Call `jira_get_fields` (or the site's equivalent) with a filter of `"epic"` and read off:

- **Epic Link** — schema `com.pyxis.greenhopper.jira:gh-epic-link` (links a sprint issue to its epic).
- **Epic Name** — schema `com.pyxis.greenhopper.jira:gh-epic-label` (the epic's display name — use this, not the epic's `summary`, since they can differ).

Do this once per session and project; never hardcode IDs.

### Step 2 — Pin the sprint, paginate issues, group by epic

**Pin one sprint.** Prefer a user-supplied sprint id (`sprint = {id}`). Else list open sprints for the project (or the given board). If exactly one, use that id. If more than one, ask — never `sprint in openSprints()`.

Run `jira_search_issues` with JQL `project = {KEY} AND sprint = {id}`.

**Paginate to exhaustion.** Read the tool descriptor for `max_results` / `start_at` (or the site's equivalent). Request `max_results` at the API max (typically 100), append each page, and increment `start_at` while a page is full: a full page is a truncation signal, not completion. Stop only when a page returns fewer than `max_results` (including empty). If the tool will not return a further page, **warn that the result is truncated** and do not present the lane list as complete.

Read `fields.<epic-link-field-id>` per issue. If the result is saved to a file, see Troubleshooting.

**Group by epic, including sub-tasks:**

- If Epic Link is set, that epic is the lane.
- If Epic Link is empty, resolve the parent (sub-task → parent story → that story's Epic Link; if the parent is itself an epic, that parent is the lane).
- If still no epic, skip the issue — it is not its own lane.

### Step 3 — Resolve epic names and order the lanes

For each distinct epic key found, look up its Epic Name via a follow-up `jira_search_issues` on `key in (...)` (same field-ID lookup as Step 1), or reuse data already fetched if the epics themselves appeared in Step 2's result set.

Build the final lane order: `[lead lane] + epic lanes sorted by descending ticket count`.

Ticket-count ordering is a proxy for the board's swimlane order (see Limitations).

### Step 3b — Preview lanes and wait for explicit go

**Do not post yet.** Show:

1. Pinned sprint id (and board, if known).
2. Ordered lane list: name + ticket count (lead lane as n/a).
3. Confirmed channel.
4. Duplicate-thread warning: this run posts a **new** top-level set; existing messages with the same names are **not** reused and old threads stay. If channel history already has matching starters, say so.

Wait for an explicit go before Step 4. In scheduled mode there is no one to answer: record the preview in the run output and continue (see **Scheduled mode**).

### Step 4 — Post the threads

For each lane, in order, call `post_message` (channel = the confirmed target, no thread/reply parameter set — each is its own top-level message so it becomes its own thread anchor):

```
{Lane Name} {emoji}
```

Use the **full epic name** as-is — don't shorten or reword it. Post one message per lane as separate sequential calls (not parallel) so they land in the channel in the intended order.

### Step 5 — Verify

Read back the channel's message history with `get_channel_history` and confirm every lane posted with the right text, emoji, and order. Show the user the final list.

---

## Examples

**Example 1: Post this sprint's threads**

- Request: "Post async standup threads for project ATLAS in #atlas-standup."
- Result: Queries the active ATLAS sprint and finds the epics with at least one sprint ticket (for example "Global Companion GA" and "Billing Cleanup"). Previews the lanes and waits for a go, then posts the "Async Stand Up" thread first and one bare thread starter per epic, such as "Global Companion GA 🧵".

**Example 2: Missing channel**

- Request: "Start today's standup threads in Slack."
- Result: Asks once for the Jira project key and the Slack channel, because neither was given, and posts nothing until both are known.

## Quality rules

1. **Abort without the Slack post and read tools or the Jira tools** before any Jira fetch (Step 0).
2. **Confirm the channel before the first real send.** Repeat test-channel runs need no re-confirmation, but the first send to any new (non-test) channel does. In scheduled mode, the prompt's pre-authorization of that exact channel ID is the confirmation.
3. **Require a lane preview (names + ticket counts) and an explicit go** before Step 4 — same bar as the channel confirm. Scheduled mode skips only the go; it still builds the preview and records it in the run output.
4. **Never hardcode Epic Link/Epic Name field IDs.** Always resolve them live per Jira site (Step 1).
5. **Pin one sprint.** Do not query `sprint in openSprints()`.
6. **Paginate Jira search to exhaustion.** A page that fills `max_results` is not complete; warn if truncated.
7. **Don't rely on a `fields`-narrowing parameter working.** Treat the file-dump path (Step 2) as the expected case: read a saved result in full, never approximate it.
8. **Bare thread-starters only.** No pulled-in ticket lists inside the message text unless the user explicitly asks for that instead.
9. **Full epic names, no shortening**, unless the user asks for shortened labels.
10. **Sequential posts, not parallel**, so channel order matches lane order.
11. **State the ordering limitation** (Step 3) when it's relevant — don't imply the posted order is guaranteed to match the live board's visual swimlane order.
12. **Warn that re-runs duplicate threads** — old top-level messages stay.
13. **Scheduled mode only when the prompt declares it.** An interactive session never skips a gate, even if the user says "just post".
14. **Sub-tasks are not dropped.** A sprint issue with no Epic Link is grouped through its parent (Step 2); only an issue with no epic on itself or its parent is skipped.
15. **Read back after posting.** Every run ends with Step 5's channel-history check.

---

## Troubleshooting

- **The Slack post or read tool, or a Jira tool, is missing:** stop at Step 0 without fetching Jira or posting, and tell the user which MCP server (Slack or Atlassian) the host lacks; the lanes cannot be derived without Jira.
- **The sprint result is too large to read inline:** a 40-issue sprint can exceed a tool's inline limit and be saved to a file, and a `fields` parameter is unreliable across MCP implementations. Use a shell + Python one-liner to `json.load` the file and pull `key`, `issuetype`, parent, and `fields.<epic-link-field-id>` per issue; never open the raw file.
- **The search will not return a further page:** warn that the result is truncated and do not present the lane list as complete.

## Limitations

- Lanes follow ticket count, not the Jira board's manual swimlane rank, which the Jira REST/JQL API does not expose (neither default order nor `ORDER BY Rank ASC` reproduces it). If a run must match the board's visual order, ask the user to read it off the board and pass an explicit lane order.
- Each run posts a new top-level set of threads; it never reuses or deletes earlier ones.
- Messages are bare thread starters; ticket lists and the weekly rolled-up status report belong to `tpm-status-report`.
- An issue with no epic on itself or its parent is skipped; it is not its own lane.

---

## Scheduled mode

For a recurring cadence (e.g. every Friday), wrap this skill in the host's recurring-task feature. A scheduled run has no one to answer a question, so it runs in **scheduled mode**. Use it only when the run's prompt says `mode: scheduled`; never enter it from an interactive session.

**Set up interactively first.** Do a normal run (ideally to a test channel), then confirm the real channel with the user. Write a prompt that carries everything the run needs, since it has no memory of this conversation:

- `mode: scheduled`
- Jira project key
- **Board id**, not a sprint id (a sprint id goes stale when the sprint closes).
- Slack **channel ID** (not a name), plus a line that pre-authorizes it, e.g. `Pre-authorized: the user has approved posting the lane threads to channel C0123ABCD.`
- Lead lane and emoji choices
- The duplicate-thread note: each run posts a new top-level set; old threads stay.

**Each scheduled run:**

1. Step 0 as usual; a missing tool aborts.
2. Resolve the sprint from the board every run: list the board's **open** sprints with the Jira MCP's sprint tool. Exactly one → pin `sprint = {id}`. **Zero or more than one → abort without posting** and report the open sprints found. If the Jira MCP has no sprint tool, abort and say so; never fall back to `sprint in openSprints()`.
3. Steps 1–3 as usual. If pagination cannot reach the last page, **abort without posting** rather than post an incomplete lane list.
4. Post only to the pre-authorized channel ID. If the prompt names a channel without pre-authorizing it, or names more than one, abort.
5. Steps 4–5 as usual, then report the pinned sprint, the lane preview, what posted, and the duplicate-thread note.

**Gates in scheduled mode:**

| Gate | Scheduled mode |
| --- | --- |
| Channel confirm (rule 2) | Satisfied by the prompt's pre-authorization of that channel ID |
| Explicit go after the preview (rule 3) | **Skipped.** The preview is still built and recorded in the output |
| Which sprint, if several are open | Not asked; the run aborts |
| Every other rule | Applies unchanged |

---

## Related skills

- **`tpm-status-report`** — a natural companion ritual; standup threads surface daily lane-level chatter, status reports roll it up weekly. See [`../tpm-status-report/SKILL.md`](../tpm-status-report/SKILL.md).
- **`tpm-sprint-review-slide`** — at the end of the same sprint, builds the one-slide review of goals versus results, anchored to the TPMO L1/L2. See [`../tpm-sprint-review-slide/SKILL.md`](../tpm-sprint-review-slide/SKILL.md).
