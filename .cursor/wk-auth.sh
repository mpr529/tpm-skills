#!/usr/bin/env bash
# Shared Workiva auth for Cloud Agent install/start. Source it; do not run it.
set -euo pipefail

# wk is installed from wk-backend's attested releases: ensure_wk_cli() fetches the latest tag,
# downloads the binary and its Sigstore bundle, and installs only after `gh attestation verify`
# passes pinned to Workiva/wk (adapted from Workiva/wk's docs/cloud-agent-install.md, as in
# ai-marketplace #179). Same file as tpm-skills, tpm-utility-apps, and tpm-docs; keep the copies
# in step. Merge only after Workiva/wk#2016 lands (it follows the wk-backend deploy that serves
# the attested downloads).
WK_BACKEND_URL="https://h.inf.workiva.net/s/wk-backend"

# Login shells read this file; the first line of ~/.bashrc sources it for every
# other bash. Overridable so tests can point it at a temp file.
CLOUD_ENV_FILE="${CLOUD_ENV_FILE:-/etc/profile.d/tpm-skills-cloud-agent.sh}"

# CI shim: the `checks / cloud-agent` job runs setup.sh on a GitHub runner,
# whose hostname is not `cursor`. It sets CLOUD_AGENT_CI=1, which skips only the
# hostname check; wk install, `wk login` (with the job's GITHUB_TOKEN as the gh
# token), Node, pnpm, and `pnpm install` run as on the VM.
ci_shim() {
  [ "${CLOUD_AGENT_CI:-}" = "1" ] && [ "${GITHUB_ACTIONS:-}" = "true" ]
}

cloud_agent_vm() {
  [ "$(uname -s)" = "Linux" ] && { [ "$(hostname)" = "cursor" ] || ci_shim; }
}

as_root() {
  if [ "$(id -u)" -eq 0 ]; then
    "$@"
  else
    sudo "$@"
  fi
}

# wk-backend requests with the gh token supplied on stdin through curl's --config, never
# in argv: /proc/<pid>/cmdline is world-readable, the same containment wk_login gets from
# HOMEBREW_GITHUB_API_TOKEN.
wk_backend_curl() {
  local token="$1"
  shift
  curl -fsSL --config - "$@" <<EOF
header = "Authorization:Token ${token}"
EOF
}

ensure_wk_cli() {
  if command -v wk >/dev/null 2>&1; then
    return 0
  fi
  if ! cloud_agent_vm; then
    echo "wk is not installed and this is not a Cloud Agent VM" >&2
    return 1
  fi
  local token
  token="$(gh auth token 2>/dev/null)" || token=""
  if [ -z "${token}" ]; then
    echo "gh auth token is empty; wk-backend needs it to install wk" >&2
    return 1
  fi
  # Verified install (see the header): download the attested binary for this arch and install
  # it only after `gh attestation verify` passes against its bundle. No unverified fallback.
  local arch asset latest tag tmp
  case "$(uname -m)" in
    x86_64) arch=amd64 ;;
    aarch64 | arm64) arch=arm64 ;;
    *)
      echo "no wk build for $(uname -m)" >&2
      return 1
      ;;
  esac
  asset="wk.linux-${arch}"
  if ! latest="$(wk_backend_curl "${token}" "${WK_BACKEND_URL}/cli/version/latest")"; then
    echo "could not fetch the latest wk version from wk-backend" >&2
    return 1
  fi
  # sed extraction, no python3: the setups avoid depending on interpreters they did not
  # install (setup.sh parses package.json with sed for the same reason). A misread tag still
  # fails the attestation check below, which is the authoritative gate.
  tag="$(printf '%s' "${latest}" | sed -n 's/.*"version"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' | head -n 1)"
  case "${tag}" in
    v[0-9]*) ;;
    *)
      echo "unexpected wk version: ${tag}" >&2
      return 1
      ;;
  esac
  tmp="$(mktemp -d)"
  if ! wk_backend_curl "${token}" -o "${tmp}/${asset}" "${WK_BACKEND_URL}/dl/wk/${tag}/${asset}" ||
    ! wk_backend_curl "${token}" -o "${tmp}/${asset}.sigstore.json" "${WK_BACKEND_URL}/dl/wk/${tag}/${asset}.sigstore.json"; then
    rm -rf "${tmp}"
    echo "could not download wk ${tag} from wk-backend" >&2
    return 1
  fi
  if ! gh attestation verify "${tmp}/${asset}" --bundle "${tmp}/${asset}.sigstore.json" \
    --repo Workiva/wk \
    --signer-workflow Workiva/wk/.github/workflows/workflow.yml \
    --source-ref "refs/tags/${tag}"; then
    rm -rf "${tmp}"
    echo "wk ${tag} failed attestation verification; refusing to install" >&2
    return 1
  fi
  if ! install -D -m 0755 "${tmp}/${asset}" "${HOME}/.wk/bin/wk"; then
    rm -rf "${tmp}"
    echo "could not install wk ${tag} to ~/.wk/bin/wk" >&2
    return 1
  fi
  rm -rf "${tmp}"
}

