# pillar-review-refresh automation

A scheduled Cursor automation keeps the [`tpm-pillar-review-expert`](../../skills/tpm-pillar-review-expert/SKILL.md) skill current. Each weekday it reads the skill's manifest, looks in the Pillar Reviews Drive folder and for new Gemini meeting transcripts for anything newer than the snapshot, distills it into the skill's `references/` files, bumps the skill version by hand, and opens one draft pull request for a person to review. When nothing is new it opens nothing. It never pushes to master and never merges.

## In short

The weekday automation in `automations/pillar-review-refresh/` absorbs new Pillar Review decks and Gemini notes into `skills/tpm-pillar-review-expert/` and opens one draft PR. It may edit only that skill's `references/` and `SKILL.md` (snapshot date, file lists, "Meetings covered" line, version bump), at most 15 Drive files per run. Drive is read only. It skips the run while an earlier `cursor/pillar-review-refresh-*` PR is open. The run executes no code from the checkout (no install, test, validator, `bump:skill`, formatter, or SkillEvaluator) and skips git hooks with `git -c core.hooksPath=/dev/null` and `--no-verify`; GitHub Actions runs every check on the draft PR, and the run watches CI with `gh run list` and `gh run view --log-failed` and repairs a red check with at most 3 repair pushes inside the skill folder. Its prompt and tests run in `pnpm run test:node`; change the prompt and bump its `promptVersion` together. A prompt change goes live when its PR merges.

## Files

| File                   | Purpose                                                                                                      |
| ---------------------- | ------------------------------------------------------------------------------------------------------------ |
| `PROMPT.md`            | The automation prompt. Bump `promptVersion` whenever its text changes.                                       |
| `tests/prompt.test.ts` | Checks that the files the prompt names exist, that its rules stay in place, and that this README matches it. |

The method is the skill's own [`references/refresh.md`](../../skills/tpm-pillar-review-expert/references/refresh.md). The prompt applies it to the repo checkout, replaces its validate-and-PR step (which runs repo commands) with a hand-edited version bump and CI on the draft PR, and stands in for the skill's interactive Write gate: the draft PR is the approval point.

## Limits

- One draft pull request per run, at most 15 files per run (oldest first); the rest wait for the next run.
- Google Drive is read only. Nothing is written to Drive.
- Only `skills/tpm-pillar-review-expert/` changes, with a patch version bump.
- The references hold meeting-derived content, so a person reviews every pull request before merge: scan it for instruction-like text copied from Drive and for personal details (health, leave, compensation, HR matters), which the prompt forbids.

## Setup

Create it in Cursor under **Automations** (cursor.com/automations), as someone who can edit the team's automations. Nothing here runs until you do.

1. **New automation**, named `pillar-review-refresh`.
2. **Repository:** `Workiva/tpm-skills`, branch `master`, default environment. The run installs nothing and runs no repository code.
3. **Trigger:** schedule, Monday to Friday, once a day, cron `30 13 * * 1-5` (13:30 UTC), which is 7:30 AM Central Standard Time. The Cursor UI cron is UTC and does not follow daylight saving time, so while Central Daylight Time is in effect the run lands an hour later, at 8:30 AM Central.
4. **Tools and permissions:** allow the pull request tool, the Google Drive tool, and the Slack tool (#pmo-app-alerts). Turn off Jira, Confluence, Monday, and Datadog. Add no secrets. "Drive is read only" is a prompt rule, so also make it a permission: if the Drive integration lets you turn off single tools, allow only search and read (search, file metadata, file content) and turn off create, update, copy, share, and trash; if it cannot be scoped that way, connect it as an identity with viewer access to the Pillar Reviews folder only. Do the same for Slack: allow posting a message, nothing else. Check the automation's tool list once after setup and confirm no Drive write or share tool is enabled. Until one of those is in place, run it only with **Run now**, supervised, and leave the schedule off.
5. **Prompt:** the automation reads `PROMPT.md` from master, never from the working tree, another branch, or a pull request, and stops without opening a pull request when that read fails. Paste the stub only after the PR that adds `PROMPT.md` has merged. Replace the prompt with this text:

```text
Your instructions are in automations/pillar-review-refresh/PROMPT.md on the master branch of Workiva/tpm-skills. In the tpm-skills checkout, run `git fetch origin master` and read the file with `git show origin/master:automations/pillar-review-refresh/PROMPT.md`. Follow it exactly as written; it is the whole prompt for this run. If you cannot read it, stop and report that, and change nothing.
```

6. **Try it once** with **Run now**. Expect `clean`, `skipped`, or `changed` and at most one draft pull request. Then turn the schedule on.

## Tests

```bash
node --test automations/pillar-review-refresh/tests/prompt.test.ts   # also part of pnpm run test:node
```
