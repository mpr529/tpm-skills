#!/usr/bin/env bash
# GitHub Actions helper: unittest for .github/scripts (Jira PR ticket helpers).
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"

if ! command -v uv >/dev/null 2>&1; then
  echo "uv is required to run GitHub Python tests. Install: https://docs.astral.sh/uv/getting-started/installation/" >&2
  exit 1
fi

pypi_prod_index="$(
  python3 -c 'import pathlib, re, sys
root = pathlib.Path(sys.argv[1])
text = (root / ".github" / "pyproject.toml").read_text()
match = re.search(r"name = \"pypi-prod\"\s*\nurl = \"([^\"]+)\"", text)
if not match:
    sys.exit("pypi-prod index url not found in .github/pyproject.toml")
print(match.group(1))' "$root"
)"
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
