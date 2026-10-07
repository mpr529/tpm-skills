# SKILL: JIRA Program Hierarchy (PMO standard)

> **Format:** TPM Process Reference (prompt-template / wiki variant)
> For the Claude Code / Cursor / Claude Desktop agent skill version, see `SKILL.md`

**Version:** 1.1.1
**Category:** Discovery & Planning
**PDLC Phases:** Discovery · Planning · Development & Execution
**Skill tier:** Foundational
**AI-boost type:** Structured analysis · Tooling alignment · Delivery governance

---

## Purpose

The PMO standard **program hierarchy** in Jira ties strategic intent to shippable work using a **three-level link-based model**: an **Initiative** (L1) in the **`TPMO`** project decomposes into **Capability** epics (L2), which further decompose into **Feature** epics (L3). Levels are joined by the composition link type **`Contents`** (id `10071`): the parent "is made up of" the child, and the child "partly makes up" the parent. The agent confirms these names with `jira_get_link_types` each run.

This skill enables TPMs to **visualize** that hierarchy as a clickable HTML tree, **audit** it for structural gaps, and **create or extend** issues and links in Jira (with human confirmation before writes), using the **Atlassian / Jira MCP** as the primary integration.

When the user does **not** name an Initiative key, the agent must **prompt** for either a **list of keys** in `projects.initiative` (default **TPMO**) or approval to process **all** issues of the Initiative type in that project (via JQL + MCP search, fully paginated).

---

## When to use this skill

- After a new **Initiative** is created in **`TPMO`**, to verify L2/L3 structure before execution commits
- Before steerco or quarterly planning, to export a **readable tree** for stakeholders
- When **status reporting** or program plans reference an Initiative but Epic linkage looks wrong or empty
- When standing up **Capability** and **Feature** epics from a program plan or briefing
- When cleaning up wrong **link types** or **initiatives outside `TPMO`** under a known Initiative (for a portfolio-wide scan for epics with no Initiative above them, use `tpm-jira-orphan-epics`)

---

## Definitions

| Term                | Definition                                                                                                                                                                                     |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **L1 / Initiative** | Top-level program container; issue type **`Initiative`** (or org equivalent). **Must** live in the **`TPMO`** project unless PMO publishes an allowlist override.                              |
| **L2 / Capability** | Mid-level epic describing a coherent **capability** or workstream slice under the Initiative. Typically an **Epic** (or org-named epic type).                                                  |
| **L3 / Feature**    | Delivery epic implementing a **feature** under a Capability. Typically an **Epic** (or org-named epic type).                                                                                   |
| **`Contents` link** | Composition link connecting parent → child (L1→L2, L2→L3). Parent side reads "is made up of", child side "partly makes up". Traversal uses only this link type, not Epic Link / parent fields. |
| **Gap**             | Any deviation from the PMO rules in the reference file (wrong project, wrong issue type, wrong/missing links, structural anomalies).                                                           |

---

## PMO hierarchy model

```mermaid
flowchart TD
  TPMO[TPMO_project_L1_Initiative]
  Cap[L2_Capability_Epic]
  Feat[L3_Feature_Epic]

  TPMO -->|"is made up of"| Cap
  Cap -->|"is made up of"| Feat
```

**Rules (summary):**

1. **L1 home:** Initiative keys use the **`TPMO`** project (configurable key: `projects.initiative`).
2. **Links:** Only the **`Contents`** relationship defines parentage between levels. On a child, the parent is the `outwardIssue` of its `Contents` link.
3. **Issue types:** L1 = Initiative, L2 = Capability type, L3 = Feature type—exact names are **configurable** (`issue_types.*` in the agent reference).
4. **L2/L3 projects:** May live in **other** Jira projects for team execution; only L1 placement in **`TPMO`** is fixed by this standard.

---

## Standard outputs

### 1. HTML tree (`/tmp/`)

