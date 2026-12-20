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
| Skill tests (every skill) | `skills/<name>/tests/` | `tests/skill.test.ts` calls `registerPackageSmoke(SKILL)` from `../../../scripts/skill-smoke.ts`, and a prompt-only skill adds contract tests for the tables, formulas, templates, and rules it defines. A test that passes with its doc reverted is not a test; a Slides skill's `tests/payload_snapshot.test.ts` adds to its contract tests and never replaces them. Import the shared helpers from `../../../scripts/`, never a copy, and parse JSON through `test-json.ts`. Tests-only changes need no version bump | `pnpm run test:skills`, `pnpm validate:skills` |
| Executable skill logic | Inside that skill: `scripts/` and `tests/` | Start a new script with `pnpm run new:skill-script -- <skill> <script>`. Code and its tests stay in the skill folder. Do not put skill logic under repo `scripts/`. A skill never reads another skill's `references/` or `scripts/` at run time (`pnpm validate:skills` fails); copy what it needs, and wrap shared text in `<!-- shared-block:NAME -->` markers so `scripts/skill-packages.test.ts` keeps the copies identical. A script copied into another skill gets an entry in `SHARED_FILES` (`scripts/sync-shared-copies.ts`) and is written with `pnpm run sync:copies` | `pnpm run test:skills`, `pnpm run typecheck` (shape: [Executable skills](#executable-skills)) |
| Pinned npm packages a skill installs at build (GSAP and Source Sans 3 in `tpm-highlights-video`) | `DEPS` and `INTEGRITY` in the skill's `scripts/setup.ts` | Nothing else: the `setup.ts` regex manager and the `renovate:setup-deps-integrity` packageRule in `renovate.json` cover every `skills/*/scripts/setup.ts`. A second skill that needs the same packages ships its own copy of `setup.ts` | `pnpm run test:skills` and `node --test scripts/renovate-config.test.ts` |
| HyperFrames version `tpm-highlights-video` runs through `npx` | `HYPERFRAMES_VERSION` in `skills/tpm-highlights-video/scripts/core.ts` | Nothing else: the HyperFrames regex manager in `renovate.json` moves the pin. Tests read `HYPERFRAMES_VERSION`, and `tests/cli_runs.test.ts` masks it in its snapshot, so a Renovate bump passes CI unchanged | `pnpm run test:skills` and `node --test scripts/renovate-config.test.ts` |
| PR review rules | [REVIEW.md](REVIEW.md) (every reviewer) and `.cursor/BUGBOT.md` (Cursor Bugbot) | REVIEW.md: a new skill (routing clusters row), CI gate, validator rule, or reviewer-checked convention. BUGBOT.md: a new workflow secret, logging rule, or "Do not flag" pattern | `pnpm run test:node` (`scripts/review-guide.test.ts`, `scripts/bugbot.test.ts`) |
| Cursor automation (any `automations/<name>/`) | `automations/<name>/`: `PROMPT.md`, `README.md`, `tests/prompt.test.ts`; shared checks in `automations/prompt_checks.ts` | Bump the title's `promptVersion` on every text change. Keep every path, command, and name the prompt uses true to the repo (see Working rules), the README's paste-in stub (the PR description carries it for the owner to paste), and the `tests/prompt.test.ts` anchors. `automations/prompt_checks.test.ts` holds every prompt to the shared rules: no code from the checkout and no git hooks (`git -c core.hooksPath=/dev/null`, `--no-verify`), since the VM holds logins; no swallowed `gh` failure; DRAFT pull requests only; CI watched with capped repairs; and a monthly or weekly run skips while its own PR is open. A prompt that runs an installed pstack skill invokes that copy and never vendors one. Prompt changes go live on merge. Do not touch `aviary.yaml` | `pnpm run test:node` |

Each automation's `README.md` says what it does, what it may edit, and what it never runs; the Cursor automation row above holds the rules every automation keeps.

Repo `scripts/` is validation, packaging, scaffolding, and release tooling. Leave those paths flat.

### Executable skills

