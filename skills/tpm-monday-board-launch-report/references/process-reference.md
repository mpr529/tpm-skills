# tpm-monday-board-launch-report — process reference

> **Format:** TPM Process Reference (prompt-template / wiki variant) For the agent skill (Claude Code and Cursor), see [SKILL.md](../SKILL.md). This repository package is the source of truth; update installed copies through the Workiva AI Marketplace.

**Version:** 1.3.3 **PDLC Phases:** Planning · Development & Execution · Release & Launch  
**Skill tier:** Foundational  
**AI-boost type:** Draft generation · Triage · Summarization

---

## Purpose

Launch and program boards in Monday.com often mix **parent rows** (themes or containers) with **subitems** (real tasks), multiple **status** taxonomies, and **timeline vs. date** fields that differ by board. Stakeholders need a **consistent, assignee-grouping view** of what is **in progress**, **past due**, and **starting this week**, with **clickable links** and **copy-paste-ready intro text** so TPMs can nudge owners without reformatting.

This skill defines that report: how to resolve a board by fuzzy name, how to interpret hierarchy and dates, how to deduplicate sections, and how to package output for **per-person** distribution.

---

## When to use this skill

- Standing **launch readiness** or **workstream health** reviews before a milestone (GA, beta exit, etc.)
- When a TPM needs **"who owes what, what's late, what's landing this week"** from a Monday board without manually scanning every group
- After board restructuring (new columns, new subitem board) to **re-baseline** how work is classified
- When preparing **individual Slack/email pings** to owners (uses the standard per-assignee intro block)

---

## Definitions, report schema, and classification rules

- **Definitions** (parent, subitem, container and leaf parents, terminal status, In progress, Past due, Upcoming, today) and the **report output schema** (global header, per-assignee block, item bullet) are in `monday_board_launch_report.md`.
- The **classification rules** (hierarchy, In progress, Past due with the dedup rule, Upcoming week window, assignee expansion) and the verbatim **per-assignee intro** are in `classification.md` under Hierarchy rules, Section definitions, and Output format. `scripts/classify_board.ts` applies them to the saved pages and writes the report, so the agent never sorts rows by hand.

---

## Monday.com tooling notes (for TPMs and tool implementers)

| Tool / artifact | Role |
| --- | --- |
| `search` (`searchType: BOARD`) | Fuzzy board discovery; strip `board-` prefix before other calls. |
| `get_board_info` | Source of truth for **column IDs**, **status labels**, **subitems board id**, **subItemColumns**. |
| `get_board_items_page` | Paginated items; use **`columnIds`** to limit cost; set **`includeSubItems: true`** when hierarchy matters. |
| Complexity errors | Reduce `limit` and/or column set; paginate with `cursor` / `nextCursor`. |

**Never hardcode** column IDs from one board onto another: always re-read `get_board_info`.

### How a run moves data

| Step | Who | What lands in the main conversation |
| --- | --- | --- |
| Resolve the board, read its structure | Main agent | The search hits and `get_board_info` (saved to `board_info.json`) |
| Fetch every page | One paging sub-agent (`paging.md`), or the main agent when the host has no sub-agents | One JSON line: pages written, items seen, complete or not |
| Classify | `scripts/classify_board.ts`, given the column ids and status labels read from `board_info.json` | A one-line summary and any warning lines |
| Check and deliver | Main agent | The finished `report.md` |

Paging follows a cursor, so one sub-agent fetches the pages in order. The script fails (exit 2) on a column id or status label that is not in the saved board info, so an invented id cannot slip through. Each label is passed per run because labels differ between boards.

---

## Quality standards

The pass/fail rules a report is checked against are in [SKILL.md — Quality rules](../SKILL.md#quality-rules).

---

## AI usage guide

### 1. Full launch-board report (Monday MCP)

**When:** TPM wants the standard assignee-grouped report for a named or approximate board.

**Prompt template:**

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
5) Apply hierarchy rules: a terminal parent (Done, Abandoned, Duplicate) drops all its subitems; container parents use subitems only; dedupe IP vs past due.
6) End with a one-line note of any boards/tools limitations hit (e.g. MCP complexity cap).

