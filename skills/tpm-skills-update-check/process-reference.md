# SKILL: TPM Skills Update Check

> **Format:** TPM Process Reference (prompt-template / wiki variant)
> For the Claude Code / Cursor / Claude Desktop agent skill version, see `SKILL.md`

**Version:** 1.0.0
**Category:** Cross-cutting  
**Skill tier:** Foundational  

---

## Purpose

Give TPMs a repeatable way to know whether their **locally installed** Workiva TPM skills match the latest commit on `Workiva/tpm-skills`, and to re-run install steps when they fall behind.

---

## When to use

- After the repo announces a skill change you care about.
- When behavior from a skill seems stale versus README or PMO guidance.
- As a light check at the start of a heavy TPM session using multiple skills.

---

## Inputs and mechanism

1. **Manifest** — `.tpm-skills-manifest.json` in the same directory as installed skills (`~/.claude/skills/` or `~/.cursor/skills/`), written at install time.
2. **Remote** — Compare `source_commit` in the manifest to `git ls-remote` for the repo default branch. Try HTTPS first (`https://github.com/Workiva/tpm-skills.git HEAD`), then SSH (`git@github.com:Workiva/tpm-skills.git HEAD`) if HTTPS fails.

If the manifest is missing or the check cannot run, the agent skill instructs a silent skip so work is not blocked.

---

## Outputs

- **Up to date** — Brief confirmation; continue.
- **Update available** — Tell the user newer content exists and offer the README install prompt again (shallow clone, copy `skills/*` except `ci-review`, refresh manifest).

---

## Related

- **tpm-skill-dashboard** — visual index of installed skills and version comparison; see `../tpm-skill-dashboard/SKILL.md` and `../tpm-skill-dashboard/process-reference.md`.
