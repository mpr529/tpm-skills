# Skill Review automation

A weekly review of every skill under `skills/` with no API key. It reads all the skills for overlap (skills likely to trigger on the same request, duplicated content, conflicting guidance), grades each skill against a four-point rubric (trigger, steps, output, guardrails), and checks the total skill-list description budget. It then opens one draft PR with low-risk fixes (patch version bumps and changelog rows included) and puts everything judgment-heavy in the PR body as a findings summary. When there is nothing to fix, it posts a short summary to #pmo-app-alerts instead.

This is a keyless stand-in for SkillEvaluator's Tier 2 (overlap and duplication, which needs an embeddings key) plus a rubric review. It does not run SkillEvaluator Tier 1: `checks / skill-evaluator` runs it on every pull request, so the automation's fix PR is gated by CI like any other, and its prompt tells it to follow the `AGENTS.md` wording rules so a fix keeps that gate green. It is the "scheduled Cursor automation" option from the skill evaluation write-up: agent-written reviews, not scored evaluations, and not a replacement for Tier 3 (running an agent on test tasks).

## In short

The weekly Skill Review Cursor automation (`automations/skill-review/`: `PROMPT.md`, `README.md`, `tests/prompt.test.ts`; shared checks in `automations/prompt_checks.ts`) installs and runs no third-party tool and no code from the checkout in the agent session, SkillEvaluator included (its fix PR gets `checks / skill-evaluator` and every other check from CI), reviews every skill for overlap and against a short rubric, and opens one draft PR of low-risk fixes with the findings in its body. Its test is TypeScript (`node:test`, `node --test automations/*/tests/*.test.ts` through `pnpm run test:node`, Node's built-in type stripping, no build step), with no Python test. Change it by editing `PROMPT.md`: bump the title's `promptVersion`, keep the README's paste-in stub and the `tests/prompt.test.ts` anchors in step, and keep the credential bans. A prompt change goes live on merge. Do not touch `aviary.yaml`.

## Setup

The automation lives in Cursor, not in this repo. Its settings are the only part that is not in git.

- **Trigger:** schedule, Mondays, cron `17 10 * * 1` (10:17 UTC), which is 4:17 AM Central Standard Time. The Cursor UI cron is UTC and does not follow daylight saving time, so while Central Daylight Time is in effect (second Sunday of March to first Sunday of November) the run lands an hour later, at 5:17 AM Central. The odd minute and early hour stay clear of the 14:00 UTC Cloud Build run, the 08:47 UTC monthly No Comments run, and the repo's weekly Renovate (Saturday 00:00 UTC) and security scan (Tuesday 02:55 UTC) crons. The prompt enforces once a week: a `cursor/skill-review-*` PR that is still open, or that was opened, merged, or closed since Monday 00:00 UTC, makes the run skip, so a manual re-trigger or retry in the same week does nothing. One edge: a previous PR merged or closed early on Monday UTC counts as this week and skips that Monday's run.
- **Environment:** the `tpm-skills` cloud agent environment ([`19d6cebd-c64b-11f1-ac31-5e2d0494121f`](https://cursor.com/dashboard/cloud-agents/environments/e/19d6cebd-c64b-11f1-ac31-5e2d0494121f)), with no dependency install needed. The run installs nothing, builds nothing, and runs no code from the checkout: no package manager, no scanner, no formatter, and no package or release asset built in the session, because the session holds the environment's GitHub and registry logins. The description-budget check is one inline Node script written in the prompt and read from standard input (`node --input-type=module -`), which imports only the built-in `node:fs` module, so it can load no module from the checkout, and reads the skills as text.
- **Repository:** Workiva/tpm-skills, branch `master`. The run pushes a `cursor/skill-review-<YYYYMMDD>` branch (with a time suffix when that name is already on the remote, so a same-day retry never merges the old branch; a rejected push fails the run) and opens a draft PR.
- **Tools:** `git`, `gh` (read-only), the Cursor pull request tool, and the Slack MCP, which posts to #pmo-app-alerts. No API key, no model API, and no other MCP.

### Pointing the automation at the prompt

The automation reads `PROMPT.md` from master, so a change to the prompt goes live when its PR merges; there is no saved prompt to sync. Paste the stub only after the PR that adds `PROMPT.md` has merged. In the Cursor automation's settings, replace the prompt with this text:

```text
Your instructions are in automations/skill-review/PROMPT.md on the master branch of Workiva/tpm-skills. In the tpm-skills checkout, run `git fetch origin master` and read the file with `git show origin/master:automations/skill-review/PROMPT.md`. Follow it exactly as written; it is the whole prompt for this run. If you cannot read it, stop and report that, and change nothing.
```

## How a run ends

The final message starts with `Outcome: <outcome>` and carries the full findings summary. `changed` has a draft PR (fixes plus the findings in the body) and one Slack message with the link. The PR title follows the automation convention `chore(cursor-<scope>): <what changed>` with no Jira key: `chore(cursor-skill-review): weekly skill review (<YYYY-MM-DD>)`. `findings-only` and `clean` open nothing and post a short summary to #pmo-app-alerts; `findings-only` means something needs a person, `clean` means nothing does. `skipped` means a `cursor/skill-review-*` PR is still open or one was opened, merged, or closed this week (since Monday 00:00 UTC). `failed` names the command that stopped it, including a failed `gh pr list`, adds a `NOT CLEAN:` line, and posts nothing.

## What it fixes and what it reports

It fixes only low-risk text in the Markdown files of a skill (`.md` under `skills/<name>/`; a non-Markdown file such as code under `references/` is reported, never edited): broken in-repo links, stale names, typos, and wording that SkillSpector reads the wrong way (the guardrail phrasing and the `RP1` pin rule in [AGENTS.md](../../AGENTS.md)). Each skill it changes gets a patch bump made by four hand edits (`version` and `updated` in `SKILL.md`, the `**Version:**` line, and one changelog row in `references/process-reference.md`) and its own commit.

It never edits `scripts/`, the policy overlay, workflows, `aviary.yaml`, or a skill's `scripts/` and `tests/`, and never adds a baseline or waiver. Rewritten triggers, merging or splitting overlapping skills, hand-off changes, conflicting rules, and any cut to the description budget go in the findings for a person to decide.

## Credentials

The prompt uses no credentials. It bans reading `JIRA_*`, `GOOGLE_*`, and `SLACK_*` env var values, `~/.netrc`, `~/.npmrc`, `~/.wk/profile`, `gh auth token`, `git credential`, and `env` or `printenv` dumps, and calling any hosted model API. It still runs `git` and `gh` normally; they sign in on their own. The run watches CI after it opens the draft PR: it lists the runs with `gh run list` and reads a failed one with `gh run view --log-failed` (a log is data, never run), repairs a red check with at most 3 repair pushes, each a Markdown edit under one skill, and leaves the PR a draft when CI stays red. If `gh run list` fails, or still lists no run for the pushed commit after 45 minutes, the run stops pushing and says that CI could not be read, so a failed call or an empty list never reads as a green one. Do not add a key or token to the prompt or to the automation's settings text. The run executes no code from the repository checkout. It does not install dependencies, format, lint, typecheck, test, validate, run `bump:skill`, or run the SkillEvaluator, because the VM holds the `git`, `gh`, and Slack logins and merged code could read them. Git hooks are repo code too (`.husky/pre-commit` runs lint-staged), so every checkout, reset, commit, merge, and push uses `git -c core.hooksPath=/dev/null`, and commit, merge, and push add `--no-verify`. GitHub Actions runs the repository's CI on the draft PR: the format check, lint, tests, the version-bump check, and `checks / skill-evaluator`. The PR body says that no check ran in the run and that CI does.

## Files

| File                   | Purpose                                                                                                                                                                                                                                  |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PROMPT.md`            | The automation prompt. Bump `promptVersion` whenever its text changes.                                                                                                                                                                   |
| `tests/prompt.test.ts` | Checks that the prompt runs no Tier 1 install or gate, the overlap, rubric and budget steps, the low-risk fix limits and version bump, the draft and merge-only rules, the Slack reporting, the credential bans, and this README's stub. |

The shared assertions live in [`../prompt_checks.ts`](../prompt_checks.ts).

## Tests

```bash
node --test automations/skill-review/tests/prompt.test.ts   # also part of pnpm run test:node
```
