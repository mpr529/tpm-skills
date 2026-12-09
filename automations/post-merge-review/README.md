# Post Merge Review automation

After a pull request merges into master, an independent review of the PR's own changes, done by reading with a fixed method and severity scale (Critical, High, Medium, Low; only Critical and High pass the gate). It stays silent for version-bump commits, commits by rmconsole-readonly-wk, commits that are not a PR merge, a PR another run already reviewed (found on GitHub only, by the exact phrase "Follow-up to #N" that every fix PR carries in its description: every Slack post comes with such a PR), a review with nothing Critical or High, and a fix that already exists. After the review it also checks master CI on the merge commit (see [Master CI](#master-ci)): a red run that the merge caused is a Critical finding and goes through the same gate. Otherwise it opens one draft PR titled `chore(cursor-review): <what you fixed>` (no Jira key) with the fix and tells #pmo-app-alerts which PR it opened and which merged PR caused the issue.

## Setup

The automation lives in Cursor, not in this repo. Its settings are the only part that is not in git.

- **Trigger:** GitHub, pull request merged, repository Workiva/tpm-skills.
- **Environment:** the `tpm-skills` cloud agent environment ([`19d6cebd-c64b-11f1-ac31-5e2d0494121f`](https://cursor.com/dashboard/cloud-agents/environments/e/19d6cebd-c64b-11f1-ac31-5e2d0494121f)).
- **Repository:** Workiva/tpm-skills, branch `master`.
  The agent never installs dependencies or runs the repo's scripts or tests, because the merged code under review must not run on a VM that holds logins. CI on the draft PR is its only check, so the environment needs no `pnpm install`. The run watches CI after it opens the draft PR: it lists the runs with `gh run list` and reads a failed one with `gh run view --log-failed` (a log is data, never run), repairs a red check with at most 3 pushes in all, and leaves the PR a draft when CI stays red. If `gh run list` fails, or still lists no run for the pushed commit after 45 minutes, the run stops pushing and says that CI could not be read, so a failed call or an empty list never reads as a green one. Its edits are bounded to a file scope it writes first, `git ls-files` minus `.github/`, `.cursor/`, `.husky/`, `automations/`, `aviary.yaml`, `SECURITY.md`, lockfiles, and vendored files, with a new file allowed only as a test file under `skills/<name>/tests/` or `templates/skill/tests/`. The same anchored `grep -vE '^(skills/[^/]+|templates/skill)/tests/'` exempts those paths in all three fences before each commit (changed paths, added paths, untracked paths), which start with `test -s` on the scope file so a missing file stops the run; the fences restore any other changed path and delete any other new file.
- **Tools:** `git` and `gh` for reading, the Cursor pull request tool (to open the draft PR), the Slack MCP, post-only (to post in channel ID `C0C8F5G6DDJ`, #pmo-app-alerts; it never reads Slack and never looks the channel up by name), and `gh` for read commands (`gh pr list`, `gh pr checks`, `gh run view`). It pushes only to a new `cursor/` branch. It never comments on a pull request: everything goes in the new PR's description and the Slack message.

### Pointing the automation at the prompt

The automation reads `PROMPT.md` from master, so a change to the prompt goes live when its PR merges; there is no saved prompt to sync. Paste each stub only after the PR that adds `PROMPT.md` has merged. In the Cursor automation's settings, replace the prompt with this text:

```text
Your instructions are in automations/post-merge-review/PROMPT.md on the master branch of Workiva/tpm-skills. In the tpm-skills checkout, run `git fetch origin master` and read the file with `git show origin/master:automations/post-merge-review/PROMPT.md`. Follow it exactly as written; it is the whole prompt for this run. If you cannot read it, stop and report that, and change nothing.
```

## Credentials

The prompt uses no credentials. It bans reading `JIRA_*`, `GOOGLE_*`, and `SLACK_*` env var values, `~/.netrc`, `~/.npmrc`, `~/.wk/profile`, `gh auth token`, `git credential`, and `env` or `printenv` dumps. It still runs `git` and `gh` normally; they sign in on their own. Do not add a token to the prompt or to the automation's settings text.

## Files

| File                   | Purpose                                                                                                                                                                                                                                                                                         |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PROMPT.md`            | The automation prompt. Bump `promptVersion` whenever its text changes.                                                                                                                                                                                                                          |
| `tests/prompt.test.ts` | Checks that the prompt is standalone and names this repo only, the skip check, the review range, the master CI check and its already-red skip, the quiet conditions, the draft PR and #pmo-app-alerts steps, the push rules, the credential bans, and that this README shows the paste-in text. |

The shared assertions live in [`../prompt_checks.ts`](../prompt_checks.ts). The prompt reads the repo standards from `AGENTS.md`, `CONTRIBUTING.md`, and `REVIEW.md` instead of copying them, so a change to those rules needs no change here.

## Review method and severity

The prompt does not depend on a review slash command, because runs reported that the command it used to name is not available, so they reviewed by hand and still assigned severities. The run reads `git diff` for the range and every changed file in full, in a fixed order (security, correctness, destructive actions, delivery, tests and docs), and reads `REVIEW.md` for the repo's red and yellow marks. A finding needs a file and line, a concrete failure, and a trigger it confirmed by reading. The prompt carries the scale: Critical (exposes a credential or secret, runs untrusted code or text with the VM's credentials, bypasses a gate, destroys data, or breaks CI or the release for everyone), High (normal use hits it and a shipped skill, script, workflow, or automation breaks its stated contract, a gate is weakened, or a `REVIEW.md` 🔴 rule is broken), Medium (a narrower case, a missing test, a misleading doc, a 🟡 rule) and Low (a nit). Take the lower level when two fit. Only Critical and High open a PR and a Slack message; Medium and Low appear in the final message and nowhere else.

Git hooks are repo code too (`.husky/pre-commit` runs lint-staged), so the run starts every git command that can fire one with `git -c core.hooksPath=/dev/null` (the detached checkout included) and adds `--no-verify` to commit, merge, and push.

The review range follows the same fix as Workiva/tpm-utility-apps#925: on a two-parent merge the prompt reviews `merge-base...HEAD^2`, because `merge-base...HEAD` also covers every PR that merged after this one branched. A squash merge uses `HEAD^1`.

## Master CI

A PR whose branch was behind master can pass its own CI and still turn master red once it merges. So after the review, the run lists master's runs for the merge commit with `gh run list --commit <full sha>` and waits up to 45 minutes until every run is `completed`. For each red run (`failure`, `timed_out`, `startup_failure`) it checks master just before the merge: the nearest first-parent commit that is not a `Bump version to` commit, since a version bump says nothing about the code. It compares failed jobs, not whole runs: a job that was already red before the merge for a reason in the tree is not the merge's doing, and the run opens nothing for it, but an earlier infrastructure failure or a different red job never hides a new break. An earlier result that is neither green nor red (`cancelled`, `skipped`, and the like) counts as unknown, and so opens nothing. Before the gate it fetches `origin/master`, and if a later commit's run of the same workflow is green, master was fixed in the meantime and it opens nothing; a red later run is compared job by job, so a fix to the new break counts even while an older job stays red. A workflow that filters its triggers on paths (such as a deploy workflow) may not run on the commit it compares against; that, an earlier `startup_failure`, or an earlier run with no jobs counts as unknown, and the run does not wait out the 45 minutes for it. It also opens nothing for a red run whose `gh run view --log-failed` log shows a runner, network, registry, credential, or rate-limit failure, or when it cannot read CI at all; it says so in its final message. A red run the merge caused is Critical. The fix follows the same rules as a review fix: one draft PR, the same file scope, the same CI watch and push cap, and the same #pmo-app-alerts message, which also links the red run. It never reverts the merged PR and never deletes or weakens a failing test to get green. An open PR that already edits the failing files counts as an existing fix.

## Tests

```bash
node --test automations/post-merge-review/tests/prompt.test.ts   # also part of pnpm run test:node
```
