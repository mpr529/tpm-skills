# AGENTS.md

This file is the only repo-level guide for coding agents (Cursor, Claude Code, Codex, and similar tools). There is no `CLAUDE.md`. Claude Code loads this file, so keep it short and specific to this repo.

Reviewing a pull request? Start with [REVIEW.md](REVIEW.md).

## What this repo is

A shared library of AI skill files for Workiva TPMs — structured markdown that gives an AI agent the context and decision logic to perform TPM work. Skills work in both Claude Code and Cursor except where noted.

Every user-facing skill ships as a self-contained folder under `skills/<skill-name>/` containing:

- `SKILL.md` — agent-executable instructions (imperative; at most 15,000 characters, with the sections `## Purpose`, `## Task detection`, `## Prerequisites`, `## Instructions` (a list), `## Examples`, `## Quality rules`, `## Troubleshooting` and `## Limitations`, and, when the skill ships `scripts/`, an `## Available Scripts` table)
- `references/process-reference.md` — human-readable companion doc (full context, templates, failure modes, changelog); SkillEvaluator rejects other files in the skill root
- `references/` — also optional heavy content loaded on demand (schemas, criteria tables, persona prompts, etc.). `SKILL.md` is the only hub: it names every reference file, and a reference links only to `../SKILL.md`
- `tests/` — the skill's tests (the folder is `tests/`, not `test/`)

Persona prompt sets live under the owning skill's `references/` directory. They are skill reference material, not native Claude Code or Cursor subagent definitions.

See [CONTRIBUTING.md](CONTRIBUTING.md) for authoring rules. Do not copy them here.

## Change map

Use this to decide where a change belongs and which command proves it. Every skill has a `tests/` directory (`pnpm validate:skills` fails without one); prompt-only skills have no `scripts/`.

