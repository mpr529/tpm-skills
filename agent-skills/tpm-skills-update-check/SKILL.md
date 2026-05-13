---
name: tpm-skills-update-check
description: >-
  Check whether installed TPM skills are up to date. Run this once per
  conversation the first time any TPM skill is used.
version: 1.0.0
updated: 2026-05-01
author: TPM Skills Repository
tags: [tpm, update, maintenance]
---

## Process reference (human / wiki)

For full human-oriented context and training copy, see [`process-reference/tpm_skills_update_check_process.md`](../../process-reference/tpm_skills_update_check_process.md) in the **tpm-skills** repository.

---

# TPM skills update check

If you have not already checked for TPM skill updates in this conversation, do so now (once per session only).

1. Read `.tpm-skills-manifest.json` in the same skills directory where this skill is installed.
2. Compare the `source_commit` value against the latest remote commit: `git ls-remote git@github.com:Workiva/tpm-skills.git HEAD`
3. If the SHAs differ, tell the user an update is available and offer to re-run the install prompt from the repo README.
4. If the manifest is missing or the check fails, skip silently and proceed.
