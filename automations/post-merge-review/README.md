# Post Merge Review automation

After a pull request merges into master, an independent `/code-review` of the PR's own commits. It stays silent for version-bump commits, commits by rmconsole-readonly-wk, commits that are not a PR merge, a PR another run already reviewed (found on GitHub only, by the exact phrase "Follow-up to #N" that every fix PR carries in its description: every Slack post comes with such a PR), a review with nothing High or Critical, and a fix that already exists. Otherwise it opens one draft PR titled `chore(cursor-review): <what you fixed>` (no Jira key) with the fix and tells #pmo-app-alerts which PR it opened and which merged PR caused the issue.

## Setup

The automation lives in Cursor, not in this repo. Its settings are the only part that is not in git.

- **Trigger:** GitHub, pull request merged, repository Workiva/tpm-skills.
- **Environment:** the `tpm-skills` cloud agent environment ([`19d6cebd-c64b-11f1-ac31-5e2d0494121f`](https://cursor.com/dashboard/cloud-agents/environments/e/19d6cebd-c64b-11f1-ac31-5e2d0494121f)).
- **Repository:** Workiva/tpm-skills, branch `master`.
  The agent never installs dependencies or runs the repo's scripts or tests, because the merged code under review must not run on a VM that holds logins. CI on the draft PR is its only check, so the environment needs no `pnpm install`.
- **Tools:** the `/code-review` command, the Cursor pull request tool (to open the draft PR), the Slack MCP, post-only (to post in #pmo-app-alerts; it never reads Slack), and `gh` for read commands (`gh pr list`, `gh pr checks`, `gh run view`). It pushes only to a new `cursor/` branch. It never comments on a pull request: everything goes in the new PR's description and the Slack message.

### Pointing the automation at the prompt

The automation reads `PROMPT.md` from master, so a change to the prompt goes live when its PR merges; there is no saved prompt to sync. Paste each stub only after the PR that adds `PROMPT.md` has merged. In the Cursor automation's settings, replace the prompt with this text:

```text
Your instructions are in automations/post-merge-review/PROMPT.md on the master branch of Workiva/tpm-skills. In the tpm-skills checkout, run `git fetch origin master` and read the file with `git show origin/master:automations/post-merge-review/PROMPT.md`. Follow it exactly as written; it is the whole prompt for this run. If you cannot read it, stop and report that, and change nothing.
```

## Credentials

The prompt uses no credentials. It bans reading `JIRA_*`, `GOOGLE_*`, and `SLACK_*` env var values, `~/.netrc`, `~/.npmrc`, `~/.wk/profile`, `gh auth token`, `git credential`, and `env` or `printenv` dumps. It still runs `git` and `gh` normally; they sign in on their own. Do not add a token to the prompt or to the automation's settings text.

## Files

| File                  | Purpose                                                                                                                                                                                                                                           |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PROMPT.md`           | The automation prompt. Bump `promptVersion` whenever its text changes.                                                                                                                                                                            |
| `test/test_prompt.py` | Checks that the prompt is standalone and names this repo only, the skip check, the review range, the quiet conditions, the draft PR and #pmo-app-alerts steps, the push rules, the credential bans, and that this README shows the paste-in text. |

The shared assertions live in [`../prompt_checks.py`](../prompt_checks.py). The prompt reads the repo standards from `AGENTS.md`, `CONTRIBUTING.md`, and `REVIEW.md` instead of copying them, so a change to those rules needs no change here.

The review range follows the same fix as Workiva/tpm-utility-apps#925: on a two-parent merge the prompt reviews `merge-base...HEAD^2`, because `merge-base...HEAD` also covers every PR that merged after this one branched. A squash merge uses `HEAD^1`.

## Tests

```bash
python3 -m unittest discover -s automations/post-merge-review/test -p 'test_*.py'   # also part of pnpm run test:skills
```
