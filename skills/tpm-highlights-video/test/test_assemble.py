#!/usr/bin/env python3
"""Unit tests for the tpm-highlights-video assembler (stdlib unittest)."""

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
from pathlib import Path

ASSEMBLE = Path(__file__).resolve().parents[1] / "references" / "assemble.py"
SPEC = importlib.util.spec_from_file_location("assemble", ASSEMBLE)
assert SPEC and SPEC.loader
ASM = importlib.util.module_from_spec(SPEC)
# Register before exec: dataclasses resolve their own module from sys.modules.
sys.modules["assemble"] = ASM
SPEC.loader.exec_module(ASM)

# A graph may divide (`/2`), but must never name a filesystem path.
PATHLIKE_RE = re.compile(r"/[^0-9]")


def stub_ffmpeg(directory: Path, *, drawtext: bool, version: str = "7.1.1") -> Path:
    """Write an executable fake `ffmpeg` (plus a sibling `ffprobe`) into `directory`."""
    directory.mkdir(parents=True, exist_ok=True)
    filters = ["      echo ' ... scale             V->V       Scale the input video size.'"]
    if drawtext:
        filters.append(
            "      echo ' T.. drawtext          V->V       Draw text on top of video frames.'"
        )
    script = "\n".join(
        [
            "#!/bin/sh",
            'for a in "$@"; do',
            '  case "$a" in',
            "    -version)",
            f"      echo 'ffmpeg version {version} Copyright (c) 2000-2026 the FFmpeg developers'",
            "      exit 0",
            "      ;;",
            "    -filters)",
            "      echo 'Filters:'",
            *filters,
            "      exit 0",
            "      ;;",
            "  esac",
            "done",
            "exit 0",
            "",
        ]
    )
    ffmpeg = directory / "ffmpeg"
    ffmpeg.write_text(script, encoding="utf-8")
    ffmpeg.chmod(0o755)
    ffprobe = directory / "ffprobe"
    ffprobe.write_text("#!/bin/sh\nexit 0\n", encoding="utf-8")
    ffprobe.chmod(0o755)
    return ffmpeg


def stub_fonts(directory: Path) -> tuple[str, str]:
    directory.mkdir(parents=True, exist_ok=True)
    bold = directory / "Bold.ttf"
    regular = directory / "Regular.ttf"
    bold.write_bytes(b"\x00\x01\x00\x00bold")
    regular.write_bytes(b"\x00\x01\x00\x00regular")
    return str(bold), str(regular)


def quiet_main(argv, **kwargs) -> tuple[int, str]:
    """Run the CLI with stderr captured, for the cases that are meant to fail."""
    stderr = io.StringIO()
    with contextlib.redirect_stderr(stderr):
        code = ASM.main(argv, **kwargs)
    return code, stderr.getvalue()


def toolchain_args(**overrides) -> argparse.Namespace:
    base = {"ffmpeg": None, "ffprobe": None, "font_bold": None, "font_regular": None}
    base.update(overrides)
    return argparse.Namespace(**base)


def fake_toolchain(**overrides) -> "ASM.Toolchain":
    base = {
        "ffmpeg": "/fake/bin/ffmpeg",
        "ffprobe": "/fake/bin/ffprobe",
        "version": "7.1.1",
        "has_drawtext": True,
        "font_bold": "/fake/fonts/Bold.ttf",
        "font_regular": "/fake/fonts/Regular.ttf",
    }
    base.update(overrides)
    return ASM.Toolchain(**base)


def good_manifest(clip_files: list[Path], **overrides) -> dict:
    raw = {
        "schema_version": 1,
        "title": "Q3 Platform Highlights",
        "date": "2026-09-10",
        "clips": [
            {
                "file": str(path),
                "created_by": f"Dana Reyes {i}",
                "about": f"Clip {i} walkthrough",
            }
            for i, path in enumerate(clip_files)
        ],
    }
    raw.update(overrides)
    return raw


