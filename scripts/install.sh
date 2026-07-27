#!/usr/bin/env bash
#
# install.sh — entrypoint for "curl …/install.sh | bash" one-line installs.
#
# Flow:
#   1. If this file lives inside a checkout that already has skills/ next to scripts/,
#      run sync.sh from that tree (no download). Use --download to force a fresh GitHub fetch anyway.
#   2. Otherwise download a tarball for --ref (tries …/refs/heads/<ref> then …/refs/tags/<ref>),
#      extract to a temp directory, and run sync.sh from that extracted tree.
#   3. Arguments meant for sync.sh (--claude, --cursor, --force, …) are forwarded. This script owns
#      --ref for the GitHub ref; any duplicate --ref in forwarded args is stripped so the manifest
#      ref label matches install.sh. sync.sh records source_commit when it can resolve a SHA.
#
# Examples:
#   bash scripts/install.sh --claude
#   bash scripts/install.sh --ref master --cursor --force
#
set -euo pipefail

usage() {
  cat <<'EOF'
Usage: install.sh [--ref REF] [--download] [--help] [-- ...sync.sh flags ]

  --ref REF     Git branch or tag to fetch (default: master). Passed to sync as --ref for manifest.
  --download    Always download from GitHub even if running from a git clone.
  -h, --help    Show this help.

Any other arguments are forwarded to scripts/sync.sh (e.g. --claude, --cursor, --all, --dry-run, --force).

When executed from a checked-out repo (this script lives next to sync.sh and skills/ exists),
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

# install.sh owns --ref; strip duplicate --ref from args passed to sync.sh
SYNC_FILTERED=()
_i=0
while [[ $_i -lt ${#SYNC_ARGS[@]} ]]; do
  if [[ "${SYNC_ARGS[$_i]}" == "--ref" ]]; then
    _i=$((_i + 2))
    continue
  fi
  SYNC_FILTERED+=("${SYNC_ARGS[$_i]}")
  _i=$((_i + 1))
done
SYNC_ARGS=("${SYNC_FILTERED[@]+"${SYNC_FILTERED[@]}"}")

_me="${BASH_SOURCE[0]:-}"
SCRIPT_DIR=""
if [[ -n "$_me" && "$_me" != bash && "$_me" != */bash && "$_me" != /dev/fd/* && "$_me" != - ]]; then
  SCRIPT_DIR="$(cd "$(dirname "$_me")" && pwd)"
fi

if [[ $FORCE_DOWNLOAD -eq 0 && -n "$SCRIPT_DIR" && -f "$SCRIPT_DIR/sync.sh" ]]; then
  _root="$(cd "$SCRIPT_DIR/.." && pwd)"
  if [[ -d "$_root/skills" ]]; then
    export TPM_SKILLS_ROOT="$_root"
    exec bash "$SCRIPT_DIR/sync.sh" "${SYNC_ARGS[@]+"${SYNC_ARGS[@]}"}" --ref "$REF"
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
    echo "install.sh: hint: for a private GitHub repo, clone with git and run this script from the checkout (see README Quick Install)." >&2
    exit 1
  fi
fi

tar -xzf "$ARCHIVE" -C "$TMPROOT"
tops=()
while IFS= read -r line; do
  [[ -z "$line" ]] && continue
  tops+=("$line")
done < <(find "$TMPROOT" -mindepth 1 -maxdepth 1 -type d ! -name '.*' | LC_ALL=C sort)
_nt="${#tops[@]}"
if [[ "$_nt" -eq 0 ]]; then
  echo "install.sh: archive contained no top-level directory (ref=${REF})" >&2
  exit 1
fi
if [[ "$_nt" -gt 1 ]]; then
  echo "install.sh: archive contained ${_nt} top-level directories; expected exactly one (ref=${REF})" >&2
  exit 1
fi
TOP="${tops[0]}"
if [[ ! -d "$TOP/skills" ]]; then
  echo "install.sh: extracted tree has no skills/ at ${TOP}/ (ref=${REF})" >&2
  exit 1
fi

export TPM_SKILLS_ROOT="$TOP"
exec bash "$TOP/scripts/sync.sh" "${SYNC_ARGS[@]+"${SYNC_ARGS[@]}"}" --ref "$REF"
