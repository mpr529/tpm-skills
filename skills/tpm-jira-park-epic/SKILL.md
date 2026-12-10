---
name: tpm-jira-park-epic
description: >-
  Triggers: "park this epic", "unpark this epic", "/tpm-jira-park-epic". Parks a Jira epic as
  Inactive under its L2. Not for: plan mapping.
metadata:
  author: TPM Skills Repository <tech-pmo@workiva.com>
  tags: [tpm, jira, epic, park, inactive, portfolio, hygiene, gap-finder]
  version: "1.1.1"
  updated: "2026-12-10"
---

# tpm-jira-park-epic

Full human context, the reasoning behind each rule, and failure modes: [process-reference.md](references/process-reference.md). Status meanings, the Gap Finder exclusion list, and the JQL this skill runs: [park_references.md](references/park_references.md). Read `park_references.md` before the first Jira call. Safe-write rules shared by every Jira-writing skill: [jira_write_discipline.md](references/jira_write_discipline.md). Read it before step 6.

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
| Scan or audit a team's hierarchy | Point the user at the Initiative Gap Finder; a hierarchy scan skill is proposed separately |
| Count unclassified epics | Point the user at the Initiative Gap Finder |

When a request could be park or decline, ask: "Does anyone still want this work, or should it be declined?"

## Prerequisites

- The **Atlassian MCP** with Jira read and write access (`jira_batch_get_issues`, `jira_search_issues`, `jira_get_transitions`, `jira_create_issue_link`, `jira_batch_update_issues`, `jira_transition_issue`; Claude Code names them `mcp__atlassian__<tool>`). If a write tool is missing, run the read steps, show the dry run, and tell the user which change to make by hand.
- The epic key or keys. Ask for them when the request names only a topic.
- For each epic: who is parking it, why, and when to revisit. Ask for any that are missing; the revisit default is "next quarterly planning".
- For an epic with no L2 parent: the L2 Capability it would land under if funded. Ask the user; never guess one.

## Write gate

Writes to **Jira** only after the user approves a dry run. Show one table per epic, with the L2 chain the epic already has or the link to add (child, phrase, parent), the new description note, the status change (from → to), and the open tickets that stay in place. Change nothing until the user says yes to that table. If a write fails partway, stop and report what landed; the user chooses between retrying the failed step and undoing the steps that landed (see Troubleshooting). Approval covers only the epics and changes shown; ask again for anything found later. Sub-agents only read: never give a sub-agent a tool that creates, links, edits or transitions an issue.

## Instructions

### Task 1: Park

1. Read each epic live with `jira_batch_get_issues` (fields `summary, status, resolution, issuetype, issuelinks, description, updated`). Stop on any key whose issue type is not Epic, or that is already resolved; report its status instead.
2. Count its open tickets with the open-children JQL in `park_references.md` § Queries. Report the count and each ticket as `KEY (Summary)`.
3. Resolve its L2 chain before proposing any link. Read the epic's `Contents` parents: links where the epic "partly makes up" the other issue, matched by that direction text, as the Gap Finder reads them. For each parent outside TPMO (a container epic), read its parents the same way, up to 8 hops, the Gap Finder's cap. Record the chain to each TPMO issue reached.
   - The chain reaches exactly one non-KTLO TPMO **Epic** (an L2 Capability), directly or through a container: keep that chain and add no link. Adding a direct L2 link to an epic that already reaches one through a container counts it twice.
   - The chain reaches no TPMO issue: ask the user for the L2 it would land under, and check that the key they give is a TPMO issue of type Epic.
   - The first TPMO issue reached is not an Epic (an Initiative linked directly, or a TPMO Task or Story): stop and show it. An epic linked straight to an Initiative is the Gap Finder's Capability group, not a parked epic under an L2; ask which L2 under that Initiative it belongs to.
   - More than one L2 is reached: stop and ask which chain to keep. With two L2s the Gap Finder counts the epic under whichever chain it reads first once it comes back, so its allocation is arbitrary.
   - The chain reaches KTLO (TPMO-817 or a capability below it): ask the user to confirm the work is maintenance or support. If it is feature work, propose moving the link to the right L2. Never park feature work under KTLO.
   - A parent lookup fails, or the 8-hop cap stops the walk: stop and say so. Never treat a chain you could not read as having no L2.
4. Call `jira_get_transitions` on the epic and find a transition whose `to_status` is `Inactive`. If there is none, stop and list the available statuses. Never substitute IceBox, Declined or Done (see `park_references.md` § Status meanings).
5. Draft the description note from the template under **Quality rules**. Put it at the top of the existing description as a `Parked` section, and keep the rest of the description unchanged. The description must be read as Jira wiki markup (`h2.`, `{panel}`, `||` table headers, `[text|url]` links). If the read returns Markdown or HTML, stop: writing it back would rewrite the description's markup. Tell the user and make the note change by hand.
6. Show the dry run the Write gate describes. Wait for the user's yes.
7. Before writing, back up the epic: write its current description, status and `Contents` links to a local backup file and show the path. This is required. With no file system, print them in full under "Backup" and wait for the user to confirm they saved it.
8. Re-read the epic right before writing. If its description, status or links changed since step 1, show what changed and ask again.
9. Apply in this order: **link first, then the description note, then the status.** Create the link with `jira_create_issue_link` (`issue` = epic, `relation` = `partly makes up`, `target_issue` = the L2), only when step 3 found no chain to keep. Update the description with `jira_batch_update_issues`. Transition with `jira_transition_issue` to `Inactive`. `jira_create_issue_link` does not return the new link's id, so read it with `jira_get_issue_links` before reporting. If any step fails, stop and follow Troubleshooting before going on.
10. Verify by re-reading the epic. Check that its status is Inactive. Check that its chain reaches exactly one L2, the TPMO Epic from the dry run, whether directly or through the kept container chain. Check the note is at the top of the description. Check the text below the `Parked` section equals the backed-up description, comparing with line endings and trailing spaces normalized; any other difference means the write changed the description, so restore it from the backup. Check the open-ticket count matches step 2. A tool reporting success is not verification.
11. Report the result per epic: `KEY (Summary)`, the L2 as `KEY (Summary)`, the new link id, the tickets kept, and the undo steps from `park_references.md` § Undo.

