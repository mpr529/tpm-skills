#!/usr/bin/env python3
"""Run SkillEvaluator Tier 1 (no LLM) on every skill and fail on any non-pass.

Every pass applies `skill_evaluator_policy.yaml` (security rules promoted to high) and fails a skill
whose quality score is under `--min-score` (80).

Each skill is checked in two passes because SkillSpector's bounded static parser cannot finish
`scripts/`, `test/` or vendored bundles, and SkillEvaluator treats an unfinished scan as
INCOMPLETE:

1. `checks`: every Tier 1 check except `security`, on the skill as shipped. This covers schema,
   version, PII, license, Bandit and Gitleaks on the code, unicode, quality, lint and harness.
2. `security`: SkillSpector on a staged copy that leaves out executable code and binary files, so
   the scan covers the instructions, references and templates the agent reads.

The skill folder is the scan target in both passes: SkillEvaluator accepts missing-reference
caveats only for a standalone skill, never for a folder of skills.
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

STAGE_EXCLUDED_DIRS = frozenset({"scripts", "test", "tests", "__pycache__", "node_modules"})
STAGE_EXCLUDED_PATHS = frozenset({("references", "vendor")})
POLICY_PATH = Path(__file__).resolve().parent / "skill_evaluator_policy.yaml"
MIN_SCORE = 80
PASSES = (
    ("checks", ["--skip", "security"]),
    ("security", ["--checks", "security"]),
)
BASE_ARGS = ["validate", "--type", "skill", "--tiers", "1", "--no-llm", "-c", "-r", "json,markdown"]
SEVERITIES = ("critical", "high", "medium", "low")


def is_text_file(path: Path) -> bool:
    data = path.read_bytes()
    if b"\0" in data:
        return False
    try:
        data.decode("utf-8")
    except UnicodeDecodeError:
        return False
    return True


def stage_skill(skill: Path, destination: Path) -> Path:
    """Copy `skill` to `destination/<name>` without executable code, vendored bundles or binaries."""
    staged = destination / skill.name
    for path in sorted(skill.rglob("*")):
        relative = path.relative_to(skill)
        parts = relative.parts
        if not path.is_file() or path.is_symlink():
            continue
        if parts[0] in STAGE_EXCLUDED_DIRS or tuple(parts[:2]) in STAGE_EXCLUDED_PATHS:
            continue
        if not is_text_file(path):
            continue
        target = staged / relative
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(path, target)
    return staged


def read_report(out_dir: Path) -> dict:
    reports = sorted(out_dir.glob("skillevaluator-output-*.json"))
    if not reports:
        return {}
    try:
        return json.loads(reports[-1].read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def count_findings(report: dict) -> dict:
    counts = {severity: 0 for severity in SEVERITIES}
    for result in report.get("results", []):
        for finding in result.get("findings", []):
            severity = str(finding.get("severity", "")).lower()
            if severity in counts:
                counts[severity] += 1
    return counts


def quality_score(report: dict):
    for result in report.get("results", []):
        quality = result.get("quality")
        if isinstance(quality, dict) and "overall_score" in quality:
            return quality["overall_score"]
    return None


def run_pass(
    name: str, extra: list, target: Path, out_dir: Path, policy: Path, min_score: int
) -> dict:
    out_dir.mkdir(parents=True, exist_ok=True)
    command = [
        "skillevaluator",
        *BASE_ARGS,
        "--policy",
        str(policy),
        "--min-score",
        str(min_score),
        *extra,
        "-o",
        str(out_dir),
        str(target),
    ]
    completed = subprocess.run(command, capture_output=True, text=True, check=False)
    log = out_dir / "console.log"
    log.write_text(completed.stdout + completed.stderr, encoding="utf-8")
    report = read_report(out_dir)
    return {
        "pass": name,
        "ok": completed.returncode == 0,
        "exit": completed.returncode,
        "findings": count_findings(report),
        "score": quality_score(report),
        "statuses": {
            str(r.get("validator")): str(r.get("status")) for r in report.get("results", [])
        },
        "log": log,
    }


def check_skill(
    skill: Path,
    out_root: Path,
    stage_root: Path,
    policy: Path = POLICY_PATH,
    min_score: int = MIN_SCORE,
) -> dict:
    skill_out = out_root / skill.name
    results = []
    for name, extra in PASSES:
        if name == "security":
            target = stage_skill(skill, stage_root)
        else:
            target = skill
        results.append(run_pass(name, extra, target, skill_out / name, policy, min_score))
    return {"skill": skill.name, "passes": results}


def discover_skills(skills_dir: Path) -> list:
    return sorted(p for p in skills_dir.iterdir() if (p / "SKILL.md").is_file())


def render_summary(outcomes: list) -> str:
    failed = [o for o in outcomes if not all(p["ok"] for p in o["passes"])]
    lines = ["## checks / skill-evaluator", ""]
    lines.append(
        f"{len(outcomes) - len(failed)} of {len(outcomes)} skills pass SkillEvaluator Tier 1 "
        "(no LLM)."
    )
    lines += [
        "",
        "| Skill | Score | Checks | Security | High or critical | Medium | Low |",
        "| --- | --- | --- | --- | --- | --- | --- |",
    ]
    for outcome in outcomes:
        by_pass = {p["pass"]: p for p in outcome["passes"]}
        totals = {severity: 0 for severity in SEVERITIES}
        for result in outcome["passes"]:
            for severity, count in result["findings"].items():
                totals[severity] += count
        cells = [
            "pass" if by_pass[name]["ok"] else f"FAIL (exit {by_pass[name]['exit']})"
            for name in ("checks", "security")
        ]
        score = by_pass["checks"].get("score")
        score_cell = "n/a" if score is None else f"{score:g}"
        lines.append(
            f"| `{outcome['skill']}` | {score_cell} | {cells[0]} | {cells[1]} | "
            f"{totals['critical'] + totals['high']} | {totals['medium']} | {totals['low']} |"
        )
    lines += [
        "",
        "A skill fails below the minimum quality score or on any high or critical finding, "
        "including the rules `scripts/skill_evaluator_policy.yaml` promotes to high. "
        "Other medium and low findings are advisory and do not fail the job. "
        "The `security` pass scans a staged copy without `scripts/`, `test/`, `references/vendor/` "
        "and binary files; code is covered by the `checks` pass (Bandit, Gitleaks, PII).",
        "",
    ]
    return "\n".join(lines)


def main(argv: list = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--skills-dir", type=Path, default=Path("skills"))
    parser.add_argument("--out", type=Path, default=Path("skill-evaluator-reports"))
    parser.add_argument("--workers", type=int, default=4)
    parser.add_argument("--policy", type=Path, default=POLICY_PATH)
    parser.add_argument("--min-score", type=int, default=MIN_SCORE)
    args = parser.parse_args(argv)

    if shutil.which("skillevaluator") is None:
        print(
            "skillevaluator is not on PATH; run scripts/install-skill-evaluator.sh", file=sys.stderr
        )
        return 2
    skills = discover_skills(args.skills_dir)
    if not skills:
        print(f"no skills found under {args.skills_dir}", file=sys.stderr)
        return 2

    args.out.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="skill-evaluator-stage-") as stage_dir:
        with ThreadPoolExecutor(max_workers=max(1, args.workers)) as pool:
            outcomes = list(
                pool.map(
                    lambda s: check_skill(
                        s, args.out, Path(stage_dir), args.policy, args.min_score
                    ),
                    skills,
                )
            )

    summary = render_summary(outcomes)
    (args.out / "summary.md").write_text(summary, encoding="utf-8")
    print(summary)
    step_summary = os.environ.get("GITHUB_STEP_SUMMARY")
    if step_summary:
        with open(step_summary, "a", encoding="utf-8") as handle:
            handle.write(summary + "\n")

    failed = False
    for outcome in outcomes:
        for result in outcome["passes"]:
            if result["ok"]:
                continue
            failed = True
            print(f"::error title=skill-evaluator::{outcome['skill']} {result['pass']} pass failed")
            tail = result["log"].read_text(encoding="utf-8").splitlines()[-60:]
            print(f"--- {outcome['skill']} / {result['pass']} (exit {result['exit']}) ---")
            print("\n".join(tail))
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
