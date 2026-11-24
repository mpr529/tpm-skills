#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# shellcheck source=.cursor/lib.sh
. "$REPO_ROOT/.cursor/lib.sh"
require_cloud_agent_vm
cd "$REPO_ROOT"

if ! command -v wk >/dev/null 2>&1; then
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

PYPI_PROD_INDEX="$(pypi_prod_index)"
[ -n "$PYPI_PROD_INDEX" ] || {
  echo "pypi-prod index url not found in .github/pyproject.toml" >&2
  exit 1
}
UV_VERSION=0.13.0
# SHA-256 of the astral-sh/uv release tarballs for UV_VERSION, the only thing the
# GitHub fallback in ensure_uv accepts. Bump them with UV_VERSION: a stale pin
# fails the fallback closed. Take each from the .sha256 file beside the tarball
# in that release, and confirm it against the digest of the downloaded tarball.
UV_RELEASE_SHA256_X86_64=1468ebd5a5541121837c5a2817b9972ba6090fa6caa3d142620850a47fb75154
UV_RELEASE_SHA256_AARCH64=3ccfb6af6e242433eb552f7d9676abd5412c6595c497e990d9c8cb7b5bd4d2c3
export PATH="$HOME/.local/bin:$PATH"
ensure_uv "$UV_VERSION" "$PYPI_PROD_INDEX"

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

if [[ -n "${ARTIFACTORY_PRO_USER:-}" && -n "${ARTIFACTORY_PRO_PASS:-}" ]]; then
  export UV_INDEX_PYPI_PROD_USERNAME="${ARTIFACTORY_PRO_USER}"
  export UV_INDEX_PYPI_PROD_PASSWORD="${ARTIFACTORY_PRO_PASS}"
fi
export UV_DEFAULT_INDEX="${UV_DEFAULT_INDEX:-$PYPI_PROD_INDEX}"
uv sync --frozen --project .github
