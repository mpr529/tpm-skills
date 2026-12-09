---
name: tpm-jira-park-epic
description: >-
  Triggers: "park this epic", "unpark this epic", "/tpm-jira-park-epic". Parks a Jira epic as
  Inactive under its L2. Not for: plan mapping.
metadata:
  author: TPM Skills Repository <tech-pmo@workiva.com>
  tags: [tpm, jira, epic, park, inactive, portfolio, hygiene, gap-finder]
  version: "1.0.0"
  updated: "2026-12-09"
---

# tpm-jira-park-epic

Full human context, the reasoning behind each rule, and failure modes: [process-reference.md](references/process-reference.md). Status meanings, the Gap Finder exclusion list, and the JQL this skill runs: [park_references.md](references/park_references.md). Read `park_references.md` before the first Jira call. Safe-write rules shared by every Jira-writing skill: [jira_write_discipline.md](references/jira_write_discipline.md). Read it before step 7.

## Purpose

- Parks a Jira epic that the team wants eventually but is not funding now: sets it to **Inactive**, keeps its open tickets in place, links it to the L2 Capability it would land under, and adds a parked note to its description. Also reopens (unparks) an epic parked this way.
- For engineering managers, TPMs, and epic owners cleaning up a backlog before planning, after an Initiative Gap Finder or hygiene scan flags an epic, or when a priority call drops work for now.
- Other phrases that run it: "park these epics", "mark this epic Inactive", "move this epic to parked", "take this epic off the active list", "bring this parked epic back".

## Task detection

