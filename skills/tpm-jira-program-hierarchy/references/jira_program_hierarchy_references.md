# JIRA program hierarchy — reference material

Supporting detail for [`../SKILL.md`](../SKILL.md). Load when running gap audits, parsing link types, or planning create/link operations.

---

## Default configuration (Workiva PMO)

Values are **defaults**; your site may rename issue types or link labels. Confirm in Jira **Issue linking** admin before first use.

| Key                       | Default      | Notes                                                                                                       |
| ------------------------- | ------------ | ----------------------------------------------------------------------------------------------------------- |
| `projects.initiative`     | `TPMO`       | **All L1 Initiatives** expected here                                                                        |
| `issue_types.initiative`  | `Initiative` | Adjust if custom type name                                                                                  |
| `issue_types.capability`  | `Epic`       | L2 semantic: Capability                                                                                     |
| `issue_types.feature`     | `Epic`       | L3 semantic: Feature                                                                                        |
| `link_type_is_made_up_of` | _(discover)_ | Record **outward** and **inward** names from Jira; many sites use "is made up of" / "is part of" or similar |

**L2/L3 project targets:** Often a **delivery team project**—set `projects.default_l2` and `projects.default_l3` when your PMO standardizes them; otherwise take **explicit project key** from the user for every create operation.

---

## Listing L1 Initiatives when the user gives no key

When the agent must discover scope:

1. **Prompt** the user: either supply keys in **`projects.initiative`** (default **`TPMO`**) or confirm **all** Initiative-type issues in that project.
2. **MCP:** Read the **`jira_search_issues`** descriptor; run JQL **`project = {projects.initiative} AND issuetype = {issue_types.initiative} ORDER BY key ASC`**, quoting **`issuetype`** if the name contains spaces (see `jira_get_jql_help` if needed).
3. **Pagination:** Use `max_results` (up to API limit) and advance **`start_at`** until the result set is exhausted. Report the **total count** before running heavy traversals.
4. Pass the resulting keys into the traversal algorithm (repeat per key for Task 1 / Task 2). For **Task 1** with **two or more** keys, default to **one combined HTML** (collapsed Initiative `<details>`, expand/collapse-all toolbar) unless the user requests **separate files per Initiative**.

---

## Traversal algorithm

