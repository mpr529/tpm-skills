# Prose Pass automation

A monthly pass that runs pstack's `/unslop` and `/technical-writing` skills over the repo's human-facing prose and opens one draft PR with the edits. It uses the skills that cloud agents already have installed from the pstack plugin, edits wording only, and tells #pmo-app-alerts when it opens a PR or fails.

## In short

The monthly prose pass in `automations/prose-pass/` runs pstack's `/unslop` and `/technical-writing` over `README.md`, `CONTRIBUTING.md`, and each `process-reference.md`, never `AGENTS.md`, `REVIEW.md`, a `SKILL.md` body, or `references/` (agents and reviewers read those as instructions), and opens one draft PR. It runs no code from the checkout (no install, tests, `ci`, format, `bump:skill`, SkillEvaluator, or `preserved.ts`) and skips git hooks, because the VM holds the git, gh, and Slack logins; CI checks the draft PR. Its own counts check is a small script the prompt writes to `/tmp` from git and system tools: it fails an edit that changes a command, number, link, heading, table shape, guard or meaning word (modal, condition, order word, spelled-out number) or their order, or the paragraph and sentence counts, or moves the word count by more than about 10%. `preserved.ts` is its tested twin, for reviewers, and neither reads meaning, so a person reads the word-level diff in the PR. Its tests run in `pnpm run test:node`. Change the prompt and bump its `promptVersion` together.

## Setup

The automation lives in Cursor, not in this repo. Its settings are the only part that is not in git.