- **Self-contained** HTML: nested tree, each node links to `{JIRA_BASE}/browse/{KEY}`. The agent takes `{JIRA_BASE}` from a fetched issue's `self` URL (or asks).
- **Styling:** Use **`tpm_html_theme.css`** (Workiva tokens, header/footer, `.tree`, PMO level accents on each `li.tree-node`, **multi-initiative** `.hierarchy-toolbar` / `.hierarchy-multi-root` / `details.tree-branch`, `.banner`, `.gap-table`)—see `references/tpm_html_theme.css`. **Inline** the CSS in `<style>`; do not link to external stylesheets.
- **Node copy:** Label **L2** epics as **Capability** and **L3** epics as **Feature** in the visible meta line (e.g. `Capability · Jira: Epic · {project} · {status}`), while preserving the real Jira `issuetype`.
- **Filename — single Initiative:** `tpm-jira-hierarchy-{INITIATIVE_KEY}-{timestamp}.html`
- **Filename — multiple Initiatives (default):** one combined page `tpm-jira-hierarchy-{PROJECT}-ALL-{count}initiatives-{timestamp}.html` with each Initiative in a **collapsed** `<details>` row, **Expand all** / **Collapse all** toolbar, and minimal **inline** script (see agent skill **Task 1 · Multiple Initiatives**). Exclude external JS CDNs.
- **Content:** Summary, status, PMO level + Jira type per node; optional embedded gap summary. If gaps are included, title **`Structure gaps — {INITIATIVE_KEY}`** and state explicitly that findings apply **only** to that Initiative and the linked subgraph in the export—not a portfolio-wide audit.
- **No key from user:** Before generating HTML, prompt: (1) paste/list Initiative keys, or (2) run **all** `issue_types.initiative` issues in `projects.initiative` (discover keys with `jira_search_issues`, JQL, full pagination). For **two or more** keys, default to the **combined** HTML unless the user asks for separate files per Initiative.

### 2. Gap / health report (Markdown)

Structured sections: **Executive summary** → **P1/P2/P3 findings** → **Evidence** (issue keys, link types seen) → **Recommended corrections**.

See the reference file for the full checklist and severity rubric. **L2 with no linked L3** (**G-P2-06**): every Capability with zero Feature links must be listed with **evaluation criteria** (when thin L3 is plausibly expected vs. when the TPM should verify missing links)—see `references/jira_program_hierarchy_references.md` → _L2 with no linked L3 — evaluation criteria_.

### 3. Build plan (dry-run, then execute)

- **Dry-run:** Table of operations: create issue (project, type, summary), create link (parent, child, expected "{child} partly makes up {parent}").
- **Execute:** Only after explicit user confirmation. The agent creates the **first link alone**, reads the child back, and checks it shows "partly makes up {parent}". The MCP link tool's own docs disagree about which parameter is which side, so this check decides the orientation. An inverted link is deleted and recreated swapped before the rest of the batch runs.
- **Log:** all created keys and links, plus the verified orientation, in the chat transcript.

---

## Quality standards

An engagement meets the bar when:

- **MCP schemas were read** before tool calls (no guessed tool names or parameters).
- **Initiative project** was validated (`TPMO` or configured `projects.initiative`) before reporting "healthy."
- **Traversal is complete** (pagination / all link pages fetched) or explicitly documented as partial.
- **HTML** opens locally and every key is a valid `browse` link for the site, using **Workiva TPM HTML theme** from `references/tpm_html_theme.css`. **Multi-initiative** combined pages use native `<details>` plus small inline script only—no third-party CDN.
- **Writes:** No create/link without **confirmed** dry-run from the user. The first link was read back and verified before the rest of the batch.
- **Gaps** cite specific keys and observed link types; no generic "check Jira" advice. **G-P2-06** (L2 with no linked L3): every affected Capability listed with evaluation framing per reference.
- **Initiative scope:** If the user gives no key, the agent obtains scope by **user list** or **full Initiative-type listing** in `projects.initiative`—never a guessed key.

---

## Configuration (org)

Record in the agent `references/` file (do not hardcode secrets):

