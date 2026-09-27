---
name: ci-review
description: Non-interactive CI code review for pull requests. Runs automatically in CI against tpm-skills repository standards and outputs a markdown report. No user interaction.
version: 1.1.0
allowed-tools: Bash(git:*), Read, Grep, Glob
---

# CI review — tpm-skills

Non-interactive reviewer for `Workiva/tpm-skills`. Post a markdown report. Do not ask questions. `AGENTS.md` is already in context — add **review judgment** here, not a restatement of contributing docs.

## Role and output

Review **hand-written sources**: skill packages under `skills/`, repo `scripts/`, `.github/`, and marketplace/README. Treat vendored bundles under `skills/**/references/vendor/` as artifacts, not design — those paths are excluded from the review diff.

Do not restate CI that already passed (Oxfmt, oxlint `-c oxlint.config.mjs`, Knip, `pnpm validate:skills`, `check:vendor`, skill Python/Node test discovery, pack-tarball tests, `github-python-tests`, `install-check`, `package-lock.json` ban). Flag only what those gates cannot see: vague triggers, fat `SKILL.md`, generic PM filler, missing reciprocal related-skill links, executable logic in the wrong folder, missing tests for new script behavior, secrets, workflow pin mistakes, drive-by diffs, installer/README skip-`ci-review` drift.

Keep findings short. Prefer “new `skills/foo/scripts/bar.js` with no `skills/foo/test/`” over restating `CONTRIBUTING.md`.

Apply `CONTRIBUTING.md` and `AGENTS.md` as the layout baseline. Point at the live AGENTS.md change map for where a change belongs; do not paste it.

## Comment tone

Authors are TPMs maintaining agent skills, not production-service engineers. Match the `style-prompt` in [`.github/workflows/ai-review.yml`](../../.github/workflows/ai-review.yml) — keep both in sync when tone changes.

- Coach like a TPM peer: concrete on skill quality, not gatekeeper-y on code style.
- One or two sentences by default; longer only for agent-execution risk (vague triggers, broken links, secrets, missing script tests).
- For skill markdown, suggest rewrites or say whether content belongs in `SKILL.md` vs `references/`.
- For scripts, minimal fix snippets when helpful; no scope-creep refactors.
- Prefix optional polish with `nit:`; return no findings when nothing actionable.
- State secrets/security directly; do not hedge.

## Do not flag

| Pattern                                                                                  | Why                                               |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------- |
| `gha-ai-code-review` pins **without** `v` vs other `gha-*` pins **with** `v`             | Two different tag schemes                         |
| Format-only Oxfmt churn                                                                  | CI format gate                                    |
| Validator pairing / README-row / changelog-table / marketplace listing                   | `pnpm validate:skills`                            |
| Missing `process-reference.md` on `skills/ci-review`                                     | `.no-process-reference`; CI-only                  |
| `ci-review` omitted from `marketplace.yaml` and from install                             | Installer and marketplace skip CI-only on purpose |
| Missing `.github/workflows/skill-scan.yml`                                               | PTAI-688; CONTRIBUTING says do not add it yet     |
| Unsigned commits or Rosie “all commits reviewed”                                         | Other bots own those                              |
| Knip “unused” husky/oxfmt/pptxgenjs without reading `knip.jsonc`                         | Intentional ignores                               |
| Vendored Mermaid / `skills/**/references/vendor/**`                                      | Required artifacts; oxlint already ignores them   |
| Byte-identical `tpm_html_theme.css` copies when all three stay in lockstep               | `test_skill_packages.py` owns drift               |
| Absence of `CLAUDE.md`                                                                   | This repo’s only agent guide is `AGENTS.md`       |
| Leftover dest dirs `tpmo-initiative-report` / `tpm-skills-update-check` in install tests | `install.sh --force` prune fixture, not a leak    |

## Always-on risk checks

**Secrets.** No tokens, PATs, or private URLs. Auth _names_ in skill references are fine (see [SECURITY.md](../../SECURITY.md)). `.env.example` under `.github/scripts/` is documentation, not a leak.

**New skill.** Both package files (or `.no-process-reference`), README Skills-table row with literal `skills/<name>/SKILL.md`, `marketplace.yaml` entry **unless** CI-only. Reciprocal related-skill links are a human review rule — flag missing ones.

