#!/usr/bin/env bash
# Python tooling for the Cloud Agent: uv, its Artifactory login, and `uv sync` for
# .github/pyproject.toml. Only the Python checks need it (`pnpm run lint:py`,
# `pnpm run test:github`, and uv-run Python tests). Source it; do not run it.
#
# setup.sh and start.sh each source this file and call one function from it. The repo
# is dropping Python: delete this file and those two blocks, the `python-tooling.sh`
# guard tests, and the UV_VERSION manager in renovate.json. Nothing else in .cursor/
# depends on it.
#
# The uv GitHub release is the one download here that is not Artifactory.
#
# setup.sh must define install_tree and swap_in_link before setup_python_tooling runs.
set -euo pipefail

UV_VERSION=0.13.0
# SHA-256 of the astral-sh/uv release tarballs for UV_VERSION, the only thing the
# GitHub fallback in ensure_uv accepts. Bump them with UV_VERSION: a stale pin fails
# the fallback closed. Take each from the .sha256 file beside the tarball in that
# release, and confirm it against the digest of the downloaded tarball.
UV_RELEASE_SHA256_X86_64=1468ebd5a5541121837c5a2817b9972ba6090fa6caa3d142620850a47fb75154
UV_RELEASE_SHA256_AARCH64=3ccfb6af6e242433eb552f7d9676abd5412c6595c497e990d9c8cb7b5bd4d2c3

PYTHON_TOOLING_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ARTIFACTORY_HOST=workivaeast.jfrog.io

# The pypi-prod index url from .github/pyproject.toml.
pypi_prod_index() {
  sed -n '/^name = "pypi-prod"$/{n;s/^url = "\(.*\)"$/\1/p;}' "$PYTHON_TOOLING_DIR/../.github/pyproject.toml"
}

# uv reads ~/.netrc on every run, and curl does when asked, so a managed 0600 login
# built from the ARTIFACTORY_PRO_* values `wk login` writes to ~/.wk/profile follows
# each wk login. A ~/.netrc this function did not create is left alone.
link_python_registry_auth() {
  local netrc="$HOME/.netrc" managed="$HOME/.config/tpm-skills/netrc" creds
  creds="$(
    set +u
    unset ARTIFACTORY_PRO_USER ARTIFACTORY_PRO_PASS
    # shellcheck source=/dev/null
    . "$HOME/.wk/profile" >/dev/null 2>&1
    if [ -n "${ARTIFACTORY_PRO_USER:-}" ] && [ -n "${ARTIFACTORY_PRO_PASS:-}" ]; then
      printf 'machine %s login %s password %s\n' \
        "$ARTIFACTORY_HOST" "$ARTIFACTORY_PRO_USER" "$ARTIFACTORY_PRO_PASS"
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

# Installs the uv $1 under /usr/local/lib/uv-$1, linked from /usr/local/bin, and
# leaves a uv already there at that version alone. The wheel from Artifactory's PyPI
# index $2 comes first. Only a confirmed absence there (the index answers HTTP 404,
# or lists no manylinux wheel for the pin) falls back to the astral-sh/uv GitHub
# release tarball, and that tarball must match the SHA-256 pinned above. Every other
# failure fails closed: a non-Artifactory index, a wheel that fails its SHA-256, a
# 401/403/5xx or transport error, a missing wheel file, or a wheel that does not
# unpack. curl and python3's standard library do the work because pip is not on every
# runner and wk's profile exports a public extra pip index.
ensure_uv() {
  local version="$1" index="$2" install_dir="/usr/local/lib/uv-$1" bin status=0
  if [ "$("${install_dir}/bin/uv" --version 2>/dev/null | awk '{ print $2 }')" = "$version" ] &&
    [ "$(readlink -f /usr/local/bin/uv 2>/dev/null || true)" = "${install_dir}/bin/uv" ]; then
    return 0
  fi
  install_uv_from_artifactory "$version" "$index" || status=$?
  case "$status" in
    0) ;;
    "$UV_ABSENT")
      echo "uv ${version} is not on Artifactory; falling back to the SHA-256-pinned astral-sh/uv GitHub release" >&2
      install_uv_from_github "$version" || return 1
      echo "::warning::uv ${version} came from the pinned GitHub release; Artifactory has no wheel" >&2
      ;;
    *) return 1 ;;
  esac
  [ "$(uv --version | awk '{ print $2 }')" = "$version" ] || return 1
  for bin in uv uvx; do
    [ "$(readlink -f "/usr/local/bin/${bin}")" = "${install_dir}/bin/${bin}" ] || return 1
  done
}

