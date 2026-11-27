# Cloud Build automation

A failure-only health monitor for the `tpm-skills` Cursor Cloud Agent environment. Each weekday it checks the environment's latest snapshot builds and the cloud agents that failed to set up in it, and posts to #pmo-app-alerts only when something is wrong. A healthy environment gets no message. It is read-only: it never triggers, reruns, or cancels a build.

## Setup

The automation lives in Cursor, not in this repo. Its settings are the only part that is not in git.

- **Trigger:** schedule, weekdays at 8 AM America/Chicago (`0 8 * * 1-5`). The prompt sizes its agent-failure window from the previous weekday run (72 hours on Monday), so keep it to one run per weekday.
- **Environment:** the `tpm-skills` cloud agent environment ([`19d6cebd-c64b-11f1-ac31-5e2d0494121f`](https://cursor.com/dashboard/cloud-agents/environments/e/19d6cebd-c64b-11f1-ac31-5e2d0494121f)). It only reads environment build data, so it does not need the repo's dependencies.
- **Repository:** Workiva/tpm-skills, branch `master`.
- **Tools:** the Cursor Cloud MCP ([cursor-cloud tools](https://cursor.com/docs/cloud-agent/capabilities#cursor-cloud-mcp): `list-environment-builds`, `environment-build-logs`, `environment-info`, `list-cloud-agents`, `batch-fetch-details`, `run-info`) and the Slack MCP, so it can post to #pmo-app-alerts. Nothing else: no GitHub write access and no credentials. It never comments on a pull request; its only output is the Slack post.

### Pointing the automation at the prompt

The automation reads `PROMPT.md` from master, so a change to the prompt goes live when its PR merges; there is no saved prompt to sync. Paste each stub only after the PR that adds `PROMPT.md` has merged. In the Cursor automation's settings, replace the prompt with this text:

```text
Your instructions are in automations/cloud-build/PROMPT.md on the master branch of Workiva/tpm-skills. In the tpm-skills checkout, run `git fetch origin master` and read the file with `git show origin/master:automations/cloud-build/PROMPT.md`. Follow it exactly as written; it is the whole prompt for this run. If you cannot read it, stop and report that, and change nothing.
```

## Credentials

The prompt uses no credentials. It bans reading `JIRA_*`, `GOOGLE_*`, and `SLACK_*` env var values, `~/.netrc`, `~/.npmrc`, `~/.wk/profile`, `gh auth token`, `git credential`, and `env` or `printenv` dumps. It uses only the tools listed above, which sign in on their own. Do not add a token to the prompt or to the automation's settings text.

## Files

| File                  | Purpose                                                                                                                                                                                                         |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PROMPT.md`           | The automation prompt. Bump `promptVersion` whenever its text changes.                                                                                                                                          |
| `test/test_prompt.py` | Checks that the prompt is standalone and names this repo only, the single environment id and link, the read-only tool list, the Slack rules, the credential bans, and that this README shows the paste-in text. |

The shared assertions live in [`../prompt_checks.py`](../prompt_checks.py).

If the environment is renamed or replaced, change the id and link in `PROMPT.md` (the test checks every occurrence agrees) and bump `promptVersion`.

## Tests

```bash
python3 -m unittest discover -s automations/cloud-build/test -p 'test_*.py'   # also part of pnpm run test:skills
```
