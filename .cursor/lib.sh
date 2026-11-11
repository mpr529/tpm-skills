# shellcheck shell=bash
# Shared by .cursor/install.sh and .cursor/start.sh. Source it; do not run it.

# Login shells read this file; ~/.bashrc sources it for interactive shells.
# shellcheck disable=SC2034
CLOUD_ENV_FILE=/etc/profile.d/tpm-skills-cloud-agent.sh

# Workiva's Cloud Agent policy requires this guard: Cursor Cloud Agent VMs are
# Linux with hostname `cursor`, so a developer machine that runs these scripts
# by mistake is left untouched. Fail loudly so a changed hostname shows up in
# the build log instead of silently skipping setup.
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

# Installs the pnpm that package.json `packageManager` names, with its links in
# $1 (the .nvmrc Node's bin directory, ahead of the image's on PATH). Run from
# the repo root. Prefer Corepack when the Node build ships it. Node 26 from nvm
# often omits corepack entirely; skip straight to the GitHub release in that
# case. When Corepack is present, it pulls @pnpm/exe.* from the npm registry,
# and that tarball is missing on Artifactory: `corepack prepare` can exit 0
# while the pnpm it leaves fails. So check the version pnpm reports, and fall
# back to pnpm's GitHub release.
ensure_pnpm() {
  local node_bin="$1" version
  version="$(node -p "require('./package.json').packageManager.split('@')[1].split('+')[0]")"
  if pnpm --version 2>/dev/null | grep -qxF "$version"; then
    return 0
  fi
  if command -v corepack >/dev/null 2>&1; then
    corepack enable
    if corepack prepare "pnpm@${version}" --activate 2>/dev/null &&
      pnpm --version 2>/dev/null | grep -qxF "$version"; then
      return 0
    fi
  fi
  install_pnpm_standalone "$version" "$node_bin"
  pnpm --version | grep -qxF "$version"
}

# Installs pnpm $1 from its GitHub release under /usr/local/lib and links it
# into $2 in place of Corepack's shims. The tarball must match the SHA-256
# digest GitHub publishes for that release asset.
install_pnpm_standalone() {
  local version="$1" node_bin="$2" arch asset digest actual tmp install_dir
  case "$(uname -m)" in
    x86_64) arch=linux-x64 ;;
    aarch64 | arm64) arch=linux-arm64 ;;
    *)
      echo "no pnpm build for $(uname -m)" >&2
      return 1
      ;;
  esac
  asset="pnpm-${arch}.tar.gz"
  digest="$(pnpm_release_digest "$version" "$asset")" || digest=""
  digest="${digest#sha256:}"
  if ! [[ "$digest" =~ ^[0-9a-f]{64}$ ]]; then
    echo "could not read the SHA-256 for pnpm ${version} (${asset})" >&2
    return 1
  fi
  tmp="$(mktemp -d)"
  curl -fsSL -o "$tmp/$asset" "https://github.com/pnpm/pnpm/releases/download/v${version}/${asset}"
  actual="$(sha256sum "$tmp/$asset" | awk '{ print $1 }')"
  if [ "$actual" != "$digest" ]; then
    rm -rf "$tmp"
    echo "pnpm ${version} (${asset}) failed its SHA-256 check" >&2
    return 1
  fi
  install_dir="/usr/local/lib/pnpm-${version}"
  as_root rm -rf "$install_dir"
  as_root mkdir -p "$install_dir"
  as_root tar -xzf "$tmp/$asset" -C "$install_dir" --no-same-owner
  rm -rf "$tmp"
  if [ ! -x "$install_dir/pnpm" ] || [ ! -d "$install_dir/dist" ]; then
    as_root rm -rf "$install_dir"
    echo "pnpm ${version} (${asset}) is missing pnpm or dist/" >&2
    return 1
  fi
  rm -f "$node_bin/pnpx"
  ln -sfn "$install_dir/pnpm" "$node_bin/pnpm"
}

# Prints the digest GitHub publishes for asset $2 of pnpm release v$1. gh goes
# first because GitHub rate-limits API calls without a token, and shared egress
# IPs run out of that quota. When gh is logged out or its token cannot read
# pnpm/pnpm, the same public endpoint is read without a token.
pnpm_release_digest() {
  local version="$1" asset="$2" path digest
  path="repos/pnpm/pnpm/releases/tags/v${version}"
  if digest="$(gh api "$path" --jq ".assets[] | select(.name == \"${asset}\") | .digest" 2>/dev/null)" &&
    [ -n "$digest" ]; then
    printf '%s\n' "$digest"
    return 0
  fi
  echo "gh api could not read the pnpm ${version} release; retrying without a token" >&2
  curl -fsSL -H 'Accept: application/vnd.github+json' "https://api.github.com/${path}" |
    ASSET="$asset" node -e '
      const release = JSON.parse(require("fs").readFileSync(0, "utf8"));
      const found = (release.assets || []).find((a) => a.name === process.env.ASSET);
      if (!found || !found.digest) process.exit(1);
      console.log(found.digest);
    '
}

# Ubuntu's stock ~/.bashrc returns immediately when the shell is not
# interactive. Agent shells are non-interactive, so a hook appended at the
# bottom never runs and they keep the image Node plus no wk credentials.
# The hook has to be the first line. Later copies are removed so a previous
# install that appended it does not leave a dead duplicate below the return.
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

# A ghs_ token is a JWT. Return 0 when wk should see it: exp is still in the
# future, or it is not an installation token we can time. Return 1 when that
# JWT is already expired so the caller can wait for a replacement.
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

# `--github` defaults to HOMEBREW_GITHUB_API_TOKEN, so passing the live gh
# token that way keeps it off the process list. It is set for wk alone, and any
# inherited copy is unset, so later steps (pnpm and uv dependency scripts) never
# see the GitHub token. `--force` mints fresh credentials instead of reusing a
# cached token that may be close to expiry.
#
# Boot replays the snapshot's ~/.config/gh/hosts.yml. That installation token
# has usually expired, and Cursor replaces the file a few seconds after start.
# wk login exits 0 when wk-backend rejects the token, so require the line it
# prints only after minting credentials, and retry. WK_LOGIN_ATTEMPTS (default
# 30) and WK_LOGIN_INTERVAL_SECONDS (default 1) bound the wait.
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

# Agent shells replay environment captured when the session started, which can
# predate install or the boot-time wk login, so NPM_CONFIG_USERCONFIG and the
# ARTIFACTORY_PRO_* values may be missing or stale there. pnpm reads ~/.npmrc
# and uv reads ~/.netrc on every run, so both follow each wk login. A ~/.npmrc
# or ~/.netrc this function did not create is left alone.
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

# True when $1 does not exist (not even as a dangling link) or links to $2.
owned_or_absent() {
  { [ ! -e "$1" ] && [ ! -L "$1" ]; } || [ "$(readlink "$1")" = "$2" ]
}
