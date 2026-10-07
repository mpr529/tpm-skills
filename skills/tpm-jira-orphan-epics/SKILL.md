---
name: tpm-jira-orphan-epics
description: >-
  Finds Jira epics that are NOT in any TPMO hierarchy, bottom-up across whole projects. Walks
  Contents ("partly makes up") links upward; an epic is in a hierarchy only if traversal reaches
  an Initiative-type issue in the TPMO project. Produces a self-contained HTML report (single
  project) or CSV file (multi-project). Triggers: "orphan epics", "epics not in hierarchy",
  "epics without initiative", "unlinked epics audit", "TPMO orphan audit",
  "find epics missing initiative link", "/tpm-jira-orphan-epics". Not for: drawing or auditing
  the tree under a named Initiative, or creating links (use tpm-jira-program-hierarchy).
version: 1.1.1
updated: 2026-10-06
author: TPM Skills Repository
tags: [tpm, jira, atlassian, mcp, hierarchy, tpmo, orphans, audit]
---

> **TPM process reference (full context, prompts, quality bar):**  
> Human-oriented process reference: [`process-reference.md`](process-reference.md)

Styling lives under `references/`:

> [`references/tpm_html_theme.css`](references/tpm_html_theme.css) (Workiva light theme for HTML exports)

# Orphan epics (no TPMO hierarchy)

You find **Epic-type** Jira issues that are **not** in any TPMO hierarchy, i.e. there is **no upward path** via the `Contents` link type (child side: "partly makes up") that eventually reaches an **Initiative**-type issue in the **`TPMO`** project — at any number of intermediate hops.

This skill is the **inverse** of `tpm-jira-program-hierarchy`: that one starts at a TPMO Initiative and walks down; this one starts at an Epic and walks up. Use that skill to draw or audit the tree under a named Initiative, or to create links.

**Primary integration:** Atlassian / Jira MCP. Do **not** guess MCP tool names or parameters — read each tool's schema before any call.

---

## Hierarchy definition (verbatim)

> The tech PMO defines an epic as being **in a hierarchy** if it has an **"is made up of"** or **"partly makes up"** link relationship that eventually traverses to an **initiative type ticket in the TPMO project**. This can be through many levels.

**Example:** `SD-15566` partly makes up `SD-15564` which partly makes up `TPMO-32` which is a TPMO Initiative type ticket. Both `SD-15566` and `SD-15564` are in a hierarchy.

An epic is **orphan** when no upward traversal from it lands on a `TPMO` Initiative.

---

## Prerequisites

1. **Atlassian (Jira) MCP** enabled with read access to the projects to be scanned **and** to `TPMO`.
2. **Before any MCP call:** Read the schema of each tool you'll use from the host's tool list: `jira_search_issues`, `jira_get_issue_links`, `jira_batch_get_issues`, `jira_get_link_types` (Claude Code: `mcp__atlassian__jira_search_issues` and so on; Cursor: the same names on the Atlassian MCP server). Paginate every search until exhausted.
3. **Shared defaults** (project keys, issue types, link-type names) come from the sibling skill's reference file: [`../tpm-jira-program-hierarchy/references/jira_program_hierarchy_references.md`](../tpm-jira-program-hierarchy/references/jira_program_hierarchy_references.md). Treat its **Default configuration** table and **Composition link (Contents)** section as the source of truth; confirm link-type names live via MCP.

---

## Required inputs

1. **Project key(s)** to scan for epics. **Default = the preset list below.** If the user did not specify projects, use the preset; if they named projects inline, use those instead. If they said "add X" or "exclude Y", apply that delta to the preset.
2. _(Optional)_ Status filter. **Default = all statuses**; ask only if the user signals they want to narrow scope (e.g. "open epics", "active epics").
3. _(Optional)_ Maximum traversal depth. **Default = 10**; only raise/lower on explicit request. Use depth as a safety cap, not an expected limit.

Before running the JQL search, **echo the resolved project list and count in chat** so the user can confirm scope (especially valuable since the preset is large).

### Preset project list (default scan scope)

