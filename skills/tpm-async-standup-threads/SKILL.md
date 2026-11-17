---
name: tpm-async-standup-threads
description: >-
  Posts one Slack thread-starter message per swim lane in a Jira project's active
  sprint, to anchor an async standup where people reply in-thread with their update
  for that lane. Swim lanes are epics with at least one ticket in the active sprint
  (not a literal Jira field), plus a standing "Async Stand Up" lane posted first that
  isn't tied to Jira. Each message is bare (e.g. "Global Companion GA 🧵") — no
  pulled-in ticket lists. Needs a Jira project key and a target Slack channel; asks
  for both if not given. Requires a Slack MCP in the host and stops if none is
  connected (Cursor usually has none today). Supports a scheduled mode for
  recurring runs. Triggers: "post async standup threads", "generate swim lane
  threads", "start today's standup threads in Slack", "post the sprint swim lanes
  to Slack", "standup thread starters", "/tpm-async-standup-threads".
version: 1.2.4
updated: 2026-11-17
metadata:
  author: TPM Skills Repository
  tags: [tpm, jira, slack, mcp, standup, sprint]
---

> **TPM process reference (full context, prompts, quality bar):**
> [`process-reference.md`](process-reference.md)

# Async standup threads (Jira swim lanes → Slack)

You post one Slack thread-starter message per **swim lane** in a Jira project's active
sprint — a bare message like `Global Companion GA 🧵` that people reply to in-thread
with their update for that lane — plus a standing **Async Stand Up** lane posted first.

**Requires a Slack MCP.** This skill ships to every client, but it can only post
and read back through a Slack MCP. If the Slack post or read tool is missing in this host,
stop and say so (Step 0). Cursor has no Slack MCP unless the user has connected one.

**Swim lanes are epics, not a Jira field.** A lane is any epic with at least one ticket
currently in the project's pinned active sprint. This mirrors how Jira boards visually
group sprint tickets by epic swim lane, but is derived from the Epic Link field (and
parent epic for sub-tasks), not the board's own (API-inaccessible) swimlane config.

**Primary integrations:** the Atlassian MCP server and a Slack MCP server. Do **not**
guess MCP tool names or parameters — read each tool's descriptor before calling it.
This file uses bare tool names below.

- **Jira** (Atlassian MCP server): `jira_get_fields`, `jira_search_issues`, and the
  server's sprint-listing tool. Claude Code: `mcp__atlassian__jira_get_fields`,
  `mcp__atlassian__jira_search_issues`; Cursor: the same tool names on the Atlassian MCP
  server. If the Atlassian MCP server is not connected, stop at Step 0 and tell the user
  the lanes cannot be derived without it.
- **Slack** (Slack MCP server): `post_message` to post and `get_channel_history` to read
  back. Claude Code: `mcp__slack__post_message`, `mcp__slack__get_channel_history`;
  Cursor: the same tool names on the Slack MCP server. If the Slack MCP server is not
  connected, stop at Step 0.

---

## Task detection

| If the user wants to…                                           | Do this                                                                            |
| --------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Post this sprint's swim-lane thread starters to a Slack channel | Run the **Algorithm** (Steps 0–5)                                                  |
| Post a fresh set mid-sprint after new epics were pulled in      | Run the **Algorithm** from a fresh sprint query; give the duplicate-thread warning |
| Repeat the post on a cadence (for example every Friday)         | Do one interactive run, then set up **Scheduled mode**                             |
| Run that a recurring task started with `mode: scheduled`        | Follow **Scheduled mode**                                                          |

Not this skill: posting ticket lists or ticket-level detail into Slack, or the weekly
rolled-up status report (use tpm-status-report).

---

## Required inputs

Ask for whichever of these the user didn't already give:

1. **Jira project key** (e.g. `AIEI`) — the project whose active sprint has the swim
   lanes.
2. **Slack channel** — a channel ID or name to post into. **Always confirm this
   explicitly before the first real (non-test) send** — posting to the wrong channel
   is hard to walk back cleanly.

Optional:

- **Sprint id or board id** — pin the query to one sprint. If omitted, discover open
  sprints for the project and pin to a single `sprint = {id}` (do not use
  `sprint in openSprints()`, which mixes every open sprint on every board in that
  project). If more than one open sprint exists, ask which one. Scheduled mode takes
  a board id, never a sprint id (see **Scheduled mode**).
- **Lead lane:** `Async Stand Up` posted first with 🥁, before the epic lanes. Skip it
  only if the user says not to include it.
- **Epic lane emoji:** 🧵 for every epic-derived lane.

---

## Write gate

Writes to **Slack**: one thread-starter per lane. Before the first real post, confirm the
channel (quality rule 2) and get an explicit go after the lane preview (rule 3); post nothing
without both. Only **Scheduled mode** replaces them, with the prompt's pre-authorization of one
channel ID.

---

## Instructions

Copy this checklist and track progress:

