# Cursor automations

Prompts for the Cursor automations that run against this repo. Each automation's real instructions live in `automations/<name>/PROMPT.md` on `master`, so a prompt change goes through a pull request and review like any other change. The automation itself holds only a short stub that reads the file at run time. The pattern follows `automations/l1-suggest` in Workiva/tpm-utility-apps.

**Prompt changes go live on merge.** The next scheduled run after a merge to `master` uses the new text; nothing is deployed. Bump the `promptVersion` in the file's title whenever its text changes.

| Automation   | Prompt                                             | Runs                                        | Posts to                                 |
| ------------ | -------------------------------------------------- | ------------------------------------------- | ---------------------------------------- |
| Cloud Build  | [`cloud-build/PROMPT.md`](cloud-build/PROMPT.md)   | Weekdays, 8 AM Central                      | #pmo-app-alerts, only on a finding       |
| Slack Digest | [`slack-digest/PROMPT.md`](slack-digest/PROMPT.md) | Weekdays (skips Saturday and Sunday itself) | #pmo-app-alerts, one message             |
| Nightwatch   | [`nightwatch/PROMPT.md`](nightwatch/PROMPT.md)     | Daily                                       | #pmo-app-alerts, only when it opens a PR |

## Setup (per automation)

Create or edit the automation in Cursor, set the repository to `Workiva/tpm-skills` on `master`, and paste the stub below as its whole prompt. The stub tells the agent to read the prompt from `origin/master`, so it runs the merged text even when the checkout is older. If it cannot read the file, the agent stops, reports that, and changes nothing.

### Cloud Build

- Schedule: weekdays at 8 AM Central (cron `0 8 * * 1-5`, time zone `America/Chicago`).
- Environment: the `tpm-skills` Cloud Agent environment (ID in the prompt). It only reads environment build data and does not need the repo's dependencies.
- Tools: the cursor-cloud MCP (`list-environment-builds`, `environment-build-logs`, `environment-info`, `list-cloud-agents`, `batch-fetch-details`, `run-info`) and the Slack MCP, which posts to #pmo-app-alerts. No GitHub write access.
- Behavior: read-only and quiet; it posts only when the latest build failed or agents failed setup.

Stub prompt:

```text
Your instructions are in automations/cloud-build/PROMPT.md on the master branch of Workiva/tpm-skills. In the tpm-skills checkout, run `git fetch origin master` and read the file with `git show origin/master:automations/cloud-build/PROMPT.md`. Follow it exactly as written; it is the whole prompt for this run. If you cannot read it, stop and report that, and change nothing.
```

### Slack Digest

- Schedule: weekdays; set the time in the automation's trigger. The prompt checks `TZ=America/Chicago date +%u` first and stops on Saturday and Sunday.
- Environment: the `tpm-skills` Cloud Agent environment with `gh` signed in to read Workiva/tpm-skills pull requests. It never creates branches, commits, comments, or PRs.
- Tools: `gh` (read-only commands) and the Slack MCP, which posts to #pmo-app-alerts (channel ID in the prompt).
- Behavior: one message per run, plus at most one thread reply when the digest is long.

Stub prompt:

```text
Your instructions are in automations/slack-digest/PROMPT.md on the master branch of Workiva/tpm-skills. In the tpm-skills checkout, run `git fetch origin master` and read the file with `git show origin/master:automations/slack-digest/PROMPT.md`. Follow it exactly as written; it is the whole prompt for this run. If you cannot read it, stop and report that, and change nothing.
```

### Nightwatch

- Schedule: daily. The prompt looks at builds merged in the past 24 hours.
- Environment: the `tpm-skills` Cloud Agent environment, with permission to push a branch and open a pull request on Workiva/tpm-skills. Validation relies on CI results, so the agent waits on three green CI runs.
- Tools: `git`, `gh`, and the Slack MCP, which posts to #pmo-app-alerts when a PR is ready for review.
- Behavior: skips the day when a PR with `nightwatch-ci` in the title is already open or a PR already fixes the flake.

Stub prompt:

```text
Your instructions are in automations/nightwatch/PROMPT.md on the master branch of Workiva/tpm-skills. In the tpm-skills checkout, run `git fetch origin master` and read the file with `git show origin/master:automations/nightwatch/PROMPT.md`. Follow it exactly as written; it is the whole prompt for this run. If you cannot read it, stop and report that, and change nothing.
```

## Credentials

None of the prompts reads, prints, or asks for a credential. Each bans reading `JIRA_*`, `GOOGLE_*`, and `SLACK_*` env var values, `~/.netrc`, `~/.npmrc`, `~/.wk/profile`, `gh auth token`, `git credential`, and `env` or `printenv` dumps. Slack Digest and Nightwatch still run `gh` and `git` normally; they sign in on their own. Do not add a token to a prompt or to the automation's settings text.

## Tests

```bash
python3 -m unittest scripts/test_automation_prompts.py   # also part of pnpm run test:python
```

`scripts/test_automation_prompts.py` checks that every automation has a `PROMPT.md` with a versioned title, the credential bans, and its anchor rules, that this README holds the exact stub for each one, and that no prompt holds a secret-shaped string.
