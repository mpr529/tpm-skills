# Contributing to Workiva TPM Skills

## Dual format required

Every capability ships in **two** forms:

1. **Process reference** — `process-reference/<name>.md` (human-oriented, full context)
2. **Agent skill** — `agent-skills/<skill-name>/SKILL.md` plus `references/` as needed

Do not merge a skill that only includes one format.

**Exception — bootstrap / tooling:** Meta skills that only install or wire up other skills (for example **sync-skills-to-user**) live under **`.cursor/skills/<name>/`** and do not require a process-reference twin.

## Before you draft

Read **[skill_authoring_skill.md](./skill_authoring_skill.md)** for:

- Authoring order (process reference → agent skill → reference file)
- Content split between `SKILL.md` and `references/`
- Naming conventions and frontmatter quality

## Proposing a change

1. Open an issue or discuss with PMO owners for net-new skills or large rewrites.
2. Branch from the default branch, implement **both** formats, and cross-link paths between process reference and agent skill.
3. Open a PR with a short summary of what TPM workflow the change supports and any tooling assumptions (e.g. JIRA, Monday.com).

## Review expectations

Reviewers should confirm task detection is clear, triggers are specific enough for auto-invocation, quality rules are enforceable, and `references/` paths match actual files.
