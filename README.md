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
| [tpm-ai-writing](agent-skills/tpm-ai-writing/SKILL.md) | Revise AI-assisted TPM comms for a natural voice; cut filler, banned terms, and LLM-default phrasing without inventing facts | *"Tighten this draft for exec review."* |
| [tpm-consensus](agent-skills/tpm-consensus/SKILL.md) | Stochastic multi-agent consensus: parallel analyses (N≤5, default 3), aggregate mode, splits, and outliers for decisions and strategic questions | *"Run consensus on this decision."* |
| [tpm-debate](agent-skills/tpm-debate/SKILL.md) | Multi-round adversarial debate: N personas discuss a topic for R rounds with full transcript visibility, optional user steering, and a neutral synthesizer pass | *"Run a debate on this decision."* |
| [tpm-critique](agent-skills/tpm-critique/SKILL.md) | Review any TPM artifact through five expert personas (EM, PM, UX, VP/Sponsor, TPM); cross-persona synthesis and a prioritized action list | *"Critique this before I send."* |
| [tpm-jira-orphan-epics](agent-skills/tpm-jira-orphan-epics/SKILL.md) | Find Jira epics that are **not** in any `TPMO` hierarchy by walking `partly makes up` / `is part of` links upward (MCP); HTML report for single project, CSV for multi-project | *"List orphan epics across the preset projects."* |
| [tpm-jira-program-hierarchy](agent-skills/tpm-jira-program-hierarchy/SKILL.md) | PMO Jira hierarchy: `TPMO` Initiative → Capability → Feature via **is made up of** links (MCP); HTML tree, gap audit, create/link after confirmation | *"Show the hierarchy for TPMO-123."* |
| [tpm-monday-board-launch-report](agent-skills/tpm-monday-board-launch-report/SKILL.md) | Read monday launch board and produce per-person reminder outputs for sending | *"Pull the launch board status."* |
| [tpm-program-plan](agent-skills/tpm-program-plan/SKILL.md) | Build or refine a program plan: milestones (with M-IDs), Monday.com CSV import, workstreams, RACI, dependencies, JIRA Initiative/Epic mapping | *"Build a program plan from this brief."* |
| [tpm-raid-log](agent-skills/tpm-raid-log/SKILL.md) | Create, triage, or summarize a RAID log (risks, assumptions, issues, decisions) including mitigation plans and status-report summaries | *"Triage the RAID log."* |
| [tpm-skill-dashboard](agent-skills/tpm-skill-dashboard/SKILL.md) | Generate an interactive HTML dashboard of installed TPM skills with search, version checks against the repo, and quick-start guidance | *"Show me the TPM skill dashboard."* |
| [tpm-skills-update-check](agent-skills/tpm-skills-update-check/SKILL.md) | Checks whether installed TPM skills are up to date and offers to re-run the install | *"Are my TPM skills up to date?"* |
| [tpm-status-report](agent-skills/tpm-status-report/SKILL.md) | Draft and analyze program status reports, RAG health, executive summaries, JIRA Epic progress, Monday.com workstream health | *"Draft this week's status report."* |
| [tpm-visualize](agent-skills/tpm-visualize/SKILL.md) | Transform complex ideas, GitHub repos, or TPM artifacts into interactive HTML pages with diagrams and plain-language explanations for non-technical audiences | *"Visualize this for a non-technical audience."* |
| [tpmo-initiative-report](agent-skills/tpmo-initiative-report/SKILL.md) | Generate a live Workiva-branded initiative report deck from Jira — status updates, epics, and group summaries across all active TPMO initiatives | *"Generate the TPMO initiative report."* |

> 💡 Each skill also has a human-readable reference under [`process-reference/`](./process-reference/) for wikis, training, or prompts outside the IDE.

