# REVIEW.md — tpm-skills

How to review a pull request in this repo. Written for any reviewer: Claude Code, Cursor, another
agent, or a person.

## How to use this file

Read this file, then the files it points to. It states what to check and links to the file that
owns each rule; it does not copy them.

1. [AGENTS.md](AGENTS.md): the change map (what has to move together, and the command that proves
   it), executable skills and their tests, and the release rules.
2. [CONTRIBUTING.md](CONTRIBUTING.md): skill structure, `SKILL.md` and `references/process-reference.md`
   requirements, versioning, and the quality standards.
3. [`.cursor/BUGBOT.md`](.cursor/BUGBOT.md): the blocking rules for sensitive data in logs and skill
   instructions, committed secrets, and workflow secret handling, plus the secret inventory. Apply
   those rules in every review, not only when Bugbot runs.

**The live file wins.** If this file disagrees with `package.json`, a workflow, a validator, or the
doc it links, trust the live file and report this file as stale (🔵 Info).

## What matters most

In order:

1. **Routing.** A skill's `description`, `Triggers:`, and `Not for:` decide when an agent loads it.
   The `description` starts with the `Triggers:` list and its first quoted phrase ends within the first 60 characters (the validator checks both). `metadata.author` is a name followed by `<tech-pmo@workiva.com>`, by convention `TPM Skills Repository <tech-pmo@workiva.com>` (the validator checks the form).
   Keep the description between 50 and 150 characters (the validator fails anything outside that range; do not raise the cap) and end it with a short `Not for:` sentence; the full trigger list and hand-offs belong in `## Purpose` and `## Task detection`, not the description.
   No built-in command word from the evaluator's list may stand alone inside the `Triggers:` list (the validator and the smoke test fail it as TR2, shadow command); put the longer phrase in `## Task detection`.
   Triggers must be specific and must not overlap in meaning with a sibling skill (see the routing
   clusters below). `pnpm validate:skills` only catches exact duplicate phrases.
2. **Agent safety.** A skill that writes to Jira, Slack, GitHub, Monday, or a shared file shows a dry
   run or plan and waits for an explicit yes. No skill text tells the agent to print, echo, or paste
   a token, or put one in a URL (BUGBOT rule 6). Skills may name the env var and header shape, never
   ask for the value.