```
A9S, AS, DSC, AGFW, AIEI, AIMO, AIQG, SD, WADMIN, CID, TBR, CARB, STUD, CT,
CSRE, ATTACH, BINDERS, COMM, DELTA, DR, HIST, HOC, LABEL, CAPI, DPLT, LK,
MAGE, DOC, F16, FPLAT, FEA, FW, FED, FEDX, FRESH, CUI, UNI, INTRISK, QAF,
INFENG, INFSYS, GRCIA, AUTO, IA, INTL, ML, MLE, G2PMIG, MOBL, O11Y, GRC,
PLAN, FIND, CHART, IMAGE, PP, STYLES, PROC, PROCSERV, PSRE, API, RISK, DEX,
SRCH, CMF, MEX, SKREAMS, STREAMS, DT, SCM, ESG, SPM, TASKPLAT, AEX, GTW,
TRANS, TRANSTECH, CM, CEREBRAL, XT, FORMSERV, ORCH, CONN, AIE, BITOOL, CUBE
```

Use these exactly as JQL project keys (case-sensitive). **Never include `TPMO`** in the scan list — that is the anchor project, not a project to be audited for orphans.

---

## Algorithm

Copy this checklist and track progress:

```
Orphan-epics audit progress:
- [ ] Step 1: Confirm link-type names and Jira base URL via MCP
- [ ] Step 2: List all Epic-type issues in scoped projects (paginate)
- [ ] Step 3: For each epic, traverse upward; classify in-hierarchy vs orphan
- [ ] Step 4: Decide output mode (single → HTML, multi → CSV)
- [ ] Step 4a or 4b: Write HTML report OR CSV file to /tmp/
- [ ] Step 5: Summarize counts (and open HTML if applicable)
```

### Step 1 — Confirm link-type names

Call `jira_get_link_types` and identify the PMO composition link. Default on the Workiva site: name **`Contents`**, id **`10071`**, inward **"is made up of"**, outward **"partly makes up"**. Record the **exact name, inward, and outward strings** before traversal. If the site returns anything else, use the live values and surface the mismatch in the report meta.

**Resolve `{JIRA_BASE}`:** take the scheme and host from the `self` URL of the first issue returned in Step 2 (for example `https://jira.atl.workiva.net`). If no `self` URL is present, ask the user. Every `{JIRA_BASE}` below must be replaced before any file is written.

### Step 2 — List candidate epics

Use a **single** paginated `jira_search_issues` with `project in (...)` rather than one query per project — the preset list has ~85 projects and per-project queries are wasteful:

```
project in (A9S, AS, DSC, ...) AND issuetype = Epic ORDER BY project ASC, key ASC
```

If the user provided a status filter, append `AND status in (...)`. Fields to request (keep payload minimal): `summary`, `status`, `assignee`, `issuetype`, `project`. Page with `max_results` (use the API max — typically 100) + `start_at` until exhausted.

**Always report total epic count before starting traversal.** If the count is large (>500), warn the user about traversal time and offer to limit scope (subset of projects, status filter, or dry-run on the first N). Wait for confirmation before continuing if the count exceeds ~2,000.

### Step 3 — Upward traversal per epic

For each candidate epic `E`:

1. Initialize `current = E`, `path = [E.key]`, `depth = 0`, `visited = { E.key }`.
2. Fetch `current`'s links via `jira_get_issue_links` — or, for bulk efficiency, request `fields=["issuelinks"]` via `jira_batch_get_issues` for many candidates at once and parse the inline `issuelinks` array.
3. Find the **single** link whose type matches the configured composition link **and** whose direction marks `current` as the **child** (i.e. the link reads "`current` partly makes up `parent`"). For `jira_batch_get_issues`, this means: `link.type.name === "Contents"` AND `link.outwardIssue` is set — `outwardIssue` is the parent. If multiple parent links exist, traverse each branch independently (any branch reaching TPMO Initiative makes the epic **in-hierarchy**).
4. For each candidate parent:
   - If `parent.project = TPMO` **and** `parent.issuetype = Initiative` → mark `E` **in-hierarchy**, stop branch.
   - If `parent.key` already in `visited` → cycle; record as **P1 anomaly** but continue evaluating other branches.
   - If `depth + 1 > max_depth` (default 10) → stop branch, record as **depth-exceeded** (treat as orphan for that branch).
   - Otherwise add to `visited`, recurse with `depth + 1`.
