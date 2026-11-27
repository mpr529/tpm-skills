#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

# shellcheck source=.cursor/wk-auth.sh
. .cursor/wk-auth.sh

[ "$(uname -s)" = "Linux" ] || { echo "refusing: not Linux" >&2; exit 1; }
# cloud_agent_vm (wk-auth.sh) also passes under the `checks / cloud-agent` CI shim.
cloud_agent_vm || { echo "refusing: not a Cloud Agent VM" >&2; exit 1; }

NODE_MAJOR="$(tr -d '[:space:]' < .nvmrc)"
# Parsed with sed: Node is not installed yet on a stock runner, and a Node bump is
# exactly what this script has to survive. Drops any +sha suffix.
PNPM_VERSION="$(sed -n 's/^[[:space:]]*"packageManager":[[:space:]]*"[^@"]*@\([^"+]*\).*/\1/p' package.json)"
[ -n "${PNPM_VERSION}" ] || { echo "no pnpm version in package.json packageManager" >&2; exit 1; }

# The helpers below move a finished build into /usr/local only after it is complete, so a
# failed copy or move never leaves a tool half-written or missing.

# Moves the finished directory $1 to $2. A directory already at $2 is set aside
# first and put back if the move fails, so $2 is never left missing or half-written.
swap_in_dir() {
  local staging="$1" dest="$2" old="$2.old"
  sudo rm -rf "${old}"
  if [ -e "${dest}" ] || [ -L "${dest}" ]; then
    sudo mv "${dest}" "${old}" || {
      sudo rm -rf "${staging}"
      return 1
    }
  fi
  if ! sudo mv "${staging}" "${dest}"; then
    sudo rm -rf "${staging}"
    if [ -e "${old}" ]; then
      sudo mv "${old}" "${dest}"
    fi
    return 1
  fi
  sudo rm -rf "${old}"
}

# Copies the tree at $1 beside $2, then swaps it in. A failed copy leaves $2 as it was.
# The chmod matters: $1 is a mktemp dir (0700), and cp -a hands its mode to the copy.
install_tree() {
  local src="$1" dest="$2" staging="$2.staging"
  sudo rm -rf "${staging}"
  if ! { sudo mkdir -p "$(dirname "${dest}")" "${staging}" &&
    sudo cp -a --no-preserve=ownership "${src}/." "${staging}/" &&
    sudo chmod 755 "${staging}"; }; then
    sudo rm -rf "${staging}"
    return 1
  fi
  swap_in_dir "${staging}" "${dest}"
}

# Points the symlink $2 at $1. The link is built beside $2 and renamed over it, so $2
# keeps resolving to the old target until the new one is in place.
swap_in_link() {
  local target="$1" link="$2" tmp="$2.new"
  sudo rm -f "${tmp}"
  if ! { sudo ln -s "${target}" "${tmp}" && sudo mv -fT "${tmp}" "${link}"; }; then
    sudo rm -f "${tmp}"
    return 1
  fi
}

# Node is the one toolchain download that stays outside Artifactory. The registry
# has no nodejs.org mirror, and its npm `node-linux-x64` package is not cached, so
# the Cloud Agent token gets a 403 when it asks Artifactory to pull it through.
# The tarball is checked against nodejs.org's SHASUMS256.txt for the pinned version.
ensure_node() {
  if node --version 2>/dev/null | grep -q "^v${NODE_MAJOR}\\."; then
    return 0
  fi
  local arch
  case "$(uname -m)" in
    x86_64) arch=x64 ;;
    aarch64 | arm64) arch=arm64 ;;
    *)
      echo "no Node build for $(uname -m)" >&2
      return 1
      ;;
  esac
  # Newest LTS of the .nvmrc major; newest release of it when it has no LTS yet.
  local patch
  patch="$(curl -fsSL "https://nodejs.org/dist/index.json" | NODE_MAJOR="${NODE_MAJOR}" node -e "
    const major = process.env.NODE_MAJOR;
    const rows = JSON.parse(require('fs').readFileSync(0, 'utf8'));
    const ofMajor = rows.filter((r) => r.version.startsWith('v' + major + '.'));
    const row = ofMajor.find((r) => r.lts) || ofMajor[0];
    if (!row) throw new Error('No Node release for major ' + major);
    process.stdout.write(row.version.slice(1));
  ")"
  local file="node-v${patch}-linux-${arch}.tar.xz" tmp expected
  tmp="$(mktemp -d)"
  curl -fsSL -o "${tmp}/${file}" "https://nodejs.org/dist/v${patch}/${file}"
  curl -fsSL -o "${tmp}/SHASUMS256.txt" "https://nodejs.org/dist/v${patch}/SHASUMS256.txt"
  expected="$(awk -v f="${file}" '$2 == f { print $1 }' "${tmp}/SHASUMS256.txt")"
  if [ -z "${expected}" ] || ! (cd "${tmp}" && echo "${expected}  ${file}" | sha256sum --check --quiet -); then
    rm -rf "${tmp}"
    echo "Node ${patch} (${file}) failed its SHA-256 check" >&2
    return 1
  fi
  install_node_from_tarball "${tmp}/${file}" "${patch}" || {
    rm -rf "${tmp}"
    return 1
  }
  rm -rf "${tmp}"
}

