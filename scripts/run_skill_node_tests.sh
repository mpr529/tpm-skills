#!/usr/bin/env bash
# Discover and run node:test suites under skills/*/test/*.test.js.
# With RUN_SKILL_NODE_TESTS_REQUIRE_SUITES=1, every skill with JavaScript under scripts/
# must have at least one test/*.test.js.
set -euo pipefail

ROOT="${REPO_ROOT:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"

shopt -s nullglob
files=()
for test_file in "$ROOT"/skills/*/test/*.test.js; do
  files+=("$test_file")
done

if [[ ${#files[@]} -eq 0 ]]; then
  echo "run_skill_node_tests: no skills/*/test/*.test.js suites found" >&2
  if [[ "${RUN_SKILL_NODE_TESTS_REQUIRE_SUITES:-}" == "1" ]]; then
    exit 1
  fi
  exit 0
fi

if [[ "${RUN_SKILL_NODE_TESTS_REQUIRE_SUITES:-}" == "1" ]]; then
  missing=0
  for skill_dir in "$ROOT"/skills/*/; do
    code=("$skill_dir"scripts/*.js "$skill_dir"scripts/*.mjs)
    tests=("$skill_dir"test/*.test.js)
    if [[ ${#code[@]} -gt 0 && ${#tests[@]} -eq 0 ]]; then
      echo "run_skill_node_tests: required suite missing: skills/$(basename "$skill_dir")/test/*.test.js" >&2
      missing=1
    fi
  done
  [[ $missing -eq 0 ]] || exit 1
fi

echo "==> node --test (${#files[@]} file(s))"
exec node --test "${files[@]}"
