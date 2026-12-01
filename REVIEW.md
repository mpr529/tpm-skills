# REVIEW.md — tpm-skills

How to review a pull request in this repo. Written for any reviewer: Claude Code, Cursor, another
agent, or a person.

## How to use this file

Read this file, then the files it points to. It states what to check and links to the file that
owns each rule; it does not copy them.

1. [AGENTS.md](AGENTS.md): the change map (what has to move together, and the command that proves
   it), executable skills and their tests, and the release rules.
2. [CONTRIBUTING.md](CONTRIBUTING.md): skill structure, `SKILL.md` and `process-reference.md`
   requirements, versioning, and the quality standards.
3. [`.cursor/BUGBOT.md`](.cursor/BUGBOT.md): the blocking rules for sensitive data in logs and skill
   instructions, committed secrets, and workflow secret handling, plus the secret inventory. Apply
   those rules in every review, not only when Bugbot runs.

**The live file wins.** If this file disagrees with `package.json`, a workflow, a validator, or the
doc it links, trust the live file and report this file as stale (🔵 Info).

## What matters most

In order:

1. **Routing.** A skill's `description`, `Triggers:`, and `Not for:` decide when an agent loads it.
   Triggers must be specific and must not overlap in meaning with a sibling skill (see the routing
   clusters below). `pnpm validate:skills` only catches exact duplicate phrases.
2. **Agent safety.** A skill that writes to Jira, Slack, GitHub, Monday, or a shared file shows a dry
   run or plan and waits for an explicit yes. No skill text tells the agent to print, echo, or paste
   a token, or put one in a URL (BUGBOT rule 6). Skills may name the env var and header shape, never
   ask for the value.
