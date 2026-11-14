#!/usr/bin/env bash
set -euo pipefail

RUFF_VERSION="0.17.4"
root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root"

if ! command -v uvx >/dev/null 2>&1; then
  echo "uv is required to lint Python. Install: https://docs.astral.sh/uv/getting-started/installation/" >&2
  exit 1
fi

ruff=(uvx "ruff@${RUFF_VERSION}")
if [[ "${1:-}" == "--fix" ]]; then
  "${ruff[@]}" check --fix .
  "${ruff[@]}" format .
else
  "${ruff[@]}" check .
  "${ruff[@]}" format --check .
fi
