---
name: tpm-jira-epic-description
description: >-
  Triggers: "draft the epic scope", "fill in this epic description", "/tpm-jira-epic-description".
  Drafts epic Scope and Done-when. Not for: parking.
metadata:
  author: TPM Skills Repository <tech-pmo@workiva.com>
  tags: [tpm, jira, epic, description, scope, done-when, hygiene]
  version: "1.0.0"
  updated: "2026-12-09"
---

# tpm-jira-epic-description

Full human context, the reasoning behind each rule, and failure modes: [process-reference.md](references/process-reference.md). The two templates, the completeness rule and worked examples: [description_templates.md](references/description_templates.md). Safe-write rules shared by every Jira-writing skill: [jira_write_discipline.md](references/jira_write_discipline.md). Read `description_templates.md` before drafting and `jira_write_discipline.md` before the first write.

## Purpose

- Drafts a plain-language description for a Jira epic from evidence: its child tickets, its parent L2 Capability's Scope, and the docs already linked in it. A delivery epic gets **Scope** and **Done when**; a bucket epic (support, tech debt, CVEs, yearly holding areas) gets **Purpose** and **What belongs here**. Writes the drafts to Jira only after the epic's owner approves them.
- For engineering managers, TPMs and epic owners: when an epic is created thin, when a hygiene scan flags an epic with no description, or when a batch of epics changed shape during a quarter.
- Other phrases that run it: "write the epic description", "draft scope for ABC-123", "these epics have no description", "add done-when to this epic", "rewrite the description for these epics".
- Leadership dashboards and decks read these sections. `tpm-initiative-review-deck` and `tpm-sprint-review-slide` take an L2's Vision or Scope text from its description, so a good Scope on an epic or L2 shows up in those outputs as written.

## Task detection

| If the user wants to… | Do |
| --- | --- |
| A description for one or more named epics | Draft, then apply after approval |
| Check which epics lack a usable description | Run the completeness rule in `description_templates.md` on the named epics or project, and list the failures |
| Edit an L2 Capability's Scope | Draft with template A, but tell the user that L2 text appears on leadership dashboards and ask who owns the wording |
| Park or reopen an epic | Hand off to `tpm-jira-park-epic` |
| Find epics with no L2 parent or other hierarchy problems | Hand off to `tpm-jira-hierarchy-scan` |
| Map a program plan's workstreams onto epics | Hand off to `tpm-program-plan` |

When the request names only a topic, ask for the epic keys.

## Prerequisites

- The **Atlassian MCP** with Jira read access (`jira_batch_get_issues`, `jira_search_issues`) for drafting, and write access (`jira_batch_update_issues`) for applying. Claude Code names them `mcp__atlassian__<tool>`. Without write access, draft and hand the approved text to the owner to paste.
- One or more epic keys.
- Node 26 or newer to run `scripts/check_description.ts`. Without it, apply the completeness rule, limits and wording rules in `description_templates.md` by hand and say so.
- Optional: context the user provides (meeting notes, a planning doc). Treat it as evidence to corroborate against the tickets, not as ground truth.

## Write gate

Writes to **Jira** only after the epic's owner approves the draft. Show each draft exactly as it will be written, with the current description and the notes for the owner, and change nothing until the user says the owner approved it. Approval covers only the drafts shown. Sub-agents only read: never give a sub-agent a tool that edits an issue.

## Instructions

1. Read each epic with `jira_batch_get_issues` (fields `summary, description, status, assignee, issuetype, issuelinks, updated`). Record each `updated` time; step 8 compares against it. Save the result to a file and run `node scripts/check_description.ts epics <file>`: an epic whose `usable` is true already passes the completeness rule, so ask the owner whether to redraft it before going on.
2. Read its children, open and closed: `"Epic Link" = KEY` (fallback `parent = KEY`), fields `summary, status, resolution, issuetype`.
3. Read its parent L2: the outward `Contents` link ("partly makes up") to a TPMO issue. Read that L2's `summary` and `description`, and take its Scope section (the text under `h2. Scope` up to the next `h2.` or `h3.` line). If there is no L2, say so in the notes and draft from the children alone.
4. Collect every URL in the current description (wiki pages, docs, ADRs, design files). They go under `h2. References` in the draft.
5. Pick the template from `description_templates.md`: A for a delivery epic with an end state, B for a bucket epic. If the kind is unclear, ask the owner instead of guessing.
6. Draft by the drafting rules below. Rate confidence: **High** when children and the L2 Scope agree, **Medium** when the children are thin or mixed, **Low** when the epic is a grab bag or the children contradict the title. A Low draft goes to the owner with a question, not only a draft.
7. Save each draft and its current description to files and run `node scripts/check_description.ts draft <draft> --old <current>`. Fix every failed rule (completeness, wiki markup, Scope length, Done-when bullets, dates, progress words, links carried forward) before showing the draft. Show each draft in the output format in `description_templates.md`. With more than about 10 epics, put the drafts in a single table or file with a "Decision" column, and suggest a short deadline: drafts left open for weeks go stale while teams keep changing Jira.
8. After the owner approves, follow `jira_write_discipline.md`: re-read each epic, skip any whose `updated` time or description changed since step 1 (show the change and ask again), and back up the current description.
9. Write the approved text with `jira_batch_update_issues`, in Jira wiki markup, exactly as shown in the draft.
10. Re-read each epic and check the stored description equals the approved draft, and that `check_description.ts draft` passes on it. Report per epic: `KEY (Summary)`, template, confidence, and how to restore the backup.

