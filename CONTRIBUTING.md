# Contributing to Workiva TPM Skills

## Dual format required

Every capability ships in **two** forms:

1. **Process reference** — `process-reference/<name>.md` (human-oriented, full context)
2. **Agent skill** — `agent-skills/<skill-name>/SKILL.md` plus `references/` as needed

Do not merge a skill that only includes one format.

**Exception — CI-only / single-format:** A skill may ship **without** a `process-reference/` companion only when it is not an end-user TPM workflow (for example **`ci-review`**). That folder must include an empty marker file **`agent-skills/<skill-name>/.no-process-reference`** so `scripts/validate_skills.py` can enforce the exception automatically. Do **not** use this for product skills.

**Portable installs:** Some skills only copy `agent-skills/<skill-name>/` into `~/.cursor/skills/` or `~/.claude/skills/`. Place **supplementary reference material** (definitions, quality standards, prompt templates, lookup tables) under `references/` within the skill folder so installs work without the full repo. `SKILL.md` should point at `process-reference/` for the canonical human doc and at `references/` for on-demand detail. Do **not** install `agent-skills/ci-review/` — it exists only for CI AI code review in this repository; install prompts in `README.md` must skip it.

## Before you draft

Read **[process-reference/skill_authoring_skill.md](./process-reference/skill_authoring_skill.md)** (meta-skill for this repository) for authoring order, content split between `SKILL.md` and `references/`, naming conventions, and frontmatter quality.

In short:

1. **Process reference first** — `process-reference/<name>.md`: full human context, templates, failure modes, related skills.
2. **Agent skill** — `agent-skills/<skill-name>/SKILL.md`: imperative instructions for the IDE agent; frontmatter with `name` (matching the folder) and `description` aligned with triggers; task detection that is specific enough to auto-invoke.
3. **Reference files** — `agent-skills/<skill-name>/references/…`: definitions, tables, and long material loaded on demand; keep `SKILL.md` scannable.

Use **kebab-case** folder names under `agent-skills/` matching the skill id. Follow patterns from existing skills for frontmatter and cross-links between process reference and `SKILL.md`.

## Proposing a change

1. Open an issue or discuss with PMO owners for net-new skills or large rewrites.
2. Branch from the default branch, implement **both** formats, and cross-link paths between process reference and agent skill.
3. Open a PR with a short summary of what TPM workflow the change supports and any tooling assumptions (e.g. JIRA, Monday.com).

## Review expectations

Reviewers should confirm task detection is clear, triggers are specific enough for auto-invocation, quality rules are enforceable, and `references/` paths match actual files.

Before opening a PR, run **`python3 scripts/validate_skills.py`** from the repository root. CI runs the same check; it validates frontmatter, portable `references/` links, dual-format cross-links, and warns on duplicate quoted trigger phrases across skill descriptions. **Skill ↔ process-reference pairing** is inferred automatically: each `process-reference/*.md` must include the canonical `agent-skills/<skill-name>/SKILL.md` link in the first *N* lines of that file (*N* defaults to 40; override in **`scripts/validate_skills.config.json`**). A rare **process-only** doc with no paired `agent-skills/…/SKILL.md` (for example a repository meta guide) must include the HTML comment `<!-- validate-skills: no-agent-skill-pairing -->` in those first *N* lines so CI skips pairing for that file only. You do **not** edit `scripts/validate_skills.py` when adding a normal skill—add the paired markdown files with that header. Optional process-pair overrides live in **`scripts/validate_skills.config.json`** under `process_pair_overrides`.