1. **Input:** One or more Initiative keys `K0`…`Kn` (user-supplied or from **Listing L1 Initiatives**). For each `K0`, fetch issue; confirm `fields.project.key == projects.initiative` and issue type matches `issue_types.initiative`.
2. **Queue:** BFS starting at `K0`, level tag `L1`.
3. For each issue, fetch **issue links** via MCP (paginate as required).
4. For each link where the type matches `**is made up of`** in the **correct direction** (child is "part of" parent—map using your site's outward/inward names):

- If current is **L1**, linked child should be treated as **L2 candidate**.
- If current is **L2**, linked child should be treated as **L3 candidate**.

5. **Reject** edges that would jump **L1→L3** without an L2 (flag as gap: _orphan feature under initiative_).
6. **Visited set:** Track by issue id/key; **cycle** detection → P1 gap.
7. **Stop:** No new keys queued.

Optional: annotate each node with **summary**, **status**, **assignee**, **project key**, **issue type name**.

---

## Gap analysis checklist

Assign **severity** using the rubric below. Every finding must cite **at least one issue key** or **link observation**.

### P1 — structure broken or PMO violation

| ID      | Check              | Condition                                                   |
| ------- | ------------------ | ----------------------------------------------------------- |
| G-P1-01 | Initiative project | Root key not in `projects.initiative`                       |
| G-P1-02 | Initiative type    | Root issue type ≠ `issue_types.initiative`                  |
| G-P1-03 | Cycle              | Any key appears twice in traversal path                     |
| G-P1-04 | Wrong link type    | L1→L2 or L2→L3 edge uses unexpected link type               |
| G-P1-05 | L3 under L1        | Feature linked directly to Initiative (skipping Capability) |

### P2 — likely causes confusion or reporting drift

| ID      | Check                | Condition                                                                                                                                                                                                                                                                        |
| ------- | -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| G-P2-01 | Zero L2              | Initiative has no outgoing `is made up of` to valid L2 types                                                                                                                                                                                                                     |
| G-P2-02 | Orphan L2            | L2 has no parent link back to Initiative                                                                                                                                                                                                                                         |
| G-P2-03 | Type mismatch        | Child level expected type ≠ actual `issuetype.name`                                                                                                                                                                                                                              |
| G-P2-04 | Duplicate semantics  | Same summary on multiple L2 or L3 under one parent                                                                                                                                                                                                                               |
| G-P2-05 | Multi-parent (L3)    | L3 linked as child to **more than one** L2 for same hierarchy                                                                                                                                                                                                                    |
| G-P2-06 | L2 with no linked L3 | A **Capability** (L2) has **zero** children via the configured L2→L3 link (`is made up of` / site equivalent). **Not** a P1 by itself—see **L2 with no linked L3 — evaluation criteria** below; list **every** affected L2 key so the user can judge expected vs. missing links. |

### P3 — hygiene / scale warnings

| ID      | Check                  | Condition                                                                           |
| ------- | ---------------------- | ----------------------------------------------------------------------------------- |
| G-P3-01 | Fan-out L2             | Count of L2 exceeds `max_recommended_l2` (default 15 if unset—tune per PMO)         |
| G-P3-02 | Fan-out L3             | Any L3 count per L2 exceeds `max_recommended_l3_per_l2` (default 25)                |
| G-P3-03 | Stale / unclear status | Initiative or Capability `Done` but open children (policy-dependent—flag for human) |

**Evidence table columns:** `Key | Observed level | issuetype | project | parent key | link type | Finding ID`

For **G-P2-06**, add a short **Review** cell or bullet per L2 key: cite **which criteria** below lean _expected_ vs _unexpected_ (do not substitute the TPM's judgment—surface evidence only).

---

### L2 with no linked L3 — evaluation criteria

When **G-P2-06** applies, the hierarchy is **thin at L3** for that Capability. The agent **must** flag each such L2 and frame the finding for **human evaluation**: PMO does not universally treat this as a defect.

**Often consistent with "expected" (no corrective action yet):**

- Initiative or Capability is **new**; planning or epic-cutting is still in flight.
- Capability is an **intentional umbrella** or early placeholder; **Feature epics are not cut** or not yet linked under PMO rules.
- Organization policy allows **delivery only under L2** for a phase (L3 optional until a named gate).
- Capability and Initiative remain in **early lifecycle** statuses (e.g. Open / To Do / early In Progress) with no steerco expectation of Feature roll-up yet.

**Often consistent with "unexpected" or worth investigating (possible missing or wrong links):**

- **Peer L2** siblings under the same Initiative **do** have L3 linked; this Capability is an **outlier** without a documented reason.
- Capability (or children visible elsewhere in Jira) is **actively executing** while **no L3** exists under the PMO link—work may sit on stories/other epics **not** linked as Features.
- **Reporting, steerco, or stage gates** assume Feature-level breakdown for this program; empty L3 **contradicts** that expectation.
- Capability is **Done** or **late In Progress** with **no L3** and no written exception—may indicate **links were never created** or work was tracked outside the hierarchy.

**Audit output:** Group **G-P2-06** rows together; include Initiative key, each L2 key, summary, status, project, and **one line** of observational context (e.g. sibling L3 counts, status mismatch) to support the TPM's _expected vs. gap_ decision. Do **not** auto-escalate to P1 solely for empty L3.

---

## MCP operational rules

1. **Before any call:** List and read the relevant **Atlassian MCP** tool JSON descriptors (search workspace `.cursor` / MCP config paths as used for other Workiva MCP servers).
2. **Reads:** Prefer minimal payloads first (metadata + links), expand only when building HTML.
3. **Writes:** Always **dry-run** in Markdown **before** `createIssue` / link APIs; mirror field names from descriptors exactly.
4. **Errors:** Surface HTTP / permission errors verbatim; suggest project admin or scheme check.

---

## HTML output conventions

- **Workiva theme:** Inline the full contents of `tpm_html_theme.css` from this skill's `references/` folder (duplicate of the canonical file at `../../tpm-skill-dashboard/references/tpm_html_theme.css`; a third duplicate lives at `../../tpm-jira-orphan-epics/references/tpm_html_theme.css`—**keep all three copies identical** when editing tokens or layout). No external CSS URLs.
- **Shell:** Match **tpm-skill-dashboard** chrome: `header` with `.logo` (**WORKIVA**), `h1`, `div.meta`; body in `main.page-main`; `footer` with generator id.
- **Tree — single Initiative:** Use `.tree`, `.node-key`, `.node-meta`. Each row is `<li class="tree-node tree-node--initiative|capability|feature">` by depth (L1 / L2 / L3). The theme applies a **colored left bar + light tint**: **Initiative** = purple, **Capability** = green, **Feature** = blue.
- **Tree — multiple Initiatives (one HTML page):** Wrap the page in a **toolbar** (`.hierarchy-toolbar`: **Expand all** / **Collapse all**, `role="toolbar"`) and **`<div class="hierarchy-multi-root">`**. Each Initiative is **`<details class="tree-branch tree-branch--initiative">`** with **no** `open` attribute (initial view = Initiative rows only). `<summary>` holds the Initiative link + `.node-meta`; **`<div class="tree-branch-body">`** contains `<ul class="tree">` for L2/L3 only. End `<body>` with the **inline script** from **`SKILL.md` → Task 1 · Multiple Initiatives** (toggles all `.tree-branch--initiative` `open`). No external JS CDN.
- **PMO labels in `.node-meta`:** Show **Initiative** (L1), **Capability** (L2), **Feature** (L3) explicitly, plus Jira type, project, status — e.g. `Capability · Jira: Epic · DOC · In Progress`.
- **Gaps / audit embed:** Use `.banner`, `.content-panel`, `.gap-table`, `.severity-P1` | `.severity-P2` | `.severity-P3` as appropriate. Panel title: `Structure gaps — {INITIATIVE_KEY}`; lead text must state findings apply **only** to that Initiative and this export's linked subgraph (not portfolio-wide unless requested). For **G-P2-06**, group rows and include a **Review** hint (expected vs. investigate) per _L2 with no linked L3 — evaluation criteria_.
- **Not a gap (HTML):** PMO labels **Capability** / **Feature** in the tree while Jira `issuetype.name` is **Epic** is intentional—do not add a table row that only restates that contrast.
- **Links:** `href="{JIRA_BASE}/browse/{KEY}"` with `rel="noopener noreferrer"`.
- **Meta line:** Initiative key, generation time (UTC), `projects.initiative`, disclaimer: "Generated from live Jira; verify before executive use."

---

## Write operation checklist (post-approval only)

- New **L1** (if ever created via skill) → project `**projects.initiative` only**
- L2/L3 → project from user or `default_l2` / `default_l3`
- Issue types match `issue_types.capability` / `issue_types.feature`
- **Link** created with correct inward/outward for `**is made up of`**
- User received back **all new keys** in chat

---

## Common failure modes (extended)

| Failure mode           | Signs                                      | Corrective action                                |
| ---------------------- | ------------------------------------------ | ------------------------------------------------ |
| Link synonym mismatch  | Tools show type name with different casing | Update reference table; re-audit                 |
| Child in wrong project | Allowed by PMO but surprises users         | P2 gap; document in program plan §9              |
| MCP rate limits        | Partial tree                               | Retry with backoff; state partial export clearly |

---

## Related files

- Process reference: `../process-reference.md`
- Program plan skill: `../../tpm-program-plan/SKILL.md`
- Shared HTML theme (canonical): `../../tpm-skill-dashboard/references/tpm_html_theme.css`
  (duplicates: this skill's `references/tpm_html_theme.css` and `../../tpm-jira-orphan-epics/references/tpm_html_theme.css`)
