# SKILL: Orphan Epics — TPMO Hierarchy Audit

> **Format:** TPM Process Reference (prompt-template / wiki variant)
> For the Claude Code / Cursor / Claude Desktop agent skill version, see `SKILL.md`

**Version:** 1.1.1
**Category:** Discovery & Planning
**PDLC Phases:** Discovery · Planning · Development & Execution
**Skill tier:** Foundational
**AI-boost type:** Structured analysis · Tooling alignment · Delivery governance

---

## Purpose

The PMO operates a **three-level link-based program hierarchy** in Jira: `TPMO` **Initiative** (L1) → **Capability** epic (L2) → **Feature** epic (L3), connected by the **`Contents`** link type (parent "is made up of" child; child "partly makes up" parent). The companion skill **JIRA Program Hierarchy (PMO standard)** walks _down_ from a chosen Initiative. **This skill is the inverse:** start with every Epic-type issue in a configured set of delivery projects and walk _upward_ via the configured composition link. Any epic whose upward walk does **not** reach an Initiative-type issue in the `TPMO` project is an **orphan**.

Orphan epics undermine portfolio reporting. They are work the PMO cannot roll up to an Initiative, which means executive status, RAG health, and Initiative-level burn are all under-counted. This skill surfaces them in a triage-friendly artifact so TPMs can decide which orphans need linking, which are intentional out-of-Initiative work, and which are legacy noise.

The deliverable is either a single-project **HTML report** (with in-page CSV export) or a multi-project **CSV file** — never a multi-project HTML, because thousands of rows in a single HTML table become sluggish to open and scroll.

---

## When to use this skill

- **Before quarterly planning** — confirm that every actively delivered epic rolls up to a 2026 Initiative; flag the ones that don't.
- **After Initiative creation** — when a TPM stands up a new Initiative, run the audit on the relevant team projects to identify in-flight epics that should be linked under it.
- **During PMO hygiene sprints** — periodic sweep to keep the hierarchy clean; pairs naturally with `tpm-jira-program-hierarchy` Task 2 (gap audit) for a two-sided view.
- **During steerco / portfolio reviews** — to back the "X% of active epics roll up to an Initiative" hygiene metric on the status report.
- **When status-report rollups feel undercount** — orphan rate is the first thing to check.

---

## Definitions

| Term                     | Definition                                                                                                                                                                                                                                            |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Epic**                 | Jira issue with `issuetype.name == "Epic"`. Strict filter — this skill never considers Story / Task / Bug / Initiative as candidates.                                                                                                                 |
| **In hierarchy**         | An epic has at least one upward path via the `Contents` link type (child side: _partly makes up_) that terminates at an issue in `project = TPMO` AND `issuetype = Initiative`.                                                                       |
| **Orphan**               | An Epic that is **not** in hierarchy by the definition above. The chain may be missing entirely, dead-end on an Epic in a non-TPMO project, dead-end on a TPMO Epic that has no further upward link, or fail with a cycle / depth-exceeded condition. |
| **Anchor**               | The TPMO Initiative that terminates the upward walk for an in-hierarchy epic.                                                                                                                                                                         |
| **Intermediate**         | A non-Initiative issue (often a TPMO Epic acting as a Capability) on the path between a delivery-team Epic and the anchor Initiative. The walker passes _through_ intermediates; they do not anchor on their own.                                     |
| **`Contents` link type** | The Workiva Jira site's name (id `10071`) for the PMO composition link. Outward: _partly makes up_. Inward: _is made up of_. On a child epic, the parent is the `outwardIssue`. Confirm live via `jira_get_link_types` before traversal.              |

---

## Hierarchy definition (verbatim)

> The tech PMO defines an epic as being **in a hierarchy** if it has an **"is made up of"** or **"partly makes up"** link relationship that eventually traverses to an **initiative type ticket in the TPMO project**. This can be through many levels.

**Example:** `SD-15566` partly makes up `SD-15564` which partly makes up `TPMO-32` which is a TPMO Initiative type ticket. Both `SD-15566` and `SD-15564` are in a hierarchy.

---

## Schema

### Input

