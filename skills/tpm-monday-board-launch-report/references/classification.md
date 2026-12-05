# Classification rules

The agent instructions are in [SKILL.md](../SKILL.md). This file holds the rules that turn board rows into report sections (Step 4) and the report layout. `scripts/classify_board.ts` applies all of them; read this file to check its output, to explain a row, or to apply the rules by hand when Node cannot run.

## Hierarchy rules

Apply in this order:

1. **Terminal parent** (the **parent** row has the board's "done" / `is_done` status, **Abandoned**, **Duplicate**, or another terminal parent label from **Section definitions**): **Ignore the parent and all its subitems** — do not list any of them in any section, even subitems that are still open.
2. **Parent has one or more subitems** and parent is **not** terminal: **Do not evaluate the parent row** as work; evaluate **only subitems** for assignees and dates/status.
3. **Parent has zero subitems**: evaluate the **parent row** normally.

On a multi-level board (`hierarchy_type` `multi_level`), subitems come back flat with `parent_item_id`; the script rebuilds the tree and applies the same three rules at every level.

## Section definitions

Treat **parent status "In Progress"** (or whatever label means active execution on **that** board — read from schema) as **In progress** for parent-only rows.

Treat **subitem status "Working on it"** (or exact equivalent label on **that** board's subitems) as **In progress** for subitems.

Terminal / excluded-from-actionable lists unless the user says otherwise:

- Parent: typically **Done**, **Abandoned**, **Duplicate** (and similar terminal labels).
- Subitem: **Done**, **Won't do** / **Won't do** variants (and similar closed outcomes).

Labels match without regard to case, surrounding spaces, or straight and curly apostrophes.

### In progress

Include rows that qualify as active execution under the definitions above.

### Past due

**Parents:** parse timeline range text (`start - end`). **Past due** when **`end` date < today** (strictly before today), **and** status is not excluded as terminal.

**Subitems:** use **timeline end** if present; otherwise use **`Date`** / `date0` / target completion column **< today**. Exclude terminal subitem statuses.

**Dedup vs In progress:** If a row is **both** In progress **and** past due (for example "Working on it" with an overdue target date), list it **once**, under **In progress**, with a short note such as **timeline overdue** or **target completion overdue**. Do **not** repeat the same item link under **Past due**.

### Upcoming

Include rows where:

1. **Not** In progress / **not** "Working on it" on subitems (same semantic rule).
2. Timeline **still relevant**: **`end` date ≥ today** (parents), or for single-date fields **date ≥ today** when that column represents the scheduling anchor you're using.
3. **Window:** Timeline **`start`** falls in the **calendar week that contains today**, **including today** — Monday through Sunday of that week (not "skip today"). Use ISO/local calendar consistently with "today."

If **no parent timeline** exists but **subitems only have dates**, apply **Upcoming** using dates falling in that same **week window**, excluding rows already counted as In progress.

A row that is none of the three (not active, not overdue, and not starting this week) is not listed.

## Output format

The report opens with the board name and link, then states "today" and the week window once, as ISO dates.

Group by **assignee** (alphabetically by surname). Split comma-separated owners into multiple assignees; **repeat the same link** under each name. A row with no owner goes under **Unassigned**, listed last.

**Per-assignee intro (copy-paste helper):** Immediately under each assignee's heading (`### Full Name`), output this paragraph **once**, substituting only the board display name from **`get_board_info`** (or search result title):

> HI! This is a list of your items from the **{board name}** Monday Board. Please follow these links and provide updates for each item. Thank you!

Use the **exact** board name string (e.g. `Customize Workiva Launch (June 15th)`). Keep wording stable so the user can paste each assignee block into a message.

**Omit** an assignee block entirely if they have **no** rows in **In progress**, **Past due**, or **Upcoming** (avoids empty paste blocks).

Within each assignee, after the intro, output three sections, writing `*none*` under a subsection that is empty for that assignee:

1. **In progress**
2. **Past due**
3. **Upcoming**

For a one-section request (`--only`), only that subsection is printed, and an assignee with no row in it is omitted.

Each bullet: **`[Item title](canonical pulse URL)`** plus concise labels (_timeline overdue_, date ranges, **parent context** when duplicate titles exist — link parent pulse once, as _Subitem under_ followed by the parent title linked to its pulse).

Prefer **`url`** returned by the API for pulse links; otherwise the script builds `<board url>/pulses/<id>` and, with no board URL either, prints the title with `(no URL)` and a `classify_board: warning:` line.

Notes passed with `--note` (a policy change, how a board tie was resolved, an MCP limit hit) print as a footer after the last assignee.
