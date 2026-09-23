# AGENTS.md

This file provides guidance to coding agents (Cursor, Claude Code, Codex, and similar tools) when working with code in this repository.

Claude Code also loads [CLAUDE.md](CLAUDE.md) when that file is present (it takes precedence over this file in Claude Code's default settings). Cursor and other agents look here first.

## What this repo is

A shared library of AI skill files for Workiva TPMs — structured markdown that gives an AI agent the context and decision logic to perform TPM work. Skills work in both Claude Code and Cursor.

Every user-facing skill ships as a self-contained folder under `skills/<skill-name>/` containing:

- `SKILL.md` — agent-executable instructions (imperative; length as needed)
- `process-reference.md` — human-readable companion doc (full context, templates, failure modes)
- `references/` — optional heavy content loaded on demand (schemas, criteria tables, persona prompts, etc.)

Persona prompt sets live under the owning skill's `references/` directory. They are skill reference material, not native Claude Code or Cursor subagent definitions.

`skills/ci-review/` is CI-only — do **not** install it to `~/.claude/skills/` or `~/.cursor/skills/`.

See [CONTRIBUTING.md](CONTRIBUTING.md) for full authoring rules.

## Validation

```bash
corepack enable                              # once, if pnpm is not already on PATH
pnpm install                                 # installs Oxfmt and ESLint; `prepare` wires Husky pre-commit
pnpm run format
pnpm run lint
pnpm test                                    # Python unittests and skill suites
bash scripts/sync-shared-assets.sh --check   # when shared theme changed
pnpm validate:skills                         # skill contract + marketplace.yaml (release gate)
```

Husky + lint-staged formats staged `*.js`, `*.mjs`, markdown, and YAML via Oxfmt at commit time. CI runs `pnpm format` and fails on any resulting diff, so run `pnpm run format` and commit what it changes. `pnpm test` is the local umbrella for the unit-test commands CI still runs as parallel `additional-checks`. `validate_skills.py` checks frontmatter (including semver `version` and `updated`), a changelog row matching the current version, related-skill names that resolve, process-reference pairing, portable relative links within skill packages, reference naming/linkage, shared-asset sync (via `scripts/shared_assets.manifest.json`), and duplicate quoted trigger phrases. `pnpm validate:skills` runs it with `--strict-duplicate-triggers --strict-warnings` plus `scripts/validate_marketplace.py`, which requires every installable skill to be listed in `marketplace.yaml` — add new skills there or the release gate fails.

Workflow conventions (for PRs touching `.github/workflows/`): pin `Workiva/gha-ai-code-review` to a semver tag **without** a `v` prefix (e.g. `@0.1.24`), use recursive `file-patterns` (e.g. `**/*.md`), keep `skill-path` set to `skills/ci-review/SKILL.md`, pass an explicit `secrets:` map for the keys declared in `gha-ai-code-review`'s `workflow_call.secrets` (not `secrets: inherit`), and set `claude-md-path` to `CLAUDE.md` (case-sensitive on Linux runners; use `''` only when omitting a CLAUDE layer). See [`.github/workflows/ai-review.yml`](.github/workflows/ai-review.yml) for the canonical example.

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
