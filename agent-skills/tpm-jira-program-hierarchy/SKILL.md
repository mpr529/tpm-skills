---
name: tpm-jira-program-hierarchy
description: >-
  Jira PMO hierarchy via MCP: TPMO Initiative, Capability/Feature epics, is-made-of links. HTML tree,
  gap audit, create/link after confirm. Triggers: jira hierarchy, TPMO tree, initiative links.
version: 1.0.2
author: TPM Skills Repository
tags: [tpm, jira, atlassian, mcp, hierarchy, tpmo, program-management]
---

> **TPM process reference (full context, prompts, quality bar):**  
> [`process-reference/jira_program_hierarchy_process.md`](../../process-reference/jira_program_hierarchy_process.md) in the **tpm-skills** repository.

# JIRA program hierarchy (PMO standard)

You apply the Workiva PMO **three-level link-based Jira model**. **L1 Initiatives** live in **`TPMO`**. **L2 Capabilities** and **L3 Features** hang under them using the issue link type **`is made up of`** (exact inward/outward names are site-specific—load from `references/jira_program_hierarchy_references.md` defaults, then **confirm via MCP data**).

**Primary integration:** Atlassian / Jira MCP. Do **not** guess MCP tool names or parameters.

---

## Prerequisites

1. **Atlassian (Jira) MCP** enabled with credentials that can read (and optionally write) the relevant projects.
2. **Before any MCP call:** Locate and **read the tool descriptor JSON** for each tool you will use (same pattern as Monday MCP skills: discover schemas under the user’s Cursor MCP configuration). Paginate until complete.

---

## Task detection

| If the user wants to… | Execute |
|---|---|
| See a **clickable tree** of an Initiative and its Capabilities/Features | → **Task 1: Hierarchy HTML** |
| **Audit** structure (wrong project, links, types, orphans, cycles) | → **Task 2: Gap audit** |
| **Create** Capabilities/Features and **link** them under an Initiative (full or partial) | → **Task 3: Build or extend** |

If unclear, ask: **“Do you want an HTML tree, a gap audit report, or to create/link issues (with a dry-run first)?”**

---

## Reference material

Full checklist IDs, traversal steps, default `TPMO` config keys, severity rubric, and write checklist:

> `references/jira_program_hierarchy_references.md`

---

## Key definitions

- **L1** — Initiative in **`TPMO`** (`projects.initiative`).
- **L2 / L3** — Capability and Feature semantics; typically **Epic** types; may live in **other** projects.
- **`is made up of`** — Configured link type for L1→L2 and L2→L3; direction must match your Jira site.

---

## Quality rules

1. **Validate L1** — Project must be `projects.initiative` (default **`TPMO`**) and type must match `issue_types.initiative` before calling the tree healthy.
2. **No write without confirm** — Task 3 always **dry-runs** operations; execute MCP creates/links only after explicit user approval.
3. **Complete reads** — Page through all link/issue results; if truncated, say so in the output.
4. **Evidence-based gaps** — Every gap cites keys and observed link types (Task 2).
5. **HTML** — Self-contained file under `/tmp/`, browse links for every node, **Workiva theme** from `references/tpm_html_theme.css` inlined in `<style>` (same tokens/header as tpm-skill-dashboard), then `open` on macOS when available.

---

## Task 1: Hierarchy HTML

**Trigger:** User supplies an Initiative key (e.g. `TPMO-123`) and wants visualization.

**Required inputs:** Initiative key; optional Jira **browse base URL** if MCP does not expose it.

**Instructions:**

