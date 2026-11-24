# shellcheck shell=bash

# shellcheck disable=SC2034
CLOUD_ENV_FILE=/etc/profile.d/tpm-skills-cloud-agent.sh
CURSOR_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

require_cloud_agent_vm() {
  if [ "$(uname -s)" != "Linux" ] || [ "$(hostname)" != "cursor" ]; then
    echo "refusing: not a Cursor Cloud Agent VM (need Linux with hostname 'cursor')" >&2
    exit 1
  fi
}

as_root() {
  if [ "$(id -u)" -eq 0 ]; then
    "$@"
  else
    sudo "$@"
  fi
}

ARTIFACTORY_HOST=workivaeast.jfrog.io

# Fails unless npm resolves packages through Workiva's Artifactory, so a missing
# or unmanaged ~/.npmrc cannot quietly fall back to the public registry. Runs in
# $TMPDIR because package.json's devEngines makes npm refuse to run in the repo.
require_artifactory_npm() {
  local registry
  registry="$(cd "${TMPDIR:-/tmp}" && npm config get registry)"
  case "$registry" in
    "https://${ARTIFACTORY_HOST}/"*) ;;
    *)
      echo "npm registry is not Artifactory (${ARTIFACTORY_HOST}); run wk login and link_registry_auth first" >&2
      return 1
      ;;
  esac
}

# Installs the pnpm that package.json `packageManager` names, with its links in
# $1 (the .nvmrc Node's bin directory, ahead of the image's on PATH). Run from
# the repo root. A pnpm that did not come from here is replaced. Always the
# `pnpm` npm package from Artifactory, never Corepack and never a GitHub
# release: Corepack pulls @pnpm/exe.* from the npm registry, which Artifactory
# does not cache, so `corepack prepare` can exit 0 and leave a pnpm that fails.
# One path also means the `checks / cloud-agent` job runs exactly what the VM
# runs.
ensure_pnpm() {
  local node_bin="$1" version
  version="$(node -p "require('./package.json').packageManager.split('@')[1].split('+')[0]")"
  case "$(readlink -f "$node_bin/pnpm" 2>/dev/null || true)" in
    "$HOME/.local/lib/pnpm-${version}/"*)
      if pnpm --version 2>/dev/null | grep -qxF "$version" && pnpm_is_directly_executable "$node_bin/pnpm"; then
        return 0
      fi
      ;;
  esac
  install_pnpm_from_artifactory "$version" "$node_bin"
  pnpm --version | grep -qxF "$version"
}

# True when the file $1 resolves to can be exec'd directly: an ELF binary or a
# script with a shebang. `npm install --ignore-scripts` leaves a shebang-less sh
# placeholder instead, which a shell or glibc execvp runs but a bare execve
# (Python subprocess.run) rejects with ENOEXEC.
pnpm_is_directly_executable() {
  # Empty, not unset: read leaves it untouched when $1 is missing, and the
  # callers run under set -u.
  local magic=""
  # stderr is redirected first so a missing or dangling $1 stays quiet.
  LC_ALL=C IFS= read -r -n 4 magic 2>/dev/null <"$(readlink -f "$1")" || true
  [ "${magic:0:2}" = '#!' ] || [ "$magic" = $'\177ELF' ]
}