class ToolchainTests(unittest.TestCase):
    """Design tests 1-4: preflight, capability selection, and the exit-2 callouts."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.addCleanup(self.tmp.cleanup)
        self.bold, self.regular = stub_fonts(self.root / "fonts")

    def resolve(self, **kwargs):
        params = {
            "env": {},
            "keg_paths": (),
            "which": lambda name: None,
            "font_candidates": ([self.bold], [self.regular]),
        }
        params.update(kwargs)
        args = params.pop("args", toolchain_args())
        return ASM.resolve_toolchain(args, **params)

    def test_missing_binaries_exit_2_names_ffmpeg_ffprobe_and_brew(self):
        with self.assertRaises(ASM.ToolchainError) as ctx:
            self.resolve()
        self.assertEqual(ctx.exception.exit_code, 2)
        message = str(ctx.exception)
        self.assertIn("ffmpeg", message)
        self.assertIn("ffprobe", message)
        self.assertIn("brew install ffmpeg-full", message)

    def test_ffmpeg_without_drawtext_exit_2_explains_plain_brew_is_insufficient(self):
        slim = stub_ffmpeg(self.root / "slim", drawtext=False)
        with self.assertRaises(ASM.ToolchainError) as ctx:
            self.resolve(which=lambda name: str(slim) if name == "ffmpeg" else None)
        self.assertEqual(ctx.exception.exit_code, 2)
        message = str(ctx.exception)
        self.assertIn("cannot render text", message)
        self.assertIn("drawtext", message)
        self.assertIn("`brew install ffmpeg` is NOT enough", message)
        self.assertIn("libfreetype", message)

    def test_capable_keg_binary_wins_over_incapable_path_binary(self):
        keg = stub_ffmpeg(self.root / "keg", drawtext=True)
        slim = stub_ffmpeg(self.root / "slim", drawtext=False)
        tc = self.resolve(
            keg_paths=(str(keg),),
            which=lambda name: str(slim) if name == "ffmpeg" else None,
        )
        self.assertEqual(tc.ffmpeg, str(keg))
        self.assertEqual(tc.ffprobe, str(keg.parent / "ffprobe"))
        self.assertTrue(tc.has_drawtext)
        self.assertEqual(tc.version, "7.1.1")

    def test_capable_path_binary_wins_over_incapable_keg_binary(self):
        keg = stub_ffmpeg(self.root / "keg", drawtext=False)
        capable = stub_ffmpeg(self.root / "path", drawtext=True)
        tc = self.resolve(
            keg_paths=(str(keg),),
            which=lambda name: str(capable) if name == "ffmpeg" else None,
        )
        self.assertEqual(tc.ffmpeg, str(capable))

    def test_a_relative_ffmpeg_flag_is_made_absolute(self):
        # argv[0] is resolved against cwd=build/, not the caller's cwd.
        capable = stub_ffmpeg(self.root / "bin", drawtext=True)
        cwd = os.getcwd()
        os.chdir(self.root)
        self.addCleanup(os.chdir, cwd)
        tc = self.resolve(args=toolchain_args(ffmpeg=os.path.join("bin", "ffmpeg")))
        self.assertTrue(Path(tc.ffmpeg).is_absolute())
        self.assertTrue(Path(tc.ffprobe).is_absolute())
        self.assertEqual(Path(tc.ffmpeg).name, "ffmpeg")
        self.assertEqual(Path(tc.ffmpeg).read_text(), capable.read_text())

    def test_resolved_font_paths_are_absolute(self):
        capable = stub_ffmpeg(self.root / "keg", drawtext=True)
        cwd = os.getcwd()
        os.chdir(self.root)
        self.addCleanup(os.chdir, cwd)
        tc = self.resolve(
            keg_paths=(str(capable),),
            font_candidates=(
                [os.path.join("fonts", "Bold.ttf")],
                [os.path.join("fonts", "Regular.ttf")],
            ),
        )
        self.assertTrue(Path(tc.font_bold).is_absolute())
        self.assertTrue(Path(tc.font_regular).is_absolute())

    def test_explicit_flag_outranks_every_other_candidate(self):
        flagged = stub_ffmpeg(self.root / "flagged", drawtext=True)
        keg = stub_ffmpeg(self.root / "keg", drawtext=True)
        tc = self.resolve(
            args=toolchain_args(ffmpeg=str(flagged)),
            keg_paths=(str(keg),),
        )
        self.assertEqual(tc.ffmpeg, str(flagged))

    def test_env_override_is_used_before_the_keg(self):
        env_bin = stub_ffmpeg(self.root / "env", drawtext=True)
        keg = stub_ffmpeg(self.root / "keg", drawtext=True)
        tc = self.resolve(
            env={"TPM_HIGHLIGHTS_FFMPEG": str(env_bin)},
            keg_paths=(str(keg),),
        )
        self.assertEqual(tc.ffmpeg, str(env_bin))

    def test_no_usable_font_exits_2_with_the_font_remedy(self):
        capable = stub_ffmpeg(self.root / "keg", drawtext=True)
        with self.assertRaises(ASM.ToolchainError) as ctx:
            self.resolve(
                keg_paths=(str(capable),),
                font_candidates=([str(self.root / "nope-bold.ttf")], [str(self.root / "nope.ttf")]),
            )
        self.assertEqual(ctx.exception.exit_code, 2)
        message = str(ctx.exception)
        self.assertIn("font", message.lower())
        self.assertIn("--font-bold", message)
        self.assertIn("TPM_HIGHLIGHTS_FONT_BOLD", message)

    def test_missing_regular_face_falls_back_to_the_bold_face(self):
        capable = stub_ffmpeg(self.root / "keg", drawtext=True)
        tc = self.resolve(
            keg_paths=(str(capable),),
            font_candidates=([self.bold], [str(self.root / "nope.ttf")]),
        )
        self.assertEqual(tc.font_regular, self.bold)

    def test_probe_filters_parses_the_filter_table(self):
        capable = stub_ffmpeg(self.root / "keg", drawtext=True)
        filters = ASM.probe_filters(str(capable))
        self.assertIn("drawtext", filters)
        self.assertIn("scale", filters)
        self.assertNotIn("Filters:", filters)

    def test_check_flag_reports_the_toolchain_and_exits_zero(self):
        capable = stub_ffmpeg(self.root / "keg", drawtext=True)
        env = {
            "TPM_HIGHLIGHTS_FFMPEG": str(capable),
            "TPM_HIGHLIGHTS_FONT_BOLD": self.bold,
            "TPM_HIGHLIGHTS_FONT_REGULAR": self.regular,
        }
        out: list[str] = []
        code = ASM.main(["--check"], env=env, out=out.append)
        self.assertEqual(code, 0)
        report = "\n".join(out)
        self.assertIn(str(capable), report)
        self.assertIn("drawtext", report)

    def test_macos_install_command_is_ffmpeg_full_never_the_slim_formula(self):
        argv = ASM.install_command(
            platform="darwin",
            which=lambda name: "/opt/homebrew/bin/brew" if name == "brew" else None,
        )
        self.assertEqual(argv, ["/opt/homebrew/bin/brew", "install", "ffmpeg-full"])

    def test_install_runs_the_package_command_then_rechecks(self):
        capable = stub_ffmpeg(self.root / "keg", drawtext=True)
        recorded: list[list[str]] = []

        def runner(argv, check=False):
            recorded.append(list(argv))
            return subprocess.CompletedProcess(argv, 0)

        args = toolchain_args(
            ffmpeg=str(capable),
            font_bold=self.bold,
            font_regular=self.regular,
        )
        out: list[str] = []
        code = ASM.run_install(
            args,
            env={},
            emit=out.append,
            runner=runner,
            platform="darwin",
            which=lambda name: "/opt/homebrew/bin/brew" if name == "brew" else None,
        )
        self.assertEqual(code, 0)
        self.assertEqual(recorded[0], ["/opt/homebrew/bin/brew", "install", "ffmpeg-full"])
        self.assertIn("toolchain OK", "\n".join(out))

    def test_list_clips_prints_video_files_sorted_and_skips_nested_dirs(self):
        folder = self.root / "inbox"
        folder.mkdir()
        (folder / "b.MOV").write_bytes(b"x")
        (folder / "a.mp4").write_bytes(b"x")
        (folder / "notes.txt").write_text("skip")
        nested = folder / "nested"
        nested.mkdir()
        (nested / "hidden.mp4").write_bytes(b"x")
        out: list[str] = []
        code = ASM.main(["--list-clips", str(folder)], out=out.append)
        self.assertEqual(code, 0)
        names = [Path(line).name for line in out]
        self.assertEqual(names, ["a.mp4", "b.MOV"])

    def test_list_clips_empty_folder_exits_three(self):
        folder = self.root / "empty"
        folder.mkdir()
        code, stderr = quiet_main(["--list-clips", str(folder)])
        self.assertEqual(code, ASM.EXIT_MANIFEST)
        self.assertIn("no video files", stderr)

    def test_unknown_flag_exits_manifest_not_toolchain(self):
        code, stderr = quiet_main(["--no-such-flag"])
        self.assertEqual(code, ASM.EXIT_MANIFEST)
        self.assertNotIn("brew install", stderr)
        self.assertIn("--no-such-flag", stderr)


class ManifestValidationTests(unittest.TestCase):
    """Design tests 5 and 6."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.addCleanup(self.tmp.cleanup)
        self.clip = self.root / "one.mp4"
        self.clip.write_bytes(b"fake")

    def test_every_defect_is_reported_in_one_run(self):
        bogus = self.root / "notes.txt"
        bogus.write_bytes(b"fake")
        raw = {
            "title": "   ",
            "date": "10/09/2026",
            "clips": [
                {"file": str(self.clip), "created_by": "", "about": "Fine"},
                {"file": str(self.clip), "created_by": "Dana", "about": "   "},
                {"file": str(self.root / "missing.mp4"), "created_by": "Dana", "about": "Fine"},
                {"file": str(bogus), "created_by": "Dana", "about": "Fine"},
            ],
        }
        _, errors = ASM.validate_manifest(raw)
        joined = "\n".join(errors)
        self.assertIn("title is required", joined)
        self.assertIn("date must be YYYY-MM-DD", joined)
        self.assertIn("clip 1: created_by is required (who made this clip?)", joined)
        self.assertIn("clip 2: about is required (what is this clip about?)", joined)
        self.assertIn("clip 3: file not found", joined)
        self.assertIn("clip 4: unsupported file type", joined)
        self.assertEqual(ASM.EXIT_MANIFEST, 3)

    def test_empty_clip_list_is_rejected(self):
        _, errors = ASM.validate_manifest({"title": "T", "date": "2026-09-10", "clips": []})
        self.assertIn("at least one clip is required", "\n".join(errors))

    def test_probed_short_clip_is_rejected_before_rendering(self):
        raw = good_manifest([self.clip])

        def probe(path):
            return ASM.ClipInfo(duration=0.4, has_audio=True, width=1920, height=1080)

        _, errors = ASM.validate_manifest(raw, probe=probe)
        self.assertIn("clip 1: duration 0.4s is too short (minimum 1.0s)", "\n".join(errors))

    def test_transition_longer_than_the_shortest_segment_is_rejected(self):
        raw = good_manifest([self.clip], timing={"transition_seconds": 3.0})
        _, errors = ASM.validate_manifest(raw)
        # 2.0 s is the end slate, the shortest segment a transition has to fade across.
        self.assertIn("timing.transition_seconds must be < 2.0", "\n".join(errors))

    def test_transition_is_checked_against_probed_clip_durations(self):
        # A 1.5 s transition clears every card but would consume a 1.2 s clip whole.
        raw = good_manifest([self.clip], timing={"transition_seconds": 1.5})

        def probe(path):
            return ASM.ClipInfo(duration=1.2, has_audio=True, width=1920, height=1080)

        _, errors = ASM.validate_manifest(raw, probe=probe)
        self.assertIn("timing.transition_seconds must be < 1.2", "\n".join(errors))

    def test_a_transition_shorter_than_every_clip_is_accepted(self):
        raw = good_manifest([self.clip], timing={"transition_seconds": 0.4})

        def probe(path):
            return ASM.ClipInfo(duration=1.2, has_audio=True, width=1920, height=1080)

        _, errors = ASM.validate_manifest(raw, probe=probe)
        self.assertEqual(errors, [])

    def test_probe_results_are_kept_on_the_manifest_so_the_render_need_not_re_probe(self):
        raw = good_manifest([self.clip])
        calls: list[Path] = []

        def probe(path):
            calls.append(path)
            return ASM.ClipInfo(duration=6.0, has_audio=True, width=1920, height=1080)

        manifest, errors = ASM.validate_manifest(raw, probe=probe)
        self.assertEqual(errors, [])
        self.assertEqual(len(calls), 1)
        self.assertEqual([info.duration for info in manifest.clip_infos], [6.0])
        self.assertNotIn("clip_infos", manifest.to_dict())

    def test_manifest_validated_without_a_probe_has_no_clip_infos(self):
        manifest, errors = ASM.validate_manifest(good_manifest([self.clip]))
        self.assertEqual(errors, [])
        self.assertEqual(manifest.clip_infos, [])

    def test_happy_path_fills_defaults_and_derives_the_slug(self):
        manifest, errors = ASM.validate_manifest(good_manifest([self.clip]))
        self.assertEqual(errors, [])
        self.assertEqual(manifest.slug, "q3-platform-highlights")
        self.assertEqual(manifest.timing.title_seconds, 4.0)
        self.assertEqual(manifest.timing.section_seconds, 2.2)
        self.assertEqual(manifest.timing.transition_seconds, 0.4)
        self.assertEqual(manifest.audio.target_i, -16.0)
        self.assertEqual(manifest.audio.fade_seconds, 0.2)
        self.assertEqual(manifest.schema_version, 1)
        self.assertTrue(manifest.title_card)
        self.assertTrue(manifest.lower_thirds)

    def test_manifest_round_trips_defaults_on_save(self):
        manifest, errors = ASM.validate_manifest(good_manifest([self.clip]))
        self.assertEqual(errors, [])
        payload = manifest.to_dict()
        self.assertEqual(payload["timing"]["lower_third_out"], 3.5)
        self.assertEqual(payload["audio"]["target_tp"], -1.5)
        self.assertIn("tpm-highlights-video", payload["generated_by"])
        again, errors_again = ASM.validate_manifest(payload)
        self.assertEqual(errors_again, [])
        self.assertEqual(again.to_dict(), payload)

    def test_load_manifest_reports_unreadable_json(self):
        broken = self.root / "manifest.json"
        broken.write_text("{not json", encoding="utf-8")
        with self.assertRaises(ASM.ManifestError) as ctx:
            ASM.load_manifest(broken)
        self.assertEqual(ctx.exception.exit_code, 3)

    def test_slugify_collapses_punctuation_and_whitespace(self):
        self.assertEqual(ASM.slugify("Q3 Platform: Highlights!!"), "q3-platform-highlights")
        self.assertEqual(ASM.slugify("   "), "highlights")

    def test_a_manifest_supplied_slug_cannot_escape_the_output_root(self):
        raw = good_manifest([self.clip])
        raw["slug"] = "../../../../../../tmp/pwned"
        manifest, errors = ASM.validate_manifest(raw)
        self.assertEqual(errors, [])
        self.assertNotIn("..", manifest.slug)
        self.assertNotIn("/", manifest.slug)
        target = ASM.resolve_output_dir(None, slug=manifest.slug, date=manifest.date)
        desktop = Path(os.path.abspath(os.path.expanduser("~/Desktop")))
        self.assertEqual(target.parent, desktop)
        self.assertTrue(target.name.startswith("Highlights-"))

    def test_nan_and_infinity_timing_values_are_rejected(self):
        raw = good_manifest([self.clip])
        raw["timing"] = {"title_seconds": float("nan")}
        _, errors = ASM.validate_manifest(raw)
        self.assertTrue(any("title_seconds" in item for item in errors))

    def test_infinite_audio_targets_are_rejected(self):
        raw = good_manifest([self.clip])
        raw["audio"] = {"target_i": float("inf")}
        _, errors = ASM.validate_manifest(raw)
        self.assertTrue(any("target_i" in item and "finite" in item for item in errors))

    def test_an_oversized_lower_third_fade_is_rejected(self):
        raw = good_manifest([self.clip])
        raw["timing"] = {
            "lower_third_in": 0.3,
            "lower_third_out": 1.0,
            "lower_third_fade": 5.0,
        }
        _, errors = ASM.validate_manifest(raw)
        self.assertTrue(any("lower_third_fade" in item for item in errors))


