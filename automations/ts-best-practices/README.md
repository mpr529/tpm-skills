# TS Best Practices automation

A monthly pass that runs pstack's `/typescript-best-practices` skill over every TypeScript file in the repo and opens one draft PR with the fixes. It uses the `typescript-best-practices` skill that cloud agents already have installed from the pstack plugin, edits only code under `skills/` and `templates/`, and tells #pmo-app-alerts when it opens a PR or fails.

While the repo has no `.ts` or `.tsx` file the run ends `clean` with nothing opened or posted, so the schedule can be on before the first TypeScript file lands and that file gets checked without anyone remembering to turn it on.

## Setup

The automation lives in Cursor, not in this repo. Its settings are the only part that is not in git.

- **Trigger:** schedule, the 11th of every month at 2:41 AM Central (cron `41 2 11 * *`, time zone `America/Chicago`). The minute is odd and the hour is the middle of the night, away from the 8 AM Cloud Build run and the repo's weekly Renovate (Saturday 00:00 UTC) and security scan (Tuesday 02:55 UTC) crons. Other monthly runs use other days so no two overlap: No Comments on the 1st, Correct on the 4th and 18th, the prose pass on the 25th, and the matching automations in Workiva/tpm-utility-apps on the 10th and 17th. Check those in the Cursor UI before changing this one.
- **Environment:** the `tpm-skills` cloud agent environment ([`19d6cebd-c64b-11f1-ac31-5e2d0494121f`](https://cursor.com/dashboard/cloud-agents/environments/e/19d6cebd-c64b-11f1-ac31-5e2d0494121f)), with the pstack plugin from the `workiva-ai-marketplace` plugin installed. The prompt itself installs nothing and runs no repository code, but that environment's own `.cursor/environment.json` does: `.cursor/install.sh` runs `pnpm install --frozen-lockfile` and `uv sync`, and `.cursor/start.sh` runs on every boot, on the VM that holds the logins. Before you turn the schedule on, give this automation an environment with no repository install or start script (the base image plus pstack), or the no-code-execution rule holds only for what the agent types. If the `typescript-best-practices` skill is missing, the run stops before any git command, changes nothing, and posts a failure to #pmo-app-alerts.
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

The run works one group at a time: each `skills/<name>` folder, then `templates`, in path order. It resumes where the last merged run stopped. Each run that opens a PR ends with one empty marker commit, `chore: ts-best-practices pass, resume from group <folder>`, naming the first group it did not cover, or `resume from none (all groups covered)`. The repo merges with merge commits, so after the PR merges the marker is on master, and the next run finds it with `git log` and starts at that folder. The lookup is `git log`, `sed`, and `grep -F` in the prompt: it reads no PR text and runs no repo code, and the folder stays in a file. With no marker, a `none` marker, or a folder that left scope, the first group is `(year * 12 + month) mod group count`. A run keeps starting groups until its context is close to full (time and a large next group are not reasons to stop), restores a group it cannot finish, and says why it stopped.

Every commit goes through a fence that unstages and reverts anything outside the scope file. After the fixes, the run bumps each changed skill with four hand edits (patch, since behavior never changes): `version` and `updated` in `SKILL.md`, the `**Version:**` line, and one changelog row in `process-reference.md`. That is the only way it touches those two files, and CI's version-bump check and the SkillEvaluator gate then run on the draft PR. It never uses a `Skill-Version-Skip` trailer, and a change under `test/`, `evals/`, or `templates/` needs no bump.

## What it reads

Only merged code: the tracked `.ts` and `.tsx` files under `skills/` and `templates/` as they are on `origin/master`, the repo's `AGENTS.md`, and the installed pstack skill. It never reads the title, body, comments, or reviews of a pull request or issue, and never takes a fix or a test from that text; its one `gh` call lists the head branch names of open PRs for the skip check. Even so, it runs no repo code (see below), the same as [Correct](../correct/README.md), which does read PR comments.

## No code execution

The run holds the cloud agent's logins, and code in the checkout can read them, so it never runs anything from the tree, master or its own edits: no install, package script, test, linter, formatter, type checker, `pnpm run ci`, `bump:skill`, SkillEvaluator install or gate, or interpreter on a file from the tree, and no command copied from `AGENTS.md`, `package.json`, or a workflow. Commits and pushes use `git -c core.hooksPath=/dev/null` and `--no-verify`, so no git hook runs either. The repo's CI on the draft PR (format, lint, typecheck, tests, the version-bump check, the SkillEvaluator gate), which has no access to those logins, is the only check, and the PR says that no check ran on the VM and that it must not be marked ready until CI is green. Because nothing is compiled or formatted on the VM, a failing check is expected now and then: before merging, the reviewer drops every file a failing check names and lets CI run again. A PR left open with a red check makes the next scheduled run skip. Because nothing is compiled or formatted on the VM, the run makes only fixes it can confirm by reading the code, matches the style of the lines around each edit, and reports the rest open.

## Credentials

The prompt uses no credentials. It bans reading `JIRA_*`, `GOOGLE_*`, and `SLACK_*` env var values, `~/.netrc`, `~/.npmrc`, `~/.wk/profile`, `gh auth token`, `git credential`, and `env` or `printenv` dumps. It still runs `git` and `gh` normally; they sign in on their own. Do not add a token to the prompt or to the automation's settings text.

## Files

| File                  | Purpose                                                                                                                                                                                                                                                                                                          |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PROMPT.md`           | The automation prompt. Bump `promptVersion` whenever its text changes.                                                                                                                                                                                                                                           |
| `test/prompt.test.ts` | Checks the installed-skill check, the scope command, the write set and what it forbids, the fence, the hand version bump, the merged-code-only input rule, the no-code-execution rule and hook-skipping commits, the PR title format, the Slack rules, the credential bans, and this README's stub and schedule. |

The prompt invokes the installed pstack skill and never vendors a copy of it; a test fails if a `typescript-best-practices` skill folder or `SKILL.md` appears in the repo.

## Tests

```bash
node --test automations/ts-best-practices/test/prompt.test.ts   # also part of pnpm run test:node
```
