# Contributing to Workiva TPM Skills

## Skill structure

Every user-facing skill ships as a self-contained folder under `skills/`:

```
skills/<skill-name>/
├── SKILL.md              # Agent-executable instructions (imperative, under 500 lines)
├── process-reference.md  # Human-readable companion doc
└── references/           # Optional: supplementary material loaded on demand
```

Do not merge a skill that is missing either `SKILL.md` or `process-reference.md`.

**Exception — CI-only / single-format:** A skill may ship **without** a `process-reference.md` only when it is not an end-user TPM workflow (for example **`ci-review`**). That folder must include an empty marker file **`skills/<skill-name>/.no-process-reference`** so `scripts/validate_skills.py` can enforce the exception automatically. Do **not** use this for product skills.

**Portable installs:** The installer copies `skills/<skill-name>/` into `~/.cursor/skills/` or `~/.claude/skills/`. Place **supplementary reference material** (definitions, quality standards, prompt templates, lookup tables) under `references/` within the skill folder so installs work without the full repo. `SKILL.md` should point at `process-reference.md` for the canonical human doc and at `references/` for on-demand detail.

## Naming conventions

| Item              | Convention                    | Example                |
| ----------------- | ----------------------------- | ---------------------- |
| Skill folder      | `lowercase-kebab-case/`       | `tpm-raid-log/`        |
| Skill file        | Always `SKILL.md`             | `SKILL.md`             |
| Process reference | Always `process-reference.md` | `process-reference.md` |
| Reference files   | `lowercase_snake_case.md`     | `raid_references.md`   |

## Authoring sequence

Always author in this order:

1. **Process reference first** — write `process-reference.md`: full human context, definitions, schemas, prompt templates, failure modes, related skills. This is the source of truth for the skill's content.
2. **Agent skill second** — write `SKILL.md`: imperative instructions for the IDE agent; frontmatter with `name` (matching the folder) and `description` aligned with triggers; task detection that is specific enough to auto-invoke. Keep under 500 lines.
3. **Reference files third (when needed)** — populate `references/*.md` with heavy content removed from SKILL.md: full schemas, detailed criteria tables, tooling field mappings, extended examples.
4. **Cross-link** — `process-reference.md` should reference `SKILL.md`. `SKILL.md` should reference `process-reference.md` and every supporting file it depends on under `references/`.
5. **Agent personas** — if the skill needs multi-agent persona prompts, keep them in `skills/<skill-name>/references/`. These are reference material loaded by the skill, not native Claude Code or Cursor subagent definitions.

### Content split between SKILL.md and references/

| Belongs in `SKILL.md`                      | Belongs in `references/`                                |
| ------------------------------------------ | ------------------------------------------------------- |
| YAML frontmatter                           | Full field-level schema with acceptable values          |
| Task detection logic                       | Detailed criteria tables (RAG, priority matrices, etc.) |
| Key definitions (concise)                  | Tooling field mappings (JIRA, Monday.com, etc.)         |
| Summary-level criteria                     | Common failure modes                                    |
| Task instructions (imperative)             | Distribution matrices and operationalizing guidance     |
| Quality rules                              | Extended examples and sample outputs                    |
| Reference pointer (`> references/FILE.md`) | Checklists                                              |

## What makes a good SKILL.md candidate

Before authoring, validate that the skill meets the following criteria:

| Dimension                | Question to ask                                             | Low fit                                    | High fit                                      |
| ------------------------ | ----------------------------------------------------------- | ------------------------------------------ | --------------------------------------------- |
| **Repeatability**        | Is this skill exercised the same way across programs?       | One-off or highly contextual               | Performed consistently on every program       |
| **Structured output**    | Does the skill produce a clear deliverable?                 | Outcome is a conversation or decision      | Outcome is a document, log, plan, or report   |
| **Knowledge-intensity**  | Does doing this well require broad best-practice knowledge? | Mostly mechanical execution                | Requires pattern recognition and expertise    |
| **Context-independence** | Can Claude be useful with only the inputs the TPM provides? | Requires deep org history or relationships | Can operate on program-supplied context alone |

## SKILL.md requirements

