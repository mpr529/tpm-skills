#!/usr/bin/env python3

from __future__ import annotations

import argparse
import contextlib
import importlib.util
import io
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import unittest
from html.parser import HTMLParser
from pathlib import Path
from unittest import mock

ASSEMBLE = Path(__file__).resolve().parents[1] / "scripts" / "assemble.py"
SPEC = importlib.util.spec_from_file_location("assemble", ASSEMBLE)
assert SPEC and SPEC.loader
ASM = importlib.util.module_from_spec(SPEC)
# Register before exec: dataclasses resolve their own module from sys.modules.
sys.modules["assemble"] = ASM
SPEC.loader.exec_module(ASM)

DOCTOR_OK = json.dumps(
    {
        "ok": False,
        "checks": [
            {"name": "Version", "ok": True, "detail": "0.8.81"},
            {"name": "Node.js", "ok": True, "detail": "v25.9.0"},
            {"name": "TTS (Kokoro)", "ok": False, "detail": "Not installed (optional)"},
            {"name": "BGM (MusicGen)", "ok": False, "detail": "Not installed (optional)"},
            {"name": "FFmpeg", "ok": True, "detail": "ffmpeg 9.0.2"},
            {"name": "FFprobe", "ok": True, "detail": "ffprobe 9.0.2"},
            {"name": "Chrome", "ok": True, "detail": "cache: chrome-headless-shell"},
        ],
    }
)


def doctor_payload(**overrides) -> str:
    data = json.loads(DOCTOR_OK)
    for check in data["checks"]:
        if check["name"] in overrides:
            check["ok"] = overrides[check["name"]]
    return json.dumps(data)


def make_exe(directory: Path, name: str, body: str = "exit 0") -> Path:
    directory.mkdir(parents=True, exist_ok=True)
    path = directory / name
    path.write_text(f"#!/bin/sh\n{body}\n", encoding="utf-8")
    path.chmod(0o755)
    return path


def stub_ffmpeg(directory: Path, version: str = "9.0.2") -> Path:
    ffmpeg = make_exe(
        directory,
        "ffmpeg",
        f"echo 'ffmpeg version {version} Copyright (c) 2000-2026 the FFmpeg developers'",
    )
    make_exe(directory, "ffprobe")
    return ffmpeg


def no_which(_name):
    return None


def quiet_main(argv, **kwargs) -> tuple[int, str]:
    stderr = io.StringIO()
    with contextlib.redirect_stderr(stderr):
        code = ASM.main(argv, **kwargs)
    return code, stderr.getvalue()


def cli_args(**overrides) -> argparse.Namespace:
    base = {"ffmpeg": None, "ffprobe": None, "npm_registry": None}
    base.update(overrides)
    return argparse.Namespace(**base)


class FakeRunner:
    def __init__(self, *, node_version="v25.9.0", doctor=DOCTOR_OK, doctor_stderr=""):
        self.node_version = node_version
        self.doctor = doctor
        self.doctor_stderr = doctor_stderr
        self.calls: list[list[str]] = []

    def __call__(self, argv, **kwargs):
        self.calls.append(list(argv))
        if argv[-1] == "-v":
            return subprocess.CompletedProcess(argv, 0, stdout=f"{self.node_version}\n", stderr="")
        if "doctor" in argv:
            return subprocess.CompletedProcess(
                argv, 0, stdout=self.doctor, stderr=self.doctor_stderr
            )
        return subprocess.CompletedProcess(argv, 0, stdout="", stderr="")


def fake_modules_at(modules: Path) -> Path:
    gsap = modules.joinpath(*ASM.GSAP_FILE)
    gsap.parent.mkdir(parents=True, exist_ok=True)
    gsap.write_text("gsap")
    fonts = modules / ASM.FONT_PACKAGE / "files"
    fonts.mkdir(parents=True, exist_ok=True)
    for name, _ in ASM.FALLBACK_FACES:
        (fonts / name).write_text(name)
    return modules


def fake_modules(dest: Path) -> Path:
    return fake_modules_at(dest / "node_modules")


def media_tools() -> ASM.MediaTools:
    return ASM.MediaTools(ffmpeg="/fake/bin/ffmpeg", ffprobe="/fake/bin/ffprobe", version="9.0.2")


def render_tools(registry=None) -> ASM.RenderTools:
    return ASM.RenderTools(
        node="/fake/bin/node", node_version="25.9.0", npx="/fake/bin/npx", registry=registry
    )


def info(duration=6.0, has_audio=True, width=1920, height=1080) -> ASM.ClipInfo:
    return ASM.ClipInfo(duration=duration, has_audio=has_audio, width=width, height=height)


def good_manifest(clip_files, **overrides) -> dict:
    raw = {
        "schema_version": 2,
        "title": "Q3 Platform Highlights",
        "date": "2026-09-10",
        "clips": [
            {"file": str(path), "created_by": f"Dana Reyes {i}", "about": f"Clip {i} walkthrough"}
            for i, path in enumerate(clip_files)
        ],
    }
    raw.update(overrides)
    return raw


class ClipFixture(unittest.TestCase):
    clip_names = ("a.mp4", "b.mov")

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.clips = []
        for name in self.clip_names:
            path = self.root / name
            path.write_bytes(b"fake")
            self.clips.append(path)

    def validate(self, raw, probe=None, infos=None):
        if probe is None and infos is not None:
            table = {path.resolve(): info for path, info in zip(self.clips, infos)}
            probe = lambda path: table[path.resolve()]
        return ASM.validate_manifest(raw, probe=probe, base_dir=self.root)

    def manifest(self, infos=None, **overrides):
        infos = infos or [info() for _ in self.clips]
        manifest, errors = self.validate(good_manifest(self.clips, **overrides), infos=infos)
        self.assertEqual(errors, [])
        return manifest


class MediaToolTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)

    def test_missing_ffmpeg_exits_2_with_the_install_block(self):
        with self.assertRaises(ASM.ToolchainError) as ctx:
            ASM.resolve_media_tools(cli_args(), env={}, which=no_which)
        self.assertEqual(ctx.exception.exit_code, ASM.EXIT_TOOLCHAIN)
        message = str(ctx.exception)
        self.assertIn("FFmpeg is missing", message)
        self.assertIn("brew install ffmpeg", message)
        self.assertIn(f"hyperframes@{ASM.HYPERFRAMES_VERSION}", message)
        self.assertNotIn("ffmpeg-full", message)

    def test_path_ffmpeg_and_sibling_ffprobe_are_found(self):
        ffmpeg = stub_ffmpeg(self.root / "bin")
        tools = ASM.resolve_media_tools(
            cli_args(), env={}, which=lambda name: str(ffmpeg) if name == "ffmpeg" else None
        )
        self.assertEqual(tools.ffmpeg, str(ffmpeg))
        self.assertEqual(tools.ffprobe, str(ffmpeg.with_name("ffprobe")))
        self.assertEqual(tools.version, "9.0.2")

    def test_flag_outranks_environment_and_path(self):
        flag = stub_ffmpeg(self.root / "flag")
        env_bin = stub_ffmpeg(self.root / "env")
        path_bin = stub_ffmpeg(self.root / "path")
        tools = ASM.resolve_media_tools(
            cli_args(ffmpeg=str(flag)),
            env={"TPM_HIGHLIGHTS_FFMPEG": str(env_bin)},
            which=lambda name: str(path_bin),
            version_probe=lambda _: "x",
        )
        self.assertEqual(tools.ffmpeg, str(flag))

    def test_environment_outranks_path(self):
        env_bin = stub_ffmpeg(self.root / "env")
        path_bin = stub_ffmpeg(self.root / "path")
        tools = ASM.resolve_media_tools(
            cli_args(),
            env={"TPM_HIGHLIGHTS_FFMPEG": str(env_bin)},
            which=lambda name: str(path_bin),
            version_probe=lambda _: "x",
        )
        self.assertEqual(tools.ffmpeg, str(env_bin))

    def test_relative_ffmpeg_flag_is_made_absolute(self):
        stub_ffmpeg(self.root / "bin")
        cwd = os.getcwd()
        os.chdir(self.root)
        self.addCleanup(os.chdir, cwd)
        tools = ASM.resolve_media_tools(
            cli_args(ffmpeg="bin/ffmpeg"), env={}, which=no_which, version_probe=lambda _: "x"
        )
        self.assertTrue(Path(tools.ffmpeg).is_absolute())

    def test_missing_ffprobe_exits_2(self):
        ffmpeg = make_exe(self.root / "lonely", "ffmpeg")
        with self.assertRaises(ASM.ToolchainError) as ctx:
            ASM.resolve_media_tools(
                cli_args(ffmpeg=str(ffmpeg)), env={}, which=no_which, version_probe=lambda _: "x"
            )
        self.assertIn("ffprobe", str(ctx.exception))

    def test_ffmpeg_version_parses_the_banner(self):
        runner = lambda argv, **kw: subprocess.CompletedProcess(
            argv, 0, stdout="ffmpeg version 7.1.1 Copyright", stderr=""
        )
        self.assertEqual(ASM.ffmpeg_version("/x/ffmpeg", runner=runner), "7.1.1")


class RenderToolTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.bin = Path(self.tmp.name) / "bin"
        self.node = make_exe(self.bin, "node")
        self.npx = make_exe(self.bin, "npx")
        self.npm = make_exe(self.bin, "npm")
        self.env = {"TPM_HIGHLIGHTS_NODE": str(self.node)}

    def test_node_version_parses_the_v_prefix(self):
        self.assertEqual(ASM.node_version("node", runner=FakeRunner()), (25, 9, 0))

    def test_node_version_is_none_for_garbage(self):
        self.assertIsNone(ASM.node_version("node", runner=FakeRunner(node_version="nope")))

    def test_current_node_and_a_passing_doctor_resolve(self):
        render = ASM.resolve_render_tools(
            cli_args(), env=self.env, which=no_which, runner=FakeRunner()
        )
        self.assertEqual(render.node, str(self.node))
        self.assertEqual(render.npx, str(self.npx))
        self.assertEqual(render.npm, str(self.npm))
        self.assertEqual(render.node_version, "25.9.0")
        self.assertEqual([name for name, _, _ in render.doctor], list(ASM.REQUIRED_DOCTOR_CHECKS))
        self.assertTrue(all(ok for _, ok, _ in render.doctor))

    def test_missing_npm_exits_2(self):
        self.npm.unlink()
        with self.assertRaises(ASM.ToolchainError) as ctx:
            ASM.resolve_render_tools(cli_args(), env=self.env, which=no_which, runner=FakeRunner())
        self.assertEqual(ctx.exception.exit_code, ASM.EXIT_TOOLCHAIN)
        self.assertIn("`npm` is missing", str(ctx.exception))

    def test_old_node_exits_2(self):
        with self.assertRaises(ASM.ToolchainError) as ctx:
            ASM.resolve_render_tools(
                cli_args(), env=self.env, which=no_which, runner=FakeRunner(node_version="v20.11.0")
            )
        self.assertEqual(ctx.exception.exit_code, ASM.EXIT_TOOLCHAIN)
        self.assertIn("too old", str(ctx.exception))

    def test_missing_node_exits_2(self):
        with self.assertRaises(ASM.ToolchainError) as ctx:
            ASM.resolve_render_tools(cli_args(), env={}, which=no_which, runner=FakeRunner())
        self.assertIn("Node.js is missing", str(ctx.exception))

    def test_doctor_is_skipped_on_request(self):
        runner = FakeRunner()
        render = ASM.resolve_render_tools(
            cli_args(), env=self.env, which=no_which, runner=runner, run_doctor=False
        )
        self.assertEqual(render.doctor, ())
        self.assertFalse(any("doctor" in call for call in runner.calls))

    def test_missing_chrome_in_doctor_exits_2(self):
        runner = FakeRunner(doctor=doctor_payload(Chrome=False))
        with self.assertRaises(ASM.ToolchainError) as ctx:
            ASM.resolve_render_tools(cli_args(), env=self.env, which=no_which, runner=runner)
        self.assertIn("Chrome", str(ctx.exception))

    def test_npm_auth_failure_suggests_the_registry_flag(self):
        runner = FakeRunner(
            doctor="", doctor_stderr="npm error code E401\nnpm error Incorrect or missing password."
        )
        with self.assertRaises(ASM.ToolchainError) as ctx:
            ASM.resolve_render_tools(cli_args(), env=self.env, which=no_which, runner=runner)
        self.assertIn("--npm-registry https://registry.npmjs.org", str(ctx.exception))

    def test_registry_flag_and_env_reach_npx(self):
        runner = FakeRunner()
        render = ASM.resolve_render_tools(
            cli_args(npm_registry="https://registry.npmjs.org"),
            env=self.env,
            which=no_which,
            runner=runner,
        )
        self.assertEqual(render.registry, "https://registry.npmjs.org")
        doctor_call = next(call for call in runner.calls if "doctor" in call)
        self.assertEqual(doctor_call[1:4], ["-y", "--registry", "https://registry.npmjs.org"])
        env = dict(self.env, TPM_HIGHLIGHTS_NPM_REGISTRY="https://mirror.example")
        self.assertEqual(ASM.npm_registry(cli_args(), env), "https://mirror.example")
        self.assertIsNone(ASM.npm_registry(cli_args(), self.env))


