# AGENTS.md

This file is the only repo-level guide for coding agents (Cursor, Claude Code, Codex, and similar tools). There is no `CLAUDE.md`. Claude Code loads this file, so keep it short and specific to this repo.

## What this repo is

A shared library of AI skill files for Workiva TPMs — structured markdown that gives an AI agent the context and decision logic to perform TPM work. Skills work in both Claude Code and Cursor except where noted.

Every user-facing skill ships as a self-contained folder under `skills/<skill-name>/` containing:

- `SKILL.md` — agent-executable instructions (imperative; length as needed)
- `process-reference.md` — human-readable companion doc (full context, templates, failure modes, changelog)
- `references/` — optional heavy content loaded on demand (schemas, criteria tables, persona prompts, etc.)

Persona prompt sets live under the owning skill's `references/` directory. They are skill reference material, not native Claude Code or Cursor subagent definitions.

See [CONTRIBUTING.md](CONTRIBUTING.md) for authoring rules. Do not copy them here.

## Change map

Use this to decide where a change belongs and which command proves it. Prompt-only skills have no `scripts/` or `test/` directory.

<<<<<<< HEAD
| Task                                                                                                             | Where                                                                      | Must move together                                                                                                                                                                                                 | Prove it                                                                   |
| ---------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------- |
| Edit a skill                                                                                                     | `skills/<name>/`                                                           | `SKILL.md`, `process-reference.md`, any `references/` the skill links, plus a `version` bump, `updated` date, `**Version:**` line, and a new top changelog row (see [Versioning a skill change](CONTRIBUTING.md#versioning-a-skill-change) for exemptions) | `pnpm validate:skills`                                                     |
| Add a skill                                                                                                      | `skills/<name>/`                                                           | Start with `pnpm run new:skill -- <name>`, then follow [CONTRIBUTING.md — Adding a skill](CONTRIBUTING.md#adding-a-skill)                                                                                        | `pnpm validate:skills`                                                     |
| Executable skill logic                                                                                           | Inside that skill: `scripts/` and `test/`                                  | Code and its tests stay in the skill folder. Do not put skill logic under repo `scripts/`. Existing exception: `tpm-highlights-video` keeps its code under `references/` (below)                                 | See the executable table below                                             |
| Vendor bundle (Mermaid in `tpm-visualize`, PptxGenJS in `tpm-initiative-report`, GSAP in `tpm-highlights-video`) | `scripts/vendor-manifest-skills.mjs` plus the skill's `references/vendor/` | Registry entry, `package.json` `vendor:*` script, `renovate.json` `packageRule`, and `.github/workflows/renovate.yaml` `allowed-commands`                                                                          | `pnpm run check:vendor` and `node --test scripts/renovate-config.test.mjs` |
| PR review rules (Cursor Bugbot)                                                                                  | `.cursor/BUGBOT.md`                                                        | A new workflow secret, logging rule, or "Do not flag" pattern goes in this file                                                                                                                                    | `pnpm run test:repo` (`BugbotRulesTests`)                                  |
=======
| Task                                                                                                             | Where                                                                      | Must move together                                                                                                                                                                                                                                                                                                           | Prove it                                                                   |
| ---------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Edit a skill                                                                                                     | `skills/<name>/`                                                           | `SKILL.md`, `process-reference.md`, any `references/` the skill links, plus a `version` bump, `updated` date, `**Version:**` line, and a new top changelog row (not needed when only `test/`, an `evals/` directory, or Python bytecode changed; see [Versioning a skill change](CONTRIBUTING.md#versioning-a-skill-change)) | `pnpm validate:skills`                                                     |
| Add a skill                                                                                                      | `skills/<name>/`                                                           | Start with `pnpm run new:skill -- <name>`, then follow [CONTRIBUTING.md — Adding a skill](CONTRIBUTING.md#adding-a-skill)                                                                                                                                                                                                    | `pnpm validate:skills`                                                     |
| Executable skill logic                                                                                           | Inside that skill: `scripts/` and `test/`                                  | Code and its tests stay in the skill folder. Do not put skill logic under repo `scripts/`. Existing exception: `tpm-highlights-video` keeps its code under `references/` (below)                                                                                                                                             | See the executable table below                                             |
| Vendor bundle (Mermaid in `tpm-visualize`, PptxGenJS in `tpm-initiative-report`, GSAP in `tpm-highlights-video`) | `scripts/vendor-manifest-skills.mjs` plus the skill's `references/vendor/` | Registry entry, `package.json` `vendor:*` script, `renovate.json` `packageRule`, and `.github/workflows/renovate.yaml` `allowed-commands`                                                                                                                                                                                    | `pnpm run check:vendor` and `node --test scripts/renovate-config.test.mjs` |
| PR review rules (Cursor Bugbot)                                                                                  | `.cursor/BUGBOT.md`                                                        | A new workflow secret, logging rule, or "Do not flag" pattern goes in this file                                                                                                                                                                                                                                              | `pnpm run test:repo` (`BugbotRulesTests`)                                  |
>>>>>>> f87a7c9 (Match AGENTS.md's version-bump exemptions to CONTRIBUTING and the validator)

Executable skills and how their tests run:

| Skill                   | Code                                                                               | Tests                                                                                                                                                                                                                                       |
| ----------------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tpm-highlights-video`  | `references/assemble.py`, `references/synth.mjs`, `references/composition/reel.js` | `test/test_*.py` via `pnpm run test:skills`; `test/reel.test.js` and `test/synth.test.js` via `pnpm run test:generate`; GSAP and Source Sans 3 bundles via `pnpm run check:vendor` (rebuilt by `pnpm run vendor:tpm-highlights-video-gsap`) |
| `tpm-initiative-report` | `skills/tpm-initiative-report/scripts/`                                            | `test/*.test.js` via `pnpm run test:generate`; PptxGenJS bundle via `pnpm run check:vendor`; CI also runs `scripts/smoke_generate.sh`                                                                                                       |
| `tpm-visualize`         | repo vendor script `scripts/vendor-tpm-visualize-mermaid.mjs`                      | `pnpm run check:vendor`                                                                                                                                                                                                                     |

`tpm-highlights-video` keeping `assemble.py`, `synth.mjs`, and `composition/reel.js` under `references/` is a known exception to the `scripts/` rule; leave them there unless a PR is specifically moving them.

`pnpm run test:skills` discovers every `skills/*/test/test_*.py`. `pnpm run test:generate` discovers every `skills/*/test/*.test.js`. Both `package.json` scripts set the runner's `*_REQUIRE_SUITES=1` variable (locally and in CI), so they fail when no suites are found, and `test:generate` also fails if `skills/tpm-initiative-report/test/generate-lib.test.js` is missing. A new test file in those shapes runs without a `package.json` edit.

Repo `scripts/` is validation, packaging, scaffolding, release, and vendor tooling. Leave those paths flat.

## Validation

Commands and what each gate checks are in [CONTRIBUTING.md — Review expectations](CONTRIBUTING.md#review-expectations). The short list:

```bash
pnpm run ci              # frozen install, Oxfmt gate, then ci:verify (lint, Knip, tests, validate:skills, check:vendor, node tests)
pnpm run format          # Oxfmt; CI fails on any diff it leaves
pnpm validate:skills     # skill contract + marketplace.yaml (release gate)
```

Cursor cloud agent VMs build from `.cursor/environment.json`. Its `install` step runs `wk login` for Artifactory (JFrog) credentials, then `pnpm install --frozen-lockfile` and `uv sync`, so `pnpm run ci` works as it does locally. If a VM still returns HTTP 401 on `@workiva/pnpm-plugin-config` (pnpm installs config dependencies first, so every `pnpm run …` fails), the `wk login` step did not run or its token expired; `.cursor/start.sh` refreshes it on boot. Treat that as an environment problem, not a repo bug: do not remove the config dependency or swap registries. GitHub CI, which gets credentials through OIDC, is the authoritative gate.

## Releases (`package.json` version)

**Do not bump `version` in `package.json` in a feature PR.** After every merge to `master`, RMConsole/Rosie (`rmconsole-readonly-wk`) commits `Bump version to X.Y.Z` on `master` and tags that release. A version change in the PR double-bumps (for example merge at `0.2.9`, then Rosie lands `0.2.10`).

| Version field                                                     | Who bumps it     | When                                                                                                                                   |
| ----------------------------------------------------------------- | ---------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Root `package.json` `version`                                     | Rosie post-merge | Marketplace npm tarball / Artifactory publish                                                                                          |
| Skill `SKILL.md` `version` + `process-reference.md` changelog row | Author in the PR | Every change to that skill's shipped files (see [Versioning a skill change](CONTRIBUTING.md#versioning-a-skill-change) for exemptions) |

`pnpm run release-notes` prints `skill: old → new` for every skill whose version changed between two refs. CI still runs the `validate` job (validate, then pack and store the tarball) on every push to `master`; Artifactory publish is tag-driven (see `.github/workflows/ci.yml`).

## Working rules

- Keep edits inside the skill or file the task names. Mention unrelated stale content instead of fixing it in the same PR.
- A skill change is not done until `pnpm validate:skills` passes. Every run checks the changelog row against `version`; the version-bump check runs only in PR CI, which sets `PR_BASE_SHA` and `PR_HEAD_SHA`, so a local pass does not prove the bump.
- Name MCP and subagent tools with both host spellings (Claude Code and Cursor); do not assume a tool or model name exists in both hosts.
