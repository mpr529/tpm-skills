# Workiva TPM Skills

A shared library of AI-ready skill files for Workiva **technical program managers (TPMs)** and the PMO.

Each skill is a structured document that gives an AI the context, frameworks, templates, and decision logic to help you do real TPM work — drafting program status and RAG health, maintaining and triaging RAID logs, synthesizing JIRA and Monday.com inputs, and more. The skills work with **Google Gemini**, **ChatGPT**, **Cursor**, and **Claude Code**.

This repo also ships each capability as a **human-readable process reference** under [`process-reference/`](./process-reference/) for wikis, training, or copy-paste prompts outside the IDE.

---

## What's in here

| Skill | What it helps you do |
|-------|----------------------|
| [tpm-status-report](agent-skills/tpm-status-report/SKILL.md) | Draft and analyze program status reports, RAG health, executive summaries, JIRA Epic progress, Monday.com workstream health |
| [tpm-raid-log](agent-skills/tpm-raid-log/SKILL.md) | Create, triage, and summarize a RAID log — risks, assumptions, issues, decisions — including mitigation plans and status-report summaries |
| [tpm-program-plan](agent-skills/tpm-program-plan/SKILL.md) | Build or refine a program plan — milestones (with M-IDs), Monday.com CSV import, workstreams, RACI, dependencies, JIRA Initiative/Epic mapping |
| [sync-skills-to-user](.cursor/skills/sync-skills-to-user/SKILL.md) | Clone **tpm-skills** from GitHub and copy all skill folders into `~/.cursor/skills/` so TPM skills work in every Cursor project |

**Bootstrap:** With this repo open as your Cursor workspace, the sync skill under `.cursor/skills/` is available so you can run *“Sync skills to my user profile”* without hunting for `SKILL.md` elsewhere.

**Process references (human format):** [program_plan_process.md](process-reference/program_plan_process.md) · [status_reporting_process.md](process-reference/status_reporting_process.md) · [raid_log_process.md](process-reference/raid_log_process.md)

**Authoring standard:** [skill_authoring_skill.md](skill_authoring_skill.md) · Framework views: [tpm_skills_framework.html](tpm_skills_framework.html), [tpm_skill_md_prioritization.html](tpm_skill_md_prioritization.html)

---

## How to use

The core idea is the same regardless of which AI tool you use: **paste the skill content into the conversation or set it up as a persistent instruction.** The skill tells the AI how TPM work is done at Workiva so you don't have to explain it every time.

For the full process doc (prompts, narrative context), open the matching file under `process-reference/`. For agent execution in Cursor or Claude Code, use the `SKILL.md` under `agent-skills/<skill-name>/` (or `.cursor/skills/sync-skills-to-user/SKILL.md` for the install/sync helper).

---

### Cursor *(available to some)*

**First-time setup (takes ~1 minute):**

1. Open **this repo** in Cursor (clone it if you haven't already).
2. In the chat, type: *"Sync skills to my user profile"*
3. Cursor will copy the Workiva TPM skills into your personal Cursor folder.

**That's it.** From then on the skills are available in **every project** you open in Cursor — you don't need this repo open anymore.

**Updating skills:**

When new skills are added or existing ones are updated, open any project in Cursor and type:

> *"Sync skills to my user profile"*

Cursor will pull the latest from GitHub and update your local copies automatically.

**Using skills day-to-day:**

Once synced, ask your question — Cursor will pick the right skill automatically. You can also reference one explicitly, for example: `@agent-skills/tpm-status-report/SKILL.md` or `@agent-skills/tpm-raid-log/SKILL.md`. While working inside this repo before sync, you can use `@.cursor/skills/sync-skills-to-user/SKILL.md` (after sync, use the path Cursor shows under `~/.cursor/skills/` if it differs).

---

### Claude Code *(available to a few)*

1. Open this repo as your project in Claude Code.
2. Claude will use the relevant skill automatically based on what you're working on.
3. Or reference explicitly: *"Using the tpm-status-report skill, draft this week's program health section"* or *"Using the tpm-raid-log skill, triage these RAID entries."*

---

## Skill format

**Agent skill** (`agent-skills/<skill-name>/SKILL.md`):

- **YAML frontmatter** — skill name, description, and trigger phrases so the agent can auto-select the skill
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

---

### Utilization of the Infrastructure Provisioning System (IPS) is recommended.

Management of AWS resources and Helm charts for Kubernetes resources should be done with [workiva.yml](https://github.com/Workiva/wk/blob/master/docs/workiva-yml.md) if possible.

IPS documentation can be found here: https://wiki.atl.workiva.net/pages/viewpage.action?pageId=176753272

### 🚀 Start with the TypeScript Golden Path

If you're building a new TypeScript microfrontend, deliver faster using our
[Golden Path templates](https://frontend.workiva.dev/topics/typescript/golden-paths/delivering-a-new-microfrontend/1-introduction.html)
 — a preconfigured, supported starting point with testing, logging, feature flags, and more wired in.

Questions? Drop into [#support-frontend-dx](https://slack.com/app_redirect?channel=support-frontend-dx) on Slack!
