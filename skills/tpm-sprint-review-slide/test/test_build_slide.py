import copy
import json
import os
import sys
import tempfile
import unittest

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
        return [s.text_frame.text for s in prs.slides[0].shapes if s.has_text_frame and s.text_frame.text]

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

    def test_fit_pt_shrinks_long_text(self):
        fit = self.build_slide.fit_pt
        self.assertEqual(fit("Short goal", 3.0, 1.5, 16, 10), 16)
        self.assertLess(fit("word " * 80, 3.0, 1.0, 16, 10), 16)


if __name__ == "__main__":
    unittest.main()