- YAML frontmatter with `name` (matching folder), a concise `description` specific enough for auto-invocation (validator hard limit: 1024 characters for Cursor compatibility), and `version` (semver X.Y.Z)
- Instructions written imperatively for the AI to execute — not explanatory prose for a human
- Under 500 lines; move everything else to `references/`
- Every prompt template in the process reference has been tested with realistic input
- Quality standards are testable pass/fail, not aspirational
- Failure modes are skill-specific, not generic
- Related skills are linked bidirectionally

## process-reference.md requirements

- Write for a human TPM who needs context, examples, and copy-pasteable guidance; keep executable agent instructions in `SKILL.md`.
- Include the sections relevant to the workflow: purpose, when to use it, definitions or schema, testable quality standards, AI usage guidance, failure modes, related skills, and changelog.
- Link to the co-located `SKILL.md`.
- Treat it as the human-oriented source of truth; avoid duplicating detailed tables across both files.

## references/ requirements

- Create `references/` only when the skill needs detailed material that would make `SKILL.md` hard to scan.
- Use `lowercase_snake_case.md` for Markdown filenames.
- Keep persona prompt sets here; they are supporting content, not native IDE subagent definitions.
- Link every reference the skill depends on from `SKILL.md`; do not leave orphan files.

## Proposing a change

1. Open an issue or discuss with PMO owners for net-new skills or large rewrites.
2. Branch from the default branch, implement the full skill package (`SKILL.md` + `process-reference.md`, plus `references/` when needed), and cross-link paths.
3. Open a PR with a short summary of what TPM workflow the change supports and any tooling assumptions (e.g. JIRA, Monday.com).

When a pull request is opened without a Jira key in the title, the **Jira Ticket** workflow (**🔷 Create Ticket**) creates a TPMO Task, transitions it to **In Progress**, and prepends its key to the title once the PR is ready for review (draft PRs are assigned on GitHub only until marked ready). RMConsole / Rosie reads tickets from the title for merge requirements. If the title already includes a Jira key, the workflow does nothing.

## Review expectations

Reviewers should confirm task detection is clear, triggers are specific enough for auto-invocation, quality rules are enforceable, and `references/` paths match actual files.

Before opening a PR, from the repository root:

```bash
npm ci
python3 scripts/validate_skills.py
```

After `npm ci`, Husky runs Oxfmt on staged `*.md`, `*.yml`, and `*.yaml` at commit time (see [Husky + lint-staged](https://radar.frontend.workiva.dev/tools/husky_lint_staged/)). CI still runs `npm run format:check` as the backstop — run `npm run format` if that fails on unstaged files. Hooks are optional if you skip `prepare` or use `--no-verify`.

`validate_skills.py` validates frontmatter, process-reference pairing, portable relative links within skill packages, reference naming/linkage, shared-file consistency, and warns on duplicate quoted trigger phrases across skill descriptions.

Dependency updates (GitHub Actions and npm) are handled by [Renovate](https://radar.frontend.workiva.dev/tools/renovate/), not Dependabot.

## Quality standards

A skill package meets the bar when:

- **All files exist and are cross-linked.** `SKILL.md` references `process-reference.md` and any supporting references it uses. `process-reference.md` references `SKILL.md`.
- **Content split is clean.** No full schemas, detailed criteria tables, or failure modes in SKILL.md. No task detection logic or imperative instructions in the reference file.
- **Agent SKILL.md is under 500 lines.** If it exceeds this, move content to references/.
- **YAML frontmatter is complete.** All fields are filled in. The description is concise and specific enough to trigger contextual invocation (hard limit: 1024 characters).
- **Agent skill instructions are imperative.** Written for Claude to execute — not explanatory prose written for a human to read.
- **Quality standards are testable, not aspirational.** Each standard is a binary pass/fail a reviewer can apply.
- **Failure modes are skill-specific.** If a failure mode could apply to any skill, it is not specific enough.
- **The skill covers one capability.** If the agent SKILL.md has 7+ tasks covering distinct workflows, split into two skill packages.
- **Related skills are linked bidirectionally.** If skill A lists skill B, skill B lists skill A.
- **Version numbers are consistent** across all files in the package.
