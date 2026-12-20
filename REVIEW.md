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
  pass. Tests import the shared helpers `scripts/skill-smoke.ts`, `scripts/test-json.ts` and `scripts/assert-defined.ts` and never copy them (`pnpm validate:skills` fails on a copy); tests read JSON through `parseJson`/`readJson`, not `JSON.parse(...) as T`.
  `pnpm run test:skills` runs every `skills/*/tests/*.test.{js,ts}`.
- CI runs `test:node` in `checks / skills` and `test:skills` in `checks / skill-tests`, each writing a
  JUnit report that `gha-upload-test-reports` sends to Skynet ([`.github/workflows/README.md`](.github/workflows/README.md)).
  Push back on adding a suite back to the gha-ts `additional-checks` (it would run twice and report
  nothing to Skynet) or on a reporter flag that changes what a local `pnpm test` prints.
  `scripts/workflows.test.ts` pins this.
- `checks / skill-evaluator-report` uploads SkillEvaluator's JUnit from the stored artifact. Push back
  on `id-token: write`, a checkout, or a `run` step in it or in `checks / skill-evaluator`: the
  scanners never run beside an OIDC grant. `scripts/workflows.test.ts` pins this.

### Security, secrets & logging

- Apply every blocking rule in [BUGBOT.md](.cursor/BUGBOT.md), including rule 6 for skill
  instructions. A new workflow secret must be added to BUGBOT's secret inventory.
- No tokens, private URLs, or signed links in skill text or references. Env var names go in
  `.github/scripts/.env.example`.
- `.agents/` planning files are never committed.

### External APIs & side effects

- Writes to Jira, Slack, GitHub, Monday, Confluence, or Google Drive follow the skill's confirm-first
  pattern, stated in its `## Write gate` section (for example the channel confirmation in
  `tpm-async-standup-threads`). Read-only
  skills stay read-only. A skill that gains a write must also gain a `write_gates` entry in
  `scripts/validate_skills.config.json`; the validator only warns on unlisted skills, so check
  new post, create, and transition steps by reading.
- A skill that needs an MCP server says which one and what to do when it is missing.
- Scheduled or unattended modes name exactly what they are pre-approved to do.
- A Cursor automation under `automations/<name>/` (`PROMPT.md`, `README.md`, `tests/prompt.test.ts`) goes
  live on merge. Check that the prompt keeps the credential bans and the write limits its README
  states, bumps `promptVersion`, and still matches its prompt test and the README's
  paste-in stub. A new automation brings all three. A PR that retires a path, script, `pnpm run` name,
  tool, lockfile, file type, skill, or convention updates every prompt that names it, with its prompt
  test and a `promptVersion` bump (`git grep -n '<old name>' -- automations`); a prompt left naming
  something that no longer exists is a finding.
- [`automations/prompt_checks.test.ts`](automations/prompt_checks.test.ts) holds every prompt to the
  shared rules, so a new automation is covered without a test edit: it runs no code from the checkout
  (the VM holds the git, gh, and Slack logins), every hook-firing git command skips hooks
  (`git -c core.hooksPath=/dev/null`, plus `--no-verify` on commit, merge, and push), no `gh` failure is
  swallowed (`|| true`, `2>/dev/null`), a repair stays inside a mechanical file scope and adds new files
  only as tests, inline `node` scripts are pinned to `tests/inline-node-<n>.txt` fixtures, every PR is
  a DRAFT, a run that opens a PR watches CI and caps its repair pushes, a monthly or weekly run skips
  while its own PR is open, and each README gives its cron in UTC with the Central time it targets.
  The helpers in `automations/prompt_checks.ts` say exactly what each rule accepts. Push back on a
  change that weakens one of them, makes a prompt read PR or comment text, or vendors a copy of an
  installed plugin skill (No Comments runs pstack's `no-comments`, and never deletes a constraint
  comment).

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
  A Renovate PR bumps no skill: the validator exempts a skill whose shipped changes all come from
  Renovate commits.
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
- gha-ts runs `checks / check-project-references` only on `master` pushes, reporting to Splunk, so
  `scripts/type-integrity.test.ts` runs the same rules on every PR: each tracked `.ts` file is in the
  `include` of a `tsconfig*.json` beside its nearest `package.json`, and every config sets `files` or
  `include`. That is why the root holds one config per area (`tsconfig.scripts.json`,
  `tsconfig.automations.json`, `tsconfig.skills.json`). Push back on a fix that weakens that test
  instead of the tsconfig.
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
- `checks / bump-gate` lets rmconsole's `Bump version to N` push and its tag skip CI, judged by
  `.github/scripts/ci-bump-only.ts` from the commit's content (one parent, one commit, a diff of only
  `version` in `package.json`). On the tag only `checks / skills` runs, because the release's Verify
  Latest Skynet Result step needs its JUnit report. Push back on a gate keyed on the author, the
  message, or a path filter, on skipping `checks / skills` on a tag, and on a job condition that drops
  `!cancelled()`.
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
- `checks / cloud-agent` runs the real `.cursor/setup.sh` on every PR that touches what it installs
  from (`CLOUD_AGENT_PATHS` in `.github/scripts/ci-changes.ts`). Its only shim is `CLOUD_AGENT_CI=1`,
  which skips the hostname check and nothing else. Push back on a copy of the install steps, a fake
  `hostname`, a workflow-level `paths:` filter, a cache, a step that skips `wk login`, `ensure_node`,
  or `ensure_pnpm`, a new secret, `id-token`, or write permission on the job, and a
  `SKIP_WITHOUT_GNU` skip that also applies under CI. A red run on a Node or pnpm bump is the check
  working: fix `.cursor/setup.sh`, not the job.
