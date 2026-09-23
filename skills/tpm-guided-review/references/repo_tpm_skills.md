# Repo profile — `Workiva/tpm-skills`

Markdown skill packages installed into `~/.cursor/skills/` and `~/.claude/skills/`. No application runtime; tooling is Python (stdlib) plus GitHub Actions.

**Read these files at setup. Cite the live file, not this profile.** Commands, job names, and validator severity live in the files below and move; quoting this profile for them is how reviews go stale.

---

## Where this repo states its rules

| File                                  | Authoritative for                                                                                 |
| ------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `CONTRIBUTING.md`                     | Package layout, authoring order, naming, the quality bar, review expectations                     |
| `scripts/validate_skills.py`          | What CI mechanically enforces. Read the source when a claim is about the gate                     |
| `scripts/validate_skills.config.json` | Description length cap, duplicate-phrase threshold, related-skill allowlist                       |
| `package.json`                        | The scripts this repo actually runs (`format`, `lint`, `test`, `validate:skills`)                 |
| `AGENTS.md` / `CLAUDE.md`             | Agent-facing conventions. The two files may diverge; Claude Code prefers `CLAUDE.md` when present |
| `README.md`                           | Skills table every new skill needs a row in; install commands                                     |
| `.github/pull_request_template.md`    | Required PR sections                                                                              |
| `.github/workflows/`                  | What runs on the PR                                                                               |

---

## Stable mechanics

### Package and PR

- A new skill needs `SKILL.md` and `process-reference.md` (or `.no-process-reference` for CI-only), a README Skills-table row with the literal path `skills/<name>/SKILL.md`, and a `marketplace.yaml` entry
- Related-skill _reciprocal_ links are a human review rule in `CONTRIBUTING.md`. CI only requires that named related skills resolve to a folder or the allowlist
- User-visible skill changes bump version and add a changelog row
- `.gitignore` excludes `.agents/`. Planning artifacts must never be staged
- No secrets, tokens, or internal URLs that should not be public

### Merge requirements — named, not granted

- **Rosie enforces all commits reviewed.** Cite the live `merge-requirements` status check (Rosie / RMConsole). A push after approval leaves the new commits unreviewed. Say so in the review body when approving
- Jira: the ticket job in `.github/workflows/jira.yml` creates a TPMO Task and prepends its key when the PR is ready. Name a missing key on a ready PR; do not invent one

### Bots already on the PR

Read the conversation at setup and dedup. Which bots post is in `.github/workflows/` — do not assume from this file. Their quality is uneven; verify before agreeing with one.

---

## Everything else is unchanged

Provenance check, both gates, the twelve-finding cap, the severity ladder, the dedup rules, permalinks at the reviewed SHA, one review per pass, and the closing counter all apply. The GitHub review verdict is still the only sign-off mechanic.
