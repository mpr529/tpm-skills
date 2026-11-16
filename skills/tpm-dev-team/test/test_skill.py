"""tpm-dev-team contract: invocation parsing, the accessibility-auditor decision, the review
loop's labels, and the rules that keep the pipeline from approving its own PR."""

from __future__ import annotations

import re
import unittest

import skill_smoke
from skill_smoke import fenced_blocks, section, table_with

SKILL = skill_smoke.Skill(__file__)
BODY = SKILL.read()
AGENTS = SKILL.read("references/dev_team_agents.md")
PROFILE = SKILL.read("references/repo_tpm_utility_apps.md")
NOTICES = SKILL.read("references/third_party_notices.md")
JIRA_KEY = re.compile(r"^[A-Z]+-[0-9]+$")
DEFAULT_CYCLES, MIN_CYCLES, MAX_CYCLES = 3, 1, 10
UI_SUFFIXES = (".tsx", ".jsx", ".dart")


def parse_invocation(line: str) -> dict[str, object]:
    """Step 1: the Jira key, the free-form description, and the cycle count."""
    words = line.split()[1:]
    cycles = DEFAULT_CYCLES
    rest: list[str] = []
    i = 0
    while i < len(words):
        if words[i] in {"--cycles", "--iterations"}:
            cycles = int(words[i + 1])
            i += 2
            continue
        rest.append(words[i])
        i += 1
    key = next((w for w in rest if JIRA_KEY.match(w)), None)
    description = " ".join(w for w in rest if w != key)
    return {"jira_key": key, "task_description": description, "review_cycles": cycles}


def profile_paths(heading: str) -> list[str]:
    return re.findall(r"`([^`]+)`", section(PROFILE, heading))


def should_spawn_auditor(changed: list[str]) -> bool:
    """Spawn when any changed path is user-visible UI; docs, tests, and lockfiles alone are not."""
    ui_names = set(re.findall(r"basename `([^`]+)`", section(PROFILE, "User-visible UI")))
    ui_names |= {
        n for n in profile_paths("User-visible UI") if n.endswith(".html") and "/" not in n
    }
    for path in changed:
        base = path.rsplit("/", 1)[-1]
        if path.endswith(UI_SUFFIXES) or base in ui_names:
            return True
        if re.match(r"apps/[^/]+/src/(cells|detail-html|timeline|html|display)\.js$", path):
            return True
    return False


class PackageSmoke(skill_smoke.PackageSmoke):
    skill = SKILL


class InvocationTests(unittest.TestCase):
    def examples(self) -> list[str]:
        task = section(BODY, "Task 1")
        return re.findall(r"- `(/tpm-dev-team [^`]+)`", task)

    def test_the_documented_examples_parse(self) -> None:
        parsed = [parse_invocation(e) for e in self.examples()]
        self.assertEqual(len(parsed), 4)
        self.assertEqual(
            parsed[0], {"jira_key": "PROJ-123", "task_description": "", "review_cycles": 3}
        )
        self.assertEqual(parsed[1]["review_cycles"], 5)
        self.assertIsNone(parsed[2]["jira_key"])
        self.assertEqual(
            parsed[2]["task_description"], "implement a REST endpoint for user preferences"
        )
        self.assertEqual(parsed[3]["jira_key"], "PROJ-123")
        self.assertEqual(parsed[3]["review_cycles"], 2)
        self.assertEqual(parsed[3]["task_description"], "add caching to the auth middleware")

    def test_iterations_is_an_alias_for_cycles(self) -> None:
        self.assertEqual(
            parse_invocation("/tpm-dev-team PROJ-1 --iterations 4")["review_cycles"], 4
        )
        self.assertIn("`--cycles N` (alias `--iterations N`)", SKILL.read("process-reference.md"))

    def test_cycle_bounds_are_the_same_in_every_file(self) -> None:
        self.assertIn(f"default: **{DEFAULT_CYCLES}**, min: {MIN_CYCLES}, max: {MAX_CYCLES}", BODY)
        self.assertIn(f"Max review cycles (default: {DEFAULT_CYCLES})", AGENTS)
        self.assertIn("`review_cycles`: Integer from --cycles/--iterations, or 3", BODY)

    def test_a_casual_mention_of_the_dev_team_does_not_start_the_pipeline(self) -> None:
        self.assertIn('(not generic "the dev team")', BODY)