| Field           | Type                      | Default                                                                                           | Notes                                                                                                                                                           |
| --------------- | ------------------------- | ------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `projects`      | list of Jira project keys | **Preset list of ~85 delivery-team projects** (see agent-skill `SKILL.md` for the canonical list) | User may name projects inline (overrides preset) or apply add/exclude deltas (e.g. _"the preset minus TBR and HIST"_). `TPMO` itself is never in the scan list. |
| `status_filter` | list of Jira status names | none (all statuses)                                                                               | Narrow only on explicit request — _"open epics"_, _"active epics"_, etc.                                                                                        |
| `max_depth`     | integer                   | 10                                                                                                | Safety cap; observed real-world chains are typically depth 2–3.                                                                                                 |
| `force_html`    | boolean                   | false                                                                                             | If true, also emit HTML for multi-project runs (otherwise CSV only).                                                                                            |

### Per-epic classification fields

For every Epic-type issue in scope, the audit records:

| Field                      | Type                       | Notes                                                                                                                          |
| -------------------------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `key`                      | string                     | e.g. `SD-15566`                                                                                                                |
| `summary`                  | string                     | Jira summary                                                                                                                   |
| `project`                  | string                     | Jira project key                                                                                                               |
| `status`                   | string                     | Jira status name                                                                                                               |
| `assignee`                 | string \| null             | Display name; `null` if unassigned                                                                                             |
| `classification`           | `orphan` \| `in_hierarchy` | binary outcome                                                                                                                 |
| `highest_ancestor_reached` | string \| null             | Last issue on the deepest upward branch; `null` for epics with zero composition links                                          |
| `anchor_initiative`        | string \| null             | TPMO Initiative key (in-hierarchy only)                                                                                        |
| `reason`                   | enum                       | One of: `No upward 'partly makes up' link` \| `Ancestor not in TPMO` \| `Cycle detected` \| `Depth exceeded (n)` (orphan only) |

### Output

| Mode           | Filename pattern                                        | Format                                                                                                                                                 |
| -------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Single project | `/tmp/tpm-jira-orphan-epics-{PROJECT}-{timestamp}.html` | Self-contained HTML, inlined Workiva theme CSS, in-page `Export CSV` buttons.                                                                          |
| Multi-project  | `/tmp/tpm-jira-orphan-epics-{LABEL}-{timestamp}.csv`    | UTF-8 with BOM, `\r\n` line endings, RFC-4180 quoting, columns: `Key, Summary, Project, Status, Assignee, Highest ancestor reached, Reason, Jira URL`. |

`{LABEL}` is:

- `ALL{count}` when running the full preset (e.g. `ALL85`)
- `KEY1-KEY2-KEY3` when 2–3 projects are scoped
- `KEY1-KEY2-KEY3-plus{N}` when more than 3 are scoped (first three + count)

---

## Quality standards

An engagement meets the bar when:

- **MCP tool schemas were read** before tool calls (`jira_search_issues`, `jira_get_issue_links`, `jira_batch_get_issues`, `jira_get_link_types`). No guessed parameter names.
- **Link-type names confirmed live.** The skill called `jira_get_link_types` once and recorded the exact inward / outward strings before traversal began. If the site uses a non-default name, that is surfaced in the report meta.
- **Strict Epic filter applied.** JQL contained `issuetype = Epic` — Stories, Tasks, Bugs, sub-tasks, Initiatives are excluded.
- **Strict L1 anchor applied.** An ancestor counts only when `project = TPMO` AND `issuetype = Initiative`. TPMO Epics (common Capability-style intermediaries) do not anchor on their own — the walker passes through them.
- **Complete pagination.** Every `jira_search_issues` and link fetch was paginated to exhaustion; if any was truncated, the report meta says so explicitly.
- **Output mode follows project count.** 1 project → HTML; 2+ projects → CSV. User overrides honored.
- **Anchor traceability.** For every in-hierarchy epic, the report names the TPMO Initiative anchor. Spot-check: pick five epics in the in-hierarchy list and walk the JIRA UI to confirm the chain matches.
- **CSV opens cleanly in Excel.** BOM present, em-dashes not leaking into the CSV, no malformed quoting on summary fields containing commas.
- **Chat summary always emitted.** Path(s), counts, top 5 affected projects, anomalies — regardless of mode.
- **Read-only.** No Jira writes. If the user wants to fix orphans by creating links, hand off to `tpm-jira-program-hierarchy` Task 3.

---

## AI usage guide

### 1. Run the full preset audit

