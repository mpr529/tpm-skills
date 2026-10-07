# Monday board launch report — reference material

> Supporting reference for `tpm-monday-board-launch-report` agent skill.
> Loaded on demand when detailed definitions, output schema, quality standards, prompt templates, or failure modes are needed.
> For the full human-oriented process doc, see `../process-reference.md` in the **tpm-skills** repo.

## Contents

- Definitions
- Report output schema
- Quality standards
- AI prompt templates
- Common failure modes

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
| **Monday MCP**            | MCP server exposing Monday tools (`search`, `get_board_info`, `get_board_items_page`, etc.). Claude Code names them `mcp__monday__search` and so on; Cursor serves them from the `user-monday` server.                                                                                               |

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

### Per-assignee intro template (verbatim wording)

```markdown
HI! This is a list of your items from the **{board name}** Monday Board. Please follow these links and provide updates for each item. Thank you!
```

### Each work item row (bullet)

| Element          | Required     | Rule                                                                                   |
| ---------------- | ------------ | -------------------------------------------------------------------------------------- |
| Link text        | Yes          | Item title as returned by Monday                                                       |
| URL              | Yes          | Prefer `url` from API (`…/pulses/{id}`)                                                |
| Context          | When needed  | If duplicate titles exist, add _Subitem under …_ with parent name or parent pulse link |
| Status/date note | When helpful | e.g. _timeline overdue_, target date `YYYY-MM-DD`, timeline range                      |

---

## Quality standards

Each standard is **pass/fail** for a reviewer.

1. **Board identity** — Report header names the same board the TPM asked for (or documents disambiguation when search returned multiple hits).
2. **No orphan links** — Every bullet uses a valid Monday pulse URL from the API or a correctly constructed board/pulse URL.
3. **Hierarchy respected** — No subitems listed under a Done parent; no duplicate "container" parent rows when subitems exist (unless parent is leaf).
4. **No double-listing** — No item appears in both **In progress** and **Past due**; overdue-in-progress appears only under **In progress** with an overdue note.
5. **Terminal exclusion** — Done / Abandoned / Duplicate (and agreed Won't do on subitems) do not appear in actionable sections unless the TPM explicitly changed policy for that run.
6. **Date discipline** — "Today" and week boundaries are stated once and applied consistently (ISO dates).
7. **Per-assignee intro** — Every included assignee has the **exact** intro template with only `{board name}` substituted.
8. **Empty assignees omitted** — No section for a person with zero rows across In progress, Past due, and Upcoming.

---

## AI prompt templates

### 1. Full launch-board report (Monday MCP)

**When:** TPM wants the standard assignee-grouped report for a named or approximate board.

```
You are a technical program manager. Run the Monday Board Launch Report workflow
using the Monday MCP (read tool schemas first).

Inputs:
- Board (approximate title ok): [BOARD_TITLE_OR_FRAGMENT]
- Today's date for comparisons (if not in user context): [YYYY-MM-DD]
- Optional: only search within workspace IDs [LIST_OR_OMIT]

Deliverables:
1) Resolve the board (search → confirm best match; disambiguate if needed).
2) get_board_info → note parent/subitem column IDs and status labels.
3) get_board_items_page with includeSubItems and minimal columnIds; paginate until complete.
4) Produce markdown grouped by assignee. For each assignee with any rows:
   - H3 with their full name
   - Then this intro (substitute board name only):
     HI! This is a list of your items from the **[BOARD_DISPLAY_NAME]** Monday Board. Please follow these links and provide updates for each item. Thank you!
   - Subsections: In progress, Past due, Upcoming (use *none* only when that assignee has rows elsewhere)
5) Apply hierarchy rules: Done parent drops all subitems; container parents use subitems only; dedupe IP vs past due.
6) End with a one-line note of any boards/tools limitations hit (e.g. MCP complexity cap).

Tone: concise, operational. Audience: TPM pasting sections to owners.
```

### 2. Board structure only (before a big board meeting)

```
You are a TPM preparing for a Monday board review. Using the Monday MCP, for board
title fragment [FRAGMENT]:
1) Resolve board id.
2) Call get_board_info and output a compact table: column id, title, type; list
   parent status labels and subitem status labels; note subitems board id.
3) Flag any columns needed for launch report (owner, parent status, timeline,
   subtasks, subitem owner/status/date).
Do not list every item—structure only.
```

### 3. Past-due-only slice (escalation pass)

```
Using the Monday Board Launch Report rules, for board [BOARD_TITLE] and today [DATE]:
Produce **only** the **Past due** bullets, grouped by assignee, with links.
Still apply Done-parent subtree removal and terminal exclusions.
Include the standard per-assignee intro paragraph under each name (omit assignees
with no past-due rows).
```

### 4. Upcoming-this-week slice (planning nudge)

```
Using the Monday Board Launch Report rules, for board [BOARD_TITLE] and today [DATE]:
Produce **only** the **Upcoming** section, grouped by assignee, with links and the
standard intro paragraph. Omit assignees with no upcoming rows.
Confirm the week window you used (Mon–Sun) in a single line at the top.
```

### 5. Policy tweak request (e.g. include "Blocked" as in-progress)

```
We are changing policy for the Monday launch report on board [BOARD_TITLE]:
- Parent statuses that count as In progress: [LIST]
- Subitem statuses that count as In progress: [LIST]
Re-run the full assignee-grouped report for today [DATE] with these definitions;
keep all other hierarchy and dedupe rules the same. Note the policy change in a
footer so recipients understand the delta.
```

---

## Common failure modes

| Failure mode                        | Signs                                                               | Corrective action                                                                                   |
| ----------------------------------- | ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| **Wrong board picked**              | Report title doesn't match TPM intent; items "from another program" | Re-run `search` with a tighter fragment; disambiguate with user; optionally pass workspace IDs      |
| **Column IDs from the wrong board** | Odd statuses, empty columns, API errors                             | Always call `get_board_info` for **this** `boardId` before `get_board_items_page`                   |
| **REQUEST_MAX_COMPLEXITY_EXCEEDED** | 422 / complexity error from MCP                                     | Reduce `limit`; pass explicit `columnIds`; paginate                                                 |
| **Container double-count**          | Parent and subitems both listed for same workstream                 | Re-apply hierarchy rules: subitems-only when parent has children and isn't Done                     |
| **Stale work under Done parent**    | Subitems still "open" but parent marked Done                        | By design, subtree is hidden—if that's wrong, fix Monday parent status, not the report              |
| **In progress too narrow**          | Many "active" rows missing (e.g. Blocked)                           | TPM defines expanded status list (see prompt #5) and documents in program norms                     |
| **"Today" ambiguity**               | Off-by-one on week boundary                                         | State `today` explicitly at top of report; align timezone with team                                 |
| **Signing / paste issues**          | Owners reply "which board?"                                         | Ensure `{board name}` in intro matches `get_board_info` exactly; include board URL in global header |
