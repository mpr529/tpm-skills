---
name: tpm-jira-park-epic
description: >-
  Triggers: "park this epic", "unpark this epic", "/tpm-jira-park-epic". Parks a Jira epic as
  Inactive under its L2. Not for: plan mapping.
metadata:
  author: TPM Skills Repository <tech-pmo@workiva.com>
  tags: [tpm, jira, epic, park, inactive, portfolio, hygiene, gap-finder]
  version: "1.0.0"
  updated: "2026-12-10"
---

# tpm-jira-park-epic

Reasoning and failure modes: [process-reference.md](references/process-reference.md). Status meanings, Gap Finder exclusions and JQL: [park_references.md](references/park_references.md). Read `park_references.md` before the first Jira call. Safe-write rules shared by every Jira-writing skill: [jira_write_discipline.md](references/jira_write_discipline.md). Read it before showing any dry run.

**Tool names.** Jira tools carry the server prefix in Claude Code (`mcp__atlassian__jira_batch_get_issues`) and are the bare `jira_*` names on the Atlassian MCP server in Cursor; this file uses the bare names. Read each tool's descriptor before calling it.

## Purpose

- Parks a Jira epic that the team wants eventually but is not funding now: sets it to **Inactive**, keeps its open tickets in place, links it to the L2 Capability it would land under, and adds a parked note to its description. Also reopens (unparks) an epic parked this way.
- For engineering managers, TPMs and epic owners cleaning up a backlog, or when a priority call drops work for now.
- Also runs on: "park these epics", "mark this epic Inactive", "move this epic to parked", "take this epic off the active list", "bring this parked epic back".

## Task detection

