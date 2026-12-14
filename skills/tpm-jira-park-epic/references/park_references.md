# tpm-jira-park-epic — park references

> Loaded by [SKILL.md](../SKILL.md). The procedure and its rules are there; this file holds the lookup tables and queries.

## Status meanings

Status names differ by project. Read them from `jira_get_transitions` at run time.

| Status | Status category | Means | Use to park |
| --- | --- | --- | --- |
| Inactive | Done | Parked on purpose: wanted eventually, not funded now. Tickets stay open in place. The transition sets resolution Done, so a parked epic reads as resolved in rollups | Yes |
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
- Reading: match the direction text, as the Gap Finder does: the parent is the `outwardIssue` of a link whose `type.outward` is "partly makes up", or the `inwardIssue` of a link whose `type.inward` is "partly makes up". Don't match on the link type name alone.
- Resolving the chain: from each parent outside TPMO, read its parents the same way, up to 8 hops. The walk through containers ends at the first TPMO issue reached. It is an L2 only if its issue type is Epic; an Initiative reached directly is the Gap Finder's Capability group. Then read that L2's own `Contents` parents: if one is TPMO-817, the L2 is a KTLO capability and the chain is KTLO, not a product L2. Do the same for an L2 key the user supplies.
- Creating: `jira_create_issue_link` with `issue` = the epic, `relation` = `partly makes up`, `target_issue` = the L2.
- Reversed link: delete it by id, check the `Contents` type's inward and outward text with `jira_get_link_types`, and create it again from the other side (`issue` = the L2, `target_issue` = the epic, with the phrase that makes the epic the child). Read it back; if it is still wrong, stop and tell the user to make the link by hand.

## Chain outcomes

What to do once the chain walk in SKILL.md Task 1 step 3 has finished. The walk and the 8-hop cap are in § Contents link.

| The chain reaches | Do |
| --- | --- |
| Exactly one non-KTLO TPMO **Epic** (an L2 Capability), directly or through a container | Keep that chain and add no link |
| No TPMO issue | Ask the user for the L2 it would land under. Check that the key they give is a TPMO issue of type Epic, and read its `Contents` parents the same way |
| A first TPMO issue that is not an Epic (an Initiative linked directly, or a TPMO Task or Story) | Stop and show it. Ask which L2 under that Initiative it belongs to |
| More than one L2 | Stop and ask which chain to keep |
| KTLO (TPMO-817, or an L2 whose parent is TPMO-817) | Ask the user to confirm the work is maintenance or support. If it is feature work, propose moving the link to the right L2. Never park feature work under KTLO |
| A failed parent lookup, or the 8-hop cap | Stop and say so. Never treat a chain you could not read as having no L2 |

## Undo

| Change | Undo |
| --- | --- |
| Link added | Delete the link by its id |
| Description note | Restore the description from the backup file taken before writing |
| Transition failed after the link and note landed | Delete the link by its id and restore the description from the backup, or retry the transition |
| Status to Inactive | Take the transition out of Inactive that `jira_get_transitions` lists (often a reopen transition; its target status differs by project), then move to the status recorded in the dry run if it differs. Check the resolution is cleared; if it is not, the project's Jira admin clears it |
