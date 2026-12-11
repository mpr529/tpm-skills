# tpm-jira-hierarchy-scan — scan checks

> Loaded by [SKILL.md](../SKILL.md). The procedure and rules are there; this file holds the queries, logic and flag wording.

All queries are Jira Server JQL. `P` stands for `project in (<the keys the user gave>)`. Request only the fields listed: full issues are large.

## Jira facts

- An L2 is a TPMO issue of type Epic. An L1 is a TPMO issue of type Initiative.
- The upward link is link type `Contents`, id 10071: the child "partly makes up" the parent. Read a link by its direction text, as the Gap Finder does: on a child's `issuelinks`, the parent is the `outwardIssue` when the type's `outward` text is "partly makes up", or the `inwardIssue` when its `inward` text is. On Workiva's Jira the outward text is "partly makes up" and the inward text "is made up of". There is no link type named "Partly Makes Up".
- `TPMO-817` is the KTLO L1. A chain that reaches it is KTLO.
- Epic children: `"Epic Link" = KEY` or `cf[13721] = KEY`. `parent` returns a 400 for epics on Jira Server. Child counts include every project and status; say which convention was used.

## Gap Finder rules

The Initiative Gap Finder (Workiva/tpm-utility-apps, `apps/initiative-gap-finder`) counts an epic when it was created this year and is still open, or when at least one child was completed this year. It drops an epic whose status or resolution is any of:

`Won't Do`, `No Action`, `Duplicate`, `Inactive`, `Stale`, `Rejected`, `Declined`, `Won't Fix`, `Avoided`, `Transferred`

It places each counted epic in one group by walking `partly makes up` links upward, at most 8 hops, through any project or issue type. It looks for an Initiative with KTLO ignored first, then for KTLO only when there is none:

- **Initiative:** the chain reaches a TPMO issue of type Initiative other than TPMO-817, through an L2. A legacy fallback also counts an epic carrying one of the 2025 initiative labels.
- **Capability:** the epic itself links directly to the Initiative, with no L2 between. A direct Initiative parent wins over any other chain.
- **KTLO:** the chain reaches TPMO-817.
- **Unclassified:** no chain within 8 hops, or chains to both KTLO and another initiative.

Unclassified and Capability together are the "incorrectly mapped" share, against a 2% goal. With several non-KTLO parents, the first parent in link order that resolves wins and the rest are ignored, so the Gap Finder neither flags nor double-counts that epic; portfolio allocation can still count it under the wrong L2. A container epic and its children are each counted as separate epics.

## The Gap Finder's incorrectly mapped epics

The Gap Finder already reports these, so the scan reads them and never recomputes them:

- **Unclassified:** no chain to an Initiative or KTLO, including an epic linked up to a Bug, Story or Task, or linked to nothing ("Not linked to an L2").
- **Dual-linked:** linked to both KTLO and another initiative. The Gap Finder counts it as unclassified.
- **Capability:** linked directly to an Initiative with no L2 between.

**Source, in order:**

1. `initiative epics <PROJECT>... --json` from `initiative-cli` (Workiva/tpm-utility-apps, `apps/initiative-cli`), when it is installed. It runs the Gap Finder's own classification with the user's token. Take the rows whose `group` is `unclassified` or `capability`. Each one carries `reason` (`no_upward_link`, `no_initiative_in_chain`, `depth_exceeded`, `cycle`, `lookup_failed`, `dual_linked`), its `chain`, and `explanation`, a sentence naming where the chain breaks, on versions that have it. `counts` gives the project totals and the incorrectly mapped share.
2. Otherwise, the Gap Finder project report for each project: its Unclassified and Capability tables, and the **Why** column. Ask the user to paste them, or to list the keys.

List each epic as `KEY (Summary)` with its reason, and the explanation when there is one. The best guess for an L2 is one that sibling epics with similar names already reach; if none exists, write "owner to choose". Never compute org-wide unclassified counts; the Gap Finder owns those.

## Checks

Checks 1–5 cover what the Gap Finder does not show.

| # | Check | Flag | Suggested action |
| --- | --- | --- | --- |
| 1 | Epic counted twice | Counted under two L2s, or via CONTAINER and directly | Keep one link; change a container link to Related |
| 2 | Sibling epics split across L2s | A is under L2-1, its sibling B is under L2-2 | Confirm which L2 is right; move one |
| 3 | Closed epic still holding open tickets | Closed DATE as STATUS with N open tickets | Move the tickets to a live epic, or close them |
| 4 | Ticket that lost its epic | Lost its epic when EPIC closed on DATE | Re-home under the best-guess epic |
| 5 | Stale open epic | No open tickets, or all open tickets untouched 90 days | Close as Done, or park it (`tpm-jira-park-epic`), or decline |

