# tpm-jira-hierarchy-scan — process reference

> For the agent skill, see [SKILL.md](../SKILL.md).

This file links only to `SKILL.md`, the one hub that names every file under `references/`. Name a sibling reference in a code span, not a link.

**Version:** 1.1.0

---

## Purpose

Portfolio reporting depends on every team epic rolling up through a `Contents` chain to a TPMO L2 Capability and L1 Initiative. Epics drift out of that shape all the time: new epics are created with no parent, one epic ends up under two L2s, an epic closes with tickets still open, a ticket loses its epic when the epic closes. Each of these makes work invisible or double-counted in the Initiative Gap Finder and the P&T dashboards.

This skill complements the Initiative Gap Finder rather than duplicating it: the Gap Finder owns which epics are unclassified, and this skill finds the drift it does not show and proposes an L2 for the epics it lists. A scan produces an owner-assigned flag table a team can work through in a few minutes. A team audit goes deeper, looks at the whole epic population rather than the Gap Finder's window, and produces a restructure proposal the team's leads decide on.

## When to use this skill

- Weekly or monthly, as a drift check before a leads meeting.
- When the Gap Finder shows unclassified epics and the team wants to know why.
- Before a Pillar Portfolio Allocation Review, when the team's work "isn't showing up".
- After a reorganization, to confirm every moved epic landed under one L2.

Don't use it to plan a new program's hierarchy (`tpm-program-plan`). It does not park epics, close out Merged tickets or write epic descriptions; it flags stale epics for their owners to decide on.

## Why each check exists

Each check found real problems in a team cleanup of about 200 epics in 2026: epics created mid-cleanup with no parent; epics counted twice through a container epic; an epic linked up to a bug (now read from the Gap Finder); a pair of milestone siblings under different L2s; an epic closed with four tickets still open; a ticket orphaned when its epic closed; and about 30 epics with no open tickets and no recent activity. Checks that found nothing were left out. The queries and flag wording are in `scan_checks.md`.

An epic linked to both KTLO and an initiative cannot be counted as either, so the Gap Finder reports it as unclassified; the scan lists it from the Gap Finder rather than flagging it again.

## Why checks 1–5 run in a script

Checks 1–5 are mechanical: link chains, dates and counts. An agent reading Jira JSON by eye drifts between runs, miscounts hops, and spends tokens on large results. `scripts/check_hierarchy.ts` takes the saved search results and computes those checks the same way every time, with the Gap Finder's chain rules (`partly makes up` links read by direction, at most 8 hops, a direct Initiative parent first, else the first chain that resolves, KTLO looked for only when there is no initiative chain). A test compares its chains with output recorded from the Gap Finder's own `resolveEpic`. The agent still fetches the data, confirms sibling groups, proposes L2s, and assigns owners. The script never calls Jira or the network.

## Why the Gap Finder's groups are read, not computed

Unclassified, dual-linked and Capability epics are already on the Gap Finder, and `initiative epics` (in `initiative-cli`) returns them per epic with the Gap Finder's own reason. A third copy of those rules in a skill would drift from the dashboard, so the scan reads them and adds only the L2 proposal.

## Why the scan is read-only

Bulk edits made from a partial picture do damage. In one audit, an early recommendation to downgrade an L2 would have stranded fifteen active epics it was carrying. The scan and audit change nothing; relinks happen only in Task 3, from rows the user approved, under the shared write discipline in `jira_write_discipline.md`. Parking, closing and Merged clean-up stay with each epic's owner; the scan only flags them.

## Reading the results

- **Ticket counts are not capacity.** The Portfolio Allocation dashboard measures engineer capacity. Ticket counts can differ from it by more than fifteen points. Label every percentage.
- **A low Gap Finder count is not health.** The Gap Finder only sees epics active this year. Old open epics are invisible to it; the audit counts them.
- **One overloaded L2 is more likely than many orphans.** The audit playbook in `audit_playbook.md` covers this and the other traps.

The steps, approval and pass/fail rules are in [SKILL.md](../SKILL.md): see Instructions, Write gate, and Quality rules. They are stated once, there.

## Common failure modes

| Failure | What happens | Prevention |
| --- | --- | --- |
| Chain stops at the first non-TPMO epic | A correctly linked epic is flagged as Not linked to an L2 | Follow the chain up to 8 hops |
| Cloud-style JQL on Jira Server | `parent` returns a 400 for epics | Use `"Epic Link"` or `cf[13721]` |
| Inactive epics flagged as closed with open tickets | Parked work gets re-flagged every run | Skip Inactive in checks 3 and 5 |
| Container chains flagged as double counts | Valid structure gets churned | Flag only when the epic also has a direct TPMO link |
| Ticket counts quoted as capacity | Leaders act on the wrong number | Label every percentage as a ticket count |
| Gap Finder count read as the whole project | Old work stays invisible | Compare it with all open epics in the audit |
| Relink applied from a stale scan | Someone's newer link is overwritten | Re-read before writing in Task 3 |

## Related skills

- `tpm-program-plan`: maps a new program's workstreams onto L2 and L3 epics
- `tpm-sprint-review-slide`: walks epics up to their L2 with the same wording and KTLO rule
- `tpm-jira-park-epic`: parks the stale epics check 5 flags, after its own dry run
- `tpm-jira-merged-sweep`: closes out tickets stuck in Merged
- `tpm-jira-epic-description`: drafts Scope / Done-when for epics with thin descriptions

## Changelog

| Version | Date | Author | Changes |
| --- | --- | --- | --- |
| 1.1.0 | 2026-12-11 | TPM Skills Repository | Epics, parents, children, changelog and exceptions files with an entry that is not an object (or an exception without a string key) now exit with an input error naming the entry, instead of failing later; a non-Error throw is named in the error message |
| 1.0.0 | 2026-12-10 | TPM Skills Repository | Initial release, with `scripts/check_hierarchy.ts` for checks 1–5. Unclassified, dual-linked and Capability epics come from `initiative epics` or the Gap Finder project report. |
