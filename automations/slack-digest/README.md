# Slack Digest automation

A weekday digest of open pull requests in Workiva/tpm-skills, posted as one message to #pmo-app-alerts (channel ID `C0C8F5G6DDJ`). It groups human PRs by what they change (skill behavior, infrastructure, smaller), lists bot PRs apart, shows stacks together, and calls out merge conflicts. It is read-only on GitHub.

## Setup

The automation lives in Cursor, not in this repo. Its settings are the only part that is not in git.

- **Trigger:** schedule, weekdays, cron `45 13 * * 1-5` (13:45 UTC), which is 7:45 AM Central Standard Time. The Cursor UI cron is UTC and does not follow daylight saving time, so while Central Daylight Time is in effect (second Sunday of March to first Sunday of November) the run lands an hour later, at 8:45 AM Central. The prompt checks `TZ=America/Chicago date +%u` first and does nothing on Saturday or Sunday, so a daily schedule is safe.
- **Environment:** the `tpm-skills` cloud agent environment ([`19d6cebd-c64b-11f1-ac31-5e2d0494121f`](https://cursor.com/dashboard/cloud-agents/environments/e/19d6cebd-c64b-11f1-ac31-5e2d0494121f)).
- **Repository:** Workiva/tpm-skills, branch `master`.
- **Tools:** the Slack MCP (posts to #pmo-app-alerts) and an authenticated `gh` for read commands (`gh pr list`, `gh pr view`, `gh pr diff`). No GitHub write access and no other credentials.

### Pointing the automation at the prompt

The automation reads `PROMPT.md` from master, so a change to the prompt goes live when its PR merges; there is no saved prompt to sync. Paste each stub only after the PR that adds `PROMPT.md` has merged. In the Cursor automation's settings, replace the prompt with this text:

```text
Your instructions are in automations/slack-digest/PROMPT.md on the master branch of Workiva/tpm-skills. In the tpm-skills checkout, run `git fetch origin master` and read the file with `git show origin/master:automations/slack-digest/PROMPT.md`. Follow it exactly as written; it is the whole prompt for this run. If you cannot read it, stop and report that, and change nothing.
```

## No repo code on the VM

The run's VM holds logins (`gh`, Slack), so nothing from the checkout runs on it: no `pnpm install` or `npm install` (lifecycle scripts), tests, `ci`, type checkers, formatters, linters, build, or codegen, and no script from the tree. It reads open pull requests with `gh` and posts to Slack, opens no pull request, and makes no commit, so it runs no git command at all. Git hooks are repo code too (`.husky/pre-commit` runs lint-staged), so the prompt carries the same git rule as the other automations should that ever change: every git command that can fire a hook starts with `git -c core.hooksPath=/dev/null`, and commit, merge, and push add `--no-verify`. `tests/prompt.test.ts` pins this in `PROMPT.md`, and [`../prompt_checks.test.ts`](../prompt_checks.test.ts) checks every automation prompt in the repo for the same rule.

## Credentials

The prompt uses no credentials. It bans reading `JIRA_*`, `GOOGLE_*`, and `SLACK_*` env var values, `~/.netrc`, `~/.npmrc`, `~/.wk/profile`, `gh auth token`, `git credential`, and `env` or `printenv` dumps. It still runs `gh` normally; `gh` signs in on its own. Do not add a token to the prompt or to the automation's settings text.

## Files

| File                   | Purpose                                                                                                                                                                                                                                                                                        |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PROMPT.md`            | The automation prompt. Bump `promptVersion` whenever its text changes.                                                                                                                                                                                                                         |
| `tests/prompt.test.ts` | Checks that the prompt is standalone and names this repo only, the weekend check and read-only rules, both `gh` bot-author spellings, that every root config file and repo script it names still exists, the section order, the credential bans, and that this README shows the paste-in text. |

The shared assertions live in [`../prompt_checks.ts`](../prompt_checks.ts).

The classification rules name repo files. When you rename or add a root config file, a repo script, or a folder those rules mention, update `PROMPT.md` in the same PR and bump `promptVersion`; `tests/prompt.test.ts` fails on a path that no longer exists. Renamed paths are named in both spellings (for example `validate_skills.py` and `validate-skills.ts`), and a rule passes while either exists, so the prompt holds before and after the repo's move from Python to TypeScript; once only the new spelling is left, drop the old one from the prompt and from `ALTERNATIVE_GROUPS` in the test.

## Tests

```bash
node --test automations/slack-digest/tests/prompt.test.ts   # also part of pnpm run test:node
```
