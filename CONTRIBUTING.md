# Contributing to Workiva TPM Skills

## Skill structure

Every user-facing skill ships as a self-contained folder under `skills/`:

```
skills/<skill-name>/
├── SKILL.md              # Agent-executable instructions (imperative; length as needed)
├── process-reference.md  # Human-readable companion doc
└── references/           # Optional: supplementary material loaded on demand
```

Do not merge a skill that is missing either `SKILL.md` or `process-reference.md`.

**Exception — CI-only / single-format:** A skill may ship **without** a `process-reference.md` only when it is not an end-user TPM workflow (for example **`ci-review`**). That folder must include an empty marker file **`skills/<skill-name>/.no-process-reference`** so `scripts/validate_skills.py` can enforce the exception automatically. Do **not** use this for product skills.

Place **supplementary reference material** (definitions, quality standards, prompt templates, lookup tables) under `references/` within the skill folder so marketplace installs work without the full repo. `SKILL.md` should point at `process-reference.md` for the canonical human doc and at `references/` for on-demand detail.

## Naming conventions

| Item              | Convention                    | Example                |
| ----------------- | ----------------------------- | ---------------------- |
| Skill folder      | `lowercase-kebab-case/`       | `tpm-raid-log/`        |
| Skill file        | Always `SKILL.md`             | `SKILL.md`             |
| Process reference | Always `process-reference.md` | `process-reference.md` |
| Reference files   | `lowercase_snake_case.md`     | `raid_references.md`   |

## Authoring sequence

Always author in this order:

1. **Process reference first** — write `process-reference.md`: full human context, definitions, schemas, prompt templates, failure modes, related skills. This is the source of truth for the skill's content.
2. **Agent skill second** — write `SKILL.md`: imperative instructions for the IDE agent; frontmatter with `name` (matching the folder), `description` aligned with triggers, `version`, `updated`, `author`, and `tags`; task detection that is specific enough to auto-invoke. Keep the agent layer scannable — move heavy tables and schemas to `references/`.
3. **Reference files third (when needed)** — populate `references/*.md` with heavy content removed from SKILL.md: full schemas, detailed criteria tables, tooling field mappings, extended examples.
4. **Cross-link** — `process-reference.md` should reference `SKILL.md`. `SKILL.md` should reference `process-reference.md` and every supporting file it depends on under `references/`.
5. **Agent personas** — if the skill needs multi-agent persona prompts, keep them in `skills/<skill-name>/references/`. These are reference material loaded by the skill, not native Claude Code or Cursor subagent definitions.
6. **Marketplace entry last** — add `skills/<skill-name>` to a plugin's `skills:` list in [`marketplace.yaml`](marketplace.yaml) so the release tarball ships it. `pnpm validate:skills` fails until the skill is listed (CI-only skills marked with `.no-process-reference` are exempt). Plugins may also declare an optional `logo:` path (for example `assets/logo.png`) that ships in the tarball for the Workiva AI Marketplace to surface in Cursor.

### Content split between SKILL.md and references/

| Belongs in `SKILL.md`                      | Belongs in `references/`                                |
| ------------------------------------------ | ------------------------------------------------------- |
| YAML frontmatter                           | Full field-level schema with acceptable values          |
| Task detection logic                       | Detailed criteria tables (RAG, priority matrices, etc.) |
| Key definitions (concise)                  | Tooling field mappings (JIRA, Monday.com, etc.)         |
| Summary-level criteria                     | Common failure modes                                    |
| Task instructions (imperative)             | Distribution matrices and operationalizing guidance     |
| Quality rules                              | Extended examples and sample outputs                    |
| Reference pointer (`> references/FILE.md`) | Checklists                                              |

## What makes a good SKILL.md candidate

Before authoring, validate that the skill meets the following criteria:

| Dimension                | Question to ask                                             | Low fit                                    | High fit                                      |
| ------------------------ | ----------------------------------------------------------- | ------------------------------------------ | --------------------------------------------- |
| **Repeatability**        | Is this skill exercised the same way across programs?       | One-off or highly contextual               | Performed consistently on every program       |
| **Structured output**    | Does the skill produce a clear deliverable?                 | Outcome is a conversation or decision      | Outcome is a document, log, plan, or report   |
| **Knowledge-intensity**  | Does doing this well require broad best-practice knowledge? | Mostly mechanical execution                | Requires pattern recognition and expertise    |
| **Context-independence** | Can Claude be useful with only the inputs the TPM provides? | Requires deep org history or relationships | Can operate on program-supplied context alone |

