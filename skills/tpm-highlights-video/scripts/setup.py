#!/usr/bin/env python3
"""Install the pinned npm packages a HyperFrames composition loads into a work folder.

Standard library only. The packages are installed with `npm install --ignore-scripts`
at exact versions, so npm checks each package's integrity and no package runs an
install script. Nothing is written outside the work folder, and the user's npm config
is never changed. Renovate bumps the pins in `DEPS`.

    python3 setup.py --deps DIR [--npm-registry URL] [--npm PATH] [--dry-run]

Exit codes: 0 success, 2 npm missing or the install failed.
"""

from __future__ import annotations

import argparse
import json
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

REQUIRED_FILES = (
    ("gsap", "dist/gsap.min.js"),
    ("@fontsource/source-sans-3", "files/source-sans-3-latin-400-normal.woff2"),
    ("@fontsource/source-sans-3", "files/source-sans-3-latin-600-normal.woff2"),
    ("@fontsource/source-sans-3", "files/source-sans-3-latin-900-normal.woff2"),
)


class SetupError(Exception):
    """npm is missing, or the install failed or left the wrong versions behind."""


def find_npm(node: str | None = None, *, which=None) -> str | None:
    """The npm that ships beside `node`, else the first npm on PATH."""
    which = shutil.which if which is None else which
    if node:
        beside = Path(node).with_name("npm")
        if beside.is_file():
            return str(beside)
    return which("npm")


def package_json() -> str:
    """The work folder's package.json: private, with every pin as an exact dependency."""
    return json.dumps({"private": True, "dependencies": DEPS}, indent=2) + "\n"


def deps_argv(npm: str, dest: Path, registry: str | None = None) -> list[str]:
    argv = [
        npm,
        "install",
        "--prefix",
        str(dest),
        "--ignore-scripts",
        "--no-audit",
        "--no-fund",
        "--no-package-lock",
    ]
    if registry:
        argv += ["--registry", registry]
    return argv


def installed_version(modules: Path, name: str) -> str | None:
    try:
        data = json.loads((modules / name / "package.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    return data.get("version") if isinstance(data, dict) else None


def mismatched(modules: Path) -> list[str]:
    """`name@pin` for each package that is missing or installed at another version."""
    return [
        f"{name}@{pin}" for name, pin in DEPS.items() if installed_version(modules, name) != pin
    ]


def missing_files(modules: Path) -> list[str]:
    """`package/path` for each file the assembler copies that is not on disk."""
    return [f"{name}/{rel}" for name, rel in REQUIRED_FILES if not (modules / name / rel).is_file()]


def incomplete(modules: Path) -> list[str]:
    """Everything wrong with `modules`: wrong or missing pins, then missing files."""
    return mismatched(modules) + missing_files(modules)


def install_deps(
    dest: Path,
    *,
    npm: str,
    registry: str | None = None,
    runner=None,
    verbose: bool = False,
) -> Path:
    """Install every pin into `dest/node_modules` and return that folder.

    A folder that already holds every pin and every required file is reused without
    calling npm; a partial tree is reinstalled.
    """
    runner = subprocess.run if runner is None else runner
    dest = Path(dest)
    dest.mkdir(parents=True, exist_ok=True)
    # npm reads the nearest package.json, so this one also keeps a parent repo's
    # devEngines or workspace settings out of the install.
    (dest / "package.json").write_text(package_json(), encoding="utf-8")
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
        )
    except OSError as exc:
        raise SetupError(f"could not start npm: {exc}\n  Command: {shlex.join(argv)}") from exc
    if proc.returncode != 0:
        tail = "\n".join(
            ((proc.stderr or "") + "\n" + (proc.stdout or "")).strip().splitlines()[-12:]
        )
        raise SetupError(
            f"npm install exited {proc.returncode}.\n  Command: {shlex.join(argv)}\n\n{tail}"
        )
    wrong = incomplete(modules)
    if wrong:
        raise SetupError(
            f"npm install finished but these are missing or at another version: {', '.join(wrong)}"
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
        print(shlex.join(deps_argv(npm, dest, args.npm_registry)))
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