class OutputPathTests(unittest.TestCase):
    """Design test 15."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.addCleanup(self.tmp.cleanup)

    def test_default_output_dir_is_desktop_highlights_slug_date(self):
        target = ASM.resolve_output_dir(None, slug="q3-platform-highlights", date="2026-09-10")
        self.assertEqual(target.parent, Path.home() / "Desktop")
        self.assertEqual(target.name, "Highlights-q3-platform-highlights-2026-09-10")

    def test_explicit_output_dir_is_used_verbatim(self):
        target = ASM.resolve_output_dir(str(self.root), slug="s", date="2026-09-10")
        self.assertEqual(target, self.root)

    def test_relative_output_dir_is_made_absolute(self):
        # FFmpeg runs with cwd=build/, so a relative output path would be
        # re-interpreted against the build directory and the stitch would fail
        # after every segment had already been encoded.
        target = ASM.resolve_output_dir("reel-out", slug="s", date="2026-09-10")
        self.assertTrue(target.is_absolute())
        self.assertEqual(target, Path(os.path.abspath("reel-out")))

    def test_dot_relative_output_dir_is_normalized(self):
        target = ASM.resolve_output_dir("./nested/../reel-out", slug="s", date="2026-09-10")
        self.assertTrue(target.is_absolute())
        self.assertEqual(target.name, "reel-out")
        self.assertNotIn("..", target.parts)

    def test_default_output_dir_is_absolute(self):
        target = ASM.resolve_output_dir(None, slug="s", date="2026-09-10")
        self.assertTrue(target.is_absolute())

    def test_existing_reel_is_refused_without_force(self):
        (self.root / "highlights.mp4").write_bytes(b"old")
        with self.assertRaises(ASM.ManifestError) as ctx:
            ASM.guard_existing_output(self.root, force=False)
        self.assertEqual(ctx.exception.exit_code, 3)
        self.assertIn("--force", str(ctx.exception))
        self.assertIn("highlights.mp4", str(ctx.exception))
        ASM.guard_existing_output(self.root, force=True)

    def test_leftover_build_dir_does_not_block_a_retry(self):
        # A failed render leaves build/ behind. Re-running the same command is the
        # obvious next move and must not require --force, which SKILL.md reserves
        # for replacing a finished reel.
        (self.root / "build").mkdir()
        (self.root / "build" / "seg-000.mp4").write_bytes(b"partial")
        ASM.guard_existing_output(self.root, force=False)

    def test_retry_after_a_failed_render_is_allowed(self):
        # The full leftover state: build/ plus the manifest render() wrote into the
        # output folder before encoding, but no reel. The user's --manifest lives
        # elsewhere, so the leftover is recognised by project, not by path.
        manifest, _ = ASM.validate_manifest(good_manifest([self.root / "a.mp4"]))
        (self.root / "build").mkdir()
        (self.root / "manifest.json").write_text(
            json.dumps(manifest.to_dict()), encoding="utf-8"
        )
        ASM.guard_existing_output(
            self.root, force=False, manifest=manifest, manifest_path=Path("/elsewhere/m.json")
        )
        self.assertFalse((self.root / "highlights.mp4").exists())

    def test_a_date_edit_on_the_same_slug_is_still_this_project(self):
        # Task 2 lets the TPM fix a date between a failed render and the retry.
        manifest, _ = ASM.validate_manifest(good_manifest([self.root / "a.mp4"]))
        leftover = dict(manifest.to_dict())
        leftover["date"] = "2020-01-01"
        (self.root / "manifest.json").write_text(json.dumps(leftover), encoding="utf-8")
        ASM.guard_existing_output(
            self.root, force=False, manifest=manifest, manifest_path=Path("/elsewhere/m.json")
        )

    def test_a_different_projects_manifest_is_still_protected(self):
        manifest, _ = ASM.validate_manifest(good_manifest([self.root / "a.mp4"]))
        (self.root / "manifest.json").write_text(
            json.dumps({"title": "Someone Else's Reel", "date": "2020-01-01"}),
            encoding="utf-8",
        )
        with self.assertRaises(ASM.ManifestError) as ctx:
            ASM.guard_existing_output(
                self.root, force=False, manifest=manifest, manifest_path=Path("/elsewhere/m.json")
            )
        self.assertIn("manifest.json would be rewritten", str(ctx.exception))

    def test_an_unreadable_manifest_is_treated_as_foreign(self):
        manifest, _ = ASM.validate_manifest(good_manifest([self.root / "a.mp4"]))
        (self.root / "manifest.json").write_text("not json at all", encoding="utf-8")
        with self.assertRaises(ASM.ManifestError):
            ASM.guard_existing_output(
                self.root, force=False, manifest=manifest, manifest_path=Path("/elsewhere/m.json")
            )

    def test_foreign_manifest_in_the_output_dir_is_refused_without_force(self):
        (self.root / "manifest.json").write_text("{}", encoding="utf-8")
        elsewhere = self.root / "mine.json"
        elsewhere.write_text("{}", encoding="utf-8")
        with self.assertRaises(ASM.ManifestError) as ctx:
            ASM.guard_existing_output(self.root, force=False, manifest_path=elsewhere)
        self.assertIn("manifest.json would be rewritten", str(ctx.exception))

    def test_rebuilding_in_place_is_not_blocked_by_its_own_manifest(self):
        own = self.root / "manifest.json"
        own.write_text("{}", encoding="utf-8")
        ASM.guard_existing_output(self.root, force=False, manifest_path=own)

    def test_empty_output_dir_passes_the_guard(self):
        ASM.guard_existing_output(self.root, force=False)


class ProbeAndPlanTests(unittest.TestCase):
    """Design tests 14 and 16 (plan half), plus ffprobe payload parsing."""

    def test_parse_probe_payload_reads_duration_audio_and_size(self):
        payload = json.dumps(
            {
                "streams": [
                    {
                        "codec_type": "video",
                        "width": 1280,
                        "height": 720,
                        "r_frame_rate": "30000/1001",
                    },
                    {"codec_type": "audio", "sample_rate": "48000", "channels": 1},
                ],
                "format": {"duration": "12.345000", "format_name": "mov,mp4,m4a"},
            }
        )
        info = ASM.parse_probe_payload(payload)
        self.assertAlmostEqual(info.duration, 12.345, places=3)
        self.assertTrue(info.has_audio)
        self.assertEqual((info.width, info.height), (1280, 720))

    def test_parse_probe_payload_handles_a_video_only_file(self):
        payload = json.dumps(
            {
                "streams": [{"codec_type": "video", "width": 1920, "height": 1080}],
                "format": {"duration": "8.0"},
            }
        )
        info = ASM.parse_probe_payload(payload)
        self.assertFalse(info.has_audio)
        self.assertEqual(info.duration, 8.0)

    def test_parse_probe_payload_falls_back_to_stream_duration(self):
        payload = json.dumps(
            {
                "streams": [
                    {
                        "codec_type": "video",
                        "width": 640,
                        "height": 480,
                        "duration": "3.5",
                    }
                ],
                "format": {},
            }
        )
        self.assertEqual(ASM.parse_probe_payload(payload).duration, 3.5)

    def test_parse_probe_payload_rejects_a_missing_duration(self):
        payload = json.dumps({"streams": [{"codec_type": "video"}], "format": {}})
        with self.assertRaises(ASM.RenderError):
            ASM.parse_probe_payload(payload)

    def test_stitch_offsets_and_total_duration(self):
        durations = [4.0, 2.2, 6.0]
        offsets = ASM.stitch_offsets(durations, 0.4)
        self.assertEqual(len(offsets), 2)
        self.assertAlmostEqual(offsets[0], 3.6, places=6)
        self.assertAlmostEqual(offsets[1], 5.4, places=6)
        self.assertAlmostEqual(ASM.total_duration(durations, 0.4), 11.4, places=6)

    def test_single_segment_has_no_transitions(self):
        self.assertEqual(ASM.stitch_offsets([4.0], 0.4), [])
        self.assertAlmostEqual(ASM.total_duration([4.0], 0.4), 4.0, places=6)

    def test_segment_plan_is_title_then_section_clip_pairs_then_end_slate(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        clips = []
        for name in ("a.mp4", "b.mov"):
            path = root / name
            path.write_bytes(b"fake")
            clips.append(path)
        manifest, errors = ASM.validate_manifest(good_manifest(clips))
        self.assertEqual(errors, [])
        infos = [
            ASM.ClipInfo(duration=12.0, has_audio=True, width=1920, height=1080),
            ASM.ClipInfo(duration=9.0, has_audio=False, width=1280, height=720),
        ]
        plan = ASM.build_segment_plan(manifest, infos)
        self.assertEqual([s.kind for s in plan], ["title", "section", "clip", "section", "clip", "end"])
        self.assertEqual([s.name for s in plan], [f"seg_{i:02d}.mp4" for i in range(6)])
        self.assertEqual([s.duration for s in plan], [4.0, 2.2, 12.0, 2.2, 9.0, 2.0])
        self.assertAlmostEqual(
            ASM.total_duration([s.duration for s in plan], 0.4), 31.4 - 2.0, places=6
        )

    def test_title_card_off_omits_the_opening_segment(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        clip = Path(tmp.name) / "a.mp4"
        clip.write_bytes(b"fake")
        manifest, errors = ASM.validate_manifest(good_manifest([clip], title_card=False))
        self.assertEqual(errors, [])
        self.assertFalse(manifest.title_card)
        infos = [ASM.ClipInfo(duration=12.0, has_audio=True, width=1920, height=1080)]
        plan = ASM.build_segment_plan(manifest, infos)
        self.assertEqual([s.kind for s in plan], ["section", "clip", "end"])


class WrapTextTests(unittest.TestCase):
    """Design test 7."""

    def test_wraps_on_word_boundaries_at_the_estimated_width(self):
        wrapped = ASM.wrap_text(
            "New tenant onboarding flow and the first run experience",
            font_size=56,
            max_width_px=900,
            max_lines=3,
        )
        lines = wrapped.split("\n")
        self.assertGreater(len(lines), 1)
        self.assertLessEqual(len(lines), 3)
        for line in lines:
            self.assertLessEqual(len(line), ASM.max_chars_per_line(56, 900))
        self.assertEqual(" ".join(lines), "New tenant onboarding flow and the first run experience")

    def test_short_text_is_returned_unchanged(self):
        self.assertEqual(ASM.wrap_text("Short", font_size=48, max_width_px=1200, max_lines=2), "Short")

    def test_max_lines_truncates_with_an_ellipsis(self):
        wrapped = ASM.wrap_text(
            "one two three four five six seven eight nine ten eleven twelve thirteen",
            font_size=56,
            max_width_px=400,
            max_lines=2,
        )
        lines = wrapped.split("\n")
        self.assertEqual(len(lines), 2)
        self.assertTrue(wrapped.endswith("…"))

    def test_a_single_over_long_word_is_hard_split(self):
        wrapped = ASM.wrap_text(
            "Supercalifragilisticexpialidocious" * 2,
            font_size=84,
            max_width_px=300,
            max_lines=4,
        )
        limit = ASM.max_chars_per_line(84, 300)
        for line in wrapped.split("\n"):
            self.assertLessEqual(len(line), limit)

    def test_empty_text_is_tolerated(self):
        self.assertEqual(ASM.wrap_text("", font_size=48, max_width_px=800, max_lines=2), "")


class CardGraphTests(unittest.TestCase):
    """Design test 8."""

    def assertNoPaths(self, graph: str):
        offender = PATHLIKE_RE.search(graph)
        self.assertIsNone(
            offender,
            f"filter graph must not contain a filesystem path: {graph[max(0, (offender.start() if offender else 0) - 40):]}",
        )

    def test_title_card_graph_is_branded_and_path_free(self):
        graph = ASM.title_card_graph("t_title.txt", "t_date.txt", 4.0)
        self.assertIn("drawtext", graph)
        self.assertIn("textfile=t_title.txt", graph)
        self.assertIn("textfile=t_date.txt", graph)
        self.assertIn(ASM.STEEL, graph)
        self.assertIn(ASM.ZESTY, graph)
        self.assertIn(ASM.PAPER, graph)
        self.assertIn("d=4.000", graph)
        self.assertIn("fontsize=84", graph)
        self.assertIn("anullsrc", graph)
        self.assertIn("[v]", graph)
        self.assertIn("[a]", graph)
        # Inline `text=` would reintroduce filter-graph escaping; only `textfile=` is allowed.
        self.assertNotIn(":text=", graph)
        self.assertNoPaths(graph)

    def test_section_card_graph_carries_about_and_attribution(self):
        graph = ASM.section_card_graph("t_sec_01_about.txt", "t_sec_01_by.txt", 2.2)
        self.assertIn("textfile=t_sec_01_about.txt", graph)
        self.assertIn("textfile=t_sec_01_by.txt", graph)
        self.assertIn("d=2.200", graph)
        self.assertIn("fontsize=56", graph)
        self.assertIn("fontsize=32", graph)
        self.assertNoPaths(graph)

    def test_end_slate_graph_matches_the_grammar(self):
        graph = ASM.end_slate_graph("t_end_title.txt", "t_end_date.txt", 2.0)
        self.assertIn("d=2.000", graph)
        self.assertIn("textfile=t_end_title.txt", graph)
        self.assertIn(ASM.ZESTY, graph)
        self.assertNoPaths(graph)

    def test_font_files_are_referenced_by_bare_build_directory_names(self):
        for graph in (
            ASM.title_card_graph("a.txt", "b.txt", 4.0),
            ASM.section_card_graph("a.txt", "b.txt", 2.2),
            ASM.end_slate_graph("a.txt", "b.txt", 2.0),
        ):
            self.assertIn(f"fontfile={ASM.FONT_BOLD}", graph)
            self.assertIn(f"fontfile={ASM.FONT_REGULAR}", graph)

    def test_every_drawtext_disables_expansion(self):
        # Without expansion=none, drawtext runs strftime over the file contents and a
        # title like "100% done" aborts the render with "Stray %".
        graphs = (
            ASM.title_card_graph("a.txt", "b.txt", 4.0),
            ASM.section_card_graph("a.txt", "b.txt", 2.2),
            ASM.end_slate_graph("a.txt", "b.txt", 2.0),
            ASM.lower_third_graph("a.txt", "b.txt", ASM.Timing()),
        )
        for graph in graphs:
            self.assertEqual(graph.count("drawtext"), graph.count("expansion=none"))
            self.assertGreater(graph.count("expansion=none"), 0)

    def test_write_textfile_returns_a_bare_name_and_writes_the_content(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        build = Path(tmp.name)
        name = ASM.write_textfile(build, "t_title.txt", "Q3: Platform, 100% done\n")
        self.assertEqual(name, "t_title.txt")
        self.assertEqual((build / name).read_text(encoding="utf-8"), "Q3: Platform, 100% done\n")

    def test_prepare_build_dir_copies_fonts_under_safe_names(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        bold, regular = stub_fonts(root / "fonts")
        build = root / "build"
        path, created = ASM.prepare_build_dir(
            build, fake_toolchain(font_bold=bold, font_regular=regular)
        )
        self.assertEqual(path, build)
        self.assertTrue(created)
        self.assertTrue((build / ASM.FONT_BOLD).is_file())
        self.assertTrue((build / ASM.FONT_REGULAR).is_file())
        _, created_again = ASM.prepare_build_dir(
            build, fake_toolchain(font_bold=bold, font_regular=regular)
        )
        self.assertFalse(created_again)

    def test_reclaim_build_dir_leaves_a_preexisting_directory(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        build = Path(tmp.name) / "build"
        build.mkdir()
        (build / "user-artifact.txt").write_text("keep me", encoding="utf-8")
        log = ASM.BuildLog(Path(tmp.name) / "log.txt")
        ASM.reclaim_build_dir(build, created=False, keep=False, log=log)
        self.assertTrue((build / "user-artifact.txt").is_file())
        self.assertIn("pre-existing", "\n".join(log.lines))

    def test_reclaim_build_dir_removes_a_directory_this_run_created(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        build = Path(tmp.name) / "build"
        build.mkdir()
        log = ASM.BuildLog(Path(tmp.name) / "log.txt")
        ASM.reclaim_build_dir(build, created=True, keep=False, log=log)
        self.assertFalse(build.exists())

    def test_verbose_failure_still_records_stderr(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        cwd = Path(tmp.name)
        log = ASM.BuildLog(cwd / "log.txt")
        command = ASM.Command(
            label="fail.mp4",
            argv=[
                sys.executable,
                "-c",
                "import sys; sys.stderr.write('boom from ffmpeg\\n'); sys.exit(1)",
            ],
        )
        with self.assertRaises(ASM.RenderError) as ctx:
            ASM._execute(command, cwd, log, verbose=True)
        self.assertIn("boom from ffmpeg", str(ctx.exception))
        self.assertIn("boom from ffmpeg", "\n".join(log.lines))


class ClipGraphTests(unittest.TestCase):
    """Design tests 9, 12, and 13."""

    def setUp(self):
        self.timing = ASM.Timing()
        self.audio = ASM.AudioSettings()
        self.info = ASM.ClipInfo(duration=12.0, has_audio=True, width=1280, height=720)
        self.measured = {
            "input_i": "-21.4",
            "input_tp": "-4.2",
            "input_lra": "6.8",
            "input_thresh": "-31.9",
            "target_offset": "0.3",
        }

    def graph(self, **overrides):
        params = {
            "info": self.info,
            "about_file": "t_lt1_about.txt",
            "by_file": "t_lt1_by.txt",
            "timing": self.timing,
            "audio": self.audio,
            "loudnorm": self.measured,
        }
        params.update(overrides)
        return ASM.clip_graph(**params)

    def test_lower_third_fades_in_and_out_on_schedule(self):
        band = ASM.lower_third_graph("t_lt1_about.txt", "t_lt1_by.txt", self.timing)
        self.assertIn("fade=t=in:st=0.300", band)
        self.assertIn("fade=t=out:st=3.250", band)
        self.assertIn("alpha=1", band)
        self.assertIn("colorchannelmixer=aa=0.86", band)
        self.assertIn("drawbox", band)
        self.assertIsNone(PATHLIKE_RE.search(band))

    def test_a_two_line_callout_grows_the_band_upward_from_a_fixed_bottom_edge(self):
        one_line = ASM.lower_third_height(1)
        two_line = ASM.lower_third_height(2)
        self.assertEqual(one_line, 160)
        self.assertGreater(two_line, one_line)
        graph = self.graph(about_lines=2)
        self.assertIn(f"overlay=x=110:y={ASM.LOWER_THIRD_BOTTOM - two_line}", graph)
        self.assertIn(f"s=1300x{two_line}", graph)
        # The attribution must clear the second line of about text.
        byline_y = ASM.LT_PAD_TOP + ASM.lower_third_about_height(2) + ASM.LT_GAP
        self.assertIn(f"fontsize=32:fontcolor={ASM.ZESTY}:x=40:y={byline_y}", graph)
        self.assertLess(byline_y + ASM.LT_BYLINE_HEIGHT, two_line)

    def test_clip_graph_overlays_the_band_and_trims_to_the_clip(self):
        graph = self.graph()
        self.assertIn("overlay=x=110:y=790", graph)
        self.assertIn("s=1300x160", graph)
        self.assertIn("trim=duration=12.000", graph)
        self.assertIn("atrim=duration=12.000", graph)
        self.assertIn("scale=1920:1080:force_original_aspect_ratio=decrease", graph)
        self.assertIn("setsar=1", graph)
        self.assertIn("fps=30", graph)
        self.assertIn("tpad=stop_mode=clone:stop=-1", graph)
        self.assertIn("format=yuv420p", graph)
        self.assertIsNone(PATHLIKE_RE.search(graph))

    def test_lower_thirds_off_skips_the_callout_overlay(self):
        graph = self.graph(lower_thirds=False)
        self.assertNotIn("overlay=", graph)
        self.assertNotIn("drawtext", graph)
        self.assertIn("scale=1920:1080:force_original_aspect_ratio=decrease", graph)
        self.assertIn("trim=duration=12.000", graph)

    def test_second_pass_folds_in_the_measurements(self):
        graph = self.graph()
        self.assertIn("measured_I=-21.4", graph)
        self.assertIn("measured_TP=-4.2", graph)
        self.assertIn("measured_LRA=6.8", graph)
        self.assertIn("measured_thresh=-31.9", graph)
        self.assertIn("offset=0.3", graph)
        self.assertIn("linear=true", graph)
        self.assertIn("aresample=48000", graph)
        self.assertIn("aformat=channel_layouts=stereo", graph)
        self.assertIn("afade=t=in:st=0:d=0.200", graph)
        self.assertIn("afade=t=out:st=11.800:d=0.200", graph)

    def test_unmeasured_clip_falls_back_to_single_pass_loudnorm(self):
        graph = self.graph(loudnorm=None)
        self.assertIn("loudnorm=I=-16:TP=-1.5:LRA=11", graph)
        self.assertNotIn("measured_I", graph)
        self.assertNotIn("linear=true", graph)

    def test_silent_clip_gets_anullsrc_and_no_loudnorm(self):
        silent = ASM.ClipInfo(duration=9.0, has_audio=False, width=1920, height=1080)
        graph = self.graph(info=silent, loudnorm=None)
        self.assertIn("anullsrc", graph)
        self.assertNotIn("loudnorm", graph)
        self.assertNotIn("[0:a]", graph)
        self.assertIn("atrim=duration=9.000", graph)

    def test_audio_fade_out_never_starts_before_zero_on_a_short_clip(self):
        short = ASM.ClipInfo(duration=1.0, has_audio=True, width=640, height=480)
        graph = self.graph(info=short, loudnorm=None)
        self.assertIn("afade=t=out:st=0.800:d=0.200", graph)


class LoudnessTests(unittest.TestCase):
    """Design tests 10 and 11."""

    def test_pass_one_argv_targets_ebu_r128_and_asks_for_json(self):
        argv = ASM.loudnorm_pass1_argv(fake_toolchain(), Path("/clips/a.mov"), ASM.AudioSettings())
        joined = " ".join(argv)
        self.assertIn("I=-16:TP=-1.5:LRA=11", joined)
        self.assertIn("print_format=json", joined)
        self.assertIn("-f null", joined)
        self.assertIn("/clips/a.mov", joined)

    def test_parses_the_trailing_json_object_from_noisy_stderr(self):
        stderr = (
            "ffmpeg version 9.0.1 Copyright (c) 2000-2026\n"
            "  Stream #0:0: Video: h264, yuv420p, 1920x1080\n"
            "[Parsed_loudnorm_0 @ 0x600001a0] \n"
            "{\n"
            '\t"input_i" : "-21.40",\n'
            '\t"input_tp" : "-4.20",\n'
            '\t"input_lra" : "6.80",\n'
            '\t"input_thresh" : "-31.90",\n'
            '\t"output_i" : "-16.02",\n'
            '\t"target_offset" : "0.30"\n'
            "}\n"
        )
        parsed = ASM.parse_loudnorm_json(stderr)
        self.assertIsNotNone(parsed)
        self.assertEqual(parsed["input_i"], "-21.40")
        self.assertEqual(parsed["target_offset"], "0.30")

    def test_returns_none_for_garbage(self):
        self.assertIsNone(ASM.parse_loudnorm_json("no json here at all"))
        self.assertIsNone(ASM.parse_loudnorm_json("{ not: valid }"))
        self.assertIsNone(ASM.parse_loudnorm_json('{"unrelated": 1}'))

    def test_measure_loudness_returns_none_when_the_pass_fails(self):
        class Failed:
            returncode = 1
            stdout = ""
            stderr = "boom"

        result = ASM.measure_loudness(
            fake_toolchain(),
            Path("/clips/a.mov"),
            ASM.AudioSettings(),
            runner=lambda *a, **k: Failed(),
        )
        self.assertIsNone(result)

    def test_measure_loudness_extracts_the_measurements(self):
        class Ok:
            returncode = 0
            stdout = ""
            stderr = (
                '{\n"input_i" : "-19.0",\n"input_tp" : "-3.0",\n"input_lra" : "5.0",\n'
                '"input_thresh" : "-29.0",\n"target_offset" : "0.1"\n}\n'
            )

        result = ASM.measure_loudness(
            fake_toolchain(),
            Path("/clips/a.mov"),
            ASM.AudioSettings(),
            runner=lambda *a, **k: Ok(),
        )
        self.assertEqual(result["input_i"], "-19.0")

    def test_partial_measurements_are_discarded_so_the_render_degrades(self):
        class Partial:
            returncode = 0
            stdout = ""
            stderr = '{\n"input_i" : "-19.0"\n}\n'

        self.assertIsNone(
            ASM.measure_loudness(
                fake_toolchain(),
                Path("/clips/a.mov"),
                ASM.AudioSettings(),
                runner=lambda *a, **k: Partial(),
            )
        )


class StitchGraphTests(unittest.TestCase):
    def test_stitch_graph_is_a_two_input_xfade(self):
        graph = ASM.stitch_graph(3.6, 0.4)
        self.assertIn("[0:v]fps=30,settb=AVTB,setpts=PTS-STARTPTS[v0]", graph)
        self.assertIn("[1:v]fps=30,settb=AVTB,setpts=PTS-STARTPTS[v1]", graph)
        self.assertNotIn("[2:v]", graph)
        self.assertIn(
            "[v0][v1]xfade=transition=fadeblack:duration=0.400:offset=3.600[vx]", graph
        )
        self.assertIn("[0:a]aresample=48000,asetpts=PTS-STARTPTS[a0]", graph)
        self.assertIn("[a0][a1]acrossfade=d=0.400:c1=tri:c2=tri[ax]", graph)
        self.assertIn("[vx]fps=30,settb=AVTB,setpts=PTS-STARTPTS,format=yuv420p[v]", graph)

    def test_stitch_commands_join_pairwise_instead_of_one_graph(self):
        plan = [
            ASM.Segment(kind="title", name="seg_00.mp4", duration=4.0),
            ASM.Segment(kind="section", name="seg_01.mp4", duration=2.2),
            ASM.Segment(kind="clip", name="seg_02.mp4", duration=6.0),
        ]
        commands = ASM.stitch_commands(
            fake_toolchain(),
            plan,
            [4.0, 2.2, 6.0],
            0.4,
            Path("/out/highlights.mp4"),
        )
        self.assertEqual([c.label for c in commands], ["join_01.mp4", "highlights.mp4"])
        self.assertEqual(commands[0].argv.count("-i"), 2)
        self.assertIn("join_01.mp4", commands[1].argv)
        self.assertIn("offset=3.600", " ".join(commands[0].argv))
        self.assertIn("offset=5.400", " ".join(commands[1].argv))
        # A 3-input chain is exactly what truncates the video track on FFmpeg 9.
        self.assertNotIn("seg_02.mp4", commands[0].argv)

    def test_single_segment_remuxes_without_xfade(self):
        commands = ASM.stitch_commands(
            fake_toolchain(),
            [ASM.Segment(kind="title", name="seg_00.mp4", duration=4.0)],
            [4.0],
            0.4,
            Path("/out/highlights.mp4"),
        )
        self.assertEqual(len(commands), 1)
        self.assertNotIn("xfade", " ".join(commands[0].argv))
        self.assertIn("seg_00.mp4", commands[0].argv)


class ChapterSummaryTests(unittest.TestCase):
    def test_format_timestamp_uses_nearest_second_and_hours_when_needed(self):
        self.assertEqual(ASM.format_timestamp(0), "0:00")
        self.assertEqual(ASM.format_timestamp(3.6), "0:04")
        self.assertEqual(ASM.format_timestamp(94.2), "1:34")
        self.assertEqual(ASM.format_timestamp(3600), "1:00:00")
        self.assertEqual(ASM.format_timestamp(float("nan")), "0:00")

    def test_segment_start_times_subtract_each_overlap(self):
        self.assertEqual(ASM.segment_start_times([], 0.4), [])
        self.assertEqual(ASM.segment_start_times([4.0], 0.4), [0.0])
        starts = ASM.segment_start_times([4.0, 2.2, 6.0], 0.4)
        self.assertEqual(starts, [0.0, 3.6, 5.4])

    def test_chapter_summary_lists_title_each_clip_and_end(self):
        clip_a = ASM.Clip(Path("/a.mp4"), "Kailtyn C", "Link overlays on shared documents")
        clip_b = ASM.Clip(Path("/b.mov"), "Brittney Marimow", "Custom footer rows")
        plan = [
            ASM.Segment(kind="title", name="seg_00.mp4", duration=4.0),
            ASM.Segment(kind="section", name="seg_01.mp4", duration=2.2, clip_index=0, clip=clip_a),
            ASM.Segment(kind="clip", name="seg_02.mp4", duration=87.4, clip_index=0, clip=clip_a),
            ASM.Segment(kind="section", name="seg_03.mp4", duration=2.2, clip_index=1, clip=clip_b),
            ASM.Segment(kind="clip", name="seg_04.mp4", duration=118.8, clip_index=1, clip=clip_b),
            ASM.Segment(kind="end", name="seg_05.mp4", duration=2.0),
        ]
        durations = [s.duration for s in plan]
        manifest = ASM.Manifest(title="Brad Highlights", date="2026-09-11", clips=[clip_a, clip_b])
        text = ASM.chapter_summary(manifest, plan, durations)
        self.assertEqual(
            text,
            "Brad Highlights — 3:35\n"
            "0:00  Title\n"
            "0:04  Link overlays on shared documents — Kailtyn C\n"
            "1:32  Custom footer rows — Brittney Marimow\n"
            "3:33  End\n",
        )


def capable_ffmpeg() -> str | None:
    """The first `drawtext`-capable FFmpeg on this machine, or None."""
    for candidate in (*ASM.KEG_FFMPEG_PATHS, shutil.which("ffmpeg")):
        if candidate and Path(candidate).is_file() and "drawtext" in ASM.probe_filters(candidate):
            return candidate
    return None


def usable_fonts() -> bool:
    try:
        ASM.resolve_fonts(toolchain_args(), env={})
    except ASM.ToolchainError:
        return False
    return True


CAPABLE_FFMPEG = capable_ffmpeg()
INTEGRATION_READY = bool(CAPABLE_FFMPEG) and usable_fonts()


class DryRunTests(unittest.TestCase):
    """Design test 16."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.addCleanup(self.tmp.cleanup)
        self.bold, self.regular = stub_fonts(self.root / "fonts")
        self.ffmpeg = stub_ffmpeg(self.root / "bin", drawtext=True)
        self.clips = []
        for name in ("a.mp4", "b.mov"):
            path = self.root / name
            path.write_bytes(b"fake")
            self.clips.append(path)
        self.output_dir = self.root / "project"
        self.manifest_path = self.root / "manifest.json"
        self.manifest_path.write_text(
            json.dumps(good_manifest(self.clips)), encoding="utf-8"
        )
        self.env = {
            "TPM_HIGHLIGHTS_FFMPEG": str(self.ffmpeg),
            "TPM_HIGHLIGHTS_FFPROBE": str(self.ffmpeg.parent / "ffprobe"),
            "TPM_HIGHLIGHTS_FONT_BOLD": self.bold,
            "TPM_HIGHLIGHTS_FONT_REGULAR": self.regular,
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
        self.original_probe = ASM.probe_clip
        ASM.probe_clip = lambda tc, clip, **kwargs: ASM.parse_probe_payload(payload)
        self.addCleanup(setattr, ASM, "probe_clip", self.original_probe)

    def test_dry_run_prints_every_command_and_writes_nothing(self):
        out: list[str] = []
        code = ASM.main(
            [
                "--manifest", str(self.manifest_path),
                "--output-dir", str(self.output_dir),
                "--dry-run",
            ],
            env=self.env,
            out=out.append,
        )
        self.assertEqual(code, 0)
        report = "\n".join(out)
        self.assertIn("dry run", report)
        for name in (f"seg_{i:02d}.mp4" for i in range(6)):
            self.assertIn(name, report)
        self.assertIn("xfade=transition=fadeblack", report)
        self.assertIn("Chapters", report)
        self.assertIn("0:00  Title", report)
        self.assertIn("highlights.mp4", report)
        # 6 segment renders plus 5 pairwise stitches.
        self.assertEqual(report.count("-filter_complex"), 11)
        self.assertFalse(self.output_dir.exists())

    def test_dry_run_timeline_matches_the_segment_math(self):
        out: list[str] = []
        ASM.main(
            [
                "--manifest", str(self.manifest_path),
                "--output-dir", str(self.output_dir),
                "--dry-run",
            ],
            env=self.env,
            out=out.append,
        )
        # 4.0 + 2.2 + 6.0 + 2.2 + 6.0 + 2.0 = 22.4, less 5 x 0.4 transitions.
        self.assertIn("total 20.40s", "\n".join(out))

    def test_existing_output_stops_the_run_before_any_render(self):
        self.output_dir.mkdir(parents=True)
        (self.output_dir / "highlights.mp4").write_bytes(b"old")
        code, stderr = quiet_main(
            [
                "--manifest", str(self.manifest_path),
                "--output-dir", str(self.output_dir),
                "--dry-run",
            ],
            env=self.env,
            out=lambda _line: None,
        )
        self.assertEqual(code, ASM.EXIT_MANIFEST)
        self.assertIn("--force", stderr)

    def test_dry_run_is_not_refused_by_a_leftover_build_dir(self):
        (self.output_dir / "build").mkdir(parents=True)
        out: list[str] = []
        code = ASM.main(
            [
                "--manifest", str(self.manifest_path),
                "--output-dir", str(self.output_dir),
                "--dry-run",
            ],
            env=self.env,
            out=out.append,
        )
        self.assertEqual(code, 0, "\n".join(out))
        self.assertIn("dry run", "\n".join(out))

    def test_invalid_manifest_exits_three_with_every_problem(self):
        broken = self.root / "broken.json"
        broken.write_text(
            json.dumps(
                {
                    "title": "",
                    "date": "nope",
                    "clips": [{"file": str(self.clips[0]), "created_by": "", "about": ""}],
                }
            ),
            encoding="utf-8",
        )
        code, stderr = quiet_main(
            ["--manifest", str(broken), "--validate-only"],
            env=self.env,
            out=lambda _line: None,
        )
        self.assertEqual(code, ASM.EXIT_MANIFEST)
        self.assertIn("title is required", stderr)
        self.assertIn("date must be YYYY-MM-DD", stderr)
        self.assertIn("created_by is required", stderr)
        self.assertIn("about is required", stderr)

    def test_validate_only_enforces_the_clip_duration_rule(self):
        ASM.probe_clip = lambda tc, clip, **kwargs: ASM.ClipInfo(
            duration=0.5, has_audio=True, width=1920, height=1080
        )
        code, stderr = quiet_main(
            ["--manifest", str(self.manifest_path), "--validate-only"],
            env=self.env,
            out=lambda _line: None,
        )
        self.assertEqual(code, ASM.EXIT_MANIFEST)
        self.assertIn("too short", stderr)

    def test_validate_only_says_so_when_it_could_not_check_durations(self):
        def no_toolchain(*_args, **_kwargs):
            raise ASM.ToolchainError("no ffmpeg here")

        original = ASM.resolve_toolchain
        ASM.resolve_toolchain = no_toolchain
        self.addCleanup(setattr, ASM, "resolve_toolchain", original)
        out: list[str] = []
        code = ASM.main(
            ["--manifest", str(self.manifest_path), "--validate-only"],
            env=self.env,
            out=out.append,
        )
        self.assertEqual(code, 0)
        self.assertIn("clip durations not checked", "\n".join(out))

    def test_validate_only_accepts_a_good_manifest(self):
        out: list[str] = []
        code = ASM.main(
            ["--manifest", str(self.manifest_path), "--validate-only"],
            env=self.env,
            out=out.append,
        )
        self.assertEqual(code, 0)
        self.assertIn("manifest OK", out)


class SegmentTextTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.addCleanup(self.tmp.cleanup)
        clip = self.root / "a.mp4"
        clip.write_bytes(b"fake")
        self.manifest, errors = ASM.validate_manifest(good_manifest([clip]))
        self.assertEqual(errors, [])
        self.plan = ASM.build_segment_plan(
            self.manifest,
            [ASM.ClipInfo(duration=7.0, has_audio=True, width=1920, height=1080)],
        )

    def test_every_referenced_textfile_has_content(self):
        texts = ASM.segment_texts(self.manifest, self.plan)
        for segment in self.plan:
            graph = ASM.segment_graph(segment, self.manifest)
            for name in re.findall(r"textfile=(\S+?):", graph):
                self.assertIn(name, texts, f"{segment.name} references an unwritten {name}")

    def test_attribution_is_rendered_as_created_by(self):
        texts = ASM.segment_texts(self.manifest, self.plan)
        self.assertEqual(texts["t_sec_01_by.txt"], "Created by Dana Reyes 0")
        self.assertEqual(texts["t_lt_01_by.txt"], "Created by Dana Reyes 0")

    def test_lower_thirds_off_does_not_write_callout_textfiles(self):
        self.manifest.lower_thirds = False
        texts = ASM.segment_texts(self.manifest, self.plan)
        self.assertNotIn("t_lt_01_about.txt", texts)
        self.assertNotIn("t_lt_01_by.txt", texts)
        graph = ASM.segment_graph(
            [s for s in self.plan if s.kind == "clip"][0], self.manifest
        )
        self.assertNotIn("textfile=", graph)


@unittest.skipUnless(
    INTEGRATION_READY,
    "needs a drawtext-capable FFmpeg and a usable font (brew install ffmpeg-full)",
)
class IntegrationTests(unittest.TestCase):
    """Design test 17: two synthetic clips assemble into a real highlights.mp4."""

    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.root = Path(cls.tmp.name)
        cls.ffprobe = str(Path(CAPABLE_FFMPEG).with_name("ffprobe"))
        cls.clips = []
        for index in range(2):
            path = cls.root / f"clip{index}.mp4"
            subprocess.run(
                [
                    CAPABLE_FFMPEG, "-y", "-hide_banner", "-loglevel", "error", "-nostdin",
                    "-f", "lavfi", "-i", "testsrc2=size=1280x720:rate=30:duration=3",
                    "-f", "lavfi", "-i", f"sine=frequency={330 + index * 110}:duration=3",
                    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "ultrafast",
                    "-c:a", "aac", "-shortest", str(path),
                ],
                check=True,
                capture_output=True,
            )
            cls.clips.append(path)

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def probe(self, path: Path) -> dict:
        proc = subprocess.run(
            [
                self.ffprobe, "-hide_banner", "-loglevel", "error",
                "-show_streams", "-show_format", "-of", "json", str(path),
            ],
            check=True,
            capture_output=True,
            text=True,
        )
        return json.loads(proc.stdout)

    def test_two_clips_assemble_into_a_branded_reel(self):
        project = self.root / "project"
        manifest_path = self.root / "manifest.json"
        manifest_path.write_text(
            json.dumps(
                good_manifest(
                    self.clips,
                    # Punctuation that would break an inline `text=` graph or trip
                    # drawtext's `%` expansion.
                    title="Integration Reel: 100% done, Sam's take \\ [v2]",
                    date="2026-09-10",
                )
            ),
            encoding="utf-8",
        )
        out: list[str] = []
        code = ASM.main(
            [
                "--manifest", str(manifest_path),
                "--output-dir", str(project),
                "--ffmpeg", CAPABLE_FFMPEG,
                "--keep-intermediates",
            ],
            env=dict(os.environ),
            out=out.append,
        )
        self.assertEqual(code, 0, "\n".join(out))

        output = project / "highlights.mp4"
        self.assertTrue(output.is_file())
        self.assertEqual(out[-1], str(output))
        summary = project / "summary.txt"
        self.assertTrue(summary.is_file())
        rundown = summary.read_text(encoding="utf-8")
        self.assertIn("Title", rundown)
        self.assertIn("Dana Reyes", rundown)
        self.assertIn("End", rundown)
        self.assertIn(rundown.strip().splitlines()[0], "\n".join(out))
        self.assertTrue((project / "build-log.txt").is_file())
        self.assertTrue((project / "manifest.json").is_file())
        self.assertTrue((project / "build" / "seg_00.mp4").is_file())

        log = (project / "build-log.txt").read_text(encoding="utf-8")
        self.assertIn("filter_complex", log)
        self.assertIn("seg_05.mp4", log)

        data = self.probe(output)
        video = next(s for s in data["streams"] if s["codec_type"] == "video")
        audio = next(s for s in data["streams"] if s["codec_type"] == "audio")
        self.assertEqual((video["width"], video["height"]), (1920, 1080))
        self.assertEqual(video["pix_fmt"], "yuv420p")
        self.assertEqual(video["r_frame_rate"], "30/1")

        # 4.0 + 2.2 + 3.0 + 2.2 + 3.0 + 2.0, less five 0.4 s transitions.
        expected = ASM.total_duration([4.0, 2.2, 3.0, 2.2, 3.0, 2.0], 0.4)
        self.assertAlmostEqual(float(data["format"]["duration"]), expected, delta=0.3)
        # Regression: mismatched xfade timebases truncated video while audio ran
        # on. Both streams must cover the whole reel.
        self.assertAlmostEqual(float(video["duration"]), expected, delta=0.3)
        self.assertAlmostEqual(float(audio["duration"]), expected, delta=0.3)

    def test_a_relative_output_dir_renders_to_the_callers_cwd(self):
        # Regression: FFmpeg runs with cwd=build/, so a relative --output-dir used
        # to be re-interpreted there. Every segment encoded, then the stitch died
        # with "No such file or directory" — or worse, wrote the reel inside build/
        # where the cleanup deleted it.
        workdir = self.root / "relative-cwd"
        workdir.mkdir()
        manifest_path = workdir / "manifest.json"
        manifest_path.write_text(json.dumps(good_manifest(self.clips[:1])), encoding="utf-8")

        cwd = os.getcwd()
        os.chdir(workdir)
        self.addCleanup(os.chdir, cwd)

        out: list[str] = []
        code = ASM.main(
            [
                "--manifest", "manifest.json",
                "--output-dir", "reel-out",
                "--ffmpeg", CAPABLE_FFMPEG,
            ],
            env=dict(os.environ),
            out=out.append,
        )
        self.assertEqual(code, 0, "\n".join(out))

        printed = Path(out[-1])
        self.assertTrue(printed.is_absolute())
        self.assertTrue(printed.is_file(), f"stdout pointed at a missing file: {printed}")
        # .resolve() on both sides: macOS reports cwd as /private/var/… while the
        # tempdir handle is /var/….
        self.assertEqual(printed.resolve(), (workdir / "reel-out" / "highlights.mp4").resolve())
        self.assertFalse((workdir / "reel-out" / "build").exists())

    def test_retrying_after_a_failed_render_needs_no_force(self):
        # Reproduce the state an exit-4 render leaves behind — build/ with partial
        # segments and the manifest render() wrote before encoding, but no reel —
        # then re-run exactly as the user would.
        output_dir = self.root / "retry"
        (output_dir / "build").mkdir(parents=True)
        (output_dir / "build" / "seg_00.mp4").write_bytes(b"truncated")
        manifest_path = self.root / "retry-source.json"
        payload = good_manifest(self.clips[:1])
        manifest_path.write_text(json.dumps(payload), encoding="utf-8")
        shutil.copyfile(manifest_path, output_dir / "manifest.json")

        out: list[str] = []
        code = ASM.main(
            [
                "--manifest", str(manifest_path),
                "--output-dir", str(output_dir),
                "--ffmpeg", CAPABLE_FFMPEG,
            ],
            env=dict(os.environ),
            out=out.append,
        )
        self.assertEqual(code, 0, "\n".join(out))
        self.assertTrue((output_dir / "highlights.mp4").is_file())
        # The leftover build/ predated this run, so reclaim leaves it. A build/
        # this run created would have been removed.
        self.assertTrue((output_dir / "build").is_dir())

    def test_existing_output_is_only_replaced_with_force(self):
        project = self.root / "guard"
        project.mkdir()
        (project / "highlights.mp4").write_bytes(b"old")
        manifest_path = self.root / "guard.json"
        manifest_path.write_text(json.dumps(good_manifest(self.clips[:1])), encoding="utf-8")
        code, _ = quiet_main(
            [
                "--manifest", str(manifest_path),
                "--output-dir", str(project),
                "--ffmpeg", CAPABLE_FFMPEG,
                "--dry-run",
            ],
            env=dict(os.environ),
            out=lambda _line: None,
        )
        self.assertEqual(code, ASM.EXIT_MANIFEST)


if __name__ == "__main__":
    unittest.main()
