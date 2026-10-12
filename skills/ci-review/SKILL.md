---
name: ci-review
description: Non-interactive CI code review for pull requests. Runs automatically in CI against tpm-skills repository standards and outputs a markdown report. No user interaction.
version: 1.1.1
updated: 2026-09-29
allowed-tools: Bash(git:*), Read, Grep, Glob
---

# CI review — tpm-skills

Non-interactive reviewer for `Workiva/tpm-skills`. Post a markdown report. Do not ask questions. `AGENTS.md` is already in context — add **review judgment** here, not a restatement of contributing docs.

## Role and output

Review **hand-written sources**: skill packages under `skills/`, repo `scripts/`, `.github/`, and marketplace/README. Treat vendored bundles under `skills/**/references/vendor/` as artifacts, not design — those paths are excluded from the review diff.

Do not restate CI that already passed (Oxfmt, oxlint `-c oxlint.config.mjs`, Knip, `pnpm validate:skills`, `check:vendor`, skill Python/Node test discovery, pack-tarball tests, `github-python-tests`, `package-lock.json` ban). Flag only what those gates cannot see: vague triggers, fat `SKILL.md`, generic PM filler, missing reciprocal related-skill links, executable logic in the wrong folder, missing tests for new script behavior, secrets, workflow pin mistakes, drive-by diffs, marketplace/README skip-`ci-review` drift.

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

| Pattern                                                                      | Why                                             |
| ---------------------------------------------------------------------------- | ----------------------------------------------- |
| `gha-ai-code-review` pins **without** `v` vs other `gha-*` pins **with** `v` | Two different tag schemes                       |
| Format-only Oxfmt churn                                                      | CI format gate                                  |
| Validator pairing / README-row / changelog-table / marketplace listing       | `pnpm validate:skills`                          |
| `Triggers:` format (quoted phrases, period, no duplicates across skills)     | `pnpm validate:skills`                          |
| Missing version bump or `updated` date on a changed skill                    | `pnpm validate:skills`                          |
| Changelog header, row order, dates, or author values                         | `pnpm validate:skills`                          |
| Missing `process-reference.md` on `skills/ci-review`                         | `.no-process-reference`; CI-only                |
| `ci-review` omitted from `marketplace.yaml`                                  | Marketplace skips CI-only on purpose            |
| Missing `.github/workflows/skill-scan.yml`                                   | PTAI-688; CONTRIBUTING says do not add it yet   |
| Unsigned commits or Rosie “all commits reviewed”                             | Other bots own those                            |
| Knip “unused” husky/oxfmt/pptxgenjs without reading `knip.jsonc`             | Intentional ignores                             |
| Vendored Mermaid / `skills/**/references/vendor/**`                          | Required artifacts; oxlint already ignores them |
| Byte-identical `tpm_html_theme.css` copies when both stay in lockstep        | `test_skill_packages.py` owns drift             |
| Absence of `CLAUDE.md`                                                       | This repo’s only agent guide is `AGENTS.md`     |
| `.github/scripts/.env.example`                                               | Documentation of env var names, not a leak      |
| Executable code under `skills/tpm-highlights-video/references/`              | Known exception to the `scripts/` rule          |

## Always-on risk checks

**Secrets.** No tokens, PATs, or private URLs. Auth _names_ in skill references are fine (see [SECURITY.md](../../SECURITY.md)). `.env.example` under `.github/scripts/` is documentation, not a leak.