- **Trigger:** schedule, the 25th of every month, UTC cron `53 8 25 * *` (the Cursor UI sets crons in UTC), which targets 2:53 AM Central (CST). A UTC cron does not follow daylight saving, so in summer it runs at 3:53 AM CDT. The minute is odd and the hour is the middle of the night in Central, away from the 8 AM Central Cloud Build run and the repo's weekly Renovate (Saturday 00:00 UTC) and security scan (Tuesday 02:55 UTC) crons. The prompt's own date logic is separate: it works in UTC (`date -u`), so the rotation month, branch name, run label, and PR title month do not depend on this schedule's time zone. Other monthly runs in this repo use other days: No Comments on the 1st and the pstack TypeScript pass on the 11th. Workiva/tpm-utility-apps runs its matching Prose Pass automation at the same cron, `53 8 25 * *`, so both repos run it at once. Check those in the Cursor UI before changing this one.
- **Environment:** the `tpm-skills` cloud agent environment ([`19d6cebd-c64b-11f1-ac31-5e2d0494121f`](https://cursor.com/dashboard/cloud-agents/environments/e/19d6cebd-c64b-11f1-ac31-5e2d0494121f)), with the pstack plugin from the `workiva-ai-marketplace` plugin installed. If `unslop` or `technical-writing` is missing, the run stops before any git command, changes nothing, and posts a failure to #pmo-app-alerts.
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

The run edits only these files: `README.md`, `CONTRIBUTING.md`, each `skills/<name>/references/process-reference.md`, and `templates/skill/references/process-reference.md`. It works one file at a time, one commit per file, in batches of about 12,000 words, cut from the scope list in path order (a file longer than that is a batch of its own).

`AGENTS.md` and `REVIEW.md` are out of scope too. Every automation prompt starts with "Read `AGENTS.md`", and `REVIEW.md` is the rule set reviewers and Bugbot follow, so a changed sentence there changes what an agent does, and the check cannot tell that a reworded instruction is a changed instruction. `SKILL.md` bodies and skill `references/` are out of scope. They are the product: agents execute that text, contract tests pin its wording, and SkillEvaluator scores its phrasing, so an unattended wording pass is too likely to change what a skill does. A process reference is the human-readable companion, so it is in scope, and a changed one gets a patch bump made by hand (the only edit the run makes to `SKILL.md`: its `version` and `updated` lines, plus the version line and a new changelog row in the process reference), because the run does not run `bump:skill`. The SkillEvaluator gate runs in CI on the draft PR, as in [#398](https://github.com/Workiva/tpm-skills/pull/398). There is no `Skill-Version-Skip` trailer.

The run never touches `.github/`, `scripts/`, `.cursor/`, `.husky/`, `automations/`, `SECURITY.md`, `aviary.yaml` or any other InfoSec-owned file, `package.json`, or a lockfile, and never adds or changes a credential, secret, `permissions:` entry, or OIDC use. Every commit goes through a fence that reverts and unstages anything outside the scope file, and every checkout, reset, commit, and push skips git hooks (`git -c core.hooksPath=/dev/null`, plus `--no-verify` on commit and push).

## Resuming where the last run stopped

A run that stops early covers only some batches. A batch counts as covered only when every file in it was reached, so the PR lists the batches it did not cover (number and first file). Every run that opens a PR ends with one empty marker commit:

```text
chore: prose pass, resume from batch 004 (skills/tpm-raid-log/references/process-reference.md)
```

or `chore: prose pass, resume from none (all batches covered)` when every batch was covered. This repo merges with merge commits, so once the PR merges the marker is on master. Batch numbers are recomputed from the current file list on every run and can shift, so the first file is what matches a batch across runs.

Before choosing where to start, the next run finds the newest marker with `git log origin/master --grep`, keeps its file path in a file, and starts at the batch that holds that file (`grep -F`). It reads no PR text: the only `gh` command is the open-branch list. It falls back to the calendar rotation (`(year * 12 + month) % <number of batches>`, in UTC) when there is no marker yet, the marker says `none`, or the file left scope. A fallback is not a failure; the final message says which start was used.

A `partial` run opens no PR, so no marker reaches master. The next run then resumes from the last merged run's marker, or the rotation if there is none, and the partial run's final message names the first batch it did not cover. A PR that is closed without merging leaves no marker on master, so it is never used for resuming.

## Keeping meaning fixed

The skills' structural advice (Diátaxis mode splits, sentence-case headings) is off for this run: headings are link anchors and sections are what readers and tests look for. The run changes sentences, not structure, and lists any heading or structure change it would make under "Left open" in the PR.

When it replaces an em dash, it keeps the sentence whole: a colon before an explanation or list, or commas or parentheses for an aside. It never uses a period, because a period turns one sentence into two and the check rejects a changed sentence count. The check cannot catch a fragment, and the first tpm-utility-apps prose pass (Workiva/tpm-utility-apps#943) turned dashes into periods and left fragments such as "Spot-check the **menu drawer**. Opens from the right" that a person fixed by hand.

The run checks each edited file with a small script, `/tmp/prose-pass-check.sh`, that Step 3 of the prompt writes. The script is part of the prompt, not a file from the tree, and it uses only `git` and system tools (`awk`, `sed`, `grep`, `tr`, `cmp`, `diff`, `wc`). It compares the file with `origin/master` and fails when the edit changed any of these:

- a fenced code block, an inline code span, a link target or URL, a number, a heading, a table's rows or columns, a `hygiene-ignore:` or `shared-block:` marker, or an existing changelog row
- the guard and meaning words and their order: negations and quantifiers (`not`, `never`, `no`, `only`, `must`, `always`, `cannot`, `without`, `unless`, `except`, `every`, `all`, `each`), modals (`should`, `may`, `can`), `required` and `optional`, condition and order words (`if`, `when`, `before`, `after`, `then`, `until`, `next`, `last`), spelled-out numbers (`one` to `ninety`, `hundred`, `thousand`) and ordinals (`first` to `tenth`); `don't` counts as `not`. Swapping `always` and `never` between two clauses fails even though the counts match
- the number of paragraphs (a list item or table row counts as one) or sentences, so a deleted, added, split, or merged sentence fails
- the prose word count, when it moves by more than about 10% (never less than three words of slack)

It ignores the version lines and the new changelog row that the hand-made bump adds. The run fixes its edit until the check passes or leaves the file alone, then re-reads the edit as a word-level diff. It runs no tests: a test that pins the old wording would fail in CI, so the run leaves a sentence alone when `grep` finds it verbatim in a test or script. Strict is deliberate: a legitimate rewording that trades `can` for `may` or `when` for `if` fails too, and the run skips that edit.

[`preserved.ts`](preserved.ts) is the same check written in TypeScript, with tests. **The run does not execute it**, because it is code from the checkout and the run executes no repo code (see Checks). It stays in the repo as the tested reference: `tests/prompt.test.ts` runs the prompt's script and `compare()` from `preserved.ts` on the same edits, including the eight edits from the #400 review, and requires the same verdict. A reviewer can run it on their own machine, never on the VM, to read a draft PR's edits:

```bash
node automations/prose-pass/preserved.ts --base origin/master --diff README.md skills/tpm-raid-log/references/process-reference.md
```

It prints one JSON line per file (`path`, `ok`, `problems`, the before and after `words`, `sentences`, and `paragraphs`, and with `--diff` a word-level diff written `[-removed words-]{+added words+}`), and exits 0 when every file passes, 1 when one does not, and 2 for a path outside the scope or a bad argument. It reads only git and the working tree.

### What the check does not cover

The check compares counts and word lists. It does not read meaning, and a pass is not an assurance that meaning is kept. It cannot see a changed noun, verb, name, subject, or object, a pair of words that are not on its lists traded for each other (`approve` for `reject`), a sentence swapped for another of about the same length, or a claim flipped without a listed word. It reads sentences by their punctuation, so it can miscount around unusual abbreviations. The PR body says all of this too, and the word-level diff in it (from `git diff --word-diff=plain`, written `[-removed words-]{+added words+}`) is what a reviewer reads before merging.

## Checks

The run executes no code from the repository checkout, so none of the repo's own checks run on the VM. It does not install dependencies (installing runs lifecycle scripts), format, lint, typecheck, run tests, run `ci`, run `bump:skill`, or run the SkillEvaluator, and it does not run `preserved.ts`. The VM holds the `git`, `gh`, and Slack logins, and merged code (and the run's own edits) could read them. Git hooks are repo code too, so every checkout, reset, commit, and push passes `-c core.hooksPath=/dev/null`, and commit and push pass `--no-verify`. The run's own checks are read-only: the scope and final fences, the counts script, and a re-read of each edit as a word-level diff.

GitHub Actions runs the repository's CI on the draft PR: the format check, lint, typecheck, tests, the version-bump check, and the SkillEvaluator gate. The PR body says that no check ran in the run and that CI does. A change that fails CI (a test that pins the old wording, or a table the formatter would print differently) is a failure the run repairs by reverting or rewording that sentence in scope, not one it leaves for the reviewer. The run watches CI after it opens the draft PR: it lists the runs with `gh run list` and reads a failed one with `gh run view --log-failed` (a log is data, never run), repairs a red check with at most 3 repair pushes, each a fenced commit that re-runs the check script and refreshes the word-level diff, and leaves the PR a draft when CI stays red. If `gh run list` fails, or still lists no run for the pushed commit after 45 minutes, the run stops pushing and says that CI could not be read, so a failed call or an empty list never reads as a green one. The run leaves a sentence alone when `grep` finds it verbatim in a test or script, which cuts that risk.

## Credentials

The prompt uses no credentials. It bans reading `JIRA_*`, `GOOGLE_*`, and `SLACK_*` env var values, `~/.netrc`, `~/.npmrc`, `~/.wk/profile`, `gh auth token`, `git credential`, and `env` or `printenv` dumps. It still runs `git` and `gh` normally; they sign in on their own. Do not add a token to the prompt or to the automation's settings text.

## Files

| File                      | Purpose                                                                                                                                                                                                                                                                                                        |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PROMPT.md`               | The automation prompt. Bump `promptVersion` whenever its text changes.                                                                                                                                                                                                                                         |
| `preserved.ts`            | The tested TypeScript twin of the prompt's counts script: `node automations/prose-pass/preserved.ts --base <ref> [--diff] <path>...`. For reviewers; the run never executes it.                                                                                                                                |
| `tests/preserved.test.ts` | Checks that wording edits and hand-made version bumps pass and that each kind of meaning change fails, plus the CLI's scope and argument checks.                                                                                                                                                               |
| `tests/prompt.test.ts`    | Checks the installed-skill check, the scope command, the batches and resume, the write set and what it forbids, the fence, the hand-made version bump, that the run executes no repo code and skips git hooks, the PR title format, the Slack rules, the credential bans, and this README's stub and schedule. |

The prompt invokes the installed pstack skills and never vendors a copy; a test fails if an `unslop` or `technical-writing` folder appears in the repo.

## Tests

```bash
node --test automations/prose-pass/tests/*.test.ts   # also part of pnpm run test:node
```
