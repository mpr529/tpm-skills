#!/usr/bin/env bash
# Renovate bumps every pin below (customManagers in renovate.json); keep each on its own line in
# this form. SKILLEVALUATOR_COMMIT is the commit SKILLEVALUATOR_VERSION tags, and Renovate moves
# the two together.
set -euo pipefail

SKILLEVALUATOR_VERSION="v1.2.1"
SKILLEVALUATOR_COMMIT="f7fcd35d79d0506fadbd79f2b3ff384c98bd10f3"
SKILLSPECTOR_VERSION="2.13.7"
SEMGREP_VERSION="1.187.0"
GITLEAKS_VERSION="8.30.0"
# Python packages, including each tool's dependencies, install only once they are this old: the
# same 7 day hold Renovate and pnpm apply.
PYPI_MIN_AGE="7 days"
TOOL_PYTHON="3.12"

# Semgrep publishes no wheel for Intel macOS; SkillEvaluator then skips its Semgrep scan there.
semgrep_wheel=true
case "$(uname -s)-$(uname -m)" in
  Linux-x86_64) gitleaks_platform=linux_x64 ;;
  Linux-aarch64 | Linux-arm64) gitleaks_platform=linux_arm64 ;;
  Darwin-x86_64) gitleaks_platform=darwin_x64 semgrep_wheel=false ;;
  Darwin-arm64) gitleaks_platform=darwin_arm64 ;;
  *)
    echo "install-skill-evaluator.sh supports Linux and macOS on x86_64 or arm64, not $(uname -s)-$(uname -m)." >&2
    exit 1
    ;;
esac
for tool in uv curl tar git; do
  command -v "$tool" >/dev/null 2>&1 || {
    echo "$tool is required." >&2
    exit 1
  }
done
# Linux ships sha256sum; macOS ships shasum (sha256sum there needs Homebrew coreutils).
if command -v sha256sum >/dev/null 2>&1; then
  sha256_of() { sha256sum "$1" | awk '{ print $1 }'; }
elif command -v shasum >/dev/null 2>&1; then
  sha256_of() { shasum -a 256 "$1" | awk '{ print $1 }'; }
else
  echo "sha256sum or shasum is required." >&2
  exit 1
fi

tools="${TOOLS_DIR:-${RUNNER_TEMP:-/tmp}/skill-evaluator-tools}"
mkdir -p "$tools/bin"

# sha256sum and shasum take different flags for checking a file against a hash, so print
# the hash and compare it here.
verify() {
  local actual
  actual="$(sha256_of "$2")"
  [[ "$actual" == "$1" ]] || {
    echo "::error::sha256 mismatch for $2 (expected $1, got $actual)" >&2
    exit 1
  }
}

# GitHub downloads from the CI runner have failed with curl error 22 (HTTP 618) and then passed
# on the next run. curl's own --retry skips that status, so the downloads below add
# --retry-all-errors, and --max-time turns a stalled transfer into a failure that is retried.
CURL=(curl -fsSL --retry 4 --retry-all-errors --connect-timeout 20 --max-time 300)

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

# The release's own checksums file catches a truncated or corrupted download.
gitleaks_release="https://github.com/gitleaks/gitleaks/releases/download/v${GITLEAKS_VERSION}"
archive="gitleaks_${GITLEAKS_VERSION}_${gitleaks_platform}.tar.gz"
checksums="gitleaks_${GITLEAKS_VERSION}_checksums.txt"
"${CURL[@]}" -o "$tools/$archive" "${gitleaks_release}/${archive}"
"${CURL[@]}" -o "$tools/$checksums" "${gitleaks_release}/${checksums}"
gitleaks_sha="$(awk -v name="$archive" '$2 == name { print $1 }' "$tools/$checksums")"
[[ "$gitleaks_sha" =~ ^[0-9a-f]{64}$ ]] || {
  echo "::error::$checksums has no sha256 for $archive" >&2
  exit 1
}
verify "$gitleaks_sha" "$tools/$archive"
tar -xzf "$tools/$archive" -C "$tools/bin" gitleaks

# A developer shell often points uv and pip at a private index with credentials
# in the URL. Drop those and any uv config file so this installs from pypi.org
# without credentials on every machine, as it does in CI.
uv_public() {
  env -u UV_INDEX_URL -u UV_DEFAULT_INDEX -u UV_INDEX -u UV_EXTRA_INDEX_URL \
    -u PIP_INDEX_URL -u PIP_EXTRA_INDEX_URL -u UV_CONFIG_FILE \
    uv "$@" --no-config
}
PYPI_INDEX="https://pypi.org/simple"

# uv downloads a managed CPython from GitHub when the runner has none, so fetch it once, with
# retries, before the venvs need it.
retry uv_public python install "$TOOL_PYTHON"

# Each tool gets its own venv, so one tool's dependencies cannot change another's.
pip_install() {
  local venv="$1"
  shift
  uv_public venv --python "$TOOL_PYTHON" "$tools/$venv"
  retry uv_public pip install --python "$tools/$venv/bin/python" \
    --default-index "$PYPI_INDEX" --exclude-newer "$PYPI_MIN_AGE" "$@"
}

pip_install skillspector-venv "skillspector==${SKILLSPECTOR_VERSION}"
pip_install skillevaluator-venv \
  "skillevaluator @ git+https://github.com/NVIDIA/SkillEvaluator.git@${SKILLEVALUATOR_COMMIT}"
ln -sf "$tools/skillevaluator-venv/bin/skillevaluator" "$tools/bin/skillevaluator"

if [[ "$semgrep_wheel" == true ]]; then
  pip_install semgrep-venv --only-binary semgrep "semgrep==${SEMGREP_VERSION}"
  ln -sf "$tools/semgrep-venv/bin/semgrep" "$tools/bin/semgrep"
else
  echo "Semgrep ${SEMGREP_VERSION} has no Intel macOS wheel; Code Risk Analysis skips Semgrep here (CI runs it)." >&2
fi
export SKILLEVALUATOR_SKILLSPECTOR_PATH="$tools/skillspector-venv/bin/skillspector"

if [[ -n "${GITHUB_PATH:-}" ]]; then
  echo "$tools/bin" >>"$GITHUB_PATH"
fi
if [[ -n "${GITHUB_ENV:-}" ]]; then
  echo "SKILLEVALUATOR_SKILLSPECTOR_PATH=$SKILLEVALUATOR_SKILLSPECTOR_PATH" >>"$GITHUB_ENV"
fi

PATH="$tools/bin:$PATH" skillevaluator doctor --tier 1 || true
