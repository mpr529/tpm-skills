#!/usr/bin/env bash
# Installs the pinned scanners behind `checks / skill-evaluator` into $TOOLS_DIR:
# SkillEvaluator (git commit), SkillSpector (release wheel, sha256-checked) and
# Gitleaks (release tarball, sha256-checked). Everything comes straight from
# pypi.org and github.com; no credentials are used. Runs on Linux (CI and Cursor
# Cloud Agents) and macOS, x86_64 or arm64.
#
# Bump a pin by changing it here, then run `pnpm run test:python`. A Gitleaks bump
# takes all four hashes from that release's gitleaks_<version>_checksums.txt.
set -euo pipefail

SKILLEVALUATOR_COMMIT="940ed63300f7a2e008c9bc1ef6ced84afc4c03cd"
SKILLSPECTOR_VERSION="2.13.4"
SKILLSPECTOR_SHA256="c5e7f290897c65018013a6e37022fabdd2ba1aeeb4994b65df2de8b0d536bea0"
GITLEAKS_VERSION="8.30.0"
GITLEAKS_SHA256_LINUX_X64="79a3ab579b53f71efd634f3aaf7e04a0fa0cf206b7ed434638d1547a2470a66e"
GITLEAKS_SHA256_LINUX_ARM64="b4cbbb6ddf7d1b2a603088cd03a4e3f7ce48ee7fd449b51f7de6ee2906f5fa2f"
GITLEAKS_SHA256_DARWIN_X64="ca221d012d247080c2f6f61f4b7a83bffa2453806b0c195c795bbe9a8c775ed5"
GITLEAKS_SHA256_DARWIN_ARM64="b251ab2bcd4cd8ba9e56ff37698c033ebf38582b477d21ebd86586d927cf87e7"
# Transitive Python dependencies resolve as of this date, so a rerun later
# installs the same set.
PYPI_CUTOFF="2026-11-16T00:00:00Z"
TOOL_PYTHON="3.12"

case "$(uname -s)-$(uname -m)" in
  Linux-x86_64) gitleaks_platform=linux_x64 gitleaks_sha="$GITLEAKS_SHA256_LINUX_X64" ;;
  Linux-aarch64 | Linux-arm64) gitleaks_platform=linux_arm64 gitleaks_sha="$GITLEAKS_SHA256_LINUX_ARM64" ;;
  Darwin-x86_64) gitleaks_platform=darwin_x64 gitleaks_sha="$GITLEAKS_SHA256_DARWIN_X64" ;;
  Darwin-arm64) gitleaks_platform=darwin_arm64 gitleaks_sha="$GITLEAKS_SHA256_DARWIN_ARM64" ;;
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

# The two tools take different flags for checking a file against a hash, so print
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

archive="gitleaks_${GITLEAKS_VERSION}_${gitleaks_platform}.tar.gz"
"${CURL[@]}" -o "$tools/$archive" \
  "https://github.com/gitleaks/gitleaks/releases/download/v${GITLEAKS_VERSION}/${archive}"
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
# retries, before the two venvs need it.
retry uv_public python install "$TOOL_PYTHON"

uv_public venv --python "$TOOL_PYTHON" "$tools/skillspector-venv"
retry uv_public pip install --python "$tools/skillspector-venv/bin/python" \
  --default-index "$PYPI_INDEX" --exclude-newer "$PYPI_CUTOFF" "$tools/$wheel"

uv_public venv --python "$TOOL_PYTHON" "$tools/skillevaluator-venv"
retry uv_public pip install --python "$tools/skillevaluator-venv/bin/python" \
  --default-index "$PYPI_INDEX" --exclude-newer "$PYPI_CUTOFF" \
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
