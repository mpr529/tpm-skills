#!/usr/bin/env bash
set -euo pipefail
CURSOR_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "${CURSOR_DIR}/.."

# shellcheck source=wk-auth.sh
source "${CURSOR_DIR}/wk-auth.sh"

[ "$(uname -s)" = "Linux" ] || { echo "refusing: not Linux" >&2; exit 1; }
# cloud_agent_vm (wk-auth.sh) also passes under the `checks / cloud-agent` CI shim.
cloud_agent_vm || { echo "refusing: not a Cloud Agent VM" >&2; exit 1; }

# Parsed with sed: Node may be the wrong major or missing on a stock runner, and a
# Node bump is exactly what this script has to survive. Only devEngines holds a
# "runtime" or "packageManager" object in package.json.
NODE_MAJOR="$(sed -n '/"runtime":[[:space:]]*{/,/}/s/^[[:space:]]*"version":[[:space:]]*"[^0-9"]*\([0-9][0-9]*\).*/\1/p' package.json)"
# Both values reach sudo paths, a URL, and an npm pack spec, so reject anything but a plain number.
[[ "${NODE_MAJOR}" =~ ^[0-9]+$ ]] || { echo "devEngines.runtime.version must start with a Node major such as ^22.0.0, got: ${NODE_MAJOR}" >&2; exit 1; }
PNPM_VERSION="$(sed -n '/"packageManager":[[:space:]]*{/,/}/s/^[[:space:]]*"version":[[:space:]]*"\([^"]*\)".*/\1/p' package.json)"
[ -n "${PNPM_VERSION}" ] || { echo "no pnpm version in package.json devEngines.packageManager" >&2; exit 1; }
[[ "${PNPM_VERSION}" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "devEngines.packageManager.version must be X.Y.Z, got: ${PNPM_VERSION}" >&2; exit 1; }

# Residual: NODE_MAJOR and PNPM_VERSION are read from the checkout and reach the sudo paths
# below. The two patterns above admit only digits and dots, so a value cannot add a path
# part or a shell word, and the Node tarball is checked against the release checksum. No other
# value read from the checkout may reach sudo unless it is validated the same way first.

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
  # nodejs.org keeps the newest release of each major under latest-v<major>.x. Read
  # it with awk, not node: the Node on hand may be the wrong major or missing.
  local patch
  patch="$(curl -fsSL "https://nodejs.org/dist/latest-v${NODE_MAJOR}.x/SHASUMS256.txt" |
    awk -v arch="${arch}" '
      $2 ~ ("^node-v[0-9.]+-linux-" arch "\\.tar\\.xz$") {
        v = $2
        sub(/^node-v/, "", v)
        sub("-linux-" arch "\\.tar\\.xz$", "", v)
        print v
        exit
      }')"
  if [ -z "${patch}" ]; then
    echo "No Node release for major ${NODE_MAJOR} on nodejs.org" >&2
    return 1
  fi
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

# pnpm 12 is a thin `pnpm` wrapper package plus one `@pnpm/exe.<target>` package
# that carries the native binary. Both come from Artifactory (npm-prod) with the
# credentials `wk login` leaves in npm's config, in CI as on the VM, so JFrog Curation's cooldown and malware policies apply to them like any other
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
  mkdir -p "${root}/node_modules/@pnpm/exe.${target}"
  tar -xzf "${tmp}/${wrapper}" -C "${root}" --strip-components=1
  tar -xzf "${tmp}/${native}" -C "${root}/node_modules/@pnpm/exe.${target}" --strip-components=1
  (cd "${root}" && node install.js)
  rm -rf "${root}/node_modules"
  if [ ! -x "${root}/pnpm" ] || [ ! -d "${root}/dist" ]; then
    rm -rf "${tmp}"
    echo "pnpm ${PNPM_VERSION} from Artifactory is missing pnpm or dist/" >&2
    return 1
  fi
  install_dir="/usr/local/lib/pnpm-${PNPM_VERSION}"
  install_tree "${root}" "${install_dir}" || {
    rm -rf "${tmp}"
    return 1
  }
  # The Cursor image ships /usr/local/cargo/bin; a stock runner does not.
  sudo mkdir -p /usr/local/cargo/bin
  swap_in_link "${install_dir}/pnpm" /usr/local/cargo/bin/pnpm &&
    swap_in_link /usr/local/cargo/bin/pnpm /usr/local/bin/pnpm || {
    rm -rf "${tmp}"
    return 1
  }
  sudo rm -f /usr/local/bin/pnpx
  rm -rf "${tmp}"
}

# True when the file $1 resolves to can be exec'd directly: an ELF binary or a
# script with a shebang. `npm install --ignore-scripts` leaves a shebang-less sh
# placeholder instead, which a shell or glibc execvp runs but a bare execve
# (a Node child process) rejects with ENOEXEC.
pnpm_is_directly_executable() {
  # Empty, not unset: read leaves it untouched when $1 is missing, and the
  # callers run under set -u.
  local magic=""
  # stderr is redirected first so a missing or dangling $1 stays quiet.
  LC_ALL=C IFS= read -r -n 4 magic 2>/dev/null <"$(readlink -f "$1")" || true
  [ "${magic:0:2}" = '#!' ] || [ "$magic" = $'\177ELF' ]
}

ensure_pnpm() {
  cloud_path
  local install_dir="/usr/local/lib/pnpm-${PNPM_VERSION}" found
  found="$(command -v pnpm 2>/dev/null || true)"
  # A pnpm of the right version that Corepack or the image provides does not count:
  # only the Artifactory install, run directly, ends the setup early.
  if [ -n "${found}" ] &&
    [ "$(readlink -f "${found}" 2>/dev/null || true)" = "${install_dir}/pnpm" ] &&
    pnpm --version 2>/dev/null | grep -qx "${PNPM_VERSION}" &&
    pnpm_is_directly_executable "${found}"; then
    return 0
  fi
  # Always Artifactory, never Corepack or a GitHub release: Corepack is missing
  # from Node 26 builds and `sudo corepack` can't find one outside sudo's
  # secure_path, and Cloud Agent setup stays inside Artifactory. One path also
  # means the CI shim tests exactly what the VM runs.
  install_pnpm_from_artifactory
  pnpm --version | grep -qx "${PNPM_VERSION}"
}

ensure_node
cloud_path
cloud_wk_login
# Print the wk build wk-backend served, so a failed Cloud Agent run shows which build it was.
wk --version
# In CI the gh token is the job's GH_TOKEN; wk login was its only user, so
# dependency lifecycle scripts in `pnpm install` never see it.
unset GH_TOKEN
ensure_pnpm
pnpm install --frozen-lockfile