### Drafting rules

- **Evidence first.** Every Done-when bullet traces to a child ticket, the L2 Scope, or a linked doc. If the children don't support an outcome, leave it out.
- **Testable outcomes, not activity.** "Every wrapper component passes the accessibility audit" works; "work on wrappers" does not.
- **Stay inside the parent L2's Scope.** If the work falls outside it, say so in the notes. That is a re-link decision for the owner, not a wording problem.
- **No dates, owners or progress** in Scope or Done when. Those go stale in a description; they belong in Jira fields and status updates. Write other tickets as `KEY (Summary)`.
- **Short.** Scope at most 400 characters; Done when 2 to 5 bullets.
- **Plain voice.** Direct sentences, no hedging, no marketing words, no emoji.
- **Flag, don't fix.** Children that belong elsewhere, a title that no longer matches the work, or an epic that looks finished go in the notes for the owner.

## Examples

**Example 1: one thin delivery epic**

- Request: "Fill in this epic description for ABC-210."
- Result: The skill reads ABC-210 (Export Wizard M2), its 6 children and its L2 TPMO-9002 (Faster Reporting), picks template A, and shows the draft below with High confidence and the one design link carried forward under References. After the owner approves, it re-reads the epic, backs up the old one-line description, writes the draft, and verifies it.

```
h2. Scope
Report authors can export a finished report to PDF and spreadsheet formats from one wizard, with the same page layout they see on screen.
h2. Done when
* The export wizard offers PDF and spreadsheet output for every report type.
* Exported PDFs match the on-screen page breaks and headers.
* Exports over 200 pages finish without timing out.
h2. References
* https://example.com/design/export-wizard
```

**Example 2: a bucket epic**

- Request: "Draft the epic scope for ABC-5 and ABC-6, our 2027 support buckets."
- Result: The skill picks template B for both and drafts Purpose and What belongs here, naming where feature requests go instead and adding "Close this epic at the end of 2027."

**Example 3: the work doesn't fit the L2**

- Request: "Write the epic description for ABC-330."
- Result: The children are search-indexing work, but the L2 Scope covers report export. The skill drafts from the children, rates it Low, and asks the owner in the notes whether ABC-330 belongs under a different L2 before anyone approves it.

## Quality rules

- A template A draft has `h2. Scope` and `h2. Done when`; a template B draft has `h2. Purpose` and `h2. What belongs here`. Every draft passes the completeness rule in `description_templates.md`.
- Scope is at most 400 characters, and Done when has 2 to 5 bullets.
- Every URL in the old description appears in the draft.
- No draft contains a date, a person's name, or a progress word such as "in progress" or "almost done" in Scope or Done when.
- Every draft carries a confidence rating, and every Low draft carries a question for the owner.
- Nothing is written before the owner's approval, and nothing is written over a description that changed since it was read.
- The text in Jira after writing equals the approved draft.

## Troubleshooting

- **The child query fails:** retry with `parent = KEY`, and say which form worked.
- **The L2 has no Scope section:** draft from the children, rate it Medium at most, and say in the notes that the L2 has no Scope.
- **The epic has no children:** ask the owner what it delivers. Never invent outcomes.
- **The description renders as raw symbols after writing:** the project may use Markdown rather than wiki markup. Restore the backup, check the project's text format with `jira_get_project_info`, and redraft in that format.
- **The update fails:** stop, report which epics were written and which were not, and keep the backups.

## Limitations

- Never changes links, status, assignee or child tickets. It only writes the description field.
- Never writes a description the owner has not approved.
- Never invents outcomes that no ticket, L2 Scope or linked doc supports.
- Does not scan a whole portfolio for hierarchy problems; `tpm-jira-hierarchy-scan` does that.

## Available Scripts

| Script | Purpose |
| --- | --- |
| [`scripts/check_description.ts`](scripts/check_description.ts) | Checks saved epic descriptions (`epics` mode) or one draft against the old description (`draft` mode) for the completeness rule, limits, wording rules, wiki markup and carried-forward links; prints JSON per rule and exits 1 on a failure |
| `scripts/package.json`, `scripts/tsconfig.json` | Module marker and strict TypeScript settings |

## Related skills

- **`tpm-jira-hierarchy-scan`**: finds epics with no description, no L2, or other hierarchy problems; see [`../tpm-jira-hierarchy-scan/SKILL.md`](../tpm-jira-hierarchy-scan/SKILL.md)
- **`tpm-jira-park-epic`**: parks an unfunded epic as Inactive and adds a parked note to its description; see [`../tpm-jira-park-epic/SKILL.md`](../tpm-jira-park-epic/SKILL.md)
- **`tpm-program-plan`**: maps a program's workstreams onto L2 and L3 epics; see [`../tpm-program-plan/SKILL.md`](../tpm-program-plan/SKILL.md)
