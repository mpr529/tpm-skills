# AGENTS.md

This file is the only repo-level guide for coding agents (Cursor, Claude Code, Codex, and similar tools). There is no `CLAUDE.md`. Claude Code and CI review both load this file (`claude-md-path: AGENTS.md` in the AI review workflows).

## What this repo is

A shared library of AI skill files for Workiva TPMs — structured markdown that gives an AI agent the context and decision logic to perform TPM work. Skills work in both Claude Code and Cursor.

Every user-facing skill ships as a self-contained folder under `skills/<skill-name>/` containing:

- `SKILL.md` — agent-executable instructions (imperative; length as needed)
- `process-reference.md` — human-readable companion doc (full context, templates, failure modes)
- `references/` — optional heavy content loaded on demand (schemas, criteria tables, persona prompts, etc.)

Persona prompt sets live under the owning skill's `references/` directory. They are skill reference material, not native Claude Code or Cursor subagent definitions.

`skills/ci-review/` is CI-only — do **not** install it to `~/.claude/skills/` or `~/.cursor/skills/`.

See [CONTRIBUTING.md](CONTRIBUTING.md) for authoring rules. Do not copy them here.

## Change map

Use this to decide where a change belongs and which command proves it. Prompt-only skills have no `scripts/` or `test/` directory.

| Task                                          | Where                                                                      | Must move together                                                                                                                        | Prove it                                                                   |
| --------------------------------------------- | -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Edit a prompt-only skill                      | `skills/<name>/`                                                           | `SKILL.md`, `process-reference.md`, and any `references/` the skill links                                                                 | `pnpm validate:skills`                                                     |
| Add a skill                                   | `skills/<name>/`                                                           | Both package files, a changelog pipe-table row for `version`, a README skills-table row, and a `marketplace.yaml` entry                   | `pnpm validate:skills`                                                     |
| Executable skill logic                        | Inside that skill: `scripts/` and `test/`                                  | Code and its tests stay in the skill folder. Do not put skill logic under repo `scripts/`                                                 | See the executable table below                                             |
| Vendor bundle (`tpm-visualize` Mermaid today) | `scripts/vendor-manifest-skills.mjs` plus the skill's `references/vendor/` | Registry entry, `package.json` `vendor:*` script, `renovate.json` `packageRule`, and `.github/workflows/renovate.yaml` `allowed-commands` | `pnpm run check:vendor` and `node --test scripts/renovate-config.test.mjs` |
| AI review workflow pins                       | `.github/workflows/ai-review.yml` and `skills/ci-review/SKILL.md`          | Pin rules live in the ci-review skill. Do not restate them in this file                                                                   | Workflow still sets `skill-path` and `claude-md-path: AGENTS.md`           |

Executable skills and how their tests run:

| Skill                   | Code                                                          | Tests                                                       |
| ----------------------- | ------------------------------------------------------------- | ----------------------------------------------------------- |
| `tpm-highlights-video`  | skill package                                                 | `skills/<name>/test/test_*.py` via `pnpm run test:skills`   |
| `tpm-initiative-report` | `skills/tpm-initiative-report/scripts/`                       | `skills/<name>/test/*.test.js` via `pnpm run test:generate` |
| `tpm-visualize`         | repo vendor script `scripts/vendor-tpm-visualize-mermaid.mjs` | `pnpm run check:vendor`                                     |

`pnpm run test:skills` discovers every `skills/*/test/test_*.py`. `pnpm run test:generate` discovers every `skills/*/test/*.test.js` and, in CI, fails if `skills/tpm-initiative-report/test/generate-lib.test.js` is missing. A new test file in those shapes runs without a `package.json` edit.

Repo `scripts/` is validation, packaging, and vendor tooling. Leave those paths flat.

## Validation

```bash
corepack enable                              # once, if pnpm is not already on PATH
pnpm install                                 # installs Oxfmt and Oxlint; `prepare` wires Husky pre-commit
pnpm run ci                                  # format gate + lint + tests + validate:skills (pre-PR umbrella)
```

Or run the individual steps:

