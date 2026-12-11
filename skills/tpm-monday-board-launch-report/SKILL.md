---
name: tpm-monday-board-launch-report
description: >-
  Triggers: "launch board report", "/tpm-monday-board-launch-report". Reports Monday board status
  by assignee. Not for: status reports.
metadata:
  author: TPM Skills Repository <tech-pmo@workiva.com>
  tags: [tpm, program-management, monday, launch, reporting]
  version: "1.3.3"
  updated: "2026-12-11"
---

# Monday board launch report (MCP)

## Purpose

- Produce a grouped status report for a Monday.com board through the Monday MCP, after a fuzzy board lookup: who owes what, in **In progress**, **Past due** (deduped), and **Upcoming** sections by assignee, with links.
- Handle the parent and subitem hierarchy (container parents, and terminal parents such as Done, Abandoned or Duplicate).
- Read only: it reads the board and never changes it.

## Reference material

- Human context, prompt templates, and failure modes: [`process-reference.md`](references/process-reference.md)
- Definitions and the report output schema: [`references/monday_board_launch_report.md`](references/monday_board_launch_report.md)
- Hierarchy rules, section definitions and the output format (with the per-assignee intro): [`references/classification.md`](references/classification.md); read it before checking the report in Step 5
- The paging sub-agent brief and its fallback: [`references/paging.md`](references/paging.md); read it before Step 3

## Task detection

| If the user wants… | Do this |
| --- | --- |
| Who owes what on a launch board: in progress, past due, and upcoming | Run the full **Instructions** below |
| Only what is past due, or only what starts this week | Run the full workflow; output only the **Past due** or only the **Upcoming** subsection per assignee (`--only past-due` or `--only upcoming`) |
| The board's columns and status labels before a review | Steps 1–2 only; output column id, title, and type, the parent and subitem status labels, and the subitems board id |
| Different statuses to count as In progress (for example Blocked) | Use the user's status lists for this run; keep every other rule; add a footer that names the change (`--note`) |

It also answers requests such as "board health report", "Monday board status", "backlog by owner", "overdue vs upcoming", "scan Monday board", "what's past due on Monday".

This skill reads the board live through the Monday MCP and reports by assignee. A RAG-rated workstream health section built from a board summary the user supplies goes to `tpm-status-report` (Task 4).

## Prerequisites

1. **Monday MCP server connected** with credentials configured. Tools used: `search`, `get_board_info`, `get_board_items_page` (Claude Code: `mcp__monday__search`, `mcp__monday__get_board_info`, `mcp__monday__get_board_items_page`; Cursor: the same tool names on the Monday MCP server, which Cursor may list as `user-monday`).
2. Before calling MCP tools: **read each tool's schema** from the host's tool list so arguments match (pagination, `cursor`, column IDs, complexity limits).
3. From the user, asking only if blocking: the approximate **board title** (fuzzy match acceptable), and optionally **workspace IDs** (filter `search` by workspace only when the user asks).
4. **Today:** use the conversation's "today" when the user gives one; otherwise the current date the host puts in context (Claude Code: `Today's date` in the environment context; Cursor: `Today's date` in the user info block). Treat it as authoritative and compare calendar dates (`YYYY-MM-DD`) in that timezone unless the user names another.
5. Node 26 or newer to run `scripts/classify_board.ts`, and a work folder `$WORK` for the saved results.

## Instructions

1. **Resolve the board.** Call `search` with `searchType: "BOARD"` and `searchTerm` from the user's wording (pagination `page`/`limit` per schema). Take the best fuzzy title match and strip type prefixes from IDs (`board-12345` → `12345`). If several boards tie, list the candidates briefly and ask which one to use.
2. **Inspect the structure.** Call `get_board_info` (`boardId`, `filters.columns.only: true`) and save the result unchanged to `$WORK/board_info.json`. From it, note the parent `status` column id and its exact labels, the `timeline` column, the `people`/Owner column, the `subtasks` column (subitems board id), and from `subItemColumns` the subitem person, status, and date or timeline ids. These vary per board; **never invent column IDs** or labels.
3. **Fetch every page into files.** Start the one paging sub-agent in [`references/paging.md`](references/paging.md) (Claude Code: Agent tool; Cursor: Task tool); it writes each `get_board_items_page` result (`includeColumns: true`, only the Step 2 `columnIds`, `includeSubItems: true`) to `$WORK/pages/` and answers in one line. Without sub-agents, page the board yourself into the same files.
4. **Classify.** Run `node <skill-dir>/scripts/classify_board.ts --info "$WORK/board_info.json" --pages "$WORK/pages" --today <YYYY-MM-DD> --parent-status <id> --parent-owner <id> [--parent-timeline <id>] --parent-active "<label>" --parent-terminal "<label>"... [--sub-status <id> --sub-owner <id> [--sub-timeline <id>] [--sub-date <id>] --sub-active "<label>" --sub-terminal "<label>"...] --out "$WORK/report.md"`, passing ids and labels from Step 2 only (repeat a label flag per label), and `$WORK/pages-2` in place of `$WORK/pages` when the pager ran again. The `--sub-*` group goes in only when the board has subitems, with `--sub-timeline` or `--sub-date` for whichever date column they have. Add `--only` for a one-section request and `--note` for a policy change or a resolved board tie. It writes the whole grouped report, intro paragraphs included.
5. **Check and deliver.** Read `$WORK/report.md` and the script's summary line; fix every `classify_board: warning:` line before delivering: it means a row has no URL, so run Step 4 again with `--board-url <the board URL from the Step 1 search result>`. Check the header names the board from Step 1. Deliver the report as written; do not re-sort or re-word it. Rules for explaining a row: [`references/classification.md`](references/classification.md).

