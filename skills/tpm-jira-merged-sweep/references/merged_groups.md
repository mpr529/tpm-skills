# tpm-jira-merged-sweep — merged groups

> Loaded by [SKILL.md](../SKILL.md). The procedure and its rules are there; this file holds the query, the group rules and the output layout.

## Query

`project in (KEYS) AND status = Merged AND updated <= -14d`. Fields: `summary, status, assignee, fixVersions, updated`. Each Fix Version carries `id`, `released` and `releaseDate`.

**Release dates.** Versions Rosie creates are released in Jira with `releaseDate` null, so Jira alone cannot date them. The script lists each one in `missingReleaseDates` (`id`, `name`). Read the tagged date from rmconsole (`rmconsole_get_release_by_version`, repo and version from the name split at its last space, the `tagged_at` day), save a JSON object from version id (or name) to `YYYY-MM-DD`, and rerun with `--release-dates <file>`. A supplied date is used only when Jira has none.

The 14-day wait gives the release bot time to make the last transition. Change it only when the user asks.

## Groups

| Group | Rule | Action |
| --- | --- | --- |
| A | Every Fix Version has `released` true and a release date (Jira, else rmconsole), and no re-merge after the earliest | Propose Done |
| B | One or more Fix Versions, none released | Owner looks |
| C | No Fix Version | Owner looks |
| D | Released and unreleased Fix Versions both, or all released but unproven | Owner confirms |

**Group A.** The release shipped and the release bot missed the last transition. In high-volume repos this happens to a small share of tickets, at random.

**Re-merge check.** A ticket reopened after its release, fixed again and merged with the old Fix Version left on still shows every version released. The search result has no status history, so the script prints one query per earliest release day: `key in (KEYS) AND status changed to Merged after "<day after release>"`. The tickets it returns go to Group D (`--remerged`). The day after is used because a merge on release day normally ships in that release. A released version with no release date in Jira or rmconsole cannot be checked, so its ticket goes to Group D.

**Group B.** The release was never tagged, or the ticket was moved to a version that never shipped. The work may still be live if it changed only CI or workflow config. Name the unreleased version so the owner can tag it or move the tickets to the version that shipped.

**Group D.** Often a shipped hotfix version plus a later version for the rest of the work. Done may be wrong, so list both versions and let the owner say whether the work shipped. A Group D ticket whose versions all shipped carries a `reason`: no release date, or merged again after a release.

A ticket whose `updated` is missing or is not a date is skipped as too recent. The age guard fails closed, so a ticket with no date is never proposed.

## Group C causes

| Cause | How to tell |
| --- | --- |
| Integration-branch rollup | The pull request merged to an integration branch, and the change reached the main branch in one rollup pull request whose release carries no per-ticket attribution |
| Repo releases without rmconsole attribution | The repo is on the user's list of repos that release outside rmconsole, so no Fix Version is ever set |
| Content or CMS work | The ticket has no repo: docs, CMS pages, design files |
| Never merged | No pull request carries the key; the status was set by hand |

Optional trace: search GitHub pull request titles for the key, then check that the merge commit is in a later release tag. Report what was found; never transition on it.

## Proposal layout

1. **Merged-to-Done proposal (Group A).** A table: `| Ticket | Fix Version | Assignee |`, ticket as `KEY (Summary)`. Under it: the resolution the transition sets, the warning that Done can fire post-functions and automations, and the undo limits (no Done → Merged transition in many workflows, and the resolution stays set).
2. **Group B, owner looks.** One row per unreleased Fix Version: the version, its tickets, the suggested action.
3. **Group C, owner looks.** One row per ticket or per cause: tickets, likely cause, suggested action.
4. **Group D, owner confirms.** One row per ticket: the released and the unreleased Fix Versions, and the question "did this ship in the released version?".
5. **Counts line:** `returned: <n>; A: <n>; B: <n>; C: <n>; D: <n>; skipped: <n> not in Merged, <n> too recent`.

## Verify

`key in (KEYS) AND status != Done` returns nothing after the apply, for the keys that were moved. A ticket that left Merged for any status other than Done, Reopened or In Progress for example, also fails the check.
