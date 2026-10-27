import os
import subprocess
import sys
import tempfile
import unittest

SCRIPT = os.path.join(os.path.dirname(__file__), "..", "scripts", "upload_to_drive.py")


def run(args, path=None):
    env = dict(os.environ)
    if path is not None:
        env["PATH"] = path
    return subprocess.run([sys.executable, SCRIPT, *args], capture_output=True, text=True, env=env)


class UploadToDriveTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.pptx = os.path.join(self.tmp.name, "slide.pptx")
        open(self.pptx, "wb").close()

    def test_title_with_slash_is_rejected(self):
        result = run([self.pptx, "--title", "CUBE 10/28"])
        self.assertEqual(result.returncode, 2)
        self.assertIn("--title", result.stderr)

    def test_parent_folder_is_rejected(self):
        result = run([self.pptx, "--title", "CUBE", "--folder", "../Shared"])
        self.assertEqual(result.returncode, 2)

    def test_missing_file(self):
        result = run([os.path.join(self.tmp.name, "nope.pptx"), "--title", "CUBE"])
        self.assertEqual(result.returncode, 2)

    def test_missing_rclone_explains_setup(self):
        result = run([self.pptx, "--title", "CUBE"], path=self.tmp.name)
        self.assertEqual(result.returncode, 3)
        self.assertIn("rclone config create gdrive drive scope=drive.file", result.stderr)


if __name__ == "__main__":
    unittest.main()
