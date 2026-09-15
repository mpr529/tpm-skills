#!/usr/bin/env bash
# Minimal smoke test for generate.js — no Workiva brand assets required.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SKILL_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
SMOKE_ROOT="$(mktemp -d)"
export TPMO_OUTPUT_DIR="${SMOKE_ROOT}/out"
export TPMO_ASSETS_DIR="${SMOKE_ROOT}/assets"
mkdir -p "${TPMO_OUTPUT_DIR}" "${TPMO_ASSETS_DIR}"

if ! command -v node >/dev/null 2>&1; then
  echo "smoke_generate: skip — node not found" >&2
  exit 0
fi

if [[ -n "${NODE_PATH:-}" ]] && node -e "require('pptxgenjs')" 2>/dev/null; then
  :
elif command -v npm >/dev/null 2>&1; then
  NODE_MODULES="${SMOKE_ROOT}/node_modules"
  npm install --prefix "${SMOKE_ROOT}" pptxgenjs --no-fund --no-audit --silent
  export NODE_PATH="${NODE_MODULES}"
elif node -e "require('pptxgenjs')" 2>/dev/null; then
  :
else
  echo "smoke_generate: skip — run pnpm install at the repo root, install pptxgenjs with npm, or set NODE_PATH" >&2
  exit 0
fi

node "${SCRIPT_DIR}/generate.js"
test -f "${TPMO_OUTPUT_DIR}/TPMO_Initiative_Report.pptx"

echo "smoke_generate: OK — ${TPMO_OUTPUT_DIR}/TPMO_Initiative_Report.pptx"
rm -rf "${SMOKE_ROOT}"
