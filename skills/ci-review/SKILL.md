---
name: ci-review
description: Non-interactive CI code review for pull requests. Runs automatically in CI against tpm-skills repository standards and outputs a markdown report. No user interaction.
version: 1.0.1
allowed-tools: Bash(git:*), Read, Grep, Glob
---

**A. Repository baseline (`CONTRIBUTING.md`)**

Apply all standards in `CONTRIBUTING.md` as the review baseline — it is already in context from Step 1. Use it to evaluate every changed file against package-pairing requirements, naming, frontmatter, and authoring split rules.

**B. Paired skill package**

- Net-new or materially expanded capabilities must ship as **both** `process-reference.md` and `SKILL.md` within each skill folder under `skills/` (plus `references/` when needed). Flag PRs that add or change only one side without justification. **Exception:** `ci-review` is documented in `CONTRIBUTING.md` as CI-only and single-format — do not flag that folder for missing `process-reference.md`.
- `SKILL.md` should point at `process-reference.md` for the canonical human doc and at `references/` for portable install detail; paths must resolve to real files.

**C. Naming and layout**

- Process reference files: `process-reference.md` co-located inside each skill folder under `skills/`.
- Skill directories: `lowercase-kebab-case/` under `skills/`.
- Reference files under the skill: `lowercase_snake_case.md` in `references/`.
- Flag cross-skill imports or paths that break shallow installs (content needed at runtime must live under `references/` inside the skill folder).

**D. `SKILL.md` frontmatter and structure**

- Frontmatter should include a clear `name` (aligned with the folder) and a specific `description` with concrete triggers/phrases. Product skills also require `version` (semver), `updated` (`YYYY-MM-DD`), `author`, and `tags`. `ci-review` remains the exception (`allowed-tools` instead of `author`/`tags`).
- Task detection tables and imperative instructions should be **specific enough for auto-invocation** — vague triggers are a defect per CONTRIBUTING.
- Keep `SKILL.md` lean: heavy tables, schemas, and examples belong in `references/`; flag SKILL files that are hard to scan because detail was not moved out of the agent layer.

**E. README and discoverability**

- New or renamed skills should appear in the skill table in `README.md` with an accurate one-line description and correct link to `skills/<skill>/SKILL.md`.
- Install / update instructions in `README.md` (and the mirrored prompt in `skills/tpm-skill-dashboard/references/tpm_skill_dashboard_references.md`) must stay consistent with actual folder layout (`skills/`, not legacy paths). They must tell installers to **skip** `skills/ci-review` — that skill is for GitHub Actions only, not Cursor or Claude Code.

**F. Voice, quality, and tooling claims**

- Content should reflect **Workiva TPM practice** (concrete program artifacts, JIRA/Monday/MCP where claimed) — flag generic program-management filler that could apply to any company.
- Do not invent org facts; quality rules in skills should be **enforceable** (reviewers can tell pass/fail from the text).
- Workflows under `.github/workflows/` should follow existing repo patterns (`permissions`, internal actions versions) when touched in the same PR.
- When changing AI code review workflows that call `Workiva/gha-ai-code-review`, pin reusable workflows to a **semver tag without a `v` prefix** (for example `@0.1.69`, not `@v0.1.69`) so GitHub resolves the ref. **This no-v-prefix rule applies only to `gha-ai-code-review` pins.** Other Workiva actions (e.g. `gha-renovate`, `gha-setup-credentials`) publish v-prefixed tags and must be pinned with the `v` prefix — do not flag `@v1.1.5` style pins for those actions. Pass an explicit `secrets:` map for the keys declared in `gha-ai-code-review`'s `workflow_call.secrets` (not `secrets: inherit`); see `.github/workflows/ai-review.yml`. Use **recursive** `file-patterns` (for example `**/*.md`) so nested paths under `skills/` are included — bare `*.md` only matches the repository root. Keep `skill-path` in those workflows aligned with this file (`skills/ci-review/SKILL.md`). Set `claude-md-path` to this repo's guidance file (`AGENTS.md`). Other repositories may point that input at their own guidance file (`AGENTS.md` or `CLAUDE.md`) or to `''` when they intentionally have none (see `gha-ai-code-review` README).