class DoctorAndArgvTests(unittest.TestCase):
    def test_parse_doctor_keeps_only_required_checks(self):
        rows = ASM.parse_doctor(DOCTOR_OK)
        self.assertEqual([r[0] for r in rows], ["Node.js", "FFmpeg", "FFprobe", "Chrome"])
        self.assertTrue(all(r[1] for r in rows))

    def test_optional_kokoro_failure_is_ignored(self):
        self.assertNotIn("TTS (Kokoro)", [r[0] for r in ASM.parse_doctor(DOCTOR_OK)])

    def test_a_missing_required_check_is_reported_as_failing(self):
        data = json.loads(DOCTOR_OK)
        data["checks"] = [c for c in data["checks"] if c["name"] != "Chrome"]
        rows = {r[0]: r[1] for r in ASM.parse_doctor(json.dumps(data))}
        self.assertFalse(rows["Chrome"])

    def test_parse_doctor_tolerates_garbage(self):
        self.assertEqual(ASM.parse_doctor("not json"), ())

    def test_hyperframes_argv_pins_the_version(self):
        argv = ASM.hyperframes_argv(render_tools(), "check", "--json")
        self.assertEqual(
            argv,
            ["/fake/bin/npx", "-y", f"hyperframes@{ASM.HYPERFRAMES_VERSION}", "check", "--json"],
        )

    def test_hyperframes_argv_with_a_registry(self):
        argv = ASM.hyperframes_argv(render_tools("https://registry.npmjs.org"), "render")
        self.assertEqual(
            argv[:5],
            [
                "/fake/bin/npx",
                "-y",
                "--registry",
                "https://registry.npmjs.org",
                f"hyperframes@{ASM.HYPERFRAMES_VERSION}",
            ],
        )

    def test_render_argv_draft_vs_delivery(self):
        draft = ASM.render_argv(render_tools(), Path("/out/r.mp4"), "draft")
        delivery = ASM.render_argv(render_tools(), Path("/out/r.mp4"), "delivery")
        self.assertEqual(draft[draft.index("--quality") + 1], "draft")
        self.assertEqual(draft[draft.index("--video-frame-format") + 1], "jpg")
        self.assertEqual(delivery[delivery.index("--quality") + 1], "delivery")
        self.assertEqual(delivery[delivery.index("--video-frame-format") + 1], "png")
        self.assertEqual(delivery[delivery.index("--output") + 1], "/out/r.mp4")

    def test_check_argv_asks_for_json(self):
        self.assertEqual(ASM.check_argv(render_tools())[-2:], ["check", "--json"])


class InstallTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.bin = Path(self.tmp.name) / "bin"

    def ready_env(self):
        ffmpeg = stub_ffmpeg(self.bin)
        node = make_exe(self.bin, "node")
        make_exe(self.bin, "npx")
        make_exe(self.bin, "npm")
        return {"TPM_HIGHLIGHTS_FFMPEG": str(ffmpeg), "TPM_HIGHLIGHTS_NODE": str(node)}

    def test_nothing_missing_means_no_steps(self):
        steps = ASM.install_plan(
            cli_args(), env=self.ready_env(), which=no_which, runner=FakeRunner(), platform="darwin"
        )
        self.assertEqual(steps, [])

    def test_only_chrome_is_installed_when_only_chrome_is_missing(self):
        runner = FakeRunner(doctor=doctor_payload(Chrome=False))
        steps = ASM.install_plan(
            cli_args(), env=self.ready_env(), which=no_which, runner=runner, platform="darwin"
        )
        self.assertEqual([s.item for s in steps], ["HyperFrames Chrome"])
        self.assertEqual(steps[0].argv[-2:], ["browser", "ensure"])
        self.assertFalse(steps[0].needs_sudo)

    def test_macos_installs_plain_ffmpeg_and_node_with_brew(self):
        which = lambda name: "/opt/homebrew/bin/brew" if name == "brew" else None
        steps = ASM.install_plan(
            cli_args(), env={}, which=which, runner=FakeRunner(), platform="darwin"
        )
        self.assertEqual([s.item for s in steps], ["FFmpeg", "Node.js", "HyperFrames"])
        self.assertEqual(steps[0].argv, ["/opt/homebrew/bin/brew", "install", "ffmpeg"])
        self.assertEqual(steps[1].argv, ["/opt/homebrew/bin/brew", "install", "node"])
        self.assertTrue(all(not s.needs_sudo for s in steps))

    def test_node_install_forwards_the_npm_registry_to_hyperframes(self):
        which = lambda name: "/opt/homebrew/bin/brew" if name == "brew" else None
        steps = ASM.install_plan(
            cli_args(npm_registry="https://registry.npmjs.org"),
            env={},
            which=which,
            runner=FakeRunner(),
            platform="darwin",
        )
        hyperframes = steps[-1].argv
        self.assertEqual(hyperframes[0], "npx")
        self.assertIn("--registry", hyperframes)
        self.assertIn("https://registry.npmjs.org", hyperframes)

    def test_linux_apt_needs_sudo_so_run_install_stops_before_running(self):
        which = lambda name: "/usr/bin/apt-get" if name == "apt-get" else None
        runner = FakeRunner()
        steps = ASM.install_plan(cli_args(), env={}, which=which, runner=runner, platform="linux")
        self.assertTrue(steps[0].needs_sudo)
        self.assertEqual(steps[0].argv[:2], ["sudo", "apt-get"])
        runner.calls.clear()
        out: list[str] = []
        with self.assertRaises(ASM.ToolchainError) as ctx:
            ASM.run_install(
                cli_args(), env={}, emit=out.append, runner=runner, platform="linux", which=which
            )
        self.assertIn("needs administrator rights (sudo)", str(ctx.exception))
        self.assertIn("sudo apt-get install -y ffmpeg", str(ctx.exception))
        self.assertEqual(runner.calls, [])

    def test_dry_run_prints_the_plan_and_runs_nothing(self):
        which = lambda name: "/opt/homebrew/bin/brew" if name == "brew" else None
        runner = FakeRunner()
        out: list[str] = []
        code = ASM.run_install(
            cli_args(),
            env={},
            emit=out.append,
            runner=runner,
            platform="darwin",
            which=which,
            dry_run=True,
        )
        self.assertEqual(code, ASM.EXIT_OK)
        report = "\n".join(out)
        self.assertIn("nothing has been run", report)
        self.assertIn("/opt/homebrew/bin/brew install ffmpeg", report)
        self.assertIn("/opt/homebrew/bin/brew install node", report)
        self.assertIn("hyperframes@", report)
        self.assertFalse(any("install" in call for call in runner.calls))

    def test_dry_run_names_the_winget_agreements(self):
        which = lambda name: "C:/winget.exe" if name == "winget" else None
        runner = FakeRunner()
        out: list[str] = []
        ASM.run_install(
            cli_args(),
            env={},
            emit=out.append,
            runner=runner,
            platform="win32",
            which=which,
            dry_run=True,
        )
        report = "\n".join(out)
        self.assertIn("--accept-package-agreements --accept-source-agreements", report)
        self.assertIn("accepts the winget package and source agreements", report)
        self.assertFalse(any("install" in call for call in runner.calls))

    def test_dry_run_flags_sudo_steps_without_raising(self):
        which = lambda name: "/usr/bin/apt-get" if name == "apt-get" else None
        runner = FakeRunner()
        out: list[str] = []
        code = ASM.run_install(
            cli_args(),
            env={},
            emit=out.append,
            runner=runner,
            platform="linux",
            which=which,
            dry_run=True,
        )
        self.assertEqual(code, ASM.EXIT_OK)
        report = "\n".join(out)
        self.assertIn("sudo apt-get install -y ffmpeg", report)
        self.assertIn("needs administrator rights (sudo)", report)
        self.assertFalse(any("install" in call for call in runner.calls))

    def test_dry_run_with_nothing_missing_says_so(self):
        out: list[str] = []
        ASM.run_install(
            cli_args(),
            env=self.ready_env(),
            emit=out.append,
            runner=FakeRunner(),
            platform="darwin",
            which=no_which,
            dry_run=True,
        )
        self.assertEqual(out, ["tpm-highlights-video: nothing to install"])

    def test_cli_install_dry_run_reaches_the_plan_only(self):
        seen = {}

        def fake_run_install(args, **kwargs):
            seen.update(kwargs)
            return ASM.EXIT_OK

        original = ASM.run_install
        ASM.run_install = fake_run_install
        self.addCleanup(setattr, ASM, "run_install", original)
        self.assertEqual(ASM.main(["--install", "--dry-run"], out=lambda _line: None), ASM.EXIT_OK)
        self.assertTrue(seen["dry_run"])

    def test_macos_without_brew_explains_what_is_needed(self):
        with self.assertRaises(ASM.ToolchainError) as ctx:
            ASM.install_plan(
                cli_args(), env={}, which=no_which, runner=FakeRunner(), platform="darwin"
            )
        self.assertIn("Homebrew", str(ctx.exception))