# Copies the tree at $1 beside $2 and swaps it in, then runs the remaining
# arguments as a command (for example the link that points at the new tree). If
# the copy, the swap or that command fails, the previous $2 is put back, so a
# failure at any step leaves the previous install working. cp -a copies $1's own
# mode onto the staging directory, so it is set to 755 whatever the umask was.
install_tree() {
  local src="$1" dest="$2" staging="$2.staging" old="$2.old"
  shift 2
  rm -rf "$staging" "$old"
  if ! { mkdir -p "$(dirname "$dest")" "$staging" &&
    cp -a "$src/." "$staging/" &&
    chmod 755 "$staging"; }; then
    rm -rf "$staging"
    return 1
  fi
  if [ -e "$dest" ] || [ -L "$dest" ]; then
    if ! mv "$dest" "$old"; then
      rm -rf "$staging"
      return 1
    fi
  fi
  if mv "$staging" "$dest" && { [ $# -eq 0 ] || "$@"; }; then
    rm -rf "$old"
    return 0
  fi
  rm -rf "$staging"
  if [ -e "$old" ] || [ -L "$old" ]; then
    rm -rf "$dest"
    mv "$old" "$dest"
  elif [ -e "$dest" ]; then
    rm -rf "$dest"
  fi
  return 1
}

# Points the symlink $2 at $1. The link is built beside $2 and renamed over it, so
# $2 keeps resolving to the old target until the new one is in place. The target
# is a file, so plain mv replaces the old link (no GNU-only -T needed).
swap_in_link() {
  local target="$1" link="$2" tmp="$2.new"
  rm -f "$tmp"
  if ! { ln -s "$target" "$tmp" && mv -f "$tmp" "$link"; }; then
    rm -f "$tmp"
    return 1
  fi
}

# pnpm 12 is a thin `pnpm` wrapper package plus one `@pnpm/exe.<target>` package
# that carries the native binary. Both come from Artifactory (npm-prod) with the
# credentials `wk login` leaves in npm's config, so JFrog Curation's cooldown and
# malware policies apply to them like any other dependency, and `npm pack` checks
# each tarball against the registry's sha512. The binary is placed the way the
# wrapper's own postinstall does it (install.js), which is what `npm install
# --ignore-scripts` skipped: that left a shebang-less sh placeholder that a shell
# runs but a bare execve (Python subprocess.run) rejects with ENOEXEC. No GitHub
# release and no Corepack are involved. Installs $1 into ~/.local/lib/pnpm-$1 and
# links it into $2, the Node bin directory.
install_pnpm_from_artifactory() {
  local version="$1" node_bin="$2" target tmp wrapper native root install_dir
  case "$(uname -m)" in
    x86_64) target=linux-x64 ;;
    aarch64 | arm64) target=linux-arm64 ;;
    *)
      echo "no pnpm build for $(uname -m)" >&2
      return 1
      ;;
  esac
  require_artifactory_npm || return 1
  wrapper="pnpm-${version}.tgz"
  native="pnpm-exe.${target}-${version}.tgz"
  tmp="$(mktemp -d)"
  if ! (cd "$tmp" && npm pack --loglevel=error "pnpm@${version}" "@pnpm/exe.${target}@${version}" >/dev/null) ||
    [ ! -s "$tmp/$wrapper" ] || [ ! -s "$tmp/$native" ]; then
    rm -rf "$tmp"
    echo "could not fetch pnpm ${version} (pnpm and @pnpm/exe.${target}) from Artifactory." >&2
    echo "A 403 means the version is inside JFrog Curation's cooldown or no one has cached it yet; a 401 means wk login failed." >&2
    return 1
  fi
  root="$tmp/pnpm"
  # Each step is guarded so a failure returns here (and cleans up $tmp) even
  # under install.sh's set -e, instead of exiting the script mid-install.
  if ! { mkdir -p "$root/node_modules/@pnpm/exe.${target}" &&
    tar -xzf "$tmp/$wrapper" -C "$root" --strip-components=1 &&
    tar -xzf "$tmp/$native" -C "$root/node_modules/@pnpm/exe.${target}" --strip-components=1 &&
    (cd "$root" && node install.js) &&
    rm -rf "$root/node_modules"; }; then
    rm -rf "$tmp"
    echo "could not unpack pnpm ${version} or run its install.js" >&2
    return 1
  fi
  if [ ! -x "$root/pnpm" ] || [ ! -d "$root/dist" ] || ! pnpm_is_directly_executable "$root/pnpm"; then
    rm -rf "$tmp"
    echo "pnpm ${version} from Artifactory is missing a native pnpm or dist/" >&2
    return 1
  fi
  install_dir="$HOME/.local/lib/pnpm-${version}"
  # The link moves inside install_tree, so a failed link swap puts the previous
  # install back instead of leaving the link pointing at a deleted path.
  if ! install_tree "$root" "$install_dir" swap_in_link "$install_dir/pnpm" "$node_bin/pnpm"; then
    rm -rf "$tmp"
    echo "could not install pnpm ${version} into ${install_dir}" >&2
    return 1
  fi
  rm -f "$node_bin/pnpx"
  rm -rf "$tmp"
}

