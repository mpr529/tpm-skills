# SKILL: Async Standup Threads (Jira Swim Lanes → Slack)

> **Format:** TPM Process Reference (prompt-template / wiki variant)
> For the Claude Code / Cursor / Claude Desktop agent skill version, see [`SKILL.md`](SKILL.md)

**Version:** 1.1.3
**Category:** Delivery Governance
**PDLC Phases:** Development & Execution
**Skill tier:** Foundational
**AI-boost type:** Tooling alignment · Delivery governance

---

## Purpose

Teams running async standups need a lightweight anchor per work stream so people can
drop updates without a synchronous meeting. On a Jira Scrum/Kanban board, those work
streams are visually grouped as **swim lanes** — one per epic that has at least one
ticket in the active sprint. This skill turns that grouping into a set of Slack
messages: one bare thread-starter per lane (e.g. `Global Companion GA 🧵`), plus a
standing `Async Stand Up 🥁` lane posted first that isn't tied to Jira at all. Each
message is its own top-level post, so it becomes its own thread — people reply in
that thread with their update for that lane.

This skill needs a **Slack MCP** in the host. It ships to every client, but if no
Slack post tool is available (Cursor usually has none today), the agent stops before
touching Jira and says so.

This was built and validated against a live sprint (Workiva's `AIEI` project, 11 epic
lanes plus the standing lane, tested first in a private Slack test channel before any
real send) and generalized so any TPM can point it at their own Jira project and Slack
channel.

---

## When to use this skill

- **Kicking off a team's daily or Friday async standup** — post the lane threads once,
  let people reply throughout the day/week.
- **After sprint planning**, once the active sprint's swim lanes are settled, to stand
  up that sprint's standup threads.
- **Ad hoc**, whenever a team wants a fresh set of threads (e.g. mid-sprint after new
  epics were pulled in). Re-runs post a **new** top-level set; old threads stay and
  are not reused.
- **Not** for posting ticket-level detail into Slack — this skill deliberately posts
  bare thread-starters only, no pulled-in Jira content. If a team wants live ticket
  lists in Slack, that is a different (heavier) integration, not this skill.

---

## Definitions

| Term               | Definition                                                                                                                                                                                        |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Swim lane**      | An epic with at least one ticket in the Jira project's **pinned** active sprint. Not a literal Jira field — derived by grouping sprint issues on their Epic Link (and parent epic for sub-tasks). |
| **Lead lane**      | The standing `Async Stand Up` lane, always posted first, not tied to any Jira epic.                                                                                                               |
| **Thread-starter** | A single top-level Slack message, bare (lane name + emoji only), that becomes a reply thread.                                                                                                     |
| **Epic Link**      | Jira custom field (schema `com.pyxis.greenhopper.jira:gh-epic-link`) connecting a sprint issue to its epic. Field ID is per-Jira-instance — never hardcode it.                                    |
| **Epic Name**      | Jira custom field (schema `com.pyxis.greenhopper.jira:gh-epic-label`) holding the epic's display name — distinct from (and preferred over) the epic issue's own `summary`.                        |

---

## Schema

### Input

| Field         | Type                        | Default                             | Notes                                                                                                                                                                                                                               |
| ------------- | --------------------------- | ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `project_key` | Jira project key            | none — required                     | e.g. `AIEI`. Ask if not given.                                                                                                                                                                                                      |
| `channel`     | Slack channel ID or name    | none — required                     | Ask if not given; always confirm explicitly before the first real (non-test) send.                                                                                                                                                  |
| `sprint_id`   | Jira sprint id              | discovered — required before search | Pin JQL to `sprint = {id}`. If the user gives a board instead, resolve that board's open sprint. Never `sprint in openSprints()` (mixes every open sprint on every board in the project). If more than one open sprint exists, ask. |
| `board_id`    | Jira board id               | none                                | Required in scheduled mode instead of `sprint_id`; the run resolves the board's single open sprint each time and aborts if there are zero or several.                                                                               |
| `mode`        | `interactive` / `scheduled` | `interactive`                       | `scheduled` only when a recurring task's prompt declares it. See Scheduled mode below.                                                                                                                                              |
| `lead_lane`   | string                      | `"Async Stand Up"`                  | Set to none if the user says to skip it.                                                                                                                                                                                            |
| `lead_emoji`  | string                      | 🥁                                  |                                                                                                                                                                                                                                     |
| `epic_emoji`  | string                      | 🧵                                  | Applied to every epic-derived lane.                                                                                                                                                                                                 |

