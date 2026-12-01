#!/usr/bin/env bash
# Installs the pinned scanners behind `checks / skill-evaluator` into $TOOLS_DIR:
# SkillEvaluator (git commit), SkillSpector (release wheel, sha256-checked) and
# Gitleaks (release tarball, sha256-checked). Everything comes straight from
# pypi.org and github.com; no credentials are used.
#
# Bump a pin by changing it here, then run `pnpm run test:python`.
set -euo pipefail

SKILLEVALUATOR_COMMIT="940ed63300f7a2e008c9bc1ef6ced84afc4c03cd"
SKILLSPECTOR_VERSION="2.13.4"
SKILLSPECTOR_SHA256="c5e7f290897c65018013a6e37022fabdd2ba1aeeb4994b65df2de8b0d536bea0"
GITLEAKS_VERSION="8.30.0"
GITLEAKS_SHA256="79a3ab579b53f71efd634f3aaf7e04a0fa0cf206b7ed434638d1547a2470a66e"
# Transitive Python dependencies resolve as of this date, so a rerun later
# installs the same set.
PYPI_CUTOFF="2026-11-16T00:00:00Z"
TOOL_PYTHON="3.12"

if [[ "$(uname -s)-$(uname -m)" != "Linux-x86_64" ]]; then
  echo "install-skill-evaluator.sh supports linux x86_64 only (Gitleaks pin)." >&2
  exit 1
fi
for tool in uv curl sha256sum tar git; do
  command -v "$tool" >/dev/null 2>&1 || {
    echo "$tool is required." >&2
    exit 1
  }
done

tools="${TOOLS_DIR:-${RUNNER_TEMP:-/tmp}/skill-evaluator-tools}"
mkdir -p "$tools/bin"

verify() {
  echo "$1  $2" | sha256sum --check --status || {
    echo "::error::sha256 mismatch for $2 (expected $1)" >&2
    exit 1
  }
}

# GitHub downloads from the CI runner have failed with curl error 22 (HTTP 618) and then passed
# on the next run. curl's own --retry skips that status, so the downloads below add
# --retry-all-errors, and --max-time turns a stalled transfer into a failure that is retried.
CURL=(curl -fsSL --retry 4 --retry-all-errors --connect-timeout 20 --max-time 300)

# Runs a network step up to RETRY_ATTEMPTS times (default 3), sleeping attempt * RETRY_DELAY_SECONDS
# (default 5) between tries, and returns the last exit status. The log names the last argument,
# which is the URL, wheel, package or Python version being fetched.
retry() {
  local attempts="${RETRY_ATTEMPTS:-3}" delay="${RETRY_DELAY_SECONDS:-5}" attempt status
  for ((attempt = 1; ; attempt++)); do
    "$@" && return 0
    status=$?
    if ((attempt >= attempts)); then
      echo "::error::failed after ${attempt} attempts (exit ${status}): ${*: -1}" >&2
      return "$status"
    fi
    echo "attempt ${attempt} of ${attempts} failed (exit ${status}), retrying in $((attempt * delay))s: ${*: -1}" >&2
    sleep $((attempt * delay))
  done
}

wheel="skillspector-${SKILLSPECTOR_VERSION}-py3-none-any.whl"
"${CURL[@]}" -o "$tools/$wheel" \
  "https://github.com/NVIDIA/SkillSpector/releases/download/v${SKILLSPECTOR_VERSION}/${wheel}"
verify "$SKILLSPECTOR_SHA256" "$tools/$wheel"

archive="gitleaks_${GITLEAKS_VERSION}_linux_x64.tar.gz"
"${CURL[@]}" -o "$tools/$archive" \
  "https://github.com/gitleaks/gitleaks/releases/download/v${GITLEAKS_VERSION}/${archive}"
verify "$GITLEAKS_SHA256" "$tools/$archive"
tar -xzf "$tools/$archive" -C "$tools/bin" gitleaks

# uv downloads a managed CPython from GitHub when the runner has none, so fetch it once, with
# retries, before the two venvs need it.
retry uv python install "$TOOL_PYTHON"

uv venv --python "$TOOL_PYTHON" "$tools/skillspector-venv"
retry uv pip install --python "$tools/skillspector-venv/bin/python" \
  --exclude-newer "$PYPI_CUTOFF" "$tools/$wheel"

uv venv --python "$TOOL_PYTHON" "$tools/skillevaluator-venv"
retry uv pip install --python "$tools/skillevaluator-venv/bin/python" \
  --exclude-newer "$PYPI_CUTOFF" \
  "skillevaluator @ git+https://github.com/NVIDIA/SkillEvaluator.git@${SKILLEVALUATOR_COMMIT}"

ln -sf "$tools/skillevaluator-venv/bin/skillevaluator" "$tools/bin/skillevaluator"
export SKILLEVALUATOR_SKILLSPECTOR_PATH="$tools/skillspector-venv/bin/skillspector"
export SKILLEVALUATOR_BANDIT_PATH="$tools/skillevaluator-venv/bin/bandit"

if [[ -n "${GITHUB_PATH:-}" ]]; then
  echo "$tools/bin" >>"$GITHUB_PATH"
fi
if [[ -n "${GITHUB_ENV:-}" ]]; then
  {
    echo "SKILLEVALUATOR_SKILLSPECTOR_PATH=$SKILLEVALUATOR_SKILLSPECTOR_PATH"
    echo "SKILLEVALUATOR_BANDIT_PATH=$SKILLEVALUATOR_BANDIT_PATH"
  } >>"$GITHUB_ENV"
fi

PATH="$tools/bin:$PATH" skillevaluator doctor --tier 1 || true