| If the user wants to… | Do |
| --- | --- |
| Set aside an epic the team still wants, keeping its tickets | Task 1: Park |
| Bring a parked epic back into active work | Task 2: Unpark |
| Drop work nobody wants | Stop: tell the user to decline it instead (Declined means won't do), tickets first, then the epic. Ask the user to confirm before declining anything, and show the dry run the Write gate requires |
| Map a program plan's workstreams onto L2 and L3 epics | Hand off to `tpm-program-plan` |
| Scan or audit a team's hierarchy | Hand off to `tpm-jira-hierarchy-scan` |
| Count unclassified epics | Point the user at the Initiative Gap Finder |

When a request could be park or decline, ask: "Does anyone still want this work, or should it be declined?"

## Prerequisites

- The **Atlassian MCP** with Jira read and write access (`jira_batch_get_issues`, `jira_search_issues`, `jira_get_transitions`, `jira_create_issue_link`, `jira_batch_update_issues`, `jira_transition_issue`; Claude Code names them `mcp__atlassian__<tool>`). If a write tool is missing, run the read steps, show the dry run, and tell the user which change to make by hand.
- The epic key or keys. Ask for them when the request names only a topic.
- For each epic: who is parking it, why, and when to revisit. Ask for any that are missing; the revisit default is "next quarterly planning".
- For an epic with no L2 parent: the L2 Capability it would land under if funded. Ask the user; never guess one.

## Write gate

Writes to **Jira** only after the user approves a dry run. Show one table per epic, with the link to add (child, phrase, parent), the new description note, the status change (from → to), and the open tickets that stay in place. Change nothing until the user says yes to that table. Approval covers only the epics and changes shown; ask again for anything found later. Sub-agents only read: never give a sub-agent a tool that creates, links, edits or transitions an issue.

## Instructions

### Task 1: Park

1. Read each epic live with `jira_batch_get_issues` (fields `summary, status, resolution, issuetype, issuelinks, description, updated`). Stop on any key whose issue type is not Epic, or that is already resolved; report its status instead.
2. Count its open tickets with the open-children JQL in `park_references.md` § Queries. Report the count and each ticket as `KEY (Summary)`.
3. Find its L2 parents: outward `Contents` links ("partly makes up") to a TPMO issue.
   - Exactly one non-KTLO parent: keep it.
   - None: ask the user for the L2 it would land under.
   - More than one: stop and ask which to keep. With two L2 parents the Gap Finder counts the epic under whichever chain it reads first once it comes back, so its allocation is arbitrary.
   - A KTLO parent: ask the user to confirm the work is maintenance or support. If it is feature work, propose moving the link to the right L2. Never park feature work under KTLO.
4. Call `jira_get_transitions` on the epic and find a transition whose `to_status` is `Inactive`. If there is none, stop and list the available statuses. Never substitute IceBox, Declined or Done (see `park_references.md` § Status meanings).
5. Draft the description note from the template under **Quality rules**. Put it at the top of the existing description as a `Parked` section, and keep the rest of the description unchanged.
6. Show the dry run the Write gate describes. Wait for the user's yes.
7. Before writing, save the current description: write it to a local backup file if the host has a file system, or print it in the chat under "Backup".
8. Re-read the epic. If its `updated` time changed since step 1, show what changed and ask again.
9. Apply in this order: **link first, then the description note, then the status.** Create the link with `jira_create_issue_link` (`issue` = epic, `relation` = `partly makes up`, `target_issue` = the L2). Update the description with `jira_batch_update_issues`. Transition with `jira_transition_issue` to `Inactive`.
10. Verify by re-reading the epic: status Inactive, exactly one `Contents` parent (the L2 from the dry run), the note at the top of the description, and the same open-ticket count as step 2. A tool reporting success is not verification.
11. Report the result per epic: `KEY (Summary)`, the L2 as `KEY (Summary)`, the new link id, the tickets kept, and the undo steps from `park_references.md` § Undo.

### Task 2: Unpark

1. Read the epic as in Task 1 step 1. Stop if its status is not Inactive.
2. Check it still has exactly one L2 parent, and ask the user whether that L2 is still right.
3. Call `jira_get_transitions` and offer the open statuses it lists (for example Backlog or To Do). Ask which one.
4. Show a dry run: status change, the `Parked` section to remove (or replace with "Unparked YYYY-MM-DD by <who>: <why>."), and any link change. Wait for the user's yes.
5. Apply: link change first, then the description, then the status. Re-read to verify, then report as in Task 1 step 11.

## Examples

**Example 1: park one epic**

- Request: "Park ABC-412, we're not funding it this quarter. Sam decided, revisit at Q2 planning."
- Result: The skill reads ABC-412 (Search Filters Phase 2), finds 4 open Backlog tickets and no L2 parent, and asks which L2 it would land under. The user says TPMO-9001 (Faster Search). The dry run shows link ABC-412 partly makes up TPMO-9001, the note "Parked 2026-12-09 by Sam: not funded this quarter. Revisit at Q2 planning; reopen under TPMO-9001 or decline.", status Backlog → Inactive, 4 tickets kept. After the user approves, the skill applies the three changes in order, re-reads the epic, and reports the link id and undo steps.

**Example 2: nobody wants the work**

- Request: "Park ABC-77, honestly nobody is going to do it."
- Result: The skill says parking is for work someone still wants, and asks whether to decline instead. If the user says decline, it shows a dry run that declines the open tickets first and the epic last, and waits for approval.

**Example 3: no Inactive status**

- Request: "Park XYZ-15."
- Result: `jira_get_transitions` lists no Inactive status for this project. The skill stops, lists the statuses available, and suggests asking the Jira project admin to add Inactive to the workflow. It does not use IceBox.

## Quality rules

- The description note matches this template, with every placeholder filled: `Parked YYYY-MM-DD by <who>: <why>. Revisit at <when>; reopen under <L2 key> or decline.`
- A parked epic has status Inactive, exactly one `Contents` parent, and that parent is an L2 Capability in TPMO.
- A parked epic is never linked to KTLO unless the user confirmed the work is maintenance or support.
- IceBox, Declined and Done are never used to park an epic.
- Writes happen in the order link, description, status, and only after the dry run is approved.
- The open-ticket count after parking equals the count before. The skill never moves, closes or declines a ticket while parking.
- Every ticket in a dry run or report is written `KEY (Summary)`.

## Troubleshooting

- **`jira_create_issue_link` returns an error or the wrong direction:** read the epic's links back. The link must show the L2 as `outwardIssue` on a `Contents` link. If it is reversed, delete it by id and create it again with `relation` = `partly makes up`.
- **The transition to Inactive fails with a required field:** read the error, ask the user for the field value (often a resolution), and retry once with that field.
- **The description update fails after the link was created:** stop. Report the link id and that the status is unchanged, and ask whether to retry or undo the link.
- **The epic changed between the dry run and the write:** show the change and ask the user to approve again.
- **The open-children query returns an error:** the site may not support `"Epic Link"` in JQL. Retry with `parent = KEY`, and say which form worked.

## Limitations

- Never declines, closes or moves tickets while parking. Declining is a separate, explicit request.
- Never creates an L2 Capability or Initiative. If the right L2 does not exist, stop and say so.
- Never edits the project workflow. A project without Inactive needs its Jira admin.
- Does not scan a team for epics to park. It acts on the epics the user names.

## Related skills

- **`tpm-program-plan`**: maps a program's workstreams onto L2 and L3 epics with `Contents` links; see [`../tpm-program-plan/SKILL.md`](../tpm-program-plan/SKILL.md)
- **`tpm-jira-hierarchy-scan`**: finds stale epics and other hierarchy problems, and hands stale ones here; see [`../tpm-jira-hierarchy-scan/SKILL.md`](../tpm-jira-hierarchy-scan/SKILL.md)
- **`tpm-jira-merged-sweep`**: closes out tickets stuck in Merged before an epic is parked or closed; see [`../tpm-jira-merged-sweep/SKILL.md`](../tpm-jira-merged-sweep/SKILL.md)
- **`tpm-jira-epic-description`**: drafts the Scope and Done-when an epic needs before it is reopened; see [`../tpm-jira-epic-description/SKILL.md`](../tpm-jira-epic-description/SKILL.md)
