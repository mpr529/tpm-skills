#!/usr/bin/env bash
# Bootstrap: fetch Workiva/tpm-skills and run scripts/sync.sh (or use local clone when available).
# Usage: curl -fsSL .../install.sh | bash -s -- [--ref REF] [sync.sh args...]
# Examples:
#   bash scripts/install.sh --claude
#   bash scripts/install.sh --ref master --cursor --force

set -euo pipefail

usage() {
  cat <<'EOF'
Usage: install.sh [--ref REF] [--download] [--help] [-- ...sync.sh flags ]

  --ref REF     Git branch or tag to fetch (default: master). Passed to sync as --ref for manifest.
  --download    Always download from GitHub even if running from a git clone.
  -h, --help    Show this help.

Any other arguments are forwarded to scripts/sync.sh (e.g. --claude, --cursor, --all, --dry-run, --force).

When executed from a checked-out repo (this script lives next to sync.sh and agent-skills/ exists),
install defaults to using that tree. Piping from curl has no local tree and always downloads.
EOF
}

REF="master"
FORCE_DOWNLOAD=0
SYNC_ARGS=()

while [[ $# -gt 0 ]]; do
  case "$1" in
    --ref)
      [[ $# -ge 2 ]] || { echo "install.sh: --ref requires a value" >&2; exit 1; }
      REF="$2"
      shift 2
      ;;
    --download) FORCE_DOWNLOAD=1; shift ;;
    -h|--help) usage; exit 0 ;;
    --)
      shift
      SYNC_ARGS+=("$@")
      break
      ;;
    *)
      SYNC_ARGS+=("$1")
      shift
      ;;
  esac
done

_me="${BASH_SOURCE[0]:-}"
SCRIPT_DIR=""
if [[ -n "$_me" && "$_me" != bash && "$_me" != */bash && "$_me" != /dev/fd/* && "$_me" != - ]]; then
  SCRIPT_DIR="$(cd "$(dirname "$_me")" && pwd)"
fi

if [[ $FORCE_DOWNLOAD -eq 0 && -n "$SCRIPT_DIR" && -f "$SCRIPT_DIR/sync.sh" ]]; then
  _root="$(cd "$SCRIPT_DIR/.." && pwd)"
  if [[ -d "$_root/agent-skills" ]]; then
    export TPM_SKILLS_ROOT="$_root"
    exec bash "$SCRIPT_DIR/sync.sh" "${SYNC_ARGS[@]}" --ref "$REF"
  fi
fi

if ! command -v curl >/dev/null 2>&1; then
  echo "install.sh: curl is required to download the repository" >&2
  exit 1
fi
if ! command -v tar >/dev/null 2>&1; then
  echo "install.sh: tar is required to extract the archive" >&2
  exit 1
fi

TMPROOT="$(mktemp -d "${TMPDIR:-/tmp}/tpm-skills-install.XXXXXX")"
cleanup() {
  rm -rf "$TMPROOT"
}
trap cleanup EXIT

ARCHIVE="$TMPROOT/archive.tar.gz"
URL_BRANCH="https://github.com/Workiva/tpm-skills/archive/refs/heads/${REF}.tar.gz"
URL_TAG="https://github.com/Workiva/tpm-skills/archive/refs/tags/${REF}.tar.gz"

download_one() {
  local url="$1"
  curl -fsSL "$url" -o "$ARCHIVE"
}

set +e
download_one "$URL_BRANCH"
ok=$?
set -e
if [[ $ok -ne 0 ]]; then
  set +e
  download_one "$URL_TAG"
  ok2=$?
  set -e
  if [[ $ok2 -ne 0 ]]; then
    echo "install.sh: failed to download (tried branch and tag URLs for ref=${REF})" >&2
    exit 1
  fi
fi

tar -xzf "$ARCHIVE" -C "$TMPROOT"
TOP="$(find "$TMPROOT" -mindepth 1 -maxdepth 1 -type d ! -name '.*' | head -1)"
if [[ -z "$TOP" || ! -d "$TOP/agent-skills" ]]; then
  echo "install.sh: could not find extracted tpm-skills tree (ref=${REF})" >&2
  exit 1
fi

export TPM_SKILLS_ROOT="$TOP"
exec bash "$TOP/scripts/sync.sh" "${SYNC_ARGS[@]}" --ref "$REF"
