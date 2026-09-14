# TPM Skill Dashboard — Reference Material

Companion to [`SKILL.md`](../SKILL.md) and [`../process-reference.md`](../process-reference.md).

The Python script `generate_dashboard.py` handles discovery and HTML. This file holds the install prompt and notes on styling files.

---

## Install / Update Prompt

Include this text in the update modal (opened from the amber header badge).

```text
Install the Workiva TPM skills from github.com/Workiva/tpm-skills.

Install into both Cursor (~/.cursor/skills/) and Claude Code (~/.claude/skills/)
unless I say I only use one.

Steps:
1. Create a unique temp directory with `INSTALL_TMP="$(mktemp -d "${TMPDIR:-/tmp}/tpm-skills-install.XXXXXX")"`,
   then shallow-clone (--depth 1) https://github.com/Workiva/tpm-skills.git to `$INSTALL_TMP`.
   If HTTPS fails, fall back to git@github.com:Workiva/tpm-skills.git (or the reverse if I use SSH).
2. Run `bash "$INSTALL_TMP/scripts/install.sh" --all --force`
   unless I only use one product (then `--cursor` or `--claude` instead of `--all`).
   This copies installable skills (skips ci-review) and writes
   `.tpm-skills-manifest.json` in each target directory with `source_commit`
   (from the clone when .git exists, otherwise from git ls-remote for the ref),
   `installed_at`, `ref`, and the list of installed skills.
3. Remove `$INSTALL_TMP`
4. List the installed skills to verify
5. Show me what skills are available with a brief description
   and an example prompt I can try for each
```

---

## Styling files

| File                  | Role                                                                                                                                                                                                                                     |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `dashboard_shell.css` | Dark catalog UI inlined into the generated dashboard                                                                                                                                                                                     |
| `tpm_html_theme.css`  | Canonical **light** Workiva export theme. Keep byte-identical with `skills/tpm-jira-program-hierarchy/references/tpm_html_theme.css` and `skills/tpm-jira-orphan-epics/references/tpm_html_theme.css`. Not loaded by the dashboard page. |

Workiva tokens used as accents in the catalog: Zesty Neue `#66CC66`, Presentation Yellow `#FBAD17`, Link Blue / Foggy for icon chips.

---

## Discovery rules

- Scan `~/.cursor/skills` and `~/.claude/skills` (overridable with `--cursor` / `--claude`)
- Require `SKILL.md` with YAML frontmatter
- Include `tpm-*`, `tpmo-*`, `workiva-*`, or names listed in `.tpm-skills-manifest.json`
- Skip `ci-review` and hidden directories
- Merge the same folder name across hosts into one card; note on the card when both installs exist
