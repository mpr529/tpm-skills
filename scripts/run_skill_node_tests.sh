#!/usr/bin/env bash
# Discover and run node:test suites under skills/*/test/*.test.js.
set -euo pipefail

ROOT="${REPO_ROOT:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"
REQUIRED_REL="skills/tpm-initiative-report/test/generate-lib.test.js"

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

if [[ "${RUN_SKILL_NODE_TESTS_REQUIRE_SUITES:-}" == "1" && ! -f "$ROOT/$REQUIRED_REL" ]]; then
  echo "run_skill_node_tests: required suite missing: $REQUIRED_REL" >&2
  exit 1
fi

echo "==> node --test (${#files[@]} file(s))"
exec node --test "${files[@]}"