1. **Load styling:** Read the full contents of `references/tpm_html_theme.css` (in this skill directory). Embed it inside a single `<style>...</style>` in the document head—no external stylesheets (file must stay self-contained in `/tmp`).
2. **Document shell:** Use the same chrome as the skill dashboard: top **`header`** with `div.logo` text `WORKIVA`, an `h1` (e.g. `Jira program hierarchy — {KEY}`), and `div.meta` with generation time (UTC) and initiative project. Wrap body content in `main.page-main`. Use `footer` for a one-line generator note (`tpm-jira-program-hierarchy`). Use classes from the theme for trees (`.tree`, `.node-key`, `.node-meta`), level accents (`li.tree-node` + `tree-node--initiative` | `tree-node--capability` | `tree-node--feature`), banners (`.banner`, `.banner.info`), panels (`.content-panel`), and gap tables (`.gap-table`, `.severity-P1` / `P2` / `P3`) when embedding audit snippets.
3. **Node labels (PMO semantics):** In each node’s `.node-meta` line, show the **PMO level name** explicitly—**Initiative** (L1), **Capability** (L2; even when Jira `issuetype` is Epic), **Feature** (L3; same). Include Jira issue type in the same line, e.g. `Capability · Jira: Epic · DOC · In Progress`, so stakeholders see Capability/Feature naming without losing the real Jira type.
4. **Fetch the Initiative** and **validate** project and issue type against reference defaults.
5. **BFS traverse** using only the configured **`is made up of`** direction; build L1→L2→L3 tree. Wrap each `<li>` in `class="tree-node tree-node--initiative"` (root only), `tree-node--capability` (depth 2), or `tree-node--feature` (depth 3+). Omit `tree-node--feature` only if you intentionally render flat L2—but default is all three levels styled when depth allows. Flag if L1→L3 skips L2 (note in header or `.banner`, do not silently hide).
6. **Structure gaps panel:** If you embed a gap summary, title it **`Structure gaps — {KEY}`** and open with one sentence stating that **findings apply only to that Initiative** (key + short title) and its linked subgraph shown in the export—not a portfolio-wide audit unless the user asked for one. Do **not** use vague “sample” framing.
7. Write **self-contained HTML** to `/tmp/tpm-jira-hierarchy-{KEY}-{timestamp}.html` (use ISO-like timestamp).
8. Run **`open <path>`** on macOS when possible.
9. Return a short summary: counts of L2/L3, max depth, and whether any soft anomalies were noted.

---

## Task 2: Gap audit

**Trigger:** User wants structural health, not (necessarily) HTML.

**Required inputs:** Initiative key.

**Instructions:**

1. Traverse as in Task 1; collect all edges with link type names and issue metadata.
2. Evaluate **every** checklist row in `references/jira_program_hierarchy_references.md` (P1/P2/P3).
3. Output **Markdown:** executive summary → prioritized findings → **evidence table** (columns per reference) → recommended fixes **without** Jira writes unless the user separately requests Task 3.
4. Optionally offer to **embed** a summary table into HTML if the user wants both—generate HTML after audit using the same `/tmp/` naming pattern, **`tpm_html_theme.css`** inlined, and `.gap-table` / severity classes from the reference.

---

## Task 3: Build or extend hierarchy

**Trigger:** User describes new Capabilities/Features or a pasted table to create under an Initiative.

**Required inputs:** Parent **Initiative key**; natural-language or table of desired L2/L3; **target project(s)** for L2/L3 if not in reference defaults.

**Instructions:**

1. Confirm Initiative exists and passes L1 validation.
2. Produce a **dry-run** Markdown table: operation (create/link), project, issue type, summary, parent key, link direction/type.
3. **Stop** and ask for explicit approval (“approve”, “yes, execute”, etc.).
4. On approval only: execute MCP **create** and **link** operations per descriptors; **never** create a net-new L1 outside `projects.initiative` (default **`TPMO`**).
5. Return **all new issue keys** and run a **mini Task 2** on the touched subgraph (quick P1/P2 pass).

---

## Related skills

- **`tpm-program-plan`** — upstream mapping of workstreams to Epics
- **`tpm-status-report`** — consumes Initiative/Epic health
- **`tpm-raid-log`** — log structural risks as program issues
- **`monday-board-launch-report`** — MCP discovery pattern reference
- **`tpm-skill-dashboard`** — shared **`references/tpm_html_theme.css`** (canonical copy under tpm-skill-dashboard); keep duplicates in sync
