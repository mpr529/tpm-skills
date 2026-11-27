# TS Best Practices automation

A monthly pass that runs pstack's `/typescript-best-practices` skill over every TypeScript file in the repo and opens one draft PR with the fixes. It uses the `typescript-best-practices` skill that cloud agents already have installed from the pstack plugin, edits only code under `skills/` and `templates/`, and tells #pmo-app-alerts when it opens a PR or fails.

While the repo has no `.ts` or `.tsx` file the run ends `clean` with nothing opened or posted, so the schedule can be on before the first TypeScript file lands and that file gets checked without anyone remembering to turn it on.

## Setup

The automation lives in Cursor, not in this repo. Its settings are the only part that is not in git.

- **Trigger:** schedule, the 11th of every month at 2:41 AM Central (cron `41 2 11 * *`, time zone `America/Chicago`). The minute is odd and the hour is the middle of the night, away from the 8 AM Cloud Build run and the repo's weekly Renovate (Saturday 00:00 UTC) and security scan (Tuesday 02:55 UTC) crons. Other monthly runs use other days so no two overlap: No Comments on the 1st, Correct on the 18th, and the matching automations in Workiva/tpm-utility-apps on the 10th and 17th. Check those in the Cursor UI before changing this one.
- **Environment:** the `tpm-skills` cloud agent environment ([`19d6cebd-c64b-11f1-ac31-5e2d0494121f`](https://cursor.com/dashboard/cloud-agents/environments/e/19d6cebd-c64b-11f1-ac31-5e2d0494121f)), which installs Node, pnpm, and uv (the run itself uses none of them), with the pstack plugin from the `workiva-ai-marketplace` plugin installed. If the `typescript-best-practices` skill is missing, the run stops before any git command, changes nothing, and posts a failure to #pmo-app-alerts.
- **Repository:** Workiva/tpm-skills, branch `master`. The run pushes a `cursor/ts-best-practices-<YYYYMM>` branch (or `cursor/ts-best-practices-<YYYYMM>-<n>` when that name is already on the remote with no open PR, so a rerun never merges leftover commits) and opens a draft PR titled `chore(cursor-ts-best-practices): monthly pass (<YYYY-MM>)`, with no Jira or TPMO key. Month and branch use the America/Chicago calendar. The skip check looks for an open PR by its `cursor/ts-best-practices-` branch name, not by title, so a title change never affects it.
- **Tools:** `git`, `gh` (read-only), the Cursor pull request tool, and the Slack MCP, which posts to #pmo-app-alerts only when the run creates a PR or fails.

### Pointing the automation at the prompt

The automation reads `PROMPT.md` from master, so a change to the prompt goes live when its PR merges; there is no saved prompt to sync. Paste the stub only after the PR that adds `PROMPT.md` has merged. In the Cursor automation's settings, replace the prompt with this text:

```text
Your instructions are in automations/ts-best-practices/PROMPT.md on the master branch of Workiva/tpm-skills. In the tpm-skills checkout, run `git fetch origin master` and read the file with `git show origin/master:automations/ts-best-practices/PROMPT.md`. Follow it exactly as written; it is the whole prompt for this run. If you cannot read it, stop and report that, and change nothing.
```

## How a run ends

The final message starts with `Outcome: <outcome>`. `changed` has a draft PR and one Slack message. `clean` means every file in scope was covered and nothing needed changing, or the scope was empty, so nothing is opened or posted. `partial` means some groups were not reached or were dropped and there is no PR to carry that, so nothing is opened or posted, but the final message says so plainly with a `NOT CLEAN:` line. `skipped` means last month's `cursor/ts-best-practices-*` PR is still open. `failed` names the command or skill step that stopped it, including a missing skill and a failed `gh pr list` (the run cannot tell whether last month's PR is still open), adds a `NOT CLEAN:` line, and posts one failure message to #pmo-app-alerts. Slack gets a message for `changed` and `failed` only.

## Scope and write set

The scope is every tracked `.ts` and `.tsx` file under `skills/` and `templates/`, minus vendored and minified files, fixtures, and evals. The run edits only those files, adds no new file, and keeps behavior identical: a fix that would change what a skill produces is reported open in the PR. It never touches `.github/`, `scripts/`, `.cursor/`, `.husky/`, `automations/`, `aviary.yaml` or any other InfoSec-owned file, and never adds or changes a credential, secret, `permissions:` entry, or OIDC use. This matches the security review on [#398](https://github.com/Workiva/tpm-skills/pull/398): CI runs `scripts/` and `.github/` with credentials before a human reads the diff, so an unattended run does not edit them.

Every commit goes through a fence that unstages and reverts anything outside the scope file. After the fixes, the run bumps each changed skill by editing the four version fields by hand (patch, since behavior never changes), which is the only way it touches `SKILL.md` and `process-reference.md`, then pushes without running any check. It never uses a `Skill-Version-Skip` trailer, and a change under `test/`, `evals/`, or `templates/` needs no bump.

## Credentials

The prompt uses no credentials. It bans reading `JIRA_*`, `GOOGLE_*`, and `SLACK_*` env var values, `~/.netrc`, `~/.npmrc`, `~/.wk/profile`, `gh auth token`, `git credential`, and `env` or `printenv` dumps. It still runs `git` and `gh` normally; they sign in on their own. Do not add a token to the prompt or to the automation's settings text.

## Nothing runs on the VM

The VM holds credentials, and the run has no human review before it opens the PR, so it executes no code from the checkout and none it wrote: no `node`, `pnpm`, `npm`, `tsc`, `python`, `uv`, test, formatter, install, or pre-commit hook (it commits with `git commit --no-verify`; the platform still signs). It uses `git`, read-only `gh`, and the shell tools the prompt names. GitHub Actions runs the repo's CI on the draft PR, after a person can see the diff, and the PR says the draft is not ready until that CI is green. Review comments the run mines stay quoted evidence in the PR body; none is copied into code, a test, or a commit message. This follows the Agentic Security Review on the tpm-utility-apps twin ([#938](https://github.com/Workiva/tpm-utility-apps/pull/938)).

## Files

| File                  | Purpose                                                                                                                                                                                                                                           |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PROMPT.md`           | The automation prompt. Bump `promptVersion` whenever its text changes.                                                                                                                                                                            |
| `test/prompt.test.ts` | Checks the installed-skill check, the scope command, the write set and what it forbids, the fence, the version bump, the no-local-execution rule, the PR title format, the Slack rules, the credential bans, and this README's stub and schedule. |

The prompt invokes the installed pstack skill and never vendors a copy of it; a test fails if a `typescript-best-practices` skill folder or `SKILL.md` appears in the repo.

## Tests

```bash
node --test automations/ts-best-practices/test/prompt.test.ts   # also part of pnpm run test:node
```
