# TPM Skill Dashboard — Process Reference

> **Format:** TPM Process Reference (prompt-template / wiki variant)
> For the Cursor / Claude Code agent skill version, see [`SKILL.md`](SKILL.md)

**Version:** 2.0.0

## Overview

The TPM Skill Dashboard writes a self-contained HTML catalog of the TPM-managed skills installed on your machine. It is meant for discovery: what is installed, which host it lives on (Cursor, Claude Code, or both), whether the install is behind GitHub, and how to invoke each skill.

The agent does **not** ask you to pick an environment. The installer already targets both products, so the generator scans `~/.cursor/skills` and `~/.claude/skills` together and merges duplicate package names.

## How to Use

**In Cursor or Claude Code:**

- `/tpm-skill-dashboard`
- "Show me my installed TPM skills as an interactive dashboard"
- "What TPM skills do I have?"
- "Open the skill dashboard"

## What You'll See

Dark catalog layout with a Workiva green accent:

- **Sidebar:** search, library filters (All, Favourites, Cursor, Claude, Updates), and tags from SKILL.md frontmatter
- **Cards:** display name, host scope (`cursor` / `claude` / `both`), summary, tags, file count
- **Favourites:** heart control; stored in the browser under `localStorage` key `tpm-skill-dashboard-favourites` (survives regenerating the file on the same origin/`file://` host)
- **Detail view:** SKILL.md body, package files, slash command with copy, install paths, repo path `skills/<name>/`
- **Version badge:** green = install SHA matches GitHub HEAD; amber = update available (opens the install prompt); gray = unknown

`ci-review` is never listed. Unrelated skills that happen to sit in the same directory are ignored unless they are `tpm-*`, `tpmo-*`, `workiva-*`, or named in `.tpm-skills-manifest.json`.

## How Version Checking Works

Same mechanism as `tpm-skills-update-check`:

1. Read `.tpm-skills-manifest.json` in each scanned skills directory
2. Compare `source_commit` to `git ls-remote` for `Workiva/tpm-skills` HEAD
3. If any recorded SHA differs, the badge is amber

## Technical Details

- **Self-contained:** CSS and JavaScript are inlined; no CDN
- **Temporary:** `/tmp/tpm-skill-dashboard-{timestamp}.html`
- **Shell CSS:** `references/dashboard_shell.css` is inlined at generate time
- **Shared light theme:** `references/tpm_html_theme.css` remains the canonical copy shared with **tpm-jira-program-hierarchy**. Edit tokens there first, then copy to the Jira skill. The dashboard HTML does not load that file.
- **Repo layout:** source of truth is `skills/<name>/` in [Workiva/tpm-skills](https://github.com/Workiva/tpm-skills). The installer copies those folders into the IDE skill directories.

## Copy-Pasteable Prompt

```
Show me my installed TPM skills as an interactive dashboard
```

## Related

- Agent skill: [`SKILL.md`](SKILL.md)
- References: [`references/tpm_skill_dashboard_references.md`](references/tpm_skill_dashboard_references.md)
- Generator: [`references/generate_dashboard.py`](references/generate_dashboard.py)
- Update check: `../tpm-skills-update-check/SKILL.md`
- Visualize: `../tpm-visualize/SKILL.md`