**CI for this repo:** [`agent-skills/ci-review/SKILL.md`](agent-skills/ci-review/SKILL.md) drives automated AI code review in GitHub Actions only. Do not copy it into `~/.claude/skills/` or `~/.cursor/skills/` — the [Quick Install](#quick-install) steps skip it on purpose.

---

## 🚀 Quick Install

Copy and paste **one** of the commands below into your terminal to install the skills for your editor. You only need to do this once—afterward, they work in **every** project you open in the agent you selected.

Pick the section for the tool you use. Use **HTTPS** unless you already use **SSH** with GitHub on this machine.

**Claude Code - HTTPS**

```bash
INSTALL_TMP=$(mktemp -d) \
  && git clone --depth 1 https://github.com/Workiva/tpm-skills.git "$INSTALL_TMP" \
  && bash "$INSTALL_TMP/scripts/install.sh" --claude \
  ; rm -rf "$INSTALL_TMP"  # always clean up, even on failure
```

<details>
<summary><strong>Claude Code - SSH</strong></summary>

```bash
INSTALL_TMP=$(mktemp -d) \
  && git clone --depth 1 git@github.com:Workiva/tpm-skills.git "$INSTALL_TMP" \
  && bash "$INSTALL_TMP/scripts/install.sh" --claude \
  ; rm -rf "$INSTALL_TMP"  # always clean up, even on failure
```

</details>

<hr>

**Cursor - HTTPS**

```bash
INSTALL_TMP=$(mktemp -d) \
  && git clone --depth 1 https://github.com/Workiva/tpm-skills.git "$INSTALL_TMP" \
  && bash "$INSTALL_TMP/scripts/install.sh" --cursor \
  ; rm -rf "$INSTALL_TMP"  # always clean up, even on failure
```

<details>
<summary><strong>Cursor - SSH</strong></summary>

```bash
INSTALL_TMP=$(mktemp -d) \
  && git clone --depth 1 git@github.com:Workiva/tpm-skills.git "$INSTALL_TMP" \
  && bash "$INSTALL_TMP/scripts/install.sh" --cursor \
  ; rm -rf "$INSTALL_TMP"  # always clean up, even on failure
```

</details>

<details id="alternative-ai-assisted-install">
<summary><strong>AI-assisted install</strong> — click to expand and copy the prompt for Claude Code or Cursor</summary>

Copy the block below and paste it into **Claude Code** or **Cursor**. The AI will ask which tool to install for and handle the rest.

```
Install the Workiva TPM skills from github.com/Workiva/tpm-skills.

Ask me if I want to install for Cursor (~/.cursor/skills/),
Claude Code (~/.claude/skills/), or both.

For git clone, prefer https://github.com/Workiva/tpm-skills.git (HTTPS) unless I
already use SSH with GitHub on this machine—same guidance as the README Quick Install.
If I use SSH by default, clone git@github.com:Workiva/tpm-skills.git instead.

Steps:
1. Create a fresh directory with mktemp -d (avoid a fixed /tmp path so reruns and
   concurrent installs do not collide). Shallow-clone (--depth 1) into that directory
   using the HTTPS URL above unless I asked for SSH; if the clone fails, try the other
   URL (HTTPS vs git@github.com:Workiva/tpm-skills.git).
2. Copy each skill folder from agent-skills/ that contains a SKILL.md
   to the chosen target directory, keeping the folder name intact
   (e.g. agent-skills/tpm-ai-writing → $TARGET/tpm-ai-writing).
   Skip agent-skills/ci-review — it is only for CI AI code review on this
   repository and must not be installed to Cursor or Claude Code.
3. Write a .tpm-skills-manifest.json in each target directory with
   the install date, the GitHub `source_commit` SHA when resolvable, repo ref,
   and list of installed skills.
4. Remove the temp directory even if clone or copy steps fail (so the next run
   does not fail with "already exists").
5. List the installed skills to verify.
6. Show me what skills are available with a brief description
   and an example prompt I can try for each.
```

</details>

---

## 💬 Using Skills

Skills activate automatically based on what you ask. To update or reinstall, re-run the [Quick Install](#quick-install) commands above, or expand [AI-assisted install](#alternative-ai-assisted-install) and paste the prompt again. You can also invoke them explicitly with a slash command — `/tpm-status-report`, `/tpm-raid-log`, `/tpm-critique`, etc.

---

## 🤝 Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for how to propose, draft, and get a new skill reviewed.

This is a shared asset. The goal is a library that reflects how Workiva's TPMs run programs — not generic program-management advice.