# install_uv_from_artifactory returns this when the index answered HTTP 404 or lists
# no wheel for the pin: the only results that allow the GitHub fallback.
UV_ABSENT=4

install_uv_from_artifactory() {
  local version="$1" index="$2" install_dir="/usr/local/lib/uv-$1" tmp http pick pick_status url sha bin
  case "$index" in
    "https://${ARTIFACTORY_HOST}/"*) ;;
    *)
      echo "uv index is not Artifactory (${ARTIFACTORY_HOST}): ${index}" >&2
      return 1
      ;;
  esac
  tmp="$(mktemp -d)"
  # Artifactory answers the HTML simple index with a 404; PEP 691 JSON works. No -f:
  # the status code tells a missing package from an auth or transport failure.
  http="$(curl -sSL --netrc -H 'Accept: application/vnd.pypi.simple.v1+json' \
    -w '%{http_code}' "${index%/}/uv/" -o "$tmp/uv.json")" || {
    rm -rf "$tmp"
    echo "uv index request failed before an HTTP status" >&2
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
      echo "uv index answered HTTP ${http}; a 401 means wk login failed" >&2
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
  mkdir -p "$tmp/uv/bin" || {
    rm -rf "$tmp"
    return 1
  }
  python3 - "$tmp/uv.whl" "$tmp/uv/bin" <<'PY' || {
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
    rm -rf "$tmp"
    return 1
  }
  install_tree "$tmp/uv" "$install_dir" || {
    rm -rf "$tmp"
    return 1
  }
  rm -rf "$tmp"
  for bin in uv uvx; do
    swap_in_link "${install_dir}/bin/${bin}" "/usr/local/bin/${bin}" || return 1
  done
}

# Installs the uv $1 from its astral-sh/uv GitHub release into the same
# /usr/local/lib/uv-<version> layout. The tarball must match the SHA-256 pinned
# above for this arch, never the .sha256 file published beside it. A mismatch, a
# missing pin, or any download or unpack error installs nothing.
install_uv_from_github() {
  local version="$1" install_dir="/usr/local/lib/uv-$1" arch asset base tmp want bin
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
  mkdir -p "$tmp/uv/bin" &&
    tar -xzf "$tmp/uv.tar.gz" -C "$tmp" "$asset/uv" "$asset/uvx" &&
    cp "$tmp/$asset/uv" "$tmp/$asset/uvx" "$tmp/uv/bin/" &&
    chmod 0755 "$tmp/uv/bin/uv" "$tmp/uv/bin/uvx" || {
    rm -rf "$tmp"
    return 1
  }
  install_tree "$tmp/uv" "$install_dir" || {
    rm -rf "$tmp"
    return 1
  }
  rm -rf "$tmp"
  for bin in uv uvx; do
    swap_in_link "${install_dir}/bin/${bin}" "/usr/local/bin/${bin}" || return 1
  done
}

# Installs the locked Python dependencies for .github/scripts.
sync_python_deps() {
  local index="$1"
  if [[ -n "${ARTIFACTORY_PRO_USER:-}" && -n "${ARTIFACTORY_PRO_PASS:-}" ]]; then
    export UV_INDEX_PYPI_PROD_USERNAME="${ARTIFACTORY_PRO_USER}"
    export UV_INDEX_PYPI_PROD_PASSWORD="${ARTIFACTORY_PRO_PASS}"
  fi
  export UV_DEFAULT_INDEX="${UV_DEFAULT_INDEX:-$index}"
  uv sync --frozen --project "$PYTHON_TOOLING_DIR/../.github"
}

# What setup.sh runs after `pnpm install`. Each step returns instead of exiting, so a
# caller in an `if` still stops at the first failure.
setup_python_tooling() {
  local index
  index="$(pypi_prod_index)"
  [ -n "$index" ] || {
    echo "pypi-prod index url not found in .github/pyproject.toml" >&2
    return 1
  }
  link_python_registry_auth || return 1
  ensure_uv "$UV_VERSION" "$index" || return 1
  sync_python_deps "$index" || return 1
}