| Task | Where | Must move together | Prove it |
| --- | --- | --- | --- |
| Edit a skill | `skills/<name>/` | `SKILL.md`, `references/process-reference.md`, any other `references/` file the skill names, plus a `metadata.version` bump, `metadata.updated` date, `**Version:**` line, and a new top changelog row, which `pnpm run bump:skill -- <name> <patch\|minor> "<changes>"` writes (exemptions: [Versioning a skill change](CONTRIBUTING.md#versioning-a-skill-change)) | `pnpm validate:skills` |
| Add a skill | `skills/<name>/` | Start with `pnpm run new:skill -- <name>`, then follow [CONTRIBUTING.md — Adding a skill](CONTRIBUTING.md#adding-a-skill) | `pnpm validate:skills` |
| Remove a skill | `skills/<name>/` (delete the folder) | Its `marketplace.yaml` entry, README Skills row, and REVIEW.md routing-cluster name; every sibling skill's Related skills, `Not for:`, and hand-off text that names it (re-route the request, then bump that sibling). Its `write_gates` entry in `scripts/validate_skills.config.json`, if it has one. Re-read any confirm-first write step in a sibling whose hand-off text you edit: [#278](https://github.com/Workiva/tpm-skills/pull/278) dropped one this way; the validator now fails if a listed skill loses its `## Write gate` section | `pnpm validate:skills`, `pnpm run test:node` (leftover names, README rows, routing-cluster entries) |
| Skill tests (every skill) | `skills/<name>/tests/` | Every skill ships `tests/skill-smoke.ts` (an identical copy of `templates/skill/tests/skill-smoke.ts`) and `tests/skill.test.ts` with a `registerPackageSmoke(SKILL)` call; a prompt-only skill's `skill.test.ts` adds contract tests for the tables, formulas, templates, and rules the skill defines. A test that passes with its doc reverted is not a test; the one exception is a Slides skill's `tests/payload_snapshot.test.ts`, an approval test of its full script output that adds to its contract tests and never replaces them. Tests-only changes need no version bump. A skill's `tests/test-json.ts` and `tests/assert-defined.ts` are identical copies of the files in `scripts/` (parse JSON through them, not `JSON.parse(...) as T`; `scripts/test-json.test.ts` fails on drift) | `pnpm run test:skills`, `pnpm validate:skills` (fails on a skill with no tests, an empty test file, a script no test names, a drifted `skill-smoke.ts`, or a `tests/skill.test.ts` with no `registerPackageSmoke` call) |
| Executable skill logic | Inside that skill: `scripts/` and `tests/` | Code and its tests stay in the skill folder. Do not put skill logic under repo `scripts/`. A skill never reads another skill's `references/` or `scripts/` at run time (`pnpm validate:skills` fails); copy what it needs, and wrap shared text in `<!-- shared-block:NAME -->` markers so `scripts/skill-packages.test.ts` keeps the copies identical | See the executable table below |
| Pinned npm packages a skill installs at build (GSAP and Source Sans 3 in `tpm-highlights-video`) | `DEPS` and `INTEGRITY` in the skill's `scripts/setup.ts` | Nothing else: the `setup.ts` regex manager and the `bump:setup-deps-skills` packageRule in `renovate.json` cover every `skills/*/scripts/setup.ts`. A second skill that needs the same packages ships its own copy of `setup.ts` | `pnpm run test:skills` and `node --test scripts/renovate-config.test.ts` |
| HyperFrames version `tpm-highlights-video` runs through `npx` | `HYPERFRAMES_VERSION` in `skills/tpm-highlights-video/scripts/assemble.ts` | Nothing else: the HyperFrames regex manager and the `bump:hyperframes-skill` packageRule in `renovate.json` move the pin and patch-bump the skill. Tests read `HYPERFRAMES_VERSION`. The goldens (`tests/fixtures/golden/`, `tests/fixtures/doctor.json`) keep the version they were recorded at, and `golden.test.ts` swaps the current pin in at run time, so a Renovate bump passes CI unchanged | `pnpm run test:skills` and `node --test scripts/renovate-config.test.ts` |
| PR review rules | [REVIEW.md](REVIEW.md) (every reviewer) and `.cursor/BUGBOT.md` (Cursor Bugbot) | REVIEW.md: a new skill (routing clusters row), CI gate, validator rule, or reviewer-checked convention. BUGBOT.md: a new workflow secret, logging rule, or "Do not flag" pattern | `pnpm run test:node` (`scripts/review-guide.test.ts`, `scripts/bugbot.test.ts`) |
| Cursor automation (any `automations/<name>/`) | `automations/<name>/`: `PROMPT.md`, `README.md`, `tests/prompt.test.ts`; shared checks in `automations/prompt_checks.ts` | The title's `promptVersion` (bump it on every text change), every path, command, and name the prompt uses matching the repo as it is now (see Working rules), the README's paste-in stub for that automation (the Cursor automation holds only the stub; the PR description carries it for the owner to paste), and the `tests/prompt.test.ts` anchors. Keep the credential bans. A prompt that runs an installed pstack skill (No Comments) invokes that copy and never vendors one. No automation prompt runs code from the checkout (no install, formatter, test, validator, or `bump:skill`) or a git hook, and none swallows a failed `gh` call (an `or true` after `gh` turns a failure into an empty result). Every automation opens its pull request as a DRAFT and never takes it out of draft (`assertDraftPullRequests`), and every one that opens a PR watches CI on it and repairs a red check with a capped number of pushes, reading logs only (`assertWatchesCiAndCapsRepairs`; a failed `gh run list` stops the pushes). A monthly or weekly automation skips its run while its own previous PR is open, and a failed `gh pr list` stops the run (`assertSkipsWhileOwnPrIsOpen`). `automations/prompt_checks.test.ts` checks every prompt for these: git commands use `git -c core.hooksPath=/dev/null` and `--no-verify`, and CI on the draft PR does the checking. Prompt changes go live on merge. Do not touch `aviary.yaml` | `pnpm run test:node` |

Executable skills and how their tests run:

| Skill | Code | Tests |
| --- | --- | --- |
| `tpm-async-standup-threads` | `skills/tpm-async-standup-threads/scripts/` (`group_lanes.ts`, run directly by Node 26; `scripts/package.json` keeps them ESM) | `tests/*.test.ts` via `pnpm run test:skills`, type-checked by `tsconfig.skills.json` |
| `tpm-critique` | `skills/tpm-critique/scripts/` (`check_flags.ts`, run directly by Node 26; `scripts/package.json` keeps them ESM) | `tests/*.test.ts` via `pnpm run test:skills`, type-checked by `tsconfig.skills.json` |
| `tpm-heads-up-onboarding` | `skills/tpm-heads-up-onboarding/scripts/` (`ledger_state.ts`, `elevated_risks.ts`, `sheet_rows.ts`, run directly by Node 26; `scripts/package.json` keeps them ESM) | `tests/*.test.ts` via `pnpm run test:skills`, type-checked by `tsconfig.skills.json`; `scripts/sheet_rows.ts` is an identical copy in each Heads Up skill (`scripts/skill-packages.test.ts`) |
| `tpm-heads-up-read` | `skills/tpm-heads-up-read/scripts/` (`query_risks.ts`, `sheet_rows.ts`, run directly by Node 26; `scripts/package.json` keeps them ESM) | `tests/*.test.ts` via `pnpm run test:skills`, type-checked by `tsconfig.skills.json`; `scripts/sheet_rows.ts` is an identical copy in each Heads Up skill (`scripts/skill-packages.test.ts`) |
| `tpm-heads-up-write` | `skills/tpm-heads-up-write/scripts/` (`ledger_context.ts`, `validate_rows.ts`, `sheet_rows.ts`, run directly by Node 26; `scripts/package.json` keeps them ESM) | `tests/*.test.ts` via `pnpm run test:skills`, type-checked by `tsconfig.skills.json`; `scripts/sheet_rows.ts` is an identical copy in each Heads Up skill (`scripts/skill-packages.test.ts`) |
| `tpm-highlights-video` | `scripts/assemble.ts`, `scripts/setup.ts`, `scripts/synth.ts`, run directly by Node 26 (`scripts/package.json` keeps them ESM); the browser runtime `references/composition/reel.js` ships with its HTML template | `tests/*.test.ts` via `pnpm run test:skills`, type-checked by `tsconfig.skills.json`; `tests/golden.test.ts` replays outputs recorded from the retired Python assembler (`tests/fixtures/golden/`); `scripts/setup.ts` (installs GSAP and Source Sans 3 from npm at render time) via `tests/setup.test.ts` |
| `tpm-initiative-report` | `skills/tpm-initiative-report/scripts/` (`slides_requests.ts`, `slides_api.ts`, `compact_requests.ts`, `verify_slide.ts`, `check_order.ts`, `extract_live_data.ts`, run directly by Node 26; `scripts/package.json` keeps them ESM) | `tests/*.test.ts` via `pnpm run test:skills`, type-checked by `tsconfig.skills.json`; `scripts/slides_api.ts` is an identical copy in each TypeScript Slides skill, and `verify_slide.ts` and `compact_requests.ts` are identical copies of the review deck's (`scripts/skill-packages.test.ts`) |
| `tpm-initiative-review-deck` | `skills/tpm-initiative-review-deck/scripts/` (`slides_requests.ts`, `slides_api.ts`, `extract_jira.ts`, `extract_asks.ts`, `heads_up.ts`, `prior_review.ts`, `finalize_deck.ts`, `check_order.ts`, `verify_slide.ts`, `compact_requests.ts`, `trace_items.ts`, `cli.ts`, `dates.ts`, run directly by Node 26; `scripts/package.json` keeps them ESM) | `tests/*.test.ts` via `pnpm run test:skills`, type-checked by `tsconfig.skills.json`; `tests/goldens.test.ts` replays outputs recorded from the retired Python and JavaScript scripts (`tests/fixtures/golden/`); `scripts/slides_api.ts` is an identical copy in each TypeScript Slides skill (`scripts/skill-packages.test.ts`) |
| `tpm-monday-board-launch-report` | `skills/tpm-monday-board-launch-report/scripts/` (`classify_board.ts`, run directly by Node 26; `scripts/package.json` keeps them ESM) | `tests/*.test.ts` via `pnpm run test:skills`, type-checked by `tsconfig.skills.json` |
| `tpm-pillar-review-deck` | `skills/tpm-pillar-review-deck/scripts/` (`build_requests.ts`, `check_deck.ts`, `deck_constants.ts`, `slides_api.ts`, run directly by Node 26; `scripts/package.json` keeps them ESM) | `tests/*.test.ts` via `pnpm run test:skills`, type-checked by `tsconfig.skills.json`; `scripts/slides_api.ts` is an identical copy in each TypeScript Slides skill (`scripts/skill-packages.test.ts`) |
| `tpm-program-plan` | `skills/tpm-program-plan/scripts/` (`check_milestones.ts`, run directly by Node 26; `scripts/package.json` keeps them ESM) | `tests/*.test.ts` via `pnpm run test:skills`, type-checked by `tsconfig.skills.json` |
| `tpm-raid-log` | `skills/tpm-raid-log/scripts/` (`check_raid.ts`, run directly by Node 26; `scripts/package.json` keeps them ESM) | `tests/*.test.ts` via `pnpm run test:skills`, type-checked by `tsconfig.skills.json` |
| `tpm-sprint-review-slide` | `skills/tpm-sprint-review-slide/scripts/` (`slides_requests.ts`, `slides_api.ts`, `sprint_tools.ts`, `verify_slide.ts`, run directly by Node 26; `scripts/package.json` keeps them ESM) | `tests/*.test.ts` via `pnpm run test:skills`, type-checked by `tsconfig.skills.json`; `scripts/slides_api.ts` is the TypeScript copy of the Slides helper (`scripts/skill-packages.test.ts`) |

`pnpm run test:skills` discovers every `skills/*/tests/*.test.js` and `skills/*/tests/*.test.ts`. Its `package.json` script sets the runner's `RUN_SKILL_NODE_TESTS_REQUIRE_SUITES=1` (locally and in CI), so it fails when no suites are found, and also when a skill has JavaScript or TypeScript under `scripts/` but no `tests/*.test.js` or `tests/*.test.ts`. A new test file in those shapes runs without a `package.json` edit. `scripts/skill-test-coverage.ts` (called by `validate-skills.ts`) requires every skill to ship at least one such file with at least one test, and a test that really references each script (an import, or a spawn, exec or path-join string ending in its file name; a comment, a test title or an assertion that only mentions it does not count); the suite for a prompt-only skill starts from `templates/skill/tests/` (`skill-smoke.ts` and `skill.test.ts`), which `pnpm run new:skill` copies.

Each automation's `README.md` (under `## In short`) says what it does, what it may edit, and what it never runs; the Cursor automation row above holds the rules every automation keeps.

Repo `scripts/` is validation, packaging, scaffolding, and release tooling. Leave those paths flat.

## Validation

Commands and what each gate checks are in [CONTRIBUTING.md — Review expectations](CONTRIBUTING.md#review-expectations). The short list:

```bash
pnpm run ci
pnpm run format
pnpm validate:skills
```

On a Cursor Cloud Agent VM, `.cursor/setup.sh` has already installed Node, pnpm, and `node_modules` ([CONTRIBUTING.md — Cursor Cloud Agent environment](CONTRIBUTING.md#cursor-cloud-agent-environment)). It installs no uv, so the SkillEvaluator setup below does not run there; CI runs SkillEvaluator. An HTTP 401 on `@workiva/pnpm-plugin-config` means the `wk login` token expired (`.cursor/start.sh` refreshes it on boot): treat it as an environment problem, and do not remove the config dependency or swap registries. A change under `.cursor/` must keep `checks / cloud-agent` green, and reaches agents only after someone saves a new environment build.

CI's `checks / skill-evaluator` runs SkillEvaluator Tier 1 (no LLM) on every skill and fails the PR on a quality score under 80, any HIGH or CRITICAL finding, or an INCOMPLETE scan; `pnpm run ci` does not run it. `scripts/skill_evaluator_policy.yaml` promotes four SkillSpector rules to HIGH: `RP1` (`npx` with no pinned version), `PE2` (sudo or root), `EA1` (unrestricted tool access) and `RA2` (session persistence). Before you push a change under `skills/`, run `bash scripts/install-skill-evaluator.sh` once (it needs `uv` and network access to pypi.org and github.com, no credentials), then `node scripts/skill-evaluator-gate.ts` (about a minute; setup in [CONTRIBUTING.md — SkillEvaluator check](CONTRIBUTING.md#skillevaluator-check)). Writing for it:

- Put `author` (`TPM Skills Repository <tech-pmo@workiva.com>`, the `Name <email>` form the evaluator accepts; the validator requires it) `tags`, `version` and `updated` under `metadata:` in `SKILL.md` frontmatter, the one place the agentskills.io spec allows extra fields; the validator fails on a top-level `author`, `tags`, `version` or `updated`, and `pnpm run bump:skill` writes `metadata.version` and `metadata.updated`. No "my", "your", "general" or "various" in the `description`.
- Start the `description` with the `Triggers:` list, with the first quoted phrase ending within the first 60 characters (the validator checks both; some harnesses show only that much). Write it in the third person, trigger phrases included (no I, me, my, we, our, us, you, your; the validator fails on them). Keep `SKILL.md` at or under 15,000 characters (`skill_md_max_chars`) and move detail to `references/`, which link only to `../SKILL.md`.
- Use an `## Instructions` heading for the procedure, and an `## Available Scripts` table (`| Script | Purpose |`) when the skill ships `scripts/`.
- Phrase guardrails as "Ask the user to confirm before ...", "Open it only after the user says yes" or "Never call a tool that ...", not "do not ... without asking", "without confirmation", "needs no confirmation" or "do not call any tool". Write "administrator rights", not "sudo". Never write `npx <package>` without a real `@1.2.3` pin (name the pin in words instead). The scan reads changelog rows and `references/` too.
- Tables in every `skills/**/*.md` print compact (`| a | b |`, `| --- | --- |`, no column-alignment padding), because SkillSpector reads padded cells as whitespace padding (`P9`, `MP2`). Oxfmt does this: `.oxfmtrc.jsonc` sets `proseWrap: never` and `printWidth: 1` for `skills/**/*.md`, so `pnpm run format` writes compact tables and `pnpm run ci` (through `checks / format` and `scripts/docs-drift.test.ts` in `pnpm run test:node`) fails on a padded one. Run `pnpm run format` after editing a table. The same setting leaves prose unwrapped, so write a paragraph on one line.
- `pnpm validate:skills` already fails on every finding this repo has cleared (see [CONTRIBUTING.md — Evaluator rules the validator keeps](CONTRIBUTING.md#evaluator-rules-the-validator-keeps)), so run it first.
- Fix a finding in the skill text, not with a waiver or baseline.

CI's `checks / marketplace-sync-install` and `checks / marketplace-sync` run Workiva/ai-marketplace's own sync and validator against this repo's packed tarball; `pnpm run ci` does not run them. An error that names `plugins/tpm-skills/` or `tpm-skills danglingLinks` is ours to fix; anything else is a break on ai-marketplace's `master`, so raise it with ai-enablement rather than changing the job. The credential split between the two jobs and the `scripts/check-marketplace-pnpm-config.sh` guard are described in [CONTRIBUTING.md — CI and review bots](CONTRIBUTING.md#ci-and-review-bots); `scripts/workflows.test.ts` fails if a credential, OIDC grant, or checkout reaches the run job.

Skill scripts are `.ts` files that Node runs by stripping types, and Node refuses to strip types for files under `node_modules`. Run an installed skill from a copy outside `node_modules`, as Cursor and the marketplace do; running it in place fails with `ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING`. `checks / skills` packs the tarball, and `scripts/smoke-installed-package.ts` installs it into a scratch project and pins both outcomes. If Node ever strips types there, that check fails and tells you to update this paragraph.

## Shell portability

Shell code must run on a Mac (bash 3.2, BSD tools), Cursor cloud VMs (Linux, dash as `/bin/sh`) and GitHub Actions. `scripts/posix-shell.test.ts` (in `pnpm run test:node`) fails when a tracked `*.sh` file neither declares bash (`#!/usr/bin/env bash`, or `# shellcheck shell=bash` for a sourced lib) nor avoids bashisms, or when scripts and skill shell blocks use bash 4 (`mapfile`, `readarray`, `declare -A`, `${x,,}`, `${x^^}`) or GNU-only flags (`sed -i` with no suffix argument, `date -d`, `stat -c`, `grep -P`, `readlink -f`, `timeout`). `.cursor/` is exempt (Linux-only). Mark a justified line `portable-ok: <reason>`. Details: [CONTRIBUTING.md — Shell portability](CONTRIBUTING.md#shell-portability).

## Releases (`package.json` version)

**Do not bump `version` in `package.json` in a feature PR.** After every merge to `master`, RMConsole/Rosie (`rmconsole-readonly-wk`) commits `Bump version to X.Y.Z` on `master` and tags that release. A version change in the PR double-bumps (for example merge at `0.2.9`, then Rosie lands `0.2.10`). PR CI fails a PR whose root `version` differs from its merge base (`packageVersionErrors` in `scripts/validate-skills.ts`).

| Version field | Who bumps it | When |
| --- | --- | --- |
| Root `package.json` `version` | Rosie post-merge | Marketplace npm tarball / Artifactory publish |
| Skill `SKILL.md` `metadata.version` + `references/process-reference.md` changelog row | Author in the PR | Every change to that skill's shipped files (see [Versioning a skill change](CONTRIBUTING.md#versioning-a-skill-change) for exemptions) |

`pnpm run release-notes` prints `skill: old → new` for every skill whose version changed between two refs. CI runs the `validate` job (validate, then pack and store the tarball) on every push to `master` except Rosie's version-bump commit, and on its tag; Artifactory publish is tag-driven (see `.github/workflows/ci.yml`).

## Skill hygiene

The Workiva/ai-marketplace sync scan flags the same few things in a skill folder, and `pnpm validate:skills` now fails on them first ([`scripts/skill-hygiene.ts`](scripts/skill-hygiene.ts)):

- **No hardcoded Workiva, Jira, or Atlassian hostnames** (`*.workiva.net`, `*.atlassian.net`, `https://*.workiva.com`) in scripts, references, or fixtures. For Jira links, derive the base URL from the `self` URL of an issue the skill already fetched (`https://<host>/rest/api/2/issue/123` gives `https://<host>`, then `/browse/<KEY>`), then fall back to a `JIRA_BASE_URL` environment variable, then print plain issue keys. Never prompt for a URL. `tpm-sprint-review-slide` is the worked example (`resolveJiraBase` in `scripts/slides_requests.ts`). Use `jira.example.com` for placeholders.
- **No vendored third-party JavaScript** (PptxGenJS, JSZip, and similar): no `vendor/` directory, no minified or bundled `.js`. Use an MCP the host already has instead, such as the Google Slides MCP for decks (`tpm-initiative-report`, `tpm-sprint-review-slide`, and `tpm-initiative-review-deck` build theirs through it). A skill that needs an npm package at run time installs it at a pinned version and sha512 integrity into its work folder with `npm ci --ignore-scripts` from a lockfile it writes, as `tpm-highlights-video` does for GSAP and Source Sans 3 (`scripts/setup.ts`). `third_party_bundles_allowed` in [`scripts/validate_skills.config.json`](scripts/validate_skills.config.json) is empty; do not add an entry.
- **No phoning home from scripts.** `skills/*/scripts/` must not call the network (`fetch`, `XMLHttpRequest`, `WebSocket`, imports of `node:http`, `https`, `net` or `child_process`, `curl`, `wget`). Get data through an MCP in the agent, write it to a file, and have the script read the file.

A line that documents one of these rules, or a placeholder the scan cannot tell from a real host, carries `hygiene-ignore: <reason>` and is skipped; a bare marker with no reason is not.

## Rules and what enforces them

Each rule here is paired with what fails when an agent breaks it. "Reviewer only" means nothing fails: a repeat of one of those is fixed with a check, not more prose, and the row changes in the same PR. Drop a row once its mistake can no longer happen.

| Rule | Enforced by |
| --- | --- |
| A skill ships `SKILL.md`, `references/process-reference.md`, and `tests/`; frontmatter, `Triggers:`, and changelog table are well formed | `pnpm validate:skills` (`scripts/validate-skills.ts`, `scripts/skill-test-coverage.ts`) |
| A change to a skill's shipped files bumps `metadata.version`, `metadata.updated`, and the changelog | `pnpm validate:skills` in PR CI only (`versionBumpErrors`) |
| A feature PR never edits the root `package.json` `version` (Rosie bumps it after merge) | `pnpm validate:skills` in PR CI only (`packageVersionErrors`) |
| A skill never reads another skill's `references/` or `scripts/` at run time | `pnpm validate:skills` (`crossSkillFileErrors`) |
| Shared text and `slides_api.ts` copies stay identical across skills | the `shared blocks` and `shipped copies` suites in `scripts/skill-packages.test.ts` (`pnpm run test:node`) |
| A skill that writes to Jira, Slack, GitHub, Monday, Confluence, or Drive has a `## Write gate` section | `pnpm validate:skills` for skills listed under `write_gates`; reviewer only for an unlisted one (the validator warns) |
| No hardcoded internal hosts, vendored JavaScript, or network calls in skill scripts | `pnpm validate:skills` (`scripts/skill-hygiene.ts`) |
| Skill text passes SkillEvaluator (score 80, no HIGH finding) | `checks / skill-evaluator` and `scripts/skill-evaluator-gate.ts`; not part of `pnpm run ci` |
| Tables under `skills/**/*.md` and in `AGENTS.md` print compact | `pnpm run format`, `scripts/docs-drift.test.ts` |
| Sample data is synthetic (no person-shaped corporate addresses) | `scripts/sample-data.test.ts` |
| Retired skill and tool names do not linger; README rows and REVIEW.md routing clusters match `skills/` | the `leftover references` suite in `scripts/skill-packages.test.ts`, `scripts/review-guide.test.ts`, `pnpm validate:skills` |
| The "Executable skills" table above matches `skills/*/scripts/` | `scripts/docs-drift.test.ts` (`pnpm run test:node`) |
| Workflow files keep the repo's action pins, permissions, and checkout settings | `scripts/workflows.test.ts`, `zizmor` |
| Repo tooling and tests are strict TypeScript run by Node 26; the repo holds no Python | `pnpm run typecheck`, `scripts/typescript-tooling.test.ts`, `scripts/no-python.test.ts` |
| No sensitive data in logs or skill instructions; no `.agents/` planning files committed | `.cursor/BUGBOT.md` (Bugbot review only) |
| MCP and subagent tools are named with both host spellings; a skill says what to do when its MCP server is missing | Reviewer only ([REVIEW.md](REVIEW.md)) |
| No comments that narrate code, say where it came from, or argue the change is right | `.cursor/BUGBOT.md` (Bugbot review only); the monthly `no-comments` automation cleans up after |

## Code comments

Write a comment only to state a constraint or a non-obvious reason the code cannot show. Never narrate what the next line does, say where code came from, or explain why a change is correct; that belongs in the commit message or PR. Match the comment density of the surrounding code. The monthly `no-comments` automation ([automations/no-comments/](automations/no-comments/README.md)) cleans up what slips through, so it is a backstop, not a license.

## Working rules

- Repo tooling and tests are TypeScript, run from source by Node type stripping (`node scripts/x.ts`): `.ts` import specifiers, erasable syntax only (no enums, namespaces, or parameter properties), and `strict: true` in every project with no suppression comments. `pnpm run typecheck` is `tsc -b` over the projects the root `tsconfig.json` references: `tsconfig.scripts.json` (repo tooling), `tsconfig.automations.json` (`automations/`), `tsconfig.skills.json`, and each skill's `scripts/tsconfig.json`. A new `.js` or `.mjs` file fails `scripts/typescript-tooling.test.ts` unless it is on its allowlist with a reason.
- A `pull_request` `branches` filter is `['**']`, never `['*']`: `*` stops at `/`, so a pull request stacked on a `cursor/...` branch would get no CI. `scripts/workflows.test.ts` checks it.
- Keep edits inside the skill or file the task names. Mention unrelated stale content instead of fixing it in the same PR.
- Keep [REVIEW.md](REVIEW.md) current in the same PR when you add, remove, or rename a skill, change a CI gate, validator rule, or test suite, or change a convention a reviewer checks (skill structure, versioning, the PR template, vendoring, confirm-first writes).
- Keep every `automations/*/PROMPT.md` current in the same PR as the change that would make it stale; the prompts live in this repo so they move with it. Before you remove, rename, or move a path, folder, script, `pnpm run` name, tool, lockfile, file type, skill, or convention, run `git grep -n '<old name>' -- automations` and update each prompt that names it (scope fences, protected-path lists, commands, and prose), the `tests/prompt.test.ts` assertions and `tests/inline-node-<n>.txt` fixtures that pin that text, and each changed prompt's `promptVersion`. A prompt runs unattended, so a fence that excludes a path that no longer exists, or a command that no longer works, is a bug to fix now, not unrelated stale content to mention.
- A skill change is not done until `pnpm validate:skills` passes. Every run checks the changelog row against `version`; the skill version-bump check and the root `package.json` `version` check run only in PR CI, which sets `PR_BASE_SHA` and `PR_HEAD_SHA`, so a local pass does not prove either.
- Screenshots are welcome in a PR description, never required: example output, rendered artifacts, and anything visual a skill produces, plus before/after screenshots for anything touching UI. Use synthetic data only; do not expose real customer data, secrets, or internal URLs. Do not add a CI check for it ([CONTRIBUTING.md — Proposing a change](CONTRIBUTING.md#proposing-a-change)).
- Name MCP and subagent tools with both host spellings (Claude Code and Cursor); do not assume a tool or model name exists in both hosts.
