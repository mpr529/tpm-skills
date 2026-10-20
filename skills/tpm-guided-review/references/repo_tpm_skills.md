# Repo profile — `Workiva/tpm-skills`

Markdown skill packages that ship to Cursor and Claude Code through the Workiva AI Marketplace (`marketplace.yaml`). No application runtime; tooling is pnpm (Oxfmt, Oxlint, Knip, `node --test`) plus Python validators and tests, and GitHub Actions.

**Read the repo's root `REVIEW.md` first.** It is the repo's own review guide: what matters most, the checklist, the routing clusters, what not to flag, and how to report. **Cite the live file, not this profile.** Commands, job names, and validator severity live in the files below and move; quoting this profile for them is how reviews go stale.

---

## Where this repo states its rules

| File                                  | Authoritative for                                                                                 |
| ------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Root `REVIEW.md`                      | How to review a PR here. Start with it                                                            |
| `CONTRIBUTING.md`                     | Package layout, authoring order, naming, the quality bar, versioning                              |
| `scripts/validate_skills.py`          | What CI mechanically enforces. Read the source when a claim is about the gate                     |
| `scripts/validate_skills.config.json` | Description length cap                                                                            |
| `package.json`                        | The scripts this repo actually runs (`format`, `lint`, `test`, `validate:skills`)                 |
| `AGENTS.md`                           | Agent-facing conventions for Cursor, Claude Code, and similar tools. This repo has no `CLAUDE.md` |
| `.cursor/BUGBOT.md`                   | Blocking rules for secrets and sensitive data in logs and skill text; the "Do not flag" table     |
| `.github/pull_request_template.md`    | Required PR sections                                                                              |
| `.github/workflows/`                  | What runs on the PR                                                                               |

---

## What this skill adds on top of `REVIEW.md`

- **PR description.** Every template section is present and filled, and the **Type of change** and checklist boxes match the paths the diff touches.
- **New skills.** Cite [`CONTRIBUTING.md` — Adding a skill](https://github.com/Workiva/tpm-skills/blob/master/CONTRIBUTING.md#adding-a-skill); do not restate it.
- **Planning artifacts.** `.gitignore` excludes `.agents/`; a staged planning file is a finding.
- **Merge requirements, named not granted.** Cite the live `merge-requirements` status check (Rosie / RMConsole). A push after approval leaves the new commits unreviewed; say so in the review body when approving. The ticket job in `.github/workflows/jira.yml` adds the TPMO key when the PR is marked ready; name a missing key on a ready PR, never invent one.
- **Bots already on the PR.** Read the conversation at setup and dedup. Which bots post is in `.github/workflows/` and `.cursor/`; do not assume from this file. Verify a bot finding before agreeing with it.

---

## Checklist and gate

Paste these into every `qa` and `security` brief, verbatim from `REVIEW.md` at `$REVIEWED`, followed by the section above:

- **Checklist:** `REVIEW.md` → "What matters most" and "Review checklist", plus the "Routing clusters" row for each skill the diff touches.
- **Gate:** the root `ci` and `validate:skills` scripts in `package.json`; the version-bump check runs only in PR CI.
- **Do not flag:** `REVIEW.md` → "Do not flag".

If the repo has no `REVIEW.md` at `$REVIEWED`, paste the section above and the generic checklist from `repo_generic.md` instead, and say so in the brief.

---

## Everything else is unchanged

Provenance check, both gates, the twelve-finding cap, the severity ladder, the dedup rules, permalinks at the reviewed SHA, one review per pass, and the closing counter all apply. The GitHub review verdict is still the only sign-off mechanic.
