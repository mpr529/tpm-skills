#!/usr/bin/env bash
#
# sync.sh — copy TPM agent skills from this repo into global IDE skill folders.
#
# Flow:
#   1. Find repo root (TPM_SKILLS_ROOT or parent of this script). Require skills/ there.
#   2. List subdirs of skills/; keep only folders that match tpm-*, tpmo-*, or workiva-* and contain
#      SKILL.md. Always skip ci-review (GitHub Actions only; not for end-user installs).
#      Skip tpm-async-standup-threads on Cursor until Slack MCP is available there.
#   3. For each chosen target (--claude → ~/.claude/skills, --cursor → ~/.cursor/skills, or both),
#      copy or symlink each skill folder into that directory. Persona references are co-located
#      inside their owning skill package, so the installer never writes to a product's native
#      agents directory. Without --force, existing folders are left alone. With --force, overwrite
#      managed folders and remove leftover tpm-* / tpmo-* dest folders that left the repo.
#   4. Process-reference files are co-located inside each skill folder (process-reference.md)
#      and are copied automatically with the skill.
#   5. Write .tpm-skills-manifest.json (repo name, ref label, source_commit when resolvable,
#      timestamp, list of skill ids).
#
# Portable: bash 3.2+. See README or run: ./scripts/sync.sh --help
#

set -euo pipefail

usage() {
  cat <<'EOF'
Usage: sync.sh [--claude|--cursor|--all] [--dry-run] [--force] [--method copy|symlink]
       [--claude-dir DIR] [--cursor-dir DIR] [--ref REF]

  --claude / --cursor   Sync only that product's global skills directory.
  --all                 Sync both (default if neither --claude nor --cursor is given).
  --dry-run             Print actions without writing files.
  --force               Overwrite existing managed skill folders and remove leftover tpm-*
                        and tpmo-* dest folders that left the repo (renames and deletions).
                        workiva-* folders are not pruned.
  --method              copy (default) or symlink from source into targets.
  --claude-dir / --cursor-dir  Override default ~/.claude/skills and ~/.cursor/skills.

Environment:
  TPM_SKILLS_ROOT           Repo root containing skills/ (default: parent of scripts/).
  TPM_SKILLS_SOURCE_COMMIT  Optional; if set, written as manifest source_commit as-is (advanced).

Skips skills/ci-review (CI-only; see README / CONTRIBUTING).
Skips tpm-async-standup-threads when installing to Cursor (Claude Code only until Slack MCP exists there).
Only installs skill folders whose name matches tpm-*, tpmo-*, or workiva-* and contains SKILL.md.
EOF
}

