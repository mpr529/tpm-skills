# Skill test upkeep automation

A scheduled Cursor automation keeps the tests for the repo's skills honest. Every skill under `skills/<name>/` ships a `test/` folder that pins what the skill promises: its tables, formulas, templates, scripts, and rules. Skills change, and a test that nobody re-reads goes stale or ends up checking nothing. Each weekday the automation picks one skill, re-reads its docs and scripts against its tests, adds a test for any promise nothing checks, strengthens any test that would pass whatever the docs said, proves each change by breaking the doc on purpose, and opens one pull request for a person to review. When nothing needs fixing it opens nothing. It never pushes to master.

This is the tpm-skills counterpart of the `verify-maintain` automation in Workiva/tpm-utility-apps. That repo has an app per verification skill; this one has a skill per test suite, so the rotation walks `skills/*` and the method is written into [`PROMPT.md`](PROMPT.md) instead of vendored.

## Files

| File                  | Purpose                                                                                                                      |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `PROMPT.md`           | The automation prompt. Bump `promptVersion` whenever its text changes.                                                       |
| `pick.ts`             | `node automations/verify-maintain/pick.ts`: chooses today's skill from the rotation, skipping skills with an open upkeep PR. |
| `test/pick.test.ts`   | Checks the rotation reaches every skill, skips open PRs, rejects bad branch names, and honors `--target`.                    |
| `test/prompt.test.ts` | Checks that the files and commands the prompt names exist, that its rules stay in place, and that this README matches it.    |

Everything here is plain Node (Node built-ins only), run by `pnpm run test:node`.

## Why one skill per run

The unit of work is one skill: read its docs, scripts, and tests, run the suite, mutate the docs to prove each test can fail. Doing that for twenty skills in one run would mean one pull request mixing twenty skills' test changes, a diff nobody can review and a run long enough to time out. So the prompt rotates instead.

- **Rotation.** `pick.ts` sorts the `skills/*` folders by name and takes the one at (Monday to Friday days since 1970-01-01) modulo the count. Consecutive weekday runs walk the whole list, so with a weekday schedule every skill is maintained once every N runs (four weeks for twenty skills), and a new skill joins the rotation by existing. A Saturday or Sunday run takes the next Monday's skill. There is no stored state, so a failed or skipped run delays nothing but itself, and a person can predict any day's pick with `--date`.
- **At most one PR per run, by construction.** One skill per run means one `test/` folder edited, one branch (`cursor/test-upkeep-<skill>-<YYYYMMDD>`, dated in America/Chicago like the rotation), and one pull request. Drift seen in other skills is reported in the run's final message, not fixed.
- **Open PRs do not pile up.** Before picking, the run writes the open `cursor/test-upkeep-*` branch names to a file with a fixed `gh | grep` command, and `pick.ts --open-branches-file` skips any skill that already has one, moving to the next skill in order. Branch names are untrusted text, so they never reach a shell command line, and `pick.ts` rejects any name that is not `^cursor/test-upkeep-<skill>-<YYYYMMDD>$`. If every skill has an open PR, or the file holds a name that fails that check, the run stops as `blocked`.
- **Untested skills jump the queue.** `node scripts/validate-skills.ts` (also CI) runs first. A skill with no tests, an empty test file, an untested script, or a drifted harness copy (`skill-smoke.ts`) becomes the target regardless of the rotation.
- **Tests only.** The run edits `skills/<skill>/test/` and nothing else, so it never needs a skill version bump (tests are not shipped in the package). A skill bug it finds is reported, not fixed.
- **Manual runs.** Start a run by hand and add a line such as `target: tpm-raid-log` to maintain a specific skill, for example after a large change to one skill.

## Hard rules in the prompt

The prompt forbids credentials, other branches, pull request comments, review-thread resolution, and edits outside the chosen skill's `test/` folder. The credential rule follows the `verify-maintain` prompt in tpm-utility-apps: no Jira, Google, or Slack credentials (`JIRA_*`, `GOOGLE_*`, `SLACK_*`, `~/.netrc`, `~/.npmrc` tokens), no Jira, Confluence, Google, Slack, Monday, or Datadog tools, and it adds the repo's own bans: no `gh auth token`, `git credential`, or `~/.wk/profile`, and no dumping the environment. The run is merge-only (no rebase, no force-push), keeps commit signing and authorship as the environment sets them, and never touches `aviary.yaml` or other InfoSec-owned files. The tests it writes are deterministic and offline.

## Setting up the Cursor automation

Create it in Cursor under **Automations** (cursor.com/automations), as someone who can edit the team's automations. Nothing here runs until you do.

1. **New automation**, named `Skill test upkeep`.
2. **Repository:** `Workiva/tpm-skills`, branch `master`. Use the repository's default environment: the committed [`.cursor/environment.json`](../../.cursor/environment.json) installs Node and the pnpm workspace the tests need.
3. **Trigger:** schedule, Monday to Friday, once a day. Weekday-only is what the rotation assumes; a daily schedule also works.
4. **Model:** a capable coding model that can read several files, run a test suite, and edit docs temporarily to check a test. Avoid the smallest tier. Write down which one you chose in the automation's description.
5. **Tools and permissions:** allow the pull request tool, so the run can open its one pull request, and nothing else it does not need. Turn off the Jira, Confluence, Google, Slack, Monday, and Datadog integrations for this automation (the prompt already forbids them, so this is a second lock). Add no secrets.
6. **Prompt.** The automation reads `PROMPT.md` from master, so a change to the prompt takes effect when its PR merges. Replace the long prompt with this text:

   ```text
   Your instructions are in automations/verify-maintain/PROMPT.md on the master branch of Workiva/tpm-skills. In the tpm-skills checkout, run `git fetch origin master` and read the file with `git show origin/master:automations/verify-maintain/PROMPT.md`. Follow it exactly as written; it is the whole prompt for this run. If you cannot read it, stop and report that, and change nothing.
   ```

7. **Notifications (optional):** point the automation's own run-finished notification at the team's PMO alerts channel, so a `blocked` run is seen. The prompt does not post to Slack itself.
8. **Try it once** with **Run now** and the extra line `target: tpm-raid-log`. Expect `clean` or `changed`, one pull request at most, and a final message listing the promises covered. Then turn the schedule on.

## Reading a run

The final message ends with the outcome. `changed` has a pull request: review it like any change to a skill's tests, and check that its diff stays inside one `skills/<skill>/test/` folder and that each new test names the mutation that proved it. `clean` means every promise had a test that fails when it breaks and nothing needed fixing. `blocked` names what stopped it, such as `pnpm install` failing. Skill bugs the run found are in the pull request body or the final message and are never fixed by it.

## When the skills or the prompt change

The prompt names helper scripts, the skills folder, and commands. If you rename one, update `PROMPT.md` in the same PR and bump `promptVersion`; `test/prompt.test.ts` fails until they agree. A skill's `test/test-json.ts` and `test/assert-defined.ts` are copies of the `scripts/` files, and the prompt tells each run to repair or add them with `cp`. Adding a skill adds its tests (see [CONTRIBUTING.md — Adding a skill](../../CONTRIBUTING.md#adding-a-skill)), which puts it in the rotation with no change here.

## Tests

```bash
node --test automations/*/test/*.test.ts   # also part of pnpm run test:node
```