```
Async standup threads progress:
- [ ] Step 0: Abort if a Slack or Jira tool is missing
- [ ] Step 1: Resolve Epic Link / Epic Name field IDs
- [ ] Step 2: Pin sprint, paginate issues, group by epic
- [ ] Step 3: Resolve epic names and order the lanes
- [ ] Step 3b: Preview lanes + duplicate warning; wait for go
- [ ] Step 4: Post the threads
- [ ] Step 5: Verify
```

### Step 0 — Confirm the Slack and Jira tools exist

**Before any Jira call:** confirm these tools are available and read their parameters
from the descriptors (tool names for each host are under Primary integrations):

- Slack: `post_message` (Step 4) and `get_channel_history` (Step 5).
- Jira: `jira_get_fields` and `jira_search_issues` (Steps 1–3).

If any of them is missing, **stop**. Do not fetch Jira or post anything. Tell the user
which MCP server (Slack or Atlassian) this host is missing.

### Step 1 — Resolve the Epic Link / Epic Name field IDs

Jira custom field IDs for Epic Link and Epic Name are per-instance, not universal.
Call `jira_get_fields` (or the site's equivalent field-lookup tool) with a filter of
`"epic"` and read off:

- **Epic Link** — schema `com.pyxis.greenhopper.jira:gh-epic-link` (links a sprint
  issue to its epic).
- **Epic Name** — schema `com.pyxis.greenhopper.jira:gh-epic-label` (the epic's
  display name — use this, not the epic's `summary`, since they can differ).

Do this once per session/project; never hardcode field IDs, they vary by Jira site.

### Step 2 — Pin the sprint, paginate issues, group by epic

**Pin one sprint.** Prefer a user-supplied sprint id (`sprint = {id}`). Else list
open sprints for the project (or the given board). If exactly one, use that id. If
more than one, ask — never `sprint in openSprints()`.

Run `jira_search_issues` with JQL `project = {KEY} AND sprint = {id}`.

**Paginate to exhaustion.** Read the tool descriptor for `max_results` / `start_at`
(or the site's equivalent). Loop:

1. Request `max_results` at the API max (typically 100).
2. Append this page's issues.
3. If the page size equals `max_results`, increment `start_at` and fetch again —
   a full page is a truncation signal, not completion.
4. Stop only when a page returns fewer than `max_results` (including empty).
5. If the tool will not return a further page, **warn that the result is truncated**
   and do not present the lane list as complete.

**Payload size gotcha:** full Jira issues are large — a 40-issue sprint can exceed a
tool's inline token limit and get saved to a file on disk instead of returned inline.
A `fields` parameter meant to narrow the response can be unreliable across MCP
implementations (observed to reject a proper JSON array as "not a list" on at least
one Jira MCP), so don't depend on it working. Instead:

- If the result comes back inline, read `fields.<epic-link-field-id>` directly per
  issue.
- If it's saved to a file instead, use a **shell + Python** one-liner to `json.load`
  the file and pull just `key`, `issuetype`, parent, and `fields.<epic-link-field-id>`
  per issue — don't try to open the raw file directly in an editor/reader, it's too
  large.

**Group by epic, including sub-tasks:**

- If Epic Link is set, that epic is the lane.
- If Epic Link is empty, resolve the parent (sub-task → parent story → that story's
  Epic Link; if the parent is itself an epic, that parent is the lane).
- If still no epic, skip the issue — it is not its own lane.

### Step 3 — Resolve epic names and order the lanes

For each distinct epic key found, look up its Epic Name via a follow-up
`jira_search_issues` on `key in (...)` (same field-ID lookup as Step 1), or reuse data
already fetched if the epics themselves appeared in Step 2's result set.

Build the final lane order: `[lead lane] + epic lanes sorted by descending ticket
count`.

**Known limitation:** this ticket-count ordering is a proxy, not the literal swimlane
order shown on the Jira board — the board's manual swimlane rank isn't exposed via the
Jira REST/JQL API (confirmed: neither default order nor `ORDER BY Rank ASC`
reproduces it). If the user cares about matching the board's visual order exactly for
a given run, ask them to read it off the board screenshot and pass an explicit lane
order instead.

### Step 3b — Preview lanes and wait for explicit go

**Do not post yet.** Show:

1. Pinned sprint id (and board, if known).
2. Ordered lane list: name + ticket count (lead lane as n/a).
3. Confirmed channel.
4. Duplicate-thread warning: this run posts a **new** top-level set. Existing messages
   with the same names in this channel are **not** reused; old threads stay. If channel
   history already has matching starters, say so.

Wait for an explicit go (same bar as the channel confirm) before Step 4. In
scheduled mode there is no one to answer: record the preview in the run output and
continue (see **Scheduled mode**).

### Step 4 — Post the threads

For each lane, in order, call `post_message` (channel = the confirmed
target, no thread/reply parameter set — each is its own top-level message so it
becomes its own thread anchor):

```
{Lane Name} {emoji}
```

Use the **full epic name** as-is — don't shorten or reword it. Post one message per
lane as separate sequential calls (not parallel) so they land in the channel in the
intended order.

### Step 5 — Verify

Read back the channel's message history with `get_channel_history` and confirm every lane posted with the right
text, emoji, and order. Show the user the final list.

---

## Quality rules

1. **Abort without the Slack post and read tools or the Jira tools** before any Jira fetch
   (Step 0).
2. **Confirm the channel before the first real send.** A test channel run doesn't
   need re-confirmation on repeat test runs, but the first send to any new
   (non-test) channel does. In scheduled mode, the prompt's pre-authorization of
   that exact channel ID is the confirmation.
3. **Require a lane preview (names + ticket counts) and an explicit go** before
   Step 4 — same bar as the channel confirm. Scheduled mode skips only the go; it
   still builds the preview and records it in the run output.
4. **Never hardcode Epic Link/Epic Name field IDs.** Always resolve them live per
   Jira site (Step 1).
5. **Pin one sprint.** Do not query `sprint in openSprints()`.
6. **Paginate Jira search to exhaustion.** A page that fills `max_results` is not
   complete; warn if truncated.
7. **Don't rely on a `fields`-narrowing parameter working.** Handle the full-payload/
   file-dump path (Step 2) as the expected case, not an edge case: a result saved to a
   file is read in full, not approximated.
8. **Bare thread-starters only.** No pulled-in ticket lists inside the message text
   unless the user explicitly asks for that instead.
9. **Full epic names, no shortening**, unless the user asks for shortened labels.
10. **Sequential posts, not parallel**, so channel order matches lane order.
11. **State the ordering limitation** (Step 3) when it's relevant — don't imply the
    posted order is guaranteed to match the live board's visual swimlane order.
12. **Warn that re-runs duplicate threads** — old top-level messages stay.
13. **Scheduled mode only when the prompt declares it.** An interactive session never
    skips a gate, even if the user says "just post".
14. **Sub-tasks are not dropped.** A sprint issue with no Epic Link is grouped through
    its parent (Step 2); only an issue with no epic on itself or its parent is skipped.
15. **Read back after posting.** Every run ends with Step 5's channel-history check.

---

## Scheduled mode

For a recurring cadence (e.g. every Friday), wrap this skill in whatever
recurring-task feature the host provides (e.g. Claude Code scheduled tasks). A
scheduled run has no one to answer a question, so it runs in **scheduled mode**. Use
it only when the run's prompt says `mode: scheduled`; never enter it from an
interactive session.

**Set it up interactively first.** Do a normal run (ideally to a test channel), then
confirm the real channel with the user. Write the scheduled prompt with everything
the run needs, because it starts with no memory of this conversation:

- `mode: scheduled`
- Jira project key
- **Board id**, not a sprint id. A sprint id goes stale when the sprint closes; the
  board id finds the current sprint each run.
- Slack **channel ID** (not a name), plus a line that pre-authorizes it, e.g.
  `Pre-authorized: the user has approved posting the lane threads to channel C0123ABCD.`
- Lead lane and emoji choices
- The duplicate-thread note: each run posts a new top-level set; previous threads
  are not closed or reused.

**Each scheduled run:**

1. Step 0 as usual. A Slack or Jira tool missing → abort.
2. Resolve the sprint from the board every run: list the board's **open** sprints
   with the Jira MCP's sprint tool (read its descriptor). Exactly one → pin
   `sprint = {id}`. **Zero or more than one → abort without posting** and report the
   open sprints found. If the Jira MCP has no sprint tool, abort and say so; never
   fall back to `sprint in openSprints()`.
3. Steps 1–3 as usual. If pagination cannot reach the last page, **abort without
   posting** rather than post an incomplete lane list.
4. Post only to the pre-authorized channel ID. If the prompt names a channel without
   pre-authorizing it, or names more than one, abort.
5. Steps 4–5 as usual, then report the pinned sprint, the lane preview, what posted,
   and the duplicate-thread note in the run output.

**Gates in scheduled mode:**

| Gate                                   | Scheduled mode                                                     |
| -------------------------------------- | ------------------------------------------------------------------ |
| Channel confirm (rule 2)               | Satisfied by the prompt's pre-authorization of that channel ID     |
| Explicit go after the preview (rule 3) | **Skipped.** The preview is still built and recorded in the output |
| Which sprint, if several are open      | Not asked; the run aborts                                          |
| Every other rule                       | Applies unchanged                                                  |

---

## Related skills

- **`tpm-status-report`** — a natural companion ritual; standup threads surface daily
  lane-level chatter, status reports roll it up weekly. See
  [`../tpm-status-report/SKILL.md`](../tpm-status-report/SKILL.md).
- **`tpm-sprint-review-slide`** — at the end of the same sprint, builds the one-slide review
  of goals versus results, anchored to the TPMO L1/L2. See
  [`../tpm-sprint-review-slide/SKILL.md`](../tpm-sprint-review-slide/SKILL.md).
