---
name: tpm-jira-merged-sweep
description: >-
  Triggers: "stuck in Merged", "merged to done sweep", "/tpm-jira-merged-sweep". Proposes closing
  shipped Merged tickets. Not for: epic hygiene.
metadata:
  author: TPM Skills Repository <tech-pmo@workiva.com>
  tags: [tpm, jira, merged, done, fix-version, hygiene, rmconsole]
  version: "1.0.0"
  updated: "2026-12-09"
---

# tpm-jira-merged-sweep

Full human context, the reasoning behind the groups, and failure modes: [process-reference.md](references/process-reference.md). The group rules, the JQL, the Group C causes, and the proposal layout: [merged_groups.md](references/merged_groups.md). Safe-write rules shared by every Jira-writing skill: [jira_write_discipline.md](references/jira_write_discipline.md). Read `merged_groups.md` before the first Jira call and `jira_write_discipline.md` before applying anything.

## Purpose

- Finds Jira tickets stuck in the Merged status, sorts them into three groups by their Fix Version, and builds a Merged-to-Done proposal for the tickets whose release already shipped. After the owner approves the proposal, moves those tickets to Done and verifies the change.
- Merged sits in the In Progress status category with no resolution, so every rollup, burndown and epic progress bar counts these tickets as open work. For engineering managers, TPMs and team leads cleaning up before planning, a sprint close, or an initiative review.
- Other phrases that run it: "tickets stuck in Merged", "close out merged tickets", "merged tickets that shipped", "clean up Merged".

## Task detection

| If the user wants to… | Do |
| --- | --- |
| Find tickets stuck in Merged and propose which to close | Task 1: Sweep |
| Apply a Merged-to-Done proposal the owner approved | Task 2: Apply |
| Find epics with no L2, closed epics with open tickets, or stale epics | Hand off to `tpm-jira-hierarchy-scan` |
| Park an epic the team is not funding now | Hand off to `tpm-jira-park-epic` |
| Draft a Coming Soon or Release Announcement | Hand off to `tpm-release-announcements` |

## Prerequisites

- The **Atlassian MCP** with Jira read access (`jira_search_issues`, `jira_get_transitions`) for Task 1, and write access (`jira_transition_issue`) for Task 2. Claude Code names them `mcp__atlassian__<tool>`.
- The Jira project keys to sweep. Ask for them when the request names only a team.
- Node 26 or newer to run `scripts/group_merged.ts`. Without it, apply the group rules in `merged_groups.md` by hand and say so.
- Optional, read-only evidence for Groups B and C: the rmconsole MCP (release by version, release contents) and GitHub search. Without them, list those tickets for the owner to check.
- Optional: the repos that release without rmconsole attribution, from the user. They explain most Group C tickets.

## Write gate

Writes to **Jira** only in Task 2, and only for the Group A tickets in a proposal the owner approved in words. Show the proposal as a dry run (each ticket as `KEY (Summary)`, its released Fix Version, and the transition Merged → Done) and change nothing until the owner says yes. Groups B and C are never transitioned by this skill. Sub-agents only read: never give a sub-agent a tool that transitions or edits an issue.

## Instructions

### Task 1: Sweep

1. Run the stuck-in-Merged query from `merged_groups.md` § Query for the projects given, with `jira_search_issues`. Page through every result; say how many tickets the query returned.
2. Save the full result to a local JSON file if the host has a file system.
3. Run `node scripts/group_merged.ts <file> --today YYYY-MM-DD` to sort the tickets into Group A, Group B and Group C. Without a file system or Node, apply the rules in `merged_groups.md` § Groups by hand.
4. For Group B, list each unreleased Fix Version with its tickets. If the rmconsole MCP is available, check whether a later version of the same package shipped, and note it.
5. For Group C, give each ticket its likely cause from `merged_groups.md` § Group C causes. If GitHub search is available, look for the ticket key in pull request titles and note the merge and whether a later release tag contains it. Never guess a cause; write "owner to confirm" when none fits.
6. Build the output in the layout of `merged_groups.md` § Proposal layout: the Merged-to-Done proposal (Group A only), then the Group B and Group C owner lists, then the counts line.
7. Ask the owner to approve the proposal. Do not apply it in the same turn it is shown.

### Task 2: Apply

