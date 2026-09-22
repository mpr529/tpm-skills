# Repo profile — `Workiva/tpm-skills`

Markdown skill packages installed into `~/.cursor/skills/` and `~/.claude/skills/`. No application runtime; tooling is Python (stdlib) plus GitHub Actions.

Read this repo's own files at setup. The values below are a snapshot.

---

## Where this repo states its rules

| File                                  | Authoritative for                                                                                              |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `CONTRIBUTING.md`                     | Package layout, authoring order, naming, the quality bar, review expectations. Canonical — cite it in findings |
| `scripts/validate_skills.py`          | What CI mechanically enforces. Read the source when a claim is about the gate                                  |
| `scripts/validate_skills.config.json` | The description length cap and the duplicate-phrase threshold                                                  |
| `AGENTS.md` / `CLAUDE.md`             | Agent-facing conventions                                                                                       |
| `README.md`                           | The Skills table every new skill needs a row in                                                                |
| `.github/workflows/ci.yml`            | What runs on the PR                                                                                            |

Cite the file, not this profile, when you post the finding. A reviewer who can be checked against the repo's own docs is arguing from a stronger position.

---

## Checklist

### Package structure

- `SKILL.md` and `process-reference.md` both exist in `skills/<name>/` — `CONTRIBUTING.md` says do not merge a skill missing either. The only exception is a CI-only skill carrying an empty `.no-process-reference` marker
- `SKILL.md` is under 500 lines and written imperatively for the agent, not as prose for a human — `CONTRIBUTING.md`, SKILL.md requirements
- Content split is clean: no full schemas, detailed criteria tables, or failure-mode tables in `SKILL.md`; no task-detection logic or imperative instructions in `process-reference.md`
- Reference material that an install needs lives under `skills/<name>/references/`, not outside the package — the installer copies only the skill folder
- The skill covers one capability. Seven or more distinct workflows in one `SKILL.md` is a split, per `CONTRIBUTING.md`

### Frontmatter

- `name` matches the folder name exactly — validator error
- `description` is non-empty and at or under 1024 characters, and specific enough to auto-invoke — validator error on length
- `version` is semver `X.Y.Z` — validator warning only, but the repo treats it as required
- The version is identical in `SKILL.md` frontmatter, the `**Version:**` line in `process-reference.md`, **and** the top changelog row. The validator compares the first two; a reviewer catches the third
- Trigger phrases do not collide with an existing skill's. Two skills competing for the same invocation is a real defect, and the validator only warns

### Links and naming

- Reference filenames are `lowercase_snake_case.md` — validator error
- Every `references/<file>.md` string in `SKILL.md` resolves to a real file — validator error
- Every relative Markdown link in the package resolves inside the repo — validator error. Placeholder link targets in examples are the usual cause
- No orphans: every file under `references/` is linked from `SKILL.md`
- `process-reference.md` links its own co-located `SKILL.md`, not a cross-skill path — validator error
- Related skills are linked **both** ways. A one-sided link is a merge blocker, and the reciprocal edit drags a version bump and a changelog row with it in the other package

### Content quality

- Quality standards are binary pass/fail, not aspirational. _Be clearer_ is not a standard
- Failure modes are skill-specific. One that could apply to any skill is filler
- Content is Workiva TPM practice, not generic program-management material
- Prompt templates in the process reference have been exercised with realistic input

### Repo hygiene

- A new skill has a README Skills-table row containing the literal path `skills/<name>/SKILL.md`. CI greps for exactly that string on PRs that add a skill
- README rows stay alphabetical by skill name
- `.gitignore` excludes `.agents/`. Planning artifacts must never be staged — check the diff for them
- No secrets, tokens, or internal URLs that should not be public
- A user-visible change to an existing skill bumps its version and adds a changelog row

---

## The gate

```bash
python3 scripts/validate_skills.py      # from the repo root
```

Run by the `ci-extras` job of `.github/workflows/ci.yml` — the only job checked out with the full history and PR SHAs the README-row rule needs. The Node-side checks (`lint`, `depcheck`, `typecheck`, `format`) come from the shared `Workiva/gha-ts` `checks.yaml` workflow, which also installs with pnpm. Exit 0 is required. What it actually enforces, read from the source:

| Enforced                                                                      | Severity                                             |
| ----------------------------------------------------------------------------- | ---------------------------------------------------- |
| `SKILL.md` starts with YAML frontmatter                                       | error                                                |
| `name` matches the directory                                                  | error                                                |
| `description` present, non-empty, ≤ 1024 chars                                | error                                                |
| `process-reference.md` exists unless `.no-process-reference`                  | error                                                |
| `process-reference.md` declares `**Version:**` matching `SKILL.md`            | error                                                |
| `process-reference.md` links its own `SKILL.md`                               | error                                                |
| `SKILL.md` links `process-reference.md`                                       | error                                                |
| Reference filenames `lowercase_snake_case.md`                                 | error                                                |
| Every `references/...md` string in `SKILL.md` resolves                        | error                                                |
| Every relative Markdown link in the package resolves                          | error                                                |
| `SKILL.md` contains the string `references/` when that folder has `.md` files | error                                                |
| README references a newly added `skills/<name>/SKILL.md`                      | error, CI only — needs `PR_BASE_SHA` / `PR_HEAD_SHA` |
| `version` matches semver                                                      | warning                                              |
| Duplicate double-quoted phrases of 8+ chars across descriptions               | warning                                              |

**The validator does not check line count.** Run `wc -l` on `SKILL.md` yourself; the 500-line cap is a `CONTRIBUTING.md` rule a human has to enforce.

---

## Bots already on the PR

`.github/workflows/ai-review.yml` and `ai-review-scheduled.yml` run `Workiva/gha-ai-code-review` against `skills/ci-review/SKILL.md`. `pr-review-digest.yml` also posts, and a Cursor Automation (_Skill Verify_) review runs on PRs here as well.

**A PR in this repo usually already has an AI reviewer's comments on it.** Read them at setup and dedup against them — reply, drop, or position against, never a new thread on a point already made. Their quality is uneven; verify before agreeing with one.

---

## Ticketing

The **`ticket`** job in `.github/workflows/jira.yml` (`Jira / checks / ticket`) creates a TPMO Task and prepends its key to the title when the PR has none, once the PR is marked ready. Rosie / RMConsole reads the key from the title. A missing key on a ready PR is worth naming; do not invent a key.

---

## Merge requirements — named, not granted

- **Rosie enforces all commits reviewed.** Cite the live `merge-requirements` status check (Rosie / RMConsole). On PRs in this repo that check stays unmet with _All commits reviewed_ until every commit has a review — this repo's `CONTRIBUTING.md` states that RMConsole / Rosie reads the title for merge requirements, and the check itself is what enforces the review. A push after approval leaves the new commits unreviewed. Say so in the review body when approving
- `validate_skills.py` must exit 0 in CI, and the other required checks must pass on the head SHA, not on an earlier one

This is the same requirement as `tpm-utility-apps`; it is not specific to that repo.

---

## Snapshot note

Values above were read on **2026-09-11** from this repo's `CONTRIBUTING.md`, `scripts/validate_skills.py`, and `.github/workflows/`. Re-read them at setup and trust the repo over this file when they disagree.
