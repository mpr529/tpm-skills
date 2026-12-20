#!/usr/bin/env bash
# Renovate bumps every pin below (customManagers in renovate.json); keep each on its own line in
# this form. A _COMMIT or _SHA256 line belongs to the _VERSION line above it, and Renovate moves
# the two together: SKILLEVALUATOR_COMMIT is the commit the tag points at, SKILLSPECTOR_SHA256
# the release's wheel, and GITLEAKS_CHECKSUMS_SHA256 the release's checksums file.
set -euo pipefail

SKILLEVALUATOR_VERSION="v1.4.0"
SKILLEVALUATOR_COMMIT="38ff45ea3e78c87f7f55db996a69ad239ee9cc88"
SKILLSPECTOR_VERSION="v2.13.8"
SKILLSPECTOR_SHA256="ad3e91a23830434d798cba46d3cf7b431990f64e6b7397939713305e55da1332"
SEMGREP_VERSION="1.189.0"
GITLEAKS_VERSION="v8.30.1"
GITLEAKS_CHECKSUMS_SHA256="061476c21adaf5441516f96f185c1a4706a83cd6329b9b38762271b3d4a52fae"
# Python dependencies resolve as of the newest upload among the pinned PyPI releases, so the same
# pins always install the same set. A pinned release younger than this fails: the same 7 day hold
# Renovate and pnpm apply.
PYPI_MIN_AGE_DAYS=7
TOOL_PYTHON="3.12"

semgrep_skip=""
wheel_arch=""
case "$(uname -s)-$(uname -m)" in
  Linux-x86_64) gitleaks_platform=linux_x64 wheel_arch=x86_64 ;;
  Linux-aarch64 | Linux-arm64) gitleaks_platform=linux_arm64 wheel_arch=aarch64 ;;
  Darwin-x86_64) gitleaks_platform=darwin_x64 semgrep_skip="Semgrep ${SEMGREP_VERSION} has no Intel macOS wheel" ;;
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

# The same truthy values SkillEvaluator accepts for SKILLEVALUATOR_REQUIRE_SEMGREP.
require_semgrep=false
case "$(printf '%s' "${SKILLEVALUATOR_REQUIRE_SEMGREP:-}" | tr -d '[:space:]' | tr '[:upper:]' '[:lower:]')" in
  1 | true | yes) require_semgrep=true ;;
esac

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

wheel="skillspector-${SKILLSPECTOR_VERSION#v}-py3-none-any.whl"
"${CURL[@]}" -o "$tools/$wheel" \
  "https://github.com/NVIDIA/SkillSpector/releases/download/${SKILLSPECTOR_VERSION}/${wheel}"
verify "$SKILLSPECTOR_SHA256" "$tools/$wheel"

gitleaks_release="https://github.com/gitleaks/gitleaks/releases/download/${GITLEAKS_VERSION}"
archive="gitleaks_${GITLEAKS_VERSION#v}_${gitleaks_platform}.tar.gz"
checksums="gitleaks_${GITLEAKS_VERSION#v}_checksums.txt"
"${CURL[@]}" -o "$tools/$checksums" "${gitleaks_release}/${checksums}"
verify "$GITLEAKS_CHECKSUMS_SHA256" "$tools/$checksums"
"${CURL[@]}" -o "$tools/$archive" "${gitleaks_release}/${archive}"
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

"${CURL[@]}" -o "$tools/pypi-semgrep.json" "https://pypi.org/pypi/semgrep/${SEMGREP_VERSION}/json"
# SkillSpector installs from the GitHub wheel above. Its PyPI upload only moves the cutoff, so a
# release that reaches PyPI late, or never, still installs.
rm -f "$tools/pypi-skillspector.json"
"${CURL[@]}" -o "$tools/pypi-skillspector.json" \
  "https://pypi.org/pypi/skillspector/${SKILLSPECTOR_VERSION#v}/json" ||
  echo "SkillSpector ${SKILLSPECTOR_VERSION#v} has no PyPI entry; the cutoff uses Semgrep's upload alone." >&2
glibc=""
if [[ -n "$wheel_arch" ]]; then
  glibc="$(getconf GNU_LIBC_VERSION 2>/dev/null | awk '{ print $2 }' || true)"
fi
# Prints the cutoff, a tab, and why this machine cannot take the pinned Semgrep wheel (empty when
# it can). Semgrep's manylinux tag names the oldest glibc it runs on. Only Semgrep installs from
# PyPI, so only Semgrep is held for PYPI_MIN_AGE_DAYS.
pypi_plan="$(node - "$PYPI_MIN_AGE_DAYS" "$wheel_arch" "$glibc" \
  "$tools/pypi-semgrep.json" "$tools/pypi-skillspector.json" <<'JS'
