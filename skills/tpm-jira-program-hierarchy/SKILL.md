---
name: tpm-jira-program-hierarchy
description: >-
  Jira PMO hierarchy via MCP: TPMO Initiative, Capability/Feature epics, is-made-of links. HTML tree,
  gap audit, create/link after confirm. If no Initiative key given, prompt for keys or all TPMO
  Initiatives (JQL via MCP). Multi-initiative: one collapsible HTML page. Triggers: jira hierarchy,
  TPMO tree, initiative links.
version: 1.0.6
author: TPM Skills Repository
tags: [tpm, jira, atlassian, mcp, hierarchy, tpmo, program-management]
---

> **TPM process reference (full context, prompts, quality bar):**  
> Human-oriented process reference: [`process-reference.md`](process-reference.md)

# JIRA program hierarchy (PMO standard)

You apply the Workiva PMO **three-level link-based Jira model**. **L1 Initiatives** live in **`TPMO`**. **L2 Capabilities** and **L3 Features** hang under them using the issue link type **`is made up of`** (exact inward/outward names are site-specific—load from `references/jira_program_hierarchy_references.md` defaults, then **confirm via MCP data**).

**Primary integration:** Atlassian / Jira MCP. Do **not** guess MCP tool names or parameters.

---

## Prerequisites

1. **Atlassian (Jira) MCP** enabled with credentials that can read (and optionally write) the relevant projects.
2. **Before any MCP call:** Locate and **read the tool descriptor JSON** for each tool you will use (same pattern as Monday MCP skills: discover schemas under the user’s Cursor MCP configuration). Paginate until complete.

---

## Initiative scope (when no key is given)

If the user asks for hierarchy visualization, a gap audit, or TPMO/PMO tree work but **does not** specify an Initiative key (or list of keys):

1. **Do not** invent, assume, or silently pick an Initiative.
2. **Prompt** the user to choose one of:
   - **List:** Provide one or more Initiative keys in **`projects.initiative`** (default **`TPMO`**, e.g. `TPMO-32`, `TPMO-45`).
   - **All Initiatives in TPMO:** Run the same workflow for **every** issue in that project whose Jira type matches **`issue_types.initiative`** (default type name **`Initiative`**).
3. For **All Initiatives**, read the **`jira_search_issues`** tool descriptor (or the site’s equivalent search tool), then run JQL such as **`project = {projects.initiative} AND issuetype = {issue_types.initiative} ORDER BY key ASC`**, quoting the issue type if the name contains spaces. Use **`max_results`** and **`start_at`** to **paginate until no further results**.
4. **Scope hygiene:** After listing keys, state the **count** of Initiatives. If the count is large, warn about traversal/API time and offer to limit to a subset before running Task 1 or 2 for every key.
5. **Outputs (Task 1 — HTML):** If **one** Initiative key → **one** file `/tmp/tpm-jira-hierarchy-{KEY}-{timestamp}.html` (full tree expanded, no initiative-level `<details>` wrapper). If **two or more** keys → **one combined** file `/tmp/tpm-jira-hierarchy-{PROJECT}-ALL-{count}initiatives-{timestamp}.html` (e.g. `tpm-jira-hierarchy-TPMO-ALL-12initiatives-20260422T120000Z.html`) with **all** initiatives on a **single page**: default state **collapsed at Initiative level** (each Initiative in its own `<details>` **without** the `open` attribute), a **toolbar** with **Expand all** and **Collapse all**, plus minimal **inline** `<script>` (no external JS) — see **Task 1 · Multiple Initiatives (combined HTML)**. For Task 2, produce **one audit block (or clearly labeled section) per Initiative**. Summarize all output paths (or report headings) in chat.
6. **`open` (macOS):** For **multi-initiative combined HTML**, opening the **single** file is usually enough. For **per-initiative** files (legacy or user-requested), list paths; `open` as the user prefers.

Then proceed with **Task 1**, **Task 2**, or **Task 3** using the resolved key list.

---

## Task detection

| If the user wants to…                                                                    | Execute                       |
| ---------------------------------------------------------------------------------------- | ----------------------------- |
| See a **clickable tree** of an Initiative and its Capabilities/Features                  | → **Task 1: Hierarchy HTML**  |
| **Audit** structure (wrong project, links, types, orphans, cycles)                       | → **Task 2: Gap audit**       |
| **Create** Capabilities/Features and **link** them under an Initiative (full or partial) | → **Task 3: Build or extend** |

If unclear, ask: **“Do you want an HTML tree, a gap audit report, or to create/link issues (with a dry-run first)?”**

