#!/usr/bin/env python3
"""Upload the slide to Google Drive as a native Google Slides file and print its URL.

  upload_to_drive.py sprint-review.pptx --title "CUBE Sprint Review — Oct 28, 2026" [--folder "Sprint Reviews"] [--remote gdrive]
  upload_to_drive.py --check --title "CUBE Sprint Review — Oct 28, 2026"

--check uploads nothing: it lists the folder and prints "exists: yes" with the file's
URL when a file with that title is already there, else "exists: no". Run it before
asking for approval so the prompt can say the upload will replace that file.

rclone does the upload because the Drive MCP takes file content inline as base64,
which is far too large to pass through a tool call intact. --drive-import-formats pptx
makes Drive convert on upload, and --drive-export-formats pptx makes rclone list a Slides
file as "<title>.pptx" whatever the remote's own export settings. Re-running with the same title replaces the file in
place and keeps its id, so a link already shared keeps working.

Exit codes: 2 bad input, 3 rclone not installed, 4 remote not configured,
5 uploaded but not converted to Slides, 1 anything else.
"""

import argparse
import json
import os
import shutil
import subprocess
import sys

SLIDES_MIME = "application/vnd.google-apps.presentation"


def fail(code, msg):
    print(f"upload_to_drive: {msg}", file=sys.stderr)
    sys.exit(code)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("pptx", nargs="?")
    ap.add_argument("--title", required=True)
    ap.add_argument("--folder", default="Sprint Reviews")
    ap.add_argument("--remote", default="gdrive")
    ap.add_argument(
        "--check", action="store_true", help="report whether the title exists; upload nothing"
    )
    args = ap.parse_args()

    setup = f"  brew install rclone\n  rclone config create {args.remote} drive scope=drive.file"
    title = args.title.strip()
    if not title or "/" in title:
        fail(2, f"--title must be non-empty and contain no '/': {title!r}")
    if ".." in args.folder.split("/"):
        fail(2, f"--folder must not contain '..': {args.folder}")
    if not args.check and not args.pptx:
        fail(2, "a PPTX path is required unless --check is given")
    if not args.check and not os.path.exists(args.pptx):
        fail(2, f"file not found: {args.pptx}")
    if not shutil.which("rclone"):
        fail(3, f"rclone not found. Install and sign in once:\n{setup}")

    def rclone(*cmd):
        return subprocess.run(["rclone", *cmd], capture_output=True, text=True)

    remotes = rclone("listremotes")
    if f"{args.remote}:" not in remotes.stdout.split():
        fail(4, f'rclone remote "{args.remote}" is not configured. Sign in once with:\n{setup}')

    # The .pptx suffix tells rclone which import format applies; Drive drops it on conversion.
    # Pinning the export format keeps the converted file listed under the same name, so the
    # upload replaces it and the check below finds it.
    dest_name = f"{title}.pptx"
    formats = ("--drive-import-formats", "pptx", "--drive-export-formats", "pptx")

    if args.check:
        listing = rclone("lsjson", "--files-only", f"{args.remote}:{args.folder}", *formats[2:])
        # rclone exits 3 when the folder does not exist yet, so nothing can be replaced.
        if listing.returncode == 3:
            print("exists: no")
            return
        if listing.returncode != 0:
            fail(1, f'could not list "{args.folder}":\n{listing.stderr}')
        matches = [e for e in json.loads(listing.stdout) if e["Name"] == dest_name]
        if not matches:
            print("exists: no")
            return
        print("exists: yes")
        print(f"slides_url: https://docs.google.com/presentation/d/{matches[0]['ID']}/edit")
        print(f"slides_path: {args.folder}/{title}")
        return

    copy = rclone("copyto", args.pptx, f"{args.remote}:{args.folder}/{dest_name}", *formats)
    if copy.returncode != 0:
        fail(1, f"upload failed:\n{copy.stderr}")
    if copy.stderr.strip():
        sys.stderr.write(copy.stderr)

    listing = rclone("lsjson", "-M", "--files-only", f"{args.remote}:{args.folder}", *formats[2:])
    if listing.returncode != 0:
        fail(1, f'could not list "{args.folder}" after upload:\n{listing.stderr}')
    matches = [e for e in json.loads(listing.stdout) if e["Name"] == dest_name]
    if not matches:
        fail(5, f'uploaded, but "{dest_name}" is not listed in "{args.folder}"')
    if len(matches) > 1:
        fail(
            5,
            f'"{args.folder}" holds {len(matches)} files named "{title}"; remove the duplicates in Drive and re-run',
        )
    mime = (matches[0].get("Metadata") or {}).get("content-type")
    if mime != SLIDES_MIME:
        fail(
            5,
            f'"{title}" was uploaded but not converted to Google Slides (content-type: {mime or "unknown"})',
        )

    file_id = matches[0]["ID"]
    print(f"slides_id: {file_id}")
    print(f"slides_url: https://docs.google.com/presentation/d/{file_id}/edit")
    print(f"slides_path: {args.folder}/{title}")


if __name__ == "__main__":
    main()
