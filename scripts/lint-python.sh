#!/usr/bin/env bash
set -euo pipefail

RUFF_VERSION="0.17.5"
root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root"

# Checked before uv, so `pnpm run ci` works on a Cloud Agent VM, which has no uv.
if [ -z "$(git ls-files '*.py')" ]; then
  echo "lint-python: no Python files tracked; nothing to lint"
  exit 0
fi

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
