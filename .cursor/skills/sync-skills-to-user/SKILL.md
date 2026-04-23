---
name: sync-skills-to-user
description: >-
  Clones the Workiva tpm-skills repo and copies every skill folder
  (including this one) into ~/.cursor/skills/ so they are available in any
  Cursor project. Use when the user asks to sync skills, install Workiva
  TPM skills, update skills, or make TPM skills available everywhere.
---

# Sync Workiva TPM skills to user

## When to use

The user asks to sync, install, refresh, or update Workiva TPM skills so they are available in every Cursor project.

## How it works

This skill does **not** require the user to have the repo cloned or open. It pulls the latest skills from GitHub automatically.

In this repository the skill is stored under **`.cursor/skills/sync-skills-to-user/`** so that when someone clones **tpm-skills** and opens it as the Cursor workspace, this bootstrap skill is available immediately (subject to your Cursor skills settings). Running sync then copies all TPM skills into `~/.cursor/skills/` for use in **any** project.

## Constraints

- **Do not assume `rsync` is installed.** Only use `mkdir`, `rm`, `cp -R`, `git`, and a POSIX shell loop.
- **This skill copies itself** to `~/.cursor/skills/` so it is available in every project going forward.

## Steps

1. Set `STAGING="/tmp/wk-tpm-skills-sync"`.
2. Remove any previous staging directory: `rm -rf "$STAGING"`.
3. Shallow-clone the repo: `git clone --depth 1 git@github.com:Workiva/tpm-skills.git "$STAGING"`.
4. Set `DEST="$HOME/.cursor/skills"` and run `mkdir -p "$DEST"`.
5. **Copy `agent-skills/*` folders (primary layout for this repo).** For each immediate subdirectory of `$STAGING/agent-skills` that contains a `SKILL.md` file:
   ```
   rm -rf "$DEST/<name>"
   cp -R "$STAGING/agent-skills/<name>" "$DEST/"
   ```
6. **Copy top-level skill folders** (optional layout). For each immediate subdirectory of `$STAGING` that contains a `SKILL.md` file:
   ```
   rm -rf "$DEST/<name>"
   cp -R "$STAGING/<name>" "$DEST/"
   ```
   (Directories like `agent-skills/` are skipped automatically because they do not contain a `SKILL.md` at that level.)
7. **Copy `.cursor/skills/*` folders (including this one).** If `$STAGING/.cursor/skills/` exists, loop its immediate subdirectories the same way — copy every folder that contains a `SKILL.md`.
8. Clean up: `rm -rf "$STAGING"`.
9. List the skill folder names that were copied and confirm success.

## Reference script

The agent should execute equivalent logic. This script is provided as a reference:

```bash
STAGING="/tmp/wk-tpm-skills-sync"
DEST="$HOME/.cursor/skills"

rm -rf "$STAGING"
git clone --depth 1 git@github.com:Workiva/tpm-skills.git "$STAGING"
mkdir -p "$DEST"

# Primary: skill packages under agent-skills/
if [ -d "$STAGING/agent-skills" ]; then
  for dir in "$STAGING/agent-skills"/*/; do
    [ -d "$dir" ] || continue
    name="${dir%/}"
    name="${name##*/}"
    [ -f "$dir/SKILL.md" ] || continue
    rm -rf "$DEST/$name"
    cp -R "$STAGING/agent-skills/$name" "$DEST/"
  done
fi

# Optional: top-level skill folders (agent-skills/ has no SKILL.md here, so skipped)
for dir in "$STAGING"/*/; do
  [ -d "$dir" ] || continue
  name="${dir%/}"
  name="${name##*/}"
  [ -f "$dir/SKILL.md" ] || continue
  rm -rf "$DEST/$name"
  cp -R "$STAGING/$name" "$DEST/"
done

if [ -d "$STAGING/.cursor/skills" ]; then
  for dir in "$STAGING/.cursor/skills"/*/; do
    [ -d "$dir" ] || continue
    name="${dir%/}"
    name="${name##*/}"
    [ -f "$dir/SKILL.md" ] || continue
    rm -rf "$DEST/$name"
    cp -R "$STAGING/.cursor/skills/$name" "$DEST/"
  done
fi

rm -rf "$STAGING"
```

## After syncing

Report each copied skill name. If the clone or any copy fails, report the error so the user can fix it (common issue: GitHub SSH keys not configured).
