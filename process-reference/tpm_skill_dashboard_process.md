# TPM Skill Dashboard — Process Reference

> **Format:** TPM Process Reference (prompt-template / wiki variant)
> For the Claude Code / Cursor / Claude Desktop agent skill version, see `agent-skills/tpm-skill-dashboard/SKILL.md`

## Overview

The TPM Skill Dashboard generates an interactive HTML page that displays all installed TPM skills as a visual, searchable card grid. It helps users discover what skills are available, understand what each skill does, and check whether their skills are up to date. The dashboard works in both Claude Code and Cursor — it asks the user which environment they're in, then scans the appropriate skills directory.

## How to Use

Invoke the dashboard using any of these approaches:

**In Claude Code:**
- Type `/tpm-skill-dashboard` as a slash command
- Say: "Show me my installed TPM skills as an interactive dashboard"
- Say: "What TPM skills do I have?"
- Say: "Open the skill dashboard"

**In Cursor:**
- Type `/tpm-skill-dashboard` as a slash command
- Say: "Show me my installed TPM skills"
- Say: "Open the skill dashboard"

The dashboard asks which environment you're using (Claude Code or Cursor), then scans the correct skills directory (`~/.claude/skills/` for Claude Code, `~/.cursor/skills/` for Cursor).

## What You'll See

### Header
The dashboard opens in your browser with a Workiva-branded header showing:
- "TPM Skills Dashboard" title with the detected environment name
- A version status badge (green = up to date, amber = update available, gray = unknown)
- The number of installed skills
- Generation timestamp

### Update Badge
If your skills are out of date compared to the tpm-skills repository, the version badge in the header turns amber. Click it to open a modal with the install/update prompt you can copy-paste.

### Quick Start Section
A collapsible section explaining what TPM skills are and how to use slash commands.

### Search
- **Search bar**: Type to filter cards in real-time by skill name or description
- **Count indicator**: Shows how many skills match your current search

### Skill Cards
Skills are displayed as cards sorted alphabetically. Each card shows the skill's display name and version.

### Modal Details
Click any card to open a modal overlay with full details:
- The `/command` with a **Copy** button
- A detailed description of what the skill does
- Example trigger phrases you can use
- Version number

## How Version Checking Works

The dashboard checks your installed version against the tpm-skills repository:

1. Reads the `.tpm-skills-manifest.json` in your skills directory for the `source_commit` SHA recorded at install time
2. Queries `git ls-remote` against the tpm-skills repo for the current HEAD SHA
3. Compares the two — if they differ, updates are available

This is the same mechanism used by the `tpm-skills-update-check` skill.

## Technical Details

- **Self-contained**: The HTML file has no external dependencies — all CSS and JavaScript are inline
- **Temporary**: Written to `/tmp/tpm-skill-dashboard-{timestamp}.html` — does not affect your working directory
- **Dynamic**: Discovers skills from the detected skills directory at generation time — always reflects your current install
- **Environment-aware**: Asks the user whether they're in Claude Code or Cursor and scans the correct skills directory
- **Responsive**: Adapts from 3-column to single-column layout on smaller screens
- **Print-friendly**: Print media query produces a clean, static layout
- **Shared HTML theme**: Workiva colors, typography, header/footer, and common components are defined in **`references/tpm_html_theme.css`**. `generate_dashboard.py` reads that file at runtime and appends dashboard-only CSS (skill cards, modals, search). The **tpm-jira-program-hierarchy** skill ships a duplicate of the same file for Jira tree exports—**edit the canonical `tpm_html_theme.css` here first**, then copy to the Jira skill when changing tokens or layout.

## Copy-Pasteable Prompt

```
Show me my installed TPM skills as an interactive dashboard
```

## Related

- Agent skill: `agent-skills/tpm-skill-dashboard/SKILL.md`
- References: `agent-skills/tpm-skill-dashboard/references/tpm_skill_dashboard_references.md`
- Shared CSS: `agent-skills/tpm-skill-dashboard/references/tpm_html_theme.css`
- Jira hierarchy (uses same theme): `agent-skills/tpm-jira-program-hierarchy/SKILL.md`
- Update check: `agent-skills/tpm-skills-update-check/SKILL.md`
- Visualize (similar pattern): `agent-skills/tpm-visualize/SKILL.md`