# The pypi-prod index url from .github/pyproject.toml.
pypi_prod_index() {
  sed -n '/^name = "pypi-prod"$/{n;s/^url = "\(.*\)"$/\1/p;}' "$CURSOR_DIR/../.github/pyproject.toml"
}

# Sets UV_VERSION and the per-arch uv release SHA-256 pins from install.sh, the
# one file that holds them, so start.sh checks the same constants install.sh does.
load_uv_pins() {
  local name
  for name in UV_VERSION UV_RELEASE_SHA256_X86_64 UV_RELEASE_SHA256_AARCH64; do
    printf -v "$name" '%s' "$(sed -n "s/^${name}=//p" "$CURSOR_DIR/install.sh")"
  done
}

# Installs the uv $1 from Artifactory's PyPI index $2, linked into ~/.local/bin;
# a uv that did not come from here is replaced. The `uv` wheel from Artifactory
# comes first. Only a confirmed absence there (the index answers HTTP 404, or
# lists no manylinux wheel for the pin) falls back to the astral-sh/uv GitHub
# release tarball, and that tarball must match the SHA-256 pinned in
# install.sh (UV_RELEASE_SHA256_X86_64 and _AARCH64, read from the shell). Every
# other failure fails closed: a non-Artifactory index, a wheel that fails its
# SHA-256, a 401/403/5xx or transport error, a missing wheel file, or a wheel
# that does not unpack. curl and python3's standard library do the work because
# pip is not on every runner and wk's profile exports a public extra pip index.
# $install_dir/source records which path installed it. A github-release install
# is never final: each ensure_uv asks Artifactory again and replaces it as soon
# as Artifactory serves the pin.
ensure_uv() {
  local version="$1" index="$2" uv="$HOME/.local/bin/uv" status=0 cached=""
  case "$(readlink -f "$uv" 2>/dev/null || true)" in
    "$HOME/.local/lib/uv-${version}/"*)
      if [ "$("$uv" --version | awk '{ print $2 }')" = "$version" ]; then
        cached="$(cat "$HOME/.local/lib/uv-${version}/source" 2>/dev/null || true)"
        if [ "$cached" = artifactory ]; then
          return 0
        fi
      fi
      ;;
  esac
  install_uv_from_artifactory "$version" "$index" || status=$?
  case "$status" in
    0) ;;
    "$UV_ABSENT")
      if [ "$cached" = github-release ]; then
        echo "uv ${version} is still not on Artifactory; keeping the pinned astral-sh/uv GitHub release install" >&2
        return 0
      fi
      echo "uv ${version} is not on Artifactory; falling back to the SHA-256-pinned astral-sh/uv GitHub release" >&2
      install_uv_from_github "$version" || return 1
      ;;
    *) return 1 ;;
  esac
  [ "$("$uv" --version | awk '{ print $2 }')" = "$version" ]
}

# install_uv_from_artifactory returns this when the index answered HTTP 404 or
# lists no wheel for the pin: the only results that allow the GitHub fallback.
UV_ABSENT=4

install_uv_from_artifactory() {
  local version="$1" index="$2" install_dir="$HOME/.local/lib/uv-$1" tmp pick url sha http pick_status staging
  case "$index" in
    "https://${ARTIFACTORY_HOST}/"*) ;;
    *)
      echo "uv index is not Artifactory (${ARTIFACTORY_HOST}): ${index}" >&2
      return 1
      ;;
  esac
  tmp="$(mktemp -d)"
  # Artifactory answers the HTML simple index with a 404; PEP 691 JSON works.
  # ensure_uv calls this under ||, which turns off set -e, so every step that can
  # fail returns on its own. No -f: the status code, not curl's exit code, tells
  # a missing package (404) from an auth, server, or transport failure.
  http="$(curl -sSL --netrc -H 'Accept: application/vnd.pypi.simple.v1+json' \
    -w '%{http_code}' "${index%/}/uv/" -o "$tmp/uv.json")" || {
    rm -rf "$tmp"
    echo "uv index request failed before an HTTP status; no GitHub fallback" >&2
    return 1
  }
  case "$http" in
    200) ;;
    404)
      rm -rf "$tmp"
      echo "uv index answered HTTP 404 for the uv package" >&2
      return "$UV_ABSENT"
      ;;
    *)
      rm -rf "$tmp"
      echo "uv index answered HTTP ${http}; no GitHub fallback" >&2
      return 1
      ;;
  esac
  pick_status=0
  pick="$(python3 - "$tmp/uv.json" "${index%/}/uv/" "$version" "$(uname -m)" <<'PY'