class RosterTests(unittest.TestCase):
    ROLES = [
        ("architect", "Architect"),
        ("implementor", "Implementor"),
        ("reviewer", "Reviewer"),
        ("accessibility_auditor", "Accessibility Auditor"),
        ("security_reviewer", "Security Reviewer"),
    ]

    def test_roster_lists_the_five_roles_in_pipeline_order(self) -> None:
        rows = table_with(section(AGENTS, "Agent roster"), "Order", "agent_id", "Label")
        self.assertEqual([(r["agent_id"].strip("`"), r["Label"]) for r in rows], self.ROLES)
        self.assertEqual([r["Order"] for r in rows], ["1", "2", "3", "4", "5"])

    def test_every_role_has_full_instructions_and_runs_on_the_host_model(self) -> None:
        rows = table_with(section(AGENTS, "Agent roster"), "Order", "Model")
        self.assertEqual({r["Model"] for r in rows}, {"host default"})
        for _, label in self.ROLES:
            self.assertRegex(AGENTS, rf"(?mi)^## {label} agent — full instructions")

    def test_no_role_spawns_another(self) -> None:
        self.assertIn("no role spawns another or skips ahead", AGENTS)
        self.assertIn("Return to lead (do not spawn implementor)", AGENTS)

    def test_the_skill_names_the_same_five_roles(self) -> None:
        for name in (
            "architect",
            "implementor",
            "reviewer",
            "accessibility-auditor",
            "security-reviewer",
        ):
            self.assertIn(name, section(BODY, "Key definitions"))


class SelfApprovalTests(unittest.TestCase):
    def test_approval_and_request_changes_only_appear_inside_prohibitions(self) -> None:
        for name, text in (("SKILL.md", BODY), ("dev_team_agents.md", AGENTS)):
            flat = re.sub(r"\s+", " ", text)
            for match in re.finditer(r"--approve|--request-changes", flat):
                window = flat[max(0, match.start() - 160) : match.end() + 60]
                self.assertRegex(
                    window, r"(?i)\b(never|do \*\*not\*\*|do not|not)\b", f"{name}: {window}"
                )

    def test_the_implementor_only_opens_draft_prs(self) -> None:
        creates = re.findall(r"gh pr create[^\n]*", AGENTS + BODY)
        self.assertTrue(creates)
        for command in creates:
            self.assertIn("--draft", command)
        self.assertIn("**Draft PRs only**", section(BODY, "Quality rules"))

    def test_a_human_must_approve_and_mark_ready(self) -> None:
        rules = section(BODY, "Quality rules")
        self.assertIn("**Human GitHub approval is required**", rules)
        self.assertIn("A human marks it ready", rules)
        self.assertIn(
            "Human review of the final PR is always required", section(BODY, "Error handling")
        )

    def test_the_user_approves_the_design_before_any_code(self) -> None:
        self.assertIn(
            "never spawn the implementor until the user says yes", section(BODY, "Quality rules")
        )
        self.assertIn("silence or an ambiguous reply is not a yes", section(BODY, "Write gate"))