DRY_RUN=0
FORCE=0
METHOD="copy"
SYNC_CLAUDE=0
SYNC_CURSOR=0
REF_LABEL=""
CLAUDE_DIR="${CLAUDE_DIR:-$HOME/.claude/skills}"
CURSOR_DIR="${CURSOR_DIR:-$HOME/.cursor/skills}"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --claude) SYNC_CLAUDE=1; shift ;;
    --cursor) SYNC_CURSOR=1; shift ;;
    --all) SYNC_CLAUDE=1; SYNC_CURSOR=1; shift ;;
    --dry-run) DRY_RUN=1; shift ;;
    --force) FORCE=1; shift ;;
    --method)
      [[ $# -ge 2 ]] || { echo "sync.sh: --method requires copy or symlink" >&2; exit 1; }
      METHOD="$2"
      shift 2
      ;;
    --with-process-reference)
      echo "sync.sh: warning: --with-process-reference is deprecated; references are always installed" >&2
      shift
      ;;
    --claude-dir)
      [[ $# -ge 2 ]] || { echo "sync.sh: --claude-dir requires a path" >&2; exit 1; }
      CLAUDE_DIR="$2"
      shift 2
      ;;
    --cursor-dir)
      [[ $# -ge 2 ]] || { echo "sync.sh: --cursor-dir requires a path" >&2; exit 1; }
      CURSOR_DIR="$2"
      shift 2
      ;;
    --ref)
      [[ $# -ge 2 ]] || { echo "sync.sh: --ref requires a value" >&2; exit 1; }
      REF_LABEL="$2"
      shift 2
      ;;
    -h|--help) usage; exit 0 ;;
    *)
      echo "Unknown option: $1" >&2
      usage >&2
      exit 1
      ;;
  esac
done

if [[ $SYNC_CLAUDE -eq 0 && $SYNC_CURSOR -eq 0 ]]; then
  SYNC_CLAUDE=1
  SYNC_CURSOR=1
fi

if [[ "$METHOD" != "copy" && "$METHOD" != "symlink" ]]; then
  echo "sync.sh: --method must be copy or symlink" >&2
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="${TPM_SKILLS_ROOT:-$(cd "$SCRIPT_DIR/.." && pwd)}"
SKILLS_DIR="$ROOT/skills"

if [[ ! -d "$SKILLS_DIR" ]]; then
  echo "sync.sh: missing skills directory at $SKILLS_DIR (set TPM_SKILLS_ROOT?)" >&2
  exit 1
fi

should_install_skill() {
  local name="$1"
  if [[ "$name" == "ci-review" ]]; then
    return 1
  fi
  if [[ ! -f "$SKILLS_DIR/$name/SKILL.md" ]]; then
    return 1
  fi
  if [[ "$name" == tpm-* ]] || [[ "$name" == tpmo-* ]] || [[ "$name" == workiva-* ]]; then
    return 0
  fi
  return 1
}

is_managed_dest_name() {
  local name="$1"
  if [[ "$name" == tpm-* ]] || [[ "$name" == tpmo-* ]] || [[ "$name" == workiva-* ]]; then
    return 0
  fi
  return 1
}

is_stale_prune_dest_name() {
  local name="$1"
  if [[ "$name" == tpm-* ]] || [[ "$name" == tpmo-* ]]; then
    return 0
  fi
  return 1
}

skill_name_is_current() {
  local name="$1"
  local s
  for s in "${SKILL_NAMES[@]}"; do
    if [[ "$s" == "$name" ]]; then
      return 0
    fi
  done
  return 1
}

# On --force, drop tpm-* / tpmo-* dest folders that are no longer in the repo
# (renames and deleted skills). workiva-* and unrelated skills are left alone.
prune_stale_managed_skills() {
  local target_root="$1"
  if [[ $FORCE -eq 0 || ! -d "$target_root" ]]; then
    return 0
  fi
  local dest name
  for dest in "$target_root"/*; do
    [[ -e "$dest" || -L "$dest" ]] || continue
    name="$(basename "$dest")"
    if ! is_stale_prune_dest_name "$name"; then
      continue
    fi
    if skill_name_is_current "$name"; then
      continue
    fi
    if [[ $DRY_RUN -eq 1 ]]; then
      echo "[dry-run] remove stale $dest"
    else
      rm -rf "$dest"
    fi
  done
}

# product is "claude" or "cursor"
skip_skill_for_product() {
  local name="$1"
  local product="$2"
  if [[ "$product" == "cursor" && "$name" == "tpm-async-standup-threads" ]]; then
    return 0
  fi
  return 1
}

# Resolve the commit SHA for manifest.source_commit: clone/checkouts use rev-parse;
# tarball extracts (no .git) fall back to git ls-remote for the install ref.
resolve_source_commit() {
  local root="$1"
  local ref_label="$2"

  if [[ -n "${TPM_SKILLS_SOURCE_COMMIT:-}" ]]; then
    printf '%s' "${TPM_SKILLS_SOURCE_COMMIT}"
    return 0
  fi

  if [[ -d "${root}/.git" ]] && command -v git >/dev/null 2>&1; then
    local sha
    sha="$(git -C "$root" rev-parse HEAD 2>/dev/null || true)"
    if [[ -n "$sha" ]]; then
      printf '%s' "$sha"
      return 0
    fi
  fi

  if ! command -v git >/dev/null 2>&1; then
    return 0
  fi

  local r="${ref_label:-master}"
  local remote_https="https://github.com/Workiva/tpm-skills.git"
  local sha=""

  sha="$(git ls-remote "$remote_https" "refs/heads/${r}" 2>/dev/null | awk 'NR==1{print $1}')"
  if [[ -z "$sha" ]]; then
    sha="$(git ls-remote "$remote_https" "refs/tags/${r}" 2>/dev/null | awk 'NR==1{print $1}')"
  fi
  if [[ -z "$sha" ]] && command -v ssh >/dev/null 2>&1; then
    sha="$(
      GIT_SSH_COMMAND="ssh -o BatchMode=yes -o ConnectTimeout=8" \
        git ls-remote "git@github.com:Workiva/tpm-skills.git" "refs/heads/${r}" 2>/dev/null \
        | awk 'NR==1{print $1}'
    )"
  fi
  if [[ -z "$sha" ]] && command -v ssh >/dev/null 2>&1; then
    sha="$(
      GIT_SSH_COMMAND="ssh -o BatchMode=yes -o ConnectTimeout=8" \
        git ls-remote "git@github.com:Workiva/tpm-skills.git" "refs/tags/${r}" 2>/dev/null \
        | awk 'NR==1{print $1}'
    )"
  fi

  printf '%s' "$sha"
}

run_ln_sf() {
  local src="$1"
  local dst="$2"
  if [[ $DRY_RUN -eq 1 ]]; then
    echo "[dry-run] ln -sfn $src $dst"
    return 0
  fi
  mkdir -p "$(dirname "$dst")"
  ln -sfn "$src" "$dst"
}

sync_skill_to_target() {
  local skill="$1"
  local target_root="$2"
  local dest="$target_root/$skill"
  local src="$SKILLS_DIR/$skill"

  if [[ -e "$dest" || -L "$dest" ]]; then
    if [[ $FORCE -eq 0 ]]; then
      echo "sync.sh: skip existing $dest (use --force to replace)" >&2
      return 2
    fi
    if [[ $DRY_RUN -eq 1 ]]; then
      echo "[dry-run] remove existing $dest"
    else
      rm -rf "$dest"
    fi
  fi

  if [[ "$METHOD" == "copy" ]]; then
    if [[ $DRY_RUN -eq 1 ]]; then
      echo "[dry-run] copy tree $src -> $dest"
      return 0
    fi
    mkdir -p "$dest"
    # POSIX cp -R; macOS cp supports -R
    cp -R "$src/." "$dest/"
  else
    run_ln_sf "$src" "$dest"
  fi
}

write_manifest() {
  local target_root="$1"
  local commit_sha="${2:-}"
  local manifest="$target_root/.tpm-skills-manifest.json"
  local skills_json="["
  local first=1
  local name
  for name in "${SKILL_NAMES[@]}"; do
    if [[ $first -eq 1 ]]; then
      first=0
    else
      skills_json+=", "
    fi
    skills_json+="\"$name\""
  done
  skills_json+="]"
  local installed_at
  installed_at="$(date -u +"%Y-%m-%dT%H:%M:%SZ")"
  local ref_json="null"
  if [[ -n "$REF_LABEL" ]]; then
    ref_json="\"${REF_LABEL//\"/\\\"}\""
  fi
  local tmp="$manifest.tmp.$$"
  if [[ $DRY_RUN -eq 1 ]]; then
    echo "[dry-run] write $manifest"
    return 0
  fi
  {
    echo "{"
    echo '  "schema": 1,'
    echo '  "repo": "Workiva/tpm-skills",'
    echo "  \"ref\": ${ref_json},"
    if [[ -n "$commit_sha" ]]; then
      echo "  \"source_commit\": \"${commit_sha}\","
    fi
    echo "  \"installed_at\": \"${installed_at}\","
    echo "  \"skills\": ${skills_json}"
    echo "}"
  } >"$tmp"
  mv -f "$tmp" "$manifest"
}

print_tpm_install_celebration() {
  cat <<'EOF'

┌──────────────────────────────────────────────────────────────────────────────────────────┐
│ tpm-skills installed · your TPM toolkit is ready                                         │
│ Every project in Claude Code or Cursor can use these skills.                             │
└──────────────────────────────────────────────────────────────────────────────────────────┘

 ________  _______   __       __  __  ______         _______    ______    ______   __    __ 
/        |/       \ /  \     /  |/  |/      \       /       \  /      \  /      \ /  |  /  |
$$$$$$$$/ $$$$$$$  |$$  \   /$$ |$$//$$$$$$  |      $$$$$$$  |/$$$$$$  |/$$$$$$  |$$ | /$$/ 
   $$ |   $$ |__$$ |$$$  \ /$$$ |$/ $$ \__$$/       $$ |__$$ |$$ |  $$ |$$ |  $$/ $$ |/$$/  
   $$ |   $$    $$/ $$$$  /$$$$ |   $$      \       $$    $$< $$ |  $$ |$$ |      $$  $$<   
   $$ |   $$$$$$$/  $$ $$ $$/$$ |    $$$$$$  |      $$$$$$$  |$$ |  $$ |$$ |   __ $$$$$  \  
   $$ |   $$ |      $$ |$$$/ $$ |   /  \__$$ |      $$ |  $$ |$$ \__$$ |$$ \__/  |$$ |$$  \ 
   $$ |   $$ |      $$ | $/  $$ |   $$    $$/       $$ |  $$ |$$    $$/ $$    $$/ $$ | $$  |
   $$/    $$/       $$/      $$/     $$$$$$/        $$/   $$/  $$$$$$/   $$$$$$/  $$/   $$/ 
                                                                                            
                                                                                            
                                                                                            

EOF
}

# Collect skill names (sorted, portable; skips non-directories)
SKILL_NAMES=()
while IFS= read -r base; do
  [[ -n "$base" ]] || continue
  if should_install_skill "$base"; then
    SKILL_NAMES+=("$base")
  fi
done < <(find "$SKILLS_DIR" -mindepth 1 -maxdepth 1 -type d 2>/dev/null | sed 's|.*/||' | LC_ALL=C sort)

if [[ ${#SKILL_NAMES[@]} -eq 0 ]]; then
  echo "sync.sh: no installable skills found under $SKILLS_DIR" >&2
  exit 1
fi

do_targets=()
do_products=()
if [[ $SYNC_CLAUDE -eq 1 ]]; then
  do_targets+=("$CLAUDE_DIR")
  do_products+=("claude")
fi
if [[ $SYNC_CURSOR -eq 1 ]]; then
  do_targets+=("$CURSOR_DIR")
  do_products+=("cursor")
fi

SOURCE_COMMIT_RESOLVED=""
if [[ $DRY_RUN -eq 0 ]]; then
  SOURCE_COMMIT_RESOLVED="$(resolve_source_commit "$ROOT" "$REF_LABEL")" || true
fi

HAD_SKIPS=0
for i in "${!do_targets[@]}"; do
  target_root="${do_targets[$i]}"
  product="${do_products[$i]}"
  target_complete=1
  if [[ $DRY_RUN -eq 0 ]]; then
    mkdir -p "$target_root"
  else
    echo "[dry-run] mkdir -p $target_root"
  fi
  prune_stale_managed_skills "$target_root"
  for skill in "${SKILL_NAMES[@]}"; do
    if skip_skill_for_product "$skill" "$product"; then
      continue
    fi
    if sync_skill_to_target "$skill" "$target_root"; then
      :
    else
      rc=$?
      if [[ $rc -eq 2 ]]; then
        target_complete=0
        HAD_SKIPS=1
      else
        exit "$rc"
      fi
    fi
  done
  if [[ $target_complete -eq 1 ]]; then
    write_manifest "$target_root" "$SOURCE_COMMIT_RESOLVED"
  else
    manifest="$target_root/.tpm-skills-manifest.json"
    if [[ $DRY_RUN -eq 1 ]]; then
      echo "[dry-run] remove stale $manifest"
    else
      rm -f "$manifest"
    fi
    echo "sync.sh: manifest omitted for $target_root because existing skills were skipped" >&2
  fi
done

if [[ $DRY_RUN -eq 1 ]]; then
  echo "sync.sh: would process ${#SKILL_NAMES[@]} managed skill(s) for: ${do_targets[*]}"
elif [[ $HAD_SKIPS -eq 1 ]]; then
  echo "sync.sh: processed ${#SKILL_NAMES[@]} managed skill(s); some existing folders were skipped"
else
  echo "sync.sh: installed ${#SKILL_NAMES[@]} skill(s) to: ${do_targets[*]}"
  print_tpm_install_celebration
fi
