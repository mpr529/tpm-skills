# Repo profile — `Workiva/tpm-utility-apps`

Google Apps Script utilities under `apps/`, shared logic under `packages/`, plus one Node CLI. **Not npm workspaces** — each app and package carries its own `package.json` and `package-lock.json`, and the root `ci:install` installs each by `--prefix`.

Read this repo's own files at setup. The values below are a snapshot.

---

## Where this repo states its rules

| File                               | Authoritative for                                                              |
| ---------------------------------- | ------------------------------------------------------------------------------ |
| Root `AGENTS.md`                   | Agent-facing conventions across the monorepo                                   |
| `CONTRIBUTING.md`                  | Contribution flow and expectations                                             |
| `.github/pull_request_template.md` | The five required PR sections and the checklist                                |
| Root `package.json` scripts        | **What the gate actually runs.** Trust this over any rule, including this file |
| Per-app `AGENTS.md`                | App-specific codegen, deploy, and testing rules                                |
| `.github/workflows/`               | CI jobs on the PR                                                              |
| `.github/dependabot.yml`           | Dependency update scope                                                        |

**Write tool names as the current value of a repo-owned script, not as the rule.** This repo migrated from Prettier to Oxfmt, and rules still in circulation describe it as a Prettier repo. The rule is _run the repo's own `npm run format`_; Oxfmt is only what that currently wraps. When this file and `package.json` disagree, `package.json` is right and this file is stale.

---

## Checklist

### The PR description

- All five template sections present and filled: **Summary**, **Type of change**, **Checklist**, **Testing**, **Impact on consumers**
- Placeholder text replaced, not left in place
- Checklist boxes consistent with the paths the diff actually touches. A box ticked for an app the diff does not touch, or an untouched box for an app it does, is a **mechanically checkable finding** — compare `gh pr diff <n> -R "$GH_REPO" --name-only` against the ticked lines
- `Testing` names commands actually run, or states what is still pending. _Tested locally_ with no command is not testing
- Jira key in the PR title. Rosie / RMConsole reads it from there. Name a missing key; do not invent one

### Formatting and the gate

- Format ran **before** commit, from the repo root, using the repo's own `npm run format` (currently Oxfmt over `**/*.{js,mjs,md,yml,yaml,gs,html}`)
- There are **no git pre-commit hooks** in this repo. Formatting is enforced by CI only, which is why this is a real checklist item and not a formality
- The gate is `npm run ci` **from the root** — `ci:install && format:check && ci:verify`, where `ci:verify` is `lint:ci && lint:dead-gs && test && check:ci`
- App-only commands (`npm test`, `npm run verify:gas`) skip formatting. A PR that claims verification with an app-only command has not run the gate
- Vitest tests exist for every touched app or package, with the repo's coverage expectations met

### Committed codegen — `initiative-dashboard`

Generated files are committed and `npm run check` diffs them against a fresh build. **This is the highest-frequency CI failure in the repo.**

| Script                 | Regenerates                                | Checked by             |
| ---------------------- | ------------------------------------------ | ---------------------- |
| `build:gas`            | `GeneratedParsers.gs`, `ClientLogic.html`  | `check:gas`            |
| `build:help`           | `Help.html` (from `TPM-TRACKING-GUIDE.md`) | `check:help`           |
| `build:whats-new`      | `WhatsNew.html` (from `CHANGELOG.md`)      | `check:whats-new`      |
| `build:analytics-page` | `AnalyticsLogic.html`                      | `check:analytics-page` |
| `build:version`        | `Version.gs`                               | `check:version`        |

- Format first, from the root, then codegen from `apps/initiative-dashboard` in this order — do not reorder, and do not invent a subset:

  `build:gas` → `build:help` → `build:whats-new` → `build:analytics-page` → **`build:version` last**

  Stated in `apps/initiative-dashboard/AGENTS.md`. Oxfmt can rewrite `Code.gs` and the Markdown sources that feed `build:help` and `build:whats-new`, which is why format runs before this sequence.

- **`build:version` runs last.** It hashes a fixed server-file list — `appsscript.json`, `Code.gs`, `GeneratedParsers.gs`, `Test.gs` — plus every `*.html` in the app root (`scripts/build-version.mjs`), so any of those rewritten after it, by formatting or by another codegen step, makes `check:version` fail. Running it early is the documented cause of that failure. The same script writes `GitInfo.gs`, which is why the never-commit rule below matters
- Every regenerated file is staged. A diff that changes `src/` without the matching generated file is a finding
- `GitInfo.gs` is gitignored and exists for the `/dev` banner. It must never be committed
- Other apps commit `GeneratedLogic.gs` / `ClientLogic.html` from their own `build:gas`

### Apps Script review surface

- Testable logic belongs in `src/`. Generated `.gs` and `.html` are never hand-edited — a hand edit inside a generated file is a 🔴 because the next build silently reverts it
- The dashboards build HTML as strings, so Jira- or user-supplied text rendered into markup is a genuine XSS surface. This is security trigger question 3; check escaping at the interpolation site, not at the source
- UI changes to GAS HTML/JS carry accessibility obligations no linter here catches: keyboard reachability, visible focus, contrast, labelled controls, and announced state changes
- Chart.js is vendored. A version or integrity change deserves a look at what moved and why

### Dependencies and hygiene

- Lockfiles resolve to a private registry. **A regenerated lockfile is a finding** — public-registry URLs or wholesale churn in `package-lock.json` means someone ran `npm install` outside the intended flow
- Dependabot is configured, so lockfile and vendored-dependency changes appear regularly. Check that a Dependabot PR's lockfile diff is limited to the named package
- `CHANGELOG.md` updated for user-visible changes in an app
- No secrets, script properties, spreadsheet IDs, or deployment IDs in the diff

### Merge requirements — named, not granted

- **Rosie enforces all commits reviewed.** A push after approval leaves the new commits unreviewed, so `merge-requirements` goes unmet and a re-review must refresh the approval deliberately. Say this in the review body when approving
- CI green on the head SHA, not on an earlier one

---

## Bots already on the PR

Check the conversation at setup before assuming a point is unmade. Dedup against any automated reviewer the same way as a human: reply, drop, or position against it on the existing thread.

---

## Snapshot note

Values above were read on **2026-09-11** from the root `package.json`, `.github/pull_request_template.md`, `AGENTS.md`, and the per-app `AGENTS.md` files. Re-read them at setup. The Prettier-to-Oxfmt migration is the standing reminder that this file ages faster than the repo does.