class ReviewLoopTests(unittest.TestCase):
    def test_findings_use_exactly_three_labels_everywhere(self) -> None:
        self.assertIn("BLOCKING, SUGGESTION, or NIT", section(BODY, "Quality rules"))
        self.assertIn("categorize BLOCKING / SUGGESTION / NIT", AGENTS)

    def test_severity_scales_map_onto_blocking(self) -> None:
        self.assertIn("CRITICAL/HIGH = BLOCKING", AGENTS)
        self.assertIn("**Critical / Major** → BLOCKING", AGENTS)
        security = table_with(
            section(AGENTS, "Security reviewer agent — full instructions"), "Severity"
        )
        self.assertEqual([r["Severity"].strip("`") for r in security][:2], ["CRITICAL", "HIGH"])

    def test_loop_ends_early_when_nothing_blocks_and_no_bot_finding_is_open(self) -> None:
        self.assertIn(
            "**Stop early** when there are no BLOCKING findings and no unanswered bot findings",
            BODY,
        )
        cycle = section(AGENTS, "Review cycle definition")
        self.assertIn("**the loop ends**", cycle)
        self.assertIn("If cycles = 0 and BLOCKING remain: stop and report to the user", cycle)

    def test_every_bot_finding_gets_a_reply_and_only_the_reviewer_resolves_threads(self) -> None:
        rule = next(
            line
            for line in section(BODY, "Quality rules").split("\n")
            if "Every bot finding gets an answer" in line
        )
        self.assertIn("never resolve a thread without a reply", rule)
        self.assertIn("Only the reviewer replies to or resolves bot threads", rule)

    def test_nothing_lands_unreviewed(self) -> None:
        self.assertIn("gets one final reviewer pass", section(BODY, "Quality rules"))


class AccessibilityAuditorTests(unittest.TestCase):
    def test_ui_changes_spawn_the_auditor(self) -> None:
        for paths in (
            ["src/App.tsx"],
            ["lib/widget.dart"],
            ["apps/dashboard/src/Stylesheet.html"],
            ["apps/dashboard/src/display.js"],
            ["README.md", "apps/dashboard/src/Client.html"],
        ):
            self.assertTrue(should_spawn_auditor(paths), paths)

    def test_docs_tests_and_lockfiles_alone_do_not(self) -> None:
        for paths in (
            ["README.md"],
            ["CHANGELOG.md", "pnpm-lock.yaml"],
            ["apps/dashboard/src/Version.gs"],
            ["apps/dashboard/test/display.test.js"],
            ["apps/dashboard/src/Help.html"],
        ):
            self.assertFalse(should_spawn_auditor(paths), paths)

    def test_the_skill_states_the_same_decision(self) -> None:
        text = section(BODY, "When to spawn the accessibility auditor")
        for suffix in UI_SUFFIXES:
            self.assertIn(f"`{suffix}`", text)
        self.assertIn("If UI files and docs both changed, still spawn", text)

    def test_the_repo_profile_is_only_loaded_for_its_own_repo(self) -> None:
        self.assertIn("Load only when", PROFILE)
        self.assertIn("Workiva/tpm-utility-apps", PROFILE)

    def test_every_auditor_comment_states_unify_status(self) -> None:
        self.assertIn("State Unify status", section(BODY, "Quality rules"))


class ThirdPartyTests(unittest.TestCase):
    def test_every_bundled_sop_is_credited_and_present(self) -> None:
        rows = table_with(NOTICES, "Bundled file", "Upstream source")
        self.assertEqual(len(rows), 3)
        for row in rows:
            name = row["Bundled file"].strip("`")
            self.assertTrue(SKILL.path(f"references/{name}").is_file(), name)
        self.assertIn("Apache License, Version 2.0", NOTICES)

    def test_every_bundled_sop_opens_with_the_override_banner(self) -> None:
        for name in ("pdd.md", "code_assist.md", "code_task_generator.md"):
            head = SKILL.read(f"references/{name}")[:1500]
            self.assertRegex(head, r"(?i)tpm-dev-team", name)

    def test_fenced_examples_never_contain_tokens(self) -> None:
        for block in fenced_blocks(AGENTS):
            self.assertNotRegex(block, r"(ghp_|github_pat_|xox[bp]-)[A-Za-z0-9]+")


class WriteGateTests(unittest.TestCase):
    def test_the_write_gate_names_github_and_the_approval_it_waits_for(self) -> None:
        gate = section(BODY, "Write gate")
        self.assertIn("**GitHub**", gate)
        self.assertIn("plan-approval checkpoint", gate)
        self.assertIn("never approves, requests changes, or marks the PR ready", gate)

    def test_a_dirty_tree_stops_the_run_and_is_never_stashed(self) -> None:
        self.assertIn("`git status --porcelain` must be empty", BODY)
        self.assertIn("Do **not** stash", BODY)


if __name__ == "__main__":
    unittest.main()
