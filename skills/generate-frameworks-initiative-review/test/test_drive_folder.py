import json
import os
import stat
import subprocess
import sys
import tempfile
import unittest

SCRIPT = os.path.join(os.path.dirname(__file__), "..", "scripts", "drive_folder.py")
FOLDER = "15aDKj11gMozTh4PjZfJjfConwG-7dy7X"

# Stands in for rclone: records each call and serves the review folder from drive.json.
FAKE_RCLONE = """#!{python}
import json, os, shutil, sys
here = os.path.dirname(os.path.abspath(__file__))
with open(os.path.join(here, "calls.log"), "a") as fh:
    fh.write(json.dumps(sys.argv[1:]) + "\\n")
drive = os.path.join(here, "drive.json")
files = json.load(open(drive)) if os.path.exists(drive) else []
cmd = sys.argv[1]
if cmd == "listremotes":
    print("" if os.environ.get("FAKE_NO_REMOTE") else "gdrive-full:")
elif cmd == "config":
    print("[gdrive-full]\\ntype = drive\\nscope = " + os.environ.get("FAKE_SCOPE", "drive"))
elif cmd == "lsjson":
    print(json.dumps(files))
elif cmd == "copyto":
    src, dst = sys.argv[2], sys.argv[3]
    if src.startswith("gdrive-full:"):
        open(dst, "w").write("downloaded " + src)
    else:
        name = dst.split(":", 1)[1]
        files = [f for f in files if f["Name"] != name]
        files.append({{"Name": name, "ID": "id-" + str(len(files) + 1),
                      "Metadata": {{"content-type": os.environ.get("FAKE_MIME", "{mime}")}}}})
        json.dump(files, open(drive, "w"))
"""
SLIDES = "application/vnd.google-apps.presentation"


def deck(name, id_="x"):
    # rclone lists a converted Slides file as "<title>.pptx" because of --drive-export-formats pptx.
    return {"Name": f"{name}.pptx", "ID": id_, "Metadata": {"content-type": SLIDES}}


class DriveFolderTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.bin = os.path.join(self.tmp.name, "bin")
        os.makedirs(self.bin)
        rclone = os.path.join(self.bin, "rclone")
        with open(rclone, "w") as fh:
            fh.write(FAKE_RCLONE.format(python=sys.executable, mime=SLIDES))
        os.chmod(rclone, os.stat(rclone).st_mode | stat.S_IEXEC)
        self.pptx = os.path.join(self.tmp.name, "deck.pptx")
        open(self.pptx, "wb").close()

    def seed(self, files):
        with open(os.path.join(self.bin, "drive.json"), "w") as fh:
            json.dump(files, fh)

    def calls(self):
        with open(os.path.join(self.bin, "calls.log")) as fh:
            return [json.loads(line) for line in fh]

    def run_script(self, args, env=None, path=None):
        environ = dict(os.environ)
        environ["PATH"] = path if path is not None else self.bin + os.pathsep + environ["PATH"]
        environ.update(env or {})
        return subprocess.run(
            [sys.executable, "-I", SCRIPT, *args], capture_output=True, text=True, env=environ
        )

    def test_latest_picks_the_newest_deck_before_the_date_for_that_key(self):
        self.seed(
            [
                deck("TPMO-44 Initiative Review 2026-10-06", "a"),
                deck("TPMO-44 Initiative Review 2026-10-20", "b"),
                deck("TPMO-44 Initiative Review 2026-11-03", "same-day"),
                deck("TPMO-1422 Initiative Review 2026-10-27", "other-key"),
                deck("TPMO-44 notes 2026-10-25", "not-a-review"),
            ]
        )
        result = self.run_script(["latest", "--key", "TPMO-44", "--before", "2026-11-03"])
        self.assertEqual(result.returncode, 0, result.stderr)
        found = json.loads(result.stdout)
        self.assertEqual((found["found"], found["date"], found["id"]), (True, "2026-10-20", "b"))

    def test_latest_reports_when_there_is_no_earlier_deck(self):
        self.seed([deck("TPMO-44 Initiative Review 2026-11-03")])
        result = self.run_script(["latest", "--key", "TPMO-44", "--before", "2026-11-03"])
        self.assertEqual(json.loads(result.stdout), {"found": False})

    def test_every_call_targets_the_folder_by_id(self):
        self.seed([])
        self.run_script(["latest", "--key", "TPMO-44", "--before", "2026-11-03"])
        listing = [c for c in self.calls() if c[0] == "lsjson"][0]
        self.assertIn("--drive-root-folder-id", listing)
        self.assertEqual(listing[listing.index("--drive-root-folder-id") + 1], FOLDER)

    def test_fetch_downloads_the_deck_into_dest(self):
        self.seed([deck("TPMO-44 Initiative Review 2026-10-20", "b")])
        dest = os.path.join(self.tmp.name, "prior")
        result = self.run_script(
            ["fetch", "--key", "TPMO-44", "--before", "2026-11-03", "--dest", dest]
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        path = json.loads(result.stdout)["path"]
        self.assertEqual(path, os.path.join(dest, "TPMO-44 Initiative Review 2026-10-20.pptx"))
        self.assertTrue(os.path.exists(path))

    def test_check_reports_an_existing_deck_and_its_link(self):
        self.seed([deck("TPMO-44 Initiative Review 2026-11-03", "abc")])
        found = json.loads(
            self.run_script(["check", "--key", "TPMO-44", "--date", "2026-11-03"]).stdout
        )
        self.assertTrue(found["exists"])
        self.assertEqual(found["url"], "https://docs.google.com/presentation/d/abc/edit")
        self.assertFalse(
            json.loads(
                self.run_script(["check", "--key", "TPMO-44", "--date", "2026-11-04"]).stdout
            )["exists"]
        )

    def test_upload_converts_to_slides_and_names_the_deck_with_key_and_date(self):
        self.seed([])
        result = self.run_script(["upload", self.pptx, "--key", "TPMO-44", "--date", "2026-11-03"])
        self.assertEqual(result.returncode, 0, result.stderr)
        out = json.loads(result.stdout)
        self.assertEqual(out["title"], "TPMO-44 Initiative Review 2026-11-03")
        self.assertTrue(out["url"].startswith("https://docs.google.com/presentation/d/"))
        copy = [c for c in self.calls() if c[0] == "copyto"][0]
        self.assertEqual(copy[2], "gdrive-full:TPMO-44 Initiative Review 2026-11-03.pptx")
        self.assertIn("--drive-import-formats", copy)

    def test_rerunning_upload_replaces_the_same_file(self):
        self.seed([])
        self.run_script(["upload", self.pptx, "--key", "TPMO-44", "--date", "2026-11-03"])
        again = self.run_script(["upload", self.pptx, "--key", "TPMO-44", "--date", "2026-11-03"])
        self.assertEqual(again.returncode, 0, again.stderr)
        with open(os.path.join(self.bin, "drive.json")) as fh:
            self.assertEqual(len(json.load(fh)), 1)

    def test_upload_that_did_not_convert_exits_5(self):
        self.seed([])
        result = self.run_script(
            ["upload", self.pptx, "--key", "TPMO-44", "--date", "2026-11-03"],
            env={"FAKE_MIME": "application/octet-stream"},
        )
        self.assertEqual(result.returncode, 5)
        self.assertIn("not converted", result.stderr)

    def test_bad_input_exits_2(self):
        for args in (
            ["latest", "--key", "tpmo-44", "--before", "2026-11-03"],
            ["latest", "--key", "TPMO-44", "--before", "11/03/2026"],
            ["latest", "--key", "TPMO-44"],
            ["upload", self.pptx, "--key", "TPMO-44"],
            [
                "upload",
                os.path.join(self.tmp.name, "nope.pptx"),
                "--key",
                "TPMO-44",
                "--date",
                "2026-11-03",
            ],
        ):
            with self.subTest(args=args):
                self.assertEqual(self.run_script(args).returncode, 2)

    def test_missing_rclone_exits_3_and_unconfigured_remote_exits_4(self):
        self.assertEqual(
            self.run_script(
                ["latest", "--key", "TPMO-44", "--before", "2026-11-03"], path=self.tmp.name
            ).returncode,
            3,
        )
        result = self.run_script(
            ["latest", "--key", "TPMO-44", "--before", "2026-11-03"], env={"FAKE_NO_REMOTE": "1"}
        )
        self.assertEqual(result.returncode, 4)
        self.assertIn("scope=drive", result.stderr)

    def test_a_drive_file_scope_remote_is_refused(self):
        result = self.run_script(
            ["latest", "--key", "TPMO-44", "--before", "2026-11-03"],
            env={"FAKE_SCOPE": "drive.file"},
        )
        self.assertEqual(result.returncode, 4)
        self.assertIn("drive.file", result.stderr)
        self.assertFalse([c for c in self.calls() if c[0] == "lsjson"])

    def test_remote_name_can_be_overridden_by_environment(self):
        self.seed([])
        result = self.run_script(
            ["latest", "--key", "TPMO-44", "--before", "2026-11-03"],
            env={"FRAMEWORKS_REVIEW_RCLONE_REMOTE": "other"},
        )
        self.assertEqual(result.returncode, 4)
        self.assertIn('"other"', result.stderr)


if __name__ == "__main__":
    unittest.main()
