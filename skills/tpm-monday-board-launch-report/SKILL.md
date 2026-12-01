---
name: tpm-monday-board-launch-report
description: >-
  Triggers: "launch board report", "/tpm-monday-board-launch-report". Reports Monday board status
  by assignee. Not for: status reports.
metadata:
  author: TPM Skills Repository <tech-pmo@workiva.com>
  tags: [tpm, program-management, monday, launch, reporting]
  version: "1.2.1"
  updated: "2026-12-01"
---

# Monday board launch report (MCP)

## Purpose

- Produce a grouped status report for a Monday.com board through the Monday MCP: who owes what, in **In progress**, **Past due** (deduped), and **Upcoming** sections by assignee, with links.
- Handle the parent and subitem hierarchy (container parents, Done parents).
- Read only: it reads the board and never changes it.
- Produces a grouped Monday.com board status report via the Monday MCP: fuzzy board lookup; In progress, Past due (deduped), and Upcoming sections by assignee with links. Handles parent/subitem hierarchy (containers, Done parents).

## Reference material

- Human context, prompt templates, and failure modes: [`process-reference.md`](references/process-reference.md)
- Definitions and the report output schema: [`references/monday_board_launch_report.md`](references/monday_board_launch_report.md)

## Task detection

| If the user wants… | Do this |
| --- | --- |
| Who owes what on a launch board: in progress, past due, and upcoming | Run the full **MCP workflow** and **Output format** below |
| Only what is past due, or only what starts this week | Run the full workflow; output only the **Past due** or only the **Upcoming** subsection per assignee |
| The board's columns and status labels before a review | Steps 1–2 only; output column id, title, and type, the parent and subitem status labels, and the subitems board id |
| Different statuses to count as In progress (for example Blocked) | Use the user's status lists for this run; keep every other rule; add a footer that names the change |

It also answers requests such as "board health report", "Monday board status", "backlog by owner", "overdue vs upcoming", "scan Monday board", "what's past due on Monday".

## Prerequisites

1. **Monday MCP server connected** with credentials configured. Tools used: `search`, `get_board_info`, `get_board_items_page` (Claude Code: `mcp__monday__search`, `mcp__monday__get_board_info`, `mcp__monday__get_board_items_page`; Cursor: the same tool names on the Monday MCP server, which Cursor may list as `user-monday`).
2. Before calling MCP tools: **read each tool's schema** from the host's tool list so arguments match (pagination, `cursor`, column IDs, complexity limits).
3. From the user, asking only if blocking: the approximate **board title** (fuzzy match acceptable), and optionally **workspace IDs** (filter `search` by workspace only when the user asks).

## Anchoring “today”

Use the **conversation “today” date** when the user provides one; otherwise use the current date the host puts in context (Claude Code: `Today's date` in the environment context; Cursor: `Today's date` in the user info block). Treat that as authoritative. Parse timelines and dates as **calendar dates** (`YYYY-MM-DD`). Apply comparisons in **that** timezone unless the user specifies another.

---

## Instructions

### 1. Resolve the board

1. Call **`search`** with `searchType: "BOARD"` and `searchTerm` set from the user’s wording (pagination `page`/`limit` per schema; caps apply).
2. Prefer the best fuzzy match by title similarity to the requested string.
3. **Strip type prefixes from IDs** returned by search (for example `board-12345` → numeric `12345`).
4. If multiple boards tie, **list candidates** briefly and ask which one to use.

### 2. Inspect structure — required before fetching items at scale

Call **`get_board_info`** (`boardId`) for:

- **`project_status`** / **`status`** column IDs and **exact label strings** (“In Progress”, “Working On It”, etc.).
- **`timeline`** columns on parents (`project_timeline`, `timerange_*`, …).
- **`people`**/`Owner` columns (`project_owner`, `person`).
- **`subtasks`** column settings → **subitems board ID(s)** when present.
- **`subItemColumns`** → ids for **`person`**, **`status`**, **`Date`**/`Target Completion Date`/timeline if present (`date0`, etc.).

These IDs vary per board; **never invent column IDs.**

### 3. Fetch items — avoid complexity errors

Use **`get_board_items_page`** with **`includeColumns: true`**:

- Prefer **`columnIds`** listing only columns needed for classification + hierarchy (parents: owner, status, timeline, subtasks marker; same tool often accepts **subitem** columns like `person`, `status`, `date0`/timeline IDs from `subItemColumns`).
- Use a **moderate `limit`** per page; paginate until **`has_more`** / **`nextCursor`** indicates completion (see Troubleshooting for rejected requests).
- **`includeSubItems: true`** when deciding hierarchy; **`subItemLimit`** high enough for dense boards.

---

## Hierarchy rules

Apply in this order:

1. **Terminal parent** (the **parent** row has the board’s “done” / `is_done` status, **Abandoned**, **Duplicate**, or another terminal parent label from **Section definitions**): **Ignore the parent and all its subitems** — do not list any of them in any section, even subitems that are still open.
2. **Parent has one or more subitems** and parent is **not** terminal: **Do not evaluate the parent row** as work; evaluate **only subitems** for assignees and dates/status.
3. **Parent has zero subitems**: evaluate the **parent row** normally.

---

## Section definitions

Treat **parent status “In Progress”** (or whatever label means active execution on **that** board — read from schema) as **In progress** for parent-only rows.

Treat **subitem status “Working on it”** (or exact equivalent label on **that** board’s subitems) as **In progress** for subitems.

Terminal / excluded-from-actionable lists unless the user says otherwise:

