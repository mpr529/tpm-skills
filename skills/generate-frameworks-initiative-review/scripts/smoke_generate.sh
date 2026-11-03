#!/usr/bin/env bash
# Minimal smoke test for generate.js and extract_jira.py: no Jira access, no Drive access, no npm install.
# Uses the skill's vendored pptxgenjs and the synthetic sample in test/fixtures/.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SMOKE_ROOT="$(mktemp -d)"
trap 'rm -rf "${SMOKE_ROOT}"' EXIT

if ! command -v node >/dev/null 2>&1; then
  echo "smoke_generate: skip — node not found" >&2
  exit 0
fi

FIXTURES="${SCRIPT_DIR}/../test/fixtures"
python3 -I "${SCRIPT_DIR}/extract_jira.py" --initiative-key TPMO-9001 --generated 2026-11-03 \
  --out "${SMOKE_ROOT}/extract.json" "${FIXTURES}/jira_initiative.json" "${FIXTURES}/jira_epics.json" >/dev/null

OUT="${SMOKE_ROOT}/TPMO-9001 Initiative Review 2026-11-03.pptx"
node "${SCRIPT_DIR}/generate.js" --extract "${SMOKE_ROOT}/extract.json" --authored "${FIXTURES}/authored.json" --out "${OUT}" >/dev/null
test -s "${OUT}"

# Invalid data must exit non-zero and write nothing.
echo '{}' >"${SMOKE_ROOT}/bad.json"
if node "${SCRIPT_DIR}/generate.js" --extract "${SMOKE_ROOT}/extract.json" --authored "${SMOKE_ROOT}/bad.json" --out "${SMOKE_ROOT}/bad.pptx" 2>/dev/null; then
  echo "smoke_generate: FAIL — invalid data exited 0" >&2
  exit 1
fi
test ! -e "${SMOKE_ROOT}/bad.pptx"

echo "smoke_generate: OK"
