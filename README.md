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

Each skill is a structured document that gives an AI the context, frameworks, templates, and decision logic to help you do real TPM work: drafting program status and RAG health, maintaining and triaging RAID logs, synthesizing JIRA and Monday.com inputs, and more. Skills are distributed through the **Workiva AI Marketplace** in Cursor and work with **Claude Code** where noted.

---

## Repository Structure

```
tpm-skills/
├── AGENTS.md                # Agent guidance (Cursor, Claude Code, and similar tools)
├── skills/                  # Agent skill packages
│   └── <skill-name>/
│       ├── SKILL.md              # Agent-executable instructions
│       ├── references/           # process-reference.md (human companion doc) and optional detail
│       ├── scripts/              # Optional: the skill's code
│       └── tests/                # The skill's tests
├── assets/                  # Marketplace plugin assets (e.g. logo.png for Cursor)
├── templates/skill/         # Starter package copied by `pnpm run new:skill`
├── scripts/                 # Validation, packaging, scaffolding, and release tooling
│   ├── validate-skills.ts        # Pre-PR validation
│   ├── validate_skills.config.json
│   └── validate-marketplace.ts
├── marketplace.yaml         # Workiva AI Marketplace plugin manifest
├── .cursor/
│   ├── BUGBOT.md                 # Cursor Bugbot PR review rules
│   └── environment.json          # Cloud Agent environment (its install and start scripts sit beside it)
└── .github/
    ├── workflows/                # CI workflows
    ├── scripts/                  # Jira PR ticket helper (TypeScript, Node built-ins only)
    ├── ISSUE_TEMPLATE/           # Skill request and bug report forms
    ├── pull_request_template.md
    ├── CODEOWNERS
    └── zizmor.yml                # zizmor workflow-audit config
```

### Self-contained skill packages

Each folder under `skills/` is a portable package that teaches an AI agent how to perform a specific TPM task. It contains the executable instructions (`SKILL.md`) and a human-readable process reference (`references/process-reference.md`), plus more files under `references/` when detailed supporting material is needed. Persona definitions are reference material, not native Claude Code or Cursor subagent definitions, so they stay inside the skill that uses them.

`tpm-async-standup-threads` needs a Slack MCP in the host (Claude Code today) and stops if none is available.

---

## Skills

