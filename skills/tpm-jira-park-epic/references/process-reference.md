# tpm-jira-park-epic — process reference

> For the agent skill, see [SKILL.md](../SKILL.md).

This file links only to `SKILL.md`, the one hub that names every file under `references/`. Name a sibling reference in a code span, not a link.

**Version:** 1.0.4

---

## Purpose

Teams carry epics they want eventually but aren't funding now. Left open, those epics show up in every hygiene scan and Gap Finder report as stale or unclassified work, and they muddy what the team is actually planning. Declining them loses tickets someone still wants. Parking them in KTLO overstates the team's KTLO share in portfolio allocation. IceBox looks like a holding pen but is a To Do status, so every report still counts the epic as open.

This skill gives one consistent way to park that work: set the epic to Inactive, keep its tickets, link it to the L2 Capability it would land under, and leave a note saying who parked it, why, and when to revisit. The deliverable is the parked epic plus a short report with the link id and undo steps.

## When to use this skill

- A priority call drops an epic for now, but the team expects to pick it back up.
- A hygiene scan or the Initiative Gap Finder flags an old epic whose tickets are still worth keeping.
- Quarterly planning revisits parked epics, and one comes back into active work (unpark).

Don't use it when nobody wants the work: decline it instead. Don't use it to restructure a program's hierarchy: that's `tpm-program-plan`.

## Why each rule exists

- **Inactive, not IceBox.** Inactive is a Done-category status, so open-epic scans and the Gap Finder skip it, while its tickets stay open under it. IceBox is To Do category and stays in every count. The status table and the Gap Finder exclusion list are in `park_references.md`.
- **Link the L2 even though the Gap Finder ignores Inactive.** The link records where the work belongs, so a reopened epic counts in the right place the day it comes back, and a planning review can list parked work by Capability.
- **No KTLO holding pen.** KTLO is a capacity category. An epic that rolls up to KTLO counts toward the team's maintenance share in portfolio allocation, whatever its status when it is reopened.
- **Resolve the chain before linking.** An epic can already reach an L2 through a container epic. Adding a direct L2 link then counts it under two parents, and the Gap Finder picks whichever it reads first. So the skill walks up first, and adds a link only when no L2 is reached.
- **An L2 is a TPMO Epic.** Linking an epic straight to an Initiative puts it in the Gap Finder's Capability group, not under an L2. A TPMO Task or Story is a dead end. A TPMO Epic whose own parent is TPMO-817 is a KTLO capability, so the skill reads the L2's parents too before treating it as a product L2.
- **Parking only, never declining.** Declining is a bulk ticket write with no plain undo, so it stays an explicit action the user takes in Jira. The skill stops and points there when nobody wants the work.
- **Unpark gets the same safeguards.** Reopening rewrites the description and changes the status, so it has its own dry run, backup, re-read and round-trip check. It checks the resolution is cleared after reopening, because some workflows leave resolution Done set.
- **Link, then note, then status.** Closing the epic last means a failed link or note leaves it open and visible rather than parked with no parent or explanation. If the status change is what fails, the epic carries the note and link but stays open; the skill stops and offers retry or undo.
- **Check the description round trip.** The note goes in by writing the whole description back. If the read came back in another format, or dropped macros or tables, that write would silently rewrite the epic. Comparing the text below the note with the backup catches it.
- **Dry run and re-read.** Jira state changes under review: in one cleanup, teams closed dozens of epics while a review sheet was out. Re-reading right before writing catches that.
- **The note.** "Parked by whom, why, revisit when" lets a planning review decide each epic quickly instead of re-litigating it.

The exact steps, approval, and pass/fail rules are in [SKILL.md](../SKILL.md): see Instructions, Write gate, and Quality rules. They are stated once, there.

## Running a parked-work review

At quarterly planning, list parked epics with the planning-review query in `park_references.md` § Queries. For each one, either unpark it (Task 2) or decline it. An epic parked for two planning cycles with no change is a decline candidate.

## Common failure modes

| Failure | What happens | Prevention |
| --- | --- | --- |
| Parked in IceBox | The epic still counts as open and unclassified | The skill refuses IceBox. If `jira_get_transitions` offers no Inactive, it stops, lists the statuses offered, and suggests the Jira admin add Inactive |
| Parked under KTLO | Feature work inflates the team's KTLO share | The skill asks for confirmation on any KTLO parent |
| Two L2 parents | When the epic is reopened, the Gap Finder counts it under whichever chain it reads first, so it can land in the wrong allocation | The skill stops and asks which parent to keep |
| Tickets closed with the epic | Work someone wanted is lost | The skill never touches tickets while parking |
| Epic edited during review | The write overwrites someone's change | Re-read right before writing; ask again if the description, status or links changed |
| Direct L2 link on an epic already under a container | The epic counts under two parents | Resolve the chain first; link only when no L2 is reached |
| Description rewritten on the way back | Macros, tables or markup lost | Read as wiki markup; compare the text below the note with the backup |
| Transition fails after link and note | Open epic with a new parent and a parked note | Stop; retry the transition or undo the link and note |
| Link created backwards | The L2 appears as the child | Read the link back; check the direction text with `jira_get_link_types` and recreate it from the other side |
| L2 under KTLO taken as a product L2 | Feature work parks under KTLO without anyone confirming | Read the L2's own parents; an L2 under TPMO-817 is KTLO and needs confirmation |
| Reopen leaves resolution Done | The epic is open but rollups read it as resolved | Unpark checks resolution and resolution date are empty and stops if not |
| No note | Nobody remembers why it was parked | The note is a quality rule, not optional |

## Related skills

- `tpm-program-plan`: maps a program's workstreams onto L2 and L3 epics; use it to decide where a new epic belongs before parking or reopening it
- `tpm-jira-merged-sweep`: closes out tickets stuck in Merged, a different cleanup from parking an epic
- `tpm-jira-epic-description`: drafts an epic's Scope / Done-when; parking adds only the Parked note and keeps the rest of the description
- `tpm-jira-hierarchy-scan`: flags stale epics as park candidates; parking them runs through this skill

## Changelog

| Version | Date | Author | Changes |
| --- | --- | --- | --- |
| 1.0.4 | 2026-12-14 | TPM Skills Repository | SKILL.md trimmed to 14,384 characters (was 14,991 of 15,000): the step 3 chain outcomes moved to a new park_references.md § Chain outcomes table, keeping the KTLO and unreadable-chain stops in SKILL.md; no behavior change. |
| 1.0.3 | 2026-12-11 | TPM Skills Repository | Hands hierarchy scans to tpm-jira-hierarchy-scan; Related skills merged into one line and the open-children fallback folded into step 2, to stay under the SKILL.md cap. |
| 1.0.2 | 2026-12-11 | TPM Skills Repository | Hands off epic descriptions to tpm-jira-epic-description; the no-Inactive example moved to the failure-modes table. |
| 1.0.1 | 2026-12-11 | TPM Skills Repository | Hands off Merged tickets to tpm-jira-merged-sweep; the reversed-link fix moved to park_references.md; write discipline wrapped in shared-block markers. |
| 1.0.0 | 2026-12-10 | TPM Skills Repository | Initial release. |
