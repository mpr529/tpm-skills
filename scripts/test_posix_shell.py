#!/usr/bin/env python3
"""Shell portability guard.

Shell code here runs on three hosts: a Mac (bash 3.2, BSD tools), Cursor cloud
VMs (Linux, /bin/sh is dash) and GitHub Actions (Linux, /bin/sh is bash). CI
alone cannot catch a bashism or a bash 4 feature, because its shells are new.
"""

from __future__ import annotations

import re
import subprocess
import textwrap
import unittest
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent

Rule = tuple[re.Pattern[str], str]


def rule(pattern: str, why: str) -> Rule:
    return re.compile(pattern), why


# Valid in bash, an error or a different meaning in dash.
BASHISMS: list[Rule] = [
    rule(r"\[\[", "`[[ ]]`; use `[ ]` or `case`"),
    rule(r"(^|[\s;(])\w+=\(", "array assignment"),
    rule(r"\$\{#?\w+\[", "array index"),
    rule(r"<<<", "`<<<` here-string; pipe `printf` into it"),
    rule(r"[<>]\(", "process substitution; use a temp file"),
    rule(r"&>", "`&>`; write `>file 2>&1`"),
    rule(r"\{\w+\.\.\w+\}", "`{a..b}` brace range"),
    rule(r"\$\{\w+(:\d|//?|\^|,)", "bash parameter expansion"),
    rule(r"(^|[\s;])(declare|typeset|let|shopt|source)\s", "bash builtin; use `.` for `source`"),
    rule(r"^\s*function\s+\w+", "`function name`; write `name() {`"),
    rule(r"\[ [^\]]*==", "`==` inside `[ ]`; use `=`"),
    rule(r"\becho -e\b", "`echo -e`; use `printf`"),
    rule(r"\$(RANDOM|BASH_\w+|PIPESTATUS|EPOCHSECONDS)\b", "bash-only variable"),
    rule(r"\bpipefail\b", "`set -o pipefail` is missing from older dash"),
]

# Break on the Mac whether the shell is bash or sh: bash 4+ or GNU-only flags.
NONPORTABLE: list[Rule] = [
    rule(r"\b(mapfile|readarray)\b|declare\s+-A\b", "bash 4+; macOS ships bash 3.2"),
    rule(r"\$\{\w+(,,?|\^\^?)\}", "bash 4+ case change `${x,,}` / `${x^^}`; use `tr`"),
    rule(
        r"\bsed\b[^|;&\n]*(\s-\w*i(?=\s|$)(?!\s+(''|\"\"))|--in-place)",
        "`sed -i` without a suffix argument is GNU-only; write `-i.bak` or a temp file",
    ),
    rule(r"\bdate\b[^|;&\n]*\s(-d|--date)\b", "GNU `date -d`; BSD uses `-j -f` or `-v`"),
    rule(r"\bstat\b[^|;&\n]*\s(-c|--format)\b", "GNU `stat -c`; BSD uses `stat -f`"),
    rule(r"\bgrep\b[^|;&\n]*\s-\w*P", "GNU `grep -P`; use `grep -E`"),
    rule(r"\breadlink\b[^|;&\n]*\s-\w*f", "GNU `readlink -f`; BSD lacks it"),
    rule(
        r"(^|[;&|({`!]|\$\(|\b(if|then|do|else|exec|sudo)\b)\s*timeout\s",
        "`timeout` is not installed on macOS",
    ),
]

BASH_DECLARATION = re.compile(
    r"\A#!\s*/usr/bin/env bash\b|^#\s*shellcheck\s+shell=bash\b", re.MULTILINE
)
FENCE = re.compile(r"^[ \t]*```(?:sh|bash|shell)[ \t]*\n(.*?)^[ \t]*```", re.MULTILINE | re.DOTALL)
DECLARE_BASH_HINT = (
    "declare bash with `#!/usr/bin/env bash` (change a `#!/bin/bash` shebang to it), "
    "or `# shellcheck shell=bash` for a sourced lib"
)
IGNORE = re.compile(r"portable-ok: \S")


