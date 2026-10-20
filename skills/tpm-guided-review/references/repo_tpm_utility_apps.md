# Repo profile — `Workiva/tpm-utility-apps`

Google Apps Script and GitHub Pages apps under `apps/`, shared logic under `packages/`, a Node CLI, and root tooling under `scripts/`.

**Read the repo's root `REVIEW.md` first.** It is the repo's own review guide: what matters most, the checklist, per-app hot spots, what not to flag, and how to report. **Cite the live file, not this profile.** Package manager, formatter, codegen, coverage floors, and job names live in the repo and move; quoting this profile for them is how reviews go stale.

---

## Where this repo states its rules

| File                               | Authoritative for                                                              |
| ---------------------------------- | ------------------------------------------------------------------------------ |
| Root `REVIEW.md`                   | How to review a PR here. Start with it                                         |
| Root `AGENTS.md`                   | The change map: what moves together and the command that proves it             |
| `.cursor/BUGBOT.md`                | Blocking rules for secrets and sensitive data in logs; the "Do not flag" table |
| `CONTRIBUTING.md`                  | Local dev, CI jobs, deploy, pull requests                                      |
| `.github/pull_request_template.md` | The PR description sections and the checklist                                  |
| Root `package.json` scripts        | **What the gate actually runs.** Trust this over any rule, including this file |
| Per-app `AGENTS.md`                | App-specific testing, codegen, and deploy rules                                |
| `.github/workflows/`               | CI jobs on the PR                                                              |

---

## What this skill adds on top of `REVIEW.md`

- **PR description.** Every template section is present and filled, with placeholder text replaced. Ticked boxes match the paths `gh pr diff <n> -R "$GH_REPO" --name-only` shows. `Testing` names the commands that ran or says what is still pending.
- **Generated files are gitignored.** A committed codegen output (`GeneratedLogic.gs`, `ClientLogic.html`, `Help.html`, `Version.gs`, `GitInfo.gs`, `ScriptConfig.gs`, or the dashboard's bundles) is a 🔴, because the next build overwrites it. Their absence from the diff is expected.
- **Merge requirements, named not granted.** Rosie enforces all commits reviewed, so a push after approval needs a fresh approval; say so in the review body when approving. CI must be green on the head SHA, not an earlier one. Rosie reads the Jira key from the PR title, and the ticket job in `.github/workflows/jira.yml` adds it when the PR is marked ready; name a missing key on a ready PR, never invent one.
- **Bots already on the PR.** Read the conversation at setup and dedup against Cursor Bugbot the same way as a human: reply, drop, or position against it on the existing thread.

---

## Checklist and gate

Paste these into every `qa` and `security` brief, verbatim from `REVIEW.md` at `$REVIEWED`, followed by the section above:

- **Checklist:** `REVIEW.md` → "What matters most" and "Review checklist", plus the "Hot spots by app and package" rows for the apps the diff touches.
- **Gate:** the root `ci` script in `package.json`, or the change-map "Prove it" command in `AGENTS.md` for each touched area. A Gap Finder change that could move counts also needs the recorded count-accuracy smoke test.
- **Do not flag:** `REVIEW.md` → "Do not flag".

If the repo has no `REVIEW.md` at `$REVIEWED`, paste the section above and the generic checklist from `repo_generic.md` instead, and say so in the brief.

---

## Everything else is unchanged

Provenance check, both gates, the twelve-finding cap, the severity ladder, the dedup rules, permalinks at the reviewed SHA, one review per pass, and the closing counter all apply. The GitHub review verdict is still the only sign-off mechanic.