### Per-lane output

| Field          | Type    | Notes                                                                                          |
| -------------- | ------- | ---------------------------------------------------------------------------------------------- |
| `lane_name`    | string  | Full epic name, or the lead lane name. Never shortened.                                        |
| `emoji`        | string  | `lead_emoji` for the lead lane, `epic_emoji` for every other lane.                             |
| `ticket_count` | integer | Count of active-sprint tickets on that epic; used only for ordering (see Ordering below).      |
| `posted_ts`    | string  | Slack message timestamp returned by the post call, used for the Step 5 verification read-back. |

### Ordering

Lanes are posted `[lead_lane] + epic lanes sorted by descending ticket_count`. This is
a **deterministic approximation** of a Jira board's visual swimlane order, not an exact
reproduction — see Known limitation below.

---

## Pagination (Jira search)

`jira_search_issues` (and the REST search it wraps) pages results. A single call
defaults to about 50 issues and silently drops the rest. Loop until exhaustion:

```
start_at = 0
max_results = 100          # API max, or whatever the tool descriptor allows
all_issues = []
loop:
  page = jira_search_issues(jql, start_at=start_at, max_results=max_results)
  all_issues += page.issues
  if len(page.issues) < max_results:
    break                  # last page
  start_at += max_results  # full page == likely truncation; keep going
```

A page whose length **equals** `max_results` is a truncation indicator, not completion.
If the tool will not return another page, warn and do not treat the lane list as
complete. This is distinct from the oversized-inline-payload / file-dump path: that
path still has the full page on disk; this path never received the remaining issues.

---

## Scheduled mode

A recurring task (e.g. every Friday at 9am) has nobody to answer a question, so the
skill has a **scheduled mode** with fixed rules:

- **The prompt names a board id, not a sprint id.** Each run lists the board's open
  sprints and pins the one it finds. A fixed sprint id would go stale when the sprint
  closes.
- **More than one open sprint, or none: the run aborts** without posting and reports
  what it found. It never guesses and never falls back to `openSprints()`.
- **The prompt pre-authorizes one channel ID.** That pre-authorization stands in for
  the channel confirmation. A run that is not pre-authorized for its channel aborts.
- **The explicit go after the lane preview is skipped.** This is the one gate
  scheduled mode drops. The preview is still built and written to the run output, so
  you can see what posted and why.
- **Incomplete data aborts.** If Jira pagination cannot reach the last page, the run
  posts nothing.
- Everything else — Slack tool check, live field IDs, sub-task grouping, sequential
  posts, read-back verification — runs unchanged.

Scheduled mode applies only when the task's prompt says `mode: scheduled`. In a live
conversation every gate applies, even if you say "just post".

---

## Known limitation: board swimlane order is not API-derivable

A Jira board's manual swimlane display order (when swimlanes are configured "by Epic")
is board-level configuration, not exposed through the Jira REST/JQL search API. This
was confirmed directly: neither the default JQL result order nor `ORDER BY Rank ASC`
reproduced a real board's visible top-to-bottom lane order (a lane with fewer tickets
appeared above a lane with more, contradicting a naive count- or rank-based guess).

**Practical handling:**

- For a one-time run where the user cares about matching what they see on the board
  right now, ask them to read the order off a board screenshot and pass it explicitly.
- For repeat/scheduled runs, default to descending ticket-count order and say so —
  don't imply it's the literal board order.

---

## Quality standards

An engagement meets the bar when:

- **Epic Link / Epic Name field IDs were resolved live**, not hardcoded — confirmed via
  a field-lookup tool call before the first Jira search.
- **A Slack post tool was confirmed before any Jira fetch**; the run aborted if none
  existed.
- **One sprint was pinned** (`sprint = {id}`), not `sprint in openSprints()`.
- **Jira search was paginated to exhaustion** (or truncation was stated explicitly).
- **Sub-tasks without Epic Link were grouped via parent → epic**, not dropped.
- **The channel was confirmed explicitly** before the first real (non-test) send to
  that channel (scheduled mode: pre-authorized by channel ID in the prompt).
- **The ordered lane list (names + ticket counts) was shown and an explicit go was
  given** before any Slack post (scheduled mode: the preview was recorded in the run
  output instead).
