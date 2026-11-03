#!/usr/bin/env bash
# Minimal smoke test for generate.js: no Jira access and no npm install.
# Uses the skill's vendored pptxgenjs and the synthetic sample in test/fixtures/.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SMOKE_ROOT="$(mktemp -d)"
trap 'rm -rf "${SMOKE_ROOT}"' EXIT

if ! command -v node >/dev/null 2>&1; then
  echo "smoke_generate: skip — node not found" >&2
  exit 0
fi

OUT="${SMOKE_ROOT}/Stakeholder_Shareout_TPMO-1001_TPMO-1002.pptx"
node "${SCRIPT_DIR}/generate.js" --data "${SCRIPT_DIR}/../test/fixtures/shareout_sample.json" --out "${OUT}"
test -s "${OUT}"

# Invalid data must exit non-zero and write nothing.
echo '{"initiatives": []}' >"${SMOKE_ROOT}/bad.json"
if node "${SCRIPT_DIR}/generate.js" --data "${SMOKE_ROOT}/bad.json" --out "${SMOKE_ROOT}/bad.pptx" 2>/dev/null; then
  echo "smoke_generate: FAIL — invalid data exited 0" >&2
  exit 1
fi
test ! -e "${SMOKE_ROOT}/bad.pptx"

echo "smoke_generate: OK"
