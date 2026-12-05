# Cloud Build automation

A failure-only health monitor for the `tpm-skills` Cursor Cloud Agent environment. Each weekday it checks the environment's latest snapshot builds and the cloud agents that failed to set up in it, and posts to #pmo-app-alerts only when something is wrong. A healthy environment gets no message. It is read-only: it never triggers, reruns, or cancels a build.

## Setup

The automation lives in Cursor, not in this repo. Its settings are the only part that is not in git.

- **Trigger:** schedule, weekdays, cron `0 14 * * 1-5` (14:00 UTC), which is 8:00 AM Central Standard Time. The Cursor UI cron is UTC and does not follow daylight saving time, so while Central Daylight Time is in effect (second Sunday of March to first Sunday of November) the run lands an hour later, at 9:00 AM Central. The prompt sizes its agent-failure window from the previous weekday run (72 hours on Monday), so keep it to one run per weekday.
- **Environment:** the `tpm-skills` cloud agent environment ([`19d6cebd-c64b-11f1-ac31-5e2d0494121f`](https://cursor.com/dashboard/cloud-agents/environments/e/19d6cebd-c64b-11f1-ac31-5e2d0494121f)). It only reads environment build data, so it does not need the repo's dependencies.
- **Repository:** Workiva/tpm-skills, branch `master`.
- **Tools:** the Cursor Cloud MCP ([cursor-cloud tools](https://cursor.com/docs/cloud-agent/capabilities#cursor-cloud-mcp): `list-environment-builds`, `environment-build-logs`, `environment-info`, `list-cloud-agents`, `batch-fetch-details`, `run-info`) and the Slack MCP, post-only (to channel ID `C0C8F5G6DDJ`, #pmo-app-alerts; it never looks the channel up by name). Nothing else: no PR tool, no GitHub write access, no credentials. Memories: off. It never comments on a pull request; its only output is the Slack post.

### Pointing the automation at the prompt

The automation reads `PROMPT.md` from master, so a change to the prompt goes live when its PR merges; there is no saved prompt to sync. Paste each stub only after the PR that adds `PROMPT.md` has merged. In the Cursor automation's settings, replace the prompt with this text:

```text
Your instructions are in automations/cloud-build/PROMPT.md on the master branch of Workiva/tpm-skills. In the tpm-skills checkout, run `git fetch origin master` and read the file with `git show origin/master:automations/cloud-build/PROMPT.md`. Follow it exactly as written; it is the whole prompt for this run. If you cannot read it, stop and report that, and change nothing.
```

## Credentials

The prompt uses no credentials. It bans reading `JIRA_*`, `GOOGLE_*`, and `SLACK_*` env var values, `~/.netrc`, `~/.npmrc`, `~/.wk/profile`, `gh auth token`, `git credential`, and `env` or `printenv` dumps. It uses only the tools listed above, which sign in on their own. Do not add a token to the prompt or to the automation's settings text.

## No repo code on the VM

The run's VM holds logins (`gh`, Slack), so nothing from the checkout runs on it: no `pnpm install` or `npm install` (lifecycle scripts), tests, `ci`, type checkers, formatters, linters, build, or codegen, and no script from the tree. It reads the Cursor cloud tools and posts to Slack, opens no pull request, and makes no commit, so it runs no git command at all. Git hooks are repo code too (`.husky/pre-commit` runs lint-staged), so the prompt carries the same git rule as the other automations should that ever change: every git command that can fire a hook starts with `git -c core.hooksPath=/dev/null`, and commit, merge, and push add `--no-verify`. `tests/prompt.test.ts` pins this in `PROMPT.md`, and [`../prompt_checks.test.ts`](../prompt_checks.test.ts) checks every automation prompt in the repo for the same rule.

## Files

| File                   | Purpose                                                                                                                                                                                                         |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PROMPT.md`            | The automation prompt. Bump `promptVersion` whenever its text changes.                                                                                                                                          |
| `tests/prompt.test.ts` | Checks that the prompt is standalone and names this repo only, the single environment id and link, the read-only tool list, the Slack rules, the credential bans, and that this README shows the paste-in text. |

The shared assertions live in [`../prompt_checks.ts`](../prompt_checks.ts).

If the environment is renamed or replaced, change the id and link in `PROMPT.md` (the test checks every occurrence agrees) and bump `promptVersion`.

## Tests

```bash
node --test automations/cloud-build/tests/prompt.test.ts   # also part of pnpm run test:node
```
