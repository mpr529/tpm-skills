#!/usr/bin/env python3
"""Install the pinned npm packages a HyperFrames composition loads into a work folder.

Standard library only. Each package is an exact version in `DEPS` with a sha512
tarball integrity in `INTEGRITY`. The script writes both into a lockfile in the work
folder and runs `npm ci --ignore-scripts`, so npm refuses a tarball whose hash differs
from the pin and no package runs an install script. A work folder is reused only when
npm's own record of the installed packages (`node_modules/.package-lock.json`) shows
the pinned integrity and the files the assembler copies exist. Nothing is written
outside the work folder, and the user's npm config is never changed. Renovate bumps
the versions in `DEPS`; `pnpm run bump:setup-deps-skills` refreshes `INTEGRITY`.

    python3 setup.py --deps DIR [--npm-registry URL] [--npm PATH] [--dry-run]

Exit codes: 0 success, 2 npm missing, the install failed or timed out, the integrity
check failed, or the work folder holds a package.json this script did not write.
"""

from __future__ import annotations

import argparse
import json
import re
import shlex
import shutil
import subprocess
import sys
from pathlib import Path

EXIT_OK = 0
EXIT_SETUP = 2

DEPS = {
    "gsap": "3.15.1",
    "@fontsource/source-sans-3": "5.3.1",
}

INTEGRITY = {
    "gsap": "sha512-63yjWRFWj3QRP1UOuD8kcidCcy3nxb1mMRpwHr/xJRvPfm9GtWOXFAYUiL0ro1fgPq2nY53LR+98pAgy9BumBg==",
    "@fontsource/source-sans-3": "sha512-O3YxvbotUOgYI2Zx0bBcEMNjnwitRf9P2+9pd54sMoux1NHrdXnMwZusw2P78lFhEzOPN4glOEQmX0ASaS68uA==",
}

NPM_TIMEOUT_SECONDS = 300
ERROR_TAIL_LINES = 12
LOCKFILE_VERSION = 3
USERINFO = re.compile(r"(://)[^/\s]*@")
EXACT_VERSION = re.compile(r"^\d+\.\d+\.\d+$")

REQUIRED_FILES = (
    ("gsap", "dist/gsap.min.js"),
    ("@fontsource/source-sans-3", "files/source-sans-3-latin-400-normal.woff2"),
    ("@fontsource/source-sans-3", "files/source-sans-3-latin-600-normal.woff2"),
    ("@fontsource/source-sans-3", "files/source-sans-3-latin-900-normal.woff2"),
)


def redact_urls(text: str) -> str:
    """`text` with the user and token part of every URL masked as `***`, ahead of the host."""
    return USERINFO.sub(r"\1***@", text)


def display_command(argv: list[str]) -> str:
    """`argv` joined for a message, a log, or --dry-run, with no registry token in it.

    Only this text is masked; the argv handed to npm keeps the real URL.
    """
    return shlex.join(redact_urls(arg) for arg in argv)


class SetupError(Exception):
    """npm is missing, timed out or failed, or left the wrong packages behind."""


def find_npm(node: str | None = None, *, which=None) -> str | None:
    """The npm that ships beside `node`, else the first npm on PATH.

    Beside `node.exe` on Windows the extensionless `npm` is a shell script that
    CreateProcess cannot run, so `npm.cmd` is tried first there.
    """
    which = shutil.which if which is None else which
    if node:
        names = ("npm.cmd", "npm") if Path(node).suffix.lower() == ".exe" else ("npm", "npm.cmd")
        for name in names:
            beside = Path(node).with_name(name)
            if beside.is_file():
                return str(beside)
    return which("npm")


def package_json() -> str:
    """The work folder's package.json: private, with every pin as an exact dependency."""
    return json.dumps({"private": True, "dependencies": DEPS}, indent=2) + "\n"


def lockfile_json() -> str:
    """The work folder's package-lock.json: every pin with its sha512 integrity.

    There is no `resolved` URL, so npm fetches from whichever registry is configured
    (or `--npm-registry`) and still rejects any tarball whose hash differs.
    """
    packages = {"": {"dependencies": DEPS}}
    for name, version in DEPS.items():
        packages[f"node_modules/{name}"] = {"version": version, "integrity": INTEGRITY[name]}
    return (
        json.dumps(
            {"lockfileVersion": LOCKFILE_VERSION, "requires": True, "packages": packages}, indent=2
        )
        + "\n"
    )


def deps_argv(npm: str, dest: Path, registry: str | None = None) -> list[str]:
    argv = [
        npm,
        "ci",
        "--prefix",
        str(dest),
        "--ignore-scripts",
        "--no-audit",
        "--no-fund",
        "--prefer-offline",
    ]
    if registry:
        argv += ["--registry", registry]
        for scope in sorted({name.split("/")[0] for name in DEPS if name.startswith("@")}):
            argv.append(f"--{scope}:registry={registry}")
    return argv


