import contextlib
import copy
import io
import json
import os
import sys
import tempfile
import unittest
import zipfile
from unittest import mock

HERE = os.path.dirname(__file__)
sys.path.insert(0, os.path.join(HERE, "..", "scripts"))

try:
    import pptx  # noqa: F401
except ImportError:
    pptx = None

EXAMPLE = os.path.join(HERE, "..", "references", "example_slide.json")


@unittest.skipIf(pptx is None, "python-pptx not installed")
class BuildSlideTest(unittest.TestCase):
    def setUp(self):
        import build_slide

        self.build_slide = build_slide
        with open(EXAMPLE) as fh:
            self.data = json.load(fh)
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.out = os.path.join(self.tmp.name, "slide.pptx")

    def texts(self):
        from pptx import Presentation

        prs = Presentation(self.out)
        self.assertEqual(len(prs.slides), 1)
        return [
            s.text_frame.text
            for s in prs.slides[0].shapes
            if s.has_text_frame and s.text_frame.text
        ]

    def test_example_builds_one_slide_with_every_goal(self):
        self.build_slide.build(self.data, self.out)
        texts = "\n".join(self.texts())
        for goal in self.data["goals"]:
            self.assertIn(f"Sprint Goal: {goal['goal']}", texts)
            self.assertIn(f"Result: {goal['result']}", texts)
        self.assertIn("Builder Data Hub", texts)
        self.assertIn("NOT MET", texts)

    def test_l2_chips_only_when_anchor_is_not_an_l2(self):
        self.build_slide.build(self.data, self.out)
        self.assertNotIn("TPMO-1401  ·  Builder Data Hub", self.texts())
        data = copy.deepcopy(self.data)
        data["anchor"]["level"] = "L1"
        data["goals"][0]["l2"] = None
        self.build_slide.build(data, self.out)
        texts = self.texts()
        self.assertIn("TPMO-1401  ·  Builder Data Hub", texts)
        self.assertIn("Not linked to an L2", texts)

    def test_rejects_bad_goal_count_and_status(self):
        data = copy.deepcopy(self.data)
        data["goals"] = []
        with self.assertRaises(SystemExit):
            self.build_slide.build(data, self.out)
        data = copy.deepcopy(self.data)
        data["goals"][0]["status"] = "green"
        with self.assertRaises(SystemExit):
            self.build_slide.build(data, self.out)

    def assertBuildFails(self, data, message):
        with self.assertRaises(SystemExit) as ctx:
            self.build_slide.build(data, self.out)
        self.assertIn(message, str(ctx.exception.code))

    def test_missing_required_fields_fail_clearly(self):
        for path, name in (
            (("team",), "team"),
            (("sprint", "name"), "sprint.name"),
            (("anchor", "title"), "anchor.title"),
            (("goals", 0, "result"), "goals[1].result"),
        ):
            data = copy.deepcopy(self.data)
            target = data
            for part in path[:-1]:
                target = target[part]
            del target[path[-1]]
            self.assertBuildFails(data, f"{name} is required")

    def test_rejects_unknown_anchor_level(self):
        data = copy.deepcopy(self.data)
        data["anchor"]["level"] = "L3"
        self.assertBuildFails(data, "anchor.level")

    def test_rejects_result_over_110_characters(self):
        data = copy.deepcopy(self.data)
        data["goals"][0]["result"] = "x " * 56
        self.assertBuildFails(data, "keep it to 110")

    def test_rejects_text_that_cannot_fit_its_card(self):
        data = copy.deepcopy(self.data)
        data["goals"] = [dict(data["goals"][0]) for _ in range(4)]
        data["goals"][2]["goal"] = "A very long sprint goal. " * 20
        self.assertBuildFails(data, "goal 3's goal does not fit")

    def test_theme_link_colour_is_white(self):
        self.build_slide.build(self.data, self.out)
        with zipfile.ZipFile(self.out) as z:
            theme = z.read("ppt/theme/theme1.xml").decode()
        for tag in ("hlink", "folHlink"):
            self.assertRegex(theme, rf'<a:{tag}><a:srgbClr val="FFFFFF"/></a:{tag}>')

    def test_l2_chip_is_not_a_link(self):
        from pptx import Presentation

        data = copy.deepcopy(self.data)
        data["anchor"]["level"] = "L1"
        self.build_slide.build(data, self.out)
        shapes = Presentation(self.out).slides[0].shapes
        chip = next(
            s for s in shapes if s.has_text_frame and s.text_frame.text.startswith("TPMO-1401")
        )
        self.assertIsNone(chip.text_frame.paragraphs[0].runs[0].hyperlink.address)

    def test_missing_logo_warns(self):
        err = io.StringIO()
        with (
            mock.patch.object(self.build_slide, "LOGO", os.path.join(self.tmp.name, "none.png")),
            contextlib.redirect_stderr(err),
        ):
            self.build_slide.build(self.data, self.out)
        self.assertIn("logo not found", err.getvalue())

    def test_fit_pt_shrinks_long_text(self):
        fit = self.build_slide.fit_pt
        self.assertEqual(fit("Short goal", 3.0, 1.5, 16, 10), 16)
        self.assertLess(fit("word " * 80, 3.0, 1.0, 16, 10), 16)


if __name__ == "__main__":
    unittest.main()
