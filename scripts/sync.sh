#!/usr/bin/env bash
#
# sync.sh — copy TPM agent skills from this repo into global IDE skill folders.
#
# Flow:
#   1. Find repo root (TPM_SKILLS_ROOT or parent of this script). Require agent-skills/ there.
#   2. List subdirs of agent-skills/; keep only folders that match tpm-* or workiva-* and contain
#      SKILL.md. Always skip ci-review (GitHub Actions only; not for end-user installs).
#   3. For each chosen target (--claude → ~/.claude/skills, --cursor → ~/.cursor/skills, or both),
#      copy or symlink each skill folder into that directory. Without --force, existing folders
#      are left alone so personal edits are not overwritten by mistake.
#   4. Optionally copy process-reference/ into the target as .../process-reference/ (--with-process-reference).
#   5. Write .tpm-skills-manifest.json (repo name, ref label, source_commit when resolvable,
#      timestamp, list of skill ids).
#
# Portable: bash 3.2+. See README or run: ./scripts/sync.sh --help
#

set -euo pipefail

usage() {
  cat <<'EOF'
Usage: sync.sh [--claude|--cursor|--all] [--dry-run] [--force] [--method copy|symlink]
       [--with-process-reference] [--claude-dir DIR] [--cursor-dir DIR] [--ref REF]

  --claude / --cursor   Sync only that product's global skills directory.
  --all                 Sync both (default if neither --claude nor --cursor is given).
  --dry-run             Print actions without writing files.
  --force               Overwrite existing skill folders that match the managed namespace.
  --method              copy (default) or symlink from source into targets.
  --with-process-reference  Also mirror process-reference/*.md into each target under process-reference/.
  --claude-dir / --cursor-dir  Override default ~/.claude/skills and ~/.cursor/skills.

Environment:
  TPM_SKILLS_ROOT           Repo root containing agent-skills/ (default: parent of scripts/).
  TPM_SKILLS_SOURCE_COMMIT  Optional; if set, written as manifest source_commit as-is (advanced).

Skips agent-skills/ci-review (CI-only; see README / CONTRIBUTING).
Only installs agent skill folders whose name matches tpm-* or workiva-* and contains SKILL.md.
EOF
}

DRY_RUN=0
FORCE=0
METHOD="copy"
SYNC_CLAUDE=0
SYNC_CURSOR=0
WITH_PROCESS=0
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
    --with-process-reference) WITH_PROCESS=1; shift ;;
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
AGENT_SKILLS="$ROOT/agent-skills"
PROC_REF="$ROOT/process-reference"

if [[ ! -d "$AGENT_SKILLS" ]]; then
  echo "sync.sh: missing agent-skills at $AGENT_SKILLS (set TPM_SKILLS_ROOT?)" >&2
  exit 1
fi

should_install_skill() {
  local name="$1"
  if [[ "$name" == "ci-review" ]]; then
    return 1
  fi
  if [[ ! -f "$AGENT_SKILLS/$name/SKILL.md" ]]; then
    return 1
  fi
  if [[ "$name" == tpm-* ]] || [[ "$name" == workiva-* ]]; then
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

run_rsync_copy() {
  local src="$1"
  local dst="$2"
  if [[ $DRY_RUN -eq 1 ]]; then
    echo "[dry-run] mirror-with-delete ${src}/ -> ${dst}/"
    return 0
  fi
  mkdir -p "$dst"
  if command -v rsync >/dev/null 2>&1; then
    rsync -a --delete "${src}/" "${dst}/"
  else
    rm -rf "${dst:?}"
    mkdir -p "$dst"
    cp -R "${src}/." "${dst}/"
  fi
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

sync_agent_skill_to_target() {
  local skill="$1"
  local target_root="$2"
  local dest="$target_root/$skill"
  local src="$AGENT_SKILLS/$skill"

  if [[ -e "$dest" || -L "$dest" ]]; then
    if [[ $FORCE -eq 0 ]]; then
      echo "sync.sh: skip existing $dest (use --force to replace)" >&2
      return 0
    fi
  fi

  if [[ "$METHOD" == "copy" ]]; then
    if [[ $DRY_RUN -eq 1 ]]; then
      echo "[dry-run] copy tree $src -> $dest"
      return 0
    fi
    rm -rf "$dest"
    mkdir -p "$dest"
    # POSIX cp -R; macOS cp supports -R
    cp -R "$src/." "$dest/"
  else
    run_ln_sf "$src" "$dest"
  fi
}

sync_process_reference_to_target() {
  local target_root="$1"
  local dest_root="$target_root/process-reference"
  if [[ ! -d "$PROC_REF" ]]; then
    echo "sync.sh: no process-reference at $PROC_REF; skipping" >&2
    return 0
  fi
  if [[ $DRY_RUN -eq 1 ]]; then
    echo "[dry-run] mirror $PROC_REF -> $dest_root"
    return 0
  fi
  mkdir -p "$dest_root"
  if [[ $FORCE -eq 1 ]]; then
    run_rsync_copy "$PROC_REF" "$dest_root"
  else
    # merge without --delete so we do not wipe unknown files in dest
    if command -v rsync >/dev/null 2>&1; then
      rsync -a "${PROC_REF}/" "${dest_root}/"
    else
      cp -R "$PROC_REF/." "$dest_root/"
    fi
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
  if [[ $DRY_RUN -eq 1 ]]; then
    return 0
  fi
  cat <<'EOF'

┌──────────────────────────────────────────────────────────────────────────────────────────┐
│ tpm-skills installed · agents upgraded · your TPM toolkit is ready — great work!         │
│ Every project in this agent can use these skills. Ship the plan. You've got this.        │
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
done < <(find "$AGENT_SKILLS" -mindepth 1 -maxdepth 1 -type d 2>/dev/null | sed 's|.*/||' | LC_ALL=C sort)

if [[ ${#SKILL_NAMES[@]} -eq 0 ]]; then
  echo "sync.sh: no installable skills found under $AGENT_SKILLS" >&2
  exit 1
fi

do_targets=()
if [[ $SYNC_CLAUDE -eq 1 ]]; then
  do_targets+=("$CLAUDE_DIR")
fi
if [[ $SYNC_CURSOR -eq 1 ]]; then
  do_targets+=("$CURSOR_DIR")
fi

SOURCE_COMMIT_RESOLVED=""
if [[ $DRY_RUN -eq 0 ]]; then
  SOURCE_COMMIT_RESOLVED="$(resolve_source_commit "$ROOT" "$REF_LABEL")" || true
fi

for target_root in "${do_targets[@]}"; do
  if [[ $DRY_RUN -eq 0 ]]; then
    mkdir -p "$target_root"
  else
    echo "[dry-run] mkdir -p $target_root"
  fi
  for skill in "${SKILL_NAMES[@]}"; do
    sync_agent_skill_to_target "$skill" "$target_root"
  done
  if [[ $WITH_PROCESS -eq 1 ]]; then
    sync_process_reference_to_target "$target_root"
  fi
  write_manifest "$target_root" "$SOURCE_COMMIT_RESOLVED"
done

echo "sync.sh: installed ${#SKILL_NAMES[@]} skill(s) to: ${do_targets[*]}"
print_tpm_install_celebration
