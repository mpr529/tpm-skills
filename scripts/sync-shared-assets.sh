#!/usr/bin/env bash
# Copy canonical shared assets into skill reference folders (portable installs).
set -euo pipefail

ROOT="${REPO_ROOT:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"
MANIFEST="${SHARED_ASSETS_MANIFEST:-$ROOT/scripts/shared_assets.manifest.json}"

check=0
for arg in "$@"; do
  case "$arg" in
    --check) check=1 ;;
    -h|--help)
      echo "Usage: $0 [--check]"
      echo "  default  copy paths from scripts/shared_assets.manifest.json into skill references/"
      echo "  --check  verify copies match canonical (CI)"
      exit 0
      ;;
    *)
      echo "Unknown argument: $arg" >&2
      exit 2
      ;;
  esac
done

if [[ ! -f "$MANIFEST" ]]; then
  echo "sync-shared-assets: missing manifest: $MANIFEST" >&2
  exit 1
fi

_paths=()
while IFS= read -r _line; do
  _paths+=("$_line")
done < <(
  python3 - "$ROOT" "$MANIFEST" <<'PY'
import json
import sys
from pathlib import Path

root = Path(sys.argv[1])
manifest = json.loads(Path(sys.argv[2]).read_text(encoding="utf-8"))
print(root / manifest["canonical"])
for rel in manifest.get("copies", []):
    print(root / rel)
PY
)

CANONICAL="${_paths[0]}"
COPIES=()
if ((${#_paths[@]} > 1)); then
  COPIES=("${_paths[@]:1}")
fi

if [[ ! -f "$CANONICAL" ]]; then
  echo "sync-shared-assets: missing canonical file: $CANONICAL" >&2
  exit 1
fi

if [[ $check -eq 1 ]]; then
  for dest in "${COPIES[@]}"; do
    if [[ ! -f "$dest" ]]; then
      echo "sync-shared-assets: missing copy: $dest" >&2
      exit 1
    fi
    if ! cmp -s "$CANONICAL" "$dest"; then
      echo "sync-shared-assets: out of sync: $dest (run scripts/sync-shared-assets.sh)" >&2
      exit 1
    fi
  done
  echo "sync-shared-assets: OK"
else
  for dest in "${COPIES[@]}"; do
    mkdir -p "$(dirname "$dest")"
    cp "$CANONICAL" "$dest"
  done
  echo "sync-shared-assets: copied to ${#COPIES[@]} skill reference folders"
fi