- `setup.sh` installs Node from nodejs.org (checked against that release's `SHASUMS256.txt`) and pnpm
  from Artifactory, each beside the live copy and swapped in once complete. Push back on nvm, Corepack,
  a GitHub release for pnpm, an install over the live copy, a uv or Python install on the VM, and
  bringing back `.nvmrc` or a top-level `packageManager` (`devEngines` is the one place Node and pnpm
  versions live, and its `version` keys stay last in each object or Rosie's bump rewrites them).
- A `pull_request` `branches` filter in `ci.yml` is `['**']`, never `['*']`: `*` stops at `/`, so
  a pull request stacked on a `cursor/...` branch would get no CI. `scripts/workflows.test.ts`
  checks it.
- The dependency cooldown is 7 days in two places: `minimumReleaseAge` in `renovate.json` and
  `minimumReleaseAge` (10080 minutes) in `.pnpmfile.mjs`. Push back on a shorter window, a Renovate `packageRule` that sets
  another age, or a `minimumReleaseAge` in `pnpm-workspace.yaml` (the plugin overwrites it).
  `.cursor/` setup installs pnpm from Artifactory only; Node (nodejs.org) and `wk`
  (wk-backend's installer script, unpinned by design) are the only outside downloads. Push back on a new one unless the PR says
  Artifactory has no route for it.
- `checks / skill-evaluator` is blocking: SkillEvaluator Tier 1 with `--no-llm` and `--min-score 80`,
  with the `scripts/skill_evaluator_policy.yaml` overlay that promotes `RP1`, `PE2`, `EA1` and `RA2` to
  HIGH, from tools `scripts/install-skill-evaluator.sh` pins and hash-checks
  ([CONTRIBUTING.md — SkillEvaluator check](CONTRIBUTING.md#skillevaluator-check)). Push back on a waiver
  or baseline file, a lowered `--min-score`, a weaker policy, `continue-on-error`, a credential or OIDC
  grant, an unpinned install, a new pin with no Renovate custom manager, an anchored `matchStrings`
  pattern (Renovate compiles them with `g` alone, so `^` and `$` anchor to the whole file), and a
  skill's prose reworded to hide a finding rather than fix it.
- The `marketplace-sync-install` + `marketplace-sync` pair runs Workiva/ai-marketplace's own
  `sync:skills` and `validate:marketplace` on this repo's tarball against their unpinned `master`. An
  error that names `plugins/tpm-skills/` or `tpm-skills danglingLinks` is ours; anything else is
  theirs, so raise it with ai-enablement. The install job holds the credentials and runs no lifecycle
  scripts, after `scripts/check-marketplace-pnpm-config.sh` checks their pnpm config fail-closed (its
  header lists what it accepts, and `scripts/marketplace-pnpm-guard.test.ts` pins it); the run job
  has `permissions: {}` and no credentials. Push back on copying their checks into the job, running
  their code in the install job, a credential or OIDC grant on the run job, a guard key added with no
  test, and `--config.ignore-pnpmfile=true` (it drops the plugin's hooks, and the frozen install then
  fails).
- The skill hygiene gate (`scripts/skill-hygiene.ts`, run by `pnpm validate:skills`) fails a skill
  with a hardcoded `*.workiva.net`, `*.atlassian.net`, or `https://*.workiva.com` host, a vendored
  third-party bundle, or a script that calls the network. A new `third_party_bundles_allowed` entry
  in `scripts/validate_skills.config.json` or a `hygiene-ignore` marker needs a real reason; push back
  on one that only silences the check ([AGENTS.md — Skill hygiene](AGENTS.md#skill-hygiene)).
- The evaluator-regression rules (`scripts/skill-package-rules.ts`, `scripts/skill-script-lint.ts`,
  `scripts/validate-skills.ts`) keep every SkillEvaluator fix this repo has cleared. A PR that deletes or
  weakens one, or its test, needs a stated reason
  ([CONTRIBUTING.md — Evaluator rules the validator keeps](CONTRIBUTING.md#evaluator-rules-the-validator-keeps)).
- An npm package a skill installs at build is an exact pin in `DEPS` in its `scripts/setup.ts`
  with its sha512 in `INTEGRITY`, installed with `npm ci --ignore-scripts` from a lockfile
  `setup.ts` writes; Renovate bumps the version through the `setup.ts` regex manager and
  `pnpm run renovate:setup-deps-integrity` refreshes the hash. Push back on a
  range, a pin with no `INTEGRITY`, a hash edited by hand, a dropped `--ignore-scripts`, or a
  package fetched any other way.
- A file that several skills ship (`scripts/slides_api.ts` in every Slides skill, `sheet_rows.ts`
  in every Heads Up skill, and the rest of `SHARED_FILES` in `scripts/sync-shared-copies.ts`) has
  one source; a skill never reads another skill's scripts, so the others are copies that
  `pnpm run sync:copies` writes. `scripts/skill-packages.test.ts` fails when a copy differs from
  its source. Push back on an edit to a copy instead of the source.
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