**When:** Periodic PMO hygiene sweep; you want every active orphan across all delivery-team projects in one CSV.

**Prompt template:**

```
Using the Orphan Epics — TPMO Hierarchy Audit skill via Atlassian MCP:

Projects: use the preset list
Status filter: [all statuses | open only | other]
Output: CSV (default for multi-project)

1. Confirm the live Contents link-type names via `jira_get_link_types`, and
   resolve the Jira base URL from a fetched issue's `self` URL.
2. Run `jira_search_issues` with `project in (...) AND issuetype = Epic` for the
   entire preset; paginate fully.
3. Report the total epic count in chat before traversal; pause if >2,000 for my
   confirmation.
4. Walk each epic upward using `jira_batch_get_issues` with
   `fields=["issuelinks"]` for efficient bulk fetch. Cache ancestors across siblings.
5. Classify each epic as in-hierarchy or orphan per the strict TPMO Initiative
   anchor rule.
6. Emit a single CSV to /tmp/tpm-jira-orphan-epics-ALL{count}-{timestamp}.csv with
   columns: Key, Summary, Project, Status, Assignee, Highest ancestor reached,
   Reason, Jira URL.
7. Chat summary: file path, total scanned, total orphans, top 5 affected projects
   by orphan count, anomalies (cycles / depth-exceeded).
```

### 2. Single-project deep dive (HTML)

**When:** A program owner wants a visual report for one delivery project — typically before a 1:1 with that team's TPM or to confirm linkage before a milestone.

**Prompt template:**

```
Using the Orphan Epics — TPMO Hierarchy Audit skill via Atlassian MCP:

Project: [SD | DOC | PROC | ...]
Status filter: [all | open only]
Output: HTML (default for single project)

1. Confirm link-type names via `jira_get_link_types`.
2. JQL: project = {KEY} AND issuetype = Epic ORDER BY key ASC; paginate fully.
3. Walk each epic upward. Use `jira_batch_get_issues` with `fields=["issuelinks"]`
   for bulk; cache ancestors across siblings.
4. Render /tmp/tpm-jira-orphan-epics-{KEY}-{timestamp}.html with the Workiva
   theme inlined, two tables (Orphans + In-hierarchy), Export CSV buttons on
   each, and a collapsed Methodology details block.
5. `open` the file on macOS when possible.
6. Chat summary: file path, total scanned, total orphans, in-hierarchy anchor
   distribution, top-of-mind notable orphans (active epics with no upward link).
```

### 3. Targeted subset audit

**When:** A pillar lead wants orphan counts across their owned projects only — e.g. the Documents pillar runs across DOC, F16, FPLAT, FED, FEDX.

**Prompt template:**

```
Using the Orphan Epics — TPMO Hierarchy Audit skill via Atlassian MCP:

Projects: [list specific keys]
Status filter: [all | open only]
Output: CSV (default for multi-project) unless I ask for HTML too.

Same workflow as the full-preset run but with the named subset.

Chat summary should additionally call out the *open / in-progress* orphans
specifically — those are the actionable subset most worth linking under an
Initiative.
```

### 4. Trend / before-after comparison

**When:** Running the same audit twice — before and after a PMO linkage sprint — to quantify hygiene improvement.

**Prompt template:**

```
You are a technical program manager comparing two orphan-epic audit outputs.

Audit A (before): [paste CSV or summary]
Audit B (after):  [paste CSV or summary]

Produce a Markdown table:
- Total orphans before / after / delta
- By project (top 10 projects by absolute reduction)
- By status (specifically: open / in-progress orphans before vs after, since
  closed orphans linking up is less interesting)
- Newly created orphans (epics in B but not A)
- Resolved orphans (epics in A but classified in-hierarchy in B)

Output a 3–5 bullet executive summary at the top.
```

### 5. Hand-off to Initiative linking

**When:** A specific list of orphan epics has been triaged and the TPM wants them linked under a named Initiative.

**Prompt template:**

```
The following orphan epics from the audit need to be linked under the named
TPMO Initiative.

Initiative: [TPMO-XXX]
Orphan epics to link: [list of keys, optionally grouped by intermediate Capability]

Switch to the `tpm-jira-program-hierarchy` skill, Task 3 (Build or extend hierarchy):

1. Produce a dry-run Markdown table: create-or-link operations, target projects,
   link type, direction.
2. Stop for my explicit "approve" before any MCP write.
3. After approval, create the links via MCP. Return the list of new link IDs.
4. Re-run a quick orphan-epics classify on just the touched epics to confirm
   they now resolve as in-hierarchy.
```

