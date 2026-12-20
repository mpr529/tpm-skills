# tpm-skills Renovate Fix

A weekday Cursor automation that checks the morning's Renovate run and every open Renovate pull request that did not merge. It reruns flaky or infrastructure failures, lands small fixes on master in one draft `cursor/renovate-fix-<YYYYMMDD>` pull request, and posts a short report to #pmo-app-alerts. The prompt is [PROMPT.md](PROMPT.md).

## In short

- Runs 30 minutes after the `Renovate` workflow's weekday schedule (`.github/workflows/renovate.yaml`, cron `15 14 * * 1-5`).
- May edit `renovate.json`, `scripts/*.ts` (except `scripts/renovate-config.test.ts`, whose approved `postUpgradeTasks` command list only people widen), and skill files (`SKILL.md`, `references/`, `scripts/`, `tests/`) on its own fix branch, with the skill version bump each shipped-file change needs, and nothing else. It never pushes to a `renovate/*` branch: Renovate rebases its pull requests onto master (`rebaseWhen` is `behind-base-branch`), and the next scheduled run requests auto-merge for the new head commit.
- Never merges, approves, or asks Rosie to merge. Its only `gh` writes are `gh run rerun --failed` and one `gh workflow run renovate.yaml` when the schedule did not fire.
- Posts one comment, of fixed text and with no mentions, on a Renovate pull request it is looking into. Every other automation here posts no pull request comments.
- Never runs repo code on its VM (see below).

## Setup

Create a personal Cursor automation:

- Name: tpm-skills Renovate Fix
- Repository: Workiva/tpm-skills, branch `master`
- Environment: `19d6cebd-c64b-11f1-ac31-5e2d0494121f`
- **Trigger:** schedule, weekdays, cron `45 14 * * 1-5` (14:45 UTC), which is 8:45 AM Central Standard Time, 30 minutes after the Renovate workflow's `15 14 * * 1-5` cron. The Cursor UI cron is UTC and does not follow daylight saving time, so while Central Daylight Time is in effect (second Sunday of March to first Sunday of November) the run lands an hour later, at 9:45 AM Central. The Renovate cron is UTC too, so the run stays 30 minutes after it all year.
- Tools: GitHub (open and update pull requests, post the one comment) and Slack (post to #pmo-app-alerts, channel ID C0C8F5G6DDJ).
- Prompt: paste this stub, and nothing else:

```text
Your instructions are in automations/renovate-fix/PROMPT.md on the master branch of Workiva/tpm-skills. In the tpm-skills checkout, run `git fetch origin master` and read the file with `git show origin/master:automations/renovate-fix/PROMPT.md`. Follow it exactly as written; it is the whole prompt for this run. If you cannot read it, stop and report that, and change nothing.
```

The automation reads PROMPT.md from master on every run, so a prompt change goes live when its pull request merges. Bump `promptVersion` with every text change.

## Credentials

The automation uses the GitHub and Slack access granted in the Cursor UI and nothing else. The prompt bans reading tokens, env var values, or credential files.

## No repo code on the VM

The VM holds logins for `git`, `gh`, and Slack, and every branch it reads (master, each `renovate/*` branch, its own fix branch) can change, so the automation runs nothing from the checkout: no install, test, formatter, validator, or script. Every git command that can fire a hook starts with `git -c core.hooksPath=/dev/null`, with `--no-verify` on commit, merge, and push. CI on the draft fix pull request is the only check, and the prompt caps the repair pushes it makes when that CI is red.

## Files

- [PROMPT.md](PROMPT.md): the prompt.
- [tests/prompt.test.ts](tests/prompt.test.ts): pins the prompt's rules.

## Tests

`tests/prompt.test.ts` pins the draft-only fix pull request, the CI watch and repair cap, the credential and repo-code bans, the two allowed `gh` writes, the fixed comment text, and the schedule above. Run it with `pnpm run test:node`.
