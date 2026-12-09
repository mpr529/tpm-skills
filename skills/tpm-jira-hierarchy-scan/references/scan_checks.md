# tpm-jira-hierarchy-scan — scan checks

> Loaded by [SKILL.md](../SKILL.md). The procedure and rules are there; this file holds the queries, logic and flag wording.

All queries are Jira Server JQL. `P` stands for `project in (<the keys the user gave>)`. Request only the fields listed: full issues are large.

## Jira facts

- An L2 is a TPMO issue of type Epic. An L1 is a TPMO issue of type Initiative.
- The upward link is link type `Contents`, id 10071: the child "partly makes up" the parent. On a child's `issuelinks`, the parent is the `outwardIssue` of a `Contents` link. There is no link type named "Partly Makes Up".
- `TPMO-817` is the KTLO L1. A chain that reaches it is KTLO.
- Epic children: `"Epic Link" = KEY` or `cf[13721] = KEY`. `parent` returns a 400 for epics on Jira Server. Child counts include every project and status; say which convention was used.

## Gap Finder rules

The Initiative Gap Finder (Workiva/tpm-utility-apps, `apps/initiative-gap-finder`) counts an epic when it was created this year and is still open, or when at least one child was completed this year. It drops an epic whose status or resolution is any of:

`Won't Do`, `No Action`, `Duplicate`, `Inactive`, `Stale`, `Rejected`, `Declined`, `Won't Fix`, `Avoided`, `Transferred`

It places each counted epic in one group by walking `partly makes up` links upward, at most 8 hops, through any project or issue type:

- **Initiative:** the chain reaches a TPMO issue of type Initiative other than TPMO-817, through an L2. A legacy fallback also counts an epic carrying one of the 2025 initiative labels.
- **Capability:** the epic itself links directly to the Initiative, with no L2 between. A direct Initiative parent wins over any other chain.
- **KTLO:** the chain reaches TPMO-817.
- **Unclassified:** no chain within 8 hops, or chains to both KTLO and another initiative.

Unclassified and Capability together are the "incorrectly mapped" share, against a 2% goal. With several non-KTLO parents, the first parent in link order that resolves wins and the rest are ignored, so the Gap Finder neither flags nor double-counts that epic; portfolio allocation can still count it under the wrong L2. A container epic and its children are each counted as separate epics.

## Checks

Checks 1–7 cover what the Gap Finder does not show. Check 8 proposes an L2 for epics the Gap Finder already lists as unclassified; the Gap Finder stays the source of truth for which epics those are.