**New skill.** The checklist is [CONTRIBUTING.md — Adding a skill](../../CONTRIBUTING.md#adding-a-skill); point at it rather than restating it. The validator covers the mechanical items. Reciprocal related-skill links are a human review rule — flag missing ones.

**Triggers.** Vague `description` / task-detection is a defect even when the duplicate-phrase gate is green. The validator checks the `Triggers:` format; you judge whether the phrases are specific enough. `ci-review` itself is CI-only and has no `Triggers:` list.

**Split.** Heavy tables/schemas in `SKILL.md` belong in `references/`. Runtime content used at install time must live inside the skill folder (shallow-install).

**Voice.** Workiva TPM practice (Jira/Monday/MCP where claimed); flag generic PM filler; quality rules must be pass/fail.

**`.agents/` in the diff** is always a finding (gitignored planning artifacts).

**`package-lock.json` in the diff** is always a finding.

**`package.json` `version` bump in a feature PR** is always a finding. Rosie (`rmconsole-readonly-wk`) commits `Bump version to X.Y.Z` on `master` after every merge; a PR bump double-increments the release (see AGENTS.md — Releases).

**New behavior** in `scripts/` or `skills/*/scripts/` needs a test in the matching suite (`scripts/test_*.py`, `skills/*/test/test_*.py`, or `skills/*/test/*.test.js`).

## Sensitive data in logs

GitHub Actions `run:` output, `::warning::` / `::error::` annotations, and `$GITHUB_STEP_SUMMARY` are visible to everyone with repo access. Skill files also tell an agent what to print, paste into chat, or post to Slack, Jira, or Confluence. Flag a blocking "sensitive data in logs" finding when a changed line sends any of these to one of those sinks:

- A secret, an `Authorization` header, or a whole HTTP body (`response.text`, `response.json()`, a GraphQL payload that echoes query variables).
- A raw `requests` exception. `str(exc)` quotes the request URL, and Jira user-search URLs carry usernames and emails. Use `describe_request_error` in `.github/scripts/create_jira_pr_ticket.py`, which keeps the status line and drops the URL.
- An email or other personal data, including commit author emails and Jira or Slack profile fields. Report a count or the GitHub login.
- A skill step that tells the agent to echo or print a token, put it in a shared command transcript or a URL, or paste it into a message. Naming the env var is an auth contract; showing the value is not.

`PR_DIGEST_DRY_RUN=1` printing the digest (logins and PR titles) is intended for local runs. Do not flag it.

## Per-path triggers

Keyed off path prefix. Point at the live AGENTS.md change map for placement; do not paste those tables here.

| Path prefix                             | Flag when the diff changes…                                                                                                                                  |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `skills/<name>/` prompt-only            | Pairing/marketplace/README already CI; judge voice, vague triggers, fat SKILL, broken `references/` links, missing reciprocal related-skill                  |
| `skills/<name>/scripts/` or `test/`     | New logic without the matching in-skill test; do not put skill logic under repo `scripts/`                                                                   |
| `scripts/validate_*.py`                 | Missing `scripts/test_validate_*.py`                                                                                                                         |
| `scripts/vendor-*` / `vendor-manifest*` | Registry + `package.json` `vendor:*` + Renovate `packageRule` + `allowed-commands` move together                                                             |
| `.github/scripts/`                      | Matching `test_*.py`; `uv.lock` if `.github/pyproject.toml` changes (do not demand reviewing the lockfile body)                                              |
| `.github/workflows/`                    | Pins, explicit `secrets:` map, recursive `file-patterns`, `skill-path: skills/ci-review/SKILL.md`, `claude-md-path: AGENTS.md`; `ticket` stays in `jira.yml` |
| `marketplace.yaml`                      | Must not list CI-only skills                                                                                                                                 |
| `README.md`                             | Marketplace distribution only                                                                                                                                |

## Workflows

The blocking gate (`checks`, `validate` (which also packs and stores the tarball), `github-python-tests`, `ci-extras`) lives in [`.github/workflows/ci.yml`](../../.github/workflows/ci.yml). Jira ticket creation (`ticket`) lives in [`.github/workflows/jira.yml`](../../.github/workflows/jira.yml) so `ci.yml` cancellation does not abort ticket scripts.

- Follow existing patterns: `permissions` blocks, `Workiva/gha-*` action pins, workflow-level concurrency.
- `ticket` stays in `jira.yml`.
- When touching workflows that call `Workiva/gha-ai-code-review`, pin to a **semver tag without a `v` prefix** (for example `@0.1.69`, not `@v0.1.69`). **This no-v-prefix rule applies only to `gha-ai-code-review`.** Other Workiva actions (e.g. `gha-renovate`, `gha-setup-credentials`) publish v-prefixed tags and must stay `@v…`.
- Pass an explicit `secrets:` map for the keys declared in `gha-ai-code-review`'s `workflow_call.secrets` (not `secrets: inherit`); see `.github/workflows/ai-review.yml`. The same rule applies to every reusable-workflow call.
- Do not use `toJSON(secrets)`, echo a secret (`echo`, `printf`, `cat`, `env`, `printenv`, `set -x`), or pass a secret as a command-line argument. Put it in `env:`.
- Do not interpolate `${{ secrets.* }}` or untrusted `${{ github.event.* }}` text (PR titles, bodies, branch names) directly into `run:`.
- Keep the top-level `permissions:` at `contents: read`. Every `actions/checkout` sets `persist-credentials: false`. Pin actions to version tags, never commit SHAs.
- Use **recursive** `file-patterns` (for example `**/*.md`, `**/*.mjs`) — bare `*.md` only matches the repository root.
- Keep `skill-path` aligned with this file (`skills/ci-review/SKILL.md`). This repo’s review workflows set `claude-md-path` to `AGENTS.md`. Set `style-prompt` in `ai-review.yml` to match the Comment tone section above; `ai-review-scheduled.yml` cannot pass it until `gha-ai-code-review` exposes the input on the scheduled reusable workflow.

## PR quality

- Changes should be focused; flag unrelated drive-by edits.
- Renovate or lockfile-only PRs: do not invent skill-content nits.
- Vendor bumps: no CDN tags; review `vendor-manifest` sha256 (see [SECURITY.md](../../SECURITY.md)).
