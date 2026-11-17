#!/usr/bin/env python3
"""Tests for scripts/skill_evaluator_gate.py, with a stand-in `skillevaluator` executable."""

from __future__ import annotations

import os
import stat
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import skill_evaluator_gate as gate

GATE = Path(__file__).resolve().parent / "skill_evaluator_gate.py"

FAKE_SKILLEVALUATOR = """#!/usr/bin/env python3
import json, os, sys
args = sys.argv[1:]
out = args[args.index("-o") + 1]
target = args[-1]
mode = "security" if "--checks" in args else "checks"
os.makedirs(out, exist_ok=True)
seen = sorted(
    os.path.relpath(os.path.join(d, f), target)
    for d, _, files in os.walk(target) for f in files
)
fail = os.path.basename(target) == os.environ.get("FAKE_FAIL_SKILL") and mode == os.environ.get(
    "FAKE_FAIL_PASS"
)
findings = [{"severity": "high" if fail else "medium"}]
report = {"results": [{"validator": mode, "status": "failed" if fail else "passed",
                       "findings": findings, "quality": {"overall_score": 85.0}}]}
with open(os.path.join(out, "skillevaluator-output-1.json"), "w") as handle:
    json.dump(report, handle)
with open(os.path.join(os.environ["FAKE_LOG_DIR"], mode + "-" + os.path.basename(target)), "w") as h:
    h.write("\\n".join(seen))
with open(os.path.join(os.environ["FAKE_LOG_DIR"], "argv-" + mode + "-" + os.path.basename(target)), "w") as h:
    h.write("\\n".join(args))
print("fake run", mode, target)
sys.exit(1 if fail else 0)
"""


def write(path: Path, content: bytes = b"x") -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(content)


