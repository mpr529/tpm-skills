#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

# shellcheck source=.cursor/wk-auth.sh
. .cursor/wk-auth.sh
cloud_agent_vm || { echo "refusing: not a Cloud Agent VM" >&2; exit 1; }

# Boot only refreshes the wk credentials. Without them every `pnpm` command 401s
# on @workiva/pnpm-plugin-config, so a failed login fails the boot.
cloud_wk_login
