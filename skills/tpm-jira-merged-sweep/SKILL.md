---
name: tpm-jira-merged-sweep
description: >-
  Triggers: "stuck in Merged", "merged to done sweep", "/tpm-jira-merged-sweep". Proposes closing
  shipped Merged tickets. Not for: epic hygiene.
metadata:
  author: TPM Skills Repository <tech-pmo@workiva.com>
  tags: [tpm, jira, merged, done, fix-version, hygiene, rmconsole]
  version: "1.1.0"
  updated: "2026-12-11"
---

# tpm-jira-merged-sweep

**Tool names.** Jira tools carry the server prefix on Claude Code (`mcp__atlassian__jira_search_issues`) and are bare `jira_*` names on the Atlassian server in Cursor; rmconsole tools are `mcp__rmconsole__<tool>` on Claude Code and bare `rmconsole_*` names in Cursor, and GitHub search is the GitHub MCP server's search tool in either host. This file uses the bare names. Read each tool's descriptor before calling it. `SK` below is this skill's folder; work in a scratch folder (`$WORK`), never inside `SK`.

Full human context, the reasoning behind the groups, and failure modes: [process-reference.md](references/process-reference.md). The group rules, the JQL, the Group C causes, and the proposal layout: [merged_groups.md](references/merged_groups.md). Safe-write rules shared by every Jira-writing skill: [jira_write_discipline.md](references/jira_write_discipline.md). Read `merged_groups.md` before the first Jira call and `jira_write_discipline.md` before applying anything.

## Purpose

- Finds Jira tickets stuck in the Merged status, sorts them into four groups by their Fix Versions, and builds a Merged-to-Done proposal for the tickets whose every Fix Version already shipped. After the owner approves the proposal, moves those tickets to Done and verifies the change.
- Merged sits in the In Progress status category with no resolution, so every rollup, burndown and epic progress bar counts these tickets as open work. For engineering managers, TPMs and team leads cleaning up before planning, a sprint close, or an initiative review.
- Other phrases that run it: "tickets stuck in Merged", "close out merged tickets", "merged tickets that shipped", "clean up Merged".

## Task detection

| If the user wants to… | Do |
| --- | --- |
| Find tickets stuck in Merged and propose which to close | Task 1: Sweep |
| Apply a Merged-to-Done proposal the owner approved | Task 2: Apply |
| Draft a Coming Soon or Release Announcement | Hand off to `tpm-release-announcements` |
| Park an epic the team wants later, keeping its tickets | Hand off to `tpm-jira-park-epic` |
| Draft or fix an epic's Scope / Done-when description | Hand off to `tpm-jira-epic-description` |
| Park an epic the team is not funding now | Hand off to `tpm-jira-park-epic` |

## Prerequisites

- The **Atlassian MCP** with Jira read access (`jira_search_issues`, `jira_get_transitions`) for Task 1, and write access (`jira_transition_issue`) for Task 2.
- The Jira project keys to sweep. Ask for them when the request names only a team.
- Node 26 or newer to run `$SK/scripts/group_merged.ts`. No package install is needed. Without it, apply the group rules in `merged_groups.md` by hand and say so.
- Optional, read-only evidence: the rmconsole MCP (release by version for missing release dates and Group B, release contents) and GitHub search. Without them, list those tickets for the owner to check.
- Optional: the repos that release without rmconsole attribution, from the user. They explain most Group C tickets.

## Write gate

Writes to **Jira** only in Task 2, and only for the Group A tickets in a proposal the owner approved in words. Show the proposal as a dry run and change nothing until the owner says yes. The dry run shows each ticket as `KEY (Summary)`, its released Fix Versions, the transition Merged → Done, the resolution value the transition will set, a warning that Done can fire the workflow's post-functions and automations (notifications, a parent closing, a channel post), and the undo limits (Task 1 step 9). Groups B, C and D are never transitioned by this skill. Sub-agents only read: never give a sub-agent a tool that transitions or edits an issue.

## Instructions

### Task 1: Sweep

