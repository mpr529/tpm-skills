---
name: tpm-monday-board-launch-report
description: >-
  Produces a grouped Monday.com board status report via the Monday MCP: fuzzy board
  lookup; In progress, Past due (deduped), and Upcoming sections by assignee with links.
  Handles parent/subitem hierarchy (containers, Done parents). Triggers: "launch board report",
  "board health report", "Monday board status", "backlog by owner", "overdue vs upcoming",
  "scan Monday board", "what's past due on Monday", "/tpm-monday-board-launch-report".
  Not for: a program-level status report, RAG score, or executive summary (use tpm-status-report).
version: 1.0.2
updated: 2026-09-29
author: TPM Skills Repository
tags: [tpm, program-management, monday, launch, reporting]
---

# Monday board launch report (MCP)

## Reference material

- Human context, prompts, and quality bar: `process-reference.md`
- Detailed definitions, output schema, and failure modes: `references/monday_board_launch_report.md`

## Prerequisites

1. **Monday MCP enabled** with credentials configured (survives restarts independently of chat). Tools used: Monday MCP `search`, `get_board_info`, `get_board_items_page` (Claude Code: `mcp__monday__search`, `mcp__monday__get_board_info`, `mcp__monday__get_board_items_page`; Cursor: the same names on the `user-monday` server).
2. Before calling MCP tools: **read each tool's schema** from the host's tool list so arguments match (pagination, `cursor`, column IDs, complexity limits).

## Anchoring “today”

Use the **conversation “today” date** when the user provides one; otherwise use the current date the host puts in context (Claude Code: `Today's date` in the environment context; Cursor: `Today's date` in the user info block). Treat that as authoritative. Parse timelines and dates as **calendar dates** (`YYYY-MM-DD`). Apply comparisons in **that** timezone unless the user specifies another.

---

## Inputs from the user

Ask only if blocking:

- Approximate **board title** (fuzzy match acceptable).
- Optional scope: **workspace IDs** — only filter `search` by workspace when the user asks.

---

## MCP workflow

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
- Use a **moderate `limit`** per page if the API rejects requests (`REQUEST_MAX_COMPLEXITY_EXCEEDED`); paginate until **`has_more`** / **`nextCursor`** indicates completion.
- **`includeSubItems: true`** when deciding hierarchy; **`subItemLimit`** high enough for dense boards.

---

## Hierarchy rules

Apply in this order:

1. **Done parent** (board’s “done” / `is_done` status for the **parent** row): **Ignore the parent and all its subitems** — do not list any of them in any section.
2. **Parent has one or more subitems** and parent is **not** Done: **Do not evaluate the parent row** as work; evaluate **only subitems** for assignees and dates/status.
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

## Failure modes

- **Search capped:** broaden term or ask user to narrow workspace/title.
- **Complexity exceeded:** fewer columns in `columnIds`, smaller page size, paginate.
- **Ambiguous statuses:** quote actual labels from **column settings** in the output footnote.