| If the user wants to… | Do |
| --- | --- |
| Set aside an epic the team still wants, keeping its tickets | Task 1: Park |
| Bring a parked epic back into active work | Task 2: Unpark |
| Drop work nobody wants | Stop and change nothing: parking is for work someone still wants. Tell the user to decline it in Jira instead (Declined means won't do), tickets first, then the epic. This skill never declines |
| Map a program plan's workstreams onto L2 and L3 epics | Hand off to `tpm-program-plan` |
| Write an epic's Scope / Done-when, or close out Merged tickets | Hand off to `tpm-jira-epic-description` or `tpm-jira-merged-sweep` |
| Scan or audit a team's hierarchy, or count unclassified epics | Hand off to `tpm-jira-hierarchy-scan` |

When a request could be park or decline, ask: "Does anyone still want this work, or should it be declined?"

## Prerequisites

- The **Atlassian MCP** with Jira read and write access: `jira_batch_get_issues`, `jira_search_issues`, `jira_get_transitions`, `jira_get_issue_links`, `jira_get_link_types`, `jira_create_issue_link`, `jira_delete_issue_link`, `jira_batch_update_issues`, `jira_transition_issue` (spelling per host under **Tool names** above). If a write tool is missing, run the read steps, show the dry run, and tell the user which change to make by hand.
- The epic key or keys. Ask for them when the request names only a topic.
- For each epic: who is parking it, why, and when to revisit. Ask for any that are missing; the revisit default is "next quarterly planning".
- For an epic with no L2 parent: the L2 Capability it would land under if funded. Ask the user; never guess one.

## Write gate

Writes to **Jira** only after the user approves a dry run. Show one table per epic, with the L2 chain the epic already has or the link to add (child, phrase, parent), the new description note, the status change (from → to), the resolution the transition sets (Inactive sets resolution Done, and clearing it later can need the project's Jira admin), and the open tickets that stay in place. Change nothing until the user says yes to that table. If a write fails partway, stop and report what landed; the user chooses between retrying the failed step and undoing the steps that landed (see Troubleshooting). Approval covers only the epics and changes shown; ask again for anything found later. Sub-agents only read: never give a sub-agent a tool that creates, links, edits or transitions an issue.

## Instructions

### Task 1: Park

1. Read each epic live with `jira_batch_get_issues` (fields `summary, status, resolution, issuetype, issuelinks, description, updated`). Stop on any key whose issue type is not Epic, or that is already resolved; report its status instead.
2. Count its open tickets with the open-children JQL in `park_references.md` § Queries. Report the count and each ticket as `KEY (Summary)`.
3. Resolve its L2 chain before proposing any link. Read the epic's `Contents` parents: links where the epic "partly makes up" the other issue, matched by that direction text, as the Gap Finder reads them. For each parent outside TPMO (a container epic), read its parents the same way, up to 8 hops, the Gap Finder's cap. Record the chain to each TPMO issue reached. When that issue is a TPMO Epic, read its own `Contents` parents too: an L2 whose parent is TPMO-817 is a KTLO capability, not a product L2.
   - The chain reaches exactly one non-KTLO TPMO **Epic** (an L2 Capability), directly or through a container: keep that chain and add no link.
   - The chain reaches no TPMO issue: ask the user for the L2 it would land under. Check that the key they give is a TPMO issue of type Epic, and read its `Contents` parents the same way.
   - The first TPMO issue reached is not an Epic (an Initiative linked directly, or a TPMO Task or Story): stop and show it. Ask which L2 under that Initiative it belongs to.
   - More than one L2 is reached: stop and ask which chain to keep.
   - The chain reaches KTLO (TPMO-817, or an L2 whose parent is TPMO-817): ask the user to confirm the work is maintenance or support. If it is feature work, propose moving the link to the right L2. Never park feature work under KTLO.
   - A parent lookup fails, or the 8-hop cap stops the walk: stop and say so. Never treat a chain you could not read as having no L2.
4. Call `jira_get_transitions` on the epic and find a transition whose `to_status` is `Inactive`. If there is none, stop and list the available statuses. Never substitute IceBox, Declined or Done.
5. Draft the description note from the template under **Quality rules**. Put it at the top of the existing description as a `Parked` section, and keep the rest of the description unchanged. The description must be read as Jira wiki markup (`h2.`, `{panel}`, `||` table headers, `[text|url]` links). If the read returns Markdown or HTML, stop: writing it back would rewrite the description's markup. Tell the user and make the note change by hand.
6. Show the dry run the Write gate describes, including that Inactive sets resolution Done. Wait for the user's yes.
7. Before writing, back up the epic: write its current description, status and `Contents` links to a local backup file and show the path. This is required. With no file system, print them in full under "Backup" and wait for the user to confirm they saved it.
8. Re-read the epic right before writing. If its description, status or links changed since step 1, show what changed and ask again.
9. Apply in this order: **link first, then the description note, then the status.** Create the link with `jira_create_issue_link` (`issue` = epic, `relation` = `partly makes up`, `target_issue` = the L2), only when step 3 found no chain to keep. Update the description with `jira_batch_update_issues`. Transition with `jira_transition_issue` to `Inactive`. `jira_create_issue_link` does not return the new link's id, so read it with `jira_get_issue_links` before reporting. If any step fails, stop and follow Troubleshooting before going on.
10. Verify by re-reading the epic. Check that its status is Inactive. Check that its chain reaches exactly one L2, the TPMO Epic from the dry run, whether directly or through the kept container chain. Check the note is at the top of the description. Check the text below the `Parked` section equals the backed-up description, comparing with line endings and trailing spaces normalized; any other difference means the write changed the description, so restore it from the backup. Check the open-ticket count matches step 2. A tool reporting success is not verification.
11. Report the result per epic: `KEY (Summary)`, the L2 as `KEY (Summary)`, the new link id, the tickets kept, and the undo steps from `park_references.md` § Undo.

### Task 2: Unpark

1. Read the epic live with `jira_batch_get_issues` (fields `summary, status, resolution, resolutiondate, issuetype, issuelinks, description, updated`). Stop on any key whose issue type is not Epic or whose status is not Inactive. A parked epic is resolved (Inactive set resolution Done), so a resolution here is expected, not a reason to stop.
2. Resolve its L2 chain as in Task 1 step 3. Check it still reaches exactly one L2 (a TPMO Epic, not a KTLO capability), and ask the user whether that L2 is still right.
3. Call `jira_get_transitions` and list the transitions out of Inactive with their target statuses; workflows differ by project, so never assume one. Ask which open status the user wants. If the workflow offers only a reopen transition, select it as the first step of the dry run and add a second transition to the chosen status only if it differs. Nothing is written in this step.
4. Draft the description change: remove the `Parked` section, or replace it with "Unparked YYYY-MM-DD by <who>: <why>." Keep the rest unchanged. The wiki-markup rule in Task 1 step 5 applies: if the read is Markdown or HTML, stop.
5. Show a dry run: the transitions in order (from → to), that the reopen should clear resolution Done and that clearing it needs the Jira admin if it stays set, the description change, and any link change. Wait for the user's yes.
6. Back up the epic as in Task 1 step 7 and show the path. This is required.
7. Re-read the epic right before writing. If its description, status or links changed since step 1, show what changed and ask again.
8. Apply: link change first, then the description, then the status. Read any new link id with `jira_get_issue_links`. If any step fails, stop and follow Troubleshooting.
9. Verify by re-reading: the status is the chosen open one, and the resolution and resolution date are empty. If the resolution is still set, stop and say so: rollups still read the epic as resolved, and clearing it needs the Jira admin. Check the description apart from the `Parked` section equals the backup, normalized as in Task 1 step 10, and the chain still reaches exactly one L2.
10. Report as in Task 1 step 11, with the backup path.

## Examples

**Example 1: park one epic**

- Request: "Park ABC-412, we're not funding it this quarter. Sam decided, revisit at Q2 planning."
- Result: The skill reads ABC-412 (Search Filters Phase 2), finds 4 open Backlog tickets and no L2 parent, and asks which L2 it would land under. The user says TPMO-9001 (Faster Search). The dry run shows link ABC-412 partly makes up TPMO-9001, the note "Parked 2026-12-09 by Sam: not funded this quarter. Revisit at Q2 planning; reopen under TPMO-9001 or decline.", status Backlog → Inactive, 4 tickets kept. After approval it writes the three changes in order, re-reads the epic, and reports the link id and undo steps.

**Example 2: the epic already reaches an L2 through a container**

- Request: "Park ABC-415."
- Result: ABC-415 (Search Filters Phase 3) has no direct TPMO link; it partly makes up ABC-400 (Search container), which partly makes up TPMO-9001 (Faster Search, an Epic). The skill keeps that chain and adds no link. The dry run shows the chain, the note, status Backlog → Inactive and the tickets kept.

**Example 3: nobody wants the work**

- Request: "Park ABC-77, honestly nobody is going to do it."
- Result: The skill says parking is for work someone still wants, and asks whether anyone does. If nobody does, it stops without changing anything and tells the user to decline the tickets and then the epic in Jira; it never declines them itself.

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

- **`jira_create_issue_link` returns an error or the wrong direction:** read the epic's links back with `jira_get_issue_links`; the epic must "partly make up" the L2. Fix a reversed link as `park_references.md` § Contents link says; if it is still wrong, stop and tell the user to make the link by hand.
- **The transition to Inactive fails with a required field:** read the error, ask the user for the field value (often a resolution), and retry once with that field.
- **The transition to Inactive fails after the link and the note both landed:** stop. The epic now has the note and, if one was added, the new link, but is still open, so the Gap Finder counts it under the new parent. Report the link id, the note, and the error. Ask the user to choose: retry the transition (after supplying any required field), or undo the link by id and restore the description from the backup. Never leave it in that state without saying so.
- **The open-children query returns an error:** the site may not support `"Epic Link"` in JQL. Retry with `parent = KEY`, and say which form worked.

## Limitations

- Never declines, closes or moves tickets, and never declines an epic. Work nobody wants is declined in Jira by the user.
- Never creates an L2 Capability or Initiative. If the right L2 does not exist, stop and say so.
- Never edits the project workflow. A project without Inactive needs its Jira admin.
- Does not scan a team for epics to park. It acts on the epics the user names.

## Related skills

- **`tpm-program-plan`**: maps a program's workstreams onto L2 and L3 epics with `Contents` links; see [`../tpm-program-plan/SKILL.md`](../tpm-program-plan/SKILL.md)
- **`tpm-jira-hierarchy-scan`**, **`tpm-jira-epic-description`**, **`tpm-jira-merged-sweep`**: the other Jira hygiene skills; see [`../tpm-jira-hierarchy-scan/SKILL.md`](../tpm-jira-hierarchy-scan/SKILL.md), [`../tpm-jira-epic-description/SKILL.md`](../tpm-jira-epic-description/SKILL.md), [`../tpm-jira-merged-sweep/SKILL.md`](../tpm-jira-merged-sweep/SKILL.md)