`check_hierarchy.ts` reports `checksRun`: checks 3 and 5 need the children file, and check 4 the changelog file. A check missing from `checksRun` was not run; it is not clean.

### 1. Epic counted twice

- **Query:** `P AND issuetype = Epic AND resolution = Unresolved`. Fields: `summary, status, resolution, resolutiondate, updated, created, issuetype, assignee, issuelinks`, the fields `check_hierarchy.ts` reads. Checks 2 and 5 reuse these results.
- **Logic:** only L2 parents count: TPMO issues that are not an Initiative and do not reach KTLO. Flag an epic with more than one L2 parent: the Gap Finder silently counts it under whichever chain it reads first, so the allocation it lands in is arbitrary. Flag an epic with a direct L2 parent and a `Contents` parent that is a team epic which itself reaches TPMO. A chain through a container to TPMO with no direct TPMO link is valid. A direct Initiative parent or a KTLO plus initiative pair is the Gap Finder's to report.

### 2. Sibling epics split across L2s

- **Logic:** group epics whose summaries differ only by a milestone suffix (`: prod_mvp` / `: prod`, `M<n>`, `Phase <n>`). Flag a group whose members reach different L2s. An epic linked straight to an Initiative or to KTLO has no L2 and is left out of the comparison. It is sometimes intentional, so the owner decides.

### 3. Closed epic still holding open tickets

- **Query:** `P AND issuetype = Epic AND resolved >= -35d`, with the same fields as check 1; save it in the same epics file. Then `"Epic Link" in (KEYS) AND resolution = Unresolved` for every scanned epic, open or resolved, in batches of 100 keys. Fields: `summary, status, resolution, updated, issuetype, customfield_13721`. Checks 3 and 5 share this children file.
- **Logic:** skip Inactive epics: Inactive means parked, with tickets kept on purpose. Skip listed exceptions. Report the open children by status.

### 4. Ticket that lost its epic

- **Query:** `P AND issuetype != Epic AND resolution = Unresolved AND "Epic Link" is EMPTY AND updated >= -35d`. Pull `changelog` for these tickets only.
- **Logic:** flag a ticket whose changelog shows an Epic Link that was cleared, or that pointed to an epic now resolved. Never flag a ticket that never had an epic.

### 5. Stale open epic

- **Query:** none of its own. It uses the check 1 epics and the children file from check 3; `check_hierarchy.ts` applies the 60-day and 90-day rules. Don't pre-filter with `updated <= -60d`: December year buckets are flagged however recently they were updated.
- **Logic:** 0 open children → "Close as Done?". All open children in Backlog or New with no update in 90 days → "Park it? (tpm-jira-park-epic)"; the scan never parks it itself. Skip year buckets until December. A year bucket has the bucket's shape: a 🪣, a summary that starts with the year ("2026 Support Bucket"), or one that ends with it in parentheses, after a dash or bar, or after "for" or "in" ("Tech Debt (2026)"). A year mid-summary ("Java 2025 LTS migration") or a quarter ("Q1 2026") is not a bucket. In December, flag every open bucket for this year or an earlier one, however recently it was updated: "Year bucket still open in December with N open tickets", action "Close before cloning the next year's bucket". A bucket for a later year is skipped, never flagged as stale. A bucket cloned from last year's inherits its open-ticket and created-date problems.

## Relink actions (Task 3)

Each suggested action that changes links maps to these writes. Any other action is for the owner to make by hand.

| Action | Writes, in order |
| --- | --- |
| Link under an L2 | `jira_create_issue_link` (`issue` = the epic, `relation` = `partly makes up`, `target_issue` = the L2) |
| Keep one link (two L2 parents, or a container and a direct L2) | Delete each link the owner chose to drop, by its link id, with `jira_delete_issue_link` |
| Change the container link to Related | `jira_create_issue_link` (`issue` = the epic, `relation` = `relates to`, `target_issue` = the container), then delete the old `Contents` link by id |
| Move to the right L2 | `jira_create_issue_link` to the new L2 (`relation` = `partly makes up`), then `jira_delete_issue_link` on the old link's id |

Read each link id from the epic's `issuelinks` in the re-read right before the write, never from the scan's saved results.

## Audit queries (Task 2)

- **All open epics:** `project = PROJ AND issuetype = Epic AND resolution = Unresolved`. Fields: `summary, status, created, updated, labels, issuelinks, assignee`.
- **Outside the Gap Finder window:** the same, plus `AND created < startOfYear()`.
- **Tickets with no epic:** `project = PROJ AND issuetype in (Story, Task, Bug, Spike) AND resolution = Unresolved AND "Epic Link" is EMPTY`. Fields: `issuetype, status, assignee, created`.
- **Label-only epics:** open epics with no `Contents` chain to TPMO but at least one label. Split programme labels from calendar-quarter tags such as `2023Q1`, which count as unclassified.
