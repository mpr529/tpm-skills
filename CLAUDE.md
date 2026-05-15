# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this repo is

A shared library of AI skill files for Workiva TPMs. Skills are structured markdown documents that give an AI agent the context, frameworks, and decision logic to perform TPM work (status reports, RAID logs, program plans, etc.). Skills work in both Claude Code and Cursor.

`agent-skills/ci-review/SKILL.md` is CI-only — it drives automated PR review in GitHub Actions and must **not** be installed to `~/.claude/skills/` or `~/.cursor/skills/`.

## Validation

Before opening a PR, run the validator from the repo root:

```bash
python3 scripts/validate_skills.py
```

CI runs the same check. It validates frontmatter, portable `references/` links, dual-format cross-links, and warns on duplicate quoted trigger phrases.

## Repository structure

Every user-facing skill ships in **two** formats — both are required:

1. `process-reference/<name>.md` — human-readable reference (snake_case filename)
2. `agent-skills/<skill-name>/SKILL.md` — imperative instructions for the AI agent (kebab-case folder)

Optional: `agent-skills/<skill-name>/references/` — supplementary tables, definitions, and long content loaded on demand. Reference material needed at runtime must live here (not only in `process-reference/`) so shallow installs work.

**Exception:** CI-only skills (like `ci-review`) ship without a `process-reference/` companion. Mark them with an empty `agent-skills/<name>/.no-process-reference` file so the validator knows to skip the pairing check.

## Skill authoring rules

- `SKILL.md` frontmatter must include `name` (matching the folder), a `description` with concrete trigger phrases specific enough for auto-invocation, and optionally `version`, `author`, `tags`.
- Keep `SKILL.md` lean (~500 lines max). Heavy tables and schemas belong in `references/`.
- `SKILL.md` should link to `process-reference/<name>.md` for the canonical human doc and to `references/` files for on-demand detail.
- `process-reference/<name>.md` must include the canonical `agent-skills/<skill-name>/SKILL.md` link in the first 40 lines so the validator can infer the pairing.
- New skills must appear in the `README.md` skill table with an accurate one-line description.
- Content must reflect Workiva TPM practice — not generic program management advice.

## GitHub Actions / AI code review

Workflows calling `Workiva/gha-ai-code-review` follow these conventions:
- Pin reusable workflows to a semver tag **without** a `v` prefix (e.g. `@0.1.24`, not `@v0.1.24`).
- Use recursive `file-patterns` (e.g. `**/*.md`) — bare `*.md` only matches the repo root.
- Keep `skill-path` set to `agent-skills/ci-review/SKILL.md`.
