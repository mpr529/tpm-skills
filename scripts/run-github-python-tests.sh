#!/usr/bin/env bash
# GitHub Actions helper: unittest for .github/scripts (Jira PR ticket helpers
# and the skill scanner). The scanner lives in a hyphenated folder, so
# `unittest discover` cannot reach it from .github/scripts — run it separately.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"

if ! command -v uv >/dev/null 2>&1; then
  echo "uv is required to run GitHub Python tests. Install: https://docs.astral.sh/uv/getting-started/installation/" >&2
  exit 1
fi

if [[ -n "${ARTIFACTORY_PRO_USER:-}" && -n "${ARTIFACTORY_PRO_PASS:-}" ]]; then
  export UV_INDEX_PYPI_PROD_USERNAME="${ARTIFACTORY_PRO_USER}"
  export UV_INDEX_PYPI_PROD_PASSWORD="${ARTIFACTORY_PRO_PASS}"
fi

cd "$root"
uv sync --frozen --project .github
cd .github/scripts
uv run --project "$root/.github" python -m unittest discover -p 'test_*.py' -v
cd skill-scanner
uv run --project "$root/.github" python -m unittest discover -p 'test_*.py' -v
