#!/usr/bin/env bash
set -euo pipefail

ROOT="${REPO_ROOT:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"

shopt -s nullglob
files=()
for test_file in "$ROOT"/skills/*/tests/*.test.js "$ROOT"/skills/*/tests/*.test.ts; do
  files+=("$test_file")
done

if [[ ${#files[@]} -eq 0 ]]; then
  echo "run_skill_node_tests: no skills/*/tests/*.test.{js,ts} suites found" >&2
  if [[ "${RUN_SKILL_NODE_TESTS_REQUIRE_SUITES:-}" == "1" ]]; then
    exit 1
  fi
  exit 0
fi

if [[ "${RUN_SKILL_NODE_TESTS_REQUIRE_SUITES:-}" == "1" ]]; then
  missing=0
  for skill_dir in "$ROOT"/skills/*/; do
    code=("$skill_dir"scripts/*.js "$skill_dir"scripts/*.mjs "$skill_dir"scripts/*.ts)
    tests=("$skill_dir"tests/*.test.js "$skill_dir"tests/*.test.ts)
    if [[ ${#code[@]} -gt 0 && ${#tests[@]} -eq 0 ]]; then
      echo "run_skill_node_tests: required suite missing: skills/$(basename "$skill_dir")/tests/*.test.{js,ts}" >&2
      missing=1
    fi
  done
  [[ $missing -eq 0 ]] || exit 1
fi

reporters=()
if [[ -n "${TEST_REPORTS_DIR:-}" ]]; then
  mkdir -p "$TEST_REPORTS_DIR"
  reporters=(
    --test-reporter=spec --test-reporter-destination=stdout
    --test-reporter=junit "--test-reporter-destination=$TEST_REPORTS_DIR/skills.xml"
  )
fi

echo "==> node --test (${#files[@]} file(s))"
# bash 3.2 treats an empty "${reporters[@]}" as unbound under set -u.
exec node --test ${reporters[@]+"${reporters[@]}"} "${files[@]}"