5. If **no** branch reaches a TPMO Initiative → classify `E` as **orphan**. Capture the highest ancestor reached (last issue on the deepest branch) for diagnostics.

**Performance:** Prefer `jira_batch_get_issues` with `fields=["issuelinks"]` over many single `jira_get_issue_links` calls — for a 170-epic project, that cuts ~170 round-trips to 4 batch calls. Cache ancestor metadata across epics — sibling epics often share ancestors (e.g. one intermediate TPMO Epic feeding many children).

### Step 4 — Decide output mode

The audit has **two output modes**, chosen automatically. Multi-project HTML tables with thousands of rows are sluggish (5–20 MB files, slow first paint, laggy scrolling), so the default behavior is:

| Condition                                                   | Default output                                    |
| ----------------------------------------------------------- | ------------------------------------------------- |
| Exactly **1** project in scope                              | **HTML report** (with in-page CSV export buttons) |
| **2 or more** projects in scope                             | **CSV file only** — no HTML                       |
| Single project but **orphan count > 1500**                  | Fall back to **CSV only**; tell the user why      |
| User explicitly says "also generate HTML" or "give me both" | Emit **both** regardless of project count         |

State the chosen mode in chat before writing files so the user can override.

### Step 4a — Single-project HTML mode

Write a self-contained file to `/tmp/tpm-jira-orphan-epics-{PROJECT}-{timestamp}.html`.

**Styling:** Inline the full contents of [`references/tpm_html_theme.css`](references/tpm_html_theme.css) inside a single `<style>` tag. No external CSS or JS CDNs.

**Document shell** (mirror `tpm-jira-program-hierarchy` chrome):

- `<header>` with `div.logo` text `WORKIVA`, `h1` `Orphan epics audit — {PROJECT}`, `div.meta` listing: generation time (UTC), scanned project, status filter, total epics scanned, total orphans, link type used.
- `<main class="page-main">` wraps body content.

**Body sections** (in order):

1. **Summary banner** (`.banner.info`): one sentence — e.g. "Scanned 64 epics in `DOC`. 12 are not in any TPMO hierarchy."
2. **Orphans table** (`.content-panel` containing `.gap-table`): one row per orphan, columns:
   - `Key` — link `href="{JIRA_BASE}/browse/{KEY}"` (`rel="noopener noreferrer"`)
   - `Summary`
   - `Project`
   - `Status`
   - `Assignee`
   - `Highest ancestor reached` — last issue on the deepest upward branch, or `—` if the epic has zero composition links
   - `Reason` — `No upward 'partly makes up' link` | `Ancestor not in TPMO` | `Cycle detected` | `Depth exceeded ({n})`

   Above the table, include an **"Export CSV"** button (`.copy-btn` class is fine for styling) wired to an inline `<script>` at the end of `<body>`. The script must:
   - Read rows directly from the rendered table (so the export always matches what the user sees).
   - Emit CSV with **headers matching the visible column names** plus a **`Jira URL`** column appended (the full `{JIRA_BASE}/browse/{KEY}` URL, since the rendered cell shows only the key).
   - RFC 4180 quoting: wrap any field containing `,`, `"`, newline, or `\r` in double quotes; escape inner `"` as `""`. Replace literal `—` em-dashes with empty strings in the CSV.
   - Prepend a UTF-8 BOM (`\uFEFF`) so Excel opens it cleanly.
   - Trigger a client-side download named `tpm-jira-orphan-epics-{PROJECT}-{timestamp}.csv` via `Blob` + a temporary `<a download>` link; **no external CDN, no server call**.

   Place the script after the table. Keep it small and self-contained. Same pattern applies to the in-hierarchy table if you include one — give that its own button so the user can export either set independently.