```bash
pnpm run format
pnpm run lint
pnpm test                                    # Python unittests and skill suites
pnpm validate:skills                         # skill contract + marketplace.yaml (release gate)
```

Husky + lint-staged formats staged `*.js`, `*.mjs`, markdown, and YAML via Oxfmt at commit time. CI runs `pnpm format` and fails on any resulting diff, so run `pnpm run format` and commit what it changes. `pnpm test` is the local umbrella for the unit-test commands CI still runs as parallel `additional-checks`. `validate_skills.py` checks frontmatter (including semver `version` and `updated`), a changelog pipe-table row matching the current version, process-reference pairing, portable relative links within skill packages, reference naming/linkage, and duplicate quoted trigger phrases. `pnpm validate:skills` runs it with `--strict-duplicate-triggers` plus `scripts/validate_marketplace.py`, which requires every installable skill to be listed in `marketplace.yaml` — add new skills there or the release gate fails.

Workflow pin rules live in [skills/ci-review/SKILL.md](skills/ci-review/SKILL.md) and [.github/workflows/ai-review.yml](.github/workflows/ai-review.yml). This repo's review workflows set `claude-md-path` to `AGENTS.md`.

## Releases (`package.json` version)

**Do not bump `version` in `package.json` in a feature PR.** After every merge to `master`, RMConsole/Rosie (`rmconsole-readonly-wk`) commits `Bump version to X.Y.Z` on `master` and tags that release. A version change in the PR double-bumps (for example merge at `0.2.9`, then Rosie lands `0.2.10`).

| Version field                                                     | Who bumps it     | When                                          |
| ----------------------------------------------------------------- | ---------------- | --------------------------------------------- |
| Root `package.json` `version`                                     | Rosie post-merge | Marketplace npm tarball / Artifactory publish |
| Skill `SKILL.md` `version` + `process-reference.md` changelog row | Author in the PR | User-visible skill changes only               |

CI still runs `validate` + `package` on every push to `master`; Artifactory publish is tag-driven (see `.github/workflows/ci.yml`).

## Coding guidelines

These guidelines bias toward caution over speed. For trivial tasks, use judgment.

### 1. Think before coding

Don't assume. Don't hide confusion. Surface tradeoffs.

Before implementing:

- State your assumptions explicitly. If uncertain, ask.
- If multiple interpretations exist, present them — don't pick silently.
- If a simpler approach exists, say so. Push back when warranted.
- If something is unclear, stop. Name what's confusing. Ask.

### 2. Simplicity first

Minimum change that solves the problem. Nothing speculative.

- No features beyond what was asked.
- No abstractions for single-use code.
- No "flexibility" or "configurability" that wasn't requested.
- No error handling for impossible scenarios.
- If you write 200 lines and it could be 50, rewrite it.

Ask yourself: "Would a senior engineer say this is overcomplicated?" If yes, simplify.

### 3. Surgical changes

Touch only what you must. Clean up only your own mess.

When editing existing skills or scripts:

- Don't "improve" adjacent content, comments, or formatting.
- Don't refactor things that aren't broken.
- Match existing style, even if you'd do it differently.
- If you notice unrelated dead code or stale content, mention it — don't delete it.

When your changes create orphans:

- Remove links/references/imports that YOUR changes made unused.
- Don't remove pre-existing stale content unless asked.

The test: every changed line should trace directly to the user's request.

### 4. Goal-driven execution

Define success criteria. Loop until verified.

Transform tasks into verifiable goals:

- "Add a skill" → "validator passes, README table and marketplace.yaml updated, process-reference.md present with a changelog row"
- "Fix a validation error" → "reproduce the failure, then make `validate_skills.py` pass"
- "Refactor a skill" → "validator passes before and after"

For multi-step tasks, state a brief plan:

```
1. [Step] → verify: [check]
2. [Step] → verify: [check]
3. [Step] → verify: [check]
```

Strong success criteria let you loop independently. Weak criteria ("make it work") require constant clarification.

These guidelines are working if: fewer unnecessary changes in diffs, fewer rewrites due to overcomplication, and clarifying questions come before implementation rather than after mistakes.