const { existsSync, readFileSync } = require('node:fs');
const [minAgeDays, arch, glibc, semgrepPath, skillspectorPath] = process.argv.slice(2);
const DAY = 86_400_000;
const parts = (version) => version.split('.').slice(0, 2).map(Number);
const older = (a, b) => a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]);
const uploadedAt = (release) =>
  Math.max(...release.urls.map((file) => Date.parse(file.upload_time_iso_8601)));
const semgrep = JSON.parse(readFileSync(semgrepPath, 'utf8'));
const { version } = semgrep.info;
let newest = uploadedAt(semgrep);
if (Date.now() - newest < Number(minAgeDays) * DAY) {
  const day = new Date(newest).toISOString().slice(0, 10);
  console.error(`::error::semgrep ${version} was uploaded ${day}, under ${minAgeDays} days ago`);
  process.exit(1);
}
if (skillspectorPath && existsSync(skillspectorPath)) {
  try {
    const uploaded = uploadedAt(JSON.parse(readFileSync(skillspectorPath, 'utf8')));
    if (Number.isFinite(uploaded)) newest = Math.max(newest, uploaded);
  } catch {
    console.error('SkillSpector PyPI metadata is unreadable; the cutoff uses Semgrep alone.');
  }
}
let reason = '';
if (arch && glibc) {
  const pattern = new RegExp(`manylinux_(\\d+)_(\\d+)_${arch}\\.whl$`);
  const tags = semgrep.urls
    .map((file) => pattern.exec(file.filename))
    .filter(Boolean)
    .map((match) => [Number(match[1]), Number(match[2])]);
  const need = tags.reduce((low, tag) => (low && !older(tag, low) ? low : tag), null);
  if (!need) reason = `Semgrep ${version} has no manylinux ${arch} wheel`;
  else if (older(parts(glibc), need))
    reason = `Semgrep ${version} needs glibc ${need.join('.')} or newer, and this machine has ${glibc}`;
}
const cutoff = new Date(Math.floor(newest / 1000) * 1000 + 1000).toISOString().replace('.000Z', 'Z');
console.log(`${cutoff}\t${reason}`);
JS
)"
IFS=$'\t' read -r pypi_cutoff glibc_reason <<<"$pypi_plan"
semgrep_skip="${semgrep_skip:-$glibc_reason}"
echo "Python packages resolve as of ${pypi_cutoff}, the newest pinned PyPI upload." >&2

# Each tool gets its own venv, so one tool's dependencies cannot change another's.
pip_install() {
  local venv="$1"
  shift
  uv_public venv --clear --python "$TOOL_PYTHON" "$tools/$venv"
  retry uv_public pip install --python "$tools/$venv/bin/python" \
    --default-index "$PYPI_INDEX" --exclude-newer "$pypi_cutoff" "$@"
}

pip_install skillspector-venv "$tools/$wheel"
pip_install skillevaluator-venv \
  "skillevaluator @ git+https://github.com/NVIDIA/SkillEvaluator.git@${SKILLEVALUATOR_COMMIT}"
ln -sf "$tools/skillevaluator-venv/bin/skillevaluator" "$tools/bin/skillevaluator"
installed="$("$tools/bin/skillevaluator" --version | awk '{ print $NF }')"
[[ "$installed" == "${SKILLEVALUATOR_VERSION#v}" ]] || {
  echo "::error::SKILLEVALUATOR_COMMIT installs skillevaluator ${installed}, not ${SKILLEVALUATOR_VERSION}; take both lines from the same tag" >&2
  exit 1
}

if [[ -z "$semgrep_skip" ]]; then
  pip_install semgrep-venv --only-binary semgrep "semgrep==${SEMGREP_VERSION}"
  ln -sf "$tools/semgrep-venv/bin/semgrep" "$tools/bin/semgrep"
elif [[ "$require_semgrep" == true ]]; then
  echo "::error::${semgrep_skip}, and SKILLEVALUATOR_REQUIRE_SEMGREP is set." >&2
  exit 1
else
  echo "${semgrep_skip}; Code Risk Analysis skips Semgrep here (CI requires it)." >&2
fi
export SKILLEVALUATOR_SKILLSPECTOR_PATH="$tools/skillspector-venv/bin/skillspector"

if [[ -n "${GITHUB_PATH:-}" ]]; then
  echo "$tools/bin" >>"$GITHUB_PATH"
fi
if [[ -n "${GITHUB_ENV:-}" ]]; then
  echo "SKILLEVALUATOR_SKILLSPECTOR_PATH=$SKILLEVALUATOR_SKILLSPECTOR_PATH" >>"$GITHUB_ENV"
fi

# doctor fails when Semgrep is missing, so a machine that skipped it probes only SkillSpector;
# Gitleaks and Bandit were installed above from a checked archive and a resolved venv.
if [[ -z "$semgrep_skip" ]]; then
  PATH="$tools/bin:$PATH" skillevaluator doctor --tier 1
else
  PATH="$tools/bin:$PATH" skillevaluator doctor --tier 1 --checks security
fi
