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

Human-oriented process reference: [`process-reference.md`](process-reference.md)

---

# TPM skills update check

If you have not already checked for TPM skill updates in this conversation, do so now (once per session only).

1. Read `.tpm-skills-manifest.json` in the same skills directory where this skill is installed.
2. Compare the `source_commit` value against the latest remote commit. Try HTTPS first, then SSH:
   - `git ls-remote https://github.com/Workiva/tpm-skills.git HEAD`
   - if that fails: `git ls-remote git@github.com:Workiva/tpm-skills.git HEAD`
3. If the SHAs differ, tell the user an update is available and offer to re-run the install prompt from the repo README.
4. If the manifest is missing or the check fails, skip silently and proceed.