1. Run the stuck-in-Merged query from `merged_groups.md` § Query for the projects given, with `jira_search_issues`. Page through every result; say how many tickets the query returned.
2. Save the full result to a local JSON file in `$WORK` if the host has a file system.
3. Run `node $SK/scripts/group_merged.ts <file> --today YYYY-MM-DD` to sort the tickets into Groups A, B, C and D. Without a file system or Node, apply the rules in `merged_groups.md` § Groups by hand. Versions Rosie creates are released in Jira with no release date, and the output lists them in `missingReleaseDates`. If the rmconsole MCP is available, read each one with `rmconsole_get_release_by_version` (the repo and version are the version name split at its last space), save `{"<version id>": "<tagged_at day>"}` to a file, and rerun with `--release-dates <file>`. A version with no date in Jira or rmconsole stays in Group D.
4. Run every query in the output's `remergeChecks` with `jira_search_issues`. Each returns the Group A tickets that reached Merged again after their earliest release (reopened and fixed again with the old Fix Version left on). If any come back, rerun step 3 with `--remerged KEY,KEY` so they move to Group D. A released version is proof of shipping only for work merged before it.
5. For Group B, list each unreleased Fix Version with its tickets. If the rmconsole MCP is available, check whether a later version of the same package shipped, and note it.
6. For Group D, list each ticket with its Fix Versions and the script's `reason` when it has one (no release date in Jira or rmconsole, or merged again after a release), and ask the owner whether the work shipped in the released one (a hotfix) or still waits on the unreleased one.
7. For Group C, give each ticket its likely cause from `merged_groups.md` § Group C causes. If GitHub search is available, look for the ticket key in pull request titles and note the merge and whether a later release tag contains it. Never guess a cause; write "owner to confirm" when none fits.
8. Read the Done transition for the proposal: call `jira_get_transitions` on one Group A ticket per project and issue type, and note any required fields. If it needs a resolution, put the value in the proposal for the owner to approve (Done or Fixed, whichever the transition offers); never pick one silently at apply time.
9. Build the output in the layout of `merged_groups.md` § Proposal layout: the Merged-to-Done proposal (Group A only, with the resolution and the post-function warning), then the Group B, C and D owner lists, then the counts line. State the undo limits in the proposal, before approval: moving a ticket back needs a Done → Merged transition, which many workflows don't have, and it doesn't clear the resolution Done set.
10. Ask the owner to approve the proposal. Do not apply it in the same turn it is shown.

### Task 2: Apply

1. Confirm the approval names the proposal: who approved and which tickets. Drop any ticket the approval leaves out.
2. Re-read every proposed ticket with `jira_search_issues` (`key in (KEYS)`, fields `summary, status, resolution, fixVersions`) and rerun the proposal's `remergeChecks` queries. Drop any ticket that is no longer in Merged, whose Fix Versions are no longer all released, or that reached Merged again after its release, and say which.
3. Back up before the first transition: write each remaining ticket's key, summary, status, resolution and Fix Versions to `$WORK/merged-sweep-backup-<date>.json` and show the path. With no file system, print them under "Backup" and wait for the user to confirm they saved it.
4. For each ticket in turn, right before moving it: re-read that ticket alone with `jira_search_issues` (`key = KEY AND status = Merged`), and skip it if nothing comes back. Then call `jira_get_transitions` on that ticket and take the transition id that leads to Done. That list shows what the workflow offers from the current status, not the status itself, which is why the re-read comes first. If it offers no transition to Done, or the transition needs a field or resolution the approved proposal did not name, skip the ticket and list it for the owner.
5. Transition the ticket to Done with `jira_transition_issue`, using that transition id, with the resolution the owner approved. Never choose a different resolution from an error message; skip the ticket and ask instead.
6. Verify with the query in `merged_groups.md` § Verify: it returns nothing when every moved ticket is in Done.
7. Report: the tickets moved as `KEY (Summary)`, the resolution set, the tickets dropped or skipped and why, who approved, and the backup path. Repeat the undo limits stated in the proposal. If `jira_get_transitions` on a moved ticket offers no way back to Merged, say "not undoable without a Jira admin".

## Examples

**Example 1: sweep two projects**

- Request: "Which ABC and XYZ tickets are stuck in Merged?"
- Result: The query returns 23 tickets. The script puts 6 in Group A (every Fix Version released), 9 in Group B (two Fix Versions never released), 7 in Group C (no Fix Version; 5 from a repo the user says releases without rmconsole attribution), and 1 in Group D (a released hotfix version plus an unreleased one). The skill shows the 6-ticket Merged-to-Done proposal with the resolution Done for approval, plus the Group B, C and D owner lists, and changes nothing.

**Example 2: apply an approved proposal**

