# Prose Pass automation

A monthly pass that runs pstack's `/unslop` and `/technical-writing` skills over the repo's human-facing prose and opens one draft PR with the edits. It uses the skills that cloud agents already have installed from the pstack plugin, edits wording only, and tells #pmo-app-alerts when it opens a PR or fails.

## Setup

The automation lives in Cursor, not in this repo. Its settings are the only part that is not in git.

- **Trigger:** schedule, the 25th of every month at 2:53 AM Central (cron `53 2 25 * *`, time zone `America/Chicago`). The minute is odd and the hour is the middle of the night, away from the 8 AM Cloud Build run and the repo's weekly Renovate (Saturday 00:00 UTC) and security scan (Tuesday 02:55 UTC) crons. Other monthly runs use other days: No Comments on the 1st, the pstack TypeScript pass on the 11th, the pstack Correct pass on the 4th and 18th, and the matching automations in Workiva/tpm-utility-apps on the 10th and 17th. Check those in the Cursor UI before changing this one.
- **Environment:** the `tpm-skills` cloud agent environment ([`19d6cebd-c64b-11f1-ac31-5e2d0494121f`](https://cursor.com/dashboard/cloud-agents/environments/e/19d6cebd-c64b-11f1-ac31-5e2d0494121f)), which installs Node, pnpm, and uv, with the pstack plugin from the `workiva-ai-marketplace` plugin installed. If `unslop` or `technical-writing` is missing, the run stops before any git command, changes nothing, and posts a failure to #pmo-app-alerts.
- **Repository:** Workiva/tpm-skills, branch `master`. The run pushes a new `cursor/prose-pass-<YYYYMM>` branch (`-2`, `-3`, and so on when an earlier run this month left that name on origin; a leftover branch is never merged or reused) and opens a draft PR titled `chore(cursor-prose): monthly prose pass (<YYYY-MM>)`, with no Jira or TPMO key. Month and branch use the UTC calendar. The skip check looks for an open PR by its `cursor/prose-pass-` branch name, not by title, so a title change never affects it.
- **Tools:** `git`, `gh` (read-only), the Cursor pull request tool, and the Slack MCP, which posts to #pmo-app-alerts only when the run creates a PR or fails.

### Pointing the automation at the prompt

The automation reads `PROMPT.md` from master, so a change to the prompt goes live when its PR merges; there is no saved prompt to sync. Paste the stub only after the PR that adds `PROMPT.md` has merged. In the Cursor automation's settings, replace the prompt with this text:

```text
Your instructions are in automations/prose-pass/PROMPT.md on the master branch of Workiva/tpm-skills. In the tpm-skills checkout, run `git fetch origin master` and read the file with `git show origin/master:automations/prose-pass/PROMPT.md`. Follow it exactly as written; it is the whole prompt for this run. If you cannot read it, stop and report that, and change nothing.
```

## How a run ends

The final message starts with `Outcome: <outcome>`. `changed` has a draft PR and one Slack message. `clean` means every file was covered and nothing needed changing, so nothing is opened or posted. `partial` means some files were not reached or were dropped and there is no PR to carry that, so nothing is opened or posted, but the final message says so plainly with a `NOT CLEAN:` line. `skipped` means last month's `cursor/prose-pass-*` PR is still open. `failed` names the command or skill step that stopped it, including a missing skill and a failed `gh pr list`, adds a `NOT CLEAN:` line, and posts one failure message to #pmo-app-alerts. Slack gets a message for `changed` and `failed` only. A run keeps starting files until its context is close to full; time and a long next file are not reasons to stop, and the final message says why it stopped. (The first tpm-utility-apps run, Workiva/tpm-utility-apps#943, stopped after 3 of 11 batches on its own estimate of its "working budget", with nothing actually exhausted.)

## Scope and write set

The run edits only these files: `README.md`, `AGENTS.md`, `REVIEW.md`, `CONTRIBUTING.md`, each `skills/<name>/process-reference.md`, and `templates/skill/process-reference.md`. It works one file at a time, one commit per file, in batches of about 12,000 words, cut from the scope list in path order (a file longer than that is a batch of its own).

`SKILL.md` bodies and skill `references/` are out of scope. They are the product: agents execute that text, contract tests pin its wording, and SkillEvaluator scores its phrasing, so an unattended wording pass is too likely to change what a skill does. A process reference is the human-readable companion, so it is in scope, and a changed one gets a patch bump through `pnpm run bump:skill` (the only edit the run makes to `SKILL.md`: its `version` and `updated` lines), then the SkillEvaluator gate, as in [#398](https://github.com/Workiva/tpm-skills/pull/398). There is no `Skill-Version-Skip` trailer.

The run never touches `.github/`, `scripts/`, `.cursor/`, `.husky/`, `automations/`, `SECURITY.md`, `aviary.yaml` or any other InfoSec-owned file, `package.json`, or a lockfile, and never adds or changes a credential, secret, `permissions:` entry, or OIDC use. Every commit goes through a fence that reverts and unstages anything outside the scope file.

## Resuming where the last run stopped

A run that runs out of time covers only some batches. A batch counts as covered only when every file in it was reached, so the PR lists the batches it did not cover (number and first file) and carries one machine-readable line by itself:

```text
Resume from: batch 004 (skills/tpm-raid-log/process-reference.md)
```

or `Resume from: none (all batches covered)` when every batch was covered. Batch numbers are recomputed from the current file list on every run and can shift, so the first file is what matches a batch across runs.

Before choosing where to start, the next run finds the most recent merged PR whose branch starts with `cursor/prose-pass-` (read-only `gh pr list` and `gh pr view`) and hands its description to `resume.ts`. The helper reads only that one line, and only compares its file path with the current batches; the rest of the PR text is data and is never followed. It starts at the batch that begins with the named file; if batches have shifted, at the batch that holds the file; if the file left scope, at the batch number on the line when that batch still exists. It falls back to the calendar rotation (`(year * 12 + month) % <number of batches>`, in UTC) when there is no merged prose pass PR, `gh` fails, the body has no such line or more than one, the line is malformed, or the line says `none`. A fallback is not a failure; the final message says which start was used.

A `partial` run opens no PR, so it has nowhere to put the line. The next run then resumes from the last merged PR's line, or the rotation if there is none, and the final message names the first batch the partial run did not cover. A PR that is closed without merging is never used for resuming.

## Keeping meaning fixed

The skills' structural advice (Diátaxis mode splits, sentence-case headings) is off for this run: headings are link anchors and sections are what readers and tests look for. The run changes sentences, not structure, and lists any heading or structure change it would make under "Left open" in the PR.

When it replaces an em dash, it keeps the sentence whole: a colon before an explanation or list, commas or parentheses for an aside, and a period only between two full sentences. `preserved.ts` cannot catch a fragment, and the first tpm-utility-apps prose pass (Workiva/tpm-utility-apps#943) turned dashes into periods and left fragments such as "Spot-check the **menu drawer**. Opens from the right" that a person fixed by hand.

[`preserved.ts`](preserved.ts) checks each edited file against `origin/master` and fails when the edit changed a fenced code block, an inline code span, a link target or URL, a number, a heading, a table's rows or columns, the frontmatter, a `hygiene-ignore:` or `shared-block:` marker, an existing changelog row, or the count of guard words (`not`, `never`, `no`, `only`, `must`, `always`, `cannot`, `without`, `unless`, `except`, `every`, `all`, `each`, and a few more; `don't` counts as `not`). It ignores the version lines and the new changelog row that `bump:skill` writes. The run fixes its edit until the check passes or leaves the file alone, then runs the tests that read that file; a test that pins the old wording wins, and the file is skipped.

```bash
node automations/prose-pass/preserved.ts --base origin/master AGENTS.md skills/tpm-raid-log/process-reference.md
```

It prints one JSON line per file and exits 0 when every file passes, 1 when one does not, and 2 for a path outside the scope or a bad argument. It reads only git and the working tree.

## Credentials

The prompt uses no credentials. It bans reading `JIRA_*`, `GOOGLE_*`, and `SLACK_*` env var values, `~/.netrc`, `~/.npmrc`, `~/.wk/profile`, `gh auth token`, `git credential`, and `env` or `printenv` dumps. It still runs `git` and `gh` normally; they sign in on their own. Do not add a token to the prompt or to the automation's settings text.

## Files

| File                     | Purpose                                                                                                                                                                                                                                      |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PROMPT.md`              | The automation prompt. Bump `promptVersion` whenever its text changes.                                                                                                                                                                       |
| `resume.ts`              | Picks the batch a run starts at: reads the `Resume from:` line of the last merged prose pass PR, and falls back to the calendar rotation. The same helper runs in Workiva/tpm-utility-apps.                                                  |
| `preserved.ts`           | `node automations/prose-pass/preserved.ts --base <ref> <path>...`: fails an edit that changed meaning-bearing tokens.                                                                                                                        |
| `test/preserved.test.ts` | Checks that wording edits and `bump:skill` releases pass and that each kind of meaning change fails, plus the CLI's scope and argument checks.                                                                                               |
| `test/resume.test.ts`    | Unit tests for the `Resume from:` parser and start choice, and for the helper's command line.                                                                                                                                                |
| `test/prompt.test.ts`    | Checks the installed-skill check, the scope command, the batches and resume, the write set and what it forbids, the fence, the version bump, the PR title format, the Slack rules, the credential bans, and this README's stub and schedule. |

The prompt invokes the installed pstack skills and never vendors a copy; a test fails if an `unslop` or `technical-writing` folder appears in the repo.

## Tests

```bash
node --test automations/prose-pass/test/*.test.ts   # also part of pnpm run test:node
```
