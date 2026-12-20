# Contributing to Workiva TPM Skills

Everything from [Skill structure](#skill-structure) through [Review expectations](#review-expectations) is for skill authors. [Repository tooling](#repository-tooling) at the end covers CI and infrastructure.

## Skill structure

Every user-facing skill ships as a self-contained folder under `skills/`:

```
skills/<skill-name>/
├── SKILL.md                         # Agent-executable instructions (imperative; at most 15,000 characters)
├── references/
│   ├── process-reference.md         # Human-readable companion doc (context, failure modes, changelog)
│   └── ...                          # Optional: supplementary material loaded on demand
├── scripts/                         # Optional: the skill's code
└── tests/                           # Required: the skill's tests
```

Do not merge a skill that is missing either `SKILL.md` or `references/process-reference.md`. The companion doc lives in `references/` because SkillEvaluator rejects any file other than `SKILL.md` in the skill root.

**Exception (CI-only or single-format):** A skill may ship **without** a `references/process-reference.md` only when it is not an end-user TPM workflow. That folder must include an empty marker file **`skills/<skill-name>/.no-process-reference`** so `scripts/validate-skills.ts` can enforce the exception automatically. Do **not** use this for product skills.

Place **supplementary reference material** (definitions, quality standards, prompt templates, lookup tables) under `references/` within the skill folder so marketplace installs work without the full repo. `SKILL.md` links `references/process-reference.md` for the canonical human doc and names every other file under `references/` for on-demand detail.

## Naming conventions

| Item              | Convention                                                                   | Example                           |
| ----------------- | ---------------------------------------------------------------------------- | --------------------------------- |
| Skill folder      | `lowercase-kebab-case/`                                                      | `tpm-raid-log/`                   |
| Skill file        | Always `SKILL.md`                                                            | `SKILL.md`                        |
| Process reference | Always `references/process-reference.md` (the one hyphenated reference name) | `references/process-reference.md` |
| Reference files   | `lowercase_snake_case.md`                                                    | `raid_references.md`              |

## What makes a good SKILL.md candidate

Before authoring, validate that the skill meets the following criteria:

| Dimension                | Question to ask                                             | Low fit                                    | High fit                                      |
| ------------------------ | ----------------------------------------------------------- | ------------------------------------------ | --------------------------------------------- |
| **Repeatability**        | Is this skill exercised the same way across programs?       | One-off or highly contextual               | Performed consistently on every program       |
| **Structured output**    | Does the skill produce a clear deliverable?                 | Outcome is a conversation or decision      | Outcome is a document, log, plan, or report   |
| **Knowledge-intensity**  | Does doing this well require broad best-practice knowledge? | Mostly mechanical execution                | Requires pattern recognition and expertise    |
| **Context-independence** | Can Claude be useful with only the inputs the TPM provides? | Requires deep org history or relationships | Can operate on program-supplied context alone |

## Adding a skill

This is the one checklist for a new skill. Check the idea against [What makes a good SKILL.md candidate](#what-makes-a-good-skillmd-candidate) first; if you are not building it yourself, open a [skill request](.github/ISSUE_TEMPLATE/skill_request.yml) instead.

1. **Scaffold.** From the repo root, run `pnpm run new:skill -- <name>` with a `lowercase-kebab-case` name of up to 64 characters (product skills use the `tpm-` prefix); it refuses a name that already exists. It copies [`templates/skill/`](templates/skill/) to `skills/<name>/` with the name and today's date filled in (`version: 1.0.0`, a `Triggers:` and `Not for:` stub, and an `Initial release.` changelog row), adds `skills/<name>` to [`marketplace.yaml`](marketplace.yaml), and adds a README Skills-table row with `TODO` text. Every `TODO` it leaves must be replaced before the PR.
2. **Process reference first.** Write `references/process-reference.md`: full human context, definitions, schemas, prompt templates, failure modes, related skills. This is the source of truth for the skill's content. See [process-reference.md requirements](#process-referencemd-requirements).
3. **Agent skill second.** Write `SKILL.md`: imperative instructions for the agent and complete frontmatter, including a `description` whose `Triggers:` list no other skill uses. See [SKILL.md requirements](#skillmd-requirements) and [Skill discovery at scale](#skill-discovery-at-scale).
4. **Reference files third (when needed).** Move heavy content out of `SKILL.md` into `references/*.md`: full schemas, detailed criteria tables, tooling field mappings, extended examples. Multi-agent persona prompts also go here; they are reference material loaded by the skill, not native Claude Code or Cursor subagent definitions.
5. **Cross-link.** `references/process-reference.md` links `../SKILL.md`. `SKILL.md` links `references/process-reference.md` and names every other file under `references/`. `SKILL.md` is the only hub: a reference file links only to `../SKILL.md`, and names a sibling reference or `process-reference.md` in a code span (`pnpm validate:skills` fails on any other `.md` link in `references/`).
6. **Tests, and code (when needed).** Every skill ships tests in `skills/<name>/tests/`; `pnpm validate:skills` fails without them. The scaffold's [`templates/skill/tests/skill.test.ts`](templates/skill/tests/skill.test.ts) calls `registerPackageSmoke` from the shared harness [`scripts/skill-smoke.ts`](scripts/skill-smoke.ts); extend it with contract tests for what this skill defines (its tables, formulas, templates, and the rules `SKILL.md`, `process-reference.md`, and `references/` must agree on). A test that passes with the doc reverted is not a test. Tests import `scripts/skill-smoke.ts`, `scripts/test-json.ts` (`parseJson`, `readJson`) and `scripts/assert-defined.ts` (`defined()`) from `../../../scripts/`, never a copy. Executable logic goes in `skills/<name>/scripts/`: start each script with `pnpm run new:skill-script -- <name> <script>`, which writes it with a starter `*.test.ts` that imports it (plus, for a skill's first script, `scripts/package.json`, `scripts/tsconfig.json` and the root `tsconfig.json` entry). Every script needs a `*.test.ts` that imports it or runs it by name; a comment, title or assertion that only mentions it does not count. A Slides skill's `tests/payload_snapshot.test.ts` is an approval test of its full payload: after an intended change, run `node --test --test-update-snapshots skills/<name>/tests/payload_snapshot.test.ts` and say in the PR why it changed. No vendored bundle, hardcoded hostname, or network call from a script; see [Skill hygiene](#skill-hygiene).
7. **Finish the README row.** Replace the scaffold's placeholder "What it does" and "Try saying..." text. The row must keep the literal path `skills/<name>/SKILL.md`; the validator checks this on PRs that add a skill.
8. **Changelog.** Keep the scaffold's single `1.0.0` row, dated the same as `updated` (see [Changelog format](#changelog-format)).
9. **Related skills.** Link related skills both ways under `## Related skills` (the related-skills test in `scripts/skill-packages.test.ts` checks in-repo links).
10. **Validate.** Run `pnpm run format` and `pnpm validate:skills`, then `pnpm run ci` before opening the PR.

`marketplace.yaml` entries ship the skill in the release tarball, and `pnpm validate:skills` fails until the skill is listed (CI-only skills marked with `.no-process-reference` are exempt). A plugin may declare an optional `logo:` path that ships in the tarball. The `files` list in [`package.json`](package.json) keeps `skills/*/tests/` and `evals/` out of the tarball, and [`scripts/pack-tarball.test.ts`](scripts/pack-tarball.test.ts) fails when a packed tarball holds either. Eval content lives only in a lowercase `evals/` directory (never `Evals/`, a root-level `evals.json`, or a `*.eval.*` file), because the `files` negations are case-sensitive and directory-only.

### Content split between SKILL.md and references/

| Belongs in `SKILL.md`                                     | Belongs in `references/`                                |
| --------------------------------------------------------- | ------------------------------------------------------- |
| YAML frontmatter                                          | Full field-level schema with acceptable values          |
| Task detection logic                                      | Detailed criteria tables (RAG, priority matrices, etc.) |
| Key definitions (concise)                                 | Tooling field mappings (JIRA, Monday.com, etc.)         |
| Summary-level criteria                                    | Distribution matrices and operationalizing guidance     |
| Task instructions (imperative)                            | Extended examples and sample outputs                    |
| Quality rules                                             | Checklists                                              |
| Prerequisites, Troubleshooting, Limitations (short lists) | Full failure-mode tables and recovery detail            |
| Reference pointer (`> references/FILE.md`)                |                                                         |

`SKILL.md` carries only the short recovery step for each failure under `## Troubleshooting`; the full failure-mode analysis goes in `process-reference.md`.

State each behavior rule once, in `SKILL.md`: what the skill writes or posts and when, its approval steps, and its quality rules. `process-reference.md` links to those sections instead of restating them, so the two files cannot disagree about what the agent may do. Apply this to existing skills when you next edit them.

## SKILL.md requirements

- YAML frontmatter with:
  - **Required:** `name` (matching folder), `description` (see below), and a `metadata:` mapping holding `version` (semver X.Y.Z), `updated` (`YYYY-MM-DD`), `author` (`TPM Skills Repository <tech-pmo@workiva.com>` for product skills; the `Name <email>` form is the one the skill evaluator accepts as a contact address, and the validator requires that address), and `tags` (YAML list of discovery keywords). Quote `version` and `updated` (`version: "1.2.3"`) so YAML keeps them strings. The spec allows extra fields only under `metadata`, so the validator rejects a top-level `author`, `tags`, `version` or `updated` (SkillEvaluator scores `author` and `tags` there, and flags the others as outside the spec). `pnpm run bump:skill` writes `metadata.version` and `metadata.updated`.
  - The validator parses frontmatter as real YAML, so quoting or indentation mistakes fail the check rather than being read loosely.
  - **CI-only exception:** a skill with the `.no-process-reference` marker may omit `updated` and `metadata` and use `allowed-tools` instead
- A `description` of 50 to 150 characters (the SkillEvaluator's recommended range; Cursor's own limit is 1024), with no `<` or `>` characters. By convention it is a `>-` folded scalar; the validator does not check the scalar style. Start with the trigger phrases, because some harnesses show only the first ~60 characters of a description in their skill list; the validator fails a description that does not start with `Triggers:` or whose first quoted phrase ends after character 60. Then one short third-person sentence on what the skill does ("Builds a checklist", not "Build a checklist"; hosts inject the description into the system prompt), then a `Not for:` sentence. The validator fails a description shorter than 50 or longer than 150 characters (`description_min_chars` and `description_max_chars` in `scripts/validate_skills.config.json`; do not raise the cap to make a description fit), because the SkillEvaluator flags a description over 200 characters as very long and a broad one with no `not for` or `do not use` phrase as missing negative triggers. Put the longer trigger list, scope detail and hand-offs in `## Purpose` and `## Task detection`:
  - `Triggers: "phrase one", "phrase two", "/tpm-skill-name".`: required for every installable skill, and the first thing in the description: the `Triggers:` label, a comma-separated list of double-quoted phrases, ending with a period.
  - A sentence on what the skill does (required after the list).
  - `Not for: <case> (tpm-other-skill).`: a short sentence at the end, plain text, naming the nearest sibling case. The validator treats it as optional, but SkillEvaluator's negative-trigger check looks for `not for`, `do not use`, `instead use`, `except when` or `not when`, so write it for every skill.

  ```yaml
  description: >-
    Triggers: "launch readiness checklist", "/tpm-launch-checklist".
    Builds a launch-readiness checklist.
    Not for: milestone and RACI planning (tpm-program-plan).
  ```

- Instructions written imperatively for the AI to execute, not explanatory prose for a human
- At most 15,000 characters (`skill_md_max_chars` in [`scripts/validate_skills.config.json`](scripts/validate_skills.config.json); the skill evaluator flags a skill over about 5,000 tokens and OpenClaw reads about 16,000 characters). Move schemas, criteria tables, long-form steps, and long examples to `references/` so the agent layer stays scannable
- The sections `## Purpose`, `## Task detection`, `## Prerequisites`, `## Instructions` (a numbered or bulleted list), `## Examples`, `## Quality rules`, `## Troubleshooting` and `## Limitations`, in the order of `templates/skill/SKILL.md`. Put each fact under the one heading that owns it: inputs and access under Prerequisites, failure recovery under Troubleshooting, what the skill never does under Limitations
- An `## Examples` section with two or three short examples (a typical request and its result, and a hand-off or edge case), built from synthetic data
- Every prompt template in the process reference has been tested with realistic input
- Quality standards are testable pass/fail, not aspirational
- A skill that writes to Jira, Slack, GitHub, Monday, Confluence, or Google Drive is listed in `write_gates` in [`scripts/validate_skills.config.json`](scripts/validate_skills.config.json) and has a `## Write gate` section that names each of those systems and the dry run, confirmation, or pre-authorized mode it waits for. `pnpm validate:skills` fails when a listed skill lacks the section, and warns when an unlisted skill has a step that looks like a post or create in `SKILL.md`, `process-reference.md`, or a `references/` Markdown file
- Failure modes are skill-specific, not generic
- Related skills are linked bidirectionally (the related-skills test in `scripts/skill-packages.test.ts` checks in-repo links; any in-repo or external skill may be named)

### Skill discovery at scale

With many skills installed, overlapping `description` triggers cause the wrong skill to auto-invoke. Write descriptions that are **distinct**:

- Every installable skill starts its `description` with `Triggers: "phrase one", "phrase two".`: double-quoted, comma-separated, ending with a period.
- A phrase may appear in only one skill. The validator compares phrases case-insensitively across the library and fails on duplicates.
- Make triggers skill-specific multi-word phrases. Avoid bare generic ones such as "consensus", "kickoff", "peer review", or "executive summary" that several skills could claim.
- Where a sibling skill handles a nearby request, add one short `Not for: <case> (tpm-other-skill).` sentence after the triggers, and list the full set of nearby cases under `## Task detection`.
- List primary triggers in `tags` and reserve the `description` for invocation logic, not a copy of the README blurb.

## process-reference.md requirements

- Write for a human TPM who needs context, examples, and copy-pasteable guidance; keep executable agent instructions in `SKILL.md`.
- Include the sections relevant to the workflow: purpose, when to use it, definitions or schema, testable quality standards, AI usage guidance, failure modes, related skills, and changelog.
- Keep a `**Version:**` line that matches `SKILL.md` frontmatter.
- Link to `../SKILL.md`. It is a reference file like any other, so it links no other `.md` file: name sibling references and sibling skills in code spans.
- Treat it as the human-oriented source of truth; avoid duplicating detailed tables across both files.

### Changelog format

Each skill has exactly one changelog: a `## Changelog` section in `references/process-reference.md` holding a pipe table. Do not keep a second changelog in `references/`.

```markdown
| Version | Date       | Author                | Changes                                         |
| ------- | ---------- | --------------------- | ----------------------------------------------- |
| 1.4.1   | 2026-09-29 | TPM Skills Repository | Clarified which Jira link type marks a parent. |
| 1.4.0   | 2026-08-12 | TPM Skills Repository | Added a CSV export for multi-project runs.      |
```

- The header is exactly `| Version | Date | Author | Changes |`. Bullet lists are not accepted.
- Rows are sorted newest version first (descending semver); add each new version at the top.
- `Date` is `YYYY-MM-DD`. The row for the current version has the same date as `metadata.updated`.
- `Author` is never blank. New rows use `TPM Skills Repository`.
- `Changes` says what changed for someone using the skill, not "catalog changelog for version X".

## references/ requirements

- Create `references/` only when the skill needs detailed material that would make `SKILL.md` hard to scan.
- Use `lowercase_snake_case.md` for Markdown filenames.
- Keep persona prompt sets here; they are supporting content, not native IDE subagent definitions.
- Name every reference file in `SKILL.md`, ideally as a link; do not leave orphan files. `SKILL.md` is the only hub.
- A reference file links only to `../SKILL.md`. Name a sibling reference or `process-reference.md` (a reference file too) in a code span (`` `other_file.md#section` ``) and say when to load it from `SKILL.md`. The evaluator flags a chain of reference links as deeply nested references.

## Quality standards

A skill package meets the bar when:

- **All files exist and are cross-linked.** `SKILL.md` references `process-reference.md` and names every supporting reference. `process-reference.md` references `SKILL.md`. Reference files link only to `../SKILL.md`.
- **Content split is clean.** No full schemas, detailed criteria tables, or failure modes in SKILL.md. No task detection logic or imperative instructions in the reference file.
- **Agent SKILL.md stays scannable.** Heavy detail lives in `references/`; the agent layer holds imperative steps and pointers.
- **YAML frontmatter is complete.** Required keys are filled in (`name`, `description`, `metadata.author`, `metadata.tags`, `metadata.version`, `metadata.updated`). The description is concise and specific enough to trigger contextual invocation (50 to 150 characters, enforced by the validator).
- **Agent skill instructions are imperative.** Written for Claude to execute, not explanatory prose written for a human to read.
- **Quality standards are testable, not aspirational.** Each standard is a binary pass/fail a reviewer can apply.
- **Failure modes are skill-specific.** If a failure mode could apply to any skill, it is not specific enough.
- **The skill covers one capability.** If the agent SKILL.md has 7+ tasks covering distinct workflows, split into two skill packages.
- **Related skills are linked bidirectionally.** If skill A lists skill B, skill B lists skill A. The related-skills test in `scripts/skill-packages.test.ts` checks in-repo links.
- **Version numbers are consistent** across SKILL.md frontmatter, the `**Version:**` line in `process-reference.md`, and the top changelog row, whose date matches `updated`.

## Proposing a change

1. For net-new skills or large rewrites, open a [skill request](.github/ISSUE_TEMPLATE/skill_request.yml) issue or discuss with PMO owners first. Report a broken skill with the [bug report](.github/ISSUE_TEMPLATE/bug_report.yml) form.
2. Branch from the default branch (or from an open feature branch when stacking related PRs: note the merge order in the PR description).
3. For a new skill, follow [Adding a skill](#adding-a-skill). For a change to an existing skill, follow [Versioning a skill change](#versioning-a-skill-change). To remove a skill, follow the "Remove a skill" row in [AGENTS.md — Change map](AGENTS.md#change-map).
4. Open a PR using the [pull request template](.github/pull_request_template.md). Summarize what TPM workflow the change supports and any tooling assumptions (e.g. JIRA, Monday.com).
5. Optionally, add screenshots to the PR description: example output, rendered artifacts, and anything visual a skill produces, plus before/after screenshots for anything touching UI. This is suggested, not required, and makes human review easier. Crop or redact anything sensitive: use synthetic data, never real customer data, secrets, or internal URLs.

### Versioning a skill change

Every PR that changes files in an existing skill folder bumps that skill's version. Changes only under `skills/<name>/tests/`, a lowercase `evals/` directory, a skill-root `skills/<name>/package.json`, or `skills/<name>/scripts/tsconfig.json` (both left out of the tarball) do not need a bump. The match is case-sensitive, like the packer's, so a change under `Evals/` still needs one.

- **Patch** (`x.y.Z`) for wording or cleanup; **minor** (`x.Y.0`) for behavior changes.
- Set `metadata.version` and `metadata.updated` in the frontmatter, update the `**Version:**` line in `references/process-reference.md`, and add a changelog row at the top of the table (see [Changelog format](#changelog-format)). `pnpm run bump:skill -- <name> <patch|minor> "<what changed for the user>"` makes every one of those edits and formats the files.

On pull-request CI, `pnpm validate:skills` diffs the PR against its merge base and fails for each changed skill whose `metadata.version` did not go up, whose `metadata.updated` moved backwards, or whose `metadata.updated` did not change and is not the UTC date of any commit in the PR (so a second bump on the same day passes). Dates are UTC on both sides: `bump:skill` writes `updated` as the UTC day. A base commit from before the fields moved under `metadata:` is read from its top-level `version` and `updated`. New, deleted, and CI-only skills are skipped. For a typo-only edit that shouldn't ship a new version, add a `Skill-Version-Skip: <skill>` trailer (one line per skill) to any commit message in the PR. A skill whose shipped changes all come from Renovate commits (a dependency pin, an INTEGRITY refresh, or an Oxfmt reformat) is exempt, so Renovate adds no changelog rows; a person who edits the same skill in that PR bumps it as usual.

### Releases

**Marketplace release version:** do not edit `version` in root [`package.json`](package.json) in a feature PR. Rosie (`rmconsole-readonly-wk`) bumps it on `master` after every merge and tags that release. `pnpm validate:skills` fails a PR that does. See [AGENTS.md — Releases](AGENTS.md#releases-packagejson-version).

To see which skills a release changed, run `pnpm run release-notes [-- <from> [<to>]]`. `<to>` defaults to `HEAD` and `<from>` to the newest tag before `<to>`. It prints one line per installable skill whose `version` changed (`tpm-x: 1.0.0 → 1.1.0`), plus skills added or removed, or `- none`.

## Review expectations

[REVIEW.md](REVIEW.md) is the review guide for people and agents: what matters most, the checklist, the routing clusters, what not to flag, and how to report findings.

Reviewers should confirm task detection is clear, triggers are specific enough for auto-invocation, quality rules are enforceable, and `references/` paths match actual files.

Before opening a PR, install pnpm at the `devEngines.packageManager` version in `package.json` (Node no longer bundles Corepack; a pnpm already installed switches to that version itself), then run from the repository root:

```bash
pnpm install
pnpm run ci
```

Or run the individual steps:

```bash
pnpm run format
pnpm run lint
pnpm test
pnpm validate:skills
```

CI runs the same checks. `pnpm validate:skills` (`scripts/validate-skills.ts --strict-duplicate-triggers` plus `scripts/validate-marketplace.ts`; run `pnpm install` first, since both parse YAML with the `yaml` package) enforces the rules in [SKILL.md requirements](#skillmd-requirements), [Skill discovery at scale](#skill-discovery-at-scale), [process-reference.md requirements](#process-referencemd-requirements), [Changelog format](#changelog-format), [references/ requirements](#references-requirements), [Skill hygiene](#skill-hygiene) and [Evaluator rules the validator keeps](#evaluator-rules-the-validator-keeps), plus the tests rule in [Adding a skill](#adding-a-skill) (`scripts/skill-test-coverage.ts`). On pull requests (`PR_BASE_SHA` and `PR_HEAD_SHA` set) it also requires a README row for every new skill and a [version bump](#versioning-a-skill-change) for every changed one.

The marketplace check also fails on a `../` link or backticked `../` path in shipped Markdown that resolves to something the package leaves out, such as `tests/fixtures/`: the Workiva AI Marketplace's nightly sync stops every source's update on one. Name an unshipped file in plain text instead (`the skill's tests/fixtures/ folder`). `DANGLING_LINKS` in that script (empty today) must match `danglingLinks` for tpm in Workiva/ai-marketplace `scripts/skill-sources.ts`.

What `pnpm run ci` runs, the commit hook, and Cursor Bugbot are covered in [CI and review bots](#ci-and-review-bots).

## Repository tooling

None of this is needed to write or edit a skill. It covers the PR ticket job, CI internals, the GitHub Actions helper scripts, the package manager, npm packages a skill installs at build, and the Cloud Agent environment.

### Jira ticket for each PR

When a pull request is opened without a Jira key in the title, the **`ticket`** job in [`.github/workflows/jira.yml`](.github/workflows/jira.yml) creates a TPMO Task, moves it to **In Progress** in the active sprint on TPMO board 25565 with the `tpm-skills` component, and prepends its key to the title once the PR is ready for review. RMConsole / Rosie reads the key from the title for merge requirements. A title that already has a key is left alone, and later pushes never move a ticket between sprints. The job lives outside `ci.yml` so CI's `cancel-in-progress` cannot abort it mid-script.

### CI and review bots

`pnpm run ci` runs `pnpm install --frozen-lockfile`, then `node scripts/ci-format.ts` (Oxfmt, failing on any diff it leaves), then `pnpm run ci:verify`: `lint` (Oxlint), `depcheck` (Knip), `typecheck` (`tsc -b` over every project in `tsconfig.json`), `pnpm test`, and `pnpm validate:skills`. `pnpm test` runs `test:node` (every `scripts/*.test.ts`, `automations/*.test.ts`, `automations/*/tests/*.test.ts`, and `.github/scripts/*.test.ts`) and `test:skills` (every `skills/*/tests/*.test.ts`). Both find their files by glob, so a new test file runs everywhere with no list to update. CI runs those same scripts, plus jobs `pnpm run ci` does not: zizmor (`checks / workflow-lint`), the real `.cursor/setup.sh` (`checks / cloud-agent`; see [Cursor Cloud Agent environment](#cursor-cloud-agent-environment)), [SkillEvaluator](#skillevaluator-check), and the marketplace pair below. [`.github/workflows/README.md`](.github/workflows/README.md) lists every job, when it is skipped, and how it reports to Skynet.

`checks / marketplace-sync-install` and `checks / marketplace-sync` pack this repo the way a release does, install the tarball in a checkout of Workiva/ai-marketplace `master`, and run that repo's `sync:skills` and `validate:marketplace`, the steps of its nightly sync. Their `master` is not pinned, so the install job holds the credentials and installs with lifecycle scripts off after [`scripts/check-marketplace-pnpm-config.sh`](scripts/check-marketplace-pnpm-config.sh) checks their pnpm config fail-closed (its header lists what it accepts and the one accepted risk), and the run job has no credentials. An error that names `plugins/tpm-skills/` or `tpm-skills danglingLinks` is ours. Anything else is a break on ai-marketplace's `master`, so raise it with ai-enablement.

After `pnpm install`, Husky runs Oxfmt on staged `*.js`, `*.mjs`, `*.ts`, `*.md`, `*.yml`, and `*.yaml` at commit time (the glob is `OXFMT_GLOB` in [`scripts/oxfmt-glob.ts`](scripts/oxfmt-glob.ts)) (see [Husky + lint-staged](https://radar.frontend.workiva.dev/tools/husky_lint_staged/)). CI runs `pnpm format` and fails on any resulting diff: run `pnpm run format` and commit what it changes. Hooks are optional if you skip `prepare` or use `--no-verify`. `pnpm test` is the local umbrella for the two suites CI runs in `checks / skills`.

### SkillEvaluator check

`checks / skill-evaluator` runs [NVIDIA SkillEvaluator](https://github.com/NVIDIA/SkillEvaluator) Tier 1 with `--no-llm` (schema, version, SkillSpector security scan, PII, license, Gitleaks on code, Semgrep on `scripts/`, unicode, quality score, Python-only script lint, harness portability) on every skill through `scripts/skill-evaluator-gate.ts`. On a PR, `checks / changes` narrows the scan to the skills the PR touches (`--only`), and a change to the gate, `scripts/json-file.ts`, its policy, `scripts/install-skill-evaluator.sh`, `package.json` (it pins the Node the scan runs on) or `ci.yml` scans them all; pushes to `master` and tags scan them all. A skill fails when any of these holds:

- **Quality score under 80** (`--min-score 80`; the SkillEvaluator default is 70). The score is on the `QUALITY` result in each report and in the Score column of the job summary.
- **Any HIGH or CRITICAL finding**, including the four SkillSpector rules that `scripts/skill_evaluator_policy.yaml` promotes from medium to high with `severity_overrides`: `RP1` (npx with no pinned version), `PE2` (sudo or root), `EA1` (unrestricted tool access) and `RA2` (session persistence).
- **An INCOMPLETE scan.**

Other medium and low findings stay visible in the job summary, the uploaded `skill-evaluator-reports` artifact, and Skynet, but do not fail the job. `scripts/install-skill-evaluator.sh` holds every pin (SkillEvaluator's release tag and commit, SkillSpector's wheel SHA-256, Gitleaks' checksums SHA-256, and the Semgrep version) and says how each is checked; Renovate moves each hash with its version after the 7-day hold. SkillEvaluator is not a repo dependency: the script installs it under `$RUNNER_TEMP`.

To reproduce locally on Linux or macOS (x86_64 or arm64), run `export TOOLS_DIR=$HOME/.cache/skill-evaluator` and `bash scripts/install-skill-evaluator.sh`, then `export PATH="$TOOLS_DIR/bin:$PATH" SKILLEVALUATOR_SKILLSPECTOR_PATH="$TOOLS_DIR/skillspector-venv/bin/skillspector" SKILLEVALUATOR_BANDIT_PATH="$TOOLS_DIR/skillevaluator-venv/bin/bandit"` and run `node scripts/skill-evaluator-gate.ts` (about a minute for every skill). Reports land in `skill-evaluator-reports/<skill>/{checks,security}/`. `install-skill-evaluator.sh` always installs from pypi.org without credentials: it ignores any private uv or pip index (`UV_DEFAULT_INDEX`, `PIP_INDEX_URL`, a uv config file) set in your shell. Run it before you push any change under `skills/`; `pnpm run ci` does not.

The `security` pass scans a staged copy of each skill without `scripts/`, `tests/` and binary files. SkillSpector's bounded static parser cannot finish JavaScript template literals in code, and SkillEvaluator treats any unfinished scan as INCOMPLETE with no waiver. Code is covered by the `checks` pass (Gitleaks, PII, and Semgrep's JavaScript and TypeScript rules in Code Risk Analysis) and by the repo's own tests and hygiene gate. Semgrep has no Intel macOS wheel and needs at least the glibc its manylinux wheel names, so on those machines `install-skill-evaluator.sh` skips it and Code Risk Analysis runs without it. CI sets `SKILLEVALUATOR_REQUIRE_SEMGREP=1`, so a missing Semgrep there fails the install and makes the scan INCOMPLETE instead of skipping it. Do not add a baseline or waiver file to silence a finding; reword the skill, or raise a gap in the scanner upstream. The policy overlay is the one policy file: it only raises severities, and a change to it needs a reviewer.

Conventions that keep a skill at 80 or above and clear of the promoted rules:

- **Frontmatter:** `author` and `tags` under `metadata:` (the scorer deducts for them missing there). Keep `version` and `updated` under `metadata:` too, never at the top level (the validator rejects a top-level copy, and the spec flags it). Describe the skill in the third person and avoid "my", "your", "general", "various" and "things" in the `description`; each costs 15 points.
- **Body:** an `## Instructions` heading holds the procedure (rename `## Steps`, or add a one-line `## Instructions` intro above the first `## Task N` or `## Step N` section). A skill with `scripts/` lists every script in an `## Available Scripts` table (`| Script | Purpose |`), and every skill has the `## Purpose`, `## Prerequisites`, `## Troubleshooting`, `## Limitations` and `## Examples` sections the evaluator expects (the validator checks all of them). Keep the `## Instructions` procedure a list: the scorer reads only the text up to the next `##` heading, so a bare sentence there scores as prose.
- **Guardrail wording.** The scanner matches phrases, not intent. Say the same thing without these:

| Do not write                                                                   | Write instead                                                                                             |
| ------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------- |
| "Do not open it without asking", "without confirmation"                        | "Open it only after the user says yes", "Ask the user to confirm before opening it"                       |
| "Do not call any tool that changes X"                                          | "Never call a tool that changes X"                                                                        |
| `npx -y pkg@<pin>` or any `npx <package>` with no `@1.2.3`                     | Name the pinned version in words ("HyperFrames at the pinned version"), or write the real `@1.2.3` suffix |
| "sudo", "run as root"                                                          | "Hand any command that needs administrator rights to the user"                                            |
| `~/.something` or `/tmp/.something` in a line that follows "create" or "write" | "the `.something` folder in the home directory"                                                           |

- **Changelog and process-reference text is scanned too.** A changelog row that says "npx rules" or "sudo" trips the same rules as an instruction would.
- **Table padding:** every `skills/**/*.md` table prints compact, with no column-alignment padding, because padded cells read as whitespace-padding (`P9`, `MP2`) findings. `.oxfmtrc.jsonc` sets `proseWrap: never` and `printWidth: 1` for `skills/**/*.md`, which makes Oxfmt print every table compact (it pads only when `proseWrap` is not `never` or the table fits the width). Run `pnpm run format` after editing a table. `checks / format` fails on a padded table, and [`scripts/docs-drift.test.ts`](scripts/docs-drift.test.ts) (part of `pnpm run test:node`) fails too, so the formatter and the check cannot disagree. The same setting leaves prose unwrapped: write a paragraph on one line.

Fixes that came up when the check was introduced:

- **INCOMPLETE with `static_parse_limit` on a Markdown file.** SkillSpector reads prose as shell. A blockquote line that holds a backtick span (`> [`references/x.md`](references/x.md)`) beside a `<placeholder>` or an unpaired quote can leave an expansion unresolved. Write the pointer as a plain line or a list item. Very wide Markdown tables do the same; `.oxfmtrc.jsonc` sets `proseWrap: never` and `printWidth: 1` for `skills/**/*.md`, which makes Oxfmt print every table compact, so a long changelog row does not pad every cell.
- **High finding for wording a guardrail.** The scanner matches phrases such as "no warning", "post the message to", "do not ask the user", "npx <package>" or "sudo" and cannot tell a guardrail from an instruction. Rewrite the sentence so it says the same thing without the phrase (see the table above).
- **Zero-width joiner emoji (YARA `YR4`)** in a table; use a single-codepoint emoji.
- **Gitleaks hit on a Google Drive file ID** that sits near a word such as "access" or "key"; move the keyword out of the line.
- **PII `personal_paths`**: use `/path/to/...` in examples, not a home directory.

**Cursor Bugbot** also reviews every PR diff and leaves inline comments with suggested fixes. Its main job here is catching sensitive data (tokens, request bodies, emails) on its way into a log, an Actions annotation, or a skill's chat and Slack output. Its rules live in [`.cursor/BUGBOT.md`](.cursor/BUGBOT.md); `.cursor/rules/*.mdc` files do not apply to it. [`scripts/bugbot.test.ts`](scripts/bugbot.test.ts) fails when a workflow uses a GitHub secret BUGBOT.md does not list, when BUGBOT.md loses its "Do not flag" table or drops the logging or workflow-secret rules, or when it passes Bugbot's 30,000-character limit.

| To                     | Do                                                                                               |
| ---------------------- | ------------------------------------------------------------------------------------------------ |
| Re-run a review        | Comment `cursor review` or `bugbot run`; add `verbose=true` for the rules table and a request id |
| Teach it a rule        | Comment `@cursor remember <fact>`, and add lasting repo facts to `.cursor/BUGBOT.md` too         |
| Review before you push | `/review-bugbot` or `/review` in Cursor 3.7+, Agents, or the CLI                                 |

Dependency updates (GitHub Actions, pnpm, Node, npm packages, the `setup.ts` pins, the HyperFrames, zizmor and SkillEvaluator toolchain pins, and the Cloud Agent `wk` pin) are handled by [Renovate](https://radar.frontend.workiva.dev/tools/renovate/), not Dependabot. There is no Dependabot config.

### Dependency cooldown

Every dependency source waits 7 days after a release before this repo takes it, longer than the 4 days Workiva's gha-renovate preset and `@workiva/pnpm-plugin-config` default to ([Security's guidance](https://wiki.atl.workiva.net/spaces/SECURITY/pages/518530784/Dependency+Cooldown+Configuration+Guidance) asks for at least 3):

- **Renovate:** `minimumReleaseAge: "7 days"` at the top of [`renovate.json`](renovate.json), repeated in `packageRules` for npm (the `@workiva/*` packages and pnpm included), Node, PyPI, the GitHub-hosted pins in `scripts/install-skill-evaluator.sh`, and `astral-sh/uv`, so the preset's exemptions do not shorten it. `Workiva/` actions keep the preset's exemption. Lock file maintenance has no release timestamp, so pnpm enforces the age there.
- **pnpm:** `minimumReleaseAge = 10080` (minutes) in [`.pnpmfile.mjs`](.pnpmfile.mjs). The plugin sets 5760 with `Object.assign`, so `pnpm-workspace.yaml` cannot raise it; the repo hook runs after the plugin's, so it wins. Editing the hook changes `pnpmfileChecksum` in `pnpm-lock.yaml`: run `pnpm run renovate:lockfile` and commit the lock.

If `pnpm install --frozen-lockfile` fails with `ERR_PNPM_MINIMUM_RELEASE_AGE_VIOLATION`, the lock holds a version younger than 7 days: run `pnpm update <name>` (it picks the newest release that is old enough), then `pnpm install --no-frozen-lockfile`. `scripts/renovate-config.test.ts` fails if Renovate or pnpm drifts from 7 days, and `scripts/workflows.test.ts` checks `PYPI_MIN_AGE_DAYS` in the SkillEvaluator installer.

### GitHub Actions helper scripts

The Jira PR-ticket script, [`.github/scripts/create-jira-pr-ticket.ts`](.github/scripts/create-jira-pr-ticket.ts), is TypeScript that Node runs with type stripping. It imports only Node built-ins (global `fetch`), so [`jira.yml`](.github/workflows/jira.yml) runs it after `Workiva/gha-ts/setup-node` with no install step. It is shared with tpm-utility-apps' copy of the same file: keep the repository block at the top of the module for what differs between the two repos, so a fix can be copied across. Its tests, [`create-jira-pr-ticket.test.ts`](.github/scripts/create-jira-pr-ticket.test.ts), run in `pnpm run test:node` and pass a stub `fetch` through `withFetch` (with [`test-support.ts`](.github/scripts/test-support.ts)), so nothing reaches GitHub or Jira.
Run by hand, it changes real data: it assigns the pull request, creates or updates its TPMO ticket, and edits the title. To run it against a test pull request, export the variables listed in [`.github/scripts/.env.example`](.github/scripts/.env.example), then:

```bash
node .github/scripts/create-jira-pr-ticket.ts
```

### Package manager

This repo installs with pnpm. The reason is the `configDependencies` entry in `pnpm-workspace.yaml`, which pins `@workiva/pnpm-plugin-config`, the package that routes installs through Workiva's registry per ADR 21. npm cannot read that key, so `npm ci` here would silently skip the policy and leave behind a `package-lock.json` this repo no longer keeps. A `package-lock.json` in a diff means someone used npm by mistake. CI's `test ! -f package-lock.json` additional check fails if that file is present.

- Installing needs Workiva npm credentials (`~/.wk/config/npm.toml`). CI gets them from `gha-ts/setup-node`.
- Keep `pnpm-workspace.yaml` to `configDependencies` and `fetchRetries: 5` (Artifactory can return HTTP 504 for a tarball for minutes, which outlasts pnpm's default of 2 retries; the plugin does not set it). The plugin owns `allowBuilds` and `overrides`, and warns when a repo restates `allowBuilds`. It also assigns `minimumReleaseAge` (4 days), which the repo's [`.pnpmfile.mjs`](.pnpmfile.mjs) raises to 7 days ([Dependency cooldown](#dependency-cooldown)).
- **pnpm** and **Node** toolchain versions (`devEngines` and `engines.node`) are updated by Renovate (see the JSONata managers in [`renovate.json`](renovate.json)). Keep `engines.node` equal to `devEngines.runtime.version` (`scripts/renovate-config.test.ts` enforces this). Renovate moves both fields in one PR (validated for pnpm in [#161](https://github.com/Workiva/tpm-skills/pull/161) and for Node in [#302](https://github.com/Workiva/tpm-skills/pull/302)).
- **`@workiva/pnpm-plugin-config`** in [`pnpm-workspace.yaml`](pnpm-workspace.yaml) is updated by Renovate through the extended `github>Workiva/gha-renovate` preset (see [gha-renovate ADR 18](https://github.com/Workiva/gha-renovate/blob/master/adrs/18.config-dependencies.md)).
- See [pnpm on Radar](https://radar.frontend.workiva.dev/tools/pnpm/) and [Workiva/reference_mfe_ts](https://github.com/Workiva/reference_mfe_ts) for the wider setup.
- Toolchain pins: `devEngines` in `package.json` is the one place Node and pnpm versions live ([devEngines on Radar](https://radar.frontend.workiva.dev/patterns/package-json-devEngines/)); there is no `.nvmrc` and no top-level `packageManager`. `devEngines.packageManager` sets `onFail: "download"`, so a different local pnpm switches to the pinned one. `devEngines.runtime` sets `onFail: "warn"`, because `"download"` would lock a pnpm-managed Node into `pnpm-lock.yaml` and `"error"` would fail Renovate's post-upgrade tasks, which run on Node 24. `engines.node` stays, because the package declares the Node it runs on. Keep `version` the last key of each `devEngines` object: Rosie's post-merge bump rewrites every `"version": "...",` line (`scripts/renovate-config.test.ts` checks this).
- There is no `pnpm --filter` here: this is a single package, not a workspace.

### Skill hygiene

The Workiva/ai-marketplace sync scan flags a short list of things in a skill folder. `pnpm validate:skills` runs [`scripts/skill-hygiene.ts`](scripts/skill-hygiene.ts) on every skill and fails, naming the file, the line, and the fix, when a skill has:

- **A hardcoded internal hostname**: `*.workiva.net`, `*.atlassian.net`, or an `https://…workiva.com` URL, in any text file (scripts, references, fixtures, tests). Skills never need one. For Jira links, take the base from the `self` URL of an issue the skill already fetched (`https://<host>/rest/api/2/issue/123` gives `https://<host>`, then `<base>/browse/<KEY>`), then a `JIRA_BASE_URL` environment variable, then plain issue keys with no link. Do not add a prompt or a required input for it; `resolveJiraBase` in `tpm-sprint-review-slide` is the worked example. Examples and tests use `jira.example.com`. Email addresses and path-only mentions such as `script.google.com/a/macros/workiva.com/...` are not flagged.
- **A vendored third-party bundle**: a `vendor/`, `third_party/`, `node_modules/`, or similar directory, a `.min.js` or bundler-output file, a webpack, source-map, or license-banner signature, a `PptxGenJS` or `JSZip` import, a JavaScript file over 200 KB, or a line over 2000 characters. Use an MCP the host already has instead. The four Slides skills (`tpm-initiative-report`, `tpm-initiative-review-deck`, `tpm-pillar-review-deck`, and `tpm-sprint-review-slide`) build their decks through the Google Slides MCP from a small tested request builder. `third_party_bundles_allowed` in [`scripts/validate_skills.config.json`](scripts/validate_skills.config.json) is empty; a new entry (one per file, with its reason) needs the TPMO's agreement, not just a reviewer's. A skill that needs an npm package at run time installs it at build instead (see [npm packages a skill installs at build](#npm-packages-a-skill-installs-at-build)).
- **A script that phones home**: anything in `skills/<name>/scripts/` that calls `fetch`, `XMLHttpRequest`, `navigator.sendBeacon`, or `WebSocket`, imports `http`, `https`, `http2`, `net`, `tls`, `dgram`, `dns`, or `child_process`, or runs `curl` or `wget` (from a shell line or through an `exec` or `spawn` call). Read data through an MCP in the agent, write it to a file, and have the script read the file.

A line that documents one of these rules, or a placeholder the scan cannot tell from a real host, carries `hygiene-ignore: <reason>` (for example in an HTML comment) and is skipped; a bare marker with no reason does not skip it. The network rule is a pattern scan for the common ways to call out (`fetch`, HTTP, socket, DNS, and `child_process` imports, `curl` and `wget` run from code), not a sandbox. `scripts/skill-hygiene.test.ts` covers each rule and runs the scan over the checked-in skills.

### Evaluator rules the validator keeps

Every SkillEvaluator finding this repo has cleared has a rule in `pnpm validate:skills`, so a new skill cannot bring it back and a current skill cannot lose the fix. Each rule has a test in `scripts/validate-skills.test.ts` (the `evaluator regressions`, `package rules` and `structure` suites), and the file-level ones live in [`scripts/skill-package-rules.ts`](scripts/skill-package-rules.ts) and [`scripts/skill-script-lint.ts`](scripts/skill-script-lint.ts). `scripts/skill-smoke.ts`, which every skill's `tests/skill.test.ts` imports, repeats the SKILL.md-level checks inside the skill, and the scaffold test proves `templates/skill/` passes them all.

- `metadata.author` is `Name <tech-pmo@workiva.com>`; no other email address appears in a skill except placeholders on example.com, example.net or example.org.
- `metadata.version` and `metadata.updated` live only under `metadata:`.
- The description starts with `Triggers:` (first quoted phrase ends by character 60), is third person, and ends with a `Not for: <case>.` sentence. A description under 50 or over 150 characters fails the build.
- No built-in command word from the SkillEvaluator's list (`review`, `release`, `status`, `write`, `get`, `run` and 45 more, copied into `scripts/skill-package-rules.ts` and the smoke test) stands alone as a word in the same description clause as a `/<skill-name>` token, which is the `Triggers:` list: the evaluator reports it as a shadow command (rule TR2, medium). The match is on a whole whitespace-separated word, so a word at the very start or end of a quoted phrase (`"initiative review"`, `"status report"`) passes, and the same word inside a phrase (`"initiative review deck"`) fails. Reword the phrase and keep the old one in `## Task detection`. A test compares the copied list and regexes with the smoke test template.
- SKILL.md has non-empty `## Purpose`, `## Task detection`, `## Prerequisites`, `## Instructions` (a list with an action verb: use, call, run, execute, pass, set, add, mark, update or keep), `## Examples`, `## Quality rules`, `## Troubleshooting` (naming an error or validation: error, fail, invalid, validate and similar) and `## Limitations`, and stays at or under 15,000 characters.
- `process-reference.md` sits in `references/`; SKILL.md is the only hub; no `.sh`, `.json`, `.csv`, `.yaml`, `.yml`, or `.toml` file sits directly in `references/` (code goes in `scripts/`, data in `assets/`); fonts and their `OFL` licence sit under `references/brand/fonts/` (the vendor hygiene scan rejects any `vendor/` directory, so that is the only legal place); no `test/` directory remains.
- No Python anywhere in a skill, `tests/` included: a `.py` or `.pyc` file or a `__pycache__` folder fails `pnpm validate:skills` (`pythonFileErrors` in `scripts/skill-package-rules.ts`). Write the script or test in TypeScript.
- No variation selector (U+FE0F) in shipped text, and nothing the PII scan reads as a phone number (write a UTC offset as `+00:00`).
- A skill with scripts lists each in `## Available Scripts`, and says `run_script` (running a script through the host shell) when any of them is a shell script. Each TypeScript script has a function, a shebang when it reads `process.argv`, input validation, at most 6 levels of nesting, and no numeric literal outside a top-level `UPPER_CASE` constant (0, 1, 2 and -1 are exempt). `script_lint_exempt` in `scripts/validate_skills.config.json` lists, with a reason, the scripts the lint skips: the Slides request builders, whose literals are layout geometry, the highlights music synth (`synth.ts`), and the calendar and argument-parsing helpers ported from Python. The SkillEvaluator lints only Python scripts, so this rule is the repo's own decision to name every number.

### Shell portability

Shell code runs on a Mac (bash 3.2, BSD tools), on Cursor Cloud Agent VMs (Linux, `/bin/sh` is dash) and in GitHub Actions (Linux, `/bin/sh` is bash). CI alone cannot catch a bashism or a bash 4 feature, so [`scripts/posix-shell.test.ts`](scripts/posix-shell.test.ts) (part of `pnpm run test:node`, so it needs no CI wiring) fails when:

- A tracked `*.sh` file neither declares bash (shebang `#!/usr/bin/env bash`, or `# shellcheck shell=bash` for a sourced library without a shebang) nor is free of bashisms (`[[ ]]`, arrays, `<<<`, `<( )`, `&>`, `pipefail`, `source`, and similar).
- A tracked `*.sh` file or a fenced `sh`, `bash`, or `shell` block in `skills/**/*.md` uses bash 4 (`mapfile`, `readarray`, `declare -A`, `${x,,}`, `${x^^}`) or a GNU-only flag (`sed -i` without a suffix argument, `date -d`, `stat -c`, `grep -P`, `readlink -f`, `timeout`). Write `sed -i.bak`, a temp file and `mv`, `grep -E`, and so on. `.cursor/` is exempt because it is cloud-agent setup that only runs on Linux.

A line that must stay carries `portable-ok: <reason>` and is skipped; a bare marker is not. The test also runs each rule against a fixture, so a rule that stops matching fails.

### npm packages a skill installs at build

No skill ships a third-party bundle. `tpm-highlights-video` needs GSAP and Source Sans 3 in its composition, so every render calls `installDeps` from `scripts/setup.ts` (the assembler imports it; it does not run the script) for `<build>/deps`. `installDeps` writes a private `package.json` with the exact pins in `DEPS` and a lockfile carrying each pin's sha512 from `INTEGRITY`, then runs `npm ci --ignore-scripts --prefer-offline` there, through the same registry (and `--npm-registry` override, applied to the `@fontsource` scope too) the assembler already uses for HyperFrames. npm rejects a tarball whose hash differs from the pin, and no package runs an install script. A kept `build/deps` is reused only when npm's own record shows the pinned integrity and the files the assembler copies exist. `node scripts/setup.ts --deps DIR` runs the same install by hand and refuses a folder holding a `package.json` it did not write. The guarantee and its limits are in [SECURITY.md](SECURITY.md#supply-chain). The assembler copies the files it needs out of `node_modules/`.

A second skill that needs the same packages ships its own copy of `setup.ts` (a skill never reads another skill's `scripts/`). Renovate's `setup.ts` regex manager in `renovate.json` reads every `skills/*/scripts/setup.ts`, so a new copy needs no config change; after a pin bump it runs `pnpm run renovate:setup-deps-integrity`, which refreshes the `INTEGRITY` sha512 of each changed pin from `npm view` (and refuses a package that has dependencies). It bumps no skill version: `pnpm validate:skills` exempts a skill changed only by Renovate. Renovate's regex reads only `DEPS` lines whose value starts with a digit, so `INTEGRITY` lines are never treated as versions. Renovate moves the HyperFrames pin in `tpm-highlights-video` (`HYPERFRAMES_VERSION` in `scripts/core.ts`) through its own regex manager, with no post-upgrade task. `scripts/renovate-config.test.ts` fails if a `setup.ts` pin line stops matching the manager.

### Cursor Cloud Agent environment

[`.cursor/`](.cursor/) holds the Cursor Cloud Agent environment next to the Bugbot rules, in the same shape as `tpm-utility-apps`. `environment.json` names the `install` and `start` scripts beside it. `setup.sh` (the `install` script) runs `wk login`, installs Node and pnpm at the `devEngines` versions, and runs `pnpm install --frozen-lockfile`, so `pnpm run ci` works on the VM. It installs no uv or Python project. pnpm comes from Artifactory; the only other downloads are Node (nodejs.org, SHA-256 checked, because Artifactory has no route for it) and `wk` (wk-backend's own installer, unpinned by design), and `scripts/cloud-agent-setup.test.ts` fails on a new host. Each tool is built beside the live copy and swapped in only when complete. `wk-auth.sh` writes PATH and the `wk` profile to `/etc/profile.d/tpm-skills-cloud-agent.sh`, sourced from the first line of `~/.bashrc`, and links `~/.npmrc` to the `wk` npm config, so agent shells get registry credentials. The `start` script refreshes the `wk` credentials on every boot and fails the boot when `wk login` cannot mint them. The comments in `setup.sh` and `wk-auth.sh` explain each step. `setup.sh` refuses to run anywhere but a Cloud Agent VM (or the CI shim below); `start.sh` does nothing elsewhere.

The `checks / cloud-agent` job in [`ci.yml`](.github/workflows/ci.yml) runs `.cursor/setup.sh` unmodified on a clean runner for every PR that touches what it installs from, then checks the Node major, the pnpm version and source, the `/etc/profile.d` hook, and the `~/.npmrc` link. Its only shim is `CLOUD_AGENT_CI=1` (accepted only with `GITHUB_ACTIONS=true`), which skips the hostname check and nothing else. When it fails, read the step log first: a pnpm bump that Artifactory cannot serve fails there before it can break an environment build.

Cursor uses this config only through a saved environment build. After a PR that changes `.cursor/environment.json` or its scripts merges, someone with access to the Cloud Agent environment must Save a build of the new config in the Environment panel; merging alone is not enough. Until then, new agents keep booting from the previous build. See [Cloud Agent Environments](https://wiki.atl.workiva.net/spaces/PTAI/pages/530843165/02.+Cloud+Agent+Environments).

The environment installs no Chrome. To render a `tpm-highlights-video` reel on the VM, follow the Cursor Cloud Agents section of [`skills/tpm-highlights-video/references/toolchain_setup.md`](skills/tpm-highlights-video/references/toolchain_setup.md): check that `node` is the Node 26 from `/usr/local/lib/nodejs-26.*` (another repository's setup in the same workspace can put an older Node first), and pass `--npm-registry https://registry.npmjs.org` to the assembler, because Artifactory returns 403 for `@puppeteer/browsers`, which `hyperframes browser ensure` uses to download chrome-headless-shell.
