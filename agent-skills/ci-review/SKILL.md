---
name: ci-review
description: Non-interactive CI code review for pull requests. Runs automatically in CI against tpm-skills repository standards and outputs a markdown report. No user interaction.
allowed-tools: Bash(git:*), Read, Grep, Glob
---

**A. Repository baseline (`CONTRIBUTING.md` and `process-reference/skill_authoring_skill.md`)**

Apply all standards in `CONTRIBUTING.md` and `process-reference/skill_authoring_skill.md` as the review baseline — they are already in context from Step 1. Use them to evaluate every changed file against dual-format requirements, naming, frontmatter, and authoring split rules.

**B. Dual-format requirement**

- Net-new or materially expanded capabilities must ship as **both** `process-reference/<name>.md` and `agent-skills/<skill-name>/SKILL.md` (plus `references/` when needed). Flag PRs that add or change only one side without justification. **Exception:** `ci-review` is documented in `CONTRIBUTING.md` as CI-only and single-format — do not flag that folder for missing `process-reference/`.
- `SKILL.md` should point at `process-reference/` for the canonical human doc and at `references/` for portable install detail; paths must resolve to real files.

**C. Naming and layout**

- Process reference files: `lowercase_snake_case.md` under `process-reference/`.
- Agent skill directories: `lowercase-kebab-case/` under `agent-skills/`.
- Reference files under the skill: `lowercase_snake_case.md` in `references/`.
- Flag cross-skill imports or paths that break shallow installs (content needed at runtime must live under `references/` inside the skill folder, not only in `process-reference/`).

**D. `SKILL.md` frontmatter and structure**

- Frontmatter should include a clear `name` (aligned with the folder), a specific `description` with concrete triggers/phrases, and optional fields consistent with sibling skills (`version`, `author`, `tags` where used).
- Task detection tables and imperative instructions should be **specific enough for auto-invocation** — vague triggers are a defect per CONTRIBUTING.
- Keep `SKILL.md` lean: heavy tables, schemas, and examples belong in `references/`; flag SKILL files approaching or exceeding the ~500-line guidance without refactors.

**E. README and discoverability**

- New or renamed skills should appear in the skill table in `README.md` with an accurate one-line description and correct link to `agent-skills/<skill>/SKILL.md`.
- Install / update instructions in `README.md` (and the mirrored prompt in `agent-skills/tpm-skill-dashboard/references/tpm_skill_dashboard_references.md`) must stay consistent with actual folder layout (`agent-skills/`, not legacy paths). They must tell installers to **skip** `agent-skills/ci-review` — that skill is for GitHub Actions only, not Cursor or Claude Code.

**F. Voice, quality, and tooling claims**

- Content should reflect **Workiva TPM practice** (concrete program artifacts, JIRA/Monday/MCP where claimed) — flag generic program-management filler that could apply to any company.
- Do not invent org facts; quality rules in skills should be **enforceable** (reviewers can tell pass/fail from the text).
- Workflows under `.github/workflows/` should follow existing repo patterns (`permissions`, internal actions versions) when touched in the same PR.
- When changing AI code review workflows that call `Workiva/gha-ai-code-review`, pin reusable workflows to a **semver tag without a `v` prefix** (for example `@0.1.69`, not `@v0.1.69`) so GitHub resolves the ref. Use `secrets: inherit` with a Semgrep `nosemgrep` suppression until the platform repo declares `workflow_call.secrets` (explicit secret mapping currently causes `startup_failure`). Use **recursive** `file-patterns` (for example `**/*.md`) so nested paths under `agent-skills/` and `process-reference/` are included — bare `*.md` only matches the repository root. Keep `skill-path` in those workflows aligned with this file (`agent-skills/ci-review/SKILL.md`). Set `claude-md-path` to the repo-root guidance file (`CLAUDE.md` here) or to `''` if the reviewed repository intentionally has no CLAUDE layer (see `gha-ai-code-review` README).