def lint(code: str, rules: list[Rule]) -> list[str]:
    """Return one finding per offending line; comments and `portable-ok: <reason>` lines pass."""
    findings = []
    for number, line in enumerate(code.splitlines(), start=1):
        if line.lstrip().startswith("#") or IGNORE.search(line):
            continue
        findings.extend(
            f"line {number}: {why}: {line.strip()}"
            for pattern, why in rules
            if pattern.search(line)
        )
    return findings


def declares_bash(code: str) -> bool:
    return bool(BASH_DECLARATION.search(code[:2000]))


def check_bash_declaration(code: str) -> list[str]:
    return [] if declares_bash(code) else lint(code, BASHISMS)


def tracked(*pathspecs: str) -> list[str]:
    out = subprocess.run(
        ["git", "ls-files", "-z", "--", *pathspecs],
        cwd=REPO_ROOT,
        capture_output=True,
        text=True,
        check=True,
    ).stdout
    return [path for path in out.split("\0") if path]


def read(path: str) -> str:
    return (REPO_ROOT / path).read_text(encoding="utf-8")


def shell_blocks(markdown: str) -> list[str]:
    return [textwrap.dedent(block) for block in FENCE.findall(markdown)]


def shell_sources() -> list[tuple[str, str]]:
    """Every tracked shell script plus the fenced shell blocks in skill docs."""
    sources = [(path, read(path)) for path in tracked("*.sh")]
    for path in tracked("skills/**/*.md"):
        for index, block in enumerate(shell_blocks(read(path)), start=1):
            sources.append((f"{path} block {index}", block))
    return sources


