#!/usr/bin/env bash
# GitHub Actions helper: unittest for .github/scripts (Jira PR ticket helpers).
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"

if ! command -v uv >/dev/null 2>&1; then
  echo "uv is required to run GitHub Python tests. Install: https://docs.astral.sh/uv/getting-started/installation/" >&2
  exit 1
fi

pypi_prod_index="https://workivaeast.jfrog.io/workivaeast/api/pypi/pypi-prod/simple"
if [[ -n "${ARTIFACTORY_PRO_USER:-}" && -n "${ARTIFACTORY_PRO_PASS:-}" ]]; then
  export UV_INDEX_PYPI_PROD_USERNAME="${ARTIFACTORY_PRO_USER}"
  export UV_INDEX_PYPI_PROD_PASSWORD="${ARTIFACTORY_PRO_PASS}"
fi
# Match CI: gha-setup-credentials sets UV_DEFAULT_INDEX; local runs need the same
# sole default because pyproject.toml omits default = true on [[tool.uv.index]].
export UV_DEFAULT_INDEX="${UV_DEFAULT_INDEX:-$pypi_prod_index}"

cd "$root"
uv sync --frozen --project .github
cd .github/scripts
uv run --project "$root/.github" python -m unittest discover -p 'test_*.py' -v