- **Re-run duplicate-thread warning was given** — new top-level messages; old threads
  stay.
- **Every lane is a bare thread-starter** — lane name + emoji only, no pulled-in ticket
  list, unless the user explicitly asked for ticket content in the message.
- **Full epic names used as-is** — no shortening or paraphrasing.
- **Posts landed in the intended order** — sequential calls, not parallel, verified by
  reading back channel history after posting.
- **The ordering limitation was surfaced** when lane order could plausibly matter to
  the user (e.g. multiple epics with close ticket counts, or the user mentioned "board
  order").
- **Large Jira search payloads were handled**, not silently truncated or skipped — if a
  result was saved to a file instead of returned inline, it was still fully read (via
  shell + Python) rather than approximated.

---

## AI usage guide

### 1. First-time setup for a new team/channel

**When:** A team wants to start using async standup threads for the first time.

**Prompt template:**

```
Using the Async Standup Threads skill via Jira MCP + Slack MCP:

Jira project: [KEY]
Slack channel: [channel name or ID] — I want to TEST this in [test channel] first
Lead lane: Async Stand Up (default) | none
Epic emoji: 🧵 (default) | [other]

1. Resolve the Epic Link / Epic Name field IDs live (don't guess).
2. Pin one sprint (ask if more than one is open). Paginate every Jira search until
   exhausted. Group by epic, including sub-task → parent epic.
3. Order lanes: lead lane first, then epics by descending ticket count. Show me the
   resolved order (name + ticket count) and wait for an explicit go before posting.
   Warn that this posts a new top-level set; old same-name threads stay.
4. Post to the TEST channel first as bare thread-starters, one message per lane,
   sequential calls.
5. Read back the channel history and show me exactly what posted, in order.
```

### 2. Recurring cadence (e.g. every Friday)

**When:** The test run above looked right and the team wants this to repeat.

**Prompt template:**

```
The async-standup-threads test in [test channel] looked good. Now:

1. Confirm the REAL target channel with me explicitly (not the test channel), and
   use its channel ID.
2. Set up a recurring task (using whatever scheduled/recurring-task feature this
   environment provides) that re-runs the Async Standup Threads flow in scheduled
   mode every [cadence, e.g. "Friday at 9am"].
3. The scheduled prompt must be self-contained, since it runs with no memory of this
   conversation: `mode: scheduled`, project key, BOARD id [id] (not a sprint id —
   resolve the open sprint each run and abort if there are zero or several), the
   real channel ID with a line pre-authorizing posts to it, and lead lane/emoji
   choices. Include: each run posts a new top-level set; previous threads are not
   closed or reused.
4. Tell me which confirmation the scheduled runs skip (the go after the preview)
   and what makes them abort.
5. Also make it runnable ad hoc (on-demand), not only on the cron schedule.
```

### 3. Mid-sprint refresh

**When:** New epics were pulled into the sprint after the initial threads were posted,
or the team wants a fresh set of threads mid-sprint.

**Prompt template:**

```
Re-run the Async Standup Threads skill for [project key] against [channel].
Recompute swim lanes from the CURRENT pinned sprint (don't reuse the earlier lane
list) — some epics may have been added or completed since the last run.
Show the lane preview (names + ticket counts) and wait for go. Warn that this
posts a new top-level set; existing same-name threads in the channel stay and are
not reused.
```

---

## Common failure modes

| Failure mode                                          | Signs                                                                      | Corrective action                                                                                                                                                                          |
| ----------------------------------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **No Slack post tool**                                | Agent starts Jira fetch, then improvises Slack or fails                    | Abort in Step 0. This skill needs a Slack MCP in the host; say none is connected here.                                                                                                     |
| **Hardcoded Epic Link field ID from a prior project** | Grouping silently returns zero epics, or groups everything under "no epic" | Re-resolve the field ID live for the current Jira site/project via the field-lookup tool; field IDs are per-instance, not universal.                                                       |
| **Jira search page limit (silent drop)**              | Fewer tickets/lanes than Jira UI; issue count is a round 50 or 100         | Paginate `start_at` / `max_results` until a short page. A full page is truncation, not completion. Distinct from the file-dump path below.                                                 |
| **Large sprint search saved to a file**               | Inline result looks tiny vs the board; a dump file exists on disk          | The search result likely got saved to a file instead of returned inline. Read the full file via shell + Python rather than assuming the inline (possibly truncated) response was complete. |
| **`openSprints()` mixed boards**                      | Extra lanes or inflated counts vs one board                                | Pin `sprint = {id}`. `openSprints()` is per project, not per board.                                                                                                                        |
| **Sub-tasks missing from epic lanes**                 | Lane missing when only sub-tasks (not the parent story) are in the sprint  | Resolve empty Epic Link via parent → that story's Epic Link (or parent-if-epic).                                                                                                           |
| **Posted order doesn't match the board**              | User expected literal board swimlane order, got ticket-count order instead | This is expected — board swimlane order isn't API-derivable (see Known limitation). Surface this proactively instead of letting the user discover the mismatch.                            |
| **Duplicate threads on re-run**                       | Channel has two "Global Companion GA 🧵" starters                          | Expected unless warned. Each run posts a new set; old threads stay. Preview + warn before posting.                                                                                         |
| **Posted to the wrong channel**                       | Real team channel receives test content, or vice versa                     | Channel was not explicitly confirmed before the first real send. Always confirm channel by name/ID in chat before any non-test post.                                                       |
| **Posted without a lane preview**                     | A dozen messages hit the channel on first send                             | Require names + ticket counts and an explicit go (Step 3b) before Step 4.                                                                                                                  |
| **Thread-starters arrive out of order**               | Channel shows lanes in a different order than intended                     | Posts were sent in parallel instead of sequential calls; message ordering across concurrent Slack API calls isn't guaranteed. Always post sequentially.                                    |
| **Scheduled prompt pinned to an old sprint**          | Scheduled run posts last sprint's lanes                                    | Scheduled prompts carry a board id, not a sprint id; the run resolves the open sprint each time.                                                                                           |
| **Scheduled run finds several open sprints**          | Run ends with no posts and lists the open sprints                          | Expected: scheduled mode aborts rather than guess. Close the stale sprint on the board, or run interactively and pick one.                                                                 |
| **Message includes ticket details**                   | Thread-starter text is longer than "lane name + emoji"                     | Default behavior was not followed. Bare thread-starters only unless the user explicitly asked for ticket content.                                                                          |

---

## Related skills

- `SKILL: Status Reporting & Program Health` — a natural companion ritual: standup
  threads surface daily/weekly lane-level chatter that can feed into the rolled-up
  status report. See `../tpm-status-report/SKILL.md`.
- `tpm-sprint-review-slide` — at the end of the same sprint, builds the one-slide review of
  goals versus results, anchored to the TPMO L1/L2. See `../tpm-sprint-review-slide/SKILL.md`.

---

## Changelog

| Version | Date       | Author                | Changes                                                                                                                                                                                                                                                                                                                                             |
| ------- | ---------- | --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1.1.3   | 2026-10-27 | TPM Skills Repository | Links tpm-sprint-review-slide as a related skill for the end of the same sprint.                                                                                                                                                                                                                                                                    |
| 1.1.2   | 2026-10-22 | TPM Skills Repository | Adds a Write gate section that names what the skill writes and the approval it waits for first.                                                                                                                                                                                                                                                     |
| 1.1.1   | 2026-10-06 | TPM Skills Repository | Jira MCP tools named for both hosts (Claude Code `mcp__atlassian__jira_*`, Cursor bare `jira_*`); dropped a dated "today" note about which host has Slack.                                                                                                                                                                                          |
| 1.1.0   | 2026-09-29 | TPM Skills Repository | Scheduled mode for recurring runs: resolves the open sprint from a board id each run, posts only to a pre-authorized channel ID, aborts on zero or several open sprints or incomplete Jira data, and skips only the go after the lane preview. Needs a Slack MCP in the host and stops if none is connected (no installer claims). Quoted triggers. |
| 1.0.1   | 2026-09-14 | TPM Skills Repository | Claude-only install; Slack-MCP abort; lane preview + go; pagination; pin one sprint; sub-task parent epic; duplicate-thread warning.                                                                                                                                                                                                                |
| 1.0.0   | 2026-09-11 | Sarah Palumbo         | Initial release: swim lanes derived from active-sprint Epic Link grouping, bare thread-starters, standing Async Stand Up lead lane, ticket-count-descending ordering with documented board-order limitation.                                                                                                                                        |