- Parent: typically **Done**, **Abandoned**, **Duplicate** (and similar terminal labels).
- Subitem: **Done**, **Won’t do** / **Won’t do** variants (and similar closed outcomes).

### In progress

Include rows that qualify as active execution under the definitions above.

### Past due

**Parents:** parse timeline range text (`start - end`). **Past due** when **`end` date < today** (strictly before today), **and** status is not excluded as terminal.

**Subitems:** use **timeline end** if present; otherwise use **`Date`** / `date0` / target completion column **< today**. Exclude terminal subitem statuses.

**Dedup vs In progress:** If a row is **both** In progress **and** past due (for example “Working on it” with an overdue target date), list it **once**, under **In progress**, with a short note such as **timeline overdue** or **target completion overdue**. Do **not** repeat the same item link under **Past due**.

### Upcoming

Include rows where:

1. **Not** In progress / **not** “Working on it” on subitems (same semantic rule).
2. Timeline **still relevant**: **`end` date ≥ today** (parents), or for single-date fields **date ≥ today** when that column represents the scheduling anchor you’re using.
3. **Window:** Timeline **`start`** falls in the **calendar week that contains today**, **including today** — Monday through Sunday of that week (not “skip today”). Use ISO/local calendar consistently with “today.”

If **no parent timeline** exists but **subitems only have dates**, apply **Upcoming** using dates falling in that same **week window**, excluding rows already counted as In progress.

---

## Output format

Group by **assignee** (alphabetically by surname if practical). Split comma-separated owners into multiple assignees; **repeat the same link** under each name.

**Per-assignee intro (copy-paste helper):** Immediately under each assignee’s heading (`### Full Name`), output this paragraph **once**, substituting only the board display name from **`get_board_info`** (or search result title):

> HI! This is a list of your items from the **{board name}** Monday Board. Please follow these links and provide updates for each item. Thank you!

Use the **exact** board name string (e.g. `Customize Workiva Launch (June 15th)`). Keep wording stable so the user can paste each assignee block into a message.

**Omit** an assignee block entirely if they have **no** rows in **In progress**, **Past due**, or **Upcoming** (avoids empty paste blocks).

Within each assignee, after the intro, output three sections (omit a subsection header if empty, or write **none** under that subsection only when the assignee has rows in other subsections):

1. **In progress**
2. **Past due**
3. **Upcoming**

Each bullet: **`[Item title](canonical pulse URL)`** plus concise labels (_timeline overdue_, date ranges, **parent context** when duplicate titles exist — link parent pulse once).

Prefer **`url`** returned by the API for pulse links.

---

## Examples

**Example 1: Board report**

- Request: "Launch board report for Customize Launch."
- Result: Finds the board by fuzzy name, reads columns and status labels, and returns per-assignee blocks with the paste-ready intro and linked In progress, Past due and Upcoming items.

**Example 2: Past due only**

- Request: "What's past due on the Customize Launch board?"
- Result: Runs the full workflow and outputs only the Past due subsection for each assignee who has rows.

## Quality rules

1. **Board identity** — the report header names the board the user asked for, or records how a tie between several search hits was resolved.
2. **No orphan links** — every bullet links a Monday pulse URL returned by the API or built from the board and pulse IDs.
3. **Hierarchy respected** — no subitem of a terminal parent (Done, Abandoned, Duplicate, or the board's equivalent) appears; no container parent row appears when it has subitems.
4. **No double-listing** — no item appears under both **In progress** and **Past due**; an overdue in-progress item appears only under **In progress**, with an overdue note.
5. **Terminal exclusion** — terminal statuses (Done, Abandoned, Duplicate on parents; Done, Won't do on subitems, or the board's equivalents) do not appear in any section unless the user changed the policy for this run.
6. **Date discipline** — the report states "today" and the week window (Monday–Sunday) once, as ISO dates, and every comparison uses them.
7. **Per-assignee intro** — every included assignee has the intro paragraph word for word, with only `{board name}` substituted.
8. **Empty assignees omitted** — no block for a person with zero rows across In progress, Past due, and Upcoming.

---

## Troubleshooting

- **The Monday MCP server is not connected:** stop and tell the user this skill needs it. Do not build a report from pasted guesses or memory.
- **The API rejects a request (`REQUEST_MAX_COMPLEXITY_EXCEEDED`):** lower the `limit` per page and request fewer columns, then paginate again.
- **Several boards match the title:** list the candidates briefly and ask which one to use (Step 1).
- **A column ID or status label is not in `get_board_info`:** never invent one; read it from the schema first (Step 2).
- **The Monday MCP returns an error or an invalid board:** report the error, validate the board name against the lookup result, and ask the user to choose when several boards match; never report on a guessed board.

## Limitations

- Read only: it never changes the board or its items.
- It reports what the board holds; status labels and column IDs vary per board, so they are read from `get_board_info` each run.
- Terminal statuses (Done, Abandoned, Duplicate; Done, Won't do on subitems) are left out unless the user changes the policy for the run.
- A program-level status report, RAG score, or executive summary belongs to `tpm-status-report`.

---

## Related skills

- **`tpm-status-report`** — program-level status report; this report can feed its Monday.com workstream section; see [`../tpm-status-report/SKILL.md`](../tpm-status-report/SKILL.md)
- **`tpm-raid-log`** — past-due or stuck launch-board items may become RAID risks or actions; see [`../tpm-raid-log/SKILL.md`](../tpm-raid-log/SKILL.md)