# Unpacks the Node tarball $1 (release $2) into a temp dir, checks that its node runs, and
# installs it under /usr/local/lib/nodejs-$2. The node, npm and npx links switch over only
# after that, so a failed unpack or copy leaves the Node already in /usr/local untouched.
install_node_from_tarball() {
  local tarball="$1" patch="$2" unpacked prefix bin
  unpacked="$(mktemp -d)"
  if ! tar -xJ -C "${unpacked}" --strip-components=1 -f "${tarball}" ||
    [ "$("${unpacked}/bin/node" --version 2>/dev/null)" != "v${patch}" ]; then
    rm -rf "${unpacked}"
    echo "Node ${patch} did not unpack to a working node" >&2
    return 1
  fi
  prefix="/usr/local/lib/nodejs-${patch}"
  install_tree "${unpacked}" "${prefix}" || {
    rm -rf "${unpacked}"
    return 1
  }
  rm -rf "${unpacked}"
  # node goes last: ensure_node treats a matching `node` as "installed", so a rerun after a
  # failed switch must still see the old one and finish npm and npx.
  for bin in npm npx node; do
    swap_in_link "${prefix}/bin/${bin}" "/usr/local/bin/${bin}" || return 1
    if [[ -d /usr/local/cargo/bin ]]; then
      swap_in_link "/usr/local/bin/${bin}" "/usr/local/cargo/bin/${bin}" || return 1
    fi
  done
}

cloud_path() {
  export PATH="/usr/local/cargo/bin:/usr/local/bin:${HOME}/.wk/bin:${PATH:-}"
}

# Fails unless npm resolves packages through Workiva's Artifactory, so a missing
# or unmanaged ~/.npmrc cannot quietly fall back to the public registry. Runs in
# $TMPDIR because package.json's devEngines makes npm refuse to run in the repo.
require_artifactory_npm() {
  local registry host=workivaeast.jfrog.io
  registry="$(cd "${TMPDIR:-/tmp}" && npm config get registry)"
  case "${registry}" in
    "https://${host}/"*) ;;
    *)
      echo "npm registry is not Artifactory (${host}); run wk login and link_registry_auth first" >&2
      return 1
      ;;
  esac
}

# True when the file $1 resolves to can be exec'd directly: an ELF binary or a
# script with a shebang. `npm install --ignore-scripts` leaves a shebang-less sh
# placeholder instead, which a shell or glibc execvp runs but a bare execve
# rejects with ENOEXEC.
pnpm_is_directly_executable() {
  # Empty, not unset: read leaves it untouched when $1 is missing, and the
  # callers run under set -u.
  local magic=""
  # stderr is redirected first so a missing or dangling $1 stays quiet.
  LC_ALL=C IFS= read -r -n 4 magic 2>/dev/null <"$(readlink -f "$1")" || true
  [ "${magic:0:2}" = '#!' ] || [ "${magic}" = $'\177ELF' ]
}