class CliTests(unittest.TestCase):
    def test_unknown_flag_exits_manifest_not_toolchain(self):
        code, _ = quiet_main(["--no-such-flag"])
        self.assertEqual(code, ASM.EXIT_MANIFEST)

    def test_missing_manifest_flag_exits_three(self):
        code, err = quiet_main([])
        self.assertEqual(code, ASM.EXIT_MANIFEST)
        self.assertIn("--manifest is required", err)

    def test_check_prints_the_toolchain_report(self):
        fake = ASM.Toolchain(
            media=media_tools(),
            render=ASM.RenderTools(
                node="/fake/bin/node",
                node_version="25.9.0",
                npx="/fake/bin/npx",
                registry=None,
                doctor=ASM.parse_doctor(DOCTOR_OK),
            ),
        )
        original = ASM.resolve_toolchain
        ASM.resolve_toolchain = lambda args, **kw: fake
        self.addCleanup(setattr, ASM, "resolve_toolchain", original)
        out: list[str] = []
        self.assertEqual(ASM.main(["--check"], out=out.append), ASM.EXIT_OK)
        report = "\n".join(out)
        self.assertIn("toolchain OK", report)
        self.assertIn(f"hyperframes:   {ASM.HYPERFRAMES_VERSION}", report)
        self.assertIn("doctor Chrome:", report)
        self.assertIn("brand font:", report)

    def test_list_clips_prints_video_files_sorted_and_skips_nested_dirs(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            for name in ("b.MOV", "a.mp4", "notes.txt", "c.webm"):
                (root / name).write_bytes(b"x")
            (root / "nested").mkdir()
            (root / "nested" / "d.mp4").write_bytes(b"x")
            out: list[str] = []
            self.assertEqual(ASM.main(["--list-clips", tmp], out=out.append), ASM.EXIT_OK)
            self.assertEqual([Path(p).name for p in out], ["a.mp4", "b.MOV", "c.webm"])
            self.assertTrue(all(Path(p).is_absolute() for p in out))

    def test_list_clips_empty_folder_exits_three(self):
        with tempfile.TemporaryDirectory() as tmp:
            code, err = quiet_main(["--list-clips", tmp])
        self.assertEqual(code, ASM.EXIT_MANIFEST)
        self.assertIn("no video files", err)

    def test_list_clips_missing_folder_exits_three(self):
        code, _ = quiet_main(["--list-clips", "/definitely/not/here"])
        self.assertEqual(code, ASM.EXIT_MANIFEST)


class ManifestValidationTests(ClipFixture):
    def test_every_defect_is_reported_in_one_run(self):
        raw = {
            "title": "",
            "date": "10/09/2026",
            "theme": "neon",
            "music": 5,
            "clips": [{"file": "", "created_by": "", "about": ""}, "nope"],
        }
        _, errors = self.validate(raw)
        joined = "\n".join(errors)
        for needle in (
            "title is required",
            "date must be YYYY-MM-DD",
            "theme must be one of light, dark",
            "music must be true or false",
            "created_by is required",
            "about is required",
            "file is required",
            "clip 2: each clip must be an object",
        ):
            self.assertIn(needle, joined)

    def test_empty_clip_list_is_rejected(self):
        _, errors = self.validate(good_manifest([]))
        self.assertIn("at least one clip is required", errors)

    def test_missing_and_unsupported_files_are_rejected(self):
        text = self.root / "notes.txt"
        text.write_text("x")
        _, errors = self.validate(good_manifest([self.root / "gone.mp4", text]))
        self.assertTrue(any("file not found" in e for e in errors))
        self.assertTrue(any("unsupported file type .txt" in e for e in errors))

    def test_relative_clip_paths_resolve_against_the_manifest_dir(self):
        manifest, errors = self.validate(good_manifest([Path("a.mp4"), Path("b.mov")]))
        self.assertEqual(errors, [])
        self.assertEqual(manifest.clips[0].file, (self.root / "a.mp4").resolve())

    def test_clip_paths_cannot_leave_the_manifest_directory(self):
        outside = self.root.parent / f"{self.root.name}-outside"
        outside.mkdir()
        self.addCleanup(lambda: shutil.rmtree(outside, ignore_errors=True))
        secret = outside / "secret.mp4"
        secret.write_bytes(b"x")
        _, escaped = self.validate(
            good_manifest([Path("..") / outside.name / "secret.mp4", self.clips[1]])
        )
        self.assertTrue(any("manifest directory" in e for e in escaped))
        _, absolute = self.validate(good_manifest([secret, self.clips[1]]))
        self.assertTrue(any("manifest directory" in e for e in absolute))
        link = self.root / "linked.mp4"
        link.symlink_to(secret)
        _, linked = self.validate(good_manifest([link, self.clips[1]]))
        self.assertTrue(any("manifest directory" in e for e in linked))

    def test_more_than_twelve_clips_is_rejected(self):
        files = []
        for index in range(13):
            path = self.root / f"extra-{index}.mp4"
            path.write_bytes(b"x")
            files.append(path)
        _, errors = self.validate(good_manifest(files))
        self.assertTrue(any("at most 12" in e for e in errors))

    def test_a_short_about_line_is_its_own_pill(self):
        manifest = self.manifest()
        self.assertEqual(manifest.clips[0].pill_label, "Clip 0 walkthrough")
        self.assertNotIn("pill", manifest.clips[0].to_dict())

    def test_an_about_line_too_long_for_a_pill_needs_a_pill_label(self):
        raw = good_manifest(self.clips)
        raw["clips"][1]["about"] = "Row labels column configuration in Data Transformation"
        _, errors = self.validate(raw)
        self.assertEqual(len(errors), 1)
        self.assertIn("clip 2: about is 54 characters, too long for its title-card pill", errors[0])
        self.assertIn("pill label of 30 characters or fewer", errors[0])

    def test_a_pill_label_replaces_the_about_line_on_the_title_card(self):
        raw = good_manifest(self.clips)
        raw["clips"][1]["about"] = "Row labels column configuration in Data Transformation"
        raw["clips"][1]["pill"] = "  Row labels   column config "
        manifest, errors = self.validate(raw, infos=[info(), info()])
        self.assertEqual(errors, [])
        self.assertEqual(manifest.clips[1].pill_label, "Row labels column config")
        self.assertEqual(manifest.clips[1].to_dict()["pill"], "Row labels column config")

    def test_a_pill_label_over_the_limit_is_rejected(self):
        raw = good_manifest(self.clips)
        raw["clips"][0]["pill"] = "Data Transformation row labels column"
        _, errors = self.validate(raw)
        self.assertEqual(
            errors,
            [
                "clip 1: pill is 37 characters; the title-card pill holds 30 (ask for a shorter label)"
            ],
        )

    def test_a_short_clip_cannot_fit_the_lower_third(self):
        _, errors = self.validate(good_manifest(self.clips), infos=[info(duration=1.2), info()])
        self.assertTrue(any("too short for the lower third" in e for e in errors))

    def test_v1_manifest_upgrades_to_light_theme_without_music(self):
        manifest, errors = self.validate(good_manifest(self.clips, schema_version=1))
        self.assertEqual(errors, [])
        self.assertEqual(manifest.theme, "light")
        self.assertFalse(manifest.music)
        self.assertEqual(manifest.to_dict()["schema_version"], ASM.SCHEMA_VERSION)
        self.assertEqual(manifest.timing.title_seconds, 4.0)
        self.assertEqual(manifest.timing.section_seconds, 2.2)
        self.assertEqual(manifest.timing.lower_third_in, 0.3)
        self.assertEqual(manifest.timing.lower_third_out, 3.5)
        self.assertEqual(manifest.timing.lower_third_fade, 0.25)
        self.assertEqual(manifest.timing.transition_seconds, 0.4)
        self.assertEqual(manifest.timing.end_slate_seconds, 2.0)

    def test_v1_timing_overrides_apply_on_top_of_v1_defaults(self):
        manifest, errors = self.validate(
            good_manifest(self.clips, schema_version=1, timing={"title_seconds": 6})
        )
        self.assertEqual(errors, [])
        self.assertEqual(manifest.timing.title_seconds, 6.0)
        self.assertEqual(manifest.timing.end_slate_seconds, 2.0)

    def test_newer_schema_is_rejected(self):
        _, errors = self.validate(good_manifest(self.clips, schema_version=3))
        self.assertTrue(any("schema_version 3 is newer" in e for e in errors))

    def test_boolean_schema_version_is_rejected(self):
        _, errors = self.validate(good_manifest(self.clips, schema_version=True))
        self.assertIn("schema_version must be a positive integer", errors)

    def test_theme_is_case_insensitive(self):
        manifest, errors = self.validate(good_manifest(self.clips, theme=" Dark "))
        self.assertEqual(errors, [])
        self.assertEqual(manifest.theme, "dark")

    def test_music_accepts_booleans_and_yes_no_strings(self):
        self.assertTrue(self.validate(good_manifest(self.clips, music=True))[0].music)
        self.assertTrue(self.validate(good_manifest(self.clips, music="yes"))[0].music)
        self.assertFalse(self.validate(good_manifest(self.clips, music="off"))[0].music)

    def test_title_card_is_always_on_even_when_manifest_says_false(self):
        manifest, errors = self.validate(good_manifest(self.clips, title_card=False))
        self.assertEqual(errors, [])
        self.assertTrue(manifest.title_card)

    def test_blank_created_by_is_rejected(self):
        raw = good_manifest(self.clips)
        raw["clips"][0]["created_by"] = "   "
        _, errors = self.validate(raw)
        self.assertIn("clip 1: created_by is required (who made this clip?)", errors)

    def test_overlong_fields_are_rejected(self):
        raw = good_manifest(self.clips, title="x" * 121)
        raw["clips"][0]["about"] = "y" * 241
        raw["clips"][1]["created_by"] = "z" * 81
        joined = "\n".join(self.validate(raw)[1])
        self.assertIn("title must be 120 characters or fewer", joined)
        self.assertIn("about must be 240 characters or fewer", joined)
        self.assertIn("created_by must be 80 characters or fewer", joined)
        self.assertNotIn("title-card pill", joined)

    def test_probed_short_clip_is_rejected(self):
        _, errors = self.validate(good_manifest(self.clips), infos=[info(0.5), info()])
        self.assertTrue(any("too short" in e for e in errors))

    def test_probe_failure_is_reported_per_clip(self):
        def probe(path):
            raise ASM.RenderError("ffprobe failed for it")

        _, errors = self.validate(good_manifest(self.clips), probe=probe)
        self.assertEqual(sum("ffprobe failed" in e for e in errors), 2)

    def test_probe_results_are_kept_on_the_manifest(self):
        manifest = self.manifest(infos=[info(4.0), info(7.0)])
        self.assertEqual([i.duration for i in manifest.clip_infos], [4.0, 7.0])

    def test_manifest_validated_without_a_probe_has_no_clip_infos(self):
        manifest, errors = self.validate(good_manifest(self.clips))
        self.assertEqual(errors, [])
        self.assertEqual(manifest.clip_infos, [])

    def test_happy_path_fills_v2_defaults_and_derives_the_slug(self):
        manifest = self.manifest()
        self.assertEqual(manifest.slug, "q3-platform-highlights")
        self.assertEqual(manifest.timing.title_seconds, 5.0)
        self.assertEqual(manifest.timing.transition_seconds, 0.6)
        self.assertEqual(manifest.audio.target_i, -16.0)
        self.assertTrue(manifest.lower_thirds and manifest.section_cards)

    def test_every_documented_v2_default_is_pinned(self):
        manifest = self.manifest()
        self.assertEqual(
            manifest.timing.to_dict(),
            {
                "title_seconds": 5.0,
                "section_seconds": 2.5,
                "lower_third_in": 0.6,
                "lower_third_out": 5.0,
                "lower_third_fade": 0.3,
                "transition_seconds": 0.6,
                "end_slate_seconds": 5.0,
            },
        )
        self.assertEqual(
            manifest.audio.to_dict(),
            {"target_i": -16.0, "target_tp": -1.5, "target_lra": 11.0, "fade_seconds": 0.2},
        )
        self.assertEqual(
            (
                manifest.title_card,
                manifest.section_cards,
                manifest.lower_thirds,
                manifest.music,
                manifest.theme,
            ),
            (True, True, True, False, "light"),
        )

    def test_explicit_v1_timing_is_honoured(self):
        manifest = self.manifest(timing={"title_seconds": 4.0, "section_seconds": 2.2})
        self.assertEqual(manifest.timing.title_seconds, 4.0)
        self.assertEqual(manifest.timing.section_seconds, 2.2)

    def test_manifest_round_trips_with_theme_music_and_trims(self):
        raw = good_manifest(self.clips, theme="dark", music=True)
        raw["clips"][0]["in"] = 1.5
        manifest, errors = self.validate(raw)
        self.assertEqual(errors, [])
        data = manifest.to_dict()
        self.assertEqual(data["theme"], "dark")
        self.assertTrue(data["music"])
        self.assertEqual(data["clips"][0]["in"], 1.5)
        self.assertNotIn("out", data["clips"][0])
        self.assertNotIn("in", data["clips"][1])
        again, errors = self.validate(json.loads(json.dumps(data)))
        self.assertEqual(errors, [])
        self.assertEqual(again.to_dict()["clips"], data["clips"])

    def test_load_manifest_reports_unreadable_json(self):
        path = self.root / "manifest.json"
        path.write_text("{not json", encoding="utf-8")
        with self.assertRaises(ASM.ManifestError):
            ASM.load_manifest(path)

    def test_load_manifest_requires_an_object(self):
        path = self.root / "manifest.json"
        path.write_text("[]", encoding="utf-8")
        with self.assertRaises(ASM.ManifestError):
            ASM.load_manifest(path)

    def test_slugify_collapses_punctuation_and_whitespace(self):
        self.assertEqual(ASM.slugify("  Q3: Platform — Highlights!! "), "q3-platform-highlights")
        self.assertEqual(ASM.slugify("!!!"), "highlights")

    def test_derived_slug_stays_within_the_64_character_limit(self):
        manifest = self.manifest(title="Quarterly platform highlights " * 4)
        self.assertLessEqual(len(manifest.slug), 64)
        self.assertRegex(manifest.slug, r"^[a-z0-9-]+$")

    def test_a_slug_cut_at_a_hyphen_does_not_end_with_one(self):
        slug = ASM.slugify("a" * 63 + " bc")
        self.assertEqual(slug, "a" * 63)
        self.assertFalse(slug.endswith("-"))

    def test_a_manifest_supplied_slug_cannot_escape_the_output_root(self):
        manifest = self.manifest(slug="../../etc/passwd")
        self.assertNotIn("/", manifest.slug)
        self.assertNotIn("..", manifest.slug)

    def test_nan_and_infinity_timing_values_are_rejected(self):
        _, errors = self.validate(good_manifest(self.clips, timing={"title_seconds": float("nan")}))
        self.assertIn("timing.title_seconds must be a positive number", errors)
        _, errors = self.validate(
            good_manifest(self.clips, timing={"end_slate_seconds": float("inf")})
        )
        self.assertIn("timing.end_slate_seconds must be a positive number", errors)

    def test_infinite_audio_targets_are_rejected(self):
        _, errors = self.validate(good_manifest(self.clips, audio={"target_i": float("-inf")}))
        self.assertIn("audio.target_i must be a finite number", errors)

    def test_an_oversized_lower_third_fade_is_rejected(self):
        raw = good_manifest(
            self.clips,
            timing={"lower_third_in": 1.0, "lower_third_out": 2.0, "lower_third_fade": 0.6},
        )
        _, errors = self.validate(raw)
        self.assertTrue(any("lower_third_fade must fit twice" in e for e in errors))

    def test_transition_longer_than_the_shortest_card_is_rejected(self):
        _, errors = self.validate(good_manifest(self.clips, timing={"transition_seconds": 2.6}))
        self.assertTrue(any("timing.transition_seconds must be < 2.5" in e for e in errors))

    def test_transition_is_checked_against_trimmed_clip_lengths(self):
        raw = good_manifest(self.clips, timing={"transition_seconds": 1.4})
        raw["clips"][0].update({"in": 0.0, "out": 1.2})
        _, errors = self.validate(raw, infos=[info(), info()])
        self.assertTrue(any("timing.transition_seconds must be < 1.2" in e for e in errors))


class TrimTests(ClipFixture):
    def test_negative_and_non_numeric_trims_are_rejected_before_probing(self):
        raw = good_manifest(self.clips)
        raw["clips"][0]["in"] = -1
        raw["clips"][1]["out"] = "soon"
        _, errors = self.validate(raw)
        self.assertIn("clip 1: in must be a number of seconds, 0 or more", errors)
        self.assertIn("clip 2: out must be a number of seconds, 0 or more", errors)

    def test_out_must_come_after_in(self):
        raw = good_manifest(self.clips)
        raw["clips"][0].update({"in": 4, "out": 4})
        _, errors = self.validate(raw)
        self.assertIn("clip 1: out must be greater than in", errors)

    def test_in_past_the_end_is_rejected_after_probing(self):
        raw = good_manifest(self.clips)
        raw["clips"][0]["in"] = 9
        _, errors = self.validate(raw, infos=[info(6.0), info()])
        self.assertTrue(any("in (9s) is past the end of the recording (6s)" in e for e in errors))

    def test_out_past_the_end_is_rejected_after_probing(self):
        raw = good_manifest(self.clips)
        raw["clips"][1]["out"] = 8
        _, errors = self.validate(raw, infos=[info(), info(6.0)])
        self.assertTrue(any("out (8s) is past the end" in e for e in errors))

    def test_out_a_hair_past_the_end_is_tolerated(self):
        raw = good_manifest(self.clips)
        raw["clips"][1]["out"] = 6.04
        _, errors = self.validate(raw, infos=[info(), info(6.0)])
        self.assertEqual(errors, [])

    def test_a_trimmed_clip_under_a_second_is_too_short(self):
        raw = good_manifest(self.clips)
        raw["clips"][0].update({"in": 2.0, "out": 2.5})
        _, errors = self.validate(raw, infos=[info(), info()])
        self.assertTrue(any("clip 1: duration 0.5s is too short" in e for e in errors))

    def test_clip_span(self):
        clip = ASM.Clip(file=Path("x.mp4"), created_by="A", about="B", trim_in=2.0, trim_out=10.0)
        self.assertEqual(ASM.clip_span(clip, info(12.0)), (2.0, 8.0))
        clip.trim_out = None
        self.assertEqual(ASM.clip_span(clip, info(12.0)), (2.0, 10.0))
        clip.trim_in = None
        clip.trim_out = 20.0
        self.assertEqual(ASM.clip_span(clip, info(12.0)), (0.0, 12.0))


class OutputPathTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)

    def test_default_output_dir_is_the_desktop(self):
        self.assertEqual(ASM.resolve_output_dir(None), Path.home() / "Desktop")

    def test_explicit_output_dir_is_used_and_absolute(self):
        self.assertEqual(ASM.resolve_output_dir(str(self.root)), self.root)
        self.assertTrue(ASM.resolve_output_dir("rel/dir").is_absolute())

    def test_existing_reel_is_refused_without_force(self):
        (self.root / "highlights.mp4").write_bytes(b"x")
        with self.assertRaises(ASM.ManifestError) as ctx:
            ASM.guard_existing_output(self.root, force=False)
        self.assertIn("--force", str(ctx.exception))
        ASM.guard_existing_output(self.root, force=True)

    def test_custom_output_name_is_guarded(self):
        (self.root / "demo.mp4").write_bytes(b"x")
        ASM.guard_existing_output(self.root, force=False)
        with self.assertRaises(ASM.ManifestError):
            ASM.guard_existing_output(self.root, force=False, output_name="demo.mp4")

    def test_leftover_build_dir_does_not_block_a_retry(self):
        (self.root / "build").mkdir()
        ASM.guard_existing_output(self.root, force=False)


class BuildLogTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)

    def test_warnings_are_queryable_and_emitted(self):
        log = ASM.BuildLog(self.root / "build-log.txt")
        log.record("hello")
        log.warn("clip 2 has no audio stream — it plays silent")
        self.assertEqual(log.warnings(), ["clip 2 has no audio stream — it plays silent"])
        out: list[str] = []
        ASM.emit_log_warnings(log, out.append)
        self.assertEqual(out, ["warning: clip 2 has no audio stream — it plays silent"])
        log.save()
        self.assertIn("WARNING:", (self.root / "build-log.txt").read_text(encoding="utf-8"))

    def test_log_records_commands_with_quoted_argv(self):
        log = ASM.BuildLog(self.root / "log.txt")
        log.command(ASM.Command(label="x", argv=["ffmpeg", "-i", "a b.mp4"]), self.root, 1.25)
        joined = "\n".join(log.lines)
        self.assertIn("'a b.mp4'", joined)
        self.assertIn("[x] 1.2s", joined)

    def test_reclaim_build_dir_leaves_a_preexisting_directory(self):
        build = self.root / "build"
        build.mkdir()
        ASM.reclaim_build_dir(
            build, created=False, keep=False, log=ASM.BuildLog(self.root / "l.txt")
        )
        self.assertTrue(build.exists())

    def test_reclaim_build_dir_removes_a_directory_this_run_created(self):
        build = self.root / "build"
        (build / "composition").mkdir(parents=True)
        ASM.reclaim_build_dir(
            build, created=True, keep=False, log=ASM.BuildLog(self.root / "l.txt")
        )
        self.assertFalse(build.exists())

    def test_keep_intermediates_keeps_the_build_dir(self):
        build = self.root / "build"
        build.mkdir()
        ASM.reclaim_build_dir(build, created=True, keep=True, log=ASM.BuildLog(self.root / "l.txt"))
        self.assertTrue(build.exists())

    def test_execute_raises_a_render_error_with_the_log_tail(self):
        log = ASM.BuildLog(self.root / "log.txt")
        failing = make_exe(self.root / "bin", "boom", "echo 'kaboom detail' >&2; exit 3")
        with self.assertRaises(ASM.RenderError) as ctx:
            ASM._execute(ASM.Command(label="x.wav", argv=[str(failing)]), log, verbose=False)
        self.assertIn("kaboom detail", str(ctx.exception))
        self.assertIn("exit 3", str(ctx.exception))
        self.assertTrue((self.root / "log.txt").exists())


class ProbeAndPlanTests(ClipFixture):
    def test_parse_probe_payload_reads_duration_audio_and_size(self):
        payload = json.dumps(
            {
                "streams": [
                    {"codec_type": "video", "width": 1920, "height": 1080},
                    {"codec_type": "audio"},
                ],
                "format": {"duration": "6.25"},
            }
        )
        self.assertEqual(
            ASM.parse_probe_payload(payload),
            ASM.ClipInfo(duration=6.25, has_audio=True, width=1920, height=1080),
        )

    def test_parse_probe_payload_handles_a_video_only_file(self):
        payload = json.dumps(
            {
                "streams": [{"codec_type": "video", "width": 1440, "height": 1080}],
                "format": {"duration": "5"},
            }
        )
        self.assertFalse(ASM.parse_probe_payload(payload).has_audio)

    def test_parse_probe_payload_falls_back_to_stream_duration(self):
        payload = json.dumps(
            {
                "streams": [
                    {"codec_type": "video", "width": 1280, "height": 720, "duration": "4.5"}
                ],
                "format": {},
            }
        )
        self.assertEqual(ASM.parse_probe_payload(payload).duration, 4.5)

    def test_parse_probe_payload_rejects_a_missing_duration(self):
        with self.assertRaises(ASM.RenderError):
            ASM.parse_probe_payload(json.dumps({"streams": [], "format": {}}))
        with self.assertRaises(ASM.RenderError):
            ASM.parse_probe_payload("not json")

    def test_parse_probe_payload_rejects_audio_only_and_zero_dimensions(self):
        audio_only = json.dumps({"streams": [{"codec_type": "audio"}], "format": {"duration": "4"}})
        with self.assertRaises(ASM.RenderError) as ctx:
            ASM.parse_probe_payload(audio_only)
        self.assertIn("no video stream", str(ctx.exception))
        flat = json.dumps(
            {
                "streams": [{"codec_type": "video", "width": 0, "height": 0}],
                "format": {"duration": "4"},
            }
        )
        with self.assertRaises(ASM.RenderError) as ctx:
            ASM.parse_probe_payload(flat)
        self.assertIn("no video dimensions", str(ctx.exception))

    def test_probe_clip_reports_ffprobe_failures(self):
        runner = lambda argv, **kw: subprocess.CompletedProcess(
            argv, 1, stdout="", stderr="bad\nworse"
        )
        with self.assertRaises(ASM.RenderError) as ctx:
            ASM.probe_clip(media_tools(), Path("/x.mp4"), runner=runner)
        self.assertIn("worse", str(ctx.exception))

    def test_plan_is_title_then_section_clip_pairs_then_end(self):
        manifest = self.manifest(infos=[info(8.0), info(5.0)])
        plan = ASM.build_segment_plan(manifest, manifest.clip_infos)
        self.assertEqual(
            [s.kind for s in plan], ["title", "section", "clip", "section", "clip", "end"]
        )

    def test_starts_are_cumulative_with_no_overlap(self):
        manifest = self.manifest(infos=[info(8.0), info(5.0)])
        plan = ASM.build_segment_plan(manifest, manifest.clip_infos)
        self.assertEqual(plan[0].start, 0.0)
        for previous, segment in zip(plan, plan[1:]):
            self.assertAlmostEqual(segment.start, previous.start + previous.duration, places=3)
        self.assertAlmostEqual(ASM.total_duration(plan), 5.0 + 2.5 + 8.0 + 2.5 + 5.0 + 5.0)
        self.assertEqual(ASM.total_duration([]), 0.0)

    def test_trimmed_clip_carries_its_media_start(self):
        raw = good_manifest(self.clips)
        raw["clips"][0].update({"in": 2.0, "out": 7.0})
        manifest, errors = self.validate(raw, infos=[info(12.0), info()])
        self.assertEqual(errors, [])
        plan = ASM.build_segment_plan(manifest, manifest.clip_infos)
        first_clip = next(s for s in plan if s.kind == "clip")
        self.assertEqual((first_clip.media_start, first_clip.duration), (2.0, 5.0))

    def test_section_cards_off_omits_section_segments(self):
        manifest = self.manifest(section_cards=False)
        plan = ASM.build_segment_plan(manifest, manifest.clip_infos)
        self.assertEqual([s.kind for s in plan], ["title", "clip", "clip", "end"])

    def test_music_snaps_cards_to_whole_beats_but_not_clips(self):
        manifest = self.manifest(
            infos=[info(3.3), info(6.0)],
            music=True,
            timing={"title_seconds": 4.2, "section_seconds": 2.2, "end_slate_seconds": 3.0},
        )
        plan = ASM.build_segment_plan(manifest, manifest.clip_infos)
        self.assertEqual(plan[0].duration, 4.5)
        self.assertEqual(plan[1].duration, 2.5)
        self.assertEqual(plan[2].duration, 3.3)
        self.assertEqual(plan[-1].duration, 3.0)

    def test_without_music_cards_keep_their_exact_length(self):
        manifest = self.manifest(timing={"title_seconds": 4.2})
        plan = ASM.build_segment_plan(manifest, manifest.clip_infos)
        self.assertEqual(plan[0].duration, 4.2)

    def test_snap_to_beat(self):
        self.assertEqual(ASM.snap_to_beat(2.5), 2.5)
        self.assertEqual(ASM.snap_to_beat(2.51), 3.0)
        self.assertEqual(ASM.snap_to_beat(0.1), 0.5)

    def test_mismatched_probe_count_is_an_internal_error(self):
        manifest = self.manifest()
        with self.assertRaises(ASM.AssembleError):
            ASM.build_segment_plan(manifest, manifest.clip_infos[:1])

    def test_format_timestamp_uses_nearest_second_and_hours(self):
        self.assertEqual(ASM.format_timestamp(0), "0:00")
        self.assertEqual(ASM.format_timestamp(59.6), "1:00")
        self.assertEqual(ASM.format_timestamp(3725), "1:02:05")
        self.assertEqual(ASM.format_timestamp(float("nan")), "0:00")

    def test_chapter_summary_lists_title_each_clip_once_and_end(self):
        manifest = self.manifest(infos=[info(8.0), info(5.0)])
        plan = ASM.build_segment_plan(manifest, manifest.clip_infos)
        lines = ASM.chapter_summary(manifest, plan).splitlines()
        self.assertEqual(
            lines,
            [
                "Q3 Platform Highlights — 0:28",
                "0:00  Title",
                "0:05  Clip 0 walkthrough — Dana Reyes 0",
                "0:16  Clip 1 walkthrough — Dana Reyes 1",
                "0:23  End",
            ],
        )


def contrast_ratio(foreground: str, background: str) -> float:
    def luminance(hex_colour: str) -> float:
        channels = [int(hex_colour.lstrip("#")[i : i + 2], 16) / 255 for i in (0, 2, 4)]
        linear = [c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4 for c in channels]
        return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2]

    lighter, darker = sorted((luminance(foreground), luminance(background)), reverse=True)
    return (lighter + 0.05) / (darker + 0.05)


