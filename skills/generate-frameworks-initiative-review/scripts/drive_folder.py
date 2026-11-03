#!/usr/bin/env python3
"""Find, fetch and upload initiative review decks in the Frameworks Drive folder.

  drive_folder.py latest --key TPMO-44 --before 2026-11-03
  drive_folder.py fetch  --key TPMO-44 --before 2026-11-03 --dest DIR
  drive_folder.py check  --key TPMO-44 --date 2026-11-03
  drive_folder.py upload deck.pptx --key TPMO-44 --date 2026-11-03

Decks are named "<KEY> Initiative Review <YYYY-MM-DD>". `latest` and `fetch` pick the newest
deck for the key dated strictly before --before; `check` and `upload` work on one date.
`upload` converts the PPTX to native Google Slides, and re-running it with the same key and
date replaces the file in place and keeps its id, so a shared link keeps working.

rclone does the work because the Drive MCP takes file content inline as base64, which is far
too large to pass through a tool call intact. The folder is addressed by id
(--drive-root-folder-id), and it was not created by rclone, so the remote needs the full drive
scope, not drive.file:
  brew install rclone
  rclone config create gdrive-full drive scope=drive
Use a separate remote (default gdrive-full, override with --remote or FRAMEWORKS_REVIEW_RCLONE_REMOTE)
so a drive.file remote used by other skills keeps working. A drive.file remote lists the folder as
empty without any error, so the script refuses it.

Output is one JSON object on stdout. Exit codes: 2 bad input, 3 rclone not installed,
4 remote not configured, 5 uploaded but not converted to Slides, 1 anything else.
"""

import argparse
import json
import os
import re
import shutil
import subprocess
import sys

FOLDER_ID = "15aDKj11gMozTh4PjZfJjfConwG-7dy7X"
SLIDES_MIME = "application/vnd.google-apps.presentation"
KEY_RE = re.compile(r"^[A-Z][A-Z0-9]+-\d+$")
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
FORMATS = ("--drive-import-formats", "pptx", "--drive-export-formats", "pptx")


def fail(code, msg):
    print(f"drive_folder: {msg}", file=sys.stderr)
    sys.exit(code)


def deck_title(key, date):
    return f"{key} Initiative Review {date}"


def deck_pattern(key):
    return re.compile(r"^" + re.escape(key) + r" Initiative Review (\d{4}-\d{2}-\d{2})\.pptx$")


def newest_before(entries, key, before):
    """The newest deck for `key` dated strictly before `before`, from rclone lsjson entries."""
    pattern = deck_pattern(key)
    decks = []
    for entry in entries:
        m = pattern.match(entry.get("Name", ""))
        if m and m.group(1) < before:
            decks.append((m.group(1), entry))
    if not decks:
        return None
    date, entry = max(decks, key=lambda d: d[0])
    return {"found": True, "name": entry["Name"], "date": date, "id": entry.get("ID")}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("command", choices=["latest", "fetch", "check", "upload"])
    ap.add_argument("pptx", nargs="?")
    ap.add_argument("--key", required=True)
    ap.add_argument("--before")
    ap.add_argument("--date")
    ap.add_argument("--dest")
    ap.add_argument("--folder-id", default=os.environ.get("FRAMEWORKS_REVIEW_FOLDER_ID", FOLDER_ID))
    ap.add_argument(
        "--remote", default=os.environ.get("FRAMEWORKS_REVIEW_RCLONE_REMOTE", "gdrive-full")
    )
    args = ap.parse_args()

    if not KEY_RE.match(args.key):
        fail(2, f"--key must be a Jira key like TPMO-44: {args.key!r}")
    for flag, value in (("--before", args.before), ("--date", args.date)):
        if value is not None and not DATE_RE.match(value):
            fail(2, f"{flag} must be YYYY-MM-DD: {value!r}")
    if args.command in ("latest", "fetch") and not args.before:
        fail(2, f"{args.command} needs --before")
    if args.command in ("check", "upload") and not args.date:
        fail(2, f"{args.command} needs --date")
    if args.command == "fetch" and not args.dest:
        fail(2, "fetch needs --dest")
    if args.command == "upload":
        if not args.pptx:
            fail(2, "upload needs the PPTX path")
        if not os.path.exists(args.pptx):
            fail(2, f"file not found: {args.pptx}")
    if not shutil.which("rclone"):
        fail(
            3,
            "rclone not found. Install and sign in once:\n  brew install rclone\n  rclone config create gdrive-full drive scope=drive",
        )

    def rclone(*cmd):
        return subprocess.run(
            ["rclone", *cmd, "--drive-root-folder-id", args.folder_id],
            capture_output=True,
            text=True,
        )

    setup = f"  rclone config create {args.remote} drive scope=drive"
    remotes = subprocess.run(["rclone", "listremotes"], capture_output=True, text=True)
    if f"{args.remote}:" not in remotes.stdout.split():
        fail(4, f'rclone remote "{args.remote}" is not configured. Sign in once with:\n{setup}')
    shown = subprocess.run(
        ["rclone", "config", "show", args.remote], capture_output=True, text=True
    )
    scope = re.search(r"^scope\s*=\s*(\S+)", shown.stdout, re.M)
    if scope and scope.group(1) == "drive.file":
        fail(
            4,
            f'rclone remote "{args.remote}" has drive.file scope, which cannot see a folder it did not create. Use a remote with full Drive scope:\n{setup}',
        )

    def listing():
        result = rclone("lsjson", "-M", "--files-only", f"{args.remote}:", *FORMATS[2:])
        if result.returncode != 0:
            fail(1, f"could not list the review folder:\n{result.stderr}")
        return json.loads(result.stdout)

    if args.command in ("latest", "fetch"):
        found = newest_before(listing(), args.key, args.before)
        if not found:
            print(json.dumps({"found": False}))
            return
        if args.command == "fetch":
            os.makedirs(args.dest, exist_ok=True)
            target = os.path.join(args.dest, found["name"])
            copy = rclone("copyto", f"{args.remote}:{found['name']}", target, *FORMATS[2:])
            if copy.returncode != 0:
                fail(1, f"download failed:\n{copy.stderr}")
            found["path"] = target
        print(json.dumps(found))
        return

    title = deck_title(args.key, args.date)
    name = f"{title}.pptx"
    if args.command == "check":
        match = [e for e in listing() if e["Name"] == name]
        print(
            json.dumps(
                {
                    "exists": bool(match),
                    "url": f"https://docs.google.com/presentation/d/{match[0]['ID']}/edit"
                    if match
                    else None,
                    "title": title,
                }
            )
        )
        return

    copy = rclone("copyto", args.pptx, f"{args.remote}:{name}", *FORMATS)
    if copy.returncode != 0:
        fail(1, f"upload failed:\n{copy.stderr}")
    matches = [e for e in listing() if e["Name"] == name]
    if not matches:
        fail(5, f'uploaded, but "{name}" is not listed in the review folder')
    if len(matches) > 1:
        fail(
            5,
            f'the review folder holds {len(matches)} files named "{title}"; remove the duplicates in Drive and re-run',
        )
    mime = (matches[0].get("Metadata") or {}).get("content-type")
    if mime != SLIDES_MIME:
        fail(
            5,
            f'"{title}" was uploaded but not converted to Google Slides (content-type: {mime or "unknown"})',
        )
    file_id = matches[0]["ID"]
    print(
        json.dumps(
            {
                "title": title,
                "id": file_id,
                "url": f"https://docs.google.com/presentation/d/{file_id}/edit",
            }
        )
    )


if __name__ == "__main__":
    main()
