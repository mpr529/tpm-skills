#!/usr/bin/env bash
# Refresh Workiva registry credentials on every agent boot (tokens do not survive snapshots).
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# shellcheck source=.cursor/lib.sh
. "$REPO_ROOT/.cursor/lib.sh"
require_cloud_agent_vm

if [ ! -f "$CLOUD_ENV_FILE" ]; then
  echo "start: $CLOUD_ENV_FILE is missing; run .cursor/install.sh first" >&2
  exit 1
fi
# shellcheck source=/dev/null
. "$CLOUD_ENV_FILE"
if ! command -v wk >/dev/null 2>&1; then
  echo "start: wk is not installed; run .cursor/install.sh first" >&2
  exit 1
fi
wk_login
link_registry_auth