A skill with a `scripts/` folder is executable (`ls -d skills/*/scripts` lists them). Every one has the same shape, which `pnpm run new:skill-script -- <skill> <script>` writes for a new script (and, for a skill's first, its `package.json`, `tsconfig.json`, and root reference) and `scripts/docs-drift.test.ts` checks:

- `scripts/*.ts`, run directly by Node 26, beside a `scripts/package.json` holding only `{"type": "module"}`.
- `scripts/tsconfig.json`, the same file in every skill apart from its `outDir`, listed in the `references` of the root `tsconfig.json`.
- `tests/*.test.ts`, run by `pnpm run test:skills` and type-checked by `tsconfig.skills.json`, with a test that imports or runs each script.

The exceptions:

- A file in more than one skill (`slides_api.ts` in every Slides skill, `sheet_rows.ts` in every Heads Up skill, and the others `SHARED_FILES` in `scripts/sync-shared-copies.ts` lists) is an identical copy of one source. Edit the source, run `pnpm run sync:copies` to write it over the copies, and bump each skill whose shipped copy changed. The `shipped copies` suite in `scripts/skill-packages.test.ts` fails when a copy differs from its source.
- `skills/tpm-highlights-video/tests/cli_runs.test.ts` and `skills/tpm-initiative-review-deck/tests/cli_runs.test.ts` pin every command-line path against an approved snapshot (`cli_runs.test.ts.snapshot`). After an intended output change, rerun the file with `node --test --test-update-snapshots` and review the snapshot diff.
- `tpm-highlights-video` also ships a browser runtime, `skills/tpm-highlights-video/references/composition/reel.js`, with its HTML template, and its `skills/tpm-highlights-video/scripts/setup.ts` installs GSAP and Source Sans 3 from npm at render time.

`pnpm run test:skills` discovers every `skills/*/tests/*.test.js` and `skills/*/tests/*.test.ts`. Its `package.json` script sets the runner's `RUN_SKILL_NODE_TESTS_REQUIRE_SUITES=1` (locally and in CI), so it fails when no suites are found, and also when a skill has JavaScript or TypeScript under `scripts/` but no `tests/*.test.js` or `tests/*.test.ts`. A new test file in those shapes runs without a `package.json` edit. `scripts/skill-test-coverage.ts` (called by `validate-skills.ts`) requires every skill to ship at least one such file with at least one test, and a test that really references each script (an import, or a spawn, exec or path-join string ending in its file name; a comment, a test title or an assertion that only mentions it does not count); the suite for a prompt-only skill starts from `templates/skill/tests/skill.test.ts`, which `pnpm run new:skill` copies.

## Validation

Commands and what each gate checks are in [CONTRIBUTING.md — Review expectations](CONTRIBUTING.md#review-expectations). The short list:

```bash
pnpm run ci
pnpm run format
pnpm validate:skills
```

On a Cursor Cloud Agent VM, `.cursor/setup.sh` has already installed Node, pnpm, and `node_modules` ([CONTRIBUTING.md — Cursor Cloud Agent environment](CONTRIBUTING.md#cursor-cloud-agent-environment)). It installs no uv, so the SkillEvaluator setup below does not run there; CI runs SkillEvaluator. An HTTP 401 on `@workiva/pnpm-plugin-config` means the `wk login` token expired (`.cursor/start.sh` refreshes it on boot): treat it as an environment problem, and do not remove the config dependency or swap registries. A change under `.cursor/` must keep `checks / cloud-agent` green, and reaches agents only after someone saves a new environment build.

CI's `checks / skill-evaluator` runs SkillEvaluator Tier 1 (no LLM) on every skill (on a PR, only the skills it touches, unless it changes the scanner, its policy or `ci.yml`) and fails the PR on a quality score under 80, any HIGH or CRITICAL finding, or an INCOMPLETE scan; `pnpm run ci` does not run it. `scripts/skill_evaluator_policy.yaml` promotes four SkillSpector rules to HIGH: `RP1` (`npx` with no pinned version), `PE2` (sudo or root), `EA1` (unrestricted tool access) and `RA2` (session persistence). Before you push a change under `skills/`, run `bash scripts/install-skill-evaluator.sh` once (it needs `uv` and network access to pypi.org and github.com, no credentials), then `node scripts/skill-evaluator-gate.ts` (about a minute; setup in [CONTRIBUTING.md — SkillEvaluator check](CONTRIBUTING.md#skillevaluator-check)). Writing for it:

- Put `author` (`TPM Skills Repository <tech-pmo@workiva.com>`, the `Name <email>` form the evaluator accepts; the validator requires it) `tags`, `version` and `updated` under `metadata:` in `SKILL.md` frontmatter, the one place the agentskills.io spec allows extra fields; the validator fails on a top-level `author`, `tags`, `version` or `updated`, and `pnpm run bump:skill` writes `metadata.version` and `metadata.updated`. No "my", "your", "general" or "various" in the `description`.
- Start the `description` with the `Triggers:` list, with the first quoted phrase ending within the first 60 characters (the validator checks both; some harnesses show only that much). Write it in the third person, trigger phrases included (no I, me, my, we, our, us, you, your; the validator fails on them). Keep `SKILL.md` at or under 15,000 characters (`skill_md_max_chars`) and move detail to `references/`, which link only to `../SKILL.md`.
- Use an `## Instructions` heading for the procedure, and an `## Available Scripts` table (`| Script | Purpose |`) when the skill ships `scripts/`.
- Phrase guardrails as "Ask the user to confirm before ...", "Open it only after the user says yes" or "Never call a tool that ...", not "do not ... without asking", "without confirmation", "needs no confirmation" or "do not call any tool". Write "administrator rights", not "sudo". Never write `npx <package>` without a real `@1.2.3` pin (name the pin in words instead). The scan reads changelog rows and `references/` too.
- Tables in every `skills/**/*.md` print compact (`| a | b |`, `| --- | --- |`, no column-alignment padding), because SkillSpector reads padded cells as whitespace padding (`P9`, `MP2`). Oxfmt does this: `.oxfmtrc.jsonc` sets `proseWrap: never` and `printWidth: 1` for `skills/**/*.md`, so `pnpm run format` writes compact tables and `pnpm run ci` (through `checks / format` and `scripts/docs-drift.test.ts` in `pnpm run test:node`) fails on a padded one. Run `pnpm run format` after editing a table. The same setting leaves prose unwrapped, so write a paragraph on one line.
- `pnpm validate:skills` already fails on every finding this repo has cleared (see [CONTRIBUTING.md — Evaluator rules the validator keeps](CONTRIBUTING.md#evaluator-rules-the-validator-keeps)), so run it first.
- Fix a finding in the skill text, not with a waiver or baseline.

CI's `checks / marketplace-sync-install` and `checks / marketplace-sync` run Workiva/ai-marketplace's own sync and validator against this repo's packed tarball; `pnpm run ci` does not run them. An error that names `plugins/tpm-skills/` or `tpm-skills danglingLinks` is ours to fix; anything else is a break on ai-marketplace's `master`, so raise it with ai-enablement rather than changing the job ([CONTRIBUTING.md — CI and review bots](CONTRIBUTING.md#ci-and-review-bots)).

Skill scripts are `.ts` files that Node runs by stripping types, and Node refuses to strip types for files under `node_modules`. Run an installed skill from a copy outside `node_modules`, as Cursor and the marketplace do; running it in place fails with `ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING`. `checks / skills` packs the tarball, and `scripts/smoke-installed-package.ts` installs it into a scratch project and pins both outcomes. If Node ever strips types there, that check fails and tells you to update this paragraph.

## Shell portability

Shell code must run on a Mac (bash 3.2, BSD tools), Cursor cloud VMs (dash as `/bin/sh`) and GitHub Actions: declare bash in a `*.sh` file that uses bashisms, and use no bash 4 features or GNU-only flags (`sed -i` with no suffix, `date -d`, `stat -c`, `grep -P`, `readlink -f`, `timeout`) outside `.cursor/`. `scripts/posix-shell.test.ts` enforces it; mark a justified line `portable-ok: <reason>`. Details: [CONTRIBUTING.md — Shell portability](CONTRIBUTING.md#shell-portability).

## Releases (`package.json` version)

**Do not bump `version` in `package.json` in a feature PR.** After every merge to `master`, RMConsole/Rosie (`rmconsole-readonly-wk`) commits `Bump version to X.Y.Z` on `master` and tags that release. A version change in the PR double-bumps (for example merge at `0.2.9`, then Rosie lands `0.2.10`). PR CI fails a PR whose root `version` differs from its merge base (`packageVersionErrors` in `scripts/validate-skills.ts`).

| Version field | Who bumps it | When |
| --- | --- | --- |
| Root `package.json` `version` | Rosie post-merge | Marketplace npm tarball / Artifactory publish |
| Skill `SKILL.md` `metadata.version` + `references/process-reference.md` changelog row | Author in the PR | Every change to that skill's shipped files (see [Versioning a skill change](CONTRIBUTING.md#versioning-a-skill-change) for exemptions) |

`pnpm run release-notes` prints `skill: old → new` for every skill whose version changed between two refs. CI runs the `validate` job (validate, then pack and store the tarball) on every push to `master` except Rosie's version-bump commit, and on its tag; Artifactory publish is tag-driven (see `.github/workflows/ci.yml`).

## Skill hygiene

`pnpm validate:skills` runs [`scripts/skill-hygiene.ts`](scripts/skill-hygiene.ts), which fails on what the Workiva/ai-marketplace sync scan flags ([CONTRIBUTING.md — Skill hygiene](CONTRIBUTING.md#skill-hygiene) has the full lists):

- **No hardcoded Workiva, Jira, or Atlassian hostnames** in a skill. Derive a Jira base URL from the `self` URL of an issue the skill already fetched, then `JIRA_BASE_URL`, then print plain keys; never prompt for a URL (`resolveJiraBase` in `tpm-sprint-review-slide/scripts/slides_requests.ts`). Use `jira.example.com` for placeholders.
- **No vendored third-party JavaScript.** Use an MCP the host already has (the Google Slides MCP for decks). A package needed at run time is installed at a pinned version and sha512 into the work folder, as `tpm-highlights-video/scripts/setup.ts` does. `third_party_bundles_allowed` stays empty.
- **No network calls from `skills/*/scripts/`.** Get data through an MCP in the agent, write it to a file, and have the script read the file.

A line that documents one of these rules, or a placeholder the scan cannot tell from a real host, carries `hygiene-ignore: <reason>`; a bare marker is not skipped.

## Rules and what enforces them

Each rule here is paired with what fails when an agent breaks it. "Reviewer only" means nothing fails: a repeat of one of those is fixed with a check, not more prose, and the row changes in the same PR. Drop a row once its mistake can no longer happen.

| Rule | Enforced by |
| --- | --- |
| A skill ships `SKILL.md`, `references/process-reference.md`, and `tests/`; frontmatter, `Triggers:`, and changelog table are well formed | `pnpm validate:skills` (`scripts/validate-skills.ts`, `scripts/skill-test-coverage.ts`) |
| A change to a skill's shipped files bumps `metadata.version`, `metadata.updated`, and the changelog, unless every commit that changed them is Renovate's | `pnpm validate:skills` in PR CI only (`versionBumpErrors`) |
| A feature PR never edits the root `package.json` `version` (Rosie bumps it after merge) | `pnpm validate:skills` in PR CI only (`packageVersionErrors`) |
| A skill never reads another skill's `references/` or `scripts/` at run time | `pnpm validate:skills` (`crossSkillFileErrors`) |
| Shared text and shipped script copies (`SHARED_FILES`) stay identical across skills | the `shared blocks` and `shipped copies` suites in `scripts/skill-packages.test.ts` (`pnpm run test:node`) |
| A skill that writes to Jira, Slack, GitHub, Monday, Confluence, or Drive has a `## Write gate` section | `pnpm validate:skills` for skills listed under `write_gates`; reviewer only for an unlisted one (the validator warns) |
| No hardcoded internal hosts, vendored JavaScript, or network calls in skill scripts | `pnpm validate:skills` (`scripts/skill-hygiene.ts`) |
| Skill text passes SkillEvaluator (score 80, no HIGH finding) | `checks / skill-evaluator` and `scripts/skill-evaluator-gate.ts`; not part of `pnpm run ci` |
| Tables under `skills/**/*.md` and in `AGENTS.md` print compact | `pnpm run format`, `scripts/docs-drift.test.ts` |
| Sample data is synthetic (no person-shaped corporate addresses) | `scripts/sample-data.test.ts` |
| Retired skill and tool names do not linger; README rows and REVIEW.md routing clusters match `skills/` | the `leftover references` suite in `scripts/skill-packages.test.ts`, `scripts/review-guide.test.ts`, `pnpm validate:skills` |
| Every skill with `scripts/` has the shape [Executable skills](#executable-skills) describes | `scripts/docs-drift.test.ts` (`pnpm run test:node`) |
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
