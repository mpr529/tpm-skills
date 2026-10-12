#!/usr/bin/env bash
# Refresh Workiva registry credentials on every agent boot (tokens do not survive snapshots).
set -euo pipefail

[ "$(uname -s)" = "Linux" ] || exit 0
[ "$(hostname)" = "cursor" ] || exit 0

export PATH="$HOME/.wk/bin:$PATH"
if ! command -v wk >/dev/null 2>&1; then
  echo "start: wk not installed — run install first" >&2
  exit 0
fi

unset HOMEBREW_GITHUB_API_TOKEN 2>/dev/null || true
mkdir -p ~/.docker
export HOMEBREW_GITHUB_API_TOKEN="$(gh auth token)"
wk login --force || {
  echo "start: wk login failed" >&2
  exit 0
}
# shellcheck source=/dev/null
[ -f "$HOME/.wk/profile" ] && source "$HOME/.wk/profile"