import json, re, sys
from urllib.parse import urljoin

ABSENT = 4
path, base, version, machine = sys.argv[1:]
arch = {"x86_64": "x86_64", "aarch64": "aarch64", "arm64": "aarch64"}.get(machine)
if arch is None:
    sys.exit(f"no uv wheel for {machine}")
pattern = re.compile(rf"^uv-{re.escape(version)}-py3-none-(manylinux[^-]*_{arch}[^-]*)\.whl$")
# Several manylinux wheels can match (uv 0.13.0 on aarch64 lists manylinux_2_17
# and manylinux_2_28). Take the first by filename: that is the lowest glibc
# floor, and it makes the pick the same on every run.
files = sorted(
    (f for f in json.load(open(path))["files"] if pattern.match(f["filename"])),
    key=lambda f: f["filename"],
)
if not files:
    print(f"Artifactory lists no uv {version} manylinux wheel for {arch}", file=sys.stderr)
    sys.exit(ABSENT)
if not files[0].get("hashes", {}).get("sha256"):
    sys.exit(f"Artifactory lists the uv {version} wheel for {arch} without a sha256")
# The digest is hex, so it never holds a space. It goes first so the URL can be
# the rest of the line.
print(files[0]["hashes"]["sha256"], urljoin(base, files[0]["url"]))
PY
  )" || pick_status=$?
  if [ "$pick_status" -ne 0 ]; then
    rm -rf "$tmp"
    if [ "$pick_status" -eq "$UV_ABSENT" ]; then
      return "$UV_ABSENT"
    fi
    return 1
  fi
  sha="${pick%% *}"
  url="${pick#* }"
  curl -fsSL --netrc "$url" -o "$tmp/uv.whl" || {
    rm -rf "$tmp"
    return 1
  }
  if [ "$(sha256sum "$tmp/uv.whl" | awk '{ print $1 }')" != "$sha" ]; then
    rm -rf "$tmp"
    echo "uv ${version} wheel failed its SHA-256 check" >&2
    return 1
  fi
  # Unpack beside the live install and swap it in only once it is complete, so a
  # failed unpack leaves a working install (the github-release one this replaces)
  # and the uv symlinks pointing at it.
  staging="$install_dir.staging"
  rm -rf "$staging"
  mkdir -p "$staging/bin" "$HOME/.local/bin" || {
    rm -rf "$tmp" "$staging"
    return 1
  }
  python3 - "$tmp/uv.whl" "$staging/bin" <<'PY' || {
import os, sys, zipfile

wheel, dest = sys.argv[1:]
with zipfile.ZipFile(wheel) as zf:
    for name in ("uv", "uvx"):
        member = next((n for n in zf.namelist() if n.endswith(f".data/scripts/{name}")), None)
        if member is None:
            sys.exit(f"uv wheel has no {name}")
        target = os.path.join(dest, name)
        with open(target, "wb") as out:
            out.write(zf.read(member))
        os.chmod(target, 0o755)
PY
    rm -rf "$tmp" "$staging"
    return 1
  }
  rm -rf "$tmp"
  printf 'artifactory\n' >"$staging/source"
  swap_in_dir "$staging" "$install_dir" || return 1
  link_uv "$install_dir"
}

