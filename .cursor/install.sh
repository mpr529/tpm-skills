#!/usr/bin/env bash
# Cloud Agent bootstrap: Workiva registry auth, Node from .nvmrc, pnpm deps, GitHub-script uv env.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# shellcheck source=.cursor/lib.sh
. "$REPO_ROOT/.cursor/lib.sh"
require_cloud_agent_vm
cd "$REPO_ROOT"

if ! command -v wk >/dev/null 2>&1; then
  # Not pinned: wk-backend serves this installer and the latest wk build behind
  # GitHub-token auth, publishes no checksums, and changes often. Workiva's
  # Cloud Agent policy says to download it to a file and not pin its checksum.
  curl -fsSL https://h.inf.workiva.net/s/wk-backend/install.sh -o /tmp/wk-install.sh
  bash /tmp/wk-install.sh
  rm -f /tmp/wk-install.sh
fi
export PATH="$HOME/.wk/bin:$PATH"
wk_login
link_registry_auth
# shellcheck source=/dev/null
. "$HOME/.wk/profile"

export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
if [ ! -s "$NVM_DIR/nvm.sh" ]; then
  NVM_VERSION=v0.40.3
  NVM_INSTALL_SHA256=2d8359a64a3cb07c02389ad88ceecd43f2fa469c06104f92f98df5b6f315275f
  curl -fsSL "https://raw.githubusercontent.com/nvm-sh/nvm/${NVM_VERSION}/install.sh" -o /tmp/nvm-install.sh
  echo "${NVM_INSTALL_SHA256}  /tmp/nvm-install.sh" | sha256sum --check -
  bash /tmp/nvm-install.sh
  rm -f /tmp/nvm-install.sh
fi
# shellcheck source=/dev/null
. "$NVM_DIR/nvm.sh" --no-use
nvm install
nvm alias default "$(tr -d ' \n\r' < .nvmrc)"
NODE_BIN="$(dirname "$(nvm which default)")"
export PATH="${NODE_BIN}:$PATH"

ensure_pnpm "$NODE_BIN"
pnpm install --frozen-lockfile

if ! command -v uv >/dev/null 2>&1; then
  UV_VERSION=0.13.0
  case "$(uname -m)" in
    x86_64)
      UV_TARGET=x86_64-unknown-linux-gnu
      UV_SHA256=1468ebd5a5541121837c5a2817b9972ba6090fa6caa3d142620850a47fb75154
      ;;
    aarch64 | arm64)
      UV_TARGET=aarch64-unknown-linux-gnu
      UV_SHA256=3ccfb6af6e242433eb552f7d9676abd5412c6595c497e990d9c8cb7b5bd4d2c3
      ;;
    *)
      echo "no pinned uv build for $(uname -m)" >&2
      exit 1
      ;;
  esac
  curl -fsSL "https://github.com/astral-sh/uv/releases/download/${UV_VERSION}/uv-${UV_TARGET}.tar.gz" \
    -o "/tmp/uv-${UV_TARGET}.tar.gz"
  echo "${UV_SHA256}  /tmp/uv-${UV_TARGET}.tar.gz" | sha256sum --check -
  mkdir -p "$HOME/.local/bin"
  tar -xzf "/tmp/uv-${UV_TARGET}.tar.gz" -C /tmp
  install -m 755 "/tmp/uv-${UV_TARGET}/uv" "$HOME/.local/bin/uv"
  install -m 755 "/tmp/uv-${UV_TARGET}/uvx" "$HOME/.local/bin/uvx"
  rm -rf "/tmp/uv-${UV_TARGET}.tar.gz" "/tmp/uv-${UV_TARGET}"
fi
export PATH="$HOME/.local/bin:$PATH"

# Login shells read /etc/profile.d. Agent shells are non-interactive and not
# login shells, and Ubuntu's ~/.bashrc returns before any line appended to it,
# so the same file is sourced from the first line of ~/.bashrc. That puts Node
# from .nvmrc ahead of the image node (including /exec-daemon/node) and loads
# registry credentials. The binaries are also linked into /usr/local/bin. wk is
# not linked: its installer deletes /usr/local/bin/wk on every update.
as_root tee "$CLOUD_ENV_FILE" >/dev/null <<EOF
# Written by tpm-skills .cursor/install.sh; rewritten on every install.
export PATH="\$HOME/.wk/bin:${NODE_BIN}:\$HOME/.local/bin:\$PATH"
# ~/.wk/profile is bash-only. It holds the registry credentials wk login writes.
# Kept silent: ~/.bashrc runs this for non-interactive shells too (scp, rsync,
# git over ssh), and any output would break them.
if [ -n "\${BASH_VERSION:-}" ] && [ -f "\$HOME/.wk/profile" ]; then
  . "\$HOME/.wk/profile" >/dev/null 2>&1
fi
EOF
prepend_cloud_agent_bashrc
for tool in "$NODE_BIN"/{node,npm,npx,corepack,pnpm,pnpx} "$HOME"/.local/bin/{uv,uvx}; do
  if [ -e "$tool" ]; then
    as_root ln -sfn "$tool" "/usr/local/bin/$(basename "$tool")"
  fi
done

# Same index setup as scripts/run-github-python-tests.sh and CI. wk's profile
# already exports UV_DEFAULT_INDEX (pypi-prod with credentials); the fallback
# covers a profile that does not.
PYPI_PROD_INDEX="$(sed -n '/^name = "pypi-prod"$/{n;s/^url = "\(.*\)"$/\1/p;}' .github/pyproject.toml)"
[ -n "$PYPI_PROD_INDEX" ] || {
  echo "pypi-prod index url not found in .github/pyproject.toml" >&2
  exit 1
}
if [[ -n "${ARTIFACTORY_PRO_USER:-}" && -n "${ARTIFACTORY_PRO_PASS:-}" ]]; then
  export UV_INDEX_PYPI_PROD_USERNAME="${ARTIFACTORY_PRO_USER}"
  export UV_INDEX_PYPI_PROD_PASSWORD="${ARTIFACTORY_PRO_PASS}"
fi
export UV_DEFAULT_INDEX="${UV_DEFAULT_INDEX:-$PYPI_PROD_INDEX}"
uv sync --frozen --project .github
