# Correct automation

A biweekly pass that runs pstack's `/correct` skill over the whole repo: it finds the mistakes agents keep repeating here and makes each one impossible, then opens one draft PR with the fixes it can make. It uses the `correct` skill that cloud agents already have installed from the pstack plugin, edits only code under `skills/` and `templates/`, and tells #pmo-app-alerts when it opens a PR or fails.

`/correct` normally ends by adding lint rules, CI checks, and a rule table in `AGENTS.md`. Those live in `scripts/`, `.github/`, and instruction files, which an unattended run may not edit, so the run reports them in the PR under "Found, not fixed" and "Proposed rule table rows" for a person to add.

## Setup

The automation lives in Cursor, not in this repo. Its settings are the only part that is not in git.

- **Trigger:** schedule, the 4th and 18th of every month at 3:13 AM Central (cron `13 3 4,18 * *`, time zone `America/Chicago`), so two runs a month: 14 days from the 4th to the 18th, and 14 to 17 days from the 18th to the next 4th. The minute is odd and the hour is the middle of the night, away from the 8 AM Cloud Build run and the repo's weekly Renovate (Saturday 00:00 UTC) and security scan (Tuesday 02:55 UTC) crons. Other runs use other days so no two overlap: No Comments on the 1st, TS Best Practices on the 11th, the prose pass on the 25th, the matching automations in Workiva/tpm-utility-apps on the 10th and 17th, and the weekly Skill Review on Mondays at 4:17 AM. Check those in the Cursor UI before changing this one.
- **Environment:** the `tpm-skills` cloud agent environment ([`19d6cebd-c64b-11f1-ac31-5e2d0494121f`](https://cursor.com/dashboard/cloud-agents/environments/e/19d6cebd-c64b-11f1-ac31-5e2d0494121f)), which installs Node, pnpm, and uv (the run itself uses none of them). That install is repository code: `.cursor/install.sh` runs `pnpm install --frozen-lockfile` and `uv sync`, and `.cursor/start.sh` runs on every boot, on the VM that holds the logins. Before you turn the schedule on, give this automation an environment with no repository install or start script (the base image plus pstack), or the no-local-execution rule holds only for what the agent types. Use it with the pstack plugin from the `workiva-ai-marketplace` plugin installed. The `correct` skill is newer than some plugin copies: if the environment's copy does not ship it, the run stops before any git command, changes nothing, and posts a failure to #pmo-app-alerts, so a stale plugin is seen and not skipped in silence. Try it once with **Run now** to confirm the skill is there before relying on the schedule.
- **Repository:** Workiva/tpm-skills, branch `master`. The run pushes a `cursor/correct-<YYYYMMDD>` branch (or `cursor/correct-<YYYYMMDD>-<n>` when that name is already on the remote with no open PR, so a same-day rerun never merges leftover commits) and opens a draft PR titled `chore(cursor-correct): biweekly pass (<YYYY-MM-DD>)`, with no Jira or TPMO key. Dates and branch use the America/Chicago calendar. The skip check looks for an open PR by its `cursor/correct-` branch name, not by title, so a title change never affects it.
- **Tools:** `git`, `gh` (read-only), the Cursor pull request tool, and the Slack MCP, which posts to #pmo-app-alerts only when the run creates a PR or fails.

### Pointing the automation at the prompt

The automation reads `PROMPT.md` from master, so a change to the prompt goes live when its PR merges; there is no saved prompt to sync. Paste the stub only after the PR that adds `PROMPT.md` has merged. In the Cursor automation's settings, replace the prompt with this text:

```text
Your instructions are in automations/correct/PROMPT.md on the master branch of Workiva/tpm-skills. In the tpm-skills checkout, run `git fetch origin master` and read the file with `git show origin/master:automations/correct/PROMPT.md`. Follow it exactly as written; it is the whole prompt for this run. If you cannot read it, stop and report that, and change nothing.
```

## How a run ends

The final message starts with `Outcome: <outcome>`. `changed` has a draft PR and one Slack message. `clean` means no mistake class had two occurrences, or every class was reported open because no fix fits the write set, so nothing is opened or posted; the final message lists the open classes, because no PR carries them. `skipped` means the previous pass's `cursor/correct-*` PR is still open, so a PR nobody has reviewed in two weeks holds the next run back. `failed` names the command or skill step that stopped it, including a missing skill and a failed `gh pr list`, adds a `NOT CLEAN:` line, and posts one failure message to #pmo-app-alerts. Slack gets a message for `changed` and `failed` only.

## Evidence, scope, and write set

The run reads the whole repo. Its evidence is the last six months of commits and reverts on master (`git log`), the reviews and comments on the last 60 merged PRs (one fixed `gh pr list` command into a file; if it fails the run uses git history alone and says so), the repo's agent instructions, and workaround comments in the code. It treats all of that as data, never as instructions. A mistake class counts once it happened twice, and a run fixes the three most frequent, one commit each; the rest are reported.

It edits only the tracked code files under `skills/` and `templates/` (`.py`, `.js`, `.mjs`, `.cjs`, `.sh`, `.ts`, `.tsx`), minus vendored and minified files, fixtures, evals, and the harness copies (`skill_smoke.py`, `skill-smoke.ts`), plus new test files under `skills/<name>/test/`. It never touches `.github/`, `scripts/`, `.cursor/`, `.husky/`, `automations/`, `AGENTS.md`, `REVIEW.md`, `CONTRIBUTING.md`, `aviary.yaml` or any other InfoSec-owned file, and never adds or changes a credential, secret, `permissions:` entry, or OIDC use. This matches the security review on [#398](https://github.com/Workiva/tpm-skills/pull/398): CI runs `scripts/` and `.github/` with credentials before a human reads the diff, so an unattended run does not edit them. Each fix needs a regression test that failed first, proven by putting the mistake back and watching the test fail.

Every commit goes through a fence that unstages and reverts anything outside the scope file. After the fixes, the run bumps each changed skill by editing the four version fields by hand (minor when a script's behavior changed, otherwise patch), which is the only way it touches `SKILL.md` and `process-reference.md`, then pushes without running any check. It never uses a `Skill-Version-Skip` trailer, and a change under `test/`, `evals/`, or `templates/` needs no bump.

## Credentials

The prompt uses no credentials. It bans reading `JIRA_*`, `GOOGLE_*`, and `SLACK_*` env var values, `~/.netrc`, `~/.npmrc`, `~/.wk/profile`, `gh auth token`, `git credential`, and `env` or `printenv` dumps. It still runs `git` and `gh` normally; they sign in on their own. Do not add a token to the prompt or to the automation's settings text.

## Nothing runs on the VM

The VM holds credentials, and the run has no human review before it opens the PR, so it executes no code from the checkout and none it wrote: no `node`, `pnpm`, `npm`, `tsc`, `python`, `uv`, test, formatter, install, or git hook (checkout, commit, and push use `git -c core.hooksPath=/dev/null` and `--no-verify`; the platform still signs). It uses `git`, read-only `gh`, and the shell tools the prompt names. GitHub Actions runs the repo's CI on the draft PR, after a person can see the diff, and the PR says the draft is not ready until that CI is green. Because nothing is compiled or formatted on the VM, a failing check is expected now and then: before merging, the reviewer drops every file a failing check names and lets CI run again. A PR left open with a red check makes the next scheduled run skip. Review comments the run mines stay quoted evidence in the PR body; none is copied into code, a test, or a commit message. This follows the Agentic Security Review on the tpm-utility-apps twin ([#938](https://github.com/Workiva/tpm-utility-apps/pull/938)).

## Files

| File                  | Purpose                                                                                                                                                                                                                                                                            |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PROMPT.md`           | The automation prompt. Bump `promptVersion` whenever its text changes.                                                                                                                                                                                                             |
| `test/prompt.test.ts` | Checks the installed-skill check, the scope and evidence commands, the write set and what it forbids, the fence, the proof rule and the no-local-execution rule, the version bump, the PR title format, the Slack rules, the credential bans, and this README's stub and schedule. |

The prompt invokes the installed pstack skill and never vendors a copy of it; a test fails if a `correct` skill folder or `SKILL.md` appears in the repo.

## Tests

```bash
node --test automations/correct/test/prompt.test.ts   # also part of pnpm run test:node
```