# pnpm 12 is a thin `pnpm` wrapper package plus one `@pnpm/exe.<target>` package
# that carries the native binary. Both come from Artifactory (npm-prod) with the
# credentials `wk login` leaves in npm's config, in CI as on the VM, so JFrog
# Curation's cooldown and malware policies apply to them like any other
# dependency, and `npm pack` checks each tarball against the registry's sha512.
# The binary is placed the way the wrapper's own postinstall does it (install.js);
# no GitHub release and no Corepack are involved.
install_pnpm_from_artifactory() {
  local target tmp wrapper native root install_dir
  case "$(uname -m)" in
    x86_64) target=linux-x64 ;;
    aarch64 | arm64) target=linux-arm64 ;;
    *)
      echo "no pnpm build for $(uname -m)" >&2
      return 1
      ;;
  esac
  require_artifactory_npm || return 1
  wrapper="pnpm-${PNPM_VERSION}.tgz"
  native="pnpm-exe.${target}-${PNPM_VERSION}.tgz"
  tmp="$(mktemp -d)"
  if ! (cd "${tmp}" && npm pack --loglevel=error "pnpm@${PNPM_VERSION}" "@pnpm/exe.${target}@${PNPM_VERSION}" >/dev/null) ||
    [ ! -s "${tmp}/${wrapper}" ] || [ ! -s "${tmp}/${native}" ]; then
    rm -rf "${tmp}"
    echo "could not fetch pnpm ${PNPM_VERSION} (pnpm and @pnpm/exe.${target}) from Artifactory." >&2
    echo "A 403 means the version is inside JFrog Curation's cooldown or no one has cached it yet; a 401 means wk login failed." >&2
    return 1
  fi
  root="${tmp}/pnpm"
  # Each step is guarded so a failure returns here (and cleans up $tmp) even
  # under setup.sh's set -e, instead of exiting the script mid-install.
  if ! { mkdir -p "${root}/node_modules/@pnpm/exe.${target}" &&
    tar -xzf "${tmp}/${wrapper}" -C "${root}" --strip-components=1 &&
    tar -xzf "${tmp}/${native}" -C "${root}/node_modules/@pnpm/exe.${target}" --strip-components=1 &&
    (cd "${root}" && node install.js) &&
    rm -rf "${root}/node_modules"; }; then
    rm -rf "${tmp}"
    echo "could not unpack pnpm ${PNPM_VERSION} or run its install.js" >&2
    return 1
  fi
  if [ ! -x "${root}/pnpm" ] || [ ! -d "${root}/dist" ] || ! pnpm_is_directly_executable "${root}/pnpm"; then
    rm -rf "${tmp}"
    echo "pnpm ${PNPM_VERSION} from Artifactory is missing a native pnpm or dist/" >&2
    return 1
  fi
  install_dir="/usr/local/lib/pnpm-${PNPM_VERSION}"
  # The Cursor image ships /usr/local/cargo/bin; a stock runner does not.
  if ! { install_tree "${root}" "${install_dir}" &&
    sudo mkdir -p /usr/local/cargo/bin &&
    swap_in_link "${install_dir}/pnpm" /usr/local/cargo/bin/pnpm &&
    swap_in_link /usr/local/cargo/bin/pnpm /usr/local/bin/pnpm; }; then
    rm -rf "${tmp}"
    echo "could not install pnpm ${PNPM_VERSION} into ${install_dir}" >&2
    return 1
  fi
  sudo rm -f /usr/local/bin/pnpx
  rm -rf "${tmp}"
}

# A pnpm that is not this script's install at the pinned version, or that a bare
# execve cannot run, is replaced.
ensure_pnpm() {
  local current
  cloud_path
  current="$(command -v pnpm 2>/dev/null || true)"
  case "$(readlink -f "${current}" 2>/dev/null || true)" in
    "/usr/local/lib/pnpm-${PNPM_VERSION}/"*)
      if pnpm --version 2>/dev/null | grep -qxF "${PNPM_VERSION}" &&
        pnpm_is_directly_executable "${current}"; then
        return 0
      fi
      ;;
  esac
  # Always Artifactory, never Corepack or a GitHub release: Corepack is missing
  # from Node 26 builds and `sudo corepack` can't find one outside sudo's
  # secure_path, and Cloud Agent setup stays inside Artifactory. One path also
  # means the CI shim tests exactly what the VM runs.
  install_pnpm_from_artifactory
  pnpm --version | grep -qxF "${PNPM_VERSION}"
}

ensure_node
cloud_path
cloud_wk_login
# In CI the gh token is the job's GH_TOKEN; wk login was its only user, so
# dependency lifecycle scripts in `pnpm install` never see it.
unset GH_TOKEN
ensure_pnpm
pnpm install --frozen-lockfile
