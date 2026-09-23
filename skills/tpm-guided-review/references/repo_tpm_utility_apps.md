# Repo profile — `Workiva/tpm-utility-apps`

Google Apps Script utilities under `apps/`, shared logic under `packages/`, plus one Node CLI.

**Read these files at setup. Cite the live file, not this profile.** Package manager, formatter, hook presence, and codegen command lists live in the repo and move; quoting this profile for them is how reviews go stale.

---

## Where this repo states its rules

| File                               | Authoritative for                                                              |
| ---------------------------------- | ------------------------------------------------------------------------------ |
| Root `AGENTS.md`                   | Agent-facing conventions across the monorepo                                   |
| `CONTRIBUTING.md`                  | Contribution flow and expectations                                             |
| `.github/pull_request_template.md` | The five required PR sections and the checklist                                |
| Root `package.json` scripts        | **What the gate actually runs.** Trust this over any rule, including this file |
| Per-app `AGENTS.md`                | App-specific codegen, deploy, and testing rules                                |
| `scripts/codegen.mjs`              | Per-app codegen step order and output list                                     |
| `.github/workflows/`               | CI jobs on the PR                                                              |

---

## Stable mechanics

### The PR description

- All five template sections present and filled: **Summary**, **Type of change**, **Checklist**, **Testing**, **Impact on consumers**
- Placeholder text replaced, not left in place
- Checklist boxes consistent with the paths the diff actually touches. Compare `gh pr diff <n> -R "$GH_REPO" --name-only` against the ticked lines
- `Testing` names commands actually run, or states what is still pending. _Tested locally_ with no command is not testing
- Jira key in the PR title. Rosie / RMConsole reads it from there. Name a missing key; do not invent one

### Format, codegen, and generated files

- Format and codegen commands are whatever the root `package.json` / `AGENTS.md` say. Do not quote this profile for the package manager, hook presence, or a per-app `build:*` sequence
- Generated files are committed. A diff that changes `src/` without the matching generated file is a finding
- **`GitInfo.gs` is gitignored and must never be committed**
- Testable logic belongs in `src/`. Generated `.gs` and `.html` are never hand-edited — a hand edit inside a generated file is a 🔴 because the next build silently reverts it
- UI changes to GAS HTML/JS carry accessibility obligations no linter here catches: keyboard reachability, visible focus, contrast, labelled controls, and announced state changes
- `CHANGELOG.md` updated for user-visible changes in an app
- No secrets, script properties, spreadsheet IDs, or deployment IDs in the diff

### Merge requirements — named, not granted

- **Rosie enforces all commits reviewed.** A push after approval leaves the new commits unreviewed, so `merge-requirements` goes unmet and a re-review must refresh the approval deliberately. Say this in the review body when approving
- CI green on the head SHA, not on an earlier one

### Bots already on the PR

Check the conversation at setup before assuming a point is unmade. Dedup against any automated reviewer the same way as a human: reply, drop, or position against it on the existing thread.

---

## Everything else is unchanged

Provenance check, both gates, the twelve-finding cap, the severity ladder, the dedup rules, permalinks at the reviewed SHA, one review per pass, and the closing counter all apply. The GitHub review verdict is still the only sign-off mechanic.