---

## Common failure modes

| Failure mode                                      | Signs                                                                                                                                  | Corrective action                                                                                                                                                                            |
| ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Wrong link type name**                          | Walker finds zero parents on a project you know is well-linked; or walker follows the wrong direction and explodes downward            | Re-call `jira_get_link_types` and re-confirm the **inward / outward** description strings for the `Contents` (or site-equivalent) link. Update the agent's recorded names before re-running. |
| **TPMO Epic mistaken for an anchor**              | Epic count flagged as in-hierarchy is suspiciously high; spot-check shows chains terminating at a TPMO _Epic_ instead of an Initiative | The strict L1 anchor rule was not applied. A parent counts only when `project=TPMO` AND `issuetype=Initiative`. The walker must pass _through_ TPMO Epics, not terminate on them.            |
| **Single-project HTML for thousands of rows**     | Browser locks up on file open; file size > 5 MB                                                                                        | Output-mode logic was bypassed. Either honor the 1500-orphan fallback to CSV, or split the run into smaller scopes.                                                                          |
| **CSV opens with broken cells in Excel**          | Cells shift right; a summary containing a comma breaks the row                                                                         | RFC-4180 quoting was wrong. Wrap any field containing `,`, `"`, newline, or `\r` in double quotes; escape inner `"` as `""`. Test with one known-bad summary.                                |
| **Inflated orphan count from non-Contents links** | Epics that visually look linked in Jira still classify as orphan                                                                       | The walker counted non-`Contents` link types as upward edges (e.g. `Related`, `Incorporates`, `Depends`). Only `Contents` (or site-equivalent) outward links represent the parent direction. |
| **Pagination cut off**                            | Orphan count is suspiciously round (50, 100); same project under-counts compared to a manual JQL search in Jira                        | A search or link fetch hit its `max_results` and was not paginated to exhaustion. Add the `start_at` loop until result set is empty; state any truncation explicitly in the report meta.     |
| **Cached stale ancestor metadata**                | A run shortly after a PMO linking sprint still reports the same orphan rate                                                            | Ancestor metadata was cached across runs in error. The cache lives only within a single audit run; never persist across runs without a freshness check.                                      |

---

## Related skills

- `SKILL: JIRA Program Hierarchy (PMO standard)` — top-down counterpart. It starts at named Initiatives (tree, gap audit, create/link); this skill scans whole projects bottom-up and is read-only. Source of the link-type defaults and the Task 3 build/extend workflow this skill hands orphan-linking work off to. See `../tpm-jira-program-hierarchy/process-reference.md` / `../tpm-jira-program-hierarchy/SKILL.md`.
- `SKILL: Status Reporting & Program Health` — orphan rate is a useful PMO hygiene metric; pipe the count into weekly executive summaries.
- `SKILL: RAID Log Management` — if the orphan backlog crosses a PMO-defined threshold, log it as a program-level risk (R), not a per-epic issue.
- `SKILL: Build a Program Plan` — upstream cause of orphan rate; weak Initiative → Epic mapping at program-plan time produces orphans downstream.
- The HTML theme `references/tpm_html_theme.css` is a byte-identical copy of the one in `tpm-jira-program-hierarchy` (`scripts/test_skill_packages.py` checks this).

---

## Changelog

| Version | Date       | Author                | Changes                                                                                                                                                                                                                                                      |
| ------- | ---------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1.1.1   | 2026-10-06 | TPM Skills Repository | Description rewritten in third person so it reads correctly where hosts list skills.                                                                                                                                                                         |
| 1.1.0   | 2026-09-29 | TPM Skills Repository | Link-type names corrected: `Contents` inward "is made up of", outward "partly makes up" (the wrong alias is removed). Orphan reason reads `No upward 'partly makes up' link`. Jira base URL resolved before any file is written. Host-neutral MCP tool names |
| 1.0.0   | 2026-05-15 | Ryan King             | Initial release: strict TPMO Initiative anchor, preset 85-project scan list, dual output mode (single-project HTML with CSV export buttons, multi-project CSV-only), bulk-link fetch via `jira_batch_get_issues`.                                            |