# Moves the finished directory $1 to $2. A directory already at $2 is set aside
# first and put back if the move fails, so $2 is never left missing or half-written.
swap_in_dir() {
  local staging="$1" dest="$2" old="$2.old"
  rm -rf "$old"
  if [ -e "$dest" ] || [ -L "$dest" ]; then
    mv "$dest" "$old" || {
      rm -rf "$staging"
      return 1
    }
  fi
  if ! mv "$staging" "$dest"; then
    rm -rf "$staging"
    if [ -e "$old" ]; then
      mv "$old" "$dest"
    fi
    return 1
  fi
  rm -rf "$old"
}

# Installs the uv $1 from its astral-sh/uv GitHub release into the same
# ~/.local/lib/uv-<version> layout. The tarball must match the SHA-256 pinned in
# the repo for this arch (UV_RELEASE_SHA256_X86_64 or UV_RELEASE_SHA256_AARCH64,
# set in install.sh beside UV_VERSION), never the .sha256 file published beside
# it. A mismatch, a missing pin, or any download or unpack error installs nothing.
install_uv_from_github() {
  local version="$1" install_dir="$HOME/.local/lib/uv-$1" arch asset base tmp want bin staging
  case "$(uname -m)" in
    x86_64)
      arch=x86_64
      want="${UV_RELEASE_SHA256_X86_64:-}"
      ;;
    aarch64 | arm64)
      arch=aarch64
      want="${UV_RELEASE_SHA256_AARCH64:-}"
      ;;
    *)
      echo "no uv GitHub release for $(uname -m)" >&2
      return 1
      ;;
  esac
  if [[ ! "$want" =~ ^[0-9a-f]{64}$ ]]; then
    echo "no valid pinned SHA-256 for the uv ${version} ${arch} GitHub release" >&2
    return 1
  fi
  asset="uv-${arch}-unknown-linux-gnu"
  base="https://github.com/astral-sh/uv/releases/download/${version}"
  tmp="$(mktemp -d)"
  curl -fsSL --retry 3 "$base/$asset.tar.gz" -o "$tmp/uv.tar.gz" || {
    rm -rf "$tmp"
    return 1
  }
  if [ "$(sha256sum "$tmp/uv.tar.gz" | awk '{ print $1 }')" != "$want" ]; then
    rm -rf "$tmp"
    echo "uv ${version} GitHub release tarball failed its pinned SHA-256 check" >&2
    return 1
  fi
  tar -xzf "$tmp/uv.tar.gz" -C "$tmp" "$asset/uv" "$asset/uvx" || {
    rm -rf "$tmp"
    return 1
  }
  staging="$install_dir.staging"
  rm -rf "$staging"
  mkdir -p "$staging/bin" "$HOME/.local/bin" || {
    rm -rf "$tmp" "$staging"
    return 1
  }
  for bin in uv uvx; do
    cp "$tmp/$asset/$bin" "$staging/bin/$bin" && chmod 0755 "$staging/bin/$bin" || {
      rm -rf "$tmp" "$staging"
      return 1
    }
  done
  rm -rf "$tmp"
  printf 'github-release\n' >"$staging/source"
  swap_in_dir "$staging" "$install_dir" || return 1
  link_uv "$install_dir"
}

link_uv() {
  local bin
  for bin in uv uvx; do
    ln -sfn "$1/bin/$bin" "$HOME/.local/bin/$bin"
  done
}

# Ubuntu's stock ~/.bashrc returns immediately when the shell is not
# interactive. Agent shells are non-interactive, so a hook appended at the
# bottom never runs and they keep the image Node plus no wk credentials.
prepend_cloud_agent_bashrc() {
  local bashrc="${1:-$HOME/.bashrc}"
  local line rest="" status=0
  line="[ -f $CLOUD_ENV_FILE ] && . $CLOUD_ENV_FILE"
  if [ -e "$bashrc" ] || [ -L "$bashrc" ]; then
    # grep exits 1 when every line was the hook. Anything higher means the file
    # could not be read, and rewriting it would drop the user's bashrc.
    rest="$(grep -vxF "$line" "$bashrc")" || status=$?
    if [ "$status" -gt 1 ]; then
      echo "could not read $bashrc; leaving it unchanged" >&2
      return 1
    fi
  fi
  if [ -n "$rest" ]; then
    printf '%s\n%s\n' "$line" "$rest" >"$bashrc"
  else
    printf '%s\n' "$line" >"$bashrc"
  fi
}

