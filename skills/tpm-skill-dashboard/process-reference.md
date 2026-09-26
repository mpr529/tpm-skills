# SKILL: TPM Skill Dashboard

> **Format:** TPM Process Reference (prompt-template / wiki variant)
> For the Claude Code / Cursor / Claude Desktop agent skill version, see `SKILL.md`

**Version:** 2.0.5

## Overview

The TPM Skill Dashboard writes a self-contained HTML catalog of the TPM-managed skills installed on your machine. It is meant for discovery: what is installed, whether it is on both products, whether the install is behind GitHub, and how to invoke each skill.

The agent does **not** ask you to pick an environment. The generator scans `~/.cursor/skills` and `~/.claude/skills` together and merges duplicate package names.

## How to Use

**In Cursor or Claude Code:**

- `/tpm-skill-dashboard`
- "Show me my installed TPM skills as an interactive dashboard"
- "What TPM skills do I have?"
- "Open the skill dashboard"

## What You'll See

Dark catalog layout with a Workiva green accent (switch to light mode from the header):

- **Header:** search, All / Favorites, Light/Dark toggle, version badge
- **Cards:** display name, summary, file count; a note when the skill is installed for both Cursor and Claude Code
- **Favorites:** heart control; stored under `localStorage` key `tpm-skill-dashboard-favorites`
- **Detail view:** formatted instructions (not raw markdown), try-saying chips, copyable slash command, and package files as cards. **All skills** returns to the catalog.
- **Version badge:** green = install SHA matches GitHub HEAD; amber = update available (opens the install prompt); gray = unknown

`ci-review` is never listed. Unrelated skills that happen to sit in the same directory are ignored unless they are `tpm-*`, `tpmo-*`, `workiva-*`, or named in `.tpm-skills-manifest.json`.

## How Version Checking Works

The dashboard is the install-freshness check (there is no separate update-check skill):

1. Read `.tpm-skills-manifest.json` in each scanned skills directory
2. Compare `source_commit` to `git ls-remote` for `Workiva/tpm-skills` HEAD
3. If any recorded SHA differs, the badge is amber

## Technical Details

- **Self-contained:** CSS and JavaScript are inlined; no CDN
- **Temporary:** `/tmp/tpm-skill-dashboard-{timestamp}.html`
- **Shell CSS:** `references/dashboard_shell.css` is inlined at generate time
- **Light theme:** `references/tpm_html_theme.css` is the Workiva export theme for standalone HTML (sibling skills tpm-jira-program-hierarchy and tpm-jira-orphan-epics ship their own copies). The dashboard HTML does not load that file.
- **Repo layout:** source of truth is `skills/<name>/` in [Workiva/tpm-skills](https://github.com/Workiva/tpm-skills). Installed copies come from the Workiva AI Marketplace in Cursor.
- **Markdown links:** `http`/`https`/`mailto` stay as-is. Relative paths in SKILL.md become GitHub blob URLs. `javascript:` / `data:` / parent-directory links are dropped.

## Copy-Pasteable Prompt

```
Show me my installed TPM skills as an interactive dashboard
```

## Related

- Agent skill: [`SKILL.md`](SKILL.md)
- References: [`references/tpm_skill_dashboard_references.md`](references/tpm_skill_dashboard_references.md)
- Generator: [`references/generate_dashboard.py`](references/generate_dashboard.py)
- Visualize: `../tpm-visualize/SKILL.md`

## Changelog

| Version | Date       | Author                | Changes                                                                                                                                                             |
| ------- | ---------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2.0.5   | 2026-09-25 | TPM Skills Repository | Point the update modal at the Workiva AI Marketplace in Cursor instead of terminal install scripts                                                                  |
| 2.0.4   | 2026-09-22 | TPM Skills Repository | Drop related-skill pointer at the removed update-check package; keep version checking on the dashboard; install prompt notes `--force` prunes leftover dest folders |
