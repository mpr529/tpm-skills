#!/usr/bin/env bash
# Cloud Agent bootstrap: Workiva registry auth, Node 24, pnpm deps, GitHub-script uv env.
set -euo pipefail

[ "$(uname -s)" = "Linux" ] || {
  echo "refusing: not a Linux Cloud Agent VM" >&2
  exit 1
}
[ "$(hostname)" = "cursor" ] || {
  echo "refusing: hostname is not 'cursor'" >&2
  exit 1
}

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

ensure_bashrc_line() {
  local line="$1"
  grep -qxF "$line" ~/.bashrc 2>/dev/null || echo "$line" >> ~/.bashrc
}

if ! command -v wk >/dev/null 2>&1; then
  # Internal installer changes often; Workiva cloud-agent-setup forbids pinning its checksum.
  curl -fsSL https://h.inf.workiva.net/s/wk-backend/install.sh -o /tmp/wk-install.sh
  bash /tmp/wk-install.sh
  rm -f /tmp/wk-install.sh
fi
ensure_bashrc_line 'export PATH="$HOME/.wk/bin:$PATH"'
ensure_bashrc_line '[ -f "$HOME/.wk/profile" ] && source "$HOME/.wk/profile"'

export PATH="$HOME/.wk/bin:$PATH"
unset HOMEBREW_GITHUB_API_TOKEN 2>/dev/null || true
mkdir -p ~/.docker
export HOMEBREW_GITHUB_API_TOKEN="$(gh auth token)"
wk login --force || {
  echo "wk login failed" >&2
  exit 1
}
# shellcheck source=/dev/null
[ -f "$HOME/.wk/profile" ] && source "$HOME/.wk/profile"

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
. "$NVM_DIR/nvm.sh"
nvm install
nvm alias default "$(tr -d ' \n\r' < .nvmrc)"
NODE_BIN="$(dirname "$(nvm which default)")"
ensure_bashrc_line "export PATH=\"${NODE_BIN}:\$PATH\""
export PATH="${NODE_BIN}:$PATH"

corepack enable
pnpm install --frozen-lockfile

if ! command -v uv >/dev/null 2>&1; then
  UV_VERSION=0.13.0
  UV_ARCHIVE=uv-x86_64-unknown-linux-gnu.tar.gz
  UV_SHA256=1468ebd5a5541121837c5a2817b9972ba6090fa6caa3d142620850a47fb75154
  curl -fsSL "https://github.com/astral-sh/uv/releases/download/${UV_VERSION}/${UV_ARCHIVE}" \
    -o "/tmp/${UV_ARCHIVE}"
  echo "${UV_SHA256}  /tmp/${UV_ARCHIVE}" | sha256sum --check -
  mkdir -p "$HOME/.local/bin"
  tar -xzf "/tmp/${UV_ARCHIVE}" -C /tmp
  install -m 755 "/tmp/uv-x86_64-unknown-linux-gnu/uv" "$HOME/.local/bin/uv"
  install -m 755 "/tmp/uv-x86_64-unknown-linux-gnu/uvx" "$HOME/.local/bin/uvx"
  rm -f "/tmp/${UV_ARCHIVE}"
  rm -rf /tmp/uv-x86_64-unknown-linux-gnu
fi
ensure_bashrc_line 'export PATH="$HOME/.local/bin:$PATH"'
export PATH="$HOME/.local/bin:$PATH"
uv sync --frozen --project .github
