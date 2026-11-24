#!/usr/bin/env bash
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

# A uv that came from the pinned GitHub release is replaced as soon as Artifactory
# serves it. Best effort: the pinned binary stays when Artifactory still lacks uv
# or cannot be reached, and the boot does not fail on it.
load_uv_pins
if [ "$(cat "$HOME/.local/lib/uv-${UV_VERSION}/source" 2>/dev/null || true)" = github-release ]; then
  PYPI_PROD_INDEX="$(pypi_prod_index)"
  ensure_uv "$UV_VERSION" "$PYPI_PROD_INDEX" ||
    echo "start: could not replace the uv GitHub release install with the Artifactory wheel" >&2
fi
