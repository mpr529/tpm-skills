# Workiva TPM Skills

A shared library of AI-ready skill files for Workiva **technical program managers (TPMs)** and the PMO.

Each skill is a structured document that gives an AI the context, frameworks, templates, and decision logic to help you do real TPM work: drafting program status and RAG health, maintaining and triaging RAID logs, synthesizing JIRA and Monday.com inputs, and more. The skills work with **Google Gemini**, **ChatGPT**, **Cursor**, and **Claude Code**.

This repo also ships each capability as a **human-readable process reference** under [`process-reference/`](./process-reference/) for wikis, training, or copy-paste prompts outside the IDE.

---

## What's in here

| Skill | What it helps you do |
|-------|----------------------|
| [tpm-status-report](agent-skills/tpm-status-report/SKILL.md) | Draft and analyze program status reports, RAG health, executive summaries, JIRA Epic progress, Monday.com workstream health |
| [tpm-raid-log](agent-skills/tpm-raid-log/SKILL.md) | Create, triage, and summarize a RAID log (risks, assumptions, issues, decisions) including mitigation plans and status-report summaries |
| [tpm-program-plan](agent-skills/tpm-program-plan/SKILL.md) | Build or refine a program plan: milestones (with M-IDs), Monday.com CSV import, workstreams, RACI, dependencies, JIRA Initiative/Epic mapping |
| [tpm-jira-program-hierarchy](agent-skills/tpm-jira-program-hierarchy/SKILL.md) | PMO Jira hierarchy: `TPMO` Initiative → Capability → Feature via **is made up of** links (MCP); HTML tree, gap audit, create/link after confirmation |
| [tpm-ai-writing](agent-skills/tpm-ai-writing/SKILL.md) | Revise AI-assisted TPM comms for a natural voice; cut filler, banned terms, and LLM-default phrasing without inventing facts |
| [tpm-monday-board-launch-report](agent-skills/tpm-monday-board-launch-report/SKILL.md) | Read monday launch board and produce per-person reminder outputs for sending |
| [tpm-skills-update-check](agent-skills/tpm-skills-update-check/SKILL.md) | Checks whether installed TPM skills are up to date and offers to re-run the install |
| [tpm-consensus](agent-skills/tpm-consensus/SKILL.md) | Stochastic multi-agent consensus: parallel analyses (N≤5, default 3), aggregate mode, splits, and outliers for decisions and strategic questions |

**Process references (human format):** [program_plan_process.md](process-reference/program_plan_process.md) · [status_reporting_process.md](process-reference/status_reporting_process.md) · [raid_log_process.md](process-reference/raid_log_process.md) · [improve_ai_writing_prompt.md](process-reference/improve_ai_writing_prompt.md) · [jira_program_hierarchy_process.md](process-reference/jira_program_hierarchy_process.md) · [tpm_consensus_process.md](process-reference/tpm_consensus_process.md)

**Authoring standard:** [skill_authoring_skill.md](skill_authoring_skill.md) · Framework views: [tpm_skills_framework.html](tpm_skills_framework.html), [tpm_skill_md_prioritization.html](tpm_skill_md_prioritization.html)

---

## Quick Install

Copy the block below and paste it into **Claude Code** or **Cursor**. The AI will ask which tool to install for and handle the rest.

```
Install the Workiva TPM skills from github.com/Workiva/tpm-skills.

Ask me if I want to install for Cursor (~/.cursor/skills/),
Claude Code (~/.claude/skills/), or both.

Steps:
1. Shallow-clone (--depth 1) git@github.com:Workiva/tpm-skills.git to /tmp/tpm-skills-install
   If SSH fails, fall back to https://github.com/Workiva/tpm-skills.git
2. Copy each skill folder from agent-skills/ that contains a SKILL.md
   to the chosen target directory(ies)
3. Write a .tpm-skills-manifest.json in each target directory with
   the install date and list of installed skills
4. Remove the temp clone
5. List the installed skills to verify
6. Show me what skills are available with a brief description
   and an example prompt I can try for each
```

After install, skills are available in **every project**. No need to re-install per project.

---

## Updating Skills

To get the latest skills, **paste the same install prompt again**. It will overwrite your local copies with the newest versions from the repo.

An installed update-check skill compares your local version against the repo once per session and prompts you when newer skills are available.

---

## Using Skills

Once installed, skills activate automatically based on what you ask:

| Try saying… | Skill that activates |
|-------------|---------------------|
| *"Draft this week's status report"* | tpm-status-report |
| *"Triage the RAID log"* | tpm-raid-log |
| *"Run consensus on this decision"* | tpm-consensus |
| *"Build a program plan from this brief"* | tpm-program-plan |
| *"Tighten up this draft for exec review"* | tpm-ai-writing |
| *"Pull the launch board status from Monday"* | tpm-monday-board-launch-report |

**In Claude Code**, skills are also available as slash commands: `/tpm-status-report`, `/tpm-raid-log`, `/tpm-consensus`, etc.

**In Cursor**, you can reference a skill directly with `@tpm-status-report/SKILL.md`.

For the full process doc (prompts, narrative context), open the matching file under `process-reference/`.

---

## Skill format

**Agent skill** (`agent-skills/<skill-name>/SKILL.md`):

- **YAML frontmatter** — skill name, description, version, and trigger phrases so the agent can auto-select the skill
- **Task detection** — which workflow to run from the user's intent
- **Key definitions & quality rules** — non-negotiables for TPM outputs
- **Task instructions** — imperative steps the agent follows
- **Reference material** — pointer to detailed schemas, criteria tables, tooling mappings, and failure modes in `references/`

**Process reference** (`process-reference/*.md`):

- Full context for humans: purpose, templates, prompts, and operational detail aligned with the same capability

---

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for how to propose, draft, and get a new skill reviewed.

This is a shared asset. The goal is a library that reflects how Workiva's TPMs run programs — not generic program-management advice.