- Request: "Sam approved the proposal, go ahead."
- Result: The skill re-reads the 6 tickets and drops ABC-101 (Fix flaky upload test) because someone already closed it. It saves the backup, re-reads each remaining ticket right before its move, moves the other 5 from Merged to Done with resolution Done, and runs the verify query (empty). It reports the 5 moved, the 1 dropped, and that moving them back needs a Jira admin because the workflow has no Done → Merged transition.

**Example 3: a Group B ticket**

- Request: "Just close everything in Merged."
- Result: The skill explains that only Group A has every release shipped. It proposes Group A for approval and lists Groups B, C and D for their owners, because closing them could mark unshipped work as Done.

## Quality rules

- Group A holds only tickets whose every Fix Version has `released` true and a release date (from Jira, or the rmconsole tagged date when Jira has none), and that did not reach Merged again after the earliest one.
- A ticket with Fix Versions none of which is released is in Group B; a ticket with no Fix Version is in Group C; a ticket with both released and unreleased Fix Versions, or with every version released but no release date or a later re-merge, is in Group D. No ticket is in two groups.
- A ticket whose `updated` is missing or not a date counts as too recent and is skipped: the age guard fails closed.
- The resolution a transition sets is in the approved proposal, never picked at apply time.
- Only Group A tickets appear in the Merged-to-Done proposal.
- Every ticket is re-read on its own right before it is transitioned, and only tickets still in Merged are moved.
- The backup path is shown before the first transition and again in the report.
- The verify query returns nothing after Task 2, or the report names each ticket it still returns.
- Every ticket in a proposal or report is written `KEY (Summary)`.

## Troubleshooting

- **The query returns more than one page:** page with `start_at` until the total is reached, and check the count matches before grouping.
- **`group_merged.ts` exits with code 2:** the file is not a Jira search result or array of issues. Save the raw `jira_search_issues` result again, with `fixVersions` in the fields, and rerun.
- **Fix Versions come back without `released`:** the search left the field out. Rerun the query with `fixVersions` in the field list; never treat a missing `released` as true.
- **The Done transition fails on a required field:** skip that ticket and show the owner the field and the values the transition offers. Retry only after they approve a value.
- **A `remergeChecks` query fails on `status changed`:** the Jira instance has status history turned off for that project. Move those tickets to Group D and say why; never skip the check.
- **A ticket left Merged between the proposal and the apply:** drop it and say so. Never transition it from its new status.

## Limitations

- Never transitions Group B, C or D tickets. The owner decides those.
- A move to Done may not be reversible without a Jira admin (no Done → Merged transition, and the resolution stays set).
- Never edits Fix Versions or tags releases; it says which version was never released.
- Reads rmconsole and GitHub only as evidence; never changes them.
- Covers the Merged status only. Other stuck statuses (Code Review, Ready for QA) are out of scope.

## Available Scripts

| Script | Purpose |
| --- | --- |
| [`scripts/group_merged.ts`](scripts/group_merged.ts) | Sorts a saved Jira search result into Groups A, B, C and D, skipping tickets not in Merged or updated too recently (or with no valid `updated`), and prints the re-merge query for each Group A release day |
| `scripts/package.json`, `scripts/tsconfig.json` | Module marker and strict TypeScript settings |

## Related skills

- **`tpm-release-announcements`**: drafts Coming Soon and Release Announcement messages; see [`../tpm-release-announcements/SKILL.md`](../tpm-release-announcements/SKILL.md)
- **`tpm-jira-park-epic`**: parks an epic the team wants later (Inactive, tickets kept, L2 link kept); see [`../tpm-jira-park-epic/SKILL.md`](../tpm-jira-park-epic/SKILL.md)
- **`tpm-jira-epic-description`**: drafts an epic's Scope / Done-when description and writes it after the owner approves; Task detection hands that request to it; see [`../tpm-jira-epic-description/SKILL.md`](../tpm-jira-epic-description/SKILL.md)
- **`tpm-jira-park-epic`**: parks an epic and keeps its tickets in place; Task detection hands that request to it; see [`../tpm-jira-park-epic/SKILL.md`](../tpm-jira-park-epic/SKILL.md)
- **`tpm-jira-hierarchy-scan`**: scans a project's epic hierarchy and hands Merged tickets here; see [`../tpm-jira-hierarchy-scan/SKILL.md`](../tpm-jira-hierarchy-scan/SKILL.md)