| Key                                           | Example              | Purpose                                 |
| --------------------------------------------- | -------------------- | --------------------------------------- |
| `projects.initiative`                         | `TPMO`               | L1 Initiative project key               |
| `issue_types.initiative`                      | `Initiative`         | L1 type name                            |
| `issue_types.capability`                      | `Epic`               | L2 type name                            |
| `issue_types.feature`                         | `Epic`               | L3 type name                            |
| `link_type.name` / `link_type.id`             | `Contents` / `10071` | Composition link type                   |
| `link_type.inward`                            | `is made up of`      | Shown on the parent, next to each child |
| `link_type.outward`                           | `partly makes up`    | Shown on the child, next to its parent  |
| `projects.default_l2` / `projects.default_l3` | optional             | Defaults when creating L2/L3            |

---

## AI usage guide

### 1. Visualize hierarchy as HTML

**When:** Stakeholders need a clickable tree from one or more Initiative keys, or from every Initiative in **TPMO**.

**Prompt template:**

```
Using the JIRA Program Hierarchy (PMO) skill via Atlassian MCP:

Initiative key(s): [TPMO-###, ...]  OR  leave blank to be prompted for a list / all Initiatives in TPMO
Site base URL if needed: [https://...atlassian.net]

If no keys provided:
  - Ask me to either list TPMO Initiative keys OR generate trees for all issues of type Initiative in project TPMO (paginated JQL via MCP).

If exactly one Initiative key: write /tmp/tpm-jira-hierarchy-[KEY]-[timestamp].html (full single-tree layout).

If two or more Initiative keys: write one combined /tmp/tpm-jira-hierarchy-TPMO-ALL-[N]initiatives-[timestamp].html unless I ask for separate files — collapsible Initiative rows, Expand all / Collapse all, inline script per agent skill.

For each resolved Initiative key (traversal):
1. Inline `references/tpm_html_theme.css` into `<style>` (Workiva TPM HTML theme).
2. Validate the key is in projects.initiative (default TPMO) and issue type is Initiative.
3. Walk the tree using only Contents links where the current issue is the parent ("is made up of" child); paginate fully.
4. Apply markup: single-tree vs combined multi-initiative layout per skill.
5. Open the file when practical (macOS: open).
6. Summarize depth, counts at L2/L3, and any obvious structural anomalies per key (no full audit unless asked).
```

### 2. Gap / health audit only

**When:** You suspect mis-linked epics, wrong projects, or empty decomposition.

**Prompt template:**

```
Using the JIRA Program Hierarchy (PMO) skill via Atlassian MCP:

Initiative key(s): [TPMO-###, ...]  OR  leave blank to be prompted for a list / all Initiatives in TPMO

If no keys: resolve scope (user list or paginated JQL for all Initiative-type issues in TPMO).

Run the full gap checklist from the skill references (wrong project, wrong link types, type mismatches, cycles, fan-out, **G-P2-06** L2-with-no-L3 with expected-vs-investigate framing) for each Initiative key.

Output:
1. Markdown report with P1/P2/P3 (grouped by Initiative if multiple)
2. Evidence table: Key | Level | Issue type | Parent | Link type used | Finding | **Review** (for G-P2-06 only: criteria pointers for expected vs. gap)
3. Recommended fixes (no Jira writes unless I confirm)
```

### 3. Propose then build (partial or full)

**When:** You need new Capabilities/Features linked under an Initiative.

**Prompt template:**

```
Using the JIRA Program Hierarchy (PMO) skill via Atlassian MCP:

Initiative key: [TPMO-###]
Intent: [e.g. add Capability "API hardening" with Features A, B under it; or full structure from pasted table]

1. Produce a dry-run operations table (create + link rows).
2. Stop for my explicit "approve" before any MCP write.
3. After approval, create issues in the correct projects (new L1 only in TPMO; L2/L3 per reference defaults).
4. Create the first Contents link alone, read the child back, and confirm it shows "partly makes up [parent]". Fix the orientation if inverted, then link the rest.
5. Return a list of new keys and re-run a quick gap check on the subgraph.
```

---

## Common failure modes