## Available Scripts

| Script | Purpose |
| --- | --- |
| [`scripts/classify_board.ts`](scripts/classify_board.ts) | Applies the hierarchy, section, dedup and assignee rules to the saved pages and writes the grouped report |
| `scripts/package.json`, `scripts/tsconfig.json` | Module marker and strict TypeScript settings |

## Examples

**Example 1: Board report**

- Request: "Launch board report for Customize Launch."
- Result: Finds the board by fuzzy name, saves its columns and status labels, pages the items into files, and returns per-assignee blocks with the paste-ready intro and linked In progress, Past due and Upcoming items.

**Example 2: Past due only**

- Request: "What's past due on the Customize Launch board?"
- Result: Runs the full workflow with `--only past-due` and outputs only the Past due subsection for each assignee who has rows.

## Quality rules

1. **Board identity** — the report header names the board the user asked for, or records how a tie between several search hits was resolved.
2. **No orphan links** — every bullet links a Monday pulse URL returned by the API or built from the board and pulse IDs.
3. **Hierarchy respected** — no subitem of a terminal parent (Done, Abandoned, Duplicate, or the board's equivalent) appears; no container parent row appears when it has subitems.
4. **No double-listing** — no item appears under both **In progress** and **Past due**; an overdue in-progress item appears only under **In progress**, with an overdue note.
5. **Terminal exclusion** — terminal statuses (Done, Abandoned, Duplicate on parents; Done, Won't do on subitems, or the board's equivalents) do not appear in any section unless the user changed the policy for this run.
6. **Date discipline** — the report states "today" and the week window (Monday–Sunday) once, as ISO dates, and every comparison uses them.
7. **Per-assignee intro** — every included assignee has the intro paragraph word for word, with only `{board name}` substituted.
8. **Empty assignees omitted** — no block for a person with zero rows across In progress, Past due, and Upcoming.

`classify_board.ts` applies rules 3–8; rules 1 and 2 are checked in Step 5.

## Troubleshooting

- **The Monday MCP server is not connected:** stop and tell the user this skill needs it. Do not build a report from pasted guesses or memory.
- **The API rejects a request (`REQUEST_MAX_COMPLEXITY_EXCEEDED`):** lower the `limit` per page and request fewer columns, then paginate again (the pager does this; [`references/paging.md`](references/paging.md)).
- **The pager answers `complete: false` twice:** stop and report its `error`; never classify a partly fetched board.
- **Several boards match the title:** list the candidates briefly and ask which one to use (Step 1).
- **`classify_board.ts` exits 2:** the message names the problem; a column id or status label "is not in the board info" means it was not read from `get_board_info`, so read it from the schema (Step 2) and run again. Never invent one.
- **Node cannot run:** apply [`references/classification.md`](references/classification.md) by hand to the saved pages and say in the report that it was classified by hand.
- **The Monday MCP returns an error or an invalid board:** report the error, validate the board name against the lookup result, and ask the user to choose when several boards match; never report on a guessed board.

## Limitations

- Read only: it never changes the board or its items.
- It reports what the board holds; status labels and column IDs vary per board, so they are read from `get_board_info` each run.
- Terminal statuses (Done, Abandoned, Duplicate; Done, Won't do on subitems) are left out unless the user changes the policy for the run.
- `get_board_items_page` returns at most 100 subitems per item, so a parent with more is cut short.
- A program-level status report, RAG score, or executive summary belongs to `tpm-status-report`.

## Related skills

- **`tpm-status-report`** — program-level status report; this report can feed its Monday.com workstream section; see [`../tpm-status-report/SKILL.md`](../tpm-status-report/SKILL.md)
- **`tpm-raid-log`** — past-due or stuck launch-board items may become RAID risks or actions; see [`../tpm-raid-log/SKILL.md`](../tpm-raid-log/SKILL.md)