| Skill                                                                            | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Try saying...                                                         |
| -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| [tpm-async-standup-threads](skills/tpm-async-standup-threads/SKILL.md)           | Posts one Slack thread-starter per Jira sprint swim lane (needs a Slack MCP)                                                                                                                                                                                                                                                                                                                                                                                                                   | _"Post async standup threads for AIEI to #team-standups."_            |
| [tpm-consensus](skills/tpm-consensus/SKILL.md)                                   | Runs several independent passes over the same strategic or decision question in parallel, then summarizes where the answers agree, where they disagree, and anything that stands out as unusual                                                                                                                                                                                                                                                                                                | _"Run consensus on this decision."_                                   |
| [tpm-critique](skills/tpm-critique/SKILL.md)                                     | Reviews a TPM artifact as if five specialists weighed in (engineering manager, product, UX, executive sponsor, TPM), then blends their input into one prioritized action list                                                                                                                                                                                                                                                                                                                  | _"Critique this before I send."_                                      |
| [tpm-debate](skills/tpm-debate/SKILL.md)                                         | Runs a structured, multi-round discussion between different stakeholder viewpoints, shows you the full thread, lets you steer if you want, and ends with a neutral summary                                                                                                                                                                                                                                                                                                                     | _"Run a debate on this decision."_                                    |
| [tpm-heads-up-onboarding](skills/tpm-heads-up-onboarding/SKILL.md)               | Walks a TPM through getting started with Heads Up: whether an initiative is enrolled, who can enroll it and how, starting a capability ledger, and moving an existing RAID log in as drafts. Read-only                                                                                                                                                                                                                                                                                         | _"How do I get my initiative on Heads Up?"_                           |
| [tpm-heads-up-read](skills/tpm-heads-up-read/SKILL.md)                           | Answers questions about the risks in Heads Up, the Initiative Risk Ledger: what is raised to L1, materialized, stale or missing a next step, for an initiative or capability. Read-only                                                                                                                                                                                                                                                                                                        | _"What is raised to L1 in Heads Up for this initiative?"_             |
| [tpm-heads-up-write](skills/tpm-heads-up-write/SKILL.md)                         | Drafts new risks and changes to existing risks for Heads Up from notes, threads and docs. A person reviews and accepts each draft in Heads Up; nothing reaches the ledger until they do                                                                                                                                                                                                                                                                                                        | _"Draft the Heads Up risks from these sync notes."_                   |
| [tpm-highlights-video](skills/tpm-highlights-video/SKILL.md)                     | Assembles local screen recordings into one Workiva-branded motion reel: animated title, colour section cards, sliding attribution callouts, brand wipes, recap wall, optional synthesized music (HyperFrames + GSAP)                                                                                                                                                                                                                                                                           | _"Make a highlights reel from these recordings."_                     |
| [tpm-initiative-report](skills/tpm-initiative-report/SKILL.md)                   | Generate a live Workiva-branded initiative report deck from Jira: status updates, epics, and group summaries across the curated TPMO initiatives                                                                                                                                                                                                                                                                                                                                               | _"Generate the TPMO initiative report."_                              |
| [tpm-initiative-review-deck](skills/tpm-initiative-review-deck/SKILL.md)         | Builds the bi-weekly initiative review deck for one TPMO initiative from Jira, checks last review's focus against Jira, and builds it as a new Google Slides deck in the Drive folder you give                                                                                                                                                                                                                                                                                                 | _"Generate the initiative review for TPMO-1436 in this Drive folder"_ |
| [tpm-jira-epic-description](skills/tpm-jira-epic-description/SKILL.md)           | Drafts a Scope / Done-when description for a Jira epic (or Purpose / What-belongs-here for a bucket epic) from its child tickets, its parent L2's Scope and its linked docs, with a confidence rating per draft, and writes it only after the owner approves                                                                                                                                                                                                                                   | _"Fill in this epic description for ABC-210."_                        |
| [tpm-jira-hierarchy-scan](skills/tpm-jira-hierarchy-scan/SKILL.md)               | Scans Jira projects for epic hierarchy problems the Initiative Gap Finder does not show (an epic counted twice, siblings split across L2s, closed epics with open tickets, tickets that lost their epic, stale epics), lists the Gap Finder's unclassified and Capability epics with their reasons from `initiative epics`, proposes an L2 for each, and runs a team portfolio audit with a restructure proposal. Read-only except approved relinks                                            | _"Scan the epic hierarchy for ABC and XYZ."_                          |
| [tpm-jira-merged-sweep](skills/tpm-jira-merged-sweep/SKILL.md)                   | Finds Jira tickets stuck in Merged, sorts them by Fix Version (all released → propose Done; mixed, unreleased or none → owner looks), and moves the approved released batch to Done after re-checking each ticket, then verifies                                                                                                                                                                                                                                                               | _"Which ABC tickets are stuck in Merged?"_                            |
| [tpm-jira-park-epic](skills/tpm-jira-park-epic/SKILL.md)                         | Parks a Jira epic the team wants eventually but is not funding now: sets it Inactive, keeps its tickets, links it to the L2 it would land under, and adds a parked note, after a dry run you approve. Also unparks one                                                                                                                                                                                                                                                                         | _"Park ABC-412, revisit at Q2 planning."_                             |
| [tpm-monday-board-launch-report](skills/tpm-monday-board-launch-report/SKILL.md) | Reads a Monday.com launch board and produces a status report grouped by assignee (in progress, past due, and upcoming items with links), with a block you can paste to each owner                                                                                                                                                                                                                                                                                                              | _"Pull the launch board status."_                                     |
| [tpm-pillar-review-deck](skills/tpm-pillar-review-deck/SKILL.md)                 | Builds a Pillar Review deck in Google Slides from the standard template: launches since the last review with data and feedback, a board roadmap check against the monthly BoD update, key efforts by solution, previous actions, three key topics (drafted from prep-meeting transcripts and decks when the TPM picks them, else prompts), product review rollup, demo candidates, and an L1/L2 appendix, in short scannable slides; updates a deck it built in place, keeping the TPM's edits | _"Build the Sustainability pillar review deck for Dec 2."_            |
| [tpm-pillar-review-expert](skills/tpm-pillar-review-expert/SKILL.md)             | Answers questions about Pillar Reviews from a bundled snapshot of decks and meeting notes plus a live Drive check: decisions, open actions and asks, cross-pillar dependencies, and what to raise with leadership; refreshes its own snapshot on request                                                                                                                                                                                                                                       | _"What was decided in the Sustainability pillar review?"_             |
| [tpm-program-plan](skills/tpm-program-plan/SKILL.md)                             | Builds or refines a program plan: milestones (with M-IDs), Monday.com CSV import, workstreams, RACI, dependencies, and JIRA Initiative/Epic mapping                                                                                                                                                                                                                                                                                                                                            | _"Build a program plan from this brief."_                             |
| [tpm-raid-log](skills/tpm-raid-log/SKILL.md)                                     | Creates, triages, or summarizes a RAID log (risks, assumptions, issues, decisions), including mitigations and snippets you can drop into a status report                                                                                                                                                                                                                                                                                                                                       | _"Triage the RAID log."_                                              |
| [tpm-release-announcements](skills/tpm-release-announcements/SKILL.md)           | Drafts internal Slack Coming Soon and Release Announcement messages from PM release notes and the AI PDLC repo, in the standard Tech PMO template (never posts)                                                                                                                                                                                                                                                                                                                                | _"Draft a release announcement for this project."_                    |
| [tpm-sprint-review-slide](skills/tpm-sprint-review-slide/SKILL.md)               | Builds a one-slide sprint review in Google Slides: each sprint goal beside its result and progress, anchored to the TPMO L1/L2 the sprint's epics roll up to                                                                                                                                                                                                                                                                                                                                   | _"Build the sprint review slide for the CUBE team."_                  |
| [tpm-status-report](skills/tpm-status-report/SKILL.md)                           | Drafts or analyzes program status reports: RAG health, executive summary, JIRA Epic progress, Monday.com workstream health                                                                                                                                                                                                                                                                                                                                                                     | _"Draft this week's status report."_                                  |

---

## Contributing

Start with [CONTRIBUTING.md](CONTRIBUTING.md) to propose, structure, validate, and review a new skill package.

This is a shared asset. The goal is a library that reflects how Workiva's TPMs run programs, not generic program-management advice.

## License

Licensed under [MIT](LICENSE) by TPM Skills contributors.
