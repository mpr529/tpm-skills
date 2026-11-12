#!/usr/bin/env bash
# Guard for CI's `checks / marketplace-sync-install`. That job runs `pnpm install` in an
# unpinned checkout of Workiva/ai-marketplace beside the git SSH key and the Artifactory
# login. pnpm loads hooks from `.pnpmfile.*`, a `pnpmfile:` setting, and every entry in
# `configDependencies`, and `--config.ignore-scripts=true` stops none of them. The one
# config dependency we accept is @workiva/pnpm-plugin-config; this fails on anything else.
# Text tools only: no pnpm, no node, nothing from the checkout runs.
#
# Usage: check-marketplace-pnpm-config.sh <ai-marketplace-checkout>
set -euo pipefail

dir="${1:?usage: check-marketplace-pnpm-config.sh <ai-marketplace-checkout>}"
workspace="$dir/pnpm-workspace.yaml"
failed=0

fail() {
  echo "::error::$1" >&2
  failed=1
}

if [ ! -f "$workspace" ]; then
  fail "$workspace is missing; cannot check its pnpm config dependencies"
  exit 1
fi

if grep -qiE "^[[:space:]]*[\"']?(global[-_]?)?pnpmfile" "$workspace"; then
  fail "pnpm-workspace.yaml sets a pnpmfile; pnpm would run its hooks beside the credentials"
fi

for pnpmfile in "$dir"/.pnpmfile.* "$dir"/pnpmfile.*; do
  if [ -e "$pnpmfile" ] || [ -L "$pnpmfile" ]; then
    fail "$(basename "$pnpmfile") exists in the ai-marketplace checkout; pnpm would run it beside the credentials"
  fi
done

if grep -E "^[\"']?configDependencies" "$workspace" | grep -qvE '^configDependencies:[[:space:]]*(#.*)?$'; then
  fail "configDependencies in pnpm-workspace.yaml is not a plain block mapping; cannot check it"
fi

allowed="^[[:space:]]+[\"']?@workiva/pnpm-plugin-config[\"']?:[[:space:]]+[\"']?[0-9][0-9A-Za-z.+/=_-]*[\"']?[[:space:]]*(#.*)?$"
entries="$(awk '
  /^configDependencies:[[:space:]]*(#.*)?$/ { in_block = 1; next }
  /^[^[:space:]#]/ { in_block = 0 }
  in_block && !/^[[:space:]]*(#.*)?$/ { print }
' "$workspace")"

while IFS= read -r entry; do
  [ -n "$entry" ] || continue
  if ! printf '%s\n' "$entry" | grep -qE "$allowed"; then
    fail "configDependencies has an entry other than @workiva/pnpm-plugin-config@<version>+<integrity>: ${entry//[[:space:]]/ }"
  fi
done <<<"$entries"

exit "$failed"
