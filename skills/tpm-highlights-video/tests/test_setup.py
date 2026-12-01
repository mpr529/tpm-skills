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
from unittest import mock

SETUP_PATH = Path(__file__).resolve().parent.parent / "scripts" / "setup.py"
SPEC = importlib.util.spec_from_file_location("setup_under_test", SETUP_PATH)
SETUP = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(SETUP)


def write_package(modules: Path, name: str, version: str) -> None:
    folder = modules / name
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "package.json").write_text(json.dumps({"name": name, "version": version}))


def write_hidden_lock(modules: Path, integrity=None) -> None:
    packages = {
        f"node_modules/{name}": {"version": SETUP.DEPS[name], "integrity": digest}
        for name, digest in (integrity or SETUP.INTEGRITY).items()
    }
    modules.mkdir(parents=True, exist_ok=True)
    (modules / ".package-lock.json").write_text(json.dumps({"packages": packages}))


def write_required_files(modules: Path) -> None:
    for name, rel in SETUP.REQUIRED_FILES:
        target = modules / name / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text("x")


def write_complete_tree(modules: Path, versions=None, integrity=None) -> None:
    for name, pin in (versions or SETUP.DEPS).items():
        write_package(modules, name, pin)
    write_required_files(modules)
    write_hidden_lock(modules, integrity)


class FakeNpm:
    """Stands in for `subprocess.run`; on success it writes the pinned packages and their files."""

    def __init__(self, *, returncode=0, stderr="", versions=None, integrity=None):
        self.returncode = returncode
        self.stderr = stderr
        self.versions = versions
        self.integrity = integrity
        self.calls: list[tuple[list[str], dict]] = []

    def __call__(self, argv, **kwargs):
        self.calls.append((list(argv), kwargs))
        if self.returncode == 0:
            modules = Path(kwargs["cwd"]) / "node_modules"
            write_complete_tree(modules, self.versions, self.integrity)
        return subprocess.CompletedProcess(argv, self.returncode, stdout="", stderr=self.stderr)


class SetupTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.dest = Path(self.tmp.name).resolve() / "deps"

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
        self.assertEqual(argv[:4], ["/x/npm", "ci", "--prefix", str(self.dest)])
        self.assertEqual(argv[1], "ci")
        self.assertIn("--ignore-scripts", argv)
        self.assertIn("--prefer-offline", argv)
        self.assertNotIn("--no-package-lock", argv)
        self.assertNotIn("--registry", argv)
        self.assertEqual(kwargs["cwd"], str(self.dest))
        self.assertEqual(kwargs["timeout"], SETUP.NPM_TIMEOUT_SECONDS)

    def test_the_lockfile_pins_every_package_to_its_sha512(self):
        SETUP.install_deps(self.dest, npm="npm", runner=FakeNpm())
        lock = json.loads((self.dest / "package-lock.json").read_text())
        self.assertEqual(lock["lockfileVersion"], 3)
        self.assertEqual(lock["packages"][""], {"dependencies": SETUP.DEPS})
        for name, pin in SETUP.DEPS.items():
            entry = lock["packages"][f"node_modules/{name}"]
            self.assertEqual(entry, {"version": pin, "integrity": SETUP.INTEGRITY[name]})
            self.assertNotIn("resolved", entry)

    def test_every_pin_has_a_sha512_integrity(self):
        self.assertEqual(set(SETUP.INTEGRITY), set(SETUP.DEPS))
        for name, digest in SETUP.INTEGRITY.items():
            self.assertRegex(digest, r"^sha512-[A-Za-z0-9+/]{86}==$", name)

    def test_a_scoped_package_follows_the_registry_override(self):
        argv = SETUP.deps_argv("npm", self.dest, "https://mirror.example")
        self.assertIn("--registry", argv)
        self.assertIn("--@fontsource:registry=https://mirror.example", argv)
        self.assertEqual(argv.count("--registry"), 1)
        self.assertFalse(any(a.startswith("--@") for a in SETUP.deps_argv("npm", self.dest)))

    def test_npm_gets_the_real_path_when_the_folder_is_behind_a_symlink(self):
        real = Path(self.tmp.name).resolve() / "real"
        real.mkdir()
        link = Path(self.tmp.name) / "link"
        link.symlink_to(real, target_is_directory=True)
        npm = FakeNpm()
        modules = SETUP.install_deps(link / "deps", npm="npm", runner=npm)
        argv, kwargs = npm.calls[0]
        self.assertEqual(argv[argv.index("--prefix") + 1], str(real / "deps"))
        self.assertEqual(kwargs["cwd"], str(real / "deps"))
        self.assertEqual(modules, real / "deps" / "node_modules")

    def test_registry_reaches_npm(self):
        npm = FakeNpm()
        SETUP.install_deps(self.dest, npm="npm", registry="https://mirror.example", runner=npm)
        argv = npm.calls[0][0]
        self.assertEqual(argv[argv.index("--registry") + 1], "https://mirror.example")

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

    def test_a_tree_without_npms_integrity_record_is_reinstalled(self):
        modules = self.dest / "node_modules"
        write_complete_tree(modules)
        (modules / ".package-lock.json").unlink()
        npm = FakeNpm()
        SETUP.install_deps(self.dest, npm="npm", runner=npm)
        self.assertEqual(len(npm.calls), 1)

    def test_a_tree_with_another_integrity_is_reinstalled(self):
        name = next(iter(SETUP.DEPS))
        other = {**SETUP.INTEGRITY, name: "sha512-" + "A" * 86 + "=="}
        write_complete_tree(self.dest / "node_modules", integrity=other)
        npm = FakeNpm()
        SETUP.install_deps(self.dest, npm="npm", runner=npm)
        self.assertEqual(len(npm.calls), 1)

    def test_an_install_that_records_another_integrity_raises(self):
        name = next(iter(SETUP.DEPS))
        npm = FakeNpm(integrity={**SETUP.INTEGRITY, name: "sha512-" + "A" * 86 + "=="})
        with self.assertRaises(SETUP.SetupError) as ctx:
            SETUP.install_deps(self.dest, npm="npm", runner=npm)
        self.assertIn(f"{name} integrity", str(ctx.exception))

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

    def test_npm_timeout_is_a_setup_error(self):
        def runner(argv, **kwargs):
            raise subprocess.TimeoutExpired(argv, kwargs["timeout"])

        with self.assertRaises(SETUP.SetupError) as ctx:
            SETUP.install_deps(self.dest, npm="npm", runner=runner, timeout=7)
        self.assertIn("timed out after 7s", str(ctx.exception))
        self.assertIn("npm ci", str(ctx.exception))

    def test_the_timeout_reaches_the_npm_subprocess(self):
        npm = FakeNpm()
        SETUP.install_deps(self.dest, npm="npm", runner=npm, timeout=42)
        self.assertEqual(npm.calls[0][1]["timeout"], 42)

    def test_a_different_package_json_is_never_overwritten(self):
        self.dest.mkdir(parents=True)
        mine = '{"name": "my-app", "dependencies": {"left-pad": "^1.0.0"}}\n'
        for text in (mine, "not json", "[]", '{"private": true, "dependencies": {"x": "^1.0.0"}}'):
            with self.subTest(text=text):
                (self.dest / "package.json").write_text(text)
                npm = FakeNpm()
                with self.assertRaises(SETUP.SetupError) as ctx:
                    SETUP.install_deps(self.dest, npm="npm", runner=npm)
                self.assertIn("refusing to overwrite", str(ctx.exception))
                self.assertEqual((self.dest / "package.json").read_text(), text)
                self.assertEqual(npm.calls, [])
                self.assertFalse((self.dest / "package-lock.json").exists())

    def test_a_package_json_from_an_older_run_is_replaced(self):
        self.dest.mkdir(parents=True)
        (self.dest / "package.json").write_text(
            json.dumps({"private": True, "dependencies": {"gsap": "3.0.0", "old-pkg": "1.2.3"}})
        )
        SETUP.install_deps(self.dest, npm="npm", runner=FakeNpm())
        data = json.loads((self.dest / "package.json").read_text())
        self.assertEqual(data, {"private": True, "dependencies": SETUP.DEPS})

    def test_main_refuses_a_folder_holding_a_different_package_json(self):
        self.dest.mkdir(parents=True)
        (self.dest / "package.json").write_text('{"name": "mine"}\n')
        err = io.StringIO()
        with contextlib.redirect_stderr(err):
            code = SETUP.main(["--deps", str(self.dest), "--npm", "/x/npm"])
        self.assertEqual(code, SETUP.EXIT_SETUP)
        self.assertIn("refusing to overwrite", err.getvalue())
        self.assertEqual((self.dest / "package.json").read_text(), '{"name": "mine"}\n')

    def test_main_reports_a_timeout_with_exit_2(self):
        def run(argv, **kwargs):
            raise subprocess.TimeoutExpired(argv, kwargs["timeout"])

        err = io.StringIO()
        with (
            mock.patch.object(SETUP.subprocess, "run", run),
            contextlib.redirect_stderr(err),
        ):
            code = SETUP.main(["--deps", str(self.dest), "--npm", "/x/npm"])
        self.assertEqual(code, SETUP.EXIT_SETUP)
        self.assertIn("timed out", err.getvalue())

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

    def test_find_npm_uses_npm_cmd_beside_node_on_windows(self):
        bin_dir = Path(self.tmp.name) / "win"
        bin_dir.mkdir()
        (bin_dir / "npm").write_text("#!/bin/sh\n")
        (bin_dir / "npm.cmd").write_text("")
        node = str(bin_dir / "node.exe")
        self.assertEqual(SETUP.find_npm(node, which=lambda _: None), str(bin_dir / "npm.cmd"))
        (bin_dir / "npm").unlink()
        self.assertEqual(SETUP.find_npm(node, which=lambda _: None), str(bin_dir / "npm.cmd"))
        posix_node = str(bin_dir / "node")
        self.assertEqual(SETUP.find_npm(posix_node, which=lambda _: None), str(bin_dir / "npm.cmd"))

    def test_redact_urls_masks_the_userinfo_of_every_url(self):
        self.assertEqual(
            SETUP.redact_urls("--registry https://user:tok@host.example/api/npm/"),
            "--registry https://***@host.example/api/npm/",
        )
        self.assertEqual(
            SETUP.redact_urls("a http://t@x.example/ b https://u:p@y.example/z"),
            "a http://***@x.example/ b https://***@y.example/z",
        )
        self.assertEqual(
            SETUP.redact_urls("https://user:p@ss@host.example/"), "https://***@host.example/"
        )
        self.assertEqual(
            SETUP.redact_urls("https://mirror.example/a@b"), "https://mirror.example/a@b"
        )

    def test_a_token_in_the_registry_url_is_masked_in_every_message_but_not_in_argv(self):
        url = "https://user:s3cr3t-token@host.example/api/npm/npm/"
        npm = FakeNpm(returncode=1, stderr="npm error fetch " + url + "gsap")
        with self.assertRaises(SETUP.SetupError) as ctx:
            SETUP.install_deps(self.dest, npm="npm", registry=url, runner=npm)
        text = str(ctx.exception)
        self.assertNotIn("s3cr3t-token", text)
        self.assertIn("--registry 'https://***@host.example/api/npm/npm/'", text)
        self.assertIn("--@fontsource:registry=https://***@host.example/api/npm/npm/", text)
        argv = npm.calls[0][0]
        self.assertEqual(argv[argv.index("--registry") + 1], url)
        self.assertIn(f"--@fontsource:registry={url}", argv)

    def test_a_token_in_the_registry_url_is_masked_when_npm_cannot_start_or_times_out(self):
        url = "https://user:s3cr3t-token@host.example/api/npm/npm/"
        for error in (OSError("boom"), subprocess.TimeoutExpired("npm", 1)):
            with self.subTest(error=type(error).__name__):
                with self.assertRaises(SETUP.SetupError) as ctx:
                    SETUP.install_deps(
                        self.dest, npm="npm", registry=url, runner=mock.Mock(side_effect=error)
                    )
                self.assertNotIn("s3cr3t-token", str(ctx.exception))
                self.assertIn("https://***@host.example", str(ctx.exception))

    def test_dry_run_masks_the_token_in_the_printed_command(self):
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            code = SETUP.main(
                [
                    "--deps",
                    str(self.dest),
                    "--npm",
                    "/x/npm",
                    "--dry-run",
                    "--npm-registry",
                    "https://user:s3cr3t-token@host.example/api/npm/npm/",
                ]
            )
        self.assertEqual(code, SETUP.EXIT_OK)
        self.assertNotIn("s3cr3t-token", out.getvalue())
        self.assertIn("--registry 'https://***@host.example/api/npm/npm/'", out.getvalue())

    def test_dry_run_prints_the_command_and_installs_nothing(self):
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            code = SETUP.main(["--deps", str(self.dest), "--npm", "/x/npm", "--dry-run"])
        self.assertEqual(code, SETUP.EXIT_OK)
        self.assertIn("/x/npm ci --prefix", out.getvalue())
        self.assertFalse(self.dest.exists())


if __name__ == "__main__":
    unittest.main()