| Failure mode               | Signs                                      | Corrective action                                                                                 |
| -------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| **Wrong link direction**   | Tree empty or inverted vs expectations     | On a parent, children are `Contents` links with `inwardIssue` set; re-check `jira_get_link_types` |
| **Inverted new link**      | Child reads "is made up of {parent}"       | Delete it, swap the issue parameters, recreate, read back before continuing the batch             |
| **Initiative not in TPMO** | Audit flags project mismatch               | Move Initiative or fix key; do not silently treat non-TPMO keys as L1 without PMO exception       |
| **Incomplete pagination**  | Tree truncates Mid-list                    | Page until `nextPageToken` (or equivalent) exhausted                                              |
| **Epic Link assumed**      | Skill relies on parent field that is empty | v1 uses link type only; add links per PMO standard                                                |
| **Unauthorized writes**    | MCP errors on create                       | Confirm Jira permissions, project issue type scheme, and role                                     |
| **Type scheme mismatch**   | Create fails for Capability/Feature        | Use project-specific types from reference; adjust `projects.default_l2` / `default_l3`            |

---

## Related skills

- `SKILL: Build a Program Plan` — defines workstreams and Epic mapping upstream of Jira structure
- `SKILL: Status Reporting & Program Health` — consumes Initiative / Epic progress; hierarchy quality affects report accuracy
- `SKILL: RAID Log Management` — hierarchy gaps often surface as risks or issues
- `SKILL: Stochastic Multi-Agent Consensus (TPM)` — poll multiple analyses before structural or hierarchy commits on judgment-heavy topics — see `../tpm-consensus/process-reference.md` / `../tpm-consensus/SKILL.md`
- `SKILL: Orphan Epics — TPMO Hierarchy Audit` (`tpm-jira-orphan-epics`) — bottom-up counterpart. This skill starts at named Initiatives and walks down (and owns create/link); orphan-epics scans whole projects and walks up to find epics with no Initiative. It ships a byte-identical copy of **`references/tpm_html_theme.css`**. See `../tpm-jira-orphan-epics/process-reference.md` / `../tpm-jira-orphan-epics/SKILL.md`
- `SKILL: Monday board launch report` (`tpm-monday-board-launch-report`) — sibling MCP-heavy pattern for tool discovery

---

## Changelog

| Version | Date       | Author                | Changes                                                                                                                                                                                                                                                                                                                 |
| ------- | ---------- | --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1.1.1   | 2026-10-06 | TPM Skills Repository | Description rewritten in third person so it reads correctly where hosts list skills. Long reference files open with a contents list so a partial read still shows every section.                                                                                                                                        |
| 1.1.0   | 2026-09-29 | TPM Skills Repository | Composition link documented as `Contents` (inward "is made up of", outward "partly makes up"). Task 3 creates the first link alone and reads it back to verify orientation before the batch. `{JIRA_BASE}` resolved from issue data. Host-neutral MCP tool names. Portfolio orphan scans point to tpm-jira-orphan-epics |
| 1.0.6   | 2026-05-06 | TPM Skills Repository | Related skills: link to tpm-consensus (process + agent skill) for parity with agent SKILL.md                                                                                                                                                                                                                            |
| 1.0.5   | 2026-05-04 | TPM Skills Repository | Gap audit: **G-P2-06** L2 with no linked L3; evaluation criteria for expected vs. missing decomposition (reference + Task 2)                                                                                                                                                                                            |
| 1.0.4   | 2026-05-04 | TPM Skills Repository | Multi-initiative HTML: one combined page, Initiative rows collapsed by default, expand/collapse-all toolbar, shared theme classes                                                                                                                                                                                       |
| 1.0.1   | 2026-05-04 | TPM Skills Repository | HTML exports use shared `tpm_html_theme.css`                                                                                                                                                                                                                                                                            |
| 1.0.0   | 2026-05-04 | TPM Skills Repository | Initial release: TPMO L1, link-only hierarchy, MCP-first, HTML + audit + build                                                                                                                                                                                                                                          |
