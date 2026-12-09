# tpm-jira-park-epic — process reference

> For the agent skill, see [SKILL.md](../SKILL.md).

This file links only to `SKILL.md`, the one hub that names every file under `references/`. Name a sibling reference in a code span, not a link.

**Version:** 1.0.0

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
- **Link, then note, then status.** Closing the epic last means a failed link or note leaves it open and visible rather than parked with no parent or explanation.
- **Dry run and re-read.** Jira state changes under review: in one cleanup, teams closed dozens of epics while a review sheet was out. Re-reading right before writing catches that.
- **The note.** "Parked by whom, why, revisit when" lets a planning review decide each epic quickly instead of re-litigating it.

The exact steps, approval, and pass/fail rules are in [SKILL.md](../SKILL.md): see Instructions, Write gate, and Quality rules. They are stated once, there.

## Running a parked-work review

At quarterly planning, list parked epics with the planning-review query in `park_references.md` § Queries. For each one, either unpark it (Task 2) or decline it. An epic parked for two planning cycles with no change is a decline candidate.

## Common failure modes

| Failure | What happens | Prevention |
| --- | --- | --- |
| Parked in IceBox | The epic still counts as open and unclassified | The skill refuses IceBox and stops if Inactive is missing |
| Parked under KTLO | Feature work inflates the team's KTLO share | The skill asks for confirmation on any KTLO parent |
| Two L2 parents | When the epic is reopened, the Gap Finder counts it under whichever chain it reads first, so it can land in the wrong allocation | The skill stops and asks which parent to keep |
| Tickets closed with the epic | Work someone wanted is lost | The skill never touches tickets while parking |
| Epic edited during review | The write overwrites someone's change | Re-read before writing; ask again if `updated` changed |
| Link created backwards | The L2 appears as the child | Read the link back; recreate with `partly makes up` |
| No note | Nobody remembers why it was parked | The note is a quality rule, not optional |

## Related skills

- `tpm-program-plan`: maps a program's workstreams onto L2 and L3 epics; use it to decide where a new epic belongs before parking or reopening it
- `tpm-jira-hierarchy-scan`: finds stale epics and hands them here as park candidates
- `tpm-jira-merged-sweep`: closes out tickets stuck in Merged
- `tpm-jira-epic-description`: drafts an epic's Scope and Done-when

## Changelog

| Version | Date | Author | Changes |
| --- | --- | --- | --- |
| 1.0.0 | 2026-12-09 | TPM Skills Repository | Initial release. |
