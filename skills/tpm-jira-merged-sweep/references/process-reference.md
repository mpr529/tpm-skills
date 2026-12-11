# tpm-jira-merged-sweep — process reference

> For the agent skill, see [SKILL.md](../SKILL.md).

This file links only to `SKILL.md`, the one hub that names every file under `references/`. Name a sibling reference in a code span, not a link.

**Version:** 1.1.0

---

## Purpose

When a pull request merges, the release tooling moves its ticket to Merged; when the release ships, it should move the ticket to Done. That last step fails often enough to matter. Merged is in the In Progress status category and has no resolution, so a ticket stuck there counts as open work in every rollup: epic progress bars, sprint burndowns, initiative reports, and capacity numbers. In a busy area the pile reaches hundreds of tickets, some years old.

Closing them all by hand is risky, because some never shipped. This skill sorts them by evidence. Tickets whose every Fix Version released (Group A) are safe to close as a batch once the owner approves. Tickets whose Fix Version never released (Group B), that have no Fix Version (Group C), or that carry both a released and an unreleased version (Group D) need someone who knows the work. The deliverable is a Merged-to-Done proposal plus three owner lists, and, after approval, the closed batch with a verify result.

## When to use this skill

- Before planning, a sprint close, or an initiative review, when progress numbers look too low.
- When a hygiene scan reports many tickets in Merged.
- On a regular cadence (monthly works for most teams) to keep the pile small.

## Why each rule exists

- **Only Group A is proposed.** A released Fix Version is the one piece of evidence that the code shipped, and only for work merged before the release: a ticket that reached Merged again after it goes to the owner. Everything else is a guess. A ticket that also carries an unreleased version may still have work waiting on it, so it goes to the owner (Group D).
- **Wait 14 days.** The release bot usually transitions tickets within days of a release. Sweeping sooner proposes tickets the bot would close on its own.
- **Re-read before writing.** Owners close and reopen tickets while a proposal is out. A ticket that left Merged has someone's attention; leave it alone. Each ticket is re-read on its own right before its move, because the transitions list shows what the workflow offers, not whether the ticket is still in Merged.
- **Back up first.** Done has no way back to Merged in most workflows. The backup records each ticket's status, resolution and Fix Versions before the move, so the owner or a Jira admin can see what changed.
- **A script does the grouping.** Grouping by hand across hundreds of tickets drifts. `group_merged.ts` applies the same rules every time and reports what it skipped.

The exact steps, approval, and pass/fail rules are in [SKILL.md](../SKILL.md): see Instructions, Write gate, and Quality rules. They are stated once, there. The group rules and the proposal layout are in `merged_groups.md`; safe-write rules are in `jira_write_discipline.md`.

## Common failure modes

| Failure | What happens | Prevention |
| --- | --- | --- |
| Closing Group B or C in bulk | Unshipped work is marked Done | Only Group A is ever proposed or transitioned |
| `fixVersions` missing from the query fields | Every ticket looks like Group C | The script reads `released` only when present; troubleshooting says rerun with the field |
| A ticket reopened during review | The apply closes work someone is redoing | Re-read every ticket on its own right before transitioning |
| A ticket reopened after its release, old Fix Version left on | Unshipped second fix is closed as Done | The re-merge query sends it to Group D |
| A Rosie-created version is released in Jira with no release date | Every ticket lands in Group D and nothing is proposed | The rmconsole tagged date fills in via `--release-dates`; only a version with no date anywhere stays in Group D |
| No record of what moved | Nobody can say which tickets were Merged with which resolution | The backup file, shown before the first move and in the report |
| Only the first page read | The proposal undercounts | Page until the total is reached; the counts line shows the total |
| Approval assumed from silence | Changes nobody agreed to | The apply needs approval in words naming the proposal |
| A missing or garbled `updated` | A just-merged ticket skips the 14-day wait and is proposed | The age guard fails closed: no valid date counts as too recent |
| One workflow assumed per project | Merged → Done is missing or needs other fields for some issue types | `jira_get_transitions` on each ticket right before moving it |
| A resolution picked at apply time | The ticket closes with a value the owner never saw | The resolution is in the approved proposal |
| Done treated as reversible | No way back to Merged, and the resolution stays set | The dry run and the report state the undo limits |

## Related skills

- `tpm-release-announcements`: drafts customer-facing release messages, a different meaning of "release"
- `tpm-jira-park-epic`: parks an epic the team wants later; it leaves the epic's tickets as they are, so it never moves a ticket out of Merged
- `tpm-jira-epic-description`: drafts epic descriptions; it shares this skill's Jira write discipline and never moves a ticket
- `tpm-jira-park-epic`: parks an epic with its tickets kept; a ticket stuck in Merged under a parked epic still belongs to this sweep
- `tpm-jira-hierarchy-scan`: scans a project's epic hierarchy and points Merged tickets here

## Changelog

| Version | Date | Author | Changes |
| --- | --- | --- | --- |
| 1.1.0 | 2026-12-11 | TPM Skills Repository | An input entry that is not an object now fails with an input error naming it, instead of failing later in the grouping |
| 1.0.2 | 2026-12-11 | TPM Skills Repository | Hand hierarchy scans to tpm-jira-hierarchy-scan |
| 1.0.1 | 2026-12-11 | TPM Skills Repository | Date Rosie-created Fix Versions from the rmconsole tagged_at when Jira has no release date, so FEF tickets reach Group A |
| 1.0.0 | 2026-12-10 | TPM Skills Repository | Initial release. |