### Task 2: Unpark

1. Read the epic as in Task 1 step 1. Stop if its status is not Inactive.
2. Resolve its L2 chain as in Task 1 step 3. Check it still reaches exactly one L2 (a TPMO Epic), and ask the user whether that L2 is still right.
3. Call `jira_get_transitions` and offer the open statuses it lists. Out of Inactive a workflow often offers only a reopen transition (in FED: Reopen, to New); take it, and move on to the status the user picks only if it differs. Ask which one.
4. Show a dry run: status change, the `Parked` section to remove (or replace with "Unparked YYYY-MM-DD by <who>: <why>."), and any link change. Wait for the user's yes.
5. Apply: link change first, then the description, then the status. Re-read to verify: the status is the chosen open one, and the resolution and resolution date are empty. Inactive set resolution Done; if reopening left it set, stop and say so, because the Gap Finder and every rollup still read the epic as resolved. Clearing it needs the project's Jira admin. Then report as in Task 1 step 11.

## Examples

**Example 1: park one epic**

- Request: "Park ABC-412, we're not funding it this quarter. Sam decided, revisit at Q2 planning."
- Result: The skill reads ABC-412 (Search Filters Phase 2), finds 4 open Backlog tickets and no L2 parent, and asks which L2 it would land under. The user says TPMO-9001 (Faster Search). The dry run shows link ABC-412 partly makes up TPMO-9001, the note "Parked 2026-12-09 by Sam: not funded this quarter. Revisit at Q2 planning; reopen under TPMO-9001 or decline.", status Backlog → Inactive, 4 tickets kept. After the user approves, the skill applies the three changes in order, re-reads the epic, and reports the link id and undo steps.

**Example 2: the epic already reaches an L2 through a container**

- Request: "Park ABC-415."
- Result: ABC-415 (Search Filters Phase 3) has no direct TPMO link; it partly makes up ABC-400 (Search container), which partly makes up TPMO-9001 (Faster Search, an Epic). The skill keeps that chain and adds no link. The dry run shows the chain, the note, status Backlog → Inactive and the tickets kept.

**Example 3: nobody wants the work**

- Request: "Park ABC-77, honestly nobody is going to do it."
- Result: The skill says parking is for work someone still wants, and asks whether to decline instead. If the user says decline, it shows a dry run that declines the open tickets first and the epic last, and waits for approval.

**Example 4: no Inactive status**

- Request: "Park XYZ-15."
- Result: `jira_get_transitions` lists no Inactive status for this project. The skill stops, lists the statuses available, and suggests asking the Jira project admin to add Inactive to the workflow. It does not use IceBox.

## Quality rules

- The description note matches this template, with every placeholder filled: `Parked YYYY-MM-DD by <who>: <why>. Revisit at <when>; reopen under <L2 key> or decline.`
- A parked epic has status Inactive and a chain that reaches exactly one L2 Capability: a TPMO issue of type Epic, linked directly or through a container epic. The skill never adds a direct L2 link to an epic whose chain already reaches one.
- The description below the `Parked` section is unchanged after parking.
- A parked epic is never linked to KTLO unless the user confirmed the work is maintenance or support.
- IceBox, Declined and Done are never used to park an epic.
- Writes happen in the order link, description, status, and only after the dry run is approved.
- The open-ticket count after parking equals the count before. The skill never moves, closes or declines a ticket while parking.
- Every ticket in a dry run or report is written `KEY (Summary)`.

## Troubleshooting

- **`jira_create_issue_link` returns an error or the wrong direction:** read the epic's links back. The link must show the L2 as `outwardIssue` on a `Contents` link. If it is reversed, delete it by id and create it again with `relation` = `partly makes up`.
- **The transition to Inactive fails with a required field:** read the error, ask the user for the field value (often a resolution), and retry once with that field.
- **The description update fails after the link was created:** stop. Report the link id and that the status is unchanged, and ask whether to retry or undo the link.
- **The transition to Inactive fails after the link and the note both landed:** stop. The epic now has the note and, if one was added, the new link, but is still open, so the Gap Finder counts it under the new parent. Report the link id, the note, and the error. Ask the user to choose: retry the transition (after supplying any required field), or undo the link by id and restore the description from the backup. Never leave it in that state without saying so.
- **The description read back differs below the `Parked` section:** the write changed the description's markup or content. Restore it from the backup, then make the note change by hand.
- **The epic changed between the dry run and the write:** show the change and ask the user to approve again.
- **The open-children query returns an error:** the site may not support `"Epic Link"` in JQL. Retry with `parent = KEY`, and say which form worked.

## Limitations

- Never declines, closes or moves tickets while parking. Declining is a separate, explicit request.
- Never creates an L2 Capability or Initiative. If the right L2 does not exist, stop and say so.
- Never edits the project workflow. A project without Inactive needs its Jira admin.
- Does not scan a team for epics to park. It acts on the epics the user names.

## Related skills

- **`tpm-program-plan`**: maps a program's workstreams onto L2 and L3 epics with `Contents` links; see [`../tpm-program-plan/SKILL.md`](../tpm-program-plan/SKILL.md)
- Hierarchy scan, Merged sweep and epic description skills are proposed in separate PRs; once they land, the scan hands stale epics here.