If the user chose a tree or audit but gave **no Initiative key**, apply **Initiative scope (when no key is given)** first.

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
4. **Evidence-based gaps** — Every gap cites keys and observed link types (Task 2). **G-P2-06** (L2 with no linked L3): list every affected Capability and apply **`references/jira_program_hierarchy_references.md` → L2 with no linked L3 — evaluation criteria** so the user can decide expected vs. missing links—do not treat empty L3 alone as P1.
5. **HTML** — Self-contained file under `/tmp/`, browse links for every node, **Workiva theme** from `references/tpm_html_theme.css` inlined in `<style>` (same tokens/header as tpm-skill-dashboard). **Multi-initiative** exports may include a small inline `<script>` for expand/collapse-all only (no third-party CDN). Run **`open <path>`** on macOS when available.

---

## Task 1: Hierarchy HTML

**Trigger:** User wants a hierarchy visualization for one or more Initiatives (after **Initiative scope** is resolved if they gave no key).

**Required inputs:** One or more **validated** Initiative keys; optional Jira **browse base URL** if MCP does not expose it. For **All Initiatives in TPMO**, keys come from JQL pagination per **Initiative scope (when no key is given)**.

**Instructions:**

1. **Load styling:** Read the full contents of `references/tpm_html_theme.css` (in this skill directory). Embed it inside a single `<style>...</style>` in the document head—no external stylesheets (file must stay self-contained in `/tmp`).
2. **Document shell:** Use the same chrome as the skill dashboard: top **`header`** with `div.logo` text `WORKIVA`, an `h1` (single key: `Jira program hierarchy — {KEY}`; **multi:** `Jira program hierarchy — {PROJECT} ({count} Initiatives)`), and `div.meta` with generation time (UTC), project, and (when multi) comma-separated or ranged key summary if helpful. Wrap body content in `main.page-main`. Use `footer` for a one-line generator note (`tpm-jira-program-hierarchy`). Use classes from the theme for trees (`.tree`, `.node-key`, `.node-meta`), level accents (`li.tree-node` + `tree-node--initiative` | `tree-node--capability` | `tree-node--feature`), **multi-initiative** toolbar (`.hierarchy-toolbar`, `.hierarchy-multi-root`, `details.tree-branch.tree-branch--initiative`), banners (`.banner`, `.banner.info`), panels (`.content-panel`), and gap tables (`.gap-table`, `.severity-P1` / `P2` / `P3`) when embedding audit snippets.
3. **Node labels (PMO semantics):** In each node’s `.node-meta` line, show the **PMO level name** explicitly—**Initiative** (L1), **Capability** (L2; even when Jira `issuetype` is Epic), **Feature** (L3; same). Include Jira issue type in the same line, e.g. `Capability · Jira: Epic · DOC · In Progress`, so stakeholders see Capability/Feature naming without losing the real Jira type.
4. **Fetch and validate** each Initiative: project must match `projects.initiative` and type must match `issue_types.initiative` (single key = one pass; **multi** = one pass **per** key before building that key’s subtree).
5. **BFS traverse** using only the configured **`is made up of`** direction; build L1→L2→L3 tree. **Markup by scope:**
   - **Single Initiative:** Root node is `<ul class="tree"><li class="tree-node tree-node--initiative">` … (entire tree as today).
   - **Multiple Initiatives:** Do **not** put all initiatives in one flat `<ul>`. Use **Task 1 · Multiple Initiatives (combined HTML)** instead.
     For L2/L3, wrap each `<li>` in `class="tree-node tree-node--capability"` (depth 2) or `tree-node--feature` (depth 3+). Flag if L1→L3 skips L2 (note in header or `.banner`, do not silently hide).
6. **Structure gaps panel:** If you embed gap summaries in a **multi** export, use a **per-Initiative** subsection (heading or `<details>`) or separate panels — do not imply one table applies to unrelated keys.
7. **Write self-contained HTML** to `/tmp/`: **one key** → `/tmp/tpm-jira-hierarchy-{KEY}-{timestamp}.html`; **two or more keys** → `/tmp/tpm-jira-hierarchy-{PROJECT}-ALL-{count}initiatives-{timestamp}.html` per **Task 1 · Multiple Initiatives (combined HTML)** (unless the user asked for separate files).
8. Run **`open <path>`** on macOS when possible.
9. Return a short summary: counts of initiatives, L2/L3 per initiative (or totals), max depth, and whether any soft anomalies were noted.

### Task 1 · Multiple Initiatives (combined HTML)

When **two or more** validated Initiative keys share one export:

1. **Filename:** `/tmp/tpm-jira-hierarchy-{PROJECT}-ALL-{count}initiatives-{timestamp}.html` where `{PROJECT}` is `projects.initiative` (default **`TPMO`**).
2. **Toolbar** (above the list), using theme buttons (e.g. `class="copy-btn"`):
   - `role="toolbar"` and `aria-label` describing expand/collapse all initiatives.
   - Buttons: **`Expand all`** (`id="hierarchyExpandAll"`) and **`Collapse all`** (`id="hierarchyCollapseAll"`).
   - Short hint (e.g. `.hierarchy-toolbar-hint`): e.g. “Each Initiative is collapsed below. Open a row for Capabilities and Features, or use the buttons.”
