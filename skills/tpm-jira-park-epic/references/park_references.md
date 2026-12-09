# tpm-jira-park-epic — park references

> Loaded by [SKILL.md](../SKILL.md). The procedure and its rules are there; this file holds the lookup tables and queries.

## Status meanings

Status names differ by project. Read them from `jira_get_transitions` at run time.

| Status | Status category | Means | Use to park |
| --- | --- | --- | --- |
| Inactive | Done | Parked on purpose: wanted eventually, not funded now. Tickets stay open in place | Yes |
| Declined | Done | Won't do | No |
| Done | Done | Shipped | No |
| IceBox | To Do | Not started; still counted as open by every report and scan | No |
| Backlog | To Do | Open, not started | No |

## Gap Finder exclusions

The Initiative Gap Finder (Workiva/tpm-utility-apps, `apps/initiative-gap-finder`) drops an epic from its counts when its status or resolution is any of:

`Won't Do`, `No Action`, `Duplicate`, `Inactive`, `Stale`, `Rejected`, `Declined`, `Won't Fix`, `Avoided`, `Transferred`

IceBox is not in the list, so an epic parked in IceBox still counts as open and, with no L2, as unclassified. An Inactive epic drops out of the Gap Finder; the L2 link is there so it comes back under the right heading when it is reopened.

The Gap Finder counts an epic linked to both KTLO (TPMO-817 or a capability below it) and a product initiative as unclassified.

## Queries

- **Open children of an epic:** `"Epic Link" = KEY AND resolution = Unresolved`. Fields: `summary, status`. Fallback where `"Epic Link"` fails: `parent = KEY AND resolution = Unresolved`.
- **Verify a park:** `key in (KEYS) AND status != Inactive` returns nothing.
- **Find parked epics for a planning review:** `project = PROJ AND issuetype = Epic AND status = Inactive ORDER BY updated ASC`.

## Contents link

- Link type `Contents`: the child "partly makes up" the parent; the parent "is made up of" the child. On the Workiva site its id is 10071; resolve it with `jira_get_link_types` if a call fails.
- Reading: on the epic's `issuelinks`, the parent appears on a `Contents` link with `outwardIssue` set.
- Creating: `jira_create_issue_link` with `issue` = the epic, `relation` = `partly makes up`, `target_issue` = the L2.

## Undo

| Change | Undo |
| --- | --- |
| Link added | Delete the link by its id |
| Description note | Restore the description from the backup taken before writing |
| Status to Inactive | Transition back to the status recorded in the dry run |