## SKILL.md requirements

- YAML frontmatter with:
  - **Required:** `name` (matching folder), `description` (specific enough for auto-invocation; hard limit 1024 characters for Cursor compatibility), `version` (semver X.Y.Z), `updated` (`YYYY-MM-DD`), `author` (`TPM Skills Repository` for product skills), `tags` (YAML list of discovery keywords)
  - **CI-only exception:** `skills/ci-review/` may omit `updated`/`author`/`tags` and use `allowed-tools` instead (see `.no-process-reference` marker)
- Instructions written imperatively for the AI to execute — not explanatory prose for a human
- As long as needed for reliable agent execution; move schemas, criteria tables, and long examples to `references/` so the agent layer stays scannable
- Every prompt template in the process reference has been tested with realistic input
- Quality standards are testable pass/fail, not aspirational
- Failure modes are skill-specific, not generic
- Related skills are linked bidirectionally (human review only; any in-repo or external skill may be named)

## process-reference.md requirements

- Write for a human TPM who needs context, examples, and copy-pasteable guidance; keep executable agent instructions in `SKILL.md`.
- Include the sections relevant to the workflow: purpose, when to use it, definitions or schema, testable quality standards, AI usage guidance, failure modes, related skills, and changelog. The changelog must use a `## Changelog` section with a Markdown **pipe table**; the validator reads semver versions from the first column (`| X.Y.Z |`). Bullet lists are not accepted. The table must include a row for the current `version`.
- Link to the co-located `SKILL.md`.
- Treat it as the human-oriented source of truth; avoid duplicating detailed tables across both files.

## references/ requirements

- Create `references/` only when the skill needs detailed material that would make `SKILL.md` hard to scan.
- Use `lowercase_snake_case.md` for Markdown filenames.
- Keep persona prompt sets here; they are supporting content, not native IDE subagent definitions.
- Link every reference the skill depends on from `SKILL.md`; do not leave orphan files.

## Proposing a change

1. Open an issue or discuss with PMO owners for net-new skills or large rewrites.
2. Branch from the default branch (or from an open feature branch when stacking related PRs — note the merge order in the PR description).
3. Implement the full skill package (`SKILL.md` + `process-reference.md`, plus `references/` when needed), and cross-link paths.
4. Open a PR using the [pull request template](.github/pull_request_template.md). Summarize what TPM workflow the change supports and any tooling assumptions (e.g. JIRA, Monday.com).

When a pull request is opened without a Jira key in the title, the **`ticket`** job in [`.github/workflows/jira.yml`](.github/workflows/jira.yml) (check name `Jira / checks / ticket`) creates a TPMO Task, transitions it to **In Progress**, and prepends its key to the title once the PR is ready for review (draft PRs are assigned on GitHub only until marked ready). The job lives outside `ci.yml` so workflow-level `cancel-in-progress: true` on CI cannot abort ticket creation mid-script. RMConsole / Rosie reads tickets from the title for merge requirements. If the title already includes a Jira key, the workflow does nothing.

