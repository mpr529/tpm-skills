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
