#!/usr/bin/env bash
# GitHub Actions helper: unittest for .github/scripts (Jira PR ticket helpers).
set -euo pipefail

venv_dir="${TMPDIR:-/tmp}/jira-pr-ticket-test-venv"
python3 -m venv "$venv_dir"
"$venv_dir/bin/pip" install --quiet 'requests>=2.32.0'
cd .github/scripts
"$venv_dir/bin/python" -m unittest discover -p 'test_*.py' -v
