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
| [tpm-ai-writing](agent-skills/tpm-ai-writing/SKILL.md) | Revise AI-assisted TPM comms for a natural voice — cut filler, banned terms, and LLM-default phrasing without inventing facts |
| [tpm-monday-launch-reminders](agent-skills/tpm-monday-board-launch-report/SKILL.md) | Read monday launch board and produce per-person reminder outputs for sending |
| [sync-skills-to-user](.cursor/skills/sync-skills-to-user/SKILL.md) | Clone **tpm-skills** from GitHub and copy all skill folders into `~/.cursor/skills/` so TPM skills work in every Cursor project |

**Bootstrap:** With this repo open as your Cursor workspace, the sync skill under `.cursor/skills/` is available so you can run *“Sync skills to my user profile”* without hunting for `SKILL.md` elsewhere.

**Process references (human format):** [program_plan_process.md](process-reference/program_plan_process.md) · [status_reporting_process.md](process-reference/status_reporting_process.md) · [raid_log_process.md](process-reference/raid_log_process.md) · [improve_ai_writing_prompt.md](process-reference/improve_ai_writing_prompt.md)

**Authoring standard:** [skill_authoring_skill.md](skill_authoring_skill.md) · Framework views: [tpm_skills_framework.html](tpm_skills_framework.html), [tpm_skill_md_prioritization.html](tpm_skill_md_prioritization.html)

---

## How to use

The core idea is the same regardless of which AI tool you use: **paste the skill content into the conversation or set it up as a persistent instruction.** The skill tells the AI how TPM work is done at Workiva so you don't have to explain it every time.

For the full process doc (prompts, narrative context), open the matching file under `process-reference/`. For agent execution in Cursor or Claude Code, use the `SKILL.md` under `agent-skills/<skill-name>/` (or `.cursor/skills/sync-skills-to-user/SKILL.md` for the install/sync helper).

---

### Cursor *(available to some)*

New users: follow the steps below once to copy every skill from **tpm-skills** into your **user** skills folder (`~/.cursor/skills/` on macOS/Linux). After that, skills work in **any** Cursor project; you do not need this repo open for day-to-day work.

#### Prerequisites

- **Git** and access to clone **`Workiva/tpm-skills`** (private repo — use org SSO / credentials as required).
- **SSH to GitHub** configured for `git@github.com` (the sync skill clones over SSH). Use HTTPS for your initial clone if your org prefers it; the agent still uses SSH when running the sync from the skill definition.
- **Cursor** with **Agent Skills** enabled (same setup your team uses when syncing skills to your profile).

#### 1. Clone this repository

```bash
git clone git@github.com:Workiva/tpm-skills.git
cd tpm-skills
```

#### 2. Open the repo in Cursor

Open the **`tpm-skills`** folder as the workspace (**File → Open Folder…**, or `cursor .` from that directory).

The bootstrap skill lives at [`.cursor/skills/sync-skills-to-user/SKILL.md`](.cursor/skills/sync-skills-to-user/SKILL.md), so Cursor can load it when this repository is the project root.

#### 3. Run sync (first time)

In **Chat**, either:

- Ask in plain language, e.g. *“Sync skills to my user profile”* or *“Install Workiva TPM skills into Cursor”*, **or**
- Reference the bootstrap skill explicitly, e.g. `@.cursor/skills/sync-skills-to-user/SKILL.md`, and ask it to run the sync.

The agent should clone **`Workiva/tpm-skills`** (shallow clone to a temp directory), then copy each skill folder that contains a **`SKILL.md`** into **`~/.cursor/skills/`** — including packages under **`agent-skills/`** and **`sync-skills-to-user`** under **`.cursor/skills/`**.

#### 4. Confirm it worked

In a terminal:

```bash
ls ~/.cursor/skills
```

You should see directories such as **`tpm-status-report`**, **`tpm-raid-log`**, **`tpm-program-plan`**, **`tpm-ai-writing`**, and **`sync-skills-to-user`**, each with a **`SKILL.md`**.

#### 5. Use skills in any project

Open **another** repository (or stay in **tpm-skills**). Ask normally — Cursor can match skills from their descriptions and triggers (e.g. *“Draft this week’s status report”*, *“Triage the RAID log”*, *“Build a program plan from this brief”*).

To target a skill directly, use **`@`** with the path Cursor shows for the synced skill under **`~/.cursor/skills`** (for example `@tpm-status-report/SKILL.md` if that is how your client lists user skills).

#### 6. Update skills after the repo changes

From **any** project, run sync again, e.g. *“Sync skills to my user profile.”* That re-clones **`Workiva/tpm-skills`** and refreshes the matching folders under **`~/.cursor/skills/`**.

#### Troubleshooting

- **Clone / permission errors:** Check VPN, GitHub access, and SSH (`ssh -T git@github.com`).
- **Skill does not activate:** Use **`@…/SKILL.md`** on the copy under **`~/.cursor/skills`**, or confirm your Cursor settings allow **user** skills.
- **Org-specific Cursor policy:** Internal docs may override paths or toggles — align with your team if anything above differs.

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