| # | Check | Flag | Suggested action |
| --- | --- | --- | --- |
| 1 | Epic counted twice | Counted under two L2s, or via CONTAINER and directly | Keep one link; change a container link to Related |
| 2 | Parent is not an L2 | Linked up to a TYPE, or directly to the Initiative (the Gap Finder's Capability group, counted as incorrectly mapped) | Link under the right L2 instead |
| 3 | KTLO and initiative both | Linked to both KTLO and L2; the Gap Finder counts it as unclassified | Keep one link |
| 4 | Sibling epics split across L2s | A is under L2-1, its sibling B is under L2-2 | Confirm which L2 is right; move one |
| 5 | Closed epic still holding open tickets | Closed DATE as STATUS with N open tickets | Move the tickets to a live epic, or close them |
| 6 | Ticket that lost its epic | Lost its epic when EPIC closed on DATE | Re-home under the best-guess epic |
| 7 | Stale open epic | No open tickets, or all open tickets untouched 90 days | Close as Done, or park it (tpm-jira-park-epic), or decline |
| 8 | Best-guess L2 for an unclassified epic | Not linked to an L2 | Link under the best-guess L2, KTLO if it is maintenance, or owner to choose |

### 1. Epic counted twice

- **Query:** `P AND issuetype = Epic AND resolution = Unresolved`. Fields: `summary, status, resolution, resolutiondate, updated, created, issuetype, assignee, issuelinks`, the fields `check_hierarchy.ts` reads. Checks 2–4, 7 and 8 reuse these results.
- **Logic:** resolve each chain. Flag an epic with more than one TPMO parent: the Gap Finder silently counts it under whichever chain it reads first, so the allocation it lands in is arbitrary. Flag an epic with a `Contents` parent that is a team epic which itself reaches TPMO, when the epic also has a direct TPMO parent. A chain through a container to TPMO with no direct TPMO link is valid.

### 2. Parent is not an L2

- **Logic:** flag an epic whose `Contents` parent is a Bug, Story or Task. Also flag a delivery epic whose `Contents` parent is a TPMO Initiative: the Gap Finder puts it in its Capability group, which counts toward the incorrectly mapped share.

### 3. KTLO and initiative both

- **Logic:** flag an epic whose resolved chains reach TPMO-817 and another TPMO initiative. Explain in the flag that the Gap Finder counts it as unclassified until one link is removed.

### 4. Sibling epics split across L2s

- **Logic:** group epics whose summaries differ only by a milestone suffix (`: prod_mvp` / `: prod`, `M<n>`, `Phase <n>`). Flag a group whose members reach different L2s. It is sometimes intentional, so the owner decides.

### 5. Closed epic still holding open tickets

- **Query:** `P AND issuetype = Epic AND resolved >= -35d`, with the same fields as check 1; save it in the same epics file. Then `"Epic Link" in (KEYS) AND resolution = Unresolved` for every scanned epic, open or resolved, in batches of 100 keys. Fields: `summary, status, resolution, updated, issuetype, customfield_13721`. Checks 5 and 7 share this children file.
- **Logic:** skip Inactive epics: Inactive means parked, with tickets kept on purpose. Skip listed exceptions. Report the open children by status.

### 6. Ticket that lost its epic

- **Query:** `P AND issuetype != Epic AND resolution = Unresolved AND "Epic Link" is EMPTY AND updated >= -35d`. Pull `changelog` for these tickets only.
- **Logic:** flag a ticket whose changelog shows an Epic Link that was cleared, or that pointed to an epic now resolved. Never flag a ticket that never had an epic.

### 7. Stale open epic

- **Query:** none of its own. It uses the check 1 epics and the children file from check 5; `check_hierarchy.ts` applies the 60-day and 90-day rules. Don't pre-filter with `updated <= -60d`: December year buckets are flagged however recently they were updated.
- **Logic:** 0 open children → "Close as Done?". All open children in Backlog or New with no update in 90 days → "Park it?" and hand off to `tpm-jira-park-epic`. Skip year buckets (a year or 🪣 in the summary) until December. In December, flag every open bucket for this year or an earlier one, however recently it was updated: "Year bucket still open in December with N open tickets", action "Close before cloning the next year's bucket". A bucket cloned from last year's inherits its open-ticket and created-date problems.

### 8. Best-guess L2 for an unclassified epic

- **Input:** the epics the user lists from the Gap Finder, or the epics in check 1's results whose chain reaches no TPMO issue. Do not compute org-wide unclassified counts; the Gap Finder owns those.
- **Logic:** the best guess is an L2 that sibling epics with similar names already reach. If none exists, write "owner to choose".

## Audit queries (Task 2)

- **All open epics:** `project = PROJ AND issuetype = Epic AND resolution = Unresolved`. Fields: `summary, status, created, updated, labels, issuelinks, assignee`.
- **Outside the Gap Finder window:** the same, plus `AND created < startOfYear()`.
- **Tickets with no epic:** `project = PROJ AND issuetype in (Story, Task, Bug, Spike) AND resolution = Unresolved AND "Epic Link" is EMPTY`. Fields: `issuetype, status, assignee, created`.
- **Label-only epics:** open epics with no `Contents` chain to TPMO but at least one label. Split programme labels from calendar-quarter tags such as `2023Q1`, which count as unclassified.
