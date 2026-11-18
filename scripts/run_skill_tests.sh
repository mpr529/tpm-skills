#!/usr/bin/env bash
set -euo pipefail

ROOT="${REPO_ROOT:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"
failed=0
found=0

for test_dir in "$ROOT"/skills/*/test "$ROOT"/automations/*/test; do
  [[ -d "$test_dir" ]] || continue
  owner="$(basename "$(dirname "$test_dir")")"
  group="$(basename "$(dirname "$(dirname "$test_dir")")")"
  if ! compgen -G "$test_dir/test_*.py" > /dev/null; then
    continue
  fi
  found=$((found + 1))
  echo "==> $group/$owner/test"
  if ! python3 -m unittest discover -s "$test_dir" -p 'test_*.py' -v; then
    failed=1
  fi
done

if [[ $found -eq 0 ]]; then
  echo "run_skill_tests: no skills/*/test or automations/*/test suites with test_*.py found" >&2
  if [[ "${RUN_SKILL_TESTS_REQUIRE_SUITES:-}" == "1" ]]; then
    exit 1
  fi
  exit 0
fi

exit $failed
