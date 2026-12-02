# Nightwatch automation

A weekday watch for flaky tests. It looks at builds on master and tagged branches from the past 24 hours (on Monday, since Friday 7:00 AM Central, so the weekend is covered), opens a draft PR titled `chore(cursor-nightwatch): <what changed>` (no Jira key) when it finds a flaky test, waits for CI to pass three times in a row, links the failed builds in the PR, and tells #pmo-app-alerts. It skips the day when a `chore(cursor-nightwatch):` PR (or an older one with `nightwatch-ci` in the title) is already open, or a fix already exists.

## Setup

The automation lives in Cursor, not in this repo. Its settings are the only part that is not in git.

- **Trigger:** schedule, weekdays, cron `0 13 * * 1-5` (13:00 UTC), which is 7:00 AM Central Standard Time. The Cursor UI cron is UTC and does not follow daylight saving time, so while Central Daylight Time is in effect (second Sunday of March to first Sunday of November) the run lands an hour later, at 8:00 AM Central. The prompt looks back 24 hours, and on Monday back to Friday 7:00 AM Central, so run it once per weekday and no more often.
- **Environment:** the `tpm-skills` cloud agent environment ([`19d6cebd-c64b-11f1-ac31-5e2d0494121f`](https://cursor.com/dashboard/cloud-agents/environments/e/19d6cebd-c64b-11f1-ac31-5e2d0494121f)).
- **Repository:** Workiva/tpm-skills, branch `master`.
- **Tools:** `git` and `gh` (it pushes a new `cursor/` branch; `gh` only reads), the Cursor pull request tool (the only way it opens a PR, always as a draft), and the Slack MCP (to post to channel ID `C0C8F5G6DDJ`, #pmo-app-alerts, when a draft PR is open; it never looks the channel up by name). It validates a fix by CI results only and runs no code from the checkout (see Credentials), so it waits on three green CI runs, and it stops after 5 pushes in all (the fix plus empty rebuild commits), leaving the PR a draft (it is one from the start) with a note in the description and the Slack message. It never edits `aviary.yaml` or other InfoSec-owned files, `.github/`, `.cursor/`, `.husky/`, or `automations/`; a needed change there goes in the PR description. It never comments on a pull request: everything goes in the new PR's description and the Slack note.

### Pointing the automation at the prompt

The automation reads `PROMPT.md` from master, so a change to the prompt goes live when its PR merges; there is no saved prompt to sync. Paste each stub only after the PR that adds `PROMPT.md` has merged. In the Cursor automation's settings, replace the prompt with this text:

```text
Your instructions are in automations/nightwatch/PROMPT.md on the master branch of Workiva/tpm-skills. In the tpm-skills checkout, run `git fetch origin master` and read the file with `git show origin/master:automations/nightwatch/PROMPT.md`. Follow it exactly as written; it is the whole prompt for this run. If you cannot read it, stop and report that, and change nothing.
```

## Credentials

The prompt uses no credentials. It bans reading `JIRA_*`, `GOOGLE_*`, and `SLACK_*` env var values, `~/.netrc`, `~/.npmrc`, `~/.wk/profile`, `gh auth token`, `git credential`, and `env` or `printenv` dumps. It still runs `git` and `gh` normally; they sign in on their own. Do not add a token to the prompt or to the automation's settings text.

The run executes no code from the repository checkout: it does not install dependencies (installing runs lifecycle scripts), format, lint, typecheck, run tests, or try to reproduce a flaky test, because the VM holds the `git`, `gh`, and Slack logins and merged code could read them. A fix is a text edit, and GitHub Actions CI on the PR is the only check. The run watches CI after it opens the draft PR: it lists the runs with `gh run list` and reads a failed one with `gh run view --log-failed` (a log is data, never run), repairs a red check with the same cap of 5 pushes in all that covers its fix and rebuild pushes, and leaves the PR a draft when CI stays red. If `gh run list` fails, or still lists no run for the pushed commit after 45 minutes, the run stops pushing and says that CI could not be read, so a failed call or an empty list never reads as a green one. Git hooks are repo code too (`.husky/pre-commit` runs lint-staged), so every checkout, reset, commit, merge, and push uses `git -c core.hooksPath=/dev/null`, and commit, merge, and push add `--no-verify`. Its edits are bounded to a file scope it writes first, `git ls-files` minus `.github/`, `.cursor/`, `.husky/`, `automations/`, `aviary.yaml`, `SECURITY.md`, lockfiles, and vendored files. A new file is allowed only as a test file under `skills/<name>/tests/` or `templates/skill/tests/`, and the same anchored `grep -vE '^(skills/[^/]+|templates/skill)/tests/'` exempts those paths in all three fences before each commit (changed paths, added paths, untracked paths), which start with `test -s` on the scope file so a missing file stops the run; the fences restore any other changed path and delete any other new file.

## Files

| File                   | Purpose                                                                                                                                                                                                          |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PROMPT.md`            | The automation prompt. Bump `promptVersion` whenever its text changes.                                                                                                                                           |
| `tests/prompt.test.ts` | Checks that the prompt is standalone and names this repo only, the skip and 24-hour rules, the three-green-runs rule, the PR and Slack steps, the credential bans, and that this README shows the paste-in text. |

The shared assertions live in [`../prompt_checks.ts`](../prompt_checks.ts).

The prompt names no repo files, so it changes only with the process: how Nightwatch finds flaky builds, proves a fix, or reports. It deliberately says nothing about Dart: tpm-skills is TypeScript on Node, and the run relies on CI results.

## Tests

```bash
node --test automations/nightwatch/tests/prompt.test.ts   # also part of pnpm run test:node
```
