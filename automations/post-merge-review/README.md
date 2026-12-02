# Post Merge Review automation

After a pull request merges into master, an independent review of the PR's own changes, done by reading with a fixed method and severity scale (Critical, High, Medium, Low; only Critical and High pass the gate). It stays silent for version-bump commits, commits by rmconsole-readonly-wk, commits that are not a PR merge, a PR another run already reviewed (found on GitHub only: by the exact phrase "Follow-up to #N" that every fix PR carries in its description, or by a review record branch, see below), a review with nothing Critical or High, and a fix that already exists. Otherwise it opens one draft PR titled `chore(cursor-review): <what you fixed>` (no Jira key) with the fix and tells #pmo-app-alerts which PR it opened and which merged PR caused the issue.

## Setup

The automation lives in Cursor, not in this repo. Its settings are the only part that is not in git.

- **Trigger:** GitHub, pull request merged, repository Workiva/tpm-skills.
- **Environment:** the `tpm-skills` cloud agent environment ([`19d6cebd-c64b-11f1-ac31-5e2d0494121f`](https://cursor.com/dashboard/cloud-agents/environments/e/19d6cebd-c64b-11f1-ac31-5e2d0494121f)).
- **Repository:** Workiva/tpm-skills, branch `master`.
  The agent never installs dependencies or runs the repo's scripts or tests, because the merged code under review must not run on a VM that holds logins. CI on the draft PR is its only check, so the environment needs no `pnpm install`.
- **Tools:** `git` and `gh` for reading, the Cursor pull request tool (to open the draft PR), the Slack MCP, post-only (to post in #pmo-app-alerts; it never reads Slack), and `gh` for read commands (`gh pr list`, `gh pr checks`, `gh run view`). It pushes only to a new `cursor/` branch: the fix branch, or the review record. It never comments on a pull request: everything goes in the new PR's description and the Slack message.

### Pointing the automation at the prompt

The automation reads `PROMPT.md` from master, so a change to the prompt goes live when its PR merges; there is no saved prompt to sync. Paste each stub only after the PR that adds `PROMPT.md` has merged. In the Cursor automation's settings, replace the prompt with this text:

```text
Your instructions are in automations/post-merge-review/PROMPT.md on the master branch of Workiva/tpm-skills. In the tpm-skills checkout, run `git fetch origin master` and read the file with `git show origin/master:automations/post-merge-review/PROMPT.md`. Follow it exactly as written; it is the whole prompt for this run. If you cannot read it, stop and report that, and change nothing.
```

## Credentials

The prompt uses no credentials. It bans reading `JIRA_*`, `GOOGLE_*`, and `SLACK_*` env var values, `~/.netrc`, `~/.npmrc`, `~/.wk/profile`, `gh auth token`, `git credential`, and `env` or `printenv` dumps. It still runs `git` and `gh` normally; they sign in on their own. Do not add a token to the prompt or to the automation's settings text.

## Files

| File                   | Purpose                                                                                                                                                                                                                                           |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PROMPT.md`            | The automation prompt. Bump `promptVersion` whenever its text changes.                                                                                                                                                                            |
| `tests/prompt.test.ts` | Checks that the prompt is standalone and names this repo only, the skip check, the review range, the quiet conditions, the draft PR and #pmo-app-alerts steps, the push rules, the credential bans, and that this README shows the paste-in text. |

The shared assertions live in [`../prompt_checks.ts`](../prompt_checks.ts). The prompt reads the repo standards from `AGENTS.md`, `CONTRIBUTING.md`, and `REVIEW.md` instead of copying them, so a change to those rules needs no change here.

## Review method and severity

The prompt does not depend on a review slash command, because runs reported that the command it used to name is not available, so they reviewed by hand and still assigned severities. The run reads `git diff` for the range and every changed file in full, in a fixed order (security, correctness, destructive actions, delivery, tests and docs), and reads `REVIEW.md` for the repo's red and yellow marks. A finding needs a file and line, a concrete failure, and a trigger it confirmed by reading. The prompt carries the scale: Critical (exposes a credential or secret, runs untrusted code or text with the VM's credentials, bypasses a gate, destroys data, or breaks CI or the release for everyone), High (normal use hits it and a shipped skill, script, workflow, or automation breaks its stated contract, a gate is weakened, or a `REVIEW.md` 🔴 rule is broken), Medium (a narrower case, a missing test, a misleading doc, a 🟡 rule) and Low (a nit). Take the lower level when two fit. Only Critical and High open a PR and a Slack message; Medium and Low appear in the final message and nowhere else.

## The review record

A run that finds nothing to fix opens no PR, so it would leave nothing for the next run to see. It writes the record instead: it pushes the reviewed merge commit to a new branch `cursor/post-merge-review-reviewed-pr-<N>`, and the skip check looks for that branch with `git ls-remote --heads origin`. A run that opens a fix PR needs no record, because the PR's "Follow-up to #N" line does that job.

Why a branch and not a comment on the merged PR: the prompt never comments on a pull request and `gh` is read-only for it, so a comment would need a write path the prompt forbids. Anyone who can comment could also plant a marker comment and suppress the review of their own merge, while creating a branch needs push access. The branch adds no commit and no file, so it needs no path outside the one the prompt already allows (a new `cursor/` branch), and it starts no CI run, because CI runs for pushes to `master`, `experiments/**`, `_integration/**`, and tags, not `cursor/**`. The cost is one small branch per reviewed merge with no fix, which a maintainer can delete in bulk; deleting one only means the next run for that PR reviews it again. The run never retries a failed push and says `Record: not written (<reason>)` in its final message.

The review range follows the same fix as Workiva/tpm-utility-apps#925: on a two-parent merge the prompt reviews `merge-base...HEAD^2`, because `merge-base...HEAD` also covers every PR that merged after this one branched. A squash merge uses `HEAD^1`.

## Tests

```bash
node --test automations/post-merge-review/tests/prompt.test.ts   # also part of pnpm run test:node
```