class PosixShellRuleTests(unittest.TestCase):
    """Each rule fails on a fixture and passes its portable form."""

    def test_bash_declaration_accepts_shebang_and_shellcheck_directive(self) -> None:
        self.assertTrue(declares_bash("#!/usr/bin/env bash\nset -euo pipefail\n"))
        self.assertTrue(declares_bash("# shellcheck shell=bash\n\nfoo() { [[ -n $1 ]]; }\n"))
        self.assertFalse(declares_bash("#!/bin/sh\necho hi\n"))
        self.assertFalse(declares_bash("echo hi\n"))

    def test_undeclared_file_fails_on_each_bashism(self) -> None:
        fixtures = [
            'if [[ -n "$x" ]]; then :; fi',
            "files=(a b)",
            'echo "${files[0]}"',
            'grep x <<< "$v"',
            "diff <(sort a) b",
            "cmd &> log",
            "for i in {1..3}; do :; done",
            'echo "${v:0:1}"',
            'echo "${v//a/b}"',
            'echo "${v^^}"',
            "source ./env",
            "declare -x FOO=1",
            "function f { :; }",
            'if [ "$a" == b ]; then :; fi',
            'echo -e "a\\n"',
            'echo "$RANDOM"',
            "set -o pipefail",
        ]
        for line in fixtures:
            with self.subTest(line=line):
                self.assertEqual(len(check_bash_declaration(f"#!/bin/sh\n{line}\n")), 1)

    def test_shebang_other_than_env_bash_is_not_a_declaration(self) -> None:
        code = '#!/bin/bash\n[[ -n "$x" ]]\n'
        self.assertFalse(declares_bash(code))
        self.assertEqual(len(check_bash_declaration(code)), 1)
        self.assertIn("#!/bin/bash", DECLARE_BASH_HINT)

    def test_declared_bash_file_may_use_bashisms(self) -> None:
        self.assertEqual(
            check_bash_declaration('#!/usr/bin/env bash\nset -euo pipefail\n[[ -n "$x" ]]\n'), []
        )

    def test_undeclared_file_passes_posix_code(self) -> None:
        code = "\n".join(
            [
                "#!/bin/sh",
                'if [ -n "$x" ]; then :; fi',
                'echo "${v:-default}" "${#v}" "${v%.md}"',
                "cmd >log 2>&1",
                "f() { :; }",
                "# [[ in a comment ]] is fine",
            ]
        )
        self.assertEqual(check_bash_declaration(code), [])

    def test_nonportable_rules_fail_on_gnu_flags_and_bash_4(self) -> None:
        fixtures = [
            "mapfile -t lines < f",
            "readarray -t lines < f",
            "declare -A map",
            'echo "${v,,}"',
            'echo "${v^^}"',
            "sed -i 's/a/b/' f",
            "sed -E -i 's/a/b/' f",
            "sed --in-place 's/a/b/' f",
            "sed -i",
            "sed -n -i",
            "date -d yesterday",
            "date -u -d @0 +%s",
            "stat -c %a dir",
            "grep -P '\\d' f",
            "grep -oP '\\d' f",
            "readlink -f path",
            "timeout 5 cmd",
            "if timeout 5 cmd; then :; fi",
            'out="$(timeout 5 cmd)"',
        ]
        for line in fixtures:
            with self.subTest(line=line):
                self.assertEqual(len(lint(line, NONPORTABLE)), 1)

    def test_nonportable_rules_pass_portable_forms(self) -> None:
        good = [
            "sed -i '' 's/a/b/' f",
            "sed -i.bak 's/a/b/' f",
            "sed -i'.bak' 's/a/b/' f",
            "sed -i.bak",
            "sed 's/a/b/' f > f.tmp && mv f.tmp f",
            "sed -n 1p f",
            "date -u +%Y-%m-%d",
            "stat -f %Lp dir",
            "grep -E '[0-9]' f",
            "grep -Fx -- x f",
            "readlink path",
            "gtimeout 5 cmd",
            "echo 'timeout is 5'",
            "# timeout 5 cmd",
            "stat -c %a dir  # portable-ok: Linux-only path",
        ]
        for line in good:
            with self.subTest(line=line):
                self.assertEqual(lint(line, NONPORTABLE), [])

    def test_fence_pattern_finds_blocks_at_any_indent(self) -> None:
        doc = "```bash\ntop\n```\n\n1. Step\n\n   ```sh\n   nested\n   ```\n\n```python\nnot shell\n```\n"
        self.assertEqual(shell_blocks(doc), ["top\n", "nested\n"])

    def test_gnu_flag_in_indented_block_is_flagged(self) -> None:
        doc = "1. Run it\n\n   ```bash\n   sed -i 's/a/b/' f\n   ```\n"
        (block,) = shell_blocks(doc)
        self.assertEqual(len(lint(block, NONPORTABLE)), 1)


class PosixShellRepoTests(unittest.TestCase):
    def test_finds_shell_scripts_and_skill_blocks_to_scan(self) -> None:
        names = [name for name, _ in shell_sources()]
        self.assertIn("scripts/run_skill_tests.sh", names)
        self.assertIn(".cursor/setup.sh", names)
        self.assertTrue(any(name.startswith("skills/") for name in names), "no skill shell blocks")
        indented = [
            path
            for path in tracked("skills/**/*.md")
            if re.search(r"^[ \t]+```(?:sh|bash|shell)", read(path), re.MULTILINE)
        ]
        self.assertTrue(indented, "no indented skill shell block to prove the scan covers them")
        for path in indented:
            self.assertTrue(any(n.startswith(f"{path} block") for n in names), path)

    def test_every_tracked_sh_file_declares_bash_or_has_no_bashisms(self) -> None:
        findings = [
            f"{path} {finding}"
            for path in tracked("*.sh")
            for finding in check_bash_declaration(read(path))
        ]
        self.assertEqual(
            findings,
            [],
            DECLARE_BASH_HINT,
        )

    def test_shell_code_avoids_bash_4_and_gnu_only_flags(self) -> None:
        # .cursor/ is cloud-agent setup that only ever runs on Linux VMs and CI.
        findings = [
            f"{name} {finding}"
            for name, code in shell_sources()
            if not name.startswith(".cursor/")
            for finding in lint(code, NONPORTABLE)
        ]
        self.assertEqual(findings, [])


if __name__ == "__main__":
    unittest.main()
