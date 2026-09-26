# TPM Skill Dashboard — Reference Material

Companion to [`SKILL.md`](../SKILL.md) and [`../process-reference.md`](../process-reference.md).

The Python script `generate_dashboard.py` handles discovery and HTML. This file holds the install prompt and notes on styling files.

---

## Install / Update Prompt

Include this text in the update modal (opened from the amber header badge).

```text
TPM skills are installed through the Workiva AI Marketplace in Cursor.

To update to the latest version:
1. Open Cursor Settings → Plugins (or the Workiva TPM Skills marketplace entry)
2. Check for updates and apply the latest release
3. Re-run /tpm-skill-dashboard to refresh the catalog
```

---

## Styling files

| File                  | Role                                                                                          |
| --------------------- | --------------------------------------------------------------------------------------------- |
| `dashboard_shell.css` | Dark catalog UI inlined into the generated dashboard                                          |
| `tpm_html_theme.css`  | **Light** Workiva export theme for standalone HTML exports. Not loaded by the dashboard page. |

Workiva tokens used as accents in the catalog: Zesty Neue `#66CC66`, Presentation Yellow `#FBAD17`, Link Blue / Foggy for icon chips.

---

## Discovery rules

- Scan `~/.cursor/skills` and `~/.claude/skills` (overridable with `--cursor` / `--claude`)
- Require `SKILL.md` with YAML frontmatter
- Include `tpm-*`, `tpmo-*`, `workiva-*`, or names listed in `.tpm-skills-manifest.json`
- Skip `ci-review` and hidden directories
- Merge the same folder name across hosts into one card; note on the card when both installs exist
