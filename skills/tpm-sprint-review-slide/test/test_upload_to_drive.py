import json
import os
import subprocess
import sys
import tempfile
import unittest

SCRIPT = os.path.join(os.path.dirname(__file__), "..", "scripts", "upload_to_drive.py")


# Stands in for rclone: records each call and serves a Drive folder from drive.json.
FAKE_RCLONE = """#!{python}
import json, os, sys
here = os.path.dirname(os.path.abspath(__file__))
with open(os.path.join(here, "calls.log"), "a") as fh:
    fh.write(json.dumps(sys.argv[1:]) + "\\n")
drive = os.path.join(here, "drive.json")
files = json.load(open(drive)) if os.path.exists(drive) else []
cmd = sys.argv[1]
if cmd == "listremotes":
    print("gdrive:")
elif cmd == "copyto":
    name = sys.argv[3].split("/")[-1]
    if not any(f["Name"] == name for f in files):
        files.append({{"Name": name, "ID": "id-" + str(len(files) + 1),
                      "Metadata": {{"content-type": os.environ.get("FAKE_MIME", "{mime}")}}}})
    json.dump(files, open(drive, "w"))
elif cmd == "lsjson":
    if os.environ.get("FAKE_NO_FOLDER"):
        sys.exit(3)
    print(json.dumps(files))
"""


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

    def fake_rclone(self, files=None):
        bin_dir = os.path.join(self.tmp.name, "bin")
        os.mkdir(bin_dir)
        script = os.path.join(bin_dir, "rclone")
        with open(script, "w") as fh:
            fh.write(
                FAKE_RCLONE.format(
                    python=sys.executable, mime="application/vnd.google-apps.presentation"
                )
            )
        os.chmod(script, 0o755)
        if files is not None:
            with open(os.path.join(bin_dir, "drive.json"), "w") as fh:
                json.dump(files, fh)
        return bin_dir

    def calls(self, bin_dir):
        with open(os.path.join(bin_dir, "calls.log")) as fh:
            return [json.loads(line) for line in fh]

    def test_upload_prints_the_slides_url(self):
        bin_dir = self.fake_rclone()
        result = run([self.pptx, "--title", "CUBE Sprint Review"], path=bin_dir)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("slides_url: https://docs.google.com/presentation/d/id-1/edit", result.stdout)
        copy = next(c for c in self.calls(bin_dir) if c[0] == "copyto")
        self.assertEqual(copy[2], "gdrive:Sprint Reviews/CUBE Sprint Review.pptx")
        self.assertIn("--drive-import-formats", copy)
        for call in self.calls(bin_dir):
            if call[0] in ("copyto", "lsjson"):
                self.assertEqual(call[call.index("--drive-export-formats") + 1], "pptx")

    def test_rerun_sends_the_file_to_the_same_destination(self):
        bin_dir = self.fake_rclone()
        first = run([self.pptx, "--title", "CUBE"], path=bin_dir)
        second = run([self.pptx, "--title", "CUBE"], path=bin_dir)
        self.assertEqual((first.returncode, second.returncode), (0, 0), second.stderr)
        copies = [c for c in self.calls(bin_dir) if c[0] == "copyto"]
        self.assertEqual(len(copies), 2)
        self.assertEqual(copies[0], copies[1])
        self.assertEqual(copies[1][2], "gdrive:Sprint Reviews/CUBE.pptx")
        for flag in ("--ignore-existing", "--immutable", "--no-traverse", "--suffix"):
            self.assertNotIn(flag, copies[1])
        self.assertFalse(
            [c for c in self.calls(bin_dir) if c[0] in ("delete", "deletefile", "purge", "moveto")]
        )

    def test_unconverted_upload_exits_5(self):
        bin_dir = self.fake_rclone()
        result = subprocess.run(
            [sys.executable, SCRIPT, self.pptx, "--title", "CUBE"],
            capture_output=True,
            text=True,
            env={**os.environ, "PATH": bin_dir, "FAKE_MIME": "application/zip"},
        )
        self.assertEqual(result.returncode, 5)
        self.assertIn("not converted", result.stderr)

    def test_duplicate_titles_exit_5(self):
        dup = {
            "Name": "CUBE.pptx",
            "ID": "x",
            "Metadata": {"content-type": "application/vnd.google-apps.presentation"},
        }
        bin_dir = self.fake_rclone(files=[dup, dict(dup, ID="y")])
        result = run([self.pptx, "--title", "CUBE"], path=bin_dir)
        self.assertEqual(result.returncode, 5)
        self.assertIn("duplicates", result.stderr)

    def test_check_reports_an_existing_title_without_uploading(self):
        slides = {
            "Name": "CUBE.pptx",
            "ID": "x",
            "Metadata": {"content-type": "application/vnd.google-apps.presentation"},
        }
        bin_dir = self.fake_rclone(files=[slides])
        result = run(["--check", "--title", "CUBE"], path=bin_dir)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("exists: yes", result.stdout)
        self.assertIn("slides_url: https://docs.google.com/presentation/d/x/edit", result.stdout)
        self.assertNotIn("copyto", [c[0] for c in self.calls(bin_dir)])

    def test_check_reports_a_new_title(self):
        bin_dir = self.fake_rclone(files=[])
        result = run(["--check", "--title", "CUBE"], path=bin_dir)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout.strip(), "exists: no")

    def test_check_treats_a_missing_folder_as_new(self):
        bin_dir = self.fake_rclone()
        result = subprocess.run(
            [sys.executable, SCRIPT, "--check", "--title", "CUBE"],
            capture_output=True,
            text=True,
            env={**os.environ, "PATH": bin_dir, "FAKE_NO_FOLDER": "1"},
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout.strip(), "exists: no")

    def test_upload_without_pptx_is_rejected(self):
        result = run(["--title", "CUBE"])
        self.assertEqual(result.returncode, 2)

    def test_missing_rclone_explains_setup(self):
        result = run([self.pptx, "--title", "CUBE"], path=self.tmp.name)
        self.assertEqual(result.returncode, 3)
        self.assertIn("rclone config create gdrive drive scope=drive.file", result.stderr)


if __name__ == "__main__":
    unittest.main()
