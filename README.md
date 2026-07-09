<div align="center">

[![TPM Skills](https://img.shields.io/badge/TPM%20SKILLS-0052CC?style=for-the-badge&logo=bookstack&logoColor=white)](agent-skills/)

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

## ✨ Skills

| Skill | What it does | Try saying… |
|-------|-------------|-------------|
| [tpm-ai-writing](agent-skills/tpm-ai-writing/SKILL.md) | Tightens TPM drafts so they sound human: trims filler and default "AI voice," drops banned terms, and does not invent facts | *"Tighten this draft for exec review."* |
| [tpm-consensus](agent-skills/tpm-consensus/SKILL.md) | Runs several independent passes over the same strategic or decision question in parallel, then summarizes where the answers agree, where they disagree, and anything that stands out as unusual | *"Run consensus on this decision."* |
| [tpm-debate](agent-skills/tpm-debate/SKILL.md) | Runs a structured, multi-round discussion between different stakeholder viewpoints, shows you the full thread, lets you steer if you want, and ends with a neutral summary | *"Run a debate on this decision."* |
| [tpm-critique](agent-skills/tpm-critique/SKILL.md) | Reviews a TPM artifact as if five specialists weighed in (engineering manager, product, UX, executive sponsor, TPM), then blends their input into one prioritized action list | *"Critique this before I send."* |
| [tpm-jira-orphan-epics](agent-skills/tpm-jira-orphan-epics/SKILL.md) | Find Jira epics that are **not** in any `TPMO` hierarchy by walking `partly makes up` / `is part of` links upward (MCP); HTML report for single project, CSV for multi-project | *"List orphan epics across the preset projects."* |
| [tpm-jira-program-hierarchy](agent-skills/tpm-jira-program-hierarchy/SKILL.md) | Maps PMO Jira structure: `TPMO` Initiative → Capability → Feature using **is made up of** links (when Jira is connected in your editor); can show an HTML tree, flag gaps, and create or link items after you confirm | *"Show the hierarchy for TPMO-123."* |
| [tpm-monday-board-launch-report](agent-skills/tpm-monday-board-launch-report/SKILL.md) | Reads a Monday.com launch board and turns it into per-person reminders you can send | *"Pull the launch board status."* |
| [tpm-program-plan](agent-skills/tpm-program-plan/SKILL.md) | Builds or refines a program plan: milestones (with M-IDs), Monday.com CSV import, workstreams, RACI, dependencies, and JIRA Initiative/Epic mapping | *"Build a program plan from this brief."* |
| [tpm-raid-log](agent-skills/tpm-raid-log/SKILL.md) | Creates, triages, or summarizes a RAID log (risks, assumptions, issues, decisions), including mitigations and snippets you can drop into a status report | *"Triage the RAID log."* |
| [tpm-skill-dashboard](agent-skills/tpm-skill-dashboard/SKILL.md) | Builds a searchable HTML page of the TPM skills on your machine, checks them against the GitHub repo, and surfaces quick-start tips | *"Show me the TPM skill dashboard."* |
| [tpm-skills-update-check](agent-skills/tpm-skills-update-check/SKILL.md) | Tells you whether your installed TPM skills match the latest from the repo and can walk you through reinstalling | *"Are my TPM skills up to date?"* |
| [tpm-status-report](agent-skills/tpm-status-report/SKILL.md) | Drafts or analyzes program status reports: RAG health, executive summary, JIRA Epic progress, Monday.com workstream health | *"Draft this week's status report."* |
| [tpm-visualize](agent-skills/tpm-visualize/SKILL.md) | Turns dense ideas, GitHub repos, or TPM artifacts into interactive HTML with diagrams and plain-language explanations for non-technical readers | *"Visualize this for a non-technical audience."* |
| [tpmo-initiative-report](agent-skills/tpmo-initiative-report/SKILL.md) | Generate a live Workiva-branded initiative report deck from Jira — status updates, epics, and group summaries across all active TPMO initiatives | *"Generate the TPMO initiative report."* |

> 💡 Each skill also has a human-readable reference under [`process-reference/`](./process-reference/) for wikis, training, or prompts outside the IDE.

---

## 🚀 Quick Install

**Claude Code**

```bash
curl -fsSL https://raw.githubusercontent.com/Workiva/tpm-skills/master/scripts/install.sh | bash -s -- --claude
```

**Cursor**

```bash
curl -fsSL https://raw.githubusercontent.com/Workiva/tpm-skills/master/scripts/install.sh | bash -s -- --cursor
```

<details id="alternative-ai-assisted-install">
<summary><strong>AI-assisted install</strong> — click to expand and copy the prompt for Claude Code or Cursor</summary>

Copy the block below and paste it into **Claude Code** or **Cursor**. The AI will ask which tool to install for and handle the rest.

```
Install the Workiva TPM skills from github.com/Workiva/tpm-skills.

Ask me if I want to install for Cursor (~/.cursor/skills/),
Claude Code (~/.claude/skills/), or both.

Steps:
1. Shallow-clone (--depth 1) git@github.com:Workiva/tpm-skills.git to /tmp/tpm-skills-install.
   If SSH fails, fall back to https://github.com/Workiva/tpm-skills.git.
2. Copy each skill folder from agent-skills/ that contains a SKILL.md
   to the chosen target directory, keeping the folder name intact
   (e.g. agent-skills/tpm-ai-writing → $TARGET/tpm-ai-writing).
   Skip agent-skills/ci-review — it is only for CI AI code review on this
   repository and must not be installed to Cursor or Claude Code.
3. Write a .tpm-skills-manifest.json in each target directory with
   the install date and list of installed skills.
4. Remove the temp clone.
5. List the installed skills to verify.
6. Show me what skills are available with a brief description
   and an example prompt I can try for each.
```

</details>

After install, skills are available in **every project** — no re-install needed per project. To update, paste the same prompt again.

---

## 💬 Using Skills

Skills activate automatically based on what you ask. To update or reinstall, re-run the [Quick Install](#quick-install) commands above, or expand [AI-assisted install](#alternative-ai-assisted-install) and paste the prompt again. You can also invoke them explicitly with a slash command — `/tpm-status-report`, `/tpm-raid-log`, `/tpm-critique`, etc.

---

## 🤝 Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for how to propose, draft, and get a new skill reviewed.

This is a shared asset. The goal is a library that reflects how Workiva's TPMs run programs — not generic program-management advice.