Tone: concise, operational. Audience: TPM pasting sections to owners.
```

---

### 2. Board structure only (before a big board meeting)

**When:** TPM needs a quick **schema** of a board they're about to review live.

**Prompt template:**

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

---

### 3. Past-due-only slice (escalation pass)

**When:** TPM only needs **late** work for a standup or escalation email.

**Prompt template:**

```
Using the Monday Board Launch Report rules, for board [BOARD_TITLE] and today [DATE]:
Produce **only** the **Past due** bullets, grouped by assignee, with links.
Still apply terminal-parent subtree removal and terminal exclusions.
Include the standard per-assignee intro paragraph under each name (omit assignees
with no past-due rows).
```

---

### 4. Upcoming-this-week slice (planning nudge)

**When:** TPM wants a **short list** of work starting in the calendar week containing today.

**Prompt template:**

```
Using the Monday Board Launch Report rules, for board [BOARD_TITLE] and today [DATE]:
Produce **only** the **Upcoming** section, grouped by assignee, with links and the
standard intro paragraph. Omit assignees with no upcoming rows.
Confirm the week window you used (Mon–Sun) in a single line at the top.
```

---

### 5. Policy tweak request (e.g. include "Blocked" as in-progress)

**When:** Program wants to **expand or narrow** which statuses count as in progress.

**Prompt template:**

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

| Failure mode | Signs | Corrective action |
| --- | --- | --- |
| **Wrong board picked** | Report title doesn't match TPM intent; items "from another program" | Re-run `search` with a tighter fragment; disambiguate with user; optionally pass workspace IDs |
| **Board search capped** | `search` returns a truncated list without the target board | Broaden the term, or ask the TPM to narrow the workspace or title |
| **Column IDs from the wrong board** | Odd statuses, empty columns, API errors | Always call `get_board_info` for **this** `boardId` before `get_board_items_page` |
| **REQUEST_MAX_COMPLEXITY_EXCEEDED** | 422 / complexity error from MCP | Reduce `limit`; pass explicit `columnIds`; paginate |
| **Board only partly fetched** | The pager answers `complete: false`, or fewer page files than it reports | Re-run the pager once into a new folder with a lower `limit`; if it fails again, stop rather than report a partial board |
| **Invented column id or label** | `classify_board.ts` exits 2 with "is not in the board info" | Read the id or label from the saved `get_board_info` result and run again |
| **Container double-count** | Parent and subitems both listed for same workstream | Re-apply hierarchy rules: subitems-only when parent has children and isn't terminal |
| **Stale work under a terminal parent** | Subitems still "open" but parent marked Done, Abandoned, or Duplicate | By design, subtree is hidden: if that's wrong, fix Monday parent status, not the report |
| **In progress too narrow** | Many "active" rows missing (e.g. Blocked) | TPM defines expanded status list (see AI prompt #5) and documents in program norms |
| **Ambiguous statuses** | Board status labels don't map cleanly to In progress or terminal | Quote the actual labels from `get_board_info` column settings in an output footnote |
| **"Today" ambiguity** | Off-by-one on week boundary | State `today` explicitly at top of report; align timezone with team |
| **Signing / paste issues** | Owners reply "which board?" | Ensure `{board name}` in intro matches `get_board_info` exactly; include board URL in global header |

---

## Related skills

- `tpm-status-report`: consumes similar Monday state for program-level narrative; use this launch report as input to status sections or RAID follow-ups
- `tpm-raid-log`: past-due or stuck items may become risks or actions

---

## Changelog

| Version | Date | Author | Changes |
| --- | --- | --- | --- |
| 1.3.3 | 2026-12-11 | TPM Skills Repository | Validate the --only section without a type cast and walk the items map directly instead of casting each lookup in classify_board.ts and name a non-Error throw in the file-read error message instead of printing undefined; no other behavior change |
| 1.3.2 | 2026-12-07 | TPM Skills Repository | Task detection hands a RAG-rated workstream section from a supplied board summary to tpm-status-report Task 4 |
| 1.3.1 | 2026-12-04 | TPM Skills Repository | Step 4 marks --parent-timeline, --sub-date and the --sub-* group as optional, as the script does, and names the retry pages folder. Step 5 says a URL warning is fixed by running again with --board-url. |
| 1.3.0 | 2026-12-04 | TPM Skills Repository | Pages the board into files through one sub-agent and adds classify_board.ts, which applies the hierarchy, section, dedup and assignee rules and writes the grouped report; SKILL.md moves the classification rules to references/classification.md |
| 1.2.4 | 2026-12-02 | TPM Skills Repository | Straight quotes in SKILL.md and process-reference.md |
| 1.2.3 | 2026-12-02 | TPM Skills Repository | Prose pass 2026-12: edit the process reference wording for clarity; no change to what the skill does. |
| 1.2.2 | 2026-12-02 | TPM Skills Repository | Purpose says terminal parents (Done, Abandoned or Duplicate) instead of Done parents, and a bullet that repeated the description was merged into the others |
| 1.2.1 | 2026-12-01 | TPM Skills Repository | Added an Examples section to SKILL.md, moved process-reference.md into references/, started the description with the Triggers list, moved version and updated under metadata, references link only to SKILL.md and the tests folder is now tests/. No change to what the skill does. Also added Purpose, Prerequisites, Troubleshooting and Limitations sections and a list-format Instructions section to SKILL.md, moving that content out of other headings. Added the TPM PMO contact address to `metadata.author`, and the validator now checks it and that the first trigger phrase ends within 60 characters. Shortened the description to about 150 characters with a Not for: sentence (detail moved into Purpose and Task detection) and added error-handling and validation guidance to Troubleshooting. |
| 1.2.0 | 2026-12-01 | TPM Skills Repository | A terminal parent (Done, Abandoned, Duplicate, or the board's equivalent) now drops its whole subtree, so open subitems under an abandoned or duplicate parent no longer appear in the report. Hierarchy rule 1, quality rule 3, the reference definitions and the process prompts say the same. |
| 1.1.1 | 2026-11-17 | TPM Skills Repository | process-reference.md tables print compact instead of padded; no change to what the skill does. Moves author and tags under metadata, adds an Instructions heading, rewords guardrail sentences so SkillEvaluator's autonomy, tool-access, persistence and package-runner rules do not match them, and prints every table compact; no change to what the skill does. |
| 1.1.0 | 2026-10-29 | TPM Skills Repository | Adds Task detection, Quality rules and Related skills sections. Stops when the Monday MCP server is missing. Definitions, schema and prompt templates are kept in one place each. |
| 1.0.4 | 2026-10-12 | TPM Skills Repository | Failure modes live only in this process reference; the agent skill and its reference file no longer keep their own lists. |
| 1.0.3 | 2026-10-06 | TPM Skills Repository | Long reference files open with a contents list so a partial read still shows every section. |
| 1.0.2 | 2026-09-29 | TPM Skills Repository | Host-neutral Monday MCP tool names (Claude Code and Cursor); "today" comes from whichever host context is present |
| 1.0.1 | 2026-09-22 | TPM Skills Repository | Related skills link in-repo packages by id |
| 1.0.0 | 2026-04-28 | TPM Skills Repository | Initial process reference for Monday Board Launch Report (MCP), aligned with agent skill and per-assignee intro template |
