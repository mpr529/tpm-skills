#!/usr/bin/env bash
# Minimal smoke test for generate.js — no Workiva brand assets required.
# Uses the skill's vendored pptxgenjs (no NODE_PATH / npm install) and the
# committed sample live data in test/fixtures/ (no Jira access).
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SMOKE_ROOT="$(mktemp -d)"
export TPMO_OUTPUT_DIR="${SMOKE_ROOT}/out"
export TPMO_ASSETS_DIR="${SMOKE_ROOT}/assets"
mkdir -p "${TPMO_OUTPUT_DIR}" "${TPMO_ASSETS_DIR}"

if ! command -v node >/dev/null 2>&1; then
  echo "smoke_generate: skip — node not found" >&2
  exit 0
fi

node "${SCRIPT_DIR}/generate.js" --data "${SCRIPT_DIR}/../test/fixtures/live_data_sample.json"
test -f "${TPMO_OUTPUT_DIR}/TPMO_Initiative_Report.pptx"

echo "smoke_generate: OK — ${TPMO_OUTPUT_DIR}/TPMO_Initiative_Report.pptx"
rm -rf "${SMOKE_ROOT}"
