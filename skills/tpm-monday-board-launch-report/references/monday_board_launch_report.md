# Monday board launch report — reference material

> Supporting reference for `tpm-monday-board-launch-report` agent skill.
> Loaded on demand when detailed definitions or the output schema are needed.
> Quality rules live in [`../SKILL.md`](../SKILL.md#quality-rules); prompt templates and failure modes live in [`../process-reference.md`](../process-reference.md).

## Contents

- Definitions
- Report output schema

---

## Definitions

| Term                      | Definition                                                                                                                                                                                                                                                                                           |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Parent item**           | A row on the main launch board. May own a timeline/owner/status on the parent, or act only as a **container** for subitems.                                                                                                                                                                          |
| **Subitem**               | A task row stored on the **subitems board** linked from the parent; has its own Owner, Status, and often a **Target completion date** (or timeline) column set.                                                                                                                                      |
| **Container parent**      | A parent that has **one or more subitems**. For reporting, the parent row is **not** listed as work; only its subitems are evaluated (unless the parent is Done—see hierarchy rules).                                                                                                                |
| **Leaf parent**           | A parent with **zero** subitems. The parent row itself is evaluated for status and dates.                                                                                                                                                                                                            |
| **Terminal status**       | A status label meaning **no further action** on that row for this report (e.g. Done, Abandoned, Duplicate on parents; Done, Won't do on subitems—**exact strings vary by board**; always read column settings from `get_board_info`).                                                                |
| **In progress (parent)**  | The board's **active execution** label on the **parent** status column (often `In Progress` or `Working On It`—**confirm per board**).                                                                                                                                                               |
| **In progress (subitem)** | The subitem status meaning active execution (often `Working on it`—**confirm per board**).                                                                                                                                                                                                           |
| **Past due**              | Parent: parsed **timeline end date** is **strictly before** the reporting **today** date. Subitem: **target date** (or timeline end if present) is strictly before **today**. Terminal rows excluded.                                                                                                |
| **Upcoming**              | Not in progress; scheduling window is **still in the future** (timeline end ≥ today, or equivalent for a single date); and the **start** of the window (or the single date used as the anchor) falls in the **calendar week that contains today**, **including today** (Monday–Sunday of that week). |
| **Today**                 | The calendar date used for all comparisons. Prefer explicit user message; else the host's current date in context (Claude Code environment context or Cursor user info); else confirm with the TPM.                                                                                                  |
| **Monday MCP**            | MCP server exposing Monday tools (`search`, `get_board_info`, `get_board_items_page`, etc.). Claude Code names them `mcp__monday__search` and so on; Cursor uses the same tool names on the Monday MCP server (often listed as `user-monday`).                                                       |

---

## Report output schema

### Global header (once per run)

| Field                      | Required | Description                                           |
| -------------------------- | -------- | ----------------------------------------------------- |
| Board title                | Yes      | Exact string from `get_board_info` or search result   |
| Board URL                  | Yes      | Canonical board link when available                   |
| Reporting date (**today**) | Yes      | ISO date used for past/upcoming logic                 |
| Rules summary              | Optional | One short paragraph if stakeholders need auditability |

### Per-assignee block (repeat for each person with ≥1 row)

| Section           | Required | Content                                                                                                    |
| ----------------- | -------- | ---------------------------------------------------------------------------------------------------------- |
| `### {Full Name}` | Yes      | Markdown H3 with assignee display name                                                                     |
| **Intro helper**  | Yes      | Exactly one paragraph immediately under the name (see template below). `{board name}` = exact board title. |
| **In progress**   | Yes      | Bulleted list of links + short annotations; or `*none*` if empty **and** other sections have rows          |
| **Past due**      | Yes      | Same; deduped so an item never appears here if already listed under In progress with an overdue note       |
| **Upcoming**      | Yes      | Same                                                                                                       |

**Omit entirely** any assignee who has **zero** rows across all three sections.

### Per-assignee intro template

The exact wording is in [`../SKILL.md`](../SKILL.md) § Output format; only `{board name}` is substituted.

### Each work item row (bullet)

| Element          | Required     | Rule                                                                                   |
| ---------------- | ------------ | -------------------------------------------------------------------------------------- |
| Link text        | Yes          | Item title as returned by Monday                                                       |
| URL              | Yes          | Prefer `url` from API (`…/pulses/{id}`)                                                |
| Context          | When needed  | If duplicate titles exist, add _Subitem under …_ with parent name or parent pulse link |
| Status/date note | When helpful | e.g. _timeline overdue_, target date `YYYY-MM-DD`, timeline range                      |