3. **Container:** `<div class="hierarchy-multi-root">` wrapping one **`<details class="tree-branch tree-branch--initiative">` per Initiative**, in stable order (e.g. key ascending). **Omit** the `open` attribute so the default view is **collapsed to Initiative rows only**.
4. **`<summary>`:** Put the **Initiative** line only (same link + summary + `.node-meta` as single-export root: Initiative · Jira · project · status). Use `.node-key` / `.node-meta` inside `summary` for styling.
5. **`<div class="tree-branch-body">`** after `</summary>` containing **only** the L2/L3 subtree: `<ul class="tree">` of Capability/Feature `<li>` nodes (same classes as single-export), **not** a second copy of the Initiative row.
6. **Inline script** at end of `<body>` (self-contained, no CDN):

```html
<script>
  (function () {
    var roots = document.querySelectorAll('.hierarchy-multi-root .tree-branch--initiative');
    var ex = document.getElementById('hierarchyExpandAll');
    var cl = document.getElementById('hierarchyCollapseAll');
    if (ex && roots.length)
      ex.addEventListener('click', function () {
        roots.forEach(function (d) {
          d.open = true;
        });
      });
    if (cl && roots.length)
      cl.addEventListener('click', function () {
        roots.forEach(function (d) {
          d.open = false;
        });
      });
  })();
</script>
```

7. Repeat traverse (steps 4–5 in main list) **per Initiative** to populate each `<details>` block.

**Exception:** If the user **explicitly** asks for **separate files per Initiative** instead of one combined page, honor that and emit `/tmp/tpm-jira-hierarchy-{KEY}-{timestamp}.html` per key (single-initiative layout each time).

---

## Task 2: Gap audit

**Trigger:** User wants structural health, not (necessarily) HTML.

**Required inputs:** One or more Initiative keys (same resolution rules as Task 1; apply **Initiative scope** when no key was given).

**Instructions:**

1. Traverse as in Task 1; collect all edges with link type names and issue metadata.
2. Evaluate **every** checklist row in `references/jira_program_hierarchy_references.md` (P1/P2/P3), including **G-P2-06** (L2 with no linked L3): enumerate each such L2 key and include **evaluation criteria** from the reference (expected vs. investigate—human judgment required).
3. Output **Markdown:** executive summary → prioritized findings → **evidence table** (columns per reference; **G-P2-06** rows include a brief **Review** note per reference) → recommended fixes **without** Jira writes unless the user separately requests Task 3.
4. Optionally offer to **embed** a summary table into HTML if the user wants both—generate HTML after audit using the same `/tmp/` naming pattern, **`tpm_html_theme.css`** inlined, and `.gap-table` / severity classes from the reference.

**Multiple Initiatives:** Repeat the traverse and checklist **per Initiative key** when **Initiative scope** returns a list (or all TPMO Initiatives). Keep findings grouped by key.

---

## Task 3: Build or extend hierarchy

**Trigger:** User describes new Capabilities/Features or a pasted table to create under an Initiative.

**Required inputs:** Parent **Initiative key(s)**—if missing, use **Initiative scope** and remind the user that writes apply per parent; they should **list explicit keys** (batch “all Initiatives” is usually inappropriate without confirmation). Natural-language or table of desired L2/L3; **target project(s)** for L2/L3 if not in reference defaults.

**Instructions:**

1. Confirm Initiative exists and passes L1 validation.
2. Produce a **dry-run** Markdown table: operation (create/link), project, issue type, summary, parent key, link direction/type.
3. **Stop** and ask for explicit approval (“approve”, “yes, execute”, etc.).
4. On approval only: execute MCP **create** and **link** operations per descriptors; **never** create a net-new L1 outside `projects.initiative` (default **`TPMO`**).
5. Return **all new issue keys** and run a **mini Task 2** on the touched subgraph (quick P1/P2 pass).

---

## Related Skills

- **`tpm-program-plan`** — upstream mapping of workstreams to Epics
- **`tpm-status-report`** — consumes Initiative/Epic health
- **`tpm-raid-log`** — log structural risks as program issues
- **`tpm-consensus`** — poll multiple analyses before structural commits; see [`../tpm-consensus/SKILL.md`](../tpm-consensus/SKILL.md)
- **`monday-board-launch-report`** — MCP discovery pattern reference
- **`tpm-skill-dashboard`** — shared **`references/tpm_html_theme.css`** (canonical copy under tpm-skill-dashboard). Keep this skill's copy byte-identical with the canonical file and with `skills/tpm-jira-orphan-epics/references/tpm_html_theme.css`.