def installed_version(modules: Path, name: str) -> str | None:
    try:
        data = json.loads((modules / name / "package.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    return data.get("version") if isinstance(data, dict) else None


def installed_integrity(modules: Path, name: str) -> str | None:
    """The integrity npm recorded for `name` in `node_modules/.package-lock.json`."""
    try:
        data = json.loads((modules / ".package-lock.json").read_text(encoding="utf-8"))
        entry = data["packages"][f"node_modules/{name}"]
    except (OSError, ValueError, KeyError, TypeError):
        return None
    return entry.get("integrity") if isinstance(entry, dict) else None


def mismatched(modules: Path) -> list[str]:
    """`name@pin` for each package that is missing or installed at another version."""
    return [
        f"{name}@{pin}" for name, pin in DEPS.items() if installed_version(modules, name) != pin
    ]


def unverified(modules: Path) -> list[str]:
    """`name integrity` for each package whose recorded integrity is not the pinned one."""
    return [
        f"{name} integrity"
        for name, digest in INTEGRITY.items()
        if installed_integrity(modules, name) != digest
    ]


def missing_files(modules: Path) -> list[str]:
    """`package/path` for each file the assembler copies that is not on disk."""
    return [f"{name}/{rel}" for name, rel in REQUIRED_FILES if not (modules / name / rel).is_file()]


def incomplete(modules: Path) -> list[str]:
    """Everything wrong with `modules`: wrong pins, unverified integrity, missing files."""
    return mismatched(modules) + unverified(modules) + missing_files(modules)


def check_package_json(dest: Path) -> None:
    """Refuse a work folder whose package.json is not one this script writes."""
    path = dest / "package.json"
    if not path.exists():
        return
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        data = None
    deps = data.get("dependencies") if isinstance(data, dict) else None
    ours = (
        isinstance(data, dict)
        and set(data) == {"private", "dependencies"}
        and data["private"] is True
        and isinstance(deps, dict)
        and all(isinstance(v, str) and EXACT_VERSION.match(v) for v in deps.values())
    )
    if not ours:
        raise SetupError(
            f"{path} already exists and was not written by setup.py; "
            "refusing to overwrite it. Pick an empty folder or remove that file."
        )


def install_deps(
    dest: Path,
    *,
    npm: str,
    registry: str | None = None,
    runner=None,
    verbose: bool = False,
    timeout: float = NPM_TIMEOUT_SECONDS,
) -> Path:
    """Install every pin into `dest/node_modules` and return that folder.

    A folder that already holds every pin at its pinned integrity and every required
    file is reused without calling npm; a partial tree is reinstalled.
    """
    runner = subprocess.run if runner is None else runner
    # npm ci treats a --prefix reached through a symlink (every macOS temp dir, and
    # some home folders) as a link to a package and fails with "Missing: deps@ from
    # lock file", so npm only ever sees the real path.
    dest = Path(dest).resolve()
    dest.mkdir(parents=True, exist_ok=True)
    check_package_json(dest)
    # npm reads the nearest package.json, so this one also keeps a parent repo's
    # devEngines or workspace settings out of the install.
    (dest / "package.json").write_text(package_json(), encoding="utf-8")
    (dest / "package-lock.json").write_text(lockfile_json(), encoding="utf-8")
    modules = dest / "node_modules"
    if not incomplete(modules):
        return modules

    argv = deps_argv(npm, dest, registry)
    try:
        proc = runner(
            argv,
            cwd=str(dest),
            stdout=None if verbose else subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            check=False,
            timeout=timeout,
        )
    except subprocess.TimeoutExpired as exc:
        raise SetupError(
            f"npm timed out after {timeout:g}s.\n  Command: {display_command(argv)}\n"
            "  Check the network and the npm registry login, then run it again."
        ) from exc
    except OSError as exc:
        raise SetupError(
            f"could not start npm: {redact_urls(str(exc))}\n  Command: {display_command(argv)}"
        ) from exc
    if proc.returncode != 0:
        output = ((proc.stderr or "") + "\n" + (proc.stdout or "")).strip()
        tail = redact_urls("\n".join(output.splitlines()[-ERROR_TAIL_LINES:]))
        raise SetupError(
            f"npm exited {proc.returncode}.\n  Command: {display_command(argv)}\n\n{tail}"
        )
    wrong = incomplete(modules)
    if wrong:
        raise SetupError(
            "npm finished but these are missing, at another version, or do not match the "
            f"pinned integrity: {', '.join(wrong)}"
        )
    return modules


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument(
        "--deps", metavar="DIR", required=True, help="install the pinned packages into DIR"
    )
    parser.add_argument("--npm-registry", metavar="URL", help="npm registry for this install only")
    parser.add_argument("--npm", metavar="PATH", help="override the npm binary")
    parser.add_argument(
        "--dry-run", action="store_true", help="print the npm command, install nothing"
    )
    return parser


def main(argv=None) -> int:
    args = build_parser().parse_args(argv)
    dest = Path(args.deps).expanduser().resolve()
    npm = args.npm or find_npm(shutil.which("node"))
    if not npm:
        print("setup.py: npm is missing (it ships with Node.js)", file=sys.stderr)
        return EXIT_SETUP
    if args.dry_run:
        print(display_command(deps_argv(npm, dest, args.npm_registry)))
        return EXIT_OK
    try:
        modules = install_deps(dest, npm=npm, registry=args.npm_registry)
    except SetupError as exc:
        print(f"setup.py: {exc}", file=sys.stderr)
        return EXIT_SETUP
    pins = ", ".join(f"{name}@{pin}" for name, pin in DEPS.items())
    print(f"setup.py: {pins} in {modules}")
    return EXIT_OK


if __name__ == "__main__":
    sys.exit(main())
