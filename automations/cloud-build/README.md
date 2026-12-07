# Cloud Build automation

A failure-only health monitor for the `tpm-skills` Cursor Cloud Agent environment. Each weekday it checks the environment's latest snapshot builds and the cloud agents that failed to set up in it, and posts to #pmo-app-alerts only when something is wrong. A healthy environment gets no message. It never triggers, reruns, or cancels a build. When the cause is a mistake in the environment's own `.cursor/` files that a small edit fixes, it also opens one draft pull request with the fix and links it in the post (see [Fix pull requests](#fix-pull-requests)).

## Setup

The automation lives in Cursor, not in this repo. Its settings are the only part that is not in git.

- **Trigger:** schedule, weekdays, cron `0 14 * * 1-5` (14:00 UTC), which is 8:00 AM Central Standard Time. The Cursor UI cron is UTC and does not follow daylight saving time, so while Central Daylight Time is in effect (second Sunday of March to first Sunday of November) the run lands an hour later, at 9:00 AM Central. The prompt sizes its agent-failure window from the previous weekday run (72 hours on Monday), so keep it to one run per weekday.
- **Environment:** the `tpm-skills` cloud agent environment ([`19d6cebd-c64b-11f1-ac31-5e2d0494121f`](https://cursor.com/dashboard/cloud-agents/environments/e/19d6cebd-c64b-11f1-ac31-5e2d0494121f)). It only reads environment build data, so it does not need the repo's dependencies.
- **Repository:** Workiva/tpm-skills, branch `master`.
- **Tools:** the Cursor Cloud MCP ([cursor-cloud tools](https://cursor.com/docs/cloud-agent/capabilities#cursor-cloud-mcp): `list-environment-builds`, `environment-build-logs`, `environment-info`, `list-cloud-agents`, `batch-fetch-details`, `run-info`) and the Slack MCP, post-only (to channel ID `C0C8F5G6DDJ`, #pmo-app-alerts; it never looks the channel up by name). Also the Cursor pull request tool and push access, for Part C only, plus the file Read and edit tools on the `.cursor/` files and read-only `gh` (`gh pr list`, `gh pr checks`, `gh run list`, `gh run view`). Nothing else: no other GitHub write access, no credentials. Memories: off. It never comments on a pull request; its outputs are the Slack post and, under Part C, at most one draft pull request.

### Pointing the automation at the prompt

The automation reads `PROMPT.md` from master, so a change to the prompt goes live when its PR merges; there is no saved prompt to sync. Paste each stub only after the PR that adds `PROMPT.md` has merged. In the Cursor automation's settings, replace the prompt with this text:

```text
Your instructions are in automations/cloud-build/PROMPT.md on the master branch of Workiva/tpm-skills. In the tpm-skills checkout, run `git fetch origin master` and read the file with `git show origin/master:automations/cloud-build/PROMPT.md`. Follow it exactly as written; it is the whole prompt for this run. If you cannot read it, stop and report that, and change nothing.
```

## Credentials

The prompt uses no credentials. It bans reading `JIRA_*`, `GOOGLE_*`, and `SLACK_*` env var values, `~/.netrc`, `~/.npmrc`, `~/.wk/profile`, `gh auth token`, `git credential`, and `env` or `printenv` dumps. It uses only the tools listed above, which sign in on their own. Do not add a token to the prompt or to the automation's settings text.

## No repo code on the VM

The run's VM holds logins (`gh`, Slack), so nothing from the checkout runs on it: no `pnpm install` or `npm install` (lifecycle scripts), tests, `ci`, type checkers, formatters, linters, build, or codegen, and no script from the tree. It reads the Cursor cloud tools and posts to Slack, and opens a draft pull request only under Part C. Part C is the only place it runs git. Git hooks are repo code too (`.husky/pre-commit` runs lint-staged), so the prompt carries the same git rule as the other automations should that ever change: every git command that can fire a hook starts with `git -c core.hooksPath=/dev/null`, and commit, merge, and push add `--no-verify`. `tests/prompt.test.ts` pins this in `PROMPT.md`, and [`../prompt_checks.test.ts`](../prompt_checks.test.ts) checks every automation prompt in the repo for the same rule.

## Fix pull requests

Part C of the prompt turns a fixable finding into a draft pull request on a `cursor/cloud-build-fix-<YYYYMMDD>` branch. It edits only `.cursor/environment.json`, `.cursor/setup.sh`, `.cursor/start.sh`, and `.cursor/wk-auth.sh`, fenced by a scope list, and opens nothing while an earlier fix pull request is still open. Egress domains, rate limits, outages, expired logins, and failures with no log are never fixed here: those get the message alone. It watches CI on the pull request and makes at most 2 repair pushes, then leaves it a draft for a person. CI does not run `.cursor/setup.sh` in this repo, so the fix is proven only by the next environment build after merge.

## Rate-limited builds

A build that fails because GitHub rate limited Cursor ("Rate limited by SCM provider" in the dashboard) is not an environment problem, so the run drops it like a SKIPPED build and posts nothing for it. Some of these builds leave no message in the build record: a TERMINAL_FAILURE in under a minute with no log or snapshot. The run drops one of those only when the build before it succeeded; two in a row still alert. If every build in the last 24 hours was dropped, the run alerts that no build has succeeded in that time, even when an older build succeeded. Dropped builds are listed in the run transcript, not in Slack.

## Files

| File                   | Purpose                                                                                                                                                                                                                                      |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PROMPT.md`            | The automation prompt. Bump `promptVersion` whenever its text changes.                                                                                                                                                                       |
| `tests/prompt.test.ts` | Checks that the prompt is standalone and names this repo only, the single environment id and link, the read-only tool list, the Slack rules, the rate-limited build rule, the credential bans, and that this README shows the paste-in text. |

The shared assertions live in [`../prompt_checks.ts`](../prompt_checks.ts).

If the environment is renamed or replaced, change the id and link in `PROMPT.md` (the test checks every occurrence agrees) and bump `promptVersion`.

## Tests

```bash
node --test automations/cloud-build/tests/prompt.test.ts   # also part of pnpm run test:node
```