1. Confirm the approval names the proposal: who approved and which tickets. Drop any ticket the approval leaves out.
2. Re-read every proposed ticket with `jira_search_issues` (`key in (KEYS)`). Drop any ticket that is no longer in Merged or whose Fix Version is no longer released, and say which.
3. Call `jira_get_transitions` on one ticket per project and find the transition whose `to_status` is Done. If a project has none, stop for that project and list the statuses it offers.
4. Transition each remaining ticket to Done with `jira_transition_issue`. If the transition needs a resolution, use the resolution named Done or Fixed from the error, and say which.
5. Verify with the query in `merged_groups.md` § Verify: it returns nothing when every ticket moved.
6. Report: the tickets moved as `KEY (Summary)`, the tickets dropped and why, who approved, and the undo step (transition back to Merged).

## Examples

**Example 1: sweep two projects**

- Request: "Which ABC and XYZ tickets are stuck in Merged?"
- Result: The query returns 23 tickets. The script puts 7 in Group A (released Fix Version), 9 in Group B (two Fix Versions never released), and 7 in Group C (no Fix Version; 5 from a repo the user says releases without rmconsole attribution). The skill shows the 7-ticket Merged-to-Done proposal for approval and the Group B and C owner lists, and changes nothing.

**Example 2: apply an approved proposal**

- Request: "Sam approved the proposal, go ahead."
- Result: The skill re-reads the 7 tickets, drops ABC-101 (Fix flaky upload test) because someone already closed it, moves the other 6 from Merged to Done, runs the verify query (empty), and reports the 6 moved, the 1 dropped, and the undo step.

**Example 3: a Group B ticket**

- Request: "Just close everything in Merged."
- Result: The skill explains that only Group A has a shipped release. It proposes Group A for approval and lists Group B and C for their owners, because closing them could mark unshipped work as Done.

## Quality rules

- Group A holds only tickets with at least one Fix Version whose `released` is true.
- A ticket with Fix Versions none of which is released is in Group B; a ticket with no Fix Version is in Group C. No ticket is in two groups.
- Only Group A tickets appear in the Merged-to-Done proposal.
- Every ticket is re-read right before it is transitioned, and only tickets still in Merged are moved.
- The verify query returns nothing after Task 2, or the report names each ticket it still returns.
- Every ticket in a proposal or report is written `KEY (Summary)`.

## Troubleshooting

- **The query returns more than one page:** page with `start_at` until the total is reached, and check the count matches before grouping.
- **`group_merged.ts` exits with code 2:** the file is not a Jira search result or array of issues. Save the raw `jira_search_issues` result again, with `fixVersions` in the fields, and rerun.
- **Fix Versions come back without `released`:** the search left the field out. Rerun the query with `fixVersions` in the field list; never treat a missing `released` as true.
- **The Done transition fails on a required field:** read the error, use the resolution it names (Done or Fixed), and retry that ticket once.
- **A ticket left Merged between the proposal and the apply:** drop it and say so. Never transition it from its new status.

## Limitations

- Never transitions Group B or Group C tickets. The owner decides those.
- Never edits Fix Versions or tags releases; it says which version was never released.
- Reads rmconsole and GitHub only as evidence; never changes them.
- Covers the Merged status only. Other stuck statuses (Code Review, Ready for QA) are out of scope.

## Available Scripts

| Script | Purpose |
| --- | --- |
| [`scripts/group_merged.ts`](scripts/group_merged.ts) | Sorts a saved Jira search result into Group A, B and C, skipping tickets not in Merged or updated too recently |
| `scripts/package.json`, `scripts/tsconfig.json` | Module marker and strict TypeScript settings |

## Related skills

- **`tpm-jira-hierarchy-scan`**: finds epic hierarchy problems (no L2, closed epics with open tickets, stale epics); see [`../tpm-jira-hierarchy-scan/SKILL.md`](../tpm-jira-hierarchy-scan/SKILL.md)
- **`tpm-jira-park-epic`**: parks an unfunded epic as Inactive under its L2; see [`../tpm-jira-park-epic/SKILL.md`](../tpm-jira-park-epic/SKILL.md)
- **`tpm-release-announcements`**: drafts Coming Soon and Release Announcement messages; see [`../tpm-release-announcements/SKILL.md`](../tpm-release-announcements/SKILL.md)
