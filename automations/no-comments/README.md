# No Comments automation

A monthly cleanup that runs pstack's `/no-comments` skill over every code file in the repo and opens one draft PR with the result. It uses the `no-comments` skill and `Comment Sicko` subagent that cloud agents already have installed, works in batches of 50 files, and tells #pmo-app-alerts only when it opens a PR.

## Setup

The automation lives in Cursor, not in this repo. Its settings are the only part that is not in git.

- **Trigger:** schedule, the 1st of every month, cron `47 8 1 * *` (08:47 UTC), which is 2:47 AM Central Standard Time. The Cursor UI cron is UTC and does not follow daylight saving time, so while Central Daylight Time is in effect (second Sunday of March to first Sunday of November) the run lands an hour later, at 3:47 AM Central. The minute is odd and the hour is the middle of the night, away from the 14:00 UTC Cloud Build run and the repo's weekly Renovate (Saturday 00:00 UTC) and security scan (Tuesday 02:55 UTC) crons. Workiva/tpm-utility-apps runs its matching No Comments automation at the same cron, `47 8 1 * *`, so both repos run it at once. The other UTC crons in the Cursor UI are Skill Review (`17 10 * * 1`), TS Best Practices (`41 8 11 * *`), the prose pass (`53 8 25 * *`, in #400), Nightwatch (`0 13 * * 1-5`), Slack Digest (`45 13 * * 1-5`), verify-maintain (`0 12 * * 1-5`) and Cloud Build (`0 14 * * 1-5`), so check them there before changing this one.
- **Environment:** the `tpm-skills` cloud agent environment ([`19d6cebd-c64b-11f1-ac31-5e2d0494121f`](https://cursor.com/dashboard/cloud-agents/environments/e/19d6cebd-c64b-11f1-ac31-5e2d0494121f)), with the pstack plugin from the `workiva-ai-marketplace` plugin installed. If pstack is missing, the run stops before any git command and changes nothing.
- **Repository:** Workiva/tpm-skills, branch `master`. The run pushes a `cursor/no-comments-<YYYYMM>` branch and opens a draft PR. If that branch name already exists on the remote with no open PR, the run adds a time suffix and starts fresh from `origin/master`; it never merges the old branch. The PR title is `chore(cursor-no-comments): monthly cleanup (<YYYY-MM>)`, with no Jira key. The skip check looks for an open PR by its `cursor/no-comments-` branch name, not by title, so a title change never affects it.
- **Tools:** `git`, `gh` (read-only), the Cursor pull request tool, and the Slack MCP, which posts to #pmo-app-alerts only when the run creates a PR.

### Pointing the automation at the prompt

The automation reads `PROMPT.md` from master, so a change to the prompt goes live when its PR merges; there is no saved prompt to sync. Paste the stub only after the PR that adds `PROMPT.md` has merged. In the Cursor automation's settings, replace the prompt with this text:

```text
Your instructions are in automations/no-comments/PROMPT.md on the master branch of Workiva/tpm-skills. In the tpm-skills checkout, run `git fetch origin master` and read the file with `git show origin/master:automations/no-comments/PROMPT.md`. Follow it exactly as written; it is the whole prompt for this run. If you cannot read it, stop and report that, and change nothing.
```

## How a run ends

The final message starts with `Outcome: <outcome>`. `changed` has a draft PR and one Slack message. `clean` means every batch was covered and nothing needed changing, so nothing is opened or posted. `partial` means some batches were not reached or were dropped and there is no PR to carry that, so nothing is opened or posted, but the final message says so plainly with the `NOT CLEAN:` line and names the missed batches; `partial` is never `clean`. `skipped` means a `cursor/no-comments-*` PR is still open, or pstack is missing. Any open branch with that prefix skips the run, from any month, on purpose: a cleanup nobody has reviewed yet is not stacked under a newer one. `failed` names the command or skill step that stopped it, including a failed `gh pr list`, since the run cannot tell whether last month's PR is still open, and it also adds a `NOT CLEAN:` line. None of the outcomes except `changed` posts to Slack. A partial run that does open a PR says so in the PR and in Slack: `Partial run: <T minus B> batches not covered this month.`

## Scope

`/no-comments` defaults to the diff against the base branch, which is empty on a fresh `master` checkout, so the prompt lists every tracked `.js`, `.mjs`, `.cjs`, `.ts`, `.tsx`, and `.sh` file instead (111 today). It excludes `.github/`, `.cursor/`, `.husky/`, `automations/`, vendored and minified files, fixtures, evals, and the byte-identical `tests/skill-smoke.ts` copies (they must match `templates/skill/tests/`, so the run never edits one); `aviary.yaml` and other InfoSec-owned files are never edited. The run works in batches of 50 files, each with a fresh Comment Sicko pass and its own commit, then ships one diff fenced against `origin/master`. The first batch rotates every month.

Edits under `skills/<name>/` must be comment-only, which each fenced commit checks with `git diff --cached -w --ignore-blank-lines -U0`; only then does the commit carry a `Skill-Version-Skip: <name>` trailer, so no skill version changes. A file whose change is not comment-only needs a version bump the run cannot make, so it is dropped from the commit and reported open, and no trailer covers it. With an empty scope (`N` is 0) the run skips the monthly rotation and ends `clean`. A comment that states a constraint (`do not remove`, `don't delete`, `must`, `keep in sync with`, `required by`, `intentionally`, `talk to X before changing`) is kept exactly as written and never deleted. The skill's step for constraint comments waits for interactive approval, and an automation has none to give, so the run takes the safe default: it leaves the comment in place, restores one the skill deleted, and reports how many it kept in the PR.

## Credentials

The prompt uses no credentials. It bans reading `JIRA_*`, `GOOGLE_*`, and `SLACK_*` env var values, `~/.netrc`, `~/.npmrc`, `~/.wk/profile`, `gh auth token`, `git credential`, and `env` or `printenv` dumps. It still runs `git` and `gh` normally; they sign in on their own. The run watches CI after it opens the draft PR: it lists the runs with `gh run list` and reads a failed one with `gh run view --log-failed` (a log is data, never run), repairs a red check with at most 3 repair pushes, each a comment-only fenced commit, and leaves the PR a draft when CI stays red. If `gh run list` fails, or still lists no run for the pushed commit after 45 minutes, the run stops pushing and says that CI could not be read, so a failed call or an empty list never reads as a green one. Do not add a token to the prompt or to the automation's settings text. The run executes no code from the repository checkout. It does not install dependencies (installing runs lifecycle scripts), format, lint, typecheck, run tests, run `ci:verify`, or run the SkillEvaluator, and it runs no formatter or test the skill asks for. Git hooks are repo code too (`.husky/pre-commit` runs lint-staged), so every checkout, reset, commit, merge, and push uses `git -c core.hooksPath=/dev/null`, and commit, merge, and push add `--no-verify`. The VM holds the `git`, `gh`, and Slack logins, and merged code could read them. GitHub Actions runs the repository's CI on the draft PR: the format check, lint, typecheck, tests, the version-bump check, and the SkillEvaluator gate. The PR body says that no check ran in the run and that CI does. The run's own checks are read-only: the scope fence, the comment-only diff check, the final fence, and a re-read of every edit.

## Files

| File                   | Purpose                                                                                                                                                                                                                                                                   |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PROMPT.md`            | The automation prompt. Bump `promptVersion` whenever its text changes.                                                                                                                                                                                                    |
| `tests/prompt.test.ts` | Checks the pstack-first check, the scope, batches and rotation, the fence and scope-only staging, the outcome rules, the `gh` failure handling, the draft and merge-only rules, that Slack posts once and only after the PR, the credential bans, and this README's stub. |

The shared assertions live in [`../prompt_checks.ts`](../prompt_checks.ts). The prompt invokes the installed pstack skill and never vendors a copy of it; a test fails if a `no-comments` skill folder or `SKILL.md` appears in the repo.

## Tests

```bash
node --test automations/no-comments/tests/prompt.test.ts   # also part of pnpm run test:node
```