3. **Content split.** `SKILL.md` is short, imperative steps. Full schemas, templates, and failure
   modes go in `process-reference.md` or `references/`, and every `references/` path resolves.
   Quality rules are pass or fail, and failure modes are specific to the skill
   ([CONTRIBUTING.md — Quality standards](CONTRIBUTING.md#quality-standards)).
4. **Host portability.** Skills run in Claude Code and Cursor. MCP and subagent tools are named in
   both hosts' spellings, and no step assumes a model or tool exists in only one host.
5. **Executable code with its tests.** Skill logic lives in that skill's `scripts/` with tests in its
   `test/` (every skill ships tests), never under repo `scripts/`, and no skill reads another skill's files at run time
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
- `SKILL.md` and `process-reference.md` do not disagree about posting, writes, approval, or quality
  rules. `SKILL.md` owns them
  ([CONTRIBUTING.md — Content split](CONTRIBUTING.md#content-split-between-skillmd-and-references)).
  A contradiction about what the skill writes or what approval it waits for is a 🔴; other drift
  in a restated copy is a 🟡.

### Tests & coverage

- New behavior in `scripts/`, `skills/*/scripts/`, or `.github/scripts/` has a test in the matching
  suite (`scripts/*.test.ts`, `automations/*/test/*.test.ts`, `skills/*/test/`, `.github/scripts/*.test.ts`).
  Every runner discovers its files by glob, so no new test needs a `package.json` or `ci.yml` edit;
  a PR that adds a test file name to either list is a 🟡.
- There is no coverage gate, so check by reading: a test that passes with the change reverted is
  not a test.
- Eval content lives only in lowercase `evals/` directories (no `Evals/`, no root-level
  `evals.json` or `*.eval.*`); `files` negations and the version-bump skip stay case-sensitive.
  `test:node` sets `REQUIRE_PNPM=1`, so a PR that removes it lets the pack tests skip: 🔴.
- Every skill ships tests; `pnpm validate:skills` fails a skill with none. A prompt-only skill's
  `test/skill.test.ts` is `registerPackageSmoke(SKILL)` plus contract tests for the tables,
  formulas, templates, and rules the skill defines. Check that a changed doc rule or table still
  has a test that fails when it breaks, and that a test is not weakened to make a changed doc
  pass. Each `test/skill-smoke.ts` is an identical copy of `templates/skill/test/skill-smoke.ts`, and each `test/test-json.ts` and `test/assert-defined.ts` is an identical copy of the file in `scripts/` (`scripts/test-json.test.ts`); tests read JSON through `parseJson`/`readJson`, not `JSON.parse(...) as T`.
  `pnpm run test:skills` runs every `skills/*/test/*.test.{js,ts}`.
- `automations/verify-maintain/` holds the weekday test-upkeep automation. A change to its
  `PROMPT.md` bumps `promptVersion`; the prompt keeps the credential bans and the one-PR rule
  (`automations/*/test/*.test.ts`). Its PRs (`chore(cursor-verify): <skill> tests, drift and bug
  fixes`) stay inside one `skills/<skill>/` folder plus template fixes (`templates/skill/test/`);
  a diff that touches the repo `scripts/`, `.github/`, `aviary.yaml`, or other InfoSec-owned files is
  🔴, because CI and validator bugs stay report-only; a template fix must
  reach every skill's identical `skill-smoke.ts` copy, any change under a skill outside `test/`
  needs a version bump, every fix needs a test that failed first, and the body lists fixes under
  Tests, Drift, Harness bugs, Skill bugs. The prompt posts to Slack #pmo-app-alerts only when a PR
  opens or a run fails (no @-mentions), and a Slack failure never changes the outcome.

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

### UI & accessibility

For skills that produce HTML, slides, or video (`tpm-initiative-report`,
`tpm-initiative-review-deck`, `tpm-highlights-video`, `tpm-sprint-review-slide`):

- Text meets contrast, headings are real headings, charts and diagrams have a text alternative,
  and color is never the only signal.
- Libraries are never loaded from a CDN `<script src>`, and a skill adds no new vendored bundle
  (only the allowlisted GSAP in `tpm-highlights-video`). Decks come from the Google Slides MCP.
- Workiva branding comes from the skill's brand tokens or theme CSS.

### Docs, changelog & versioning

- A changed skill bumps `version`, `updated`, and the `**Version:**` line, and adds a top changelog
  row. The validator enforces this, so only check that the bump size fits: patch for wording, minor
  for behavior ([CONTRIBUTING.md — Versioning a skill change](CONTRIBUTING.md#versioning-a-skill-change)).
- A new skill follows [CONTRIBUTING.md — Adding a skill](CONTRIBUTING.md#adding-a-skill): the
  README row text is real, not the scaffold's TODO, and it gets a row in the routing clusters table
  below.

### CI & workflows

- Repo tooling and its tests are strict TypeScript run from source (`node scripts/x.ts`).
  `pnpm run typecheck` is `tsc -b` over the projects `tsconfig.json` references, and each one sets
  `strict: true` in its own tsconfig (`scripts/strict-projects.test.ts`; there is no strict-off
  list). Oxlint's `ban-ts-comment` rejects `@ts-ignore`, `@ts-nocheck`, and an `@ts-expect-error`
  without a reason. `scripts/typescript-tooling.test.ts` fails on a `.js`, `.mjs`, or `.cjs` file
  outside its `JS_ALLOWLIST`; push back on a new row for anything Node or a browser does not have
  to load as JavaScript. A skill whose scripts are still CommonJS carries a `package.json` with
  `"type": "commonjs"` that `files` leaves out of the tarball. A skill whose scripts are
  TypeScript instead ships `scripts/package.json` holding
  only `{"type": "module"}`, so a host project's `package.json` above the installed skill cannot
  make Node warn on stderr or load the scripts as CommonJS (`scripts/typescript-tooling.test.ts`).
  It also keeps a `scripts/tsconfig.json` that `tsconfig.json` references and `files` leaves out
  of the tarball. Its SKILL.md and process-reference.md say "Node 26 or newer" and run
  `node $SK/scripts/<name>.ts`; `scripts/docs-drift.test.ts` lists the skills not converted yet
  with their migration phase.
- gha-ts runs `checks / check-project-references` (`@workiva/eslint-plugin-type-integrity
  validate`) only on `master` pushes, with `continue-on-error`, and reports it only to Splunk, so
  it can be red behind a green run. `scripts/type-integrity.test.ts` runs the same rules on every
  PR: each tracked `.ts` file is in the `include` of a `tsconfig*.json` beside its nearest
  `package.json` (a config in a subfolder, or one reached only through `references`, does not
  count), every `tsconfig*.json` sets `files` or `include` (`"files": []` for a base config), and
  `typecheck` is `tsc -b`. That is why the repo tooling's project is `tsconfig.scripts.json` at the
  root, not `scripts/tsconfig.json`. Push back on a fix that weakens that test instead of the
  tsconfig.
- Workflow changes follow BUGBOT's workflow secret rules: tag pins (never commit SHAs), top-level
  `contents: read` in every workflow with wider grants on the job that needs them,
  `persist-credentials: false`, no `secrets: inherit`, and `timeout-minutes` on every job that
  runs steps. `scripts/workflows.test.ts` checks all of these, and `scripts/docs-drift.test.ts`
  fails when a `ci.yml` or `jira.yml` job has no row in `.github/workflows/README.md`.
- The repo holds no Python and runs no Ruff. `scripts/no-python.test.ts` fails on a tracked `.py`,
  `pyproject.toml`, `uv.lock`, `ruff.toml`, or `requirements*.txt` file and on a Python or Ruff
  script in `package.json`; `scripts/workflows.test.ts` fails when a job runs Ruff or a Python test.
  uv is left only for third-party CI tools: `checks / workflow-lint` runs zizmor through `uvx`, and
  `checks / skill-evaluator` installs SkillEvaluator, SkillSpector, and Bandit with
  `scripts/install-skill-evaluator.sh`. Push back on Python code, a Python test, or uv anywhere else.
- Shell code must stay portable to a Mac (bash 3.2, BSD tools), dash and Actions: `scripts/posix-shell.test.ts` (in `pnpm run test:node`) fails a `*.sh` file that neither declares bash nor avoids bashisms, and bash 4 or GNU-only flags (`sed -i` with no suffix, `date -d`, `stat -c`, `grep -P`, `readlink -f`, `timeout`) in `*.sh` files and skill shell blocks outside `.cursor/`. Push back on a `portable-ok:` marker with no real reason.
- `checks / cloud-agent` in `ci.yml` runs the real `.cursor/setup.sh` (the `install` command in
  `.cursor/environment.json`) on every PR. Its only shim is `CLOUD_AGENT_CI=1`, which skips the
  `cursor` hostname check and nothing else; the wk install and `wk login` run with the job's
  `GITHUB_TOKEN` as `GH_TOKEN`, which `setup.sh` unsets before `pnpm install`. Push back on a copy
  of the install steps, a path filter, a cache, a step that skips `wk login`, `ensure_node`, or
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
  `SHASUMS256.txt`, and a uv or Python install on the VM. `setup.sh` reads `packageManager` with
  `sed` because it runs before Node is installed.
- The dependency cooldown is 7 days in two places: `minimumReleaseAge` in `renovate.json` and
  `minimumReleaseAge` (10080 minutes) in `.pnpmfile.mjs`. Push back on a shorter window, a Renovate `packageRule` that sets
  another age, or a `minimumReleaseAge` in `pnpm-workspace.yaml` (the plugin overwrites it).
  `.cursor/` setup installs pnpm from Artifactory only; Node (nodejs.org) and the pinned `wk`
  (wk-backend) are the only outside downloads. Push back on a new one unless the PR says
  Artifactory has no route for it.
- `checks / skill-evaluator` in `ci.yml` is blocking. It installs SkillEvaluator (a pinned git
  commit), SkillSpector and Gitleaks (checksum-verified release assets) from pypi.org and
  github.com with no credentials, then runs `scripts/skill-evaluator-gate.ts`: SkillEvaluator
  Tier 1 with `--no-llm` and `--min-score 80` on each skill, with the `scripts/skill_evaluator_policy.yaml` overlay that promotes `RP1`, `PE2`, `EA1` and `RA2` to HIGH, as two passes (every check except `security` on the skill
  as shipped; `security` on a staged copy without `scripts/`, `test/`, `references/vendor/` and
  binary files, because SkillSpector's static parser cannot finish code and SkillEvaluator treats
  an unfinished scan as INCOMPLETE). Push back on a waiver or baseline file, a lowered `--min-score`, a weaker or removed policy override, a top-level `author` or `tags` in `SKILL.md` frontmatter, a padded Markdown table under `skills/` (Oxfmt prints them compact; `scripts/docs-drift.test.ts` enforces it), a
  `continue-on-error`, a credential or OIDC grant, an unpinned install, a skill's own prose reworded
  to hide a finding, or a pin bump without `pnpm run test:node`. A new HIGH finding or an
  INCOMPLETE security scan is fixed in the skill text; the usual causes and fixes are in
  [CONTRIBUTING.md — SkillEvaluator check](CONTRIBUTING.md#skillevaluator-check).
- The `marketplace-sync-install` + `marketplace-sync` pair in `ci.yml` packs this repo and runs
  Workiva/ai-marketplace's `sync:skills` and `validate:marketplace` against its `master` on every PR
  and push to `master` (not tags). It fails the build `merge-requirements` waits on. An error that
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
- A change to the one vendored bundle (GSAP) moves the AGENTS.md vendor row together: the
  `scripts/vendor-bundles.ts` entry and the two vendor `packageRules` in `renovate.json`.
- The Slides skills each ship a copy of `scripts/slides_api` and `test/slides_api.test` (a skill
  never reads another skill's scripts): `.ts` in the skills converted to TypeScript (`SLIDES_TS` in
  `scripts/skill-packages.test.ts`), `.js` in the rest. That test fails when two copies in one
  language drift, so edit them together.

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

| Cluster               | Skills                                                                                                                                                                              | Watch for                                                                                                                                                                                                                             |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Judgment and review   | `tpm-critique`, `tpm-consensus`, `tpm-debate`                                                                                                                                       | Scoring a finished artifact vs a one-shot poll vs rebuttal rounds                                                                                                                                                                     |
| Reporting and writing | `tpm-status-report`, `tpm-raid-log`, `tpm-initiative-report`, `tpm-initiative-review-deck`, `tpm-pillar-review-deck`, `tpm-monday-board-launch-report`, `tpm-release-announcements` | One program vs the curated TPMO deck vs a single-initiative bi-weekly review (`tpm-initiative-review-deck`) vs a pillar's leadership review; a Monday board; a status report vs a Coming Soon or Release Announcement                 |
| Risk ledger           | `tpm-heads-up-read`, `tpm-heads-up-write`, `tpm-heads-up-onboarding`, `tpm-raid-log`                                                                                                | Heads Up ledger questions vs drafting into Heads Up vs getting started or enrolling vs a standalone RAID log; all four ask "Heads Up or standalone?" when a request could be either                                                   |
| Program plans         | `tpm-program-plan`                                                                                                                                                                  | Building or refining a plan vs reporting status against it; plan-driven Jira hierarchy mapping vs a standalone Initiative audit or orphan-epic scan, which no skill covers                                                            |
| Visual output         | `tpm-highlights-video`                                                                                                                                                              | A video reel vs the TPMO slide deck                                                                                                                                                                                                   |
| Team rituals          | `tpm-async-standup-threads`, `tpm-sprint-review-slide`                                                                                                                              | Posting to Slack vs writing a status report; standup threads vs a drafted release message (`tpm-release-announcements`); one sprint's review slide vs program status (`tpm-status-report`) or the TPMO deck (`tpm-initiative-report`) |

## Do not flag

- Anything in BUGBOT's [Do not flag](.cursor/BUGBOT.md#do-not-flag) table.
- Style and formatting. Oxfmt formats on commit and CI fails on any diff.
- What `pnpm validate:skills` enforces: frontmatter keys, trigger format and uniqueness, version
  bumps, a root `package.json` `version` change (Rosie bumps it after merge), changelog shape, README rows, the marketplace listing, and `../` links or backticked paths
  in shipped Markdown that point at files the package leaves out (`test/`, `evals/`). If the gate is
  green, do not re-raise them. A change to `DANGLING_LINKS` in `scripts/validate-marketplace.ts`
  needs the same change to `danglingLinks` in Workiva/ai-marketplace `scripts/skill-sources.ts`.
- What oxlint, `tsc -b`, Knip (read `knip.jsonc` first),
  zizmor, `check:vendor`, and the repo tests already enforce. That includes the required skill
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