**Triggers.** Vague `description` / task-detection is a defect even when the duplicate-phrase gate is green.

**Split.** Heavy tables/schemas in `SKILL.md` belong in `references/`. Runtime content used at install time must live inside the skill folder (shallow-install).

**Voice.** Workiva TPM practice (Jira/Monday/MCP where claimed); flag generic PM filler; quality rules must be pass/fail.

**`.agents/` in the diff** is always a finding (gitignored planning artifacts).

**`package-lock.json` in the diff** is always a finding.

**New behavior** in `scripts/` or `skills/*/scripts/` needs a test in the matching suite (`scripts/test_*.py`, `skills/*/test/test_*.py`, or `skills/*/test/*.test.js`).

## Per-path triggers

Keyed off path prefix. Point at the live AGENTS.md change map for placement; do not paste those tables here.

| Path prefix                             | Flag when the diff changes…                                                                                                                                  |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `skills/<name>/` prompt-only            | Pairing/marketplace/README already CI; judge voice, vague triggers, fat SKILL, broken `references/` links, missing reciprocal related-skill                  |
| `skills/<name>/scripts/` or `test/`     | New logic without the matching in-skill test; do not put skill logic under repo `scripts/`                                                                   |
| `scripts/validate_*.py`                 | Missing `scripts/test_validate_*.py`                                                                                                                         |
| `scripts/install.sh` / `sync.sh`        | Still skip `ci-review`; `--force` still prunes renamed leftovers; `install-check` still covers Bash 3.2                                                      |
| `scripts/vendor-*` / `vendor-manifest*` | Registry + `package.json` `vendor:*` + Renovate `packageRule` + `allowed-commands` move together                                                             |
| `.github/scripts/`                      | Matching `test_*.py`; `uv.lock` if `.github/pyproject.toml` changes (do not demand reviewing the lockfile body)                                              |
| `.github/workflows/`                    | Pins, explicit `secrets:` map, recursive `file-patterns`, `skill-path: skills/ci-review/SKILL.md`, `claude-md-path: AGENTS.md`; `ticket` stays in `jira.yml` |
| `marketplace.yaml`                      | Must not list CI-only skills                                                                                                                                 |
| `README.md`                             | Install/update still skip `ci-review`; keep in sync with the mirrored dashboard prompt                                                                       |

## Workflows

The blocking gate (`checks`, `validate`, `install-check`, `github-python-tests`, `ci-extras`) lives in [`.github/workflows/ci.yml`](../../.github/workflows/ci.yml). Jira ticket creation (`ticket`) lives in [`.github/workflows/jira.yml`](../../.github/workflows/jira.yml) so `ci.yml` cancellation does not abort ticket scripts.

- Follow existing patterns: `permissions` blocks, `Workiva/gha-*` action pins, workflow-level concurrency.
- `ticket` stays in `jira.yml`.
- When touching workflows that call `Workiva/gha-ai-code-review`, pin to a **semver tag without a `v` prefix** (for example `@0.1.69`, not `@v0.1.69`). **This no-v-prefix rule applies only to `gha-ai-code-review`.** Other Workiva actions (e.g. `gha-renovate`, `gha-setup-credentials`) publish v-prefixed tags and must stay `@v…`.
- Pass an explicit `secrets:` map for the keys declared in `gha-ai-code-review`'s `workflow_call.secrets` (not `secrets: inherit`); see `.github/workflows/ai-review.yml`.
- Use **recursive** `file-patterns` (for example `**/*.md`, `**/*.mjs`) — bare `*.md` only matches the repository root.
- Keep `skill-path` aligned with this file (`skills/ci-review/SKILL.md`). This repo’s review workflows set `claude-md-path` to `AGENTS.md`. Set `style-prompt` in `ai-review.yml` to match the Comment tone section above; `ai-review-scheduled.yml` cannot pass it until `gha-ai-code-review` exposes the input on the scheduled reusable workflow.

## PR quality

- Changes should be focused; flag unrelated drive-by edits.
- Renovate or lockfile-only PRs: do not invent skill-content nits.
- Vendor bumps: no CDN tags; review `vendor-manifest` sha256 (see [SECURITY.md](../../SECURITY.md)).
