"""tpm-release-announcements contract: the Slack templates, the examples that follow them, and
the draft-only rule."""

from __future__ import annotations

import re
import unittest

import skill_smoke
from skill_smoke import fenced_blocks, section

SKILL = skill_smoke.Skill(__file__)
TEMPLATES = SKILL.read("references/templates.md")
EXAMPLES = SKILL.read("references/examples.md")
COMING_SOON, RELEASE, HOW_TO_FIND = fenced_blocks(TEMPLATES)[:3]
FIELD = re.compile(
    r"^(Release Timing|Status|Overview|How to find it|Availability|Resources|"
    r"Questions & Feedback\?)"
)
RESOURCE = re.compile(r"^(📄|🎥|ℹ️)\s+([^:]+):")


def fields(message: str) -> list[str]:
    return [m.group(1) for line in message.split("\n") if (m := FIELD.match(line))]


def resources(message: str) -> list[tuple[str, str]]:
    return [m.groups() for line in message.split("\n") if (m := RESOURCE.match(line))]


def example(heading: str) -> str:
    return fenced_blocks(section(EXAMPLES, heading))[0]


class PackageSmoke(skill_smoke.PackageSmoke):
    skill = SKILL


class TemplateTests(unittest.TestCase):
    def test_headers_keep_their_emoji(self) -> None:
        self.assertTrue(COMING_SOON.startswith("Coming Soon 🗓️\n"))
        self.assertTrue(RELEASE.startswith("Release Announcement 🎉\n"))

    def test_field_order_is_fixed_for_each_message_type(self) -> None:
        self.assertEqual(
            fields(COMING_SOON),
            ["Release Timing", "Overview", "Availability", "Resources", "Questions & Feedback?"],
        )
        self.assertEqual(
            fields(RELEASE),
            ["Status", "Overview", "Availability", "Resources", "Questions & Feedback?"],
        )

    def test_support_article_is_release_only(self) -> None:
        self.assertEqual(
            [name for _, name in resources(RELEASE)],
            ["Product Documentation", "Video Demo", "Support Article"],
        )
        self.assertEqual(
            [name for _, name in resources(COMING_SOON)], ["Product Documentation", "Video Demo"]
        )

    def test_every_template_value_is_a_placeholder_the_skill_can_leave_open(self) -> None:
        for message in (COMING_SOON, RELEASE):
            self.assertIn("[Feature Name]", message)
            self.assertIn("[#channel]", message)
            self.assertEqual(message.count("[Link]"), len(resources(message)))

    def test_optional_how_to_find_it_line_is_ui_only(self) -> None:
        self.assertTrue(HOW_TO_FIND.startswith("How to find it:"))
        self.assertIn("Omit it when the feature has no UI path", TEMPLATES)

    def test_the_five_product_updates_channels_are_listed(self) -> None:
        channels = re.findall(
            r"`(#[a-z-]+-product-updates)`", section(TEMPLATES, "Posting channels")
        )
        self.assertEqual(len(set(channels)), 5)


class ExampleTests(unittest.TestCase):
    def test_examples_follow_their_template(self) -> None:
        for heading, template in (
            ("Release Announcement", RELEASE),
            ("Coming Soon", COMING_SOON),
        ):
            sample = example(heading)
            self.assertEqual(sample.split("\n")[0], template.split("\n")[0], heading)
            expected = fields(template)
            actual = [f for f in fields(sample) if f != "How to find it"]
            self.assertEqual(actual, expected, heading)
            self.assertEqual(resources(sample), resources(template), heading)

    def test_how_to_find_it_sits_right_after_overview(self) -> None:
        sample = example("Release Announcement")
        order = fields(sample)
        self.assertEqual(order[order.index("Overview") + 1], "How to find it")

    def test_release_example_status_is_one_of_the_allowed_values(self) -> None:
        status = re.search(r"(?m)^Status: (.+)$", example("Release Announcement")).group(1)
        self.assertRegex(status, r"^(Available Now|Rolling Out .+)$")

    def test_coming_soon_example_gives_a_timeframe_not_a_date(self) -> None:
        timing = re.search(r"(?m)^Release Timing: (.+)$", example("Coming Soon")).group(1)
        self.assertIn("approximately", timing)
        self.assertNotRegex(timing, r"\d{4}-\d{2}-\d{2}")

    def test_overview_is_at_most_two_sentences(self) -> None:
        for heading in ("Release Announcement", "Coming Soon"):
            overview = re.search(r"(?m)^Overview: (.+)$", example(heading)).group(1)
            self.assertLessEqual(len(re.findall(r"[.!?](?:\s|$)", overview)), 2, heading)

    def test_unknown_links_and_channel_stay_placeholders(self) -> None:
        for heading in ("Release Announcement", "Coming Soon"):
            sample = example(heading)
            self.assertIn("[Link]", sample)
            self.assertIn("[#channel]", sample)
            self.assertNotRegex(sample, r"https?://")


class DraftOnlyTests(unittest.TestCase):
    def test_skill_never_posts(self) -> None:
        body = SKILL.read()
        self.assertIn("This skill is draft-only. Never post to Slack", body)
        self.assertNotRegex(body, r"(?i)\b(post_message|chat\.postMessage|slack_send)\b")

    def test_lead_time_rule_uses_the_same_threshold_everywhere(self) -> None:
        body = SKILL.read()
        self.assertEqual(set(re.findall(r"(\d+) days", body)), {"21"})

    def test_both_channels_are_asked_never_assumed(self) -> None:
        body = SKILL.read()
        self.assertIn("always ask the user which channel to use", body.replace("\n", " "))
        self.assertRegex(body, r"Always\s+ask")


if __name__ == "__main__":
    unittest.main()