# Ubuntu's stock ~/.bashrc returns immediately for non-interactive shells, so
# lines appended at the bottom never reach agent shells. The env file carries
# PATH and the wk profile, and the hook that loads it goes on the first line.
write_cloud_env_file() {
  as_root tee "$CLOUD_ENV_FILE" >/dev/null <<'EOF'
# Written by tpm-skills .cursor/wk-auth.sh; rewritten on every install and boot.
export PATH="$HOME/.wk/bin:$PATH"
# ~/.wk/profile is bash-only and holds the registry credentials wk login writes.
# Kept silent: ~/.bashrc runs this for non-interactive shells too (scp, rsync).
if [ -n "${BASH_VERSION:-}" ] && [ -f "$HOME/.wk/profile" ]; then
  . "$HOME/.wk/profile" >/dev/null 2>&1
fi
EOF
}

# Puts the env-file hook on the first line of ~/.bashrc and drops any later copy.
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

# `--github` defaults to HOMEBREW_GITHUB_API_TOKEN, so passing the gh token that
# way keeps it off the process list. It is set for wk alone and any inherited
# copy is unset, so dependency scripts never see it. `--force` mints
# fresh credentials instead of reusing one cached in the environment snapshot.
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
  echo "wk login failed; Artifactory installs will 401" >&2
  return 1
}

# Agent shells replay environment captured when the session started, which can
# predate install or the boot-time wk login, so NPM_CONFIG_USERCONFIG may be
# missing or stale there. pnpm reads ~/.npmrc on every run, so it follows each
# wk login. A ~/.npmrc this function did not create is left alone.
link_registry_auth() {
  local npmrc="$HOME/.npmrc" npm_config="$HOME/.wk/config/npm.toml"
  if owned_or_absent "$npmrc" "$npm_config"; then
    ln -sfn "$npm_config" "$npmrc"
  else
    echo "$npmrc is not managed by tpm-skills; leaving it, so pnpm needs NPM_CONFIG_USERCONFIG" >&2
  fi
}

# True when $1 does not exist (not even as a dangling link) or links to $2.
owned_or_absent() {
  { [ ! -e "$1" ] && [ ! -L "$1" ]; } || [ "$(readlink "$1")" = "$2" ]
}

# Each step returns instead of exiting, and is chained with `|| return 1`
# because callers may run this in an `if`, where `set -e` does not apply.
cloud_wk_login() {
  export PATH="/usr/local/cargo/bin:$HOME/.wk/bin:${PATH:-}"
  ensure_wk_cli || return 1
  write_cloud_env_file || return 1
  prepend_cloud_agent_bashrc || return 1
  wk_login || return 1
  link_registry_auth || return 1
  # shellcheck source=/dev/null
  . "$HOME/.wk/profile" >/dev/null 2>&1 || return 1
}
