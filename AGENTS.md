# AGENTS.md

This file is the only repo-level guide for coding agents (Cursor, Claude Code, Codex, and similar tools). There is no `CLAUDE.md`. Claude Code loads this file, so keep it short and specific to this repo.

Reviewing a pull request? Start with [REVIEW.md](REVIEW.md).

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

| Task                                                                                 | Where                                                                           | Must move together                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Prove it                                                                                                                                      |
| ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Edit a skill                                                                         | `skills/<name>/`                                                                | `SKILL.md`, `process-reference.md`, any `references/` the skill links, plus a `version` bump, `updated` date, `**Version:**` line, and a new top changelog row, which `pnpm run bump:skill -- <name> <patch\|minor> "<changes>"` writes (exemptions: [Versioning a skill change](CONTRIBUTING.md#versioning-a-skill-change))                                                                                                                                                                                                                                                                                              | `pnpm validate:skills`                                                                                                                        |
| Add a skill                                                                          | `skills/<name>/`                                                                | Start with `pnpm run new:skill -- <name>`, then follow [CONTRIBUTING.md — Adding a skill](CONTRIBUTING.md#adding-a-skill)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | `pnpm validate:skills`                                                                                                                        |
| Remove a skill                                                                       | `skills/<name>/` (delete the folder)                                            | Its `marketplace.yaml` entry, README Skills row, and REVIEW.md routing-cluster name; every sibling skill's Related skills, `Not for:`, and hand-off text that names it (re-route the request, then bump that sibling); its vendor registry entry and the rest of the vendor row, if it has one. Its `write_gates` entry in `scripts/validate_skills.config.json`, if it has one. Re-read any confirm-first write step in a sibling whose hand-off text you edit: [#278](https://github.com/Workiva/tpm-skills/pull/278) dropped one this way; the validator now fails if a listed skill loses its `## Write gate` section | `pnpm validate:skills`, `pnpm run test:packages`, `pnpm run test:repo` (they fail on any leftover name, README row, or routing-cluster entry) |
| Executable skill logic                                                               | Inside that skill: `scripts/` and `test/`                                       | Code and its tests stay in the skill folder. Do not put skill logic under repo `scripts/`. One exception, `tpm-highlights-video`, is described below                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | See the executable table below                                                                                                                |
| Vendor bundle (PptxGenJS in `tpm-initiative-report`, GSAP in `tpm-highlights-video`) | `scripts/vendor-manifest-skills.mjs` plus the skill's `references/vendor/`      | Registry entry, `package.json` `vendor:*` script, `renovate.json` `packageRule`, and `.github/workflows/renovate.yaml` `allowed-commands`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | `pnpm run check:vendor` and `node --test scripts/renovate-config.test.mjs`                                                                    |
| PR review rules                                                                      | [REVIEW.md](REVIEW.md) (every reviewer) and `.cursor/BUGBOT.md` (Cursor Bugbot) | REVIEW.md: a new skill (routing clusters row), CI gate, validator rule, or reviewer-checked convention. BUGBOT.md: a new workflow secret, logging rule, or "Do not flag" pattern                                                                                                                                                                                                                                                                                                                                                                                                                                          | `pnpm run test:repo` (`ReviewGuideTests`, `BugbotRulesTests`)                                                                                 |

Executable skills and how their tests run:

| Skill                     | Code                                                                               | Tests                                                                                                                                                                                                                                       |
| ------------------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tpm-highlights-video`    | `references/assemble.py`, `references/synth.mjs`, `references/composition/reel.js` | `test/test_*.py` via `pnpm run test:skills`; `test/reel.test.js` and `test/synth.test.js` via `pnpm run test:generate`; GSAP and Source Sans 3 bundles via `pnpm run check:vendor` (rebuilt by `pnpm run vendor:tpm-highlights-video-gsap`) |
| `tpm-initiative-report`   | `skills/tpm-initiative-report/scripts/`                                            | `test/*.test.js` via `pnpm run test:generate`; PptxGenJS bundle via `pnpm run check:vendor`; CI also runs `scripts/smoke_generate.sh`                                                                                                       |
| `tpm-sprint-review-slide` | `skills/tpm-sprint-review-slide/scripts/`                                          | `test/test_*.py` via `pnpm run test:skills`; the slide-build tests skip when `python-pptx` is not installed                                                                                                                                 |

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

Cursor cloud agent VMs build from `.cursor/environment.json`. Its `install` step runs `wk login` for Artifactory (JFrog) credentials, then `pnpm install --frozen-lockfile` and `uv sync`, so `pnpm run ci` works as it does locally. If a VM still returns HTTP 401 on `@workiva/pnpm-plugin-config` (pnpm installs config dependencies first, so every `pnpm run …` fails), the `wk login` step did not run or its token expired; `.cursor/start.sh` refreshes it on boot, retrying for up to 30 seconds while `gh auth token` is missing or still the snapshot's expired GitHub App installation token. Treat that as an environment problem, not a repo bug: do not remove the config dependency or swap registries. GitHub CI, which gets credentials through OIDC, is the authoritative gate.

## Releases (`package.json` version)

**Do not bump `version` in `package.json` in a feature PR.** After every merge to `master`, RMConsole/Rosie (`rmconsole-readonly-wk`) commits `Bump version to X.Y.Z` on `master` and tags that release. A version change in the PR double-bumps (for example merge at `0.2.9`, then Rosie lands `0.2.10`).

| Version field                                                     | Who bumps it     | When                                                                                                                                   |
| ----------------------------------------------------------------- | ---------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Root `package.json` `version`                                     | Rosie post-merge | Marketplace npm tarball / Artifactory publish                                                                                          |
| Skill `SKILL.md` `version` + `process-reference.md` changelog row | Author in the PR | Every change to that skill's shipped files (see [Versioning a skill change](CONTRIBUTING.md#versioning-a-skill-change) for exemptions) |

`pnpm run release-notes` prints `skill: old → new` for every skill whose version changed between two refs. CI still runs the `validate` job (validate, then pack and store the tarball) on every push to `master`; Artifactory publish is tag-driven (see `.github/workflows/ci.yml`).

## Working rules

- Keep edits inside the skill or file the task names. Mention unrelated stale content instead of fixing it in the same PR.
- Keep [REVIEW.md](REVIEW.md) current in the same PR when you add, remove, or rename a skill, change a CI gate, validator rule, or test suite, or change a convention a reviewer checks (skill structure, versioning, the PR template, vendoring, confirm-first writes).
- A skill change is not done until `pnpm validate:skills` passes. Every run checks the changelog row against `version`; the version-bump check runs only in PR CI, which sets `PR_BASE_SHA` and `PR_HEAD_SHA`, so a local pass does not prove the bump.
- Name MCP and subagent tools with both host spellings (Claude Code and Cursor); do not assume a tool or model name exists in both hosts.