3. **Content split.** `SKILL.md` is short, imperative steps. Full schemas, templates, and failure
   modes go in `references/process-reference.md` or another `references/` file, and every `references/` path resolves.
   `SKILL.md` stays at or under 15,000 characters, has the required sections (`## Purpose`, `## Task detection`, `## Prerequisites`, `## Instructions` as a list, `## Examples`, `## Quality rules`, `## Troubleshooting`, `## Limitations`), names every file under
   `references/`, and lists every script in an `## Available Scripts` table. A reference file links
   only to `../SKILL.md` and names siblings in code spans. The `description` is third person, trigger
   phrases included (the validator checks all of these).
   Quality rules are pass or fail, and failure modes are specific to the skill
   ([CONTRIBUTING.md — Quality standards](CONTRIBUTING.md#quality-standards)).
4. **Host portability.** Skills run in Claude Code and Cursor. MCP and subagent tools are named in
   both hosts' spellings, and no step assumes a model or tool exists in only one host.
5. **Executable code with its tests.** Skill logic lives in that skill's `scripts/` with tests in its
   `tests/` (every skill ships tests), never under repo `scripts/`, and no skill reads another skill's files at run time
   ([AGENTS.md — Change map](AGENTS.md#change-map)).

## Before you review

- Pin the PR's head SHA and review that commit. If the PR moves mid-review, say so.
- Read the description against the [PR template](.github/pull_request_template.md): **Summary**,
  **Type of change**, **Checklist**, **Testing**, optional **Screenshots**, **Impact on consumers**. Ticked boxes should
  match the paths the diff touches, and **Testing** should name the commands that ran. Never ask
  for screenshots as a gate, but flag any that show real customer data or secrets.
- Check CI on the head SHA. Explain each red check as caused by this PR, a flake, or pre-existing.
- Read the existing conversation (Cursor Bugbot, people) and do not repeat a point already made.
  Verify a bot finding before agreeing with it.
- The Jira key belongs in the title. The `ticket` job in [`jira.yml`](.github/workflows/jira.yml)
  adds one when the PR is marked ready; name a missing key on a ready PR, never invent one.
- Rosie's `merge-requirements` needs every commit reviewed, so a push after approval needs a fresh
  approval. Say so when you approve.

## Review checklist

### Correctness

- The skill does what its `description` promises, and its steps can be followed in order without
  guessing. Each step names the tool, input, and output it expects.
- Edge cases a TPM will hit: no results from Jira or Monday, a missing MCP server, a partial run.
  The skill says what to do instead of inventing data.
- `references/` files the change links exist and say what `SKILL.md` claims they say.
- `SKILL.md` and `references/process-reference.md` do not disagree about posting, writes, approval, or quality
  rules. `SKILL.md` owns them
  ([CONTRIBUTING.md — Content split](CONTRIBUTING.md#content-split-between-skillmd-and-references)).
  A contradiction about what the skill writes or what approval it waits for is a 🔴; other drift
  in a restated copy is a 🟡.

### Tests & coverage

- New behavior in `scripts/`, `skills/*/scripts/`, or `.github/scripts/` has a test in the matching
  suite (`scripts/*.test.ts`, `automations/*.test.ts`, `automations/*/tests/*.test.ts`, `skills/*/tests/`, `.github/scripts/*.test.ts`).
  Every runner discovers its files by glob, so no new test needs a `package.json` or `ci.yml` edit;
  a PR that adds a test file name to either list is a 🟡.
- There is no coverage gate, so check by reading: a test that passes with the change reverted is
  not a test.
- Eval content lives only in lowercase `evals/` directories (no `Evals/`, no root-level
  `evals.json` or `*.eval.*`); `files` negations and the version-bump skip stay case-sensitive.
  `test:node` sets `REQUIRE_PNPM=1`, so a PR that removes it lets the pack tests skip: 🔴.
- Every skill ships tests; `pnpm validate:skills` fails a skill with none. Every skill's
  `tests/skill.test.ts` calls `registerPackageSmoke(SKILL)`, so the structural checks run for
  skills with scripts too (`pnpm validate:skills` fails a skill that has tests but no such call in
  `tests/skill.test.ts`); a prompt-only skill's `skill.test.ts` adds contract tests for the tables,
  formulas, templates, and rules the skill defines. Check that a changed doc rule or table still
  has a test that fails when it breaks, and that a test is not weakened to make a changed doc
  pass. Each `tests/skill-smoke.ts` is an identical copy of `templates/skill/tests/skill-smoke.ts`, and each `tests/test-json.ts` and `tests/assert-defined.ts` is an identical copy of the file in `scripts/` (`scripts/test-json.test.ts`); tests read JSON through `parseJson`/`readJson`, not `JSON.parse(...) as T`.
  `pnpm run test:skills` runs every `skills/*/tests/*.test.{js,ts}`.
- CI runs `test:node` in `checks / skills` and `test:skills` in `checks / skill-tests`, once each and in parallel, with `TEST_REPORTS_DIR`
  set so each adds a JUnit reporter beside the spec output; `scripts/junit-group-by-file.ts` wraps the
  cases node:test writes directly under `<testsuites>` in one `<testsuite>` per file (Skynet drops
  them otherwise), and `gha-upload-test-reports` then sends each job's `test-reports/` to Skynet, failures
  included (`if: ${{ !cancelled() }}` on both steps). Push back on adding a
  suite back to the gha-ts `additional-checks` (it would run twice and report nothing to Skynet) or
  on a reporter flag that changes what a local `pnpm test` prints. `scripts/workflows.test.ts` pins this.
- `checks / skill-evaluator` writes SkillEvaluator's JUnit (`-r json,markdown,junit`, gathered
  into `skill-evaluator-reports/junit/`), and `checks / skill-evaluator-report` uploads it to Skynet
  from the stored artifact. Push back on `id-token: write`, a checkout, or a `run` step in either
  job's place: the scanners never run beside an OIDC grant, and the upload job runs only
  `download-artifact` and `gha-upload-test-reports`. `scripts/workflows.test.ts` pins this.
- `automations/verify-maintain/` holds the weekday `verify-maintain` automation (`0 12 * * 1-5`, the same cron and `cursor/verify-maintain-<skill>-<YYYYMMDD>` branches as tpm-utility-apps; it skips while an earlier `cursor/verify-maintain-*` PR is open, or a `cursor/test-upkeep-*` one from before the rename). A change to its
  `PROMPT.md` bumps `promptVersion`; the prompt keeps the credential bans and the one-PR rule
  (`automations/*/tests/*.test.ts`). Its PRs (`chore(cursor-verify): <skill> tests, drift and bug
  fixes`) stay inside one `skills/<skill>/` folder plus template fixes (`templates/skill/tests/`);
  a diff that touches `.github/`, `aviary.yaml`, other InfoSec-owned files, or a `scripts/` file other than
  the validators the prompt names (`validate-skills`, `skill-package-rules`, `skill-hygiene`,
  `skill-test-coverage`, `docs-lib`, `json-file`, `junit-group-by-file`, `frontmatter`, and their
  existing tests) is 🔴, because CI, shell, and gate bugs stay report-only; a validator fix has a
  test CI saw fail first and removes no check; a template fix must
  reach every skill's identical `skill-smoke.ts` copy, any change under a skill outside `tests/`
  needs a version bump (hand-edited), every fix needs a test that CI saw fail on a proof commit, the run executes no repo code and skips git hooks, the PR is a draft, and the body lists fixes under
  Tests, Drift, Harness bugs, Skill bugs. The prompt posts to Slack #pmo-app-alerts only when a PR
  opens or a run fails (no @-mentions), and a Slack failure never changes the outcome. The prompt automations (`cloud-build`, `slack-digest`,
  `nightwatch`, `post-merge-review`) test through `automations/*/tests/prompt.test.ts` and the shared
  `automations/prompt_checks.ts` (`pnpm run test:node`); keep it TypeScript, with no Python test.

- `automations/prose-pass/` holds the monthly prose pass (`/unslop`, `/technical-writing`). A change to
  its `PROMPT.md` bumps `promptVersion`. The prompt keeps the credential bans, the one-PR rule, the
  installed-skill check, the PR title (`chore(cursor-prose): monthly prose pass (<YYYY-MM>)`, no Jira
  or TPMO key), and a write set of `README.md`, `CONTRIBUTING.md`, and `process-reference.md` files that excludes
  `AGENTS.md`, `REVIEW.md`, `SKILL.md` bodies, `references/`, `.github/`, `scripts/`, `package.json`, lockfiles, and InfoSec files. It
  runs no code from the checkout (no install, tests, `ci`, format, `bump:skill`, SkillEvaluator, or
  `preserved.ts`; version bumps are hand edits) and skips git hooks (`-c core.hooksPath=/dev/null`, plus
  `--no-verify` on commit and push), because the VM holds the git, gh, and Slack logins; CI checks the draft
  PR. A change that makes it run repo code, or that reads PR text, is a finding. A weaker counts check (fewer
  guarded words, counts, or no word-level diff in the PR body) is a finding. Step 2 resumes from the marker commit the last merged run left on master (`git log`, `sed`, and `grep -F`; no PR text is read) and otherwise uses the calendar rotation. Slack posts only for a created PR
  or a failed run.

### Security, secrets & logging

- Apply every blocking rule in [BUGBOT.md](.cursor/BUGBOT.md), including rule 6 for skill
  instructions. A new workflow secret must be added to BUGBOT's secret inventory.
- No tokens, private URLs, or signed links in skill text or references. Env var names go in
  `.github/scripts/.env.example`.
- `.agents/` planning files are never committed.
- `automations/ts-best-practices/` holds the scheduled pstack automation (monthly). A
  change to its `PROMPT.md` bumps `promptVersion`; the prompt keeps the credential bans, the one-PR
  rule, the installed-skill check (a vendored copy of the skill is a finding), the PR title
  (`chore(cursor-ts-best-practices): monthly pass (<YYYY-MM>)`, no
  Jira or TPMO key), and a write set of code under `skills/` and `templates/` that excludes
  `.github/`, `scripts/`, `aviary.yaml`, and any credential or permissions change. It skips git hooks
  (checkout, commit, and push use `-c core.hooksPath=/dev/null` and `--no-verify`) and makes version bumps
  as hand edits. It reads only code already merged on master, never PR or comment text, and it runs no code from the checkout
  (no install, typecheck, tests, `ci`, format, or SkillEvaluator), because the VM holds the git, gh, and
  Slack logins; CI checks the draft PR. A change that makes it run repo code, or that reads PR text, is a
  finding. Slack posts only
  for a created PR or a failed run. The README's stub and cron match the prompt and the test.

### External APIs & side effects

- Writes to Jira, Slack, GitHub, Monday, Confluence, or Google Drive follow the skill's confirm-first
  pattern, stated in its `## Write gate` section (for example the channel confirmation in
  `tpm-async-standup-threads`). Read-only
  skills stay read-only. A skill that gains a write must also gain a `write_gates` entry in
  `scripts/validate_skills.config.json`; the validator only warns on unlisted skills, so check
  new post, create, and transition steps by reading.
- A skill that needs an MCP server says which one and what to do when it is missing.
- Scheduled or unattended modes name exactly what they are pre-approved to do.
- A Cursor automation under `automations/<name>/` (`PROMPT.md`, `README.md`, and a prompt test: `tests/prompt.test.ts`, built on `automations/prompt_checks.ts`) goes live on merge. Check that the prompt keeps the credential bans, its read-only or post-only limits, and a bumped `promptVersion`, and that the README's paste-in stub is unchanged and the prompt test still matches the prompt. A new automation brings all three. A PR that removes, renames, or moves a path, script, `pnpm run` name, tool, lockfile, file type, skill, or convention also updates every `automations/*/PROMPT.md` that names it, with its prompt test and a `promptVersion` bump (`git grep -n '<old name>' -- automations` finds them). A prompt the PR leaves naming something it retired is a finding, and so is any prompt a PR touches that names a path, command, or file that no longer exists. A prompt that runs an installed plugin skill (No Comments runs pstack's `no-comments`) must invoke the installed copy; a vendored copy of the skill in the repo is a finding. An automation that can push or open a PR (Nightwatch, No Comments, Skill Review, TS Best Practices, Post Merge Review, Prose Pass, test upkeep) runs no code from the checkout (no install, formatter, test, `ci`, validator, or `bump:skill`), because the VM holds the git, gh, and Slack logins, and it leaves every check to CI on the draft PR. Every git command that can fire a hook (checkout, reset, commit, merge, push, revert) is written `git -c core.hooksPath=/dev/null ...`, and commit, merge, and push add `--no-verify`, since `.husky/pre-commit` runs lint-staged. [`automations/prompt_checks.test.ts`](automations/prompt_checks.test.ts) runs that rule over every prompt in the repo with `allPrompts()` (the wide `commandsIn` scan of code spans, fenced lines, and every shell heredoc body, where only a `/tmp` text file is skipped, and only when each use of its name is a data flag tied to its command (`gh ... --body-file`, `gh release ... --notes-file`, `git commit -F` or `--file`; a bare `--file` or `-F` on another tool does not count), the name appears nowhere else, and no `cd /tmp` or `/tmp` glob can reach it, so a heredoc run through `source`, `.`, `chmod +x`, or `bash -e` is scanned like any other, `assertInlineScriptsSafe` over inline `node` scripts, `assertGitHooksSkipped`, `assertGhFailureNotSwallowed`, `assertInlineScriptsPinned`, and `assertNoRiskAcceptance` over each prompt and README, `REVIEW.md` and `AGENTS.md`), so a new automation is covered without a test edit. A prompt change that runs repo code or drops hook skipping is a finding (hook-firing git commands are matched through global options, including long ones and quoted `-c` or `-C` values, such as `git --no-pager commit`, `git --git-dir=/work/repo.d push`, and `git -c user.name='A B' commit`, and a `-c alias.<name>=` definition is rejected because it can hide a hook-firing command), and so is any full `gh` invocation (flags, `gh api <path>`, or `gh <group> <verb> <arg>`) that has no `|| echo "<what> failed"` tail, or whose tail is something else (`|| true`, `|| echo 0`), or that redirects stderr (`2>/dev/null`, `2>>`, `&>`), which turns a failed `gh` call into an empty result. A prompt that repairs a red check from CI logs bounds the repair to a file scope (`git ls-files ... | sort > /tmp/<name>-scope.txt`, or an `origin/master` diff fence), and treats CI as green only when the list has at least one run, every run has a `conclusion`, and every `conclusion` is `success`, `skipped` or `neutral` (an empty list is never green: CI could not be read); any other (`failure`, `cancelled`, `timed_out`, `action_required`, `stale`, `startup_failure`) is not green (`assertWatchesCiAndCapsRepairs`, which applies to every prompt that opens a PR). A fence built on a scope file starts with `test -s` on it (`assertScopeFenceChecksItsFile`), the repair scope is mechanical (a `git ls-files` list or an `origin/master` diff fence, never a sentence), and the only new files an automation may create are test files under `skills/<name>/tests/` and `templates/skill/tests/`, exempted in every fence with the anchored `grep -vE '^(skills/[^/]+|templates/skill)/tests/'`, or bounded to the run's own skill as `^(skills/<skill>|templates/skill)/tests/` (the filter must equal one of the two forms exactly, because a later pipe stage can only hide paths), never a loose `/tests/` match (`assertNewFilesOnlyAsTests`, which keys on the added-paths (`--diff-filter` with an `A`) and untracked-paths (`git ls-files --others` or `-o`) fences a prompt runs, not on one sentence, so it covers `verify-maintain` too). A prompt that opens a PR and stages with `git add` also runs an untracked-paths fence, because `git diff` never lists an untracked file. Each inline `node` script a prompt carries is pinned to a fixture in `automations/<name>/tests/inline-node-<n>.txt` (`assertInlineScriptsPinned`), so changing one is a reviewed change to a checked-in file, and a heredoc that is never closed fails `commandsIn`. An automation opens every pull request as a draft: `assertDraftPullRequests` requires `DRAFT` on any prompt that uses the Cursor pull request tool or `gh pr create` (with `--draft`), and rejects "ready for review", `gh pr ready`, `draft: false`, and marking a PR ready, so a person decides when a draft is reviewed. A prompt that opens a PR also watches CI on it, because the run can run no check itself: `assertWatchesCiAndCapsRepairs` requires `gh run list ... || echo "gh run list failed"`, `gh run view --log-failed`, a numeric cap on repair pushes, the rule that a failed listing stops the pushes and says CI could not be read, and leaving the PR a draft when CI stays red, and it rejects "for the reviewer to see" and "never blocks this run" wording that leaves a red check unrepaired. A monthly or weekly automation skips its run while its previous PR is still open, found by its own `cursor/<name>-` branch prefix, and a failed `gh pr list` stops the run instead of counting as none open (`assertSkipsWhileOwnPrIsOpen`, which applies to any README whose cron fires on a fixed day of the month or on fewer than five weekdays, such as `1`, `1,3`, or a stepped `*/2`). The Cursor UI cron is UTC and does not follow daylight saving time: each automation README's Trigger line gives the UTC cron and the Central time it targets (`assertUtcSchedule`), and none calls the cron a time zone. The shared automations (No Comments, TS Best Practices, Prose Pass, test upkeep) run at the same cron in tpm-utility-apps, and each README says so. No Comments keeps every constraint comment (`do not remove`, `must`, `keep in sync with`, `required by`, `intentionally`) and never deletes one.

### UI & accessibility

For skills that produce HTML, slides, or video (`tpm-initiative-report`,
`tpm-initiative-review-deck`, `tpm-pillar-review-deck`, `tpm-highlights-video`,
`tpm-sprint-review-slide`):

- Text meets contrast, headings are real headings, charts and diagrams have a text alternative,
  and color is never the only signal.
- Libraries are never loaded from a CDN `<script src>`, and a skill ships no vendored bundle.
  `tpm-highlights-video` installs GSAP and Source Sans 3 at pinned versions into its build folder
  (`scripts/setup.ts`). Decks come from the Google Slides MCP.
- Workiva branding comes from the skill's brand tokens or theme CSS.

### Docs, changelog & versioning

- A changed skill bumps `metadata.version` and `metadata.updated` (a top-level `version` or `updated` is a 🔴), and the `**Version:**` line, and adds a top changelog
  row. The validator enforces this, so only check that the bump size fits: patch for wording, minor
  for behavior ([CONTRIBUTING.md — Versioning a skill change](CONTRIBUTING.md#versioning-a-skill-change)).
- A new skill follows [CONTRIBUTING.md — Adding a skill](CONTRIBUTING.md#adding-a-skill): the
  README row text is real, not the scaffold's TODO, and it gets a row in the routing clusters table
  below.
- Comments the diff adds state a constraint or non-obvious reason; they do not narrate the next line,
  cite where code came from, or argue the change is right (🟡). See
  [AGENTS.md — Code comments](AGENTS.md#code-comments).

### CI & workflows

- Repo tooling and its tests are strict TypeScript run from source (`node scripts/x.ts`).
  `pnpm run typecheck` is `tsc -b` over the projects `tsconfig.json` references, and each one sets
  `strict: true` in its own tsconfig (`scripts/strict-projects.test.ts`; there is no strict-off
  list). Oxlint's `ban-ts-comment` rejects `@ts-ignore`, `@ts-nocheck`, and an `@ts-expect-error`
  without a reason. `scripts/typescript-tooling.test.ts` fails on a `.js`, `.mjs`, or `.cjs` file
  outside its `JS_ALLOWLIST`; push back on a new row for anything Node or a browser does not have
  to load as JavaScript. A skill whose scripts are TypeScript ships `scripts/package.json` holding
  only `{"type": "module"}`, so a host project's `package.json` above the installed skill cannot
  make Node warn on stderr or load the scripts as CommonJS (`scripts/typescript-tooling.test.ts`).
  It also keeps a `scripts/tsconfig.json` that `tsconfig.json` references and `files` leaves out
  of the tarball. Its SKILL.md and process-reference.md state the `engines.node` major in
  `package.json` ("Node <major> or newer") and run `node $SK/scripts/<name>.ts`;
  `scripts/docs-drift.test.ts` fails a skill whose docs state another Node floor or name a script
  it does not ship.
- gha-ts runs `checks / check-project-references` (`@workiva/eslint-plugin-type-integrity
  validate`) only on `master` pushes, with `continue-on-error`, and reports it only to Splunk, so
  it can be red behind a green run. `scripts/type-integrity.test.ts` runs the same rules on every
  PR: each tracked `.ts` file is in the `include` of a `tsconfig*.json` beside its nearest
  `package.json` (a config in a subfolder, or one reached only through `references`, does not
  count), every `tsconfig*.json` sets `files` or `include` (`"files": []` for a base config), and
  `typecheck` is `tsc -b`. That is why the root holds one config per area: `tsconfig.scripts.json` (repo tooling),
  `tsconfig.automations.json` (`automations/`), and `tsconfig.skills.json` (skill scripts and tests),
  not `scripts/tsconfig.json`. Push back on a fix that weakens that test instead of the
  tsconfig.
- Workflow changes follow BUGBOT's workflow secret rules: tag pins (never commit SHAs), top-level
  `contents: read` in every workflow with wider grants on the job that needs them,
  `persist-credentials: false`, no `secrets: inherit`, and `timeout-minutes` on every job that
  runs steps. `scripts/workflows.test.ts` checks all of these, and `scripts/docs-drift.test.ts`
  fails when a `ci.yml` or `jira.yml` job has no row in `.github/workflows/README.md`.
- `checks / changes` (`.github/scripts/ci-changes.ts`) decides which of `cloud-agent`, the marketplace pair,
  `workflow-lint` and `skill-evaluator` a PR needs, and which skills the scan covers. Push back on a
  workflow-level `paths:` filter (a workflow that never starts can leave Rosie's `merge-requirements`
  waiting), on a gated condition that is not `!= 'false'` (an empty output must run the job), on a
  path list that leaves out something the job reads, and on narrowing a push, a tag or a manual run.
  `.github/scripts/ci-changes.test.ts` and `scripts/workflows.test.ts` pin this.
- `checks / bump-gate` lets rmconsole's `Bump version to N` push and its tag skip CI. On the tag,
  only `checks / skills` runs (`checks / skill-tests` skips, since the merge commit's run tested the same tree): the release publishes its build, and its Verify Latest Skynet
  Result step needs the JUnit report `checks / skills` uploads. Push back on a change that skips it
  on a tag, or that moves the `gha-upload-test-reports` step to a job that skips on the tag. The verdict comes from
  `.github/scripts/ci-bump-only.ts`, which checks the commit's content: one parent, one commit in
  the push, and a diff of nothing but `version` in `package.json`; on a tag the commit must also be
  among the last 50 commits of `origin/master`, or full CI runs. Push back on a gate keyed on the
  author, the message, or a path filter, and on a job condition that drops `!cancelled()`. Without
  it, a skipped or failed gate would skip that job instead of running it.
- Skill scripts are `.ts` files, and Node refuses to strip types under `node_modules`. `checks / skills`
  runs `scripts/smoke-installed-package.ts` on the packed tarball: a script run in place from the
  installed package must fail with `ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING`, and a copy outside
  `node_modules` must print its usage line. Push back on a change that makes that step optional or
  ships a script that only runs from inside `node_modules`.
- The repo holds no Python and runs no Ruff. `scripts/no-python.test.ts` fails on a tracked `.py`,
  `pyproject.toml`, `uv.lock`, `ruff.toml`, or `requirements*.txt` file and on a Python or Ruff
  script in `package.json`; `scripts/workflows.test.ts` fails when a job runs Ruff or a Python test.
  uv is left only for third-party CI tools: `checks / workflow-lint` runs zizmor through `uvx`, and
  `checks / skill-evaluator` installs SkillEvaluator and SkillSpector with
  `scripts/install-skill-evaluator.sh`. Push back on Python code, a Python test, or uv anywhere else.
- Shell code must stay portable to a Mac (bash 3.2, BSD tools), dash and Actions: `scripts/posix-shell.test.ts` (in `pnpm run test:node`) fails a `*.sh` file that neither declares bash nor avoids bashisms, and bash 4 or GNU-only flags (`sed -i` with no suffix, `date -d`, `stat -c`, `grep -P`, `readlink -f`, `timeout`) in `*.sh` files and skill shell blocks outside `.cursor/`. Push back on a `portable-ok:` marker with no real reason.
- `checks / cloud-agent` in `ci.yml` runs the real `.cursor/setup.sh` (the `install` command in
  `.cursor/environment.json`) on every PR that touches what it installs from (`CLOUD_AGENT_PATHS` in `.github/scripts/ci-changes.ts`). Its only shim is `CLOUD_AGENT_CI=1`, which skips the
  `cursor` hostname check and nothing else; the wk install and `wk login` run with the job's
  `GITHUB_TOKEN` as `GH_TOKEN`, which `setup.sh` unsets before `pnpm install`. Push back on a copy
  of the install steps, a fake `hostname`, a workflow-level `paths:` filter (job-level gating through `checks / changes` is the one allowed), a cache, a step that skips `wk login`, `ensure_node`, or
  `ensure_pnpm`, and any new secret, `id-token`, or write permission on the job. The install runs
  lifecycle scripts on PR code as the VM does; that is deliberate. A red run on a Node or pnpm
  bump is the check working: fix `.cursor/setup.sh`, not the job. In
  `scripts/cloud-agent-setup.test.ts`, the tests that run setup.sh's real GNU `cp`, `mv`, and
  `stat` take `SKIP_WITHOUT_GNU`, so they skip on macOS but never when `CI` is set; push back on a
  skip that also applies under CI.
- `setup.sh` installs Node from nodejs.org, checked against the release's `SHASUMS256.txt`, beside
  the live copy under `/usr/local/lib` and swapped in only once complete (`swap_in_dir`), switching
  the `node` link last; pnpm comes from Artifactory (`npm pack` of `pnpm` and
  `@pnpm/exe.<platform>`) the same way. Push back on nvm, Corepack, a GitHub release for pnpm, an
  install that writes over the live copy, a Node checksum taken from anywhere but the release's
  `SHASUMS256.txt`, and a uv or Python install on the VM. `setup.sh` reads `devEngines` with
  `sed` because it runs before Node is installed. Push back on bringing back `.nvmrc` or a
  top-level `packageManager`: `devEngines` is the one place Node and pnpm versions live.
  Its `version` keys stay last in each object, with no trailing comma, or Rosie's bump rewrites them.
- A `pull_request` `branches` filter in `ci.yml` is `['**']`, never `['*']`: `*` stops at `/`, so
  a pull request stacked on a `cursor/...` branch would get no CI. `scripts/workflows.test.ts`
  checks it.
- The dependency cooldown is 7 days in two places: `minimumReleaseAge` in `renovate.json` and
  `minimumReleaseAge` (10080 minutes) in `.pnpmfile.mjs`. Push back on a shorter window, a Renovate `packageRule` that sets
  another age, or a `minimumReleaseAge` in `pnpm-workspace.yaml` (the plugin overwrites it).
  `.cursor/` setup installs pnpm from Artifactory only; Node (nodejs.org) and `wk`
  (wk-backend's installer script, unpinned by design) are the only outside downloads. Push back on a new one unless the PR says
  Artifactory has no route for it.
- `checks / skill-evaluator` in `ci.yml` is blocking. It installs SkillEvaluator (a release tag
  and its commit), SkillSpector (a release wheel checked against its SHA-256), Gitleaks (a
  release checked against its checksums file, whose SHA-256 is pinned), and Semgrep (a PyPI
  version, required in CI through `SKILLEVALUATOR_REQUIRE_SEMGREP=1`), resolving Python
  dependencies as of the newest pinned PyPI upload (only Semgrep installs from PyPI, so only Semgrep is held 7 days there; a late or missing SkillSpector entry never fails the install), from pypi.org and github.com with no credentials, then runs `scripts/skill-evaluator-gate.ts`: SkillEvaluator
  Tier 1 with `--no-llm` and `--min-score 80` on each skill, with the `scripts/skill_evaluator_policy.yaml` overlay that promotes `RP1`, `PE2`, `EA1` and `RA2` to HIGH, as two passes (every check except `security` on the skill
  as shipped; `security` on a staged copy without `scripts/`, `tests/` and
  binary files, because SkillSpector's static parser cannot finish code and SkillEvaluator treats
  an unfinished scan as INCOMPLETE). Push back on a waiver or baseline file, a lowered `--min-score`, a weaker or removed policy override, a top-level `author`, `tags`, `version` or `updated` in `SKILL.md` frontmatter, a padded Markdown table under `skills/` (Oxfmt prints them compact; `scripts/docs-drift.test.ts` enforces it), a
  `continue-on-error`, a credential or OIDC grant, an unpinned install, a skill's own prose reworded
  to hide a finding, a pin bump without `pnpm run test:node`, or a new pin in
  `scripts/install-skill-evaluator.sh` with no Renovate custom manager (`scripts/renovate-config.test.ts`
  fails on one). Renovate compiles a regex manager's `matchStrings` with the `g` flag alone, so
  `^` and `$` anchor to the whole file: push back on an anchored pattern (the same test fails when
  a manager finds no pin), a `_SHA256` or `_COMMIT` line moved away from its `_VERSION` line, or a
  `minimumReleaseAge` rule that could match a `Workiva/` action. A new HIGH finding or an
  INCOMPLETE security scan is fixed in the skill text; the usual causes and fixes are in
  [CONTRIBUTING.md — SkillEvaluator check](CONTRIBUTING.md#skillevaluator-check).
- `automations/skill-review/` is the weekly Skill Review Cursor automation (`PROMPT.md`, `README.md`, and a TypeScript prompt test, `tests/prompt.test.ts`, built on `automations/prompt_checks.ts` and run by `pnpm run test:node`; keep it TypeScript, with no Python test), and it goes live on merge. Check that the prompt keeps the credential bans and the no-API-key rule, installs and runs no third-party tool and no code from the checkout in the agent session (no package manager, scanner, formatter, validator, `bump:skill`, or test suite; version bumps are four hand edits, the budget script is an inline Node script that imports only `node:fs`, and Tier 1 and every other check are left to CI on its fix PR), limits its edits to low-risk text in Markdown files under `skills/` (patch bump and changelog row per skill, a plain-words single-quoted summary, no non-Markdown file, no baseline, waiver, or policy change), keeps judgment calls in the PR body, and has a bumped `promptVersion`, and that the README's paste-in stub is unchanged and `tests/prompt.test.ts` still matches the prompt.
- `automations/renovate-fix/` is the weekday Renovate Fix Cursor automation (`45 14 * * 1-5`, 30 minutes after the `15 14 * * 1-5` Renovate cron), and it goes live on merge. It is the one automation that acts on pull requests it did not open, and only on Renovate's: it may post one fixed, mention-free comment on a `renovate/*` PR per head commit, rerun failed jobs (`gh run rerun --failed`), and dispatch `renovate.yaml` once when the schedule did not fire, so it does not call `assertNoPrComments`. It never pushes to a `renovate/*` branch, merges, approves, or asks Rosie to merge. Its fixes land on master through its own draft PR (hand-bumped skill versions, no new files), and `rebaseWhen: behind-base-branch` in `renovate.json` carries them to the stuck PR. Its prevention fixes reuse only commands an existing `postUpgradeTasks` rule runs, and it never edits `scripts/renovate-config.test.ts`, whose `APPROVED_POST_UPGRADE_COMMANDS` list is the only review of what Renovate runs (gha-renovate v1.4.4 allows every command and ignores `allowed-commands`). It never fetches, checks out, or pushes to a branch it did not create this run, and puts no branch name or path read from GitHub or git into a shell command: its own branch name goes through `/tmp/renovate-fix-branch.txt`, and Renovate pull requests are read by number and head commit. Flag a change that widens any of these, and keep `tests/prompt.test.ts` pinning them.
- The `marketplace-sync-install` + `marketplace-sync` pair in `ci.yml` packs this repo and runs
  Workiva/ai-marketplace's `sync:skills` and `validate:marketplace` against its `master` on every PR
  that touches what the tarball holds (`MARKETPLACE_PATHS` in `.github/scripts/ci-changes.ts`) and every
  push to `master` (not tags). It fails the build `merge-requirements` waits on. An error that
  names `plugins/tpm-skills/` or `tpm-skills danglingLinks` is ours to fix. Anything else is a break
  on their `master`: raise it with ai-enablement rather than changing the job. Push back on copying
  their checks into the job instead of running theirs. Their `master` is unpinned, so
  `marketplace-sync-install` (git SSH key, Artifactory login) installs with lifecycle scripts off,
  but pnpm (the version their `packageManager` names) and the hook of their one config dependency,
  `@workiva/pnpm-plugin-config`, run beside the credentials. A guard step
  (`scripts/check-marketplace-pnpm-config.sh`, text tools only) runs before any pnpm and parses
  their `pnpm-workspace.yaml` fail-closed: it accepts only ASCII, plain block-style top-level keys
  on an allowlist (so no `pnpmfile:`), and one `configDependencies` entry,
  `@workiva/pnpm-plugin-config` with a version and an optional `+<integrity>` (not `link:`,
  `file:`, or any other source). Flow style, `?` keys, anchors, aliases, tags, quoted keys, tabs, a
  BOM-hidden line, and any line it cannot classify fail, and so does a `.npmrc` anywhere in
  their checkout (pnpm reads its registry, which would let a dependency come from another host;
  pnpm 11.16 ignored a nested one in a probe, but the guard fails closed), a root `.pnpmfile.*`,
  or `pnpmfile.*`. The guard also reads their `pnpm-lock.yaml`, because pnpm fetches a config
  dependency from the `tarball:` the lockfile names: every line that mentions `resolution` or `tarball`,
  in any case or quoting, must be the one-line `    resolution: {integrity: sha512-...}`, optionally
  with a `tarball:` under our Artifactory npm registry. A tarball on another host, a git or
  directory source, a block, explicit-key (`? resolution`), quoted or flow spelling, a `?` key,
  anchor, alias, tag, unbalanced quote, or a backslash fails. The lockfile gets the same BOM and CRLF normalization as the workspace
  file, so a CRLF lockfile passes; a CR that is not part of a CRLF line end fails. The CI ordering
  test requires the guard before the Artifactory login and every step other than checkout, the SSH
  key and the clone. The guard checks the version's shape, not its value, so the plugin's version is
  not pinned. Their `pnpm-workspace.yaml` gaining a new top-level key fails the guard until the key
  is added to `ALLOWED_KEYS` in the script, with a test in `scripts/marketplace-pnpm-guard.test.ts`. The accepted risk is a malicious plugin
  version published to Artifactory. Push back on
  `--config.ignore-pnpmfile=true` there: it drops the plugin's hooks (its release-age exclusion for
  `@workiva/*`), and the frozen install then fails on the supply-chain policy and the lockfile's
  `pnpmfileChecksum`. Their validator also skips the plugin-sync drift check without
  `pnpm run fetch:vendored` and still prints "Marketplace validation passed"; the job does not run
  it, because that would run their code beside credentials or need network access without them.
  `marketplace-sync` runs their scripts with `permissions: {}` and no
  credentials. Push back on any step that runs their code in the install job, or adds a credential
  or OIDC to the run job.
- The skill hygiene gate (`scripts/skill-hygiene.ts`, run by `pnpm validate:skills`) fails a skill
  with a hardcoded `*.workiva.net`, `*.atlassian.net`, or `https://*.workiva.com` host, a vendored
  third-party bundle, or a script that calls the network. A new `third_party_bundles_allowed` entry
  in `scripts/validate_skills.config.json` or a `hygiene-ignore` marker needs a real reason; push back
  on one that only silences the check ([AGENTS.md — Skill hygiene](AGENTS.md#skill-hygiene)).
- The evaluator-regression rules (`scripts/skill-package-rules.ts`, `scripts/skill-script-lint.ts` and the checks in `scripts/validate-skills.ts`) fail a skill that loses a cleared SkillEvaluator fix: author email, `Not for:`, the standard sections, error and validation wording in Troubleshooting, action verbs in Instructions, variation selectors, code or data in `references/`, any `.py` file, fonts outside `references/brand/fonts/`, built-in command words in the `Triggers:` list (TR2), `run_script`, phone-number-like text, stray emails, and script lint. A PR that deletes or weakens one of these rules or its test needs a stated reason ([CONTRIBUTING.md — Evaluator rules the validator keeps](CONTRIBUTING.md#evaluator-rules-the-validator-keeps)).
- An npm package a skill installs at build is an exact pin in `DEPS` in its `scripts/setup.ts`
  with its sha512 in `INTEGRITY`, installed with `npm ci --ignore-scripts` from a lockfile
  `setup.ts` writes; Renovate bumps the version through the `setup.ts` regex manager and
  `pnpm run bump:setup-deps-skills` refreshes the hash and patch-bumps the skill. Push back on a
  range, a pin with no `INTEGRITY`, a hash edited by hand, a dropped `--ignore-scripts`, or a
  package fetched any other way.
- The Slides skills each ship a copy of `scripts/slides_api.ts` and `tests/slides_api.test.ts` (a
  skill never reads another skill's scripts). `scripts/skill-packages.test.ts` fails when two
  copies drift, so edit them together.
- Each Slides skill's `tests/payload_snapshot.test.ts` compares everything its script writes to
  `--out-dir` for the example data with the approved copy in
  `tests/payload_snapshot.test.ts.snapshot` (Node's built-in snapshots). A PR that changes that
  file must explain the payload change, and the diff should touch only the requests the change
  meant to touch; push back on a regenerated snapshot with no reason, or one that hides an
  unrelated change. Regenerate with
  `node --test --test-update-snapshots skills/<name>/tests/payload_snapshot.test.ts`.

## Repo-specific gotchas

- **Sample data is synthetic.** Examples, references, templates, and tests use invented people on
  `example.com`, invented ticket keys, and no internal URLs. Skills must not invent dates, owners,
  metrics, or ticket keys when they run.
  [`scripts/sample-data.test.ts`](scripts/sample-data.test.ts) fails on a person-shaped
  `first.last@workiva.com` address; names without an email are checked by hand.
- **Retired names stay retired.** The leftover-reference tests in
  [`scripts/skill-packages.test.ts`](scripts/skill-packages.test.ts) fail when shipped skills,
  top-level docs, Bugbot rules, or tool configs mention a retired installer or bot, or any `tpm-*`
  name that has no `skills/<name>/` folder. The README Skills table and the routing clusters below
  are checked against the skill folders in both directions.

### Routing clusters

Every skill appears in one row with the siblings it is most likely to collide with. When a PR
changes a description or triggers, compare it against its row; when it adds a skill, add it here.

| Cluster               | Skills                                                                                                                                                                              | Watch for                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Judgment and review   | `tpm-critique`, `tpm-consensus`, `tpm-debate`                                                                                                                                       | Scoring a finished artifact vs a one-shot poll vs rebuttal rounds; a request to stress-test a finished artifact (a status report) goes to `tpm-critique`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Reporting and writing | `tpm-status-report`, `tpm-raid-log`, `tpm-initiative-report`, `tpm-initiative-review-deck`, `tpm-pillar-review-deck`, `tpm-monday-board-launch-report`, `tpm-release-announcements` | One program vs the curated TPMO deck vs a single-initiative bi-weekly review (`tpm-initiative-review-deck`) vs a pillar's leadership review; a Monday board; a status report vs a Coming Soon or Release Announcement                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Risk ledger           | `tpm-heads-up-read`, `tpm-heads-up-write`, `tpm-heads-up-onboarding`, `tpm-raid-log`                                                                                                | Heads Up ledger questions vs drafting into Heads Up vs getting started or enrolling vs a standalone RAID log; all four ask "Heads Up or standalone?" when a request could be either                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Program plans         | `tpm-program-plan`                                                                                                                                                                  | Building or refining a plan vs reporting status against it; plan-driven Jira hierarchy mapping vs a hierarchy hygiene scan (`tpm-jira-hierarchy-scan`); portfolio-wide unclassified counts belong to the Initiative Gap Finder app, not a skill                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Jira hygiene          | `tpm-jira-hierarchy-scan`, `tpm-jira-merged-sweep`, `tpm-jira-park-epic`, `tpm-jira-epic-description`                                                                               | The scan finds problems and changes only approved relinks; parking, Merged close-out and description drafting go to their own skills, each after its own dry run. The scan reads the Initiative Gap Finder's counts and never recomputes them. Parking keeps work someone still wants; declining work nobody wants is done in Jira, never by a skill. Closing Merged tickets vs drafting a release message (`tpm-release-announcements`), the sweep moving only tickets whose Fix Versions all shipped after their last merge. One epic's Scope / Done-when vs mapping a plan's workstreams onto epics (`tpm-program-plan`); L2 and Initiative descriptions go to their owner |
| Visual output         | `tpm-highlights-video`                                                                                                                                                              | A video reel vs the TPMO slide deck                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Team rituals          | `tpm-async-standup-threads`, `tpm-sprint-review-slide`                                                                                                                              | Posting to Slack vs writing a status report; standup threads vs a drafted release message (`tpm-release-announcements`); one sprint's review slide vs program status (`tpm-status-report`) or the TPMO deck (`tpm-initiative-report`)                                                                                                                                                                                                                                                                                                                                                                                                                                         |

## Do not flag

- Anything in BUGBOT's [Do not flag](.cursor/BUGBOT.md#do-not-flag) table.
- Style and formatting. Oxfmt formats on commit and CI fails on any diff.
- What `pnpm validate:skills` enforces: frontmatter keys, trigger format and uniqueness, version
  bumps, a root `package.json` `version` change (Rosie bumps it after merge), changelog shape, README rows, the marketplace listing, and `../` links or backticked paths
  in shipped Markdown that point at files the package leaves out (`tests/`, `evals/`). If the gate is
  green, do not re-raise them. A change to `DANGLING_LINKS` in `scripts/validate-marketplace.ts`
  needs the same change to `danglingLinks` in Workiva/ai-marketplace `scripts/skill-sources.ts`.
- What oxlint, `tsc -b`, Knip (read `knip.jsonc` first),
  zizmor, and the repo tests already enforce. That includes the required skill
  sections, no cross-skill file reads, and identical `<!-- shared-block:NAME -->` copies.

## Reporting findings

Use this severity ladder:

| Icon | Label        | Means                                                                                          |
| ---- | ------------ | ---------------------------------------------------------------------------------------------- |
| 🔴   | `Blocker`    | Must change before merge. Name what it blocks: the broken behavior, failing gate, or repo rule |
| 🟠   | `Suggestion` | You want the change and can live without it                                                    |
| 🟡   | `Suggestion` | Worth fixing; the author decides                                                               |
| 🟢   | `Nit`        | Preference. Say so plainly                                                                     |
| 🔵   | `Info`       | Context the author should have. No action requested                                            |

If you cannot name what a 🔴 blocks, it is 🟠.

- One issue per finding: `path:line` (or a permalink at the head SHA), what is wrong, why it matters
  here (cite the rule or doc), and a suggested fix.
- At most about 12 findings, grouped by severity, most severe first.
- End with a verdict (approve, comment, or request changes) and what you did not check.
- Report in the terminal by default. Post a GitHub review only when the person who asked says so.

## Keeping this file current

Update this file in the same PR when you:

- add, remove, or rename a skill (the routing clusters table; `scripts/review-guide.test.ts` fails otherwise);
- change a CI gate, validator rule, or test suite a reviewer relies on;
- change a convention a reviewer checks: skill structure, versioning, the PR template, vendoring,
  or the confirm-first rule for writes;
- add a pattern to BUGBOT's "Do not flag" table that every reviewer should also skip.

## Related docs

- [AGENTS.md](AGENTS.md) — change map, executable skills, releases
- [CONTRIBUTING.md](CONTRIBUTING.md) — skill structure, authoring rules, review expectations
- [SECURITY.md](SECURITY.md) — secrets and auth contracts
- [`.cursor/BUGBOT.md`](.cursor/BUGBOT.md) — Cursor Bugbot rules and secret inventory