class StageSkillTests(unittest.TestCase):
    def test_stage_drops_code_vendor_and_binary_files(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            skill = Path(tmp) / "skills" / "tpm-demo"
            write(skill / "SKILL.md", b"# demo")
            write(skill / "process-reference.md")
            write(skill / "references" / "guide.md")
            write(skill / "references" / "vendor" / "lib.js")
            write(skill / "references" / "brand" / "font.woff2", b"\xff\xfe\x00\x01")
            write(skill / "scripts" / "run.py")
            write(skill / "test" / "test_run.py")
            write(skill / "tests" / "other.py")
            staged = gate.stage_skill(skill, Path(tmp) / "stage")
            kept = sorted(
                p.relative_to(staged).as_posix() for p in staged.rglob("*") if p.is_file()
            )
            self.assertEqual(kept, ["SKILL.md", "process-reference.md", "references/guide.md"])
            self.assertEqual(staged.name, "tpm-demo")


class CheckSkillTests(unittest.TestCase):
    def test_security_pass_scans_stage_root_skill_without_nesting(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            skill = root / "skills" / "tpm-demo"
            write(skill / "SKILL.md", b"# demo")
            write(skill / "references" / "guide.md")
            stage_root = root / "stage"
            targets = {}

            def fake_run_pass(name, extra, target, out_dir, policy, min_score):
                targets[name] = target
                return {"pass": name, "ok": True}

            with mock.patch.object(gate, "run_pass", fake_run_pass):
                gate.check_skill(skill, root / "out", stage_root)

            self.assertEqual(targets["checks"], skill)
            self.assertEqual(targets["security"], stage_root / "tpm-demo")
            self.assertTrue((targets["security"] / "SKILL.md").is_file())
            self.assertFalse((stage_root / "tpm-demo" / "tpm-demo").exists())


class PolicyOverlayTests(unittest.TestCase):
    PROMOTED = {
        "SECURITY.Unknown (RP1)",
        "SECURITY.Sudo/Root Execution (PE2)",
        "SECURITY.Unrestricted Tool Access (EA1)",
        "SECURITY.Session Persistence (RA2)",
    }

    def test_overlay_promotes_the_four_risk_rules_to_high(self) -> None:
        text = gate.POLICY_PATH.read_text(encoding="utf-8")
        found = {}
        for line in text.splitlines():
            key, sep, value = line.partition('": ')
            if sep and line.lstrip().startswith('"SECURITY.'):
                found[key.strip().strip('"')] = value.strip()
        self.assertEqual(found, {key: "high" for key in self.PROMOTED})

    def test_quality_score_reads_the_quality_result(self) -> None:
        report = {"results": [{"validator": "Other"}, {"quality": {"overall_score": 83.5}}]}
        self.assertEqual(gate.quality_score(report), 83.5)
        self.assertIsNone(gate.quality_score({}))


class GateRunTests(unittest.TestCase):
    def run_gate(self, **extra_env: str) -> tuple:
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        for name in ("tpm-one", "tpm-two"):
            write(root / "skills" / name / "SKILL.md")
            write(root / "skills" / name / "scripts" / "run.py")
            write(root / "skills" / name / "references" / "notes.md")
        write(root / "skills" / "not-a-skill" / "README.md")
        bin_dir = root / "bin"
        fake = bin_dir / "skillevaluator"
        write(fake, FAKE_SKILLEVALUATOR.encode())
        fake.chmod(fake.stat().st_mode | stat.S_IEXEC)
        logs = root / "logs"
        logs.mkdir()
        summary = root / "step-summary.md"
        env = dict(os.environ)
        env.update(
            PATH=f"{bin_dir}{os.pathsep}{env['PATH']}",
            FAKE_LOG_DIR=str(logs),
            GITHUB_STEP_SUMMARY=str(summary),
            **extra_env,
        )
        done = subprocess.run(
            [
                sys.executable,
                str(GATE),
                "--skills-dir",
                str(root / "skills"),
                "--out",
                str(root / "out"),
                "--workers",
                "2",
            ],
            capture_output=True,
            text=True,
            env=env,
            check=False,
        )
        return done, root, logs, summary

    def test_passes_when_every_pass_exits_zero(self) -> None:
        done, root, logs, summary = self.run_gate()
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
        self.assertIn("2 of 2 skills pass", summary.read_text(encoding="utf-8"))
        self.assertTrue((root / "out" / "summary.md").is_file())
        self.assertTrue((root / "out" / "tpm-one" / "security" / "console.log").is_file())
        self.assertNotIn("not-a-skill", done.stdout)

    def test_each_pass_scans_what_it_should(self) -> None:
        _, _, logs, _ = self.run_gate()
        checks = (logs / "checks-tpm-one").read_text(encoding="utf-8").split("\n")
        security = (logs / "security-tpm-one").read_text(encoding="utf-8").split("\n")
        self.assertIn("scripts/run.py", checks)
        self.assertNotIn("scripts/run.py", security)
        self.assertIn("references/notes.md", security)

    def test_every_pass_gets_the_policy_overlay_and_min_score(self) -> None:
        _, _, logs, _ = self.run_gate()
        for name in ("checks-tpm-one", "security-tpm-one"):
            argv = (logs / ("argv-" + name)).read_text(encoding="utf-8").split("\n")
            policy = argv[argv.index("--policy") + 1]
            self.assertEqual(Path(policy), gate.POLICY_PATH)
            self.assertTrue(Path(policy).is_file())
            self.assertEqual(argv[argv.index("--min-score") + 1], "80")

    def test_fails_and_names_the_skill_when_a_pass_fails(self) -> None:
        done, _, _, summary = self.run_gate(FAKE_FAIL_SKILL="tpm-two", FAKE_FAIL_PASS="security")
        self.assertEqual(done.returncode, 1)
        text = summary.read_text(encoding="utf-8")
        self.assertIn("1 of 2 skills pass", text)
        self.assertIn("| `tpm-two` | 85 | pass | FAIL (exit 1) | 1 |", text)
        self.assertIn("::error title=skill-evaluator::tpm-two security pass failed", done.stdout)

    def test_missing_skillevaluator_is_a_usage_error(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            skills = Path(tmp) / "skills"
            write(skills / "tpm-one" / "SKILL.md")
            env = dict(os.environ, PATH=str(Path(tmp) / "empty"))
            done = subprocess.run(
                [sys.executable, str(GATE), "--skills-dir", str(skills), "--out", tmp + "/o"],
                capture_output=True,
                text=True,
                env=env,
                check=False,
            )
            self.assertEqual(done.returncode, 2)
            self.assertIn("install-skill-evaluator.sh", done.stderr)

    def test_count_findings_ignores_unknown_severities(self) -> None:
        report = {"results": [{"findings": [{"severity": "High"}, {"severity": "info"}, {}]}]}
        self.assertEqual(gate.count_findings(report)["high"], 1)
        self.assertEqual(sum(gate.count_findings(report).values()), 1)


if __name__ == "__main__":
    unittest.main()
