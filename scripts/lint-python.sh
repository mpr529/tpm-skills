#!/usr/bin/env bash
# Lint and format-check the repo's Python with a pinned Ruff (config: ruff.toml).
# CI (`checks / github-python-tests`) and `pnpm run lint:py` both run this file, so the pin
# lives here only; Renovate bumps it. `--fix` applies fixes and formats instead of checking.
set -euo pipefail

RUFF_VERSION="0.17.1"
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
