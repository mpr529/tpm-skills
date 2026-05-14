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

**CI for this repo:** [`agent-skills/ci-review/SKILL.md`](agent-skills/ci-review/SKILL.md) drives automated AI code review in GitHub Actions only. It lives under **`agent-skills/`** in the repository (not under `.claude/`). Do not copy it into `~/.claude/skills/` or `~/.cursor/skills/` — the [Quick Install](#quick-install) steps skip it on purpose.

Each skill also has a human-readable process reference under [`process-reference/`](./process-reference/) for wikis, training, or copy-paste prompts outside the IDE.

---

## Quick Install

### One-line shell (recommended)

Use **`master`** below, or replace `master` with a **tag or commit** for a pinned install.

Fences use **`javascript`** so GitHub adds syntax coloring; each block is still a normal **shell** line to copy and run.

**Claude Code** (`~/.claude/skills/`):

```javascript
curl -fsSL https://raw.githubusercontent.com/Workiva/tpm-skills/master/scripts/install.sh | bash -s -- --claude
```

**Cursor** (`~/.cursor/skills/`):

```javascript
curl -fsSL https://raw.githubusercontent.com/Workiva/tpm-skills/master/scripts/install.sh | bash -s -- --cursor
```

Re-run the same line to refresh; add `--force` if you changed files locally and want them overwritten.

**Homebrew** (after the formula is published in your tap, for example `workiva/tap`):

```javascript
brew install workiva/tap/tpm-skills && tpm-skills sync --claude
```

```javascript
brew install workiva/tap/tpm-skills && tpm-skills sync --cursor
```

Tap owners: copy [`packaging/homebrew/tpm-skills.rb`](packaging/homebrew/tpm-skills.rb) into the tap repo and update `url` / `sha256` / `version` on each release (see [`packaging/homebrew/README.md`](packaging/homebrew/README.md)).

---

### Alternative: AI-assisted install

Copy the block below and paste it into **Claude Code** or **Cursor**. The AI will ask which tool to install for and handle the rest.

```markdown
Install the Workiva TPM skills from github.com/Workiva/tpm-skills.

Ask me if I want to install for Cursor (~/.cursor/skills/),
Claude Code (~/.claude/skills/), or both.

Steps:
1. Shallow-clone (--depth 1) git@github.com:Workiva/tpm-skills.git to /tmp/tpm-skills-install
   If SSH fails, fall back to https://github.com/Workiva/tpm-skills.git
2. Copy each skill folder from agent-skills/ that contains a SKILL.md
   to the chosen target directory, keeping the folder name intact
   (e.g. agent-skills/tpm-ai-writing → $TARGET/tpm-ai-writing).
   Skip agent-skills/ci-review — it is only for CI AI code review on this
   repository and must not be installed to Cursor or Claude Code.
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

Re-run the **same `curl | bash` line** (with `--force` if needed), or run **`tpm-skills sync --claude`** / **`--cursor`** after `brew upgrade`. You can also **paste the same AI install prompt again**; it will overwrite your local copies with the newest versions from the repo.

An installed update-check skill compares your local version against the repo once per session and prompts you when newer skills are available.

---

## Using Skills

Once installed, skills activate automatically based on what you ask:

| Skill folder | What it does (short) | Try saying… |
|--------------|----------------------|-------------|
| **tpm-ai-writing** | Tightens TPM comms; less AI voice and filler. | *"Tighten this draft for exec review."* |
| **tpm-consensus** | Parallel takes on one decision, then merge agree / disagree / outliers. | *"Run consensus on this decision."* |
| **tpm-critique** | Five-lens review with a prioritized fix list. | *"Critique this before I send."* |
| **tpm-jira-program-hierarchy** | TPMO-style Jira tree, gap audit, or planned creates/links after you confirm. | *"Show the hierarchy for Initiative TPMO-123."* |
| **tpm-monday-board-launch-report** | Launch-board snapshot from Monday (by owner). | *"Pull the launch board status from Monday."* |
| **tpm-program-plan** | Program plan: milestones, RACI, deps, Jira/Monday alignment. | *"Build a program plan from this brief."* |
| **tpm-raid-log** | Create, triage, or summarize RAID. | *"Triage the RAID log."* |
| **tpm-skill-dashboard** | Local HTML index of installed TPM skills. | *"Show me the TPM skill dashboard."* |
| **tpm-skills-update-check** | Nudge to compare install vs latest on GitHub. | *"Are my TPM skills up to date?"* |
| **tpm-status-report** | Weekly status, RAG, Epics, milestones, exec summary. | *"Draft this week's status report."* |
| **tpm-visualize** | Stakeholder-friendly HTML page with diagrams. | *"Visualize this for a non-technical audience."* |

**In Claude Code**, skills are also available as slash commands: `/tpm-status-report`, `/tpm-raid-log`, `/tpm-consensus`, etc.

**In Cursor**, you can reference a skill directly with `@tpm-status-report/SKILL.md`.

---

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for how to propose, draft, and get a new skill reviewed.

This is a shared asset. The goal is a library that reflects how Workiva's TPMs run programs — not generic program-management advice.
