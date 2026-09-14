#!/usr/bin/env bash
# Copy canonical shared assets into skill reference folders (portable installs).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CANONICAL="$ROOT/shared/assets/tpm_html_theme.css"
COPIES=(
  "$ROOT/skills/tpm-skill-dashboard/references/tpm_html_theme.css"
  "$ROOT/skills/tpm-jira-program-hierarchy/references/tpm_html_theme.css"
  "$ROOT/skills/tpm-jira-orphan-epics/references/tpm_html_theme.css"
)

check=0
for arg in "$@"; do
  case "$arg" in
    --check) check=1 ;;
    -h|--help)
      echo "Usage: $0 [--check]"
      echo "  default  copy shared/assets/tpm_html_theme.css into skill references/"
      echo "  --check  verify copies match canonical (CI)"
      exit 0
      ;;
    *)
      echo "Unknown argument: $arg" >&2
      exit 2
      ;;
  esac
done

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
