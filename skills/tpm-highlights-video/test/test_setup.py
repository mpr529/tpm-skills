"""Unit tests for scripts/setup.py. No npm or network: npm is a fake runner."""

from __future__ import annotations

import contextlib
import importlib.util
import io
import json
import subprocess
import tempfile
import unittest
from pathlib import Path

SETUP_PATH = Path(__file__).resolve().parent.parent / "scripts" / "setup.py"
SPEC = importlib.util.spec_from_file_location("setup_under_test", SETUP_PATH)
SETUP = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(SETUP)


def write_package(modules: Path, name: str, version: str) -> None:
    folder = modules / name
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "package.json").write_text(json.dumps({"name": name, "version": version}))


def write_required_files(modules: Path) -> None:
    for name, rel in SETUP.REQUIRED_FILES:
        target = modules / name / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text("x")


def write_complete_tree(modules: Path, versions=None) -> None:
    for name, pin in (versions or SETUP.DEPS).items():
        write_package(modules, name, pin)
    write_required_files(modules)


class FakeNpm:
    """Stands in for `subprocess.run`; on success it writes the pinned packages and their files."""

    def __init__(self, *, returncode=0, stderr="", versions=None):
        self.returncode = returncode
        self.stderr = stderr
        self.versions = versions
        self.calls: list[tuple[list[str], dict]] = []

    def __call__(self, argv, **kwargs):
        self.calls.append((list(argv), kwargs))
        if self.returncode == 0:
            modules = Path(kwargs["cwd"]) / "node_modules"
            write_complete_tree(modules, self.versions)
        return subprocess.CompletedProcess(argv, self.returncode, stdout="", stderr=self.stderr)


class SetupTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.dest = Path(self.tmp.name) / "deps"

    def test_pins_are_exact_versions(self):
        self.assertTrue(SETUP.DEPS)
        for name, pin in SETUP.DEPS.items():
            self.assertRegex(pin, r"^\d+\.\d+\.\d+$", name)

    def test_install_writes_a_private_package_json_and_returns_node_modules(self):
        npm = FakeNpm()
        modules = SETUP.install_deps(self.dest, npm="/x/npm", runner=npm)
        self.assertEqual(modules, self.dest / "node_modules")
        data = json.loads((self.dest / "package.json").read_text())
        self.assertEqual(data, {"private": True, "dependencies": SETUP.DEPS})
        argv, kwargs = npm.calls[0]
        self.assertEqual(argv[:4], ["/x/npm", "install", "--prefix", str(self.dest)])
        self.assertIn("--ignore-scripts", argv)
        self.assertIn("--no-package-lock", argv)
        self.assertNotIn("--registry", argv)
        self.assertEqual(kwargs["cwd"], str(self.dest))

    def test_registry_reaches_npm(self):
        npm = FakeNpm()
        SETUP.install_deps(self.dest, npm="npm", registry="https://mirror.example", runner=npm)
        argv = npm.calls[0][0]
        self.assertEqual(argv[-2:], ["--registry", "https://mirror.example"])

    def test_a_folder_with_every_pin_is_reused_without_npm(self):
        write_complete_tree(self.dest / "node_modules")
        npm = FakeNpm()
        SETUP.install_deps(self.dest, npm="npm", runner=npm)
        self.assertEqual(npm.calls, [])

    def test_required_files_belong_to_pinned_packages(self):
        for name, _ in SETUP.REQUIRED_FILES:
            self.assertIn(name, SETUP.DEPS)

    def test_a_partial_tree_with_matching_versions_is_reinstalled(self):
        modules = self.dest / "node_modules"
        for name, pin in SETUP.DEPS.items():
            write_package(modules, name, pin)
        self.assertEqual(
            SETUP.missing_files(modules), [f"{n}/{r}" for n, r in SETUP.REQUIRED_FILES]
        )
        npm = FakeNpm()
        SETUP.install_deps(self.dest, npm="npm", runner=npm)
        self.assertEqual(len(npm.calls), 1)
        self.assertEqual(SETUP.missing_files(modules), [])

    def test_each_missing_required_file_forces_a_reinstall(self):
        for name, rel in SETUP.REQUIRED_FILES:
            with self.subTest(file=f"{name}/{rel}"):
                modules = self.dest / "node_modules"
                write_complete_tree(modules)
                (modules / name / rel).unlink()
                npm = FakeNpm()
                SETUP.install_deps(self.dest, npm="npm", runner=npm)
                self.assertEqual(len(npm.calls), 1)
                self.assertTrue((modules / name / rel).is_file())

    def test_install_that_leaves_a_required_file_missing_raises(self):
        class NoFiles(FakeNpm):
            def __call__(self, argv, **kwargs):
                proc = super().__call__(argv, **kwargs)
                gsap = Path(kwargs["cwd"]) / "node_modules" / "gsap" / "dist" / "gsap.min.js"
                gsap.unlink()
                return proc

        with self.assertRaises(SETUP.SetupError) as ctx:
            SETUP.install_deps(self.dest, npm="npm", runner=NoFiles())
        self.assertIn("gsap/dist/gsap.min.js", str(ctx.exception))

    def test_a_stale_version_is_reinstalled(self):
        name = next(iter(SETUP.DEPS))
        write_package(self.dest / "node_modules", name, "0.0.1")
        npm = FakeNpm()
        SETUP.install_deps(self.dest, npm="npm", runner=npm)
        self.assertEqual(len(npm.calls), 1)

    def test_npm_failure_raises_with_the_stderr_tail(self):
        npm = FakeNpm(returncode=1, stderr="npm error code E401\nnpm error Incorrect password")
        with self.assertRaises(SETUP.SetupError) as ctx:
            SETUP.install_deps(self.dest, npm="npm", runner=npm)
        self.assertIn("exited 1", str(ctx.exception))
        self.assertIn("E401", str(ctx.exception))

    def test_wrong_version_after_install_raises(self):
        name = next(iter(SETUP.DEPS))
        npm = FakeNpm(versions={**SETUP.DEPS, name: "0.0.1"})
        with self.assertRaises(SETUP.SetupError) as ctx:
            SETUP.install_deps(self.dest, npm="npm", runner=npm)
        self.assertIn(f"{name}@{SETUP.DEPS[name]}", str(ctx.exception))

    def test_npm_that_cannot_start_raises(self):
        def runner(argv, **kwargs):
            raise FileNotFoundError(argv[0])

        with self.assertRaises(SETUP.SetupError):
            SETUP.install_deps(self.dest, npm="/missing/npm", runner=runner)

    def test_find_npm_prefers_the_one_beside_node(self):
        bin_dir = Path(self.tmp.name) / "bin"
        bin_dir.mkdir()
        (bin_dir / "npm").write_text("")
        node = str(bin_dir / "node")
        self.assertEqual(SETUP.find_npm(node, which=lambda _: "/usr/bin/npm"), str(bin_dir / "npm"))
        (bin_dir / "npm").unlink()
        self.assertEqual(SETUP.find_npm(node, which=lambda _: "/usr/bin/npm"), "/usr/bin/npm")
        self.assertIsNone(SETUP.find_npm(node, which=lambda _: None))

    def test_dry_run_prints_the_command_and_installs_nothing(self):
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            code = SETUP.main(["--deps", str(self.dest), "--npm", "/x/npm", "--dry-run"])
        self.assertEqual(code, SETUP.EXIT_OK)
        self.assertIn("/x/npm install --prefix", out.getvalue())
        self.assertFalse(self.dest.exists())


if __name__ == "__main__":
    unittest.main()