class BrandTests(unittest.TestCase):
    def test_display_date(self):
        self.assertEqual(ASM.display_date("2026-09-10"), "September 10, 2026")
        self.assertEqual(ASM.display_date("2026-01-02"), "January 2, 2026")
        self.assertEqual(ASM.display_date("soon"), "soon")

    def test_wall_layout_fits_every_count_from_one_to_twelve(self):
        for count in range(1, 13):
            columns, card_w = ASM.wall_layout(count)
            rows = -(-count // columns)
            height = rows * (card_w * 9 / 16 + 72) + 22 * (rows - 1)
            self.assertLessEqual(height, 561, f"{count} cards overflow the wall")
            self.assertLessEqual(columns * card_w + 22 * (columns - 1), 1701)
            self.assertLessEqual(card_w, 560)

    def test_wall_layout_uses_fewer_columns_for_fewer_clips(self):
        self.assertLessEqual(ASM.wall_layout(2)[0], ASM.wall_layout(12)[0])

    def test_section_colours_rotate_through_the_primaries(self):
        tokens = ASM.load_tokens()
        fills = [ASM.section_colour(tokens, i)["fill"] for i in range(5)]
        self.assertEqual(fills, ["#0074E8", "#8C4CBD", "#FBAD17", "#66CC66", "#0074E8"])
        self.assertEqual(ASM.section_colour(tokens, 2)["text"], "#333333")
        self.assertEqual(ASM.section_colour(tokens, 0)["text"], "#FFFFFF")

    def test_both_themes_define_the_same_tokens(self):
        themes = ASM.load_tokens()["themes"]
        self.assertEqual(set(themes["light"]), set(themes["dark"]))

    def test_every_theme_token_is_written_as_a_css_variable(self):
        tokens = ASM.load_tokens()
        for theme, values in tokens["themes"].items():
            css = ASM.theme_vars(tokens, theme)
            for key, value in values.items():
                self.assertIn(f"--{key.replace('_', '-')}: {value};", css)

    def test_text_muted_and_accent_text_meet_aa_contrast_in_both_themes(self):
        for theme, values in ASM.load_tokens()["themes"].items():
            for key in ("text", "muted", "accent_text"):
                ratio = contrast_ratio(values[key], values["bg"])
                self.assertGreaterEqual(ratio, 4.5, f"{theme} {key} on bg is {ratio:.2f}:1")

    def test_text_uses_accent_text_never_the_fill_accent(self):
        css = (ASM.COMPOSITION_SRC / "theme.css").read_text(encoding="utf-8")
        self.assertIn("var(--accent-text)", css)
        self.assertIsNone(re.search(r"(?<![\w-])color\s*:\s*var\(--accent\)", css))

    def test_font_faces_fall_back_to_source_sans(self):
        with tempfile.TemporaryDirectory() as tmp:
            self.assertEqual(ASM.font_faces(Path(tmp)), list(ASM.FALLBACK_FACES))

    def test_font_faces_switch_to_adelle_when_both_files_exist(self):
        with tempfile.TemporaryDirectory() as tmp:
            (Path(tmp) / "AdelleSans-Regular.woff2").write_bytes(b"x")
            self.assertEqual(ASM.font_faces(Path(tmp)), list(ASM.FALLBACK_FACES))
            (Path(tmp) / "AdelleSans-Heavy.woff2").write_bytes(b"x")
            self.assertEqual(ASM.font_faces(Path(tmp)), list(ASM.ADELLE_FACES))

    def test_brand_files_exist_and_nothing_is_vendored(self):
        self.assertTrue(ASM.wordmark_path().startswith("M"))
        self.assertFalse((ASM.REFERENCES / "vendor").exists())
        for name, _ in ASM.FALLBACK_FACES:
            self.assertFalse((ASM.BRAND_DIR / "fonts" / name).exists(), name)

    def test_build_deps_pin_gsap_and_the_stand_in_font(self):
        self.assertIn(ASM.GSAP_FILE[0], ASM.SETUP.DEPS)
        self.assertIn(ASM.FONT_PACKAGE, ASM.SETUP.DEPS)

    def test_font_face_css_declares_every_weight(self):
        css = ASM.font_face_css(list(ASM.FALLBACK_FACES))
        for name, weight in ASM.FALLBACK_FACES:
            self.assertIn(f"assets/fonts/{name}", css)
            self.assertIn(f"font-weight: {weight}", css)
        self.assertEqual(css.count("font-family: 'Brand Sans'"), len(ASM.FALLBACK_FACES))

    def test_installed_source_sans_covers_every_documented_weight(self):
        self.assertEqual([weight for _, weight in ASM.FALLBACK_FACES], [400, 600, 900])
        required = {rel for package, rel in ASM.SETUP.REQUIRED_FILES if package == ASM.FONT_PACKAGE}
        for name, weight in ASM.FALLBACK_FACES:
            with self.subTest(weight=weight):
                self.assertIn(f"files/{name}", required)


class _Scan(HTMLParser):
    VOID = {"img", "br", "meta", "link", "input", "source", "hr", "wbr"}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.stack: list[dict] = []
        self.videos: list[tuple[dict, bool]] = []
        self.audios: list[dict] = []
        self.root: dict | None = None
        self.scripts = 0
        self.title_text = ""
        self._in_title = False

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "video":
            timed = any("data-start" in a and "data-composition-id" not in a for a in self.stack)
            self.videos.append((attrs, timed))
        elif tag == "audio":
            self.audios.append(attrs)
        elif tag == "script":
            self.scripts += 1
        elif tag == "title":
            self._in_title = True
        if "data-composition-id" in attrs and self.root is None:
            self.root = attrs
        if tag not in self.VOID:
            self.stack.append(attrs)

    def handle_endtag(self, tag):
        if tag == "title":
            self._in_title = False
        if tag not in self.VOID and self.stack:
            self.stack.pop()

    def handle_data(self, data):
        if self._in_title:
            self.title_text += data


class CompositionTests(ClipFixture):
    clip_names = ("a.mp4", "b.mov", "c.mp4")

    def build(self, *, music=False, title=None, about=None, pill=None, theme="light", **overrides):
        raw = good_manifest(self.clips, music=music, theme=theme, **overrides)
        if title is not None:
            raw["title"] = title
        if about is not None:
            raw["clips"][0]["about"] = about
        if pill is not None:
            raw["clips"][0]["pill"] = pill
        raw["clips"][2].update({"in": 1.0, "out": 4.0})
        infos = [info(6.0), info(5.0, has_audio=False, width=1440), info(8.0)]
        manifest, errors = self.validate(raw, infos=infos)
        self.assertEqual(errors, [])
        plan = ASM.build_segment_plan(manifest, manifest.clip_infos)
        assets = [
            ASM.ClipAssets(
                video=f"assets/clips/clip{i + 1:02d}.mp4",
                audio=f"assets/audio/clip{i + 1:02d}.wav" if inf.has_audio else None,
                still=f"assets/stills/clip{i + 1:02d}.jpg",
            )
            for i, inf in enumerate(manifest.clip_infos)
        ]
        html = ASM.composition_html(
            manifest,
            plan,
            assets,
            tokens=ASM.load_tokens(),
            faces=ASM.font_faces(),
            score="assets/audio/score.wav" if music else None,
            score_gain=0.72,
        )
        scan = _Scan()
        scan.feed(html)
        return manifest, plan, html, scan

    def reel_json(self, html: str) -> str:
        start = html.index("window.REEL = ") + len("window.REEL = ")
        return html[start : html.index(";\n", start)]

    def test_no_template_markers_are_left(self):
        self.assertNotIn("@@", self.build()[2])

    def test_root_duration_equals_the_plan_total(self):
        _, plan, _, scan = self.build()
        self.assertEqual(scan.root["data-composition-id"], "reel")
        self.assertEqual(float(scan.root["data-duration"]), ASM.total_duration(plan))
        self.assertEqual((scan.root["data-width"], scan.root["data-height"]), ("1920", "1080"))

    def test_one_muted_inline_video_per_clip_with_its_media_start(self):
        _, plan, _, scan = self.build()
        clips = [s for s in plan if s.kind == "clip"]
        self.assertEqual(len(scan.videos), len(clips))
        for (attrs, _), segment in zip(scan.videos, clips):
            self.assertIn("muted", attrs)
            self.assertIn("playsinline", attrs)
            self.assertNotIn("crossorigin", attrs)
            self.assertEqual(float(attrs["data-media-start"]), segment.media_start)
            self.assertEqual(float(attrs["data-start"]), segment.start)
            self.assertEqual(float(attrs["data-duration"]), segment.duration)
        self.assertEqual(float(scan.videos[2][0]["data-media-start"]), 1.0)
        self.assertEqual(float(scan.videos[2][0]["data-duration"]), 3.0)

    def test_no_video_sits_inside_a_timed_wrapper(self):
        _, _, _, scan = self.build()
        self.assertTrue(scan.videos)
        self.assertFalse(any(timed for _, timed in scan.videos))

    def test_audio_only_for_clips_with_sound(self):
        _, _, _, scan = self.build()
        self.assertEqual([a["id"] for a in scan.audios], ["a-01", "a-03"])
        self.assertTrue(all(a.get("src") for a in scan.audios))

    def test_music_adds_one_score_track_across_the_whole_reel(self):
        _, plan, _, scan = self.build(music=True)
        score = [a for a in scan.audios if a["id"] == "score"]
        self.assertEqual(len(score), 1)
        self.assertEqual(float(score[0]["data-start"]), 0.0)
        self.assertEqual(float(score[0]["data-duration"]), ASM.total_duration(plan))
        self.assertEqual(score[0]["data-volume"], "0.72")

    def test_user_text_is_html_escaped_everywhere(self):
        nasty = "</script><b>&\"'"
        _, _, html, scan = self.build(title=nasty, about=f"About {nasty}")
        self.assertNotIn("<b>", html)
        self.assertIn("&lt;/script&gt;&lt;b&gt;&amp;&quot;&#x27;", html)
        self.assertEqual(scan.title_text, nasty)
        self.assertEqual(scan.scripts, 4)

    def test_reel_json_is_valid_and_script_safe(self):
        _, plan, html, _ = self.build(title="</script> tricky")
        raw = self.reel_json(html)
        self.assertNotIn("</", raw)
        data = json.loads(raw)
        self.assertEqual(data["id"], "reel")
        self.assertEqual([s["kind"] for s in data["segments"]], [s.kind for s in plan])

    def test_theme_variables_follow_the_manifest(self):
        light = self.build()[2]
        dark = self.build(theme="dark")[2]
        self.assertIn("--bg: #FCF4E8;", light)
        self.assertIn("--accent-text: #104810;", light)
        self.assertIn("--bg: #232323;", dark)

    def test_every_scene_is_present(self):
        manifest, _, html, _ = self.build()
        for dom in (
            "s-title",
            "s-sec-01",
            "s-clip-01",
            "ov-01",
            "vw-01",
            "s-sec-03",
            "s-end",
            "wipe-a",
            "wipe-b",
            "fade",
        ):
            self.assertIn(f'id="{dom}"', html)
        self.assertEqual(html.count('class="end-card"'), len(manifest.clips))
        self.assertEqual(html.count('class="pill"'), len(manifest.clips))

    def test_the_title_pill_shows_the_pill_label_and_the_cards_keep_the_about_line(self):
        about = "Subcell XBRL tagging in Data Transformation"
        _, _, html, _ = self.build(about=about, pill="Subcell XBRL tagging")
        self.assertIn("</span>Subcell XBRL tagging</span>", html)
        self.assertGreaterEqual(html.count(about), 2)

    def test_lower_thirds_off_drops_the_callout(self):
        _, _, html, _ = self.build(lower_thirds=False)
        self.assertNotIn('class="lt"', html)
        self.assertIn('class="progress"', html)

    def test_reel_plan_wipe_colours(self):
        manifest, plan, _, _ = self.build()
        reel = ASM.reel_plan(manifest, plan, ASM.load_tokens())
        wipes = [(s["kind"], s["wipe"]) for s in reel["segments"]]
        self.assertEqual(wipes[0], ("title", "#66CC66"))
        self.assertEqual(wipes[1], ("section", "#0074E8"))
        self.assertEqual(wipes[2], ("clip", "#0074E8"))
        self.assertEqual(wipes[4], ("clip", "#8C4CBD"))
        self.assertEqual(wipes[-1], ("end", "#66CC66"))
        clip = reel["segments"][2]
        self.assertEqual(
            (clip["dom"], clip["wrap"], clip["overlay"]), ("s-clip-01", "vw-01", "ov-01")
        )
        self.assertEqual(reel["transition"], manifest.timing.transition_seconds)

    def test_cue_sheet_hits_are_sorted_with_a_whoosh_at_every_cut(self):
        manifest, plan, _, _ = self.build(music=True)
        cues = ASM.cue_sheet(manifest, plan)
        times = [h["t"] for h in cues["hits"]]
        self.assertEqual(times, sorted(times))
        half = manifest.timing.transition_seconds / 2
        whooshes = [h["t"] for h in cues["hits"] if h["kind"] == "whoosh"]
        self.assertEqual(whooshes, [round(s.start - half, 3) for s in plan[1:]])
        self.assertEqual(sum(h["kind"] == "tick" for h in cues["hits"]), len(manifest.clips))
        self.assertEqual(cues["total"], ASM.total_duration(plan))
        self.assertEqual(cues["bpm"], ASM.BPM)
        self.assertEqual(len(cues["segments"]), len(plan))

    def test_snapshot_times_land_inside_their_segments(self):
        manifest, plan, _, _ = self.build()
        times = ASM.snapshot_times(manifest, plan)
        self.assertEqual(len(times), len(plan))
        for t, segment in zip(times, plan):
            self.assertGreaterEqual(t, segment.start)
            self.assertLess(t, segment.start + segment.duration)

    def test_poster_time_is_a_settled_title_frame(self):
        _, plan, _, _ = self.build()
        t = ASM.poster_time(plan)
        self.assertGreater(t, 0)
        self.assertLess(t, plan[0].duration)


class ScoreAndCheckTests(unittest.TestCase):
    def test_score_volume_brings_cards_to_the_target(self):
        self.assertAlmostEqual(ASM.score_volume(-12.5, -16.0), round(10 ** (-3.5 / 20), 3))

    def test_score_volume_never_boosts_and_has_a_floor(self):
        self.assertEqual(ASM.score_volume(-40.0, -16.0), 1.0)
        self.assertEqual(ASM.score_volume(20.0, -16.0), 0.05)

    def test_score_volume_defaults_when_unmeasured(self):
        self.assertEqual(ASM.score_volume(None, -16.0), 0.6)
        self.assertEqual(ASM.score_volume(float("nan"), -16.0), 0.6)

    def test_summarize_check_counts_errors_and_warnings(self):
        payload = json.dumps(
            {
                "ok": False,
                "layout": {
                    "findings": [
                        {
                            "code": "content_overlap",
                            "severity": "error",
                            "message": "Two text blocks overlap",
                        }
                    ]
                },
                "lint": {"findings": [{"severity": "warning", "code": "x", "message": "y"}]},
            }
        )
        errors, warnings, messages, parsed = ASM.summarize_check(payload)
        self.assertTrue(parsed)
        self.assertEqual((errors, warnings), (1, 1))
        self.assertEqual(
            messages, ["error: content_overlap Two text blocks overlap", "warning: x y"]
        )

    def test_summarize_check_ignores_studio_only_advice(self):
        payload = json.dumps(
            {
                "lint": {
                    "findings": [
                        {
                            "severity": "warning",
                            "code": "nested_structure_needs_subcomposition",
                            "message": "m",
                        }
                    ]
                }
            }
        )
        self.assertEqual(ASM.summarize_check(payload), (0, 0, [], True))

    def test_summarize_check_tolerates_garbage(self):
        self.assertEqual(ASM.summarize_check("nope"), (0, 0, [], False))

    def test_summarize_check_skips_a_status_line_before_the_report(self):
        report = json.dumps(
            {"lint": {"findings": [{"severity": "error", "code": "c", "message": "m"}]}},
            indent=2,
        )
        stdout = "Detected HEVC recording; using the software decoder.\n" + report + "\n"
        self.assertEqual(ASM.summarize_check(stdout), (1, 0, ["error: c m"], True))

    def test_summarize_check_skips_several_leading_lines(self):
        report = json.dumps({"ok": True, "lint": {"findings": []}})
        stdout = (
            "\nhevc: transcoding clip 1\n[info] {not json}\n  { indented: braces }\n"
            + report
            + "\ntrailing note\n"
        )
        self.assertEqual(ASM.summarize_check(stdout), (0, 0, [], True))

    def test_summarize_check_reads_a_compact_report_after_a_status_line(self):
        stdout = 'status: HEVC\n{"lint": {"findings": [{"severity": "warning", "code": "w"}]}}\n'
        self.assertEqual(ASM.summarize_check(stdout), (0, 1, ["warning: w"], True))

    def test_summarize_check_does_not_mistake_nested_braces_for_a_report(self):
        truncated = '{\n  "lint": {\n    "findings": [\n'
        self.assertEqual(ASM.summarize_check("status\n" + truncated), (0, 0, [], False))

    def test_summarize_check_reports_no_report_for_status_lines_only(self):
        self.assertEqual(ASM.summarize_check("HEVC detected\nall done\n"), (0, 0, [], False))
        self.assertEqual(ASM.summarize_check(""), (0, 0, [], False))

    def test_extract_json_report_ignores_non_object_json(self):
        self.assertIsNone(ASM.extract_json_report("status\n[1, 2]\n"))
        self.assertEqual(ASM.extract_json_report('status\n{"a": 1}'), {"a": 1})

    def test_parse_doctor_skips_leading_status_lines(self):
        rows = ASM.parse_doctor("Detected HEVC recording\nanother notice\n" + DOCTOR_OK)
        self.assertEqual(rows, ASM.parse_doctor(DOCTOR_OK))
        self.assertTrue(rows)

    def test_measure_integrated_reads_the_ebur128_summary(self):
        stderr = (
            "[Parsed_ebur128_0] t: 1.0 M: -20.0 S: -20.0 I: -19.0 LUFS\n"
            "[Parsed_ebur128_0] Summary:\n\n  Integrated loudness:\n    I:         -16.3 LUFS\n"
            "    Threshold: -26.5 LUFS\n"
        )
        calls = []

        def runner(argv, **kwargs):
            calls.append(argv)
            return subprocess.CompletedProcess(argv, 0, stdout="", stderr=stderr)

        value = ASM.measure_integrated(
            media_tools(), Path("/x.wav"), start=1.0, duration=5.0, runner=runner
        )
        self.assertEqual(value, -16.3)
        self.assertEqual(calls[0][3:7], ["-ss", "1.000", "-t", "5.000"])

    def test_measure_integrated_returns_none_on_failure(self):
        runner = lambda argv, **kw: subprocess.CompletedProcess(argv, 1, stdout="", stderr="")
        self.assertIsNone(ASM.measure_integrated(media_tools(), Path("/x.wav"), runner=runner))


class MediaPrepTests(unittest.TestCase):
    def segment(self, media_start=2.0, duration=8.0):
        clip = ASM.Clip(file=Path("/clips/a b.mp4"), created_by="A", about="B")
        return ASM.Segment(
            kind="clip",
            start=7.5,
            duration=duration,
            clip_index=0,
            clip=clip,
            info=info(12.0),
            media_start=media_start,
        )

    def test_pass_one_argv_is_trimmed_and_asks_for_json(self):
        argv = ASM.loudnorm_pass1_argv(media_tools(), self.segment(), ASM.AudioSettings())
        self.assertEqual(argv[3:9], ["-ss", "2.000", "-t", "8.000", "-i", "/clips/a b.mp4"])
        self.assertIn("loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json", argv)

    def test_parses_the_trailing_json_object_from_noisy_stderr(self):
        stderr = (
            "Input #0 {not json}\n[Parsed_loudnorm_0] \n{\n"
            '  "input_i" : "-21.79",\n  "input_tp" : "-16.52",\n  "input_lra" : "0.00",\n'
            '  "input_thresh" : "-31.79",\n  "target_offset" : "-0.02"\n}\n'
        )
        self.assertEqual(ASM.parse_loudnorm_json(stderr)["input_i"], "-21.79")

    def test_parse_loudnorm_json_returns_none_for_garbage(self):
        self.assertIsNone(ASM.parse_loudnorm_json(""))
        self.assertIsNone(ASM.parse_loudnorm_json("{ nope }"))

    def test_measure_loudness_returns_none_when_the_pass_fails(self):
        runner = lambda argv, **kw: subprocess.CompletedProcess(argv, 1, stdout="", stderr="")
        self.assertIsNone(
            ASM.measure_loudness(media_tools(), self.segment(), ASM.AudioSettings(), runner=runner)
        )

    def test_measure_loudness_extracts_the_measurements(self):
        stderr = (
            '{"input_i": "-21", "input_tp": "-16", "input_lra": "1", '
            '"input_thresh": "-31", "target_offset": "0.1"}'
        )
        runner = lambda argv, **kw: subprocess.CompletedProcess(argv, 0, stdout="", stderr=stderr)
        measured = ASM.measure_loudness(
            media_tools(), self.segment(), ASM.AudioSettings(), runner=runner
        )
        self.assertEqual(measured["input_i"], "-21")

    def test_partial_measurements_are_discarded(self):
        stderr = '{"input_i": "-20", "input_tp": "-3"}'
        runner = lambda argv, **kw: subprocess.CompletedProcess(argv, 0, stdout="", stderr=stderr)
        self.assertIsNone(
            ASM.measure_loudness(media_tools(), self.segment(), ASM.AudioSettings(), runner=runner)
        )

    def test_second_pass_folds_in_the_measurements(self):
        measured = {
            "input_i": "-21",
            "input_tp": "-16",
            "input_lra": "1",
            "input_thresh": "-31",
            "target_offset": "0.1",
        }
        chain = ASM.clip_audio_filter(self.segment(), ASM.AudioSettings(), measured)
        self.assertIn("measured_I=-21", chain)
        self.assertIn("linear=true", chain)
        self.assertLess(chain.index("loudnorm"), chain.index("aresample=48000"))

    def test_unmeasured_clip_falls_back_to_single_pass(self):
        chain = ASM.clip_audio_filter(self.segment(), ASM.AudioSettings(), None)
        self.assertNotIn("measured_I", chain)
        self.assertTrue(chain.startswith("loudnorm=I=-16"))

    def test_fade_out_never_starts_before_zero_on_a_short_clip(self):
        chain = ASM.clip_audio_filter(
            self.segment(duration=0.4), ASM.AudioSettings(fade_seconds=0.5), None
        )
        self.assertIn("afade=t=out:st=0.300:d=0.100", chain)

    def test_clip_audio_command_writes_16_bit_wav(self):
        cmd = ASM.clip_audio_command(
            media_tools(), self.segment(), ASM.AudioSettings(), Path("/out/clip01.wav")
        )
        self.assertEqual(cmd.label, "clip01.wav")
        self.assertEqual(cmd.argv[-3:], ["-c:a", "pcm_s16le", "/out/clip01.wav"])

    def test_still_is_taken_forty_percent_into_the_played_span(self):
        cmd = ASM.still_command(media_tools(), self.segment(), Path("/out/clip01.jpg"))
        self.assertEqual(cmd.argv[cmd.argv.index("-ss") + 1], "5.200")

    def test_poster_command_replaces_only_frame_zero(self):
        cmd = ASM.poster_command(
            media_tools(), Path("/b/render.mp4"), Path("/b/poster.png"), Path("/o/h.mp4")
        )
        graph = cmd.argv[cmd.argv.index("-filter_complex") + 1]
        self.assertIn("enable='eq(n,0)'", graph)
        self.assertIn("0:a?", cmd.argv)
        self.assertEqual(cmd.argv[-1], "/o/h.mp4")

    def test_frame_overrun_is_a_duration_that_runs_past_the_next_frame(self):
        listing = (
            "15.241667,0.033333\n15.275000,13.425000\n15.300000,0.016667\n15.316667,0.025000,\n"
        )
        self.assertEqual(ASM.find_frame_overrun(listing), (15.275, 13.425))

    def test_pauses_and_sub_second_overruns_are_left_alone(self):
        listing = "1.000,0.016\n1.016,0.750\n1.766,0.016\n3.885000,0.748333\n3.898333,0.016\n"
        self.assertIsNone(ASM.find_frame_overrun(listing))

    def test_packets_in_decode_order_are_sorted_and_unreadable_rows_skipped(self):
        listing = "0.100,0.033\nN/A,N/A\n0.000,9.000\n0.033,0.033\n0.066,0.033\n"
        self.assertEqual(ASM.find_frame_overrun(listing), (0.0, 9.0))

    def test_an_overrun_outside_the_played_span_is_ignored(self):
        listing = "0.000,1.500\n0.033,0.033\n2.000,0.033\n2.033,0.033\n12.000,9.000\n12.033,0.033\n"
        self.assertIsNone(ASM.find_frame_overrun(listing, start=2.0, end=10.0))

    def test_an_overrun_that_starts_before_the_trim_and_runs_into_it_is_flagged(self):
        listing = "1.900,9.000\n1.933,0.033\n2.000,0.033\n"
        self.assertEqual(ASM.find_frame_overrun(listing, start=2.0, end=10.0), (1.9, 9.0))

    def test_check_frame_timing_probes_video_packets_for_the_played_span(self):
        calls = []

        def runner(argv, **kw):
            calls.append(argv)
            return subprocess.CompletedProcess(
                argv, 0, stdout="11.0,9.0\n11.033,0.033\n5.0,9.0\n5.033,0.033\n", stderr=""
            )

        self.assertEqual(
            ASM.check_frame_timing(media_tools(), self.segment(), runner=runner), (5.0, 9.0)
        )
        self.assertEqual(calls[0][0], "/fake/bin/ffprobe")
        self.assertIn("packet=pts_time,duration_time", calls[0])
        self.assertEqual(calls[0][-1], "/clips/a b.mp4")

    def test_check_frame_timing_raises_when_ffprobe_fails(self):
        runner = lambda argv, **kw: subprocess.CompletedProcess(
            argv, 1, stdout="", stderr="moov atom not found"
        )
        with self.assertRaisesRegex(ASM.FrameTimingUnknown, "moov atom not found"):
            ASM.check_frame_timing(media_tools(), self.segment(), runner=runner)

    def test_check_frame_timing_raises_when_ffprobe_cannot_start(self):
        def runner(argv, **kw):
            raise FileNotFoundError("ffprobe")

        with self.assertRaises(ASM.FrameTimingUnknown):
            ASM.check_frame_timing(media_tools(), self.segment(), runner=runner)

    def test_retime_command_resamples_only_the_played_span_at_the_reel_frame_rate(self):
        cmd = ASM.retime_video_command(media_tools(), self.segment(), Path("/out/clip01.mp4"))
        self.assertEqual(cmd.label, "clip01.mp4")
        self.assertEqual(cmd.argv[6:10], ["-t", "10.000", "-i", "/clips/a b.mp4"])
        self.assertNotIn("-ss", cmd.argv)
        self.assertEqual(cmd.argv[cmd.argv.index("-map") + 1], "0:v:0")
        self.assertIn("-an", cmd.argv)
        self.assertTrue(
            cmd.argv[cmd.argv.index("-vf") + 1].startswith(
                f"fps={ASM.FPS},trim=start=2.000,setpts=PTS-STARTPTS,"
            )
        )
        self.assertEqual(cmd.argv[-1], "/out/clip01.mp4")

    def test_link_or_copy_places_the_recording(self):
        with tempfile.TemporaryDirectory() as tmp:
            src = Path(tmp) / "src.mp4"
            src.write_bytes(b"video")
            dest = Path(tmp) / "dest.mp4"
            dest.write_bytes(b"stale")
            ASM.link_or_copy(src, dest)
            self.assertEqual(dest.read_bytes(), b"video")


class PrepareCompositionTests(ClipFixture):
    def prepare(self, timing):
        raw = good_manifest(self.clips)
        for clip in raw["clips"]:
            clip["in"] = 1.0
        manifest, errors = self.validate(raw, infos=[info(), info()])
        self.assertEqual(errors, [])
        plan = ASM.build_segment_plan(manifest, manifest.clip_infos)
        tc = ASM.Toolchain(media=media_tools(), render=render_tools())
        log = ASM.BuildLog(self.root / "build-log.txt")
        modules = fake_modules(self.root / "deps")
        executed, linked = [], []
        with (
            mock.patch.object(
                ASM,
                "check_frame_timing",
                side_effect=lambda tools, segment: timing(segment.clip.file.name),
            ),
            mock.patch.object(
                ASM, "_execute", side_effect=lambda command, log, **kw: executed.append(command)
            ),
            mock.patch.object(
                ASM,
                "link_or_copy",
                side_effect=lambda src, dest: linked.append((src.name, dest.name)),
            ),
            mock.patch.object(ASM, "measure_loudness", return_value=None),
        ):
            ASM.prepare_composition(
                tc, manifest, plan, self.root / "comp", log, modules=modules, verbose=False
            )
        html = (self.root / "comp" / "index.html").read_text(encoding="utf-8")
        assets = self.root / "comp" / "assets"
        self.assertEqual((assets / "js" / "gsap.min.js").read_text(), "gsap")
        for name, _ in ASM.FALLBACK_FACES:
            self.assertEqual((assets / "fonts" / name).read_text(), name)
        return html, log.warnings(), executed, linked

    def test_an_overrunning_clip_is_retimed_and_played_from_zero(self):
        def timing(name):
            return (15.275, 13.425) if name == "a.mp4" else None

        html, warnings, executed, linked = self.prepare(timing)
        self.assertIn("clip01.mp4", [c.label for c in executed])
        self.assertEqual(linked, [("b.mov", "clip02.mov")])
        self.assertRegex(
            html, r'<video id="v-01" src="assets/clips/clip01\.mp4"[^>]*data-media-start="0\.000"'
        )
        self.assertRegex(
            html, r'<video id="v-02" src="assets/clips/clip02\.mov"[^>]*data-media-start="1\.000"'
        )
        self.assertTrue(any(w.startswith("clip 1: the frame at 15.28s") for w in warnings))

    def test_a_failed_timing_probe_links_the_clip_and_warns(self):
        def timing(name):
            if name == "b.mov":
                raise ASM.FrameTimingUnknown("ffprobe exited 1")

        html, warnings, executed, linked = self.prepare(timing)
        self.assertEqual(linked, [("a.mp4", "clip01.mp4"), ("b.mov", "clip02.mov")])
        self.assertNotIn("clip02.mp4", [c.label for c in executed])
        self.assertRegex(
            html, r'<video id="v-02" src="assets/clips/clip02\.mov"[^>]*data-media-start="1\.000"'
        )
        self.assertTrue(
            any(
                w.startswith("clip 2: could not check frame timing (ffprobe exited 1)")
                for w in warnings
            )
        )


class BuildDepsTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.log = ASM.BuildLog(self.root / "build-log.txt")

    def test_success_returns_node_modules_and_logs_the_command(self):
        modules = self.root / "deps" / "node_modules"
        with mock.patch.object(ASM.SETUP, "install_deps", return_value=modules) as install:
            got = ASM.install_build_deps(
                render_tools("https://mirror.example"), self.root / "deps", self.log, verbose=False
            )
        self.assertEqual(got, modules)
        self.assertEqual(install.call_args.kwargs["registry"], "https://mirror.example")
        self.assertTrue(any(line.startswith("[build deps]") for line in self.log.lines))

    def test_a_token_in_the_registry_url_is_masked_in_the_build_log(self):
        url = "https://user:s3cr3t-token@host.example/api/npm/npm/"
        modules = self.root / "deps" / "node_modules"
        with mock.patch.object(ASM.SETUP, "install_deps", return_value=modules) as install:
            ASM.install_build_deps(render_tools(url), self.root / "deps", self.log, verbose=False)
        self.assertEqual(install.call_args.kwargs["registry"], url)
        logged = "\n".join(self.log.lines)
        self.assertNotIn("s3cr3t-token", logged)
        self.assertIn("--registry 'https://***@host.example/api/npm/npm/'", logged)

    def test_an_npm_login_failure_exits_2_with_the_registry_hint(self):
        error = ASM.SETUP.SetupError("npm exited 1.\n\nnpm error code E401")
        with mock.patch.object(ASM.SETUP, "install_deps", side_effect=error):
            with self.assertRaises(ASM.ToolchainError) as ctx:
                ASM.install_build_deps(render_tools(), self.root / "deps", self.log, verbose=False)
        self.assertEqual(ctx.exception.exit_code, ASM.EXIT_TOOLCHAIN)
        self.assertIn("--npm-registry https://registry.npmjs.org", str(ctx.exception))
        self.assertTrue((self.root / "build-log.txt").is_file())

    def fake_npm(self, calls):
        def run(argv, **kwargs):
            calls.append(list(argv))
            dest = Path(kwargs["cwd"])
            modules = fake_modules_at(dest / "node_modules")
            packages = {
                f"node_modules/{name}": {"version": pin, "integrity": ASM.SETUP.INTEGRITY[name]}
                for name, pin in ASM.SETUP.DEPS.items()
            }
            for name, pin in ASM.SETUP.DEPS.items():
                (modules / name).mkdir(parents=True, exist_ok=True)
                (modules / name / "package.json").write_text(
                    json.dumps({"name": name, "version": pin})
                )
            (modules / ".package-lock.json").write_text(json.dumps({"packages": packages}))
            return subprocess.CompletedProcess(argv, 0, stdout="", stderr="")

        return run

    def test_a_kept_build_dir_reuses_its_deps_and_a_damaged_one_reinstalls(self):
        build = self.root / "build"
        build.mkdir()
        deps = build / "deps"
        calls: list[list[str]] = []
        with mock.patch.object(ASM.SETUP.subprocess, "run", self.fake_npm(calls)):
            first = ASM.install_build_deps(render_tools(), deps, self.log, verbose=False)
            ASM.reclaim_build_dir(build, created=True, keep=True, log=self.log)
            again = ASM.install_build_deps(render_tools(), deps, self.log, verbose=False)
            self.assertEqual(first, again)
            self.assertEqual(len(calls), 1)
            self.assertEqual(calls[0][1], "ci")

            first.joinpath(*ASM.GSAP_FILE).unlink()
            ASM.install_build_deps(render_tools(), deps, self.log, verbose=False)
            self.assertEqual(len(calls), 2)
            self.assertTrue(first.joinpath(*ASM.GSAP_FILE).is_file())

    def test_a_build_dir_that_was_not_kept_is_reinstalled(self):
        build = self.root / "build"
        build.mkdir()
        calls: list[list[str]] = []
        with mock.patch.object(ASM.SETUP.subprocess, "run", self.fake_npm(calls)):
            ASM.install_build_deps(render_tools(), build / "deps", self.log, verbose=False)
            ASM.reclaim_build_dir(build, created=True, keep=False, log=self.log)
            self.assertFalse(build.exists())
            ASM.install_build_deps(render_tools(), build / "deps", self.log, verbose=False)
        self.assertEqual(len(calls), 2)

    def test_required_files_cover_everything_prepare_composition_copies(self):
        required = {(name, rel) for name, rel in ASM.SETUP.REQUIRED_FILES}
        self.assertIn(ASM.GSAP_FILE, required)
        for face, _ in ASM.FALLBACK_FACES:
            self.assertIn((ASM.FONT_PACKAGE, f"files/{face}"), required)

    def test_a_partial_tree_that_npm_cannot_repair_exits_2(self):
        deps = self.root / "deps"
        for name, pin in ASM.SETUP.DEPS.items():
            folder = deps / "node_modules" / name
            folder.mkdir(parents=True)
            (folder / "package.json").write_text(json.dumps({"name": name, "version": pin}))

        def runner(argv, **kwargs):
            return subprocess.CompletedProcess(argv, 0, stdout="", stderr="")

        real = ASM.SETUP.install_deps
        with mock.patch.object(
            ASM.SETUP,
            "install_deps",
            side_effect=lambda dest, **kw: real(
                dest, npm=kw["npm"], registry=kw["registry"], runner=runner
            ),
        ):
            with self.assertRaises(ASM.ToolchainError) as ctx:
                ASM.install_build_deps(render_tools(), deps, self.log, verbose=False)
        self.assertEqual(ctx.exception.exit_code, ASM.EXIT_TOOLCHAIN)
        self.assertIn("gsap/dist/gsap.min.js", str(ctx.exception))


class CheckReportTests(ClipFixture):
    def run_check(self, stdout, returncode=0):
        manifest, errors = self.validate(good_manifest(self.clips), infos=[info(), info()])
        self.assertEqual(errors, [])
        plan = ASM.build_segment_plan(manifest, manifest.clip_infos)
        tc = ASM.Toolchain(media=media_tools(), render=render_tools())
        out = self.root / "out"
        build = out / "build"
        build.mkdir(parents=True)
        log = ASM.BuildLog(out / "build-log.txt")
        proc = subprocess.CompletedProcess([], returncode, stdout=stdout, stderr="")
        rendered = []

        def execute(command, log, **kw):
            rendered.append(command.label)
            if command.label == "render.mp4":
                raise ASM.RenderError("stop after check")

        args = argparse.Namespace(quality="draft", snapshots=False, verbose=False)
        with (
            mock.patch.object(ASM, "install_build_deps"),
            mock.patch.object(ASM, "prepare_composition"),
            mock.patch.object(ASM.subprocess, "run", return_value=proc),
            mock.patch.object(ASM, "_execute", side_effect=execute),
        ):
            try:
                ASM._render_body(
                    tc,
                    manifest,
                    plan,
                    out,
                    out / "highlights.mp4",
                    build,
                    True,
                    log,
                    args=args,
                    emit=lambda line: None,
                )
            except ASM.RenderError as exc:
                return str(exc), rendered
        return "", rendered

    def test_a_status_line_before_the_report_does_not_block_the_render(self):
        report = json.dumps({"ok": True, "lint": {"findings": []}}, indent=2)
        message, rendered = self.run_check("HEVC recording detected\n" + report + "\n")
        self.assertEqual(message, "stop after check")
        self.assertEqual(rendered, ["render.mp4"])

    def test_leading_lines_do_not_hide_a_real_check_error(self):
        report = json.dumps(
            {"lint": {"findings": [{"severity": "error", "code": "bad", "message": "broken"}]}}
        )
        message, rendered = self.run_check("one\ntwo\nthree\n" + report, returncode=1)
        self.assertIn("found 1 error(s)", message)
        self.assertIn("error: bad broken", message)
        self.assertEqual(rendered, [])

    def test_no_report_at_all_is_a_clear_error(self):
        message, rendered = self.run_check("HEVC recording detected\n")
        self.assertIn("printed no JSON report", message)
        self.assertNotIn("found blocking error", message)
        self.assertIn("HEVC recording detected", message)
        self.assertEqual(rendered, [])


class DryRunTests(ClipFixture):
    def setUp(self):
        super().setUp()
        self.ffmpeg = stub_ffmpeg(self.root / "bin")
        self.output_dir = self.root / "project"
        self.manifest_path = self.root / "manifest.json"
        self.manifest_path.write_text(
            json.dumps(good_manifest(self.clips, music=True)), encoding="utf-8"
        )
        self.env = {
            "TPM_HIGHLIGHTS_FFMPEG": str(self.ffmpeg),
            "TPM_HIGHLIGHTS_FFPROBE": str(self.ffmpeg.parent / "ffprobe"),
        }
        payload = json.dumps(
            {
                "streams": [
                    {"codec_type": "video", "width": 1280, "height": 720},
                    {"codec_type": "audio"},
                ],
                "format": {"duration": "6.0"},
            }
        )
        original = ASM.probe_clip
        ASM.probe_clip = lambda tools, clip, **kwargs: ASM.parse_probe_payload(payload)
        self.addCleanup(setattr, ASM, "probe_clip", original)

    def run_main(self, *extra):
        out: list[str] = []
        code = ASM.main(
            ["--manifest", str(self.manifest_path), "--output-dir", str(self.output_dir), *extra],
            env=self.env,
            out=out.append,
        )
        return code, "\n".join(out)

    def test_dry_run_prints_the_plan_and_every_command_and_writes_nothing(self):
        code, report = self.run_main("--dry-run", "--quality", "draft")
        self.assertEqual(code, ASM.EXIT_OK)
        self.assertIn("dry run — nothing was written", report)
        self.assertIn("music: on", report)
        self.assertIn("quality: draft", report)
        self.assertEqual(report.count("[clip0"), 4)
        self.assertIn("[score.wav]", report)
        self.assertIn("[check]", report)
        self.assertIn("render --quality draft", report)
        self.assertFalse(self.output_dir.exists())

    def test_dry_run_masks_a_token_in_the_registry_url(self):
        code, report = self.run_main(
            "--dry-run", "--npm-registry", "https://user:s3cr3t-token@host.example/api/npm/npm/"
        )
        self.assertEqual(code, ASM.EXIT_OK)
        self.assertNotIn("s3cr3t-token", report)
        self.assertIn("[build deps]", report)
        self.assertIn("--registry 'https://***@host.example/api/npm/npm/'", report)

    def test_dry_run_timeline_matches_the_segment_math(self):
        code, report = self.run_main("--dry-run")
        self.assertEqual(code, ASM.EXIT_OK)
        self.assertIn("total 27.00s (6 segments, 0.6s wipe at each of 5 cuts)", report)

    def test_existing_output_stops_the_run_before_any_render(self):
        self.output_dir.mkdir()
        (self.output_dir / "highlights.mp4").write_bytes(b"x")
        stderr = io.StringIO()
        with contextlib.redirect_stderr(stderr):
            code, _ = self.run_main("--dry-run")
        self.assertEqual(code, ASM.EXIT_MANIFEST)
        self.assertIn("--force", stderr.getvalue())

    def test_dry_run_is_not_refused_by_a_leftover_build_dir(self):
        (self.output_dir / "build").mkdir(parents=True)
        self.assertEqual(self.run_main("--dry-run")[0], ASM.EXIT_OK)

    def test_invalid_manifest_exits_three_with_every_problem(self):
        self.manifest_path.write_text(json.dumps({"title": "", "clips": []}), encoding="utf-8")
        code, err = quiet_main(["--manifest", str(self.manifest_path), "--dry-run"], env=self.env)
        self.assertEqual(code, ASM.EXIT_MANIFEST)
        self.assertIn("manifest has 3 problems", err)
        self.assertIn("re-interviewing", err)

    def test_validate_only_accepts_a_good_manifest(self):
        code, report = self.run_main("--validate-only")
        self.assertEqual(code, ASM.EXIT_OK)
        self.assertEqual(
            report.splitlines(),
            [
                "manifest OK",
                "title-card pills:",
                "  01  Clip 0 walkthrough",
                "  02  Clip 1 walkthrough",
            ],
        )

    def test_validate_only_names_the_clip_whose_about_line_needs_a_pill(self):
        raw = good_manifest(self.clips)
        raw["clips"][0]["about"] = "Caret toolbars, new layout and controls"
        self.manifest_path.write_text(json.dumps(raw), encoding="utf-8")
        code, err = quiet_main(
            ["--manifest", str(self.manifest_path), "--validate-only"], env=self.env
        )
        self.assertEqual(code, ASM.EXIT_MANIFEST)
        self.assertIn("clip 1: about is 39 characters, too long for its title-card pill", err)

    def test_validate_only_enforces_the_trim_rules(self):
        raw = good_manifest(self.clips)
        raw["clips"][0]["out"] = 30
        self.manifest_path.write_text(json.dumps(raw), encoding="utf-8")
        code, err = quiet_main(
            ["--manifest", str(self.manifest_path), "--validate-only"], env=self.env
        )
        self.assertEqual(code, ASM.EXIT_MANIFEST)
        self.assertIn("past the end of the recording", err)

    def test_validate_only_says_so_when_it_could_not_check_durations(self):
        original = ASM.resolve_media_tools

        def missing(*args, **kwargs):
            raise ASM.ToolchainError("no ffmpeg")

        ASM.resolve_media_tools = missing
        self.addCleanup(setattr, ASM, "resolve_media_tools", original)
        code, report = self.run_main("--validate-only")
        self.assertEqual(code, ASM.EXIT_OK)
        self.assertIn("clip durations not checked", report)


class RenderRunTests(ClipFixture):
    CHECK_REPORT = json.dumps({"ok": True, "lint": {"findings": []}})

    def setUp(self):
        super().setUp()
        self.output_dir = self.root / "project"
        self.manifest_path = self.root / "manifest.json"
        self.manifest_text = json.dumps(good_manifest(self.clips))
        self.manifest_path.write_text(self.manifest_text, encoding="utf-8")
        self.rendered_duration = 27.0
        self.loudness = -16.0
        self.executed: list[str] = []
        patches = [
            mock.patch.object(ASM, "resolve_media_tools", return_value=media_tools()),
            mock.patch.object(ASM, "resolve_render_tools", return_value=render_tools()),
            mock.patch.object(ASM, "probe_clip", side_effect=self.probe),
            mock.patch.object(ASM, "install_build_deps", return_value=self.root / "node_modules"),
            mock.patch.object(ASM, "prepare_composition"),
            mock.patch.object(ASM, "_execute", side_effect=self.execute),
            mock.patch.object(
                ASM, "measure_integrated", side_effect=lambda *args, **kwargs: self.loudness
            ),
            mock.patch.object(
                ASM.subprocess,
                "run",
                return_value=subprocess.CompletedProcess(
                    [], 0, stdout=self.CHECK_REPORT, stderr=""
                ),
            ),
        ]
        for patch in patches:
            patch.start()
            self.addCleanup(patch.stop)

    def probe(self, tools, clip, **kwargs):
        if Path(clip).name == "highlights.mp4":
            return info(self.rendered_duration)
        return info(6.0)

    def execute(self, command, log, *, verbose, what="FFmpeg"):
        self.executed.append(command.label)
        if command.label == "render.mp4":
            (self.output_dir / "build" / "render.mp4").write_bytes(b"reel")

    def run_main(self) -> tuple[int, list[str]]:
        out: list[str] = []
        code = ASM.main(
            [
                "--manifest",
                str(self.manifest_path),
                "--output-dir",
                str(self.output_dir),
                "--quality",
                "draft",
            ],
            env={},
            out=out.append,
        )
        return code, out

    def test_draft_render_writes_the_reel_and_prints_its_path_last(self):
        code, out = self.run_main()
        output = self.output_dir / "highlights.mp4"
        self.assertEqual(code, ASM.EXIT_OK)
        self.assertEqual(output.read_bytes(), b"reel")
        self.assertEqual(out[-1], str(output))
        self.assertEqual(self.executed, ["render.mp4"])

    def test_the_source_manifest_is_never_rewritten(self):
        self.run_main()
        self.assertEqual(self.manifest_path.read_text(encoding="utf-8"), self.manifest_text)

    def test_a_successful_run_removes_the_build_folder(self):
        self.run_main()
        self.assertFalse((self.output_dir / "build").exists())

    def test_a_rendered_duration_within_a_quarter_second_is_not_warned(self):
        self.rendered_duration = 27.2
        code, out = self.run_main()
        self.assertEqual(code, ASM.EXIT_OK)
        self.assertFalse(any("differs from the planned" in line for line in out))

    def test_a_rendered_duration_off_by_more_than_a_quarter_second_is_warned(self):
        self.rendered_duration = 27.6
        _, out = self.run_main()
        self.assertIn("warning: rendered duration 27.60s differs from the planned 27.00s", out)
        self.assertEqual(out[-1], str(self.output_dir / "highlights.mp4"))

    def test_loudness_within_3_lu_of_the_target_is_not_warned(self):
        self.loudness = -17.5
        _, out = self.run_main()
        self.assertFalse(any("reel loudness" in line for line in out))

    def test_loudness_more_than_3_lu_from_the_target_is_warned(self):
        self.loudness = -21.0
        _, out = self.run_main()
        self.assertIn("warning: reel loudness is -21.0 LUFS (target -16)", out)


class LowerThirdParityTests(unittest.TestCase):
    def test_python_and_reel_js_place_the_lower_third_in_the_same_window(self):
        node = shutil.which("node")
        self.assertTrue(node, "Node.js is required to compare against reel.js")
        cases = [
            (playing, lt_in, lt_out, transition)
            for playing in (0.5, 1.2, 1.6, 2.0, 3.0, 5.4, 12.0)
            for lt_in in (0.1, 0.3, 0.6)
            for lt_out in (3.5, 5.0)
            for transition in (0.4, 0.6, 1.2)
        ]
        script = (
            "const reel = require(process.argv[1]);"
            "const cases = JSON.parse(process.argv[2]);"
            "process.stdout.write(JSON.stringify(cases.map(([d, a, b, t]) => "
            "reel.lowerThirdWindow(d, a, b, t))));"
        )
        result = subprocess.run(
            [node, "-e", script, str(ASM.COMPOSITION_SRC / "reel.js"), json.dumps(cases)],
            capture_output=True,
            text=True,
            check=True,
        )
        from_js = json.loads(result.stdout)
        self.assertEqual(len(from_js), len(cases))
        self.assertTrue(any(w is None for w in from_js) and any(w for w in from_js))
        for case, js in zip(cases, from_js):
            playing, lt_in, lt_out, transition = case
            timing = ASM.Timing(
                lower_third_in=lt_in, lower_third_out=lt_out, transition_seconds=transition
            )
            window = ASM.lower_third_window(playing, timing)
            if js is None:
                self.assertIsNone(window, case)
            else:
                self.assertIsNotNone(window, case)
                self.assertAlmostEqual(window[0], js["start"], places=9, msg=case)
                self.assertAlmostEqual(window[1], js["end"], places=9, msg=case)


@unittest.skipUnless(
    os.environ.get("TPM_HIGHLIGHTS_E2E") == "1", "set TPM_HIGHLIGHTS_E2E=1 to render a real reel"
)
class EndToEndTests(unittest.TestCase):
    def test_two_clips_render_into_a_reel(self):
        ffmpeg = shutil.which("ffmpeg")
        ffprobe = shutil.which("ffprobe")
        self.assertTrue(ffmpeg and ffprobe, "FFmpeg is required for the end-to-end test")
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            clips = []
            for index in range(2):
                path = root / f"clip{index}.mp4"
                subprocess.run(
                    [
                        ffmpeg,
                        "-y",
                        "-hide_banner",
                        "-loglevel",
                        "error",
                        "-nostdin",
                        "-f",
                        "lavfi",
                        "-i",
                        "testsrc2=size=1280x720:rate=30:duration=3",
                        "-f",
                        "lavfi",
                        "-i",
                        f"sine=frequency={330 + index * 110}:duration=3",
                        "-c:v",
                        "libx264",
                        "-pix_fmt",
                        "yuv420p",
                        "-preset",
                        "ultrafast",
                        "-c:a",
                        "aac",
                        "-shortest",
                        str(path),
                    ],
                    check=True,
                    capture_output=True,
                )
                clips.append(path)
            manifest_path = root / "manifest.json"
            manifest_path.write_text(json.dumps(good_manifest(clips, music=True)), encoding="utf-8")
            argv = [
                "--manifest",
                str(manifest_path),
                "--output-dir",
                str(root / "out"),
                "--quality",
                "draft",
            ]
            registry = os.environ.get("TPM_HIGHLIGHTS_NPM_REGISTRY")
            if registry:
                argv += ["--npm-registry", registry]
            out: list[str] = []
            code = ASM.main(argv, out=out.append)
            self.assertEqual(code, ASM.EXIT_OK, "\n".join(out))
            output = Path(out[-1])
            self.assertEqual(output, root / "out" / "highlights.mp4")
            self.assertTrue(output.is_file())
            probe = json.loads(
                subprocess.run(
                    [
                        ffprobe,
                        "-v",
                        "error",
                        "-show_streams",
                        "-show_format",
                        "-of",
                        "json",
                        str(output),
                    ],
                    check=True,
                    capture_output=True,
                    text=True,
                ).stdout
            )
            self.assertAlmostEqual(float(probe["format"]["duration"]), 21.0, delta=0.3)
            self.assertIn("audio", [s["codec_type"] for s in probe["streams"]])
            self.assertFalse((root / "out" / "build").exists())


if __name__ == "__main__":
    unittest.main()
