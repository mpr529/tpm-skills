# Workiva TPM Skills

A shared library of AI-ready skill files for Workiva **technical program managers (TPMs)** and the PMO.

Each skill is a structured document that gives an AI the context, frameworks, templates, and decision logic to help you do real TPM work: drafting program status and RAG health, maintaining and triaging RAID logs, synthesizing JIRA and Monday.com inputs, and more. The skills work with **Google Gemini**, **ChatGPT**, **Cursor**, and **Claude Code**.

---

## What's in here

| Skill | What it helps you do |
|-------|----------------------|
| [tpm-ai-writing](agent-skills/tpm-ai-writing/SKILL.md) | Revise AI-assisted TPM comms for a natural voice; cut filler, banned terms, and LLM-default phrasing without inventing facts |
| [tpm-consensus](agent-skills/tpm-consensus/SKILL.md) | Stochastic multi-agent consensus: parallel analyses (N≤5, default 3), aggregate mode, splits, and outliers for decisions and strategic questions |
| [tpm-critique](agent-skills/tpm-critique/SKILL.md) | Review any TPM artifact through five expert personas (EM, PM, UX, VP/Sponsor, TPM); cross-persona synthesis and a prioritized action list |
| [tpm-jira-program-hierarchy](agent-skills/tpm-jira-program-hierarchy/SKILL.md) | PMO Jira hierarchy: `TPMO` Initiative → Capability → Feature via **is made up of** links (MCP); HTML tree, gap audit, create/link after confirmation |
| [tpm-monday-board-launch-report](agent-skills/tpm-monday-board-launch-report/SKILL.md) | Read monday launch board and produce per-person reminder outputs for sending |
| [tpm-program-plan](agent-skills/tpm-program-plan/SKILL.md) | Build or refine a program plan: milestones (with M-IDs), Monday.com CSV import, workstreams, RACI, dependencies, JIRA Initiative/Epic mapping |
| [tpm-raid-log](agent-skills/tpm-raid-log/SKILL.md) | Create, triage, and summarize a RAID log (risks, assumptions, issues, decisions) including mitigation plans and status-report summaries |
| [tpm-skill-dashboard](agent-skills/tpm-skill-dashboard/SKILL.md) | Generate an interactive HTML dashboard of installed TPM skills with search, version checks against the repo, and quick-start guidance |
| [tpm-skills-update-check](agent-skills/tpm-skills-update-check/SKILL.md) | Checks whether installed TPM skills are up to date and offers to re-run the install |
| [tpm-status-report](agent-skills/tpm-status-report/SKILL.md) | Draft and analyze program status reports, RAG health, executive summaries, JIRA Epic progress, Monday.com workstream health |
| [tpm-visualize](agent-skills/tpm-visualize/SKILL.md) | Transform complex ideas, GitHub repos, or TPM artifacts into interactive HTML pages with diagrams and plain-language explanations for non-technical audiences |

Each skill also has a human-readable process reference under [`process-reference/`](./process-reference/) for wikis, training, or copy-paste prompts outside the IDE.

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
   to the chosen target directory, keeping the folder name intact
   (e.g. agent-skills/tpm-ai-writing → $TARGET/tpm-ai-writing)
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

| Skill folder | What it does (short) | Example prompt |
|--------------|----------------------|----------------|
| **tpm-ai-writing** | Tightens TPM comms; removes “AI voice,” banned terms, filler. | **Revision pass** for an exec audience—de-AI this draft: *[paste markdown]* |
| **tpm-consensus** | Runs parallel analyses (N≤5), then consensus / splits / outliers. | **Stochastic consensus**, N=3: Go/no-go on slipping launch 2 weeks vs cutting scope. Facts: *[paste]* |
| **tpm-critique** | 5-persona review (EM, PM, UX, VP, TPM) + synthesis + action list. | **/tpm-critique** — gut-check this status report before I send: *[paste or file path]* |
| **tpm-jira-program-hierarchy** | TPMO Initiative → Capability/Feature tree via Jira MCP; HTML / gap audit / create+link. | **Jira hierarchy HTML** for Initiative **TPMO-123**; open the export when ready. |
| **tpm-monday-board-launch-report** | Monday **user-monday** MCP: in progress, past due, upcoming by owner. | **Monday launch board report** for board title ~`Customize Workiva Launch`; today = **YYYY-MM-DD**. |
| **tpm-program-plan** | Program plan: milestones, RACI, deps, Jira/Monday mapping, CSV. | **Draft a program plan** from this charter: *[paste]*. Target GA window: Q4. |
| **tpm-raid-log** | RAID create/triage/summarize for status / closeout. | **Triage this RAID log** and flag anything that meets escalation rules: *[paste]* |
| **tpm-skill-dashboard** | Static HTML dashboard of installed TPM skills + update hint. | Generate the **TPM skill dashboard** for **Cursor**; run `python3` on `references/generate_dashboard.py` with `~/.cursor/skills`. |
| **tpm-skills-update-check** | Compares manifest `source_commit` to `git ls-remote` on the repo. | **Check if my TPM skills are outdated** against `Workiva/tpm-skills`. |
| **tpm-status-report** | Weekly status, RAG, Jira Epics, Monday streams, exec summary. | **Draft this week’s status report** for Initiative **[KEY]**: *[paste Epic summary, milestones, RAID]*. |
| **tpm-visualize** | Branded HTML explainer with Mermaid for stakeholders. | **Visualize for execs**: *[paste concept]*. Audience: non-technical; title: … |

**In Claude Code**, skills are also available as slash commands: `/tpm-status-report`, `/tpm-raid-log`, `/tpm-consensus`, etc.

**In Cursor**, you can reference a skill directly with `@tpm-status-report/SKILL.md`.

---

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for how to propose, draft, and get a new skill reviewed.

This is a shared asset. The goal is a library that reflects how Workiva's TPMs run programs — not generic program-management advice.
