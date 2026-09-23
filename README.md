<div align="center">

[![TPM Skills](https://img.shields.io/badge/TPM%20SKILLS-0052CC?style=for-the-badge&logo=bookstack&logoColor=white)](skills/)

<picture>
  <img alt="Claude" src="https://img.shields.io/badge/Claude-D99757?style=for-the-badge&logo=claude&logoColor=white">
</picture>

<picture>
  <img alt="Cursor" src="https://img.shields.io/badge/Cursor-000000?style=for-the-badge&logo=cursor&logoColor=white">
</picture>

</div>

# Workiva TPM Skills

A shared library of AI-ready skill files for Workiva **technical program managers (TPMs)** and the PMO.

Each skill is a structured document that gives an AI the context, frameworks, templates, and decision logic to help you do real TPM work: drafting program status and RAG health, maintaining and triaging RAID logs, synthesizing JIRA and Monday.com inputs, and more. The skills work with **Cursor** and **Claude Code**.

---

## Repository Structure

```
tpm-skills/
├── AGENTS.md                # Agent guidance (Cursor and similar tools)
├── CLAUDE.md                # Claude Code guidance
├── skills/                  # Agent skill packages (installed to ~/.claude/skills/ or ~/.cursor/skills/)
│   └── <skill-name>/
│       ├── SKILL.md              # Agent-executable instructions
│       ├── process-reference.md  # Human-readable companion doc
│       └── references/           # Optional: detailed material and persona prompts
├── scripts/                 # Install, sync, and validation tooling
│   ├── install.sh                # Entrypoint for one-line installs
│   ├── sync.sh                   # Core installer (copy/symlink skills to IDE dirs)
│   ├── validate_skills.py        # Pre-PR validation
│   ├── validate_skills.config.json
│   └── terminal_helper/          # Shell configuration helpers
├── marketplace.yaml         # Workiva AI Marketplace plugin manifest (see Releases)
└── .github/                 # CI workflows
```

### Self-contained skill packages

Each folder under `skills/` is a portable package that teaches an AI agent how to perform a specific TPM task. It contains the executable instructions (`SKILL.md`) and a human-readable process reference (`process-reference.md`), plus `references/` when detailed supporting material is needed. Persona definitions are reference material, not native Claude Code or Cursor subagent definitions, so they stay inside the skill that uses them and install with that skill.

`skills/ci-review/` is skipped for both products (GitHub Actions only). `tpm-async-standup-threads` installs to **Claude Code only** until Slack MCP is available in Cursor — `--all` still skips it for `~/.cursor/skills/`.

`scripts/terminal_helper/` is optional shell-setup documentation. The skill installer does not read or modify a user's shell configuration.

---

## Skills

| Skill                                                                            | What it does                                                                                                                                                                                                            | Try saying...                                              |
| -------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| [tpm-ai-writing](skills/tpm-ai-writing/SKILL.md)                                 | Tightens TPM drafts so they sound human: trims filler and default "AI voice," drops banned terms, and does not invent facts                                                                                             | _"Tighten this draft for exec review."_                    |
| [tpm-async-standup-threads](skills/tpm-async-standup-threads/SKILL.md)           | Posts one Slack thread-starter per Jira sprint swim lane (Claude Code only — Slack MCP; installer skips Cursor)                                                                                                         | _"Post async standup threads for AIEI to #team-standups."_ |
| [tpm-consensus](skills/tpm-consensus/SKILL.md)                                   | Runs several independent passes over the same strategic or decision question in parallel, then summarizes where the answers agree, where they disagree, and anything that stands out as unusual                         | _"Run consensus on this decision."_                        |
| [tpm-critique](skills/tpm-critique/SKILL.md)                                     | Reviews a TPM artifact as if five specialists weighed in (engineering manager, product, UX, executive sponsor, TPM), then blends their input into one prioritized action list                                           | _"Critique this before I send."_                           |
| [tpm-debate](skills/tpm-debate/SKILL.md)                                         | Runs a structured, multi-round discussion between different stakeholder viewpoints, shows you the full thread, lets you steer if you want, and ends with a neutral summary                                              | _"Run a debate on this decision."_                         |
| [tpm-dev-team](skills/tpm-dev-team/SKILL.md)                                     | Spawns a virtual dev team (architect, implementor, reviewer, accessibility-auditor, security-reviewer) to design, implement, and review a task end-to-end using PDD and TDD                                             | _"/tpm-dev-team PROJ-123"_                                 |
| [tpm-guided-review](skills/tpm-guided-review/SKILL.md)                           | Reviews a GitHub pull request and posts one curated review you walked first — ranked findings, explicit blocker/suggestion/nit, folded evidence, repo-specific checklists for tpm-skills and tpm-utility-apps           | _"Run a guided review on this PR."_                        |
| [tpm-highlights-video](skills/tpm-highlights-video/SKILL.md)                     | Assembles local screen recordings into one Workiva-branded highlights reel with title cards, per-clip attribution callouts, crossfades, and normalized audio (FFmpeg)                                                   | _"Make a highlights reel from these recordings."_          |
| [tpm-initiative-report](skills/tpm-initiative-report/SKILL.md)                   | Generate a live Workiva-branded initiative report deck from Jira — status updates, epics, and group summaries across all active TPMO initiatives                                                                        | _"Generate the TPMO initiative report."_                   |
| [tpm-jira-orphan-epics](skills/tpm-jira-orphan-epics/SKILL.md)                   | Find Jira epics that are **not** in any `TPMO` hierarchy by walking `partly makes up` / `is part of` links upward (MCP); HTML report for single project, CSV for multi-project                                          | _"List orphan epics across the preset projects."_          |
| [tpm-jira-program-hierarchy](skills/tpm-jira-program-hierarchy/SKILL.md)         | Maps PMO Jira structure: `TPMO` Initiative -> Capability -> Feature using **is made up of** links (when Jira is connected in your editor); can show an HTML tree, flag gaps, and create or link items after you confirm | _"Show the hierarchy for TPMO-123."_                       |
| [tpm-monday-board-launch-report](skills/tpm-monday-board-launch-report/SKILL.md) | Reads a Monday.com launch board and turns it into per-person reminders you can send                                                                                                                                     | _"Pull the launch board status."_                          |
| [tpm-program-plan](skills/tpm-program-plan/SKILL.md)                             | Builds or refines a program plan: milestones (with M-IDs), Monday.com CSV import, workstreams, RACI, dependencies, and JIRA Initiative/Epic mapping                                                                     | _"Build a program plan from this brief."_                  |
| [tpm-raid-log](skills/tpm-raid-log/SKILL.md)                                     | Creates, triages, or summarizes a RAID log (risks, assumptions, issues, decisions), including mitigations and snippets you can drop into a status report                                                                | _"Triage the RAID log."_                                   |
| [tpm-skill-dashboard](skills/tpm-skill-dashboard/SKILL.md)                       | Builds a searchable HTML catalog of TPM skills on this machine, with favorites, a light/dark toggle, and a GitHub version check                                                                                         | _"Show me the TPM skill dashboard."_                       |
| [tpm-status-report](skills/tpm-status-report/SKILL.md)                           | Drafts or analyzes program status reports: RAG health, executive summary, JIRA Epic progress, Monday.com workstream health                                                                                              | _"Draft this week's status report."_                       |
| [tpm-visualize](skills/tpm-visualize/SKILL.md)                                   | Turns dense ideas, GitHub repos, or TPM artifacts into interactive HTML with diagrams and plain-language explanations for non-technical readers                                                                         | _"Visualize this for a non-technical audience."_           |

---

## Quick Install

Copy and paste **one** of the commands below into your terminal to install or **refresh** the TPM-managed skills for **both** **Claude Code** (`~/.claude/skills/`) and **Cursor** (`~/.cursor/skills/`). Each run uses **`--force`** to replace only the managed `tpm-*`, `tpmo-*`, and `workiva-*` skill folders and to **remove leftover `tpm-*` / `tpmo-*` dest folders** that left the repo (renames and deletions). **`workiva-*` folders are not pruned** — only overwritten when the same skill id is still shipped here. Unrelated skills and native agent definitions are left untouched. Skills work in **every** project you open in either agent after install.

Use **HTTPS** unless you already use **SSH** with GitHub on this machine.

**HTTPS**

```bash
(
  INSTALL_TMP=$(mktemp -d) || exit
  trap 'rm -rf "$INSTALL_TMP"' EXIT
  git clone --depth 1 https://github.com/Workiva/tpm-skills.git "$INSTALL_TMP" \
    && bash "$INSTALL_TMP/scripts/install.sh" --all --force
)
```

<details>
<summary><strong>SSH</strong></summary>

```bash
(
  INSTALL_TMP=$(mktemp -d) || exit
  trap 'rm -rf "$INSTALL_TMP"' EXIT
  git clone --depth 1 git@github.com:Workiva/tpm-skills.git "$INSTALL_TMP" \
    && bash "$INSTALL_TMP/scripts/install.sh" --all --force
)
```

</details>

<details id="alternative-ai-assisted-install">
<summary><strong>AI-assisted install</strong> — click to expand and copy the prompt for Claude Code or Cursor</summary>

Copy the block below and paste it into **Claude Code** or **Cursor**. The AI installs to **both** products by default (same as Quick Install) unless you say you only use one.

```
Install the Workiva TPM skills from github.com/Workiva/tpm-skills into **both**
Cursor (~/.cursor/skills/) and Claude Code (~/.claude/skills/) unless I say I only
use one (then use --cursor or --claude only).

For git clone, prefer https://github.com/Workiva/tpm-skills.git (HTTPS) unless I
already use SSH with GitHub on this machine—same guidance as the README Quick Install.
If I use SSH by default, clone git@github.com:Workiva/tpm-skills.git instead.

Steps:
1. Create a fresh directory with mktemp -d (avoid a fixed /tmp path so reruns and
   concurrent installs do not collide). Shallow-clone (--depth 1) into that directory
   using the HTTPS URL above unless I asked for SSH; if the clone fails, try the other
   URL (HTTPS vs git@github.com:Workiva/tpm-skills.git).
2. From the clone root, run `bash scripts/install.sh --all --force`
   unless I only want one product (--claude or --cursor). `--all --force` matches
   README Quick Install: it refreshes TPM-managed skill folders in both products
   and removes leftover `tpm-*` / `tpmo-*` dest folders that left the repo (renames and deletions; `workiva-*` is not pruned).
3. Remove the temp directory even if clone or install steps fail (so the next run
   does not fail with "already exists").
4. List the installed skills to verify.
5. Show me what skills are available with a brief description
   and an example prompt I can try for each.
```

</details>

---

## Using Skills

Skills activate automatically based on what you ask. To update or reinstall, re-run the [Quick Install](#quick-install) commands above, or expand [AI-assisted install](#alternative-ai-assisted-install) and paste the prompt again. You can also invoke them explicitly with a slash command — `/tpm-status-report`, `/tpm-raid-log`, `/tpm-initiative-report`, `/tpm-critique`, etc. Check install freshness from the skill dashboard (`/tpm-skill-dashboard`).

---

## Code Standards

### Skill structure

Every user-facing skill ships as a self-contained folder under `skills/`:

```
skills/<skill-name>/
├── SKILL.md              # Agent-executable instructions (imperative; length as needed)
├── process-reference.md  # Human-readable companion (full context, templates, failure modes)
└── references/           # Optional: heavy content loaded on demand
```

### Naming conventions

| Item              | Convention                    | Example                |
| ----------------- | ----------------------------- | ---------------------- |
| Skill folder      | `lowercase-kebab-case/`       | `tpm-raid-log/`        |
| Skill file        | Always `SKILL.md`             | `SKILL.md`             |
| Process reference | Always `process-reference.md` | `process-reference.md` |
| Reference files   | `lowercase_snake_case.md`     | `raid_references.md`   |

### SKILL.md requirements

- YAML frontmatter with `name` (matching folder), `description`, `version`, `updated`, `author`, and `tags` (see [CONTRIBUTING.md](CONTRIBUTING.md))
- `name` in frontmatter must match the directory name exactly
- Keep the agent layer scannable; move heavy content to `references/`
- Instructions are imperative (written for the AI to execute, not for a human to read)

### Validation

Run before every PR:

```bash
corepack enable   # once, if pnpm is not already on PATH
pnpm install
pnpm run format
pnpm run lint
pnpm test
bash scripts/sync-shared-assets.sh --check
pnpm validate:skills
```

After `pnpm install`, Husky formats staged JavaScript, markdown, and YAML via Oxfmt at commit time. CI runs `pnpm format` and fails on any resulting diff; run `pnpm run format` locally and commit what it changes. `pnpm validate:skills` is the release gate: it runs `scripts/validate_skills.py --strict-duplicate-triggers` (frontmatter including semver `version` and `updated`, changelog pipe-table row matching version, process-reference pairing, relative links within skill packages, reference naming/linkage, shared-asset sync, duplicate quoted trigger phrases) and `scripts/validate_marketplace.py` (every installable skill is listed in `marketplace.yaml` and resolves to a real package).

---

## Releases

Skills reach the **Workiva AI Marketplace** as an NPM tarball published to Artifactory. Everything is tag-driven; no manual upload step.

| Stage        | Where                             | What happens                                                                                                                                                                  |
| ------------ | --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Validate** | `.github/workflows/validate.yaml` | `pnpm validate:skills` — blocks the release when a skill or `marketplace.yaml` entry is malformed                                                                             |
| **Package**  | `.github/workflows/package.yaml`  | `pnpm pack` builds `workiva-tpm-skills-<version>.tgz` (lifecycle scripts stripped from the packed manifest); `Workiva/gha-store-artifacts` uploads it to Workiva Build (OIDC) |
| **Publish**  | Workiva Build                     | A semver tag push promotes the stored tarball to Artifactory, where the marketplace picks it up                                                                               |

[`ci.yml`](.github/workflows/ci.yml) calls both reusable workflows on pull requests, pushes to `master`, and tag pushes, so packaging is exercised on every PR and only a tag releases.

### Cutting a release

1. Bump `version` in [`package.json`](package.json) (semver) and merge that change to `master`.
2. Tag the merge commit with the same version and push the tag:

   ```bash
   git tag 0.1.0
   git push origin 0.1.0
   ```

3. Watch the `CI` run for that tag: `validate / skills`, then `package / tarball`.
4. Confirm the tarball landed in Artifactory as `workiva-tpm-skills-<version>.tgz`.

What ships is the `files` allowlist in `package.json`: `skills/` (minus the CI-only `skills/ci-review/`) and `marketplace.yaml`. `pnpm pack` flattens the package scope, so `@workiva/tpm-skills` becomes `workiva-tpm-skills-<version>.tgz` — keep the `NPM:` glob in `package.yaml` in step with any package rename.

### Adding a skill to the marketplace

[`marketplace.yaml`](marketplace.yaml) lists the skill directories each marketplace plugin installs. A new skill must be added to a plugin's `skills:` list; `pnpm validate:skills` fails until it is.

---

## Contributing

Start with [CONTRIBUTING.md](CONTRIBUTING.md) to propose, structure, validate, and review a new skill package. It is the canonical replacement for the retired standalone skill-authoring guide.

This is a shared asset. The goal is a library that reflects how Workiva's TPMs run programs — not generic program-management advice.
