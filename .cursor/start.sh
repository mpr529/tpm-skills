#!/usr/bin/env bash
set -euo pipefail
CURSOR_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "${CURSOR_DIR}/.."

[ "$(uname -s)" = "Linux" ] || exit 0
[ "$(hostname)" = "cursor" ] || exit 0

# shellcheck source=wk-auth.sh
source "${CURSOR_DIR}/wk-auth.sh"
if ! cloud_wk_login; then
  echo "start: wk login failed; @workiva/* installs will 401 until 'bash .cursor/start.sh' or 'wk login --force' succeeds" >&2
  exit 1
fi

# Python tooling's ~/.netrc follows each wk login too. Delete this block and
# python-tooling.sh together when the repo drops Python.
# shellcheck source=python-tooling.sh
source "${CURSOR_DIR}/python-tooling.sh"
link_python_registry_auth