3. _(Optional)_ **Anomalies panel** if any cycles or depth-exceeded epics were found — separate `.content-panel` with `.severity-P1` styling for cycles.
4. **Methodology** (`<details>` collapsed by default): list the link-type names used, JQL queries run, total epics scanned, max depth.

**Sort orphans** by key ascending. If zero orphans, omit the table and show a `.banner.info` celebrating the clean state.

### Step 4b — Multi-project CSV mode

Write a single CSV to `/tmp/tpm-jira-orphan-epics-{LABEL}-{timestamp}.csv` where `{LABEL}` is:

- The full preset list → `ALL{count}` (e.g. `ALL85`)
- A user-supplied subset → first 3 project keys hyphen-joined + `-plus{N}` if more (e.g. `SD-DOC-PROC-plus2`)
- Two or three projects → just hyphen-joined (e.g. `SD-DOC`)

**CSV format:**

- **Header row** (exact order, exact names):

  ```
  Key,Summary,Project,Status,Assignee,Highest ancestor reached,Reason,Jira URL
  ```

- **One row per orphan epic.** Sort by `Project` ASC, then `Key` ASC.
- **Encoding:** UTF-8 with BOM (`\uFEFF`) prepended so Excel opens it cleanly.
- **Line endings:** `\r\n` (RFC 4180).
- **Quoting (RFC 4180):** Wrap any field containing `,`, `"`, newline, or `\r` in double quotes; escape inner `"` as `""`. Strip literal `—` em-dashes (leave the field empty instead).
- **`Jira URL` column:** full `{JIRA_BASE}/browse/{KEY}` URL.

**No HTML is emitted in this mode** unless the user explicitly asked for both.

### Step 5 — Summarize in chat

**Always** include a Markdown summary in chat, regardless of mode:

- **File path(s)** written.
- **Output mode chosen** and why (single-project → HTML, multi → CSV, override, or row-count fallback).
- Counts: epics scanned, orphans found, anomalies (cycles / depth-exceeded).
- **Top 5 affected projects** by orphan count, as a small Markdown table (`Project | Orphans | % of project's epics`).
- For HTML mode: run `open <path>` on macOS; if `open` fails (sandbox), tell the user to open manually.
- For CSV mode: suggest opening in Excel / Numbers / Sheets and pivoting on `Project` / `Status` / `Reason`.

---

## Quality rules

1. **Project scope is the preset by default.** Use the preset list above unless the user named projects inline or said "add/exclude X". Never invent projects outside the preset.
2. **Strict Epic filter** — only `issuetype = Epic`. Do not include Story/Task/Bug/etc.
3. **Strict L1 anchor** — an ancestor only counts as a hierarchy anchor if `project = TPMO` **and** `issuetype = Initiative`. A TPMO ticket of a different type does **not** count; keep walking upward through it.
4. **Output mode follows project count** — 1 project → HTML; 2+ projects → CSV only. Single-project runs with >1500 orphans also fall back to CSV. Honor explicit user override ("also generate HTML", "skip the HTML", etc.).
5. **Complete pagination** — if any search or link fetch was truncated, state so in the HTML meta line / CSV chat summary; do not silently underreport orphans.
6. **Read-only** — this skill never creates, updates, or links Jira issues. If the user wants to create missing links, hand off to `tpm-jira-program-hierarchy` Task 3.
7. **Self-contained HTML** — no external CDN; theme CSS inlined; works when opened from `/tmp/` with no network.

---

## Related skills

- **`tpm-jira-program-hierarchy`** — inverse direction: top-down from named Initiatives (HTML tree, gap audit, create/link). This skill is the bottom-up portfolio scan and is read-only. That skill is the source of shared defaults and link-type config. See [`../tpm-jira-program-hierarchy/SKILL.md`](../tpm-jira-program-hierarchy/SKILL.md)
- **`tpm-raid-log`** — log "orphan epic backlog" as a program risk once orphans are quantified.
- **`tpm-status-report`** — surface orphan count as a hygiene metric in weekly reporting.
