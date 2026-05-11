# TPM Skill Dashboard — Reference Material

Companion to [`SKILL.md`](../SKILL.md) and [`process-reference/tpm_skill_dashboard_process.md`](../../../process-reference/tpm_skill_dashboard_process.md).

Supplementary reference for the dashboard skill. The Python script `generate_dashboard.py` handles all rendering — this file documents the install prompt and brand color palette.

---

## Install / Update Prompt

Include this text in the update modal (opened when the user clicks the "Update available" header badge). This is the install prompt from the tpm-skills repository README.

```text
Install the Workiva TPM skills from github.com/Workiva/tpm-skills.

Ask me if I want to install for Cursor (~/.cursor/skills/),
Claude Code (~/.claude/skills/), or both.

Steps:
1. Shallow-clone (--depth 1) git@github.com:Workiva/tpm-skills.git to /tmp/tpm-skills-install
   If SSH fails, fall back to https://github.com/Workiva/tpm-skills.git
2. Copy each skill folder from agent-skills/ that contains a SKILL.md
   to the chosen target directory(ies), keeping the folder name intact
   (e.g. agent-skills/tpm-ai-writing → $TARGET/tpm-ai-writing).
   Skip agent-skills/ci-review — it is only for CI AI code review on this
   repository and must not be installed to Cursor or Claude Code.
3. Write a .tpm-skills-manifest.json in each target directory with
   the install date, the source_commit (HEAD SHA of the cloned repo,
   obtained via `git -C /tmp/tpm-skills-install rev-parse HEAD`),
   and list of installed skills
4. Remove the temp clone
5. List the installed skills to verify
6. Show me what skills are available with a brief description
   and an example prompt I can try for each
```

---

## Workiva Brand Color Palette

Official colors sourced from Workiva Figma design tokens.

### Primary Colors

| Token Name | Hex | CSS Variable | Usage |
|------------|-----|-------------|-------|
| Warm Light | `#FCF4E8` | `--wk-warm` | Callout backgrounds, warm accents |
| Paper | `#FFFFFF` | `--wk-bg` | Primary background |
| Steel | `#333333` | `--wk-text` | Body text, header background |
| Zesty Neue | `#66CC66` | `--wk-green` | Primary green accent, logo highlight |
| Link Blue | `#0074E8` | `--wk-link` | Links, interactive elements |
| Presentation Yellow | `#FBAD17` | `--wk-yellow` | Warning banners, attention |
| Purple Mountain | `#8C4CBD` | `--wk-purple` | Category accent |

### Secondary Colors

| Token Name | Hex | CSS Variable | Usage |
|------------|-----|-------------|-------|
| Morning Dew | `#C0F3A7` | `--wk-green-light` | Light green backgrounds |
| Ectoplasm | `#85DD85` | `--wk-green-mid` | Medium green |
| Foggy | `#C5E2FF` | `--wk-blue-light` | Light blue backgrounds |
| Robin's Egg | `#7CBEFF` | `--wk-blue-mid` | Medium blue |
| Plastic Cheese | `#F9CB76` | `--wk-yellow-light` | Light yellow |
| Lavendery | `#D5B1EB` | `--wk-purple-light` | Light purple |
| Witch Cape | `#9966CC` | — | Medium purple |

### Tertiary Colors

| Token Name | Hex | CSS Variable | Usage |
|------------|-----|-------------|-------|
| Brick | `#FF6633` | `--wk-red` | Error, critical |
| Salmon | `#FF9966` | — | Other category accent |
| Just Peachy | `#FFCC99` | `--wk-peach` | Other category background |

---

## Note on HTML Template

The HTML template and all rendering logic live in `generate_dashboard.py`. This references file is kept as supplementary documentation for the install prompt and brand colors only.