**Marketplace release version:** do not edit `version` in root [`package.json`](package.json) in a feature PR. Rosie (`rmconsole-readonly-wk`) bumps it on `master` after every merge and tags that release. See [AGENTS.md — Releases](AGENTS.md#releases-packagejson-version).

## Review expectations

Reviewers should confirm task detection is clear, triggers are specific enough for auto-invocation, quality rules are enforceable, and `references/` paths match actual files.

Before opening a PR, run from the repository root:

```bash
corepack enable                              # once, if pnpm is not already on PATH
pnpm install
pnpm run ci                                  # format gate, lint, tests, validate:skills (same spirit as CI)
```

Or run the individual steps:

```bash
pnpm run format
pnpm run lint
pnpm test                                    # Python unittests and skill suites
pnpm validate:skills                         # skill contract + marketplace.yaml (release gate)
```

After `pnpm install`, Husky runs Oxfmt on staged `*.js`, `*.mjs`, `*.md`, `*.yml`, and `*.yaml` at commit time (see [Husky + lint-staged](https://radar.frontend.workiva.dev/tools/husky_lint_staged/)). CI runs `pnpm format` and fails on any resulting diff — run `pnpm run format` and commit what it changes. Hooks are optional if you skip `prepare` or use `--no-verify`. `pnpm test` is the local umbrella for the unit-test commands CI still runs as parallel `additional-checks`.

CI runs the same checks. The validator enforces frontmatter (including `version` semver and `updated` YYYY-MM-DD), process-reference pairing, a changelog pipe-table row matching the current version, portable relative links within skill packages, reference naming/linkage, and **blocks** duplicate quoted trigger phrases (`--strict-duplicate-triggers`). `pnpm validate:skills` runs `scripts/validate_skills.py --strict-duplicate-triggers` plus `scripts/validate_marketplace.py`, which is the same gate CI runs before packaging the marketplace tarball (see [`marketplace.yaml`](marketplace.yaml) and the `checks / skills` job in [`.github/workflows/ci.yml`](.github/workflows/ci.yml)).

A reusable skill-scanner GitHub Action is tracked as [PTAI-688](https://jira.atl.workiva.net/browse/PTAI-688) and is not part of this repo's CI. Do not add `.github/workflows/skill-scan.yml` until that lands.

Dependency updates (GitHub Actions, pnpm, and GitHub Python helpers via pep621) are handled by [Renovate](https://radar.frontend.workiva.dev/tools/renovate/), not Dependabot.

## GitHub Python helpers (uv)

Jira PR-ticket and Slack digest scripts live under [`.github/scripts/`](.github/scripts/). Their dependencies are a pep621 project at [`.github/pyproject.toml`](.github/pyproject.toml) with a committed [`.github/uv.lock`](.github/uv.lock). Renovate's `pep621` manager owns bumps (gha-renovate does not enable pip). The named index `pypi-prod` points at Workiva JFrog; CI sets `UV_DEFAULT_INDEX` via `gha-setup-credentials/python` (do not also mark that index `default = true` in `pyproject.toml`). `uv lock` / `uv sync --frozen` need Artifactory credentials (`ARTIFACTORY_PRO_USER` / `ARTIFACTORY_PRO_PASS`, mapped to `UV_INDEX_PYPI_PROD_USERNAME` / `UV_INDEX_PYPI_PROD_PASSWORD`); locally export `UV_DEFAULT_INDEX` to the same `pypi-prod` URL if you run `uv lock` outside CI (`run-github-python-tests.sh` sets it when unset). CI runs the unittest runner in a dedicated `setup-uv` job because `gha-ts` additional-checks PATH uses Node's `python3` (no pip). `.github/pyproject.toml` sets `exclude-newer = "7 days"` for uv lock resolution; GitHub Security expects a 7-day dependency cooldown here (stricter than gha-renovate's 4-day Renovate gate alone).

```bash
# after installing uv: https://docs.astral.sh/uv/getting-started/installation/
uv lock --project .github          # after changing pyproject.toml dependencies
bash scripts/run-github-python-tests.sh
```

### Package manager

This repo installs with pnpm. The reason is the `configDependencies` entry in `pnpm-workspace.yaml`, which pins `@workiva/pnpm-plugin-config` — the package that routes installs through Workiva's registry per ADR 21. npm cannot read that key, so `npm ci` here would silently skip the policy and leave behind a `package-lock.json` this repo no longer keeps. A `package-lock.json` in a diff means someone used npm by mistake. CI's additional-checks job fails if that file is present.

- Installing needs Workiva npm credentials (`~/.wk/config/npm.toml`). CI gets them from `gha-ts/setup-node`.
- Keep `pnpm-workspace.yaml` to `configDependencies` and nothing else. The plugin owns `allowBuilds`, `minimumReleaseAge`, and the catalogs, and warns when a repo restates them.
- **pnpm** and **Node** toolchain versions (`packageManager`, `devEngines`, and `engines.node`) are updated by Renovate — see the JSONata managers in [`renovate.json`](renovate.json). Keep `engines.node` equal to `devEngines.runtime.version` (`scripts/renovate-config.test.mjs` enforces this). After merge, confirm the first Node bump updates both fields in one PR (validated for pnpm in [#161](https://github.com/Workiva/tpm-skills/pull/161)).
- **`@workiva/pnpm-plugin-config`** in [`pnpm-workspace.yaml`](pnpm-workspace.yaml) is updated by Renovate through the extended `github>Workiva/gha-renovate` preset — see [gha-renovate ADR 18](https://github.com/Workiva/gha-renovate/blob/master/adrs/18.config-dependencies.md).
- See [pnpm on Radar](https://radar.frontend.workiva.dev/tools/pnpm/) and [Workiva/reference_mfe_ts](https://github.com/Workiva/reference_mfe_ts) for the wider setup.
- Node version: [`.nvmrc`](.nvmrc) and `engines.node` match `devEngines.runtime` per [ADR 13](https://github.com/Workiva/frontend_docs/blob/master/pages/topics/typescript/adrs/13.nodejs-version-management.md). Renovate's node group runs `pnpm run sync:nvmrc` after `devEngines.runtime` bumps so `.nvmrc` stays on the same major. After a manual `devEngines.runtime` edit, run `pnpm run sync:nvmrc` before commit.
- There is no `pnpm --filter` here — this is a single package, not a workspace.

### Vendored npm inside a skill

When a skill ships a committed browser/runtime bundle under `skills/<name>/references/vendor/` (today: Mermaid for `tpm-visualize`), register it in [`scripts/vendor-manifest-skills.mjs`](scripts/vendor-manifest-skills.mjs) instead of wiring Renovate by hand in three places. Each registry entry must include `matchPackageNames` (the root `package.json` deps whose bumps regenerate the bundle). Then add, in the same PR:

1. A vendor script under `scripts/` and a `package.json` script `vendor:<skill>-<package>` that runs it.
2. A `renovate.json` `packageRule` whose `matchPackageNames` and `postUpgradeTasks.commands` match the registry (`pnpm install --frozen-lockfile` plus the rebuild command), with `fileFilters` covering `vendor-manifest.json`, `references/vendor/**`, and `third_party_notices.md`.
3. That rebuild command in [`.github/workflows/renovate.yaml`](.github/workflows/renovate.yaml) `allowed-commands`.

`scripts/renovate-config.test.mjs` fails if any of those drift. Today that covers Mermaid for `tpm-visualize` and PptxGenJS for `tpm-initiative-report`.

### Skill discovery at scale

With many skills installed, overlapping `description` triggers cause the wrong skill to auto-invoke. Write descriptions that are **distinct**:

- Use quoted phrases for multi-word triggers the agent should match literally (e.g. `"write status report"`).
- Do not reuse the same quoted phrase in two skills — CI fails on duplicates.
- Prefer skill-specific nouns over generic TPM verbs shared across the library.
- List primary triggers in `tags` and reserve the `description` for invocation logic, not a copy of the README blurb.

## Quality standards

A skill package meets the bar when:

- **All files exist and are cross-linked.** `SKILL.md` references `process-reference.md` and any supporting references it uses. `process-reference.md` references `SKILL.md`.
- **Content split is clean.** No full schemas, detailed criteria tables, or failure modes in SKILL.md. No task detection logic or imperative instructions in the reference file.
- **Agent SKILL.md stays scannable.** Heavy detail lives in `references/`; the agent layer holds imperative steps and pointers.
- **YAML frontmatter is complete.** Required keys are filled in (`name`, `description`, `version`, `updated`, `author`, `tags`). The description is concise and specific enough to trigger contextual invocation (hard limit: 1024 characters).
- **Agent skill instructions are imperative.** Written for Claude to execute — not explanatory prose written for a human to read.
- **Quality standards are testable, not aspirational.** Each standard is a binary pass/fail a reviewer can apply.
- **Failure modes are skill-specific.** If a failure mode could apply to any skill, it is not specific enough.
- **The skill covers one capability.** If the agent SKILL.md has 7+ tasks covering distinct workflows, split into two skill packages.
- **Related skills are linked bidirectionally.** If skill A lists skill B, skill B lists skill A. This is a human review rule only.
- **Version numbers are consistent** across SKILL.md frontmatter, the `**Version:**` line in `process-reference.md`, and a changelog row for that version.