github_token_usable() {
  local token="$1" body payload exp now padded
  case "$token" in
    ghs_*) ;;
    *) return 0 ;;
  esac
  body="${token#ghs_}"
  payload="${body#*.}"
  payload="${payload%%.*}"
  [ -n "$payload" ] || return 0
  payload="$(printf '%s' "$payload" | tr '_-' '/+')"
  padded="$payload"
  while [ $((${#padded} % 4)) -ne 0 ]; do
    padded="${padded}="
  done
  exp="$(
    printf '%s' "$padded" | base64 -d 2>/dev/null |
      sed -n 's/.*"exp"[[:space:]]*:[[:space:]]*\([0-9][0-9]*\).*/\1/p' || true
  )"
  [ -n "$exp" ] || return 0
  now="$(date +%s)"
  [ "$exp" -gt "$now" ]
}

wk_login() {
  local log token attempt attempts
  unset HOMEBREW_GITHUB_API_TOKEN
  mkdir -p ~/.docker
  attempts="${WK_LOGIN_ATTEMPTS:-30}"
  attempt=1
  while [ "$attempt" -le "$attempts" ]; do
    token="$(gh auth token 2>/dev/null)" || token=""
    if [ -n "$token" ] && github_token_usable "$token"; then
      log="$(mktemp)"
      if HOMEBREW_GITHUB_API_TOKEN="$token" wk login --force 2>&1 | tee "$log" \
        && grep -q 'Authentication Complete' "$log"; then
        rm -f "$log"
        return 0
      fi
      rm -f "$log"
    fi
    if [ "$attempt" -ge "$attempts" ]; then
      break
    fi
    if [ "$attempt" -eq 1 ]; then
      echo "wk login: credentials were not accepted; retrying" >&2
    fi
    sleep "${WK_LOGIN_INTERVAL_SECONDS:-1}"
    attempt=$((attempt + 1))
  done
  echo "wk login failed; Artifactory, Docker, and Dart Pub installs will 401" >&2
  exit 1
}

link_registry_auth() {
  local npmrc="$HOME/.npmrc" netrc="$HOME/.netrc"
  local npm_config="$HOME/.wk/config/npm.toml" managed="$HOME/.config/tpm-skills/netrc"
  local creds
  if owned_or_absent "$npmrc" "$npm_config"; then
    ln -sfn "$npm_config" "$npmrc"
  else
    echo "$npmrc is not managed by tpm-skills; leaving it, so pnpm needs NPM_CONFIG_USERCONFIG" >&2
  fi
  creds="$(
    set +u
    unset ARTIFACTORY_PRO_USER ARTIFACTORY_PRO_PASS
    # shellcheck source=/dev/null
    . "$HOME/.wk/profile" >/dev/null 2>&1
    if [ -n "${ARTIFACTORY_PRO_USER:-}" ] && [ -n "${ARTIFACTORY_PRO_PASS:-}" ]; then
      printf 'machine workivaeast.jfrog.io login %s password %s\n' \
        "$ARTIFACTORY_PRO_USER" "$ARTIFACTORY_PRO_PASS"
    fi
  )"
  if [ -z "$creds" ]; then
    echo "$HOME/.wk/profile has no ARTIFACTORY_PRO_USER/PASS; uv installs will 401" >&2
    return 1
  fi
  mkdir -p "$(dirname "$managed")"
  (umask 077 && printf '%s\n' "$creds" >"$managed.tmp" && mv -f "$managed.tmp" "$managed")
  if owned_or_absent "$netrc" "$managed"; then
    ln -sfn "$managed" "$netrc"
  else
    echo "$netrc is not managed by tpm-skills; leaving it, so uv needs ARTIFACTORY_PRO_*" >&2
  fi
}

owned_or_absent() {
  { [ ! -e "$1" ] && [ ! -L "$1" ]; } || [ "$(readlink "$1")" = "$2" ]
}
