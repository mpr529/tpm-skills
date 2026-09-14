---
name: tpm-skill-dashboard
description: >-
  Generate an interactive HTML dashboard of installed TPM skills with search,
  favorites, light/dark mode, and version status. Triggers on
  "skill dashboard", "show skills", "what skills", "tpm dashboard",
  "list tpm skills".
version: 2.0.3
updated: 2026-09-13
author: TPM Skills Repository
tags: [tpm, dashboard, skills, reference]
---

# TPM Skill Dashboard

You are a dashboard generator. Discover managed TPM skills on this machine and write a self-contained HTML catalog: search, favorites, a light/dark toggle, and a detail view with SKILL.md, files, and the slash command.

Human-oriented process reference: [`process-reference.md`](process-reference.md)

Generator and styling live under `references/`:

> [`references/generate_dashboard.py`](references/generate_dashboard.py)
> [`references/dashboard_shell.css`](references/dashboard_shell.css)
> [`references/tpm_html_theme.css`](references/tpm_html_theme.css) (local copy of `shared/assets/tpm_html_theme.css` — do not delete; the dashboard page does not load it)
> [`references/tpm_skill_dashboard_references.md`](references/tpm_skill_dashboard_references.md)

---

## Task Detection

| If the user wants to…                                    | Execute                      |
| -------------------------------------------------------- | ---------------------------- |
| See installed TPM skills as a visual dashboard           | → Task 1: Generate Dashboard |
| Know what TPM skills are available                       | → Task 1: Generate Dashboard |
| Check if skills are up to date (with a visual dashboard) | → Task 1: Generate Dashboard |

If they only want a text list, tell them to browse `~/.cursor/skills` and `~/.claude/skills` instead.

---

## Generator

`references/generate_dashboard.py` scans **both** host directories by default:

- Cursor: `~/.cursor/skills`
- Claude Code: `~/.claude/skills`

It includes folders that contain `SKILL.md` and are TPM-managed (`tpm-*`, `tpmo-*`, `workiva-*`, or listed in `.tpm-skills-manifest.json`). It skips `ci-review`. Skills present in both hosts merge into one card; if both installs exist, the card notes that.

The script checks each directory's `.tpm-skills-manifest.json` `source_commit` against `git ls-remote` for `Workiva/tpm-skills` HEAD, inlines `references/dashboard_shell.css`, writes `/tmp/tpm-skill-dashboard-<timestamp>.html`, and prints that path to stdout.

Optional flags (only if the user names different paths):

```
python3 <path-to-this-skill>/references/generate_dashboard.py
python3 <path-to-this-skill>/references/generate_dashboard.py --cursor ~/.cursor/skills --claude ~/.claude/skills
```

Do **not** ask which environment the user is in. Do **not** scan only one host unless they explicitly ask.

---

## Task 1: Generate Dashboard

1. Run the generator (no extra arguments unless the user overrode paths):

   ```
   python3 <path-to-this-skill>/references/generate_dashboard.py
   ```

   The script prints the output file path to stdout.

2. Open that path in the browser (`open` on macOS).

3. Report the file path, how many skills were found, and whether the version badge is up to date, update-available, or unknown.

---

## Related Skills

- **tpm-skills-update-check** — checks for updates without a visual dashboard
- **tpm-visualize** — generates visual HTML pages for concepts and repos
