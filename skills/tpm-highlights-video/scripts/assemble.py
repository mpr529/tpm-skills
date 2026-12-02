#!/usr/bin/env python3
"""Assemble a Workiva-branded motion highlights reel from a manifest of local clips.

Standard library only. The agent writes `manifest.json`; this script validates it,
probes the clips with ffprobe, prepares audio and stills with FFmpeg, writes a
HyperFrames composition (HTML + GSAP, drawn in code), optionally synthesizes a
music bed in Node, and renders the reel with `npx hyperframes`.

    python3 assemble.py --manifest PATH [--dry-run|--validate-only|--check|--install [--dry-run]|--list-clips DIR]

Exit codes: 0 success, 1 internal error, 2 toolchain unusable, 3 invalid manifest,
4 render failure.
"""

from __future__ import annotations

import argparse
import html
import importlib.util
import json
import math
import os
import re
import shutil
import subprocess
import sys
import tempfile
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path

VERSION = "2.0.0"
GENERATED_BY = f"tpm-highlights-video {VERSION}"
SCHEMA_VERSION = 2

EXIT_OK = 0
EXIT_INTERNAL = 1
EXIT_TOOLCHAIN = 2
EXIT_MANIFEST = 3
EXIT_RENDER = 4

HYPERFRAMES_VERSION = "0.8.81"
NODE_MIN_MAJOR = 22

HERE = Path(__file__).resolve().parent
REFERENCES = HERE.parent / "references"
COMPOSITION_SRC = REFERENCES / "composition"
BRAND_DIR = REFERENCES / "brand"
SYNTH_SCRIPT = HERE / "synth.mjs"
SETUP_SCRIPT = HERE / "setup.py"

_SETUP_SPEC = importlib.util.spec_from_file_location("tpm_highlights_setup", SETUP_SCRIPT)
SETUP = importlib.util.module_from_spec(_SETUP_SPEC)
_SETUP_SPEC.loader.exec_module(SETUP)

GSAP_FILE = ("gsap", "dist/gsap.min.js")
FONT_PACKAGE = "@fontsource/source-sans-3"

CANVAS_W = 1920
CANVAS_H = 1080
FPS = 30
SAMPLE_RATE = 48000

SECONDS_PER_MINUTE = 60
BPM = 120
BEAT_SECONDS = float(SECONDS_PER_MINUTE) / BPM

THEMES = ("light", "dark")
QUALITIES = ("draft", "delivery")

CLIP_EXTENSIONS = frozenset({".mp4", ".mov", ".m4v", ".webm", ".mkv"})
MIN_CLIP_SECONDS = 1.0
MAX_TITLE_CHARS = 120
MAX_CREATED_BY_CHARS = 80
MAX_ABOUT_CHARS = 240
MAX_SLUG_CHARS = 64

DEFAULT_OUTPUT_NAME = "highlights.mp4"

PILL_MAX_CHARS = 30
MAX_PILLS = 12
MAX_WALL_CARDS = 12

WEIGHT_REGULAR = 400
WEIGHT_SEMIBOLD = 600
WEIGHT_HEAVY = 900
ADELLE_FACES = (
    ("AdelleSans-Regular.woff2", WEIGHT_REGULAR),
    ("AdelleSans-Heavy.woff2", WEIGHT_HEAVY),
)
FALLBACK_FACES = (
    ("source-sans-3-latin-400-normal.woff2", WEIGHT_REGULAR),
    ("source-sans-3-latin-600-normal.woff2", WEIGHT_SEMIBOLD),
    ("source-sans-3-latin-900-normal.woff2", WEIGHT_HEAVY),
)

SECONDS_PER_HOUR = 3600
TIME_DECIMALS = 3
ERROR_TAIL_LINES = 3
BUILD_LOG_TAIL_LINES = 16
MAX_LISTED_MESSAGES = 20
MAX_LOG_CHARS = 2000
WARNING_PREFIX = "WARNING: "
WARNING_PREFIX_LEN = len(WARNING_PREFIX)
ROUND_HALF_UP = 0.5
BEAT_EPSILON = 1e-9
DURATION_TOLERANCE_SECONDS = 0.25
LOUDNESS_TOLERANCE_LU = 3
TRIM_TOLERANCE_SECONDS = 0.05

INSTALL_BLOCK = """\
  Node.js 22+:
    macOS (Homebrew):   brew install node
    Linux (nvm):        nvm install 22
    Windows (winget):   winget install --id OpenJS.NodeJS.LTS -e
  FFmpeg + ffprobe:
    macOS (Homebrew):   brew install ffmpeg
    Debian / Ubuntu:    sudo apt-get install -y ffmpeg
    Fedora / RHEL:      sudo dnf install -y ffmpeg
    Windows (winget):   winget install --id Gyan.FFmpeg -e
  HyperFrames (no global install; runs through npx):
    npx -y hyperframes@{version} --version
    npx -y hyperframes@{version} browser ensure

  `assemble.py --install --dry-run` prints what `--install` would run. With the
  user's go-ahead, `assemble.py --install` installs only what is missing and stops
  before anything that needs administrator rights (sudo)."""


class AssembleError(Exception):
    """Base class for expected failures that map onto a documented exit code."""

    exit_code = EXIT_INTERNAL


class ToolchainError(AssembleError):
    exit_code = EXIT_TOOLCHAIN


class ManifestError(AssembleError):
    exit_code = EXIT_MANIFEST


class RenderError(AssembleError):
    exit_code = EXIT_RENDER


@dataclass(frozen=True)
class MediaTools:
    ffmpeg: str
    ffprobe: str
    version: str


@dataclass(frozen=True)
class RenderTools:
    node: str
    node_version: str
    npx: str
    registry: str | None
    doctor: tuple[tuple[str, bool, str], ...] = ()
    npm: str = "npm"


@dataclass(frozen=True)
class Toolchain:
    media: MediaTools
    render: RenderTools

    @property
    def ffmpeg(self) -> str:
        return self.media.ffmpeg

    @property
    def ffprobe(self) -> str:
        return self.media.ffprobe


VERSION_RE = re.compile(r"ffmpeg version (\S+)")
NODE_VERSION_RE = re.compile(r"v?(\d+)\.(\d+)\.(\d+)")

# `hyperframes doctor` also reports optional extras (TTS, MusicGen, Docker). The
# reel needs only these.
REQUIRED_DOCTOR_CHECKS = ("Node.js", "FFmpeg", "FFprobe", "Chrome")


def install_help(reason: str, *, found: str, needed: str) -> str:
    return (
        f"tpm-highlights-video: {reason}\n\n"
        f"  Found:   {found}\n"
        f"  Needed:  {needed}\n\n"
        f"{INSTALL_BLOCK.format(version=HYPERFRAMES_VERSION)}"
    )


def _absolute(path) -> str:
    """Make a path cwd-independent without canonicalizing symlinks.

    FFmpeg and HyperFrames run with `cwd` set inside the build directory, so any
    path that reaches an argv must be absolute before it gets there.
    """
    return os.path.abspath(os.path.expanduser(str(path)))


def _first_existing(paths) -> str | None:
    for entry in paths:
        if entry and Path(entry).expanduser().is_file():
            return _absolute(entry)
    return None


def ffmpeg_version(ffmpeg: str, *, runner=None) -> str:
    runner = subprocess.run if runner is None else runner
    try:
        proc = runner(
            [ffmpeg, "-hide_banner", "-version"], capture_output=True, text=True, check=False
        )
    except OSError:
        return "unknown"
    match = VERSION_RE.search(proc.stdout or "")
    return match.group(1) if match else "unknown"


def resolve_media_tools(args, *, env=None, which=None, version_probe=None) -> MediaTools:
    """FFmpeg and ffprobe from the flag, the environment, or PATH. Any build works."""
    env = os.environ if env is None else env
    which = shutil.which if which is None else which
    version_probe = ffmpeg_version if version_probe is None else version_probe

    ffmpeg = _first_existing(
        [getattr(args, "ffmpeg", None), env.get("TPM_HIGHLIGHTS_FFMPEG"), which("ffmpeg")]
    )
    if not ffmpeg:
        raise ToolchainError(
            install_help(
                "FFmpeg is missing.",
                found="no `ffmpeg` on PATH or via --ffmpeg",
                needed="`ffmpeg` and `ffprobe` (any recent build)",
            )
        )
    ffprobe = _first_existing(
        [
            getattr(args, "ffprobe", None),
            env.get("TPM_HIGHLIGHTS_FFPROBE"),
            str(Path(ffmpeg).with_name("ffprobe")),
            which("ffprobe"),
        ]
    )
    if not ffprobe:
        raise ToolchainError(
            install_help(
                "`ffprobe` is missing.",
                found=f"`ffmpeg` at {ffmpeg}, but no `ffprobe` beside it or on PATH",
                needed="`ffprobe` from the same FFmpeg build as `ffmpeg`",
            )
        )
    return MediaTools(ffmpeg=ffmpeg, ffprobe=ffprobe, version=version_probe(ffmpeg))


def node_version(node: str, *, runner=None) -> tuple[int, int, int] | None:
    runner = subprocess.run if runner is None else runner
    try:
        proc = runner([node, "-v"], capture_output=True, text=True, check=False)
    except OSError:
        return None
    match = NODE_VERSION_RE.search(proc.stdout or "")
    if not match:
        return None
    return tuple(int(part) for part in match.groups())


def npm_registry(args, env) -> str | None:
    """Registry override for the npm and npx calls only. Never touches the user's npm config."""
    return getattr(args, "npm_registry", None) or env.get("TPM_HIGHLIGHTS_NPM_REGISTRY") or None


def hyperframes_argv(render: RenderTools, *rest: str) -> list[str]:
    argv = [render.npx, "-y"]
    if render.registry:
        argv += ["--registry", render.registry]
    argv.append(f"hyperframes@{HYPERFRAMES_VERSION}")
    return argv + list(rest)


def extract_json_report(output: str) -> dict | None:
    """The JSON object a HyperFrames `--json` command printed, or `None` if there is none.

    HyperFrames can print status lines ahead of the report (for example a notice
    about an HEVC recording), so the whole stdout is not valid JSON. The report
    starts at the first line whose first character is `{`; indented braces belong
    to a report that is already open and are never a start. Text after it is ignored.
    """
    decoder = json.JSONDecoder()
    offset = 0
    for line in output.splitlines(keepends=True):
        if line.startswith("{"):
            try:
                data, _ = decoder.raw_decode(output, offset)
            except ValueError:
                data = None
            if isinstance(data, dict):
                return data
        offset += len(line)
    return None


def parse_doctor(payload: str) -> tuple[tuple[str, bool, str], ...]:
    """Required checks from `hyperframes doctor --json` as `(name, ok, detail)`."""
    data = extract_json_report(payload)
    if data is None:
        return ()
    checks = {c.get("name"): c for c in data.get("checks") or [] if isinstance(c, dict)}
    rows = []
    for name in REQUIRED_DOCTOR_CHECKS:
        check = checks.get(name)
        if check is None:
            rows.append((name, False, "not reported by hyperframes doctor"))
        else:
            rows.append(
                (name, bool(check.get("ok")), str(check.get("detail") or check.get("hint") or ""))
            )
    return tuple(rows)


def resolve_render_tools(
    args, *, env=None, which=None, runner=None, run_doctor=True
) -> RenderTools:
    """Node 22+, npx, and a HyperFrames install whose doctor passes the required checks."""
    env = os.environ if env is None else env
    which = shutil.which if which is None else which
    runner = subprocess.run if runner is None else runner

    node = _first_existing([env.get("TPM_HIGHLIGHTS_NODE"), which("node")])
    if not node:
        raise ToolchainError(
            install_help(
                "Node.js is missing.",
                found="no `node` on PATH",
                needed=f"Node.js {NODE_MIN_MAJOR}+",
            )
        )
    version = node_version(node, runner=runner)
    if version is None or version[0] < NODE_MIN_MAJOR:
        shown = "unknown" if version is None else ".".join(str(v) for v in version)
        raise ToolchainError(
            install_help(
                "Node.js is too old for HyperFrames.",
                found=f"{node} (v{shown})",
                needed=f"Node.js {NODE_MIN_MAJOR}+",
            )
        )
    npx = _first_existing([str(Path(node).with_name("npx")), which("npx")])
    if not npx:
        raise ToolchainError(
            install_help(
                "`npx` is missing.",
                found=f"`node` at {node}, but no `npx`",
                needed="npx (ships with Node.js)",
            )
        )
    npm = SETUP.find_npm(node, which=which)
    if not npm:
        raise ToolchainError(
            install_help(
                "`npm` is missing.",
                found=f"`node` at {node}, but no `npm`",
                needed="npm (ships with Node.js)",
            )
        )
    render = RenderTools(
        node=node,
        node_version=".".join(str(v) for v in version),
        npx=npx,
        registry=npm_registry(args, env),
        npm=npm,
    )
    if not run_doctor:
        return render

    proc = _run_quiet(runner, hyperframes_argv(render, "doctor", "--json"), cwd=neutral_cwd())
    if proc is None or not (proc.stdout or "").strip():
        tail = (
            ""
            if proc is None
            else SETUP.redact_urls(
                " ".join((proc.stderr or "").strip().splitlines()[-ERROR_TAIL_LINES:])
            )
        )
        raise ToolchainError(
            install_help(
                "HyperFrames could not be started through npx.",
                found=tail or "npx exited without output",
                needed=f"hyperframes@{HYPERFRAMES_VERSION} (downloaded by npx on first use)",
            )
            + _registry_hint(tail)
        )
    doctor = parse_doctor(proc.stdout)
    failing = [row for row in doctor if not row[1]]
    if failing or not doctor:
        found = (
            "; ".join(f"{name}: {detail}" for name, _, detail in failing)
            or "unreadable doctor output"
        )
        raise ToolchainError(
            install_help(
                "HyperFrames is installed but not ready.",
                found=found,
                needed="Node.js, FFmpeg, FFprobe, and Chrome all passing `hyperframes doctor`",
            )
        )
    return RenderTools(
        node=render.node,
        node_version=render.node_version,
        npx=render.npx,
        registry=render.registry,
        doctor=doctor,
        npm=render.npm,
    )


def _registry_hint(stderr_tail: str) -> str:
    if re.search(r"E401|E403|ENEEDAUTH|Incorrect or missing password", stderr_tail or ""):
        return (
            "\n\n  npm could not log in to your configured registry. Either refresh that\n"
            "  login, or re-run with --npm-registry https://registry.npmjs.org to fetch\n"
            "  HyperFrames and the build packages from the public registry for this\n"
            "  command only."
        )
    return ""


def neutral_cwd() -> str:
    """A working directory with no package.json above it.

    npm reads the nearest package.json even for `npx`, so running from inside a
    repo whose `devEngines` pins another package manager fails with
    EBADDEVENGINES. Toolchain npx calls therefore run from the temp dir.
    """
    return tempfile.gettempdir()


def _run_quiet(runner, argv, cwd=None):
    try:
        return runner(argv, capture_output=True, text=True, check=False, cwd=cwd)
    except OSError:
        return None


def resolve_toolchain(args, *, env=None, which=None, runner=None, version_probe=None) -> Toolchain:
    media = resolve_media_tools(args, env=env, which=which, version_probe=version_probe)
    render = resolve_render_tools(args, env=env, which=which, runner=runner)
    return Toolchain(media=media, render=render)


DEFAULT_TITLE_SECONDS = 5.0
DEFAULT_SECTION_SECONDS = 2.5
DEFAULT_LOWER_THIRD_IN = 0.6
DEFAULT_LOWER_THIRD_OUT = 5.0
DEFAULT_LOWER_THIRD_FADE = 0.3
DEFAULT_TRANSITION_SECONDS = 0.6
DEFAULT_END_SLATE_SECONDS = 5.0

SCHEMA_1_TITLE_SECONDS = 4.0
SCHEMA_1_SECTION_SECONDS = 2.2
SCHEMA_1_LOWER_THIRD_IN = 0.3
SCHEMA_1_LOWER_THIRD_OUT = 3.5
SCHEMA_1_LOWER_THIRD_FADE = 0.25
SCHEMA_1_TRANSITION_SECONDS = 0.4
SCHEMA_1_END_SLATE_SECONDS = 2.0

DEFAULT_TARGET_I = -16.0
DEFAULT_TARGET_TP = -1.5
DEFAULT_TARGET_LRA = 11.0
DEFAULT_FADE_SECONDS = 0.2

LOWER_THIRD_START_PAD = 0.1
LOWER_THIRD_END_PAD = 0.35
MIN_LOWER_THIRD_SECONDS = 0.8


@dataclass
class Timing:
    title_seconds: float = DEFAULT_TITLE_SECONDS
    section_seconds: float = DEFAULT_SECTION_SECONDS
    lower_third_in: float = DEFAULT_LOWER_THIRD_IN
    lower_third_out: float = DEFAULT_LOWER_THIRD_OUT
    lower_third_fade: float = DEFAULT_LOWER_THIRD_FADE
    transition_seconds: float = DEFAULT_TRANSITION_SECONDS
    end_slate_seconds: float = DEFAULT_END_SLATE_SECONDS

    def to_dict(self) -> dict:
        return {
            "title_seconds": self.title_seconds,
            "section_seconds": self.section_seconds,
            "lower_third_in": self.lower_third_in,
            "lower_third_out": self.lower_third_out,
            "lower_third_fade": self.lower_third_fade,
            "transition_seconds": self.transition_seconds,
            "end_slate_seconds": self.end_slate_seconds,
        }


def _copy_timing(source: Timing) -> Timing:
    timing = Timing()
    for key, value in source.to_dict().items():
        setattr(timing, key, value)
    return timing


SCHEMA_1_TIMING_DEFAULTS = Timing(
    title_seconds=SCHEMA_1_TITLE_SECONDS,
    section_seconds=SCHEMA_1_SECTION_SECONDS,
    lower_third_in=SCHEMA_1_LOWER_THIRD_IN,
    lower_third_out=SCHEMA_1_LOWER_THIRD_OUT,
    lower_third_fade=SCHEMA_1_LOWER_THIRD_FADE,
    transition_seconds=SCHEMA_1_TRANSITION_SECONDS,
    end_slate_seconds=SCHEMA_1_END_SLATE_SECONDS,
)


@dataclass
class AudioSettings:
    target_i: float = DEFAULT_TARGET_I
    target_tp: float = DEFAULT_TARGET_TP
    target_lra: float = DEFAULT_TARGET_LRA
    fade_seconds: float = DEFAULT_FADE_SECONDS

    def to_dict(self) -> dict:
        return {
            "target_i": self.target_i,
            "target_tp": self.target_tp,
            "target_lra": self.target_lra,
            "fade_seconds": self.fade_seconds,
        }


@dataclass
class Clip:
    file: Path
    created_by: str
    about: str
    trim_in: float | None = None
    trim_out: float | None = None
    pill: str = ""

    @property
    def pill_label(self) -> str:
        """Title-card pill text: the `pill` field, else an `about` line short enough to fit."""
        return self.pill or self.about

    def to_dict(self) -> dict:
        out = {"file": str(self.file), "created_by": self.created_by, "about": self.about}
        if self.pill:
            out["pill"] = self.pill
        if self.trim_in is not None:
            out["in"] = self.trim_in
        if self.trim_out is not None:
            out["out"] = self.trim_out
        return out


@dataclass(frozen=True)
class ClipInfo:
    duration: float
    has_audio: bool
    width: int
    height: int


@dataclass
class Manifest:
    title: str
    date: str
    clips: list[Clip]
    slug: str = ""
    schema_version: int = SCHEMA_VERSION
    timing: Timing = field(default_factory=Timing)
    audio: AudioSettings = field(default_factory=AudioSettings)
    title_card: bool = True
    lower_thirds: bool = True
    section_cards: bool = True
    theme: str = "light"
    music: bool = False
    clip_infos: list[ClipInfo] = field(default_factory=list)

    def to_dict(self) -> dict:
        return {
            "schema_version": SCHEMA_VERSION,
            "title": self.title,
            "date": self.date,
            "slug": self.slug,
            "generated_by": GENERATED_BY,
            "theme": self.theme,
            "music": self.music,
            "title_card": self.title_card,
            "lower_thirds": self.lower_thirds,
            "section_cards": self.section_cards,
            "clips": [clip.to_dict() for clip in self.clips],
            "timing": self.timing.to_dict(),
            "audio": self.audio.to_dict(),
        }


def clip_span(clip: Clip, info: ClipInfo) -> tuple[float, float]:
    """`(media_start, duration)` of the part of the recording that plays."""
    start = clip.trim_in or 0.0
    end = clip.trim_out if clip.trim_out is not None else info.duration
    return start, max(0.0, min(end, info.duration) - start)


def lower_third_window(playing: float, timing: Timing) -> tuple[float, float] | None:
    """On-screen window for a lower third, matching `lowerThirdWindow` in reel.js.

    Returns None when the clip is too short for a readable callout.
    """
    start = max(timing.lower_third_in, timing.transition_seconds / 2 + LOWER_THIRD_START_PAD)
    latest = playing - timing.transition_seconds / 2 - LOWER_THIRD_END_PAD
    end = min(timing.lower_third_out, latest)
    if end - start < MIN_LOWER_THIRD_SECONDS:
        return None
    return start, end


def _schema_version(raw: dict, errors: list[str]) -> int:
    schema_version = raw.get("schema_version", SCHEMA_VERSION)
    if (
        isinstance(schema_version, bool)
        or not isinstance(schema_version, int)
        or schema_version < 1
    ):
        errors.append("schema_version must be a positive integer")
        return SCHEMA_VERSION
    if schema_version > SCHEMA_VERSION:
        errors.append(
            f"schema_version {schema_version} is newer than this assembler "
            f"({SCHEMA_VERSION}) — upgrade tpm-highlights-video"
        )
    return schema_version


SLUG_STRIP_RE = re.compile(r"[^a-z0-9]+")


def _script_json(value) -> str:
    """JSON safe to drop into an inline <script>."""
    return (
        json.dumps(value)
        .replace("</", "<\\/")
        .replace("\u2028", "\\u2028")
        .replace("\u2029", "\\u2029")
    )


def slugify(text: str) -> str:
    slug = SLUG_STRIP_RE.sub("-", (text or "").lower()).strip("-")
    slug = (slug or "highlights")[:MAX_SLUG_CHARS].rstrip("-")
    return slug or "highlights"


def load_manifest(path: Path) -> dict:
    path = Path(path)
    if not path.is_file():
        raise ManifestError(f"tpm-highlights-video: manifest not found: {path}")
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        raise ManifestError(f"tpm-highlights-video: could not read {path}: {exc}") from exc
    if not isinstance(raw, dict):
        raise ManifestError(f"tpm-highlights-video: {path} must contain a JSON object")
    return raw


def _as_float(value, default: float) -> float:
    if isinstance(value, bool):
        return default
    try:
        result = float(value)
    except (TypeError, ValueError):
        return default
    return result if math.isfinite(result) else default


def _clean(value) -> str:
    return value.strip() if isinstance(value, str) else ""


def _as_bool(value, *, default: bool, field: str, errors: list[str]) -> bool:
    if value is None:
        return default
    if isinstance(value, bool):
        return value
    if isinstance(value, str):
        lowered = value.strip().lower()
        if lowered in ("true", "yes", "1", "on"):
            return True
        if lowered in ("false", "no", "0", "off"):
            return False
    errors.append(f"{field} must be true or false")
    return default


def _parse_timing(raw, errors: list[str], *, base: Timing | None = None) -> Timing:
    timing = _copy_timing(base) if base is not None else Timing()
    if raw is None:
        return timing
    if not isinstance(raw, dict):
        errors.append("timing must be an object")
        return timing
    for key in timing.to_dict():
        if key in raw:
            value = _as_float(raw[key], -1.0)
            if value <= 0:
                errors.append(f"timing.{key} must be a positive number")
            else:
                setattr(timing, key, value)
    if timing.lower_third_out <= timing.lower_third_in:
        errors.append("timing.lower_third_out must be greater than timing.lower_third_in")
    fade_window = timing.lower_third_out - timing.lower_third_in
    if timing.lower_third_fade > fade_window / 2:
        errors.append(
            "timing.lower_third_fade must fit twice inside "
            "timing.lower_third_out - timing.lower_third_in"
        )
    return timing


def _parse_audio(raw, errors: list[str]) -> AudioSettings:
    audio = AudioSettings()
    if raw is None:
        return audio
    if not isinstance(raw, dict):
        errors.append("audio must be an object")
        return audio
    for key in audio.to_dict():
        if key in raw:
            try:
                value = float(raw[key])
            except (TypeError, ValueError):
                errors.append(f"audio.{key} must be a number")
                continue
            if not math.isfinite(value):
                errors.append(f"audio.{key} must be a finite number")
                continue
            setattr(audio, key, value)
    if audio.fade_seconds <= 0:
        errors.append("audio.fade_seconds must be a positive number")
    if audio.target_lra <= 0:
        errors.append("audio.target_lra must be a positive number")
    return audio


def _parse_trim(entry: dict, label: str, errors: list[str]) -> tuple[float | None, float | None]:
    trims: dict[str, float | None] = {"in": None, "out": None}
    for key in trims:
        if entry.get(key) is None:
            continue
        value = _as_float(entry[key], -1.0)
        if value < 0:
            errors.append(f"{label}: {key} must be a number of seconds, 0 or more")
        else:
            trims[key] = value
    if trims["in"] is not None and trims["out"] is not None and trims["out"] <= trims["in"]:
        errors.append(f"{label}: out must be greater than in")
    return trims["in"], trims["out"]


def _validate_clips(raw_clips, errors: list[str], *, base_dir: Path | None, probe):
    """Return `(clips, infos)`; `infos` is empty unless a `probe` was supplied."""
    clips: list[Clip] = []
    infos: list[ClipInfo] = []
    if not isinstance(raw_clips, list) or not raw_clips:
        errors.append("at least one clip is required")
        return clips, infos

    for index, entry in enumerate(raw_clips, start=1):
        label = f"clip {index}"
        if not isinstance(entry, dict):
            errors.append(f"{label}: each clip must be an object")
            continue

        raw_file = _clean(entry.get("file"))
        created_by = _clean(entry.get("created_by"))
        about = _clean(entry.get("about"))
        trim_in, trim_out = _parse_trim(entry, label, errors)

        if not created_by:
            errors.append(f"{label}: created_by is required (who made this clip?)")
        elif len(created_by) > MAX_CREATED_BY_CHARS:
            errors.append(f"{label}: created_by must be {MAX_CREATED_BY_CHARS} characters or fewer")
        if not about:
            errors.append(f"{label}: about is required (what is this clip about?)")
        elif len(about) > MAX_ABOUT_CHARS:
            errors.append(f"{label}: about must be {MAX_ABOUT_CHARS} characters or fewer")
        pill = " ".join(_clean(entry.get("pill")).split())
        if len(pill) > PILL_MAX_CHARS:
            errors.append(
                f"{label}: pill is {len(pill)} characters; the title-card pill holds {PILL_MAX_CHARS} "
                "(ask for a shorter label)"
            )
        elif not pill and PILL_MAX_CHARS < len(about) <= MAX_ABOUT_CHARS:
            errors.append(
                f"{label}: about is {len(about)} characters, too long for its title-card pill — "
                f"ask for a pill label of {PILL_MAX_CHARS} characters or fewer"
            )

        if not raw_file:
            errors.append(f"{label}: file is required (path to the recording)")
            continue

        path = Path(raw_file).expanduser()
        if base_dir is not None:
            root = base_dir.resolve()
            candidate = path if path.is_absolute() else root / path
            try:
                path = candidate.resolve()
                path.relative_to(root)
            except ValueError:
                errors.append(f"{label}: file must stay inside the manifest directory ({path})")
                continue
        elif not path.is_absolute():
            path = path.resolve()
        if not path.exists():
            errors.append(f"{label}: file not found: {path}")
            continue
        if not path.is_file():
            errors.append(f"{label}: not a file: {path}")
            continue
        if path.suffix.lower() not in CLIP_EXTENSIONS:
            errors.append(
                f"{label}: unsupported file type {path.suffix or '(none)'} — "
                f"use one of {', '.join(sorted(CLIP_EXTENSIONS))}"
            )
            continue

        clip = Clip(
            file=path,
            created_by=created_by,
            about=about,
            trim_in=trim_in,
            trim_out=trim_out,
            pill=pill,
        )
        if probe is not None:
            try:
                info = probe(path)
            except AssembleError as exc:
                errors.append(f"{label}: {exc}")
                continue
            if trim_in is not None and trim_in >= info.duration:
                errors.append(
                    f"{label}: in ({trim_in:g}s) is past the end of the recording ({info.duration:g}s)"
                )
                continue
            if trim_out is not None and trim_out > info.duration + TRIM_TOLERANCE_SECONDS:
                errors.append(
                    f"{label}: out ({trim_out:g}s) is past the end of the recording ({info.duration:g}s)"
                )
                continue
            _, playing = clip_span(clip, info)
            if playing < MIN_CLIP_SECONDS:
                errors.append(
                    f"{label}: duration {playing:g}s is too short (minimum {MIN_CLIP_SECONDS:.1f}s)"
                )
                continue
            infos.append(info)

        clips.append(clip)
    if len(clips) > MAX_WALL_CARDS:
        errors.append(
            f"at most {MAX_WALL_CARDS} clips — the title pills and the end slate show each one"
        )
    return clips, infos


def validate_manifest(raw: dict, *, probe=None, base_dir: Path | None = None):
    """Return `(Manifest, errors)`, accumulating every problem in a single pass.

    Accepts schema 1 (the FFmpeg-era reel) and upgrades it in memory: theme
    defaults to light, music to off, and omitted timing keeps the v1 card lengths.
    """
    errors: list[str] = []

    schema_version = _schema_version(raw, errors)

    title = _clean(raw.get("title"))
    if not title:
        errors.append("title is required")
    elif len(title) > MAX_TITLE_CHARS:
        errors.append(f"title must be {MAX_TITLE_CHARS} characters or fewer")

    date = _clean(raw.get("date"))
    if not date:
        errors.append("date is required (YYYY-MM-DD)")
    else:
        try:
            datetime.strptime(date, "%Y-%m-%d")
        except ValueError:
            errors.append("date must be YYYY-MM-DD")

    timing = _parse_timing(
        raw.get("timing"), errors, base=SCHEMA_1_TIMING_DEFAULTS if schema_version == 1 else None
    )
    audio = _parse_audio(raw.get("audio"), errors)
    lower_thirds = _as_bool(
        raw.get("lower_thirds"), default=True, field="lower_thirds", errors=errors
    )
    section_cards = _as_bool(
        raw.get("section_cards"), default=True, field="section_cards", errors=errors
    )
    music = _as_bool(raw.get("music"), default=False, field="music", errors=errors)

    theme = raw.get("theme", "light")
    if not isinstance(theme, str) or theme.strip().lower() not in THEMES:
        errors.append(f"theme must be one of {', '.join(THEMES)}")
        theme = "light"
    theme = theme.strip().lower()

    clips, infos = _validate_clips(raw.get("clips"), errors, base_dir=base_dir, probe=probe)

    segment_seconds = [timing.end_slate_seconds, timing.title_seconds]
    if section_cards:
        segment_seconds.append(timing.section_seconds)
    segment_seconds += [clip_span(c, i)[1] for c, i in zip(clips, infos)]
    shortest = min(segment_seconds) if segment_seconds else 0.0
    if segment_seconds and timing.transition_seconds >= shortest:
        errors.append(
            f"timing.transition_seconds must be < {shortest:.1f} "
            "(the shortest segment it has to wipe across)"
        )
    if lower_thirds and infos:
        for index, (clip, info) in enumerate(zip(clips, infos), start=1):
            playing = clip_span(clip, info)[1]
            if lower_third_window(playing, timing) is None:
                errors.append(
                    f"clip {index}: {playing:g}s is too short for the lower third "
                    "(lengthen the clip or turn lower_thirds off)"
                )

    slug = slugify(_clean(raw.get("slug")) or title)

    manifest = Manifest(
        title=title,
        date=date,
        clips=clips,
        slug=slug,
        schema_version=schema_version,
        timing=timing,
        audio=audio,
        title_card=True,
        lower_thirds=lower_thirds,
        section_cards=section_cards,
        theme=theme,
        music=music,
        clip_infos=infos,
    )
    return manifest, errors


def resolve_output_dir(output_dir: str | None) -> Path:
    if output_dir:
        return Path(_absolute(output_dir))
    return Path(_absolute(Path.home() / "Desktop"))


def guard_existing_output(
    output_dir: Path, *, force: bool, output_name: str = DEFAULT_OUTPUT_NAME
) -> None:
    """Refuse to clobber an existing output file without `--force`."""
    if force:
        return
    if (output_dir / output_name).exists():
        raise ManifestError(
            f"tpm-highlights-video: {output_dir / output_name} already exists.\n\n"
            "  Re-run with --force to replace it, or pass a different --output-dir."
        )


@dataclass(frozen=True)
class Segment:
    kind: str
    start: float
    duration: float
    clip_index: int | None = None
    clip: Clip | None = None
    info: ClipInfo | None = None
    media_start: float = 0.0


def parse_probe_payload(payload: str) -> ClipInfo:
    try:
        data = json.loads(payload)
    except ValueError as exc:
        raise RenderError(f"ffprobe returned unreadable JSON: {exc}") from exc

    streams = data.get("streams") or []
    video = next((s for s in streams if s.get("codec_type") == "video"), None)
    has_audio = any(s.get("codec_type") == "audio" for s in streams)
    if video is None:
        raise RenderError("ffprobe found no video stream")

    duration = _as_float((data.get("format") or {}).get("duration"), 0.0)
    if duration <= 0:
        duration = _as_float(video.get("duration"), 0.0)
    if duration <= 0:
        for stream in streams:
            duration = _as_float(stream.get("duration"), 0.0)
            if duration > 0:
                break

    if duration <= 0:
        raise RenderError("ffprobe reported no duration")

    width = int(_as_float(video.get("width"), 0.0))
    height = int(_as_float(video.get("height"), 0.0))
    if width <= 0 or height <= 0:
        raise RenderError("ffprobe reported no video dimensions")

    return ClipInfo(
        duration=duration,
        has_audio=has_audio,
        width=width,
        height=height,
    )


def probe_clip(tools, clip: Path, *, runner=None) -> ClipInfo:
    runner = subprocess.run if runner is None else runner
    argv = [
        tools.ffprobe,
        "-hide_banner",
        "-loglevel",
        "error",
        "-show_streams",
        "-show_format",
        "-of",
        "json",
        str(clip),
    ]
    proc = runner(argv, capture_output=True, text=True, check=False)
    if proc.returncode != 0:
        tail = (proc.stderr or "").strip().splitlines()[-ERROR_TAIL_LINES:]
        raise RenderError(f"ffprobe failed for {clip}: {' '.join(tail) or 'no output'}")
    return parse_probe_payload(proc.stdout)


def snap_to_beat(seconds: float) -> float:
    """Round a card length up to a whole number of beats."""
    return math.ceil(seconds / BEAT_SECONDS - BEAT_EPSILON) * BEAT_SECONDS


def build_segment_plan(manifest: Manifest, infos: list[ClipInfo]) -> list[Segment]:
    """Back-to-back segments with absolute start times.

    Cuts are hidden under a brand-colour wipe instead of overlapping crossfades,
    so the reel is exactly as long as its segments added together.
    """
    if len(infos) != len(manifest.clips):
        raise AssembleError(
            f"tpm-highlights-video: internal error — {len(manifest.clips)} clips but "
            f"{len(infos)} probe results. Please report this."
        )
    timing = manifest.timing

    def card(seconds: float) -> float:
        return snap_to_beat(seconds) if manifest.music else seconds

    pieces: list[tuple] = [("title", card(timing.title_seconds), None, None, None, 0.0)]
    for index, (clip, info) in enumerate(zip(manifest.clips, infos)):
        if manifest.section_cards:
            pieces.append(("section", card(timing.section_seconds), index, clip, info, 0.0))
        media_start, playing = clip_span(clip, info)
        pieces.append(("clip", playing, index, clip, info, media_start))
    pieces.append(("end", card(timing.end_slate_seconds), None, None, None, 0.0))

    segments: list[Segment] = []
    running = 0.0
    for kind, duration, index, clip, info, media_start in pieces:
        segments.append(
            Segment(
                kind=kind,
                start=round(running, TIME_DECIMALS),
                duration=round(duration, TIME_DECIMALS),
                clip_index=index,
                clip=clip,
                info=info,
                media_start=round(media_start, TIME_DECIMALS),
            )
        )
        running += duration
    return segments


def total_duration(plan: list[Segment]) -> float:
    if not plan:
        return 0.0
    last = plan[-1]
    return round(last.start + last.duration, TIME_DECIMALS)


def format_timestamp(seconds: float) -> str:
    """Nearest-second timestamp: `m:ss`, or `h:mm:ss` past one hour."""
    if not math.isfinite(seconds) or seconds < 0:
        seconds = 0.0
    whole = int(seconds + ROUND_HALF_UP)
    hours, rem = divmod(whole, SECONDS_PER_HOUR)
    minutes, secs = divmod(rem, SECONDS_PER_MINUTE)
    if hours:
        return f"{hours}:{minutes:02d}:{secs:02d}"
    return f"{minutes}:{secs:02d}"


def chapter_summary(manifest: Manifest, plan: list[Segment]) -> str:
    """Plain-text rundown a TPM can paste into Slack. One chapter per clip."""
    lines = [f"{manifest.title} — {format_timestamp(total_duration(plan))}"]
    seen: set[int] = set()
    for segment in plan:
        stamp = format_timestamp(segment.start)
        if segment.kind == "title":
            lines.append(f"{stamp}  Title")
        elif segment.kind in ("section", "clip") and segment.clip is not None:
            if segment.clip_index in seen:
                continue
            seen.add(segment.clip_index)
            lines.append(f"{stamp}  {segment.clip.about} — {segment.clip.created_by}")
        elif segment.kind == "end":
            lines.append(f"{stamp}  End")
    return "\n".join(lines) + "\n"


def load_tokens(path: Path | None = None) -> dict:
    return json.loads((path or BRAND_DIR / "tokens.json").read_text(encoding="utf-8"))


def section_colour(tokens: dict, index: int) -> dict:
    """Primary brand colours in rotation, each with the toolkit's text colour for it."""
    sections = tokens["sections"]
    return sections[index % len(sections)]


def font_faces(fonts_dir: Path | None = None) -> list[tuple[str, int]]:
    """Adelle Sans when its files are present, otherwise Source Sans 3 from npm."""
    fonts_dir = fonts_dir or BRAND_DIR / "fonts"
    if all((fonts_dir / name).is_file() for name, _ in ADELLE_FACES):
        return list(ADELLE_FACES)
    return list(FALLBACK_FACES)


def display_date(date: str) -> str:
    """`2026-09-10` → `September 10, 2026`."""
    try:
        parsed = datetime.strptime(date, "%Y-%m-%d")
    except ValueError:
        return date
    return f"{parsed.strftime('%B')} {parsed.day}, {parsed.year}"


WALL_WIDTH_PX = 1700
WALL_HEIGHT_PX = 560
WALL_GAP_PX = 22
WALL_COPY_HEIGHT_PX = 72
WALL_MAX_COLUMNS = 6
WALL_MAX_CARD_WIDTH_PX = 560
CARD_ASPECT_W = 16
CARD_ASPECT_H = 9


def wall_layout(count: int) -> tuple[int, int]:
    """`(columns, card_width_px)` for the end-slate recap wall.

    Picks the fewest columns whose rows still fit the 560 px wall height, so a
    three-clip reel gets big cards and a twelve-clip reel still fits.
    """
    width, height, gap, copy_h = WALL_WIDTH_PX, WALL_HEIGHT_PX, WALL_GAP_PX, WALL_COPY_HEIGHT_PX
    count = max(1, min(count, MAX_WALL_CARDS))
    for columns in range(1, WALL_MAX_COLUMNS + 1):
        rows = math.ceil(count / columns)
        card_w = (width - gap * (columns - 1)) / columns
        card_h = card_w * CARD_ASPECT_H / CARD_ASPECT_W + copy_h
        if rows * card_h + gap * (rows - 1) <= height and card_w <= WALL_MAX_CARD_WIDTH_PX:
            return columns, int(card_w)
    columns = WALL_MAX_COLUMNS
    return columns, int((width - gap * (columns - 1)) / columns)


WORDMARK_VIEWBOX = "0 0 97 24"


def _e(text) -> str:
    return html.escape(str(text), quote=True)


def _words(text: str) -> str:
    """Wrap each word in a span so GSAP can stagger them in."""
    return " ".join(f'<span class="word">{_e(word)}</span>' for word in text.split())


FIT_TITLE = (104, 56, 360)
FIT_SECTION_ABOUT = (76, 44, 260)
FIT_LOWER_THIRD_ABOUT = (42, 30, 96)
FIT_END_TITLE = (72, 44, 170)
MAX_PROGRESS_DOTS = 24


def _fit(max_px: int, min_px: int, height_px: int) -> str:
    return f'data-fit data-fit-max="{max_px}" data-fit-min="{min_px}" data-fit-height="{height_px}"'


def _timed(segment: Segment) -> str:
    return f'data-start="{segment.start:.3f}" data-duration="{segment.duration:.3f}"'


def wordmark_path() -> str:
    svg = (BRAND_DIR / "workiva-wordmark.svg").read_text(encoding="utf-8")
    match = re.search(r'\sd="([^"]+)"', svg)
    if not match:
        raise AssembleError("tpm-highlights-video: brand/workiva-wordmark.svg has no path")
    return match.group(1)


def _wordmark(cls: str) -> str:
    return (
        f'<svg class="{cls}" viewBox="{WORDMARK_VIEWBOX}" aria-hidden="true">'
        f'<path pathLength="1" stroke-dasharray="1" d="{wordmark_path()}"/></svg>'
    )


TITLE_SHAPE_GEOMETRY = ((0, 560), (150, 420), (300, 500), (450, 340))


def title_markup(manifest: Manifest, segment: Segment, tokens: dict) -> str:
    shapes = []
    for index, (top, width) in enumerate(TITLE_SHAPE_GEOMETRY):
        colour = section_colour(tokens, index)["fill"]
        shapes.append(
            f'<span class="shape" style="top:{top}px;width:{width}px;background:{colour}"></span>'
        )
    pills = []
    for index, clip in enumerate(manifest.clips[:MAX_PILLS]):
        colour = section_colour(tokens, index)
        pills.append(
            f'<span class="pill"><span class="pill-num" style="background:{colour["fill"]};color:{colour["text"]}">'
            f"{index + 1:02d}</span>{_e(clip.pill_label)}</span>"
        )
    extra = len(manifest.clips) - MAX_PILLS
    if extra > 0:
        pills.append(f'<span class="pill">+{extra} more</span>')
    return f"""
      <section id="s-title" class="clip scene" {_timed(segment)}>
        <div class="fill"></div>
        <div class="shapes">{"".join(shapes)}</div>
        <div class="title-copy">
          {_wordmark("wordmark")}
          <span class="title-rule"></span>
          <h1 class="display title-text" {_fit(*FIT_TITLE)}>{_words(manifest.title)}</h1>
          <p class="title-date">{_e(display_date(manifest.date))}</p>
        </div>
        <div class="pills">{"".join(pills)}</div>
      </section>"""


def section_markup(manifest: Manifest, segment: Segment, tokens: dict) -> str:
    index = segment.clip_index or 0
    total = len(manifest.clips)
    colour = section_colour(tokens, index)
    dots = "".join(
        f'<span class="dot{" is-current" if i == index else ""}"></span>'
        for i in range(min(total, MAX_PROGRESS_DOTS))
    )
    return f"""
      <section id="s-sec-{index + 1:02d}" class="clip scene" {_timed(segment)} style="color:{colour["text"]}">
        <span class="section-block" style="background:{colour["fill"]}"></span>
        <div class="section-copy">
          <p class="section-counter"><span class="section-num">{index + 1:02d}</span><span class="section-of">/ {total:02d}</span></p>
          <h2 class="display section-about" {_fit(*FIT_SECTION_ABOUT)}>{_words(segment.clip.about)}</h2>
          <p class="section-by">Created by {_e(segment.clip.created_by)}</p>
          <div class="dots">{dots}</div>
        </div>
      </section>"""


def clip_markup(
    manifest: Manifest,
    segment: Segment,
    tokens: dict,
    *,
    video_src: str,
    audio_src: str | None,
    video_start: float | None = None,
) -> str:
    video_start = segment.media_start if video_start is None else video_start
    index = segment.clip_index or 0
    n = index + 1
    total = len(manifest.clips)
    colour = section_colour(tokens, index)
    audio = ""
    if audio_src:
        audio = f'<audio id="a-{n:02d}" src="{_e(audio_src)}" {_timed(segment)} data-volume="1"></audio>'
    lower_third = ""
    if manifest.lower_thirds:
        lower_third = f"""
          <div class="lt">
            <span class="lt-bar" style="background:{colour["fill"]}"></span>
            <div class="lt-body">
              <div class="lt-top">
                <h3 class="lt-about" {_fit(*FIT_LOWER_THIRD_ABOUT)}>{_e(segment.clip.about)}</h3>
                <p class="lt-counter">{n:02d} / {total:02d}</p>
              </div>
              <p class="lt-by">Created by {_e(segment.clip.created_by)}</p>
            </div>
          </div>"""
    progress = []
    for i in range(total):
        if i < index:
            fill = '<span class="progress-fill"></span>'
        elif i == index:
            fill = '<span class="progress-fill is-current"></span>'
        else:
            fill = ""
        progress.append(f'<span class="progress-seg">{fill}</span>')
    return f"""
      <section id="s-clip-{n:02d}" class="clip scene clip-bg" {_timed(segment)}><div class="fill"></div></section>
      <div class="vwrap" id="vw-{n:02d}">
        <video id="v-{n:02d}" src="{_e(video_src)}" {_timed(segment)} data-media-start="{video_start:.3f}" muted playsinline></video>
      </div>
      {audio}
      <section id="ov-{n:02d}" class="clip scene overlay" {_timed(segment)}>{lower_third}
        <div class="progress">{"".join(progress)}</div>
      </section>"""


def end_markup(manifest: Manifest, segment: Segment, stills: list[str]) -> str:
    cards = []
    for clip, still in list(zip(manifest.clips, stills))[:MAX_WALL_CARDS]:
        cards.append(
            f'<figure class="end-card"><img src="{_e(still)}" alt="" />'
            f'<figcaption class="end-card-copy"><p class="end-card-about">{_e(clip.about)}</p>'
            f'<p class="end-card-by">{_e(clip.created_by)}</p></figcaption></figure>'
        )
    columns, card_w = wall_layout(len(cards))
    return f"""
      <section id="s-end" class="clip scene" {_timed(segment)}>
        <div class="fill"></div>
        <div class="end-wall" style="grid-template-columns:repeat({columns},{card_w}px);justify-content:center">{"".join(cards)}</div>
        <div class="end-lockup">
          <div class="end-copy">
            <h2 class="display end-title" {_fit(*FIT_END_TITLE)}>{_words(manifest.title)}</h2>
            <p class="end-date">{_e(display_date(manifest.date))}</p>
          </div>
          {_wordmark("end-mark")}
        </div>
      </section>"""


def _wipe_colour(segment: Segment, tokens: dict, accent: str) -> str:
    if segment.kind in ("section", "clip") and segment.clip_index is not None:
        return section_colour(tokens, segment.clip_index)["fill"]
    return accent


def reel_plan(manifest: Manifest, plan: list[Segment], tokens: dict) -> dict:
    """The data `reel.js` builds the GSAP timeline from."""
    theme = tokens["themes"][manifest.theme]
    segments = []
    for segment in plan:
        entry = {
            "kind": segment.kind,
            "start": segment.start,
            "dur": segment.duration,
            "wipe": _wipe_colour(segment, tokens, theme["accent"]),
        }
        n = (segment.clip_index or 0) + 1
        if segment.kind == "title":
            entry["dom"] = "s-title"
        elif segment.kind == "section":
            entry["dom"] = f"s-sec-{n:02d}"
        elif segment.kind == "clip":
            entry["dom"] = f"s-clip-{n:02d}"
            entry["wrap"] = f"vw-{n:02d}"
            entry["overlay"] = f"ov-{n:02d}"
        else:
            entry["dom"] = "s-end"
        segments.append(entry)
    return {
        "id": "reel",
        "transition": manifest.timing.transition_seconds,
        "accent": theme["accent"],
        "lowerThird": {
            "in": manifest.timing.lower_third_in,
            "out": manifest.timing.lower_third_out,
        },
        "segments": segments,
    }


def theme_vars(tokens: dict, theme: str) -> str:
    values = tokens["themes"][theme]
    return "\n".join(
        f"        --{key.replace('_', '-')}: {value};" for key, value in values.items()
    )


def font_face_css(faces: list[tuple[str, int]]) -> str:
    return "\n".join(
        f"      @font-face {{ font-family: 'Brand Sans'; src: url('assets/fonts/{name}') format('woff2'); "
        f"font-weight: {weight}; font-style: normal; font-display: block; }}"
        for name, weight in faces
    )


@dataclass(frozen=True)
class ClipAssets:
    video: str
    audio: str | None
    still: str
    video_start: float | None = None


FALLBACK_SCORE_VOLUME = 0.6
MIN_SCORE_VOLUME = 0.05
VOLUME_DECIMALS = 3
DB_PER_DECADE = 20
DECIBEL_BASE = 10
TICK_OFFSET = 0.25
TITLE_CHIME_OFFSET = 0.95
END_THUD_OFFSET = 0.9
END_CHIME_OFFSET = 1.6


def score_volume(card_lufs: float | None, target_i: float) -> float:
    """Gain that puts the music's card sections at the reel's loudness target.

    Inside the score the bed under clips is at least 18 dB below the cards: the pad
    drops about 18 dB and the drums, bass and plucks stop. So one static gain keeps
    narration clear. Never boosts past unity.
    """
    if card_lufs is None or not math.isfinite(card_lufs):
        return FALLBACK_SCORE_VOLUME
    gain = DECIBEL_BASE ** ((target_i - card_lufs) / DB_PER_DECADE)
    return round(max(MIN_SCORE_VOLUME, min(1.0, gain)), VOLUME_DECIMALS)


def composition_html(
    manifest: Manifest,
    plan: list[Segment],
    assets: list[ClipAssets],
    *,
    tokens: dict,
    faces: list[tuple[str, int]],
    score: str | None,
    score_gain: float = 1.0,
) -> str:
    template = (COMPOSITION_SRC / "index.template.html").read_text(encoding="utf-8")
    scenes = []
    for segment in plan:
        if segment.kind == "title":
            scenes.append(title_markup(manifest, segment, tokens))
        elif segment.kind == "section":
            scenes.append(section_markup(manifest, segment, tokens))
        elif segment.kind == "clip":
            clip_assets = assets[segment.clip_index or 0]
            scenes.append(
                clip_markup(
                    manifest,
                    segment,
                    tokens,
                    video_src=clip_assets.video,
                    audio_src=clip_assets.audio,
                    video_start=clip_assets.video_start,
                )
            )
        else:
            scenes.append(end_markup(manifest, segment, [a.still for a in assets]))
    total = total_duration(plan)
    if score:
        scenes.append(
            f'\n      <audio id="score" src="{_e(score)}" data-start="0" data-duration="{total:.3f}" data-volume="{score_gain:g}"></audio>'
        )
    scenes.append('\n      <div class="fade" id="fade" data-layout-ignore></div>')
    reel_json = _script_json(reel_plan(manifest, plan, tokens))
    replacements = {
        "@@TITLE@@": _e(manifest.title),
        "@@FONT_FACES@@": font_face_css(faces),
        "@@THEME_VARS@@": theme_vars(tokens, manifest.theme),
        "@@DURATION@@": f"{total:.3f}",
        "@@SCENES@@": "".join(scenes),
        "@@REEL@@": reel_json,
    }
    for marker, value in replacements.items():
        template = template.replace(marker, value)
    return template


def cue_sheet(manifest: Manifest, plan: list[Segment]) -> dict:
    """Timing the synth locks the music and UI sounds to. Shared with the picture."""
    half = manifest.timing.transition_seconds / 2
    segments = [
        {"kind": s.kind, "start": s.start, "dur": s.duration, "index": s.clip_index} for s in plan
    ]
    hits = []
    for segment in plan[1:]:
        hits.append({"t": round(segment.start - half, TIME_DECIMALS), "kind": "whoosh"})
        if segment.kind == "section":
            hits.append({"t": round(segment.start + TICK_OFFSET, TIME_DECIMALS), "kind": "tick"})
    title = plan[0]
    hits.append({"t": round(title.start + TITLE_CHIME_OFFSET, TIME_DECIMALS), "kind": "chime"})
    end = plan[-1]
    hits.append({"t": round(end.start + END_THUD_OFFSET, TIME_DECIMALS), "kind": "thud"})
    hits.append({"t": round(end.start + END_CHIME_OFFSET, TIME_DECIMALS), "kind": "chime"})
    return {
        "bpm": BPM,
        "theme": manifest.theme,
        "total": total_duration(plan),
        "segments": segments,
        "hits": sorted(hits, key=lambda h: h["t"]),
    }


def _secs(value: float) -> str:
    return f"{float(value):.3f}"


def _num(value: float) -> str:
    return f"{float(value):g}"


def loudnorm_targets(audio: AudioSettings) -> str:
    return f"I={_num(audio.target_i)}:TP={_num(audio.target_tp)}:LRA={_num(audio.target_lra)}"


def _trim_input(segment: Segment) -> list[str]:
    return [
        "-ss",
        _secs(segment.media_start),
        "-t",
        _secs(segment.duration),
        "-i",
        str(segment.clip.file),
    ]


def loudnorm_pass1_argv(tools, segment: Segment, audio: AudioSettings) -> list[str]:
    return [
        tools.ffmpeg,
        "-hide_banner",
        "-nostdin",
        *_trim_input(segment),
        "-vn",
        "-af",
        f"loudnorm={loudnorm_targets(audio)}:print_format=json",
        "-f",
        "null",
        "-",
    ]


def parse_loudnorm_json(stderr: str) -> dict | None:
    """Extract the trailing `loudnorm` JSON object from a noisy stderr stream."""
    if not stderr:
        return None
    blocks: list[str] = []
    depth = 0
    start = None
    for position, char in enumerate(stderr):
        if char == "{":
            if depth == 0:
                start = position
            depth += 1
        elif char == "}" and depth:
            depth -= 1
            if depth == 0 and start is not None:
                blocks.append(stderr[start : position + 1])
                start = None
    for block in reversed(blocks):
        try:
            data = json.loads(block)
        except ValueError:
            continue
        if isinstance(data, dict) and "input_i" in data:
            return data
    return None


def measure_loudness(tools, segment: Segment, audio: AudioSettings, *, runner=None) -> dict | None:
    """Pass 1 of the two-pass loudnorm. Returns `None` so the caller can degrade."""
    runner = subprocess.run if runner is None else runner
    try:
        proc = runner(
            loudnorm_pass1_argv(tools, segment, audio), capture_output=True, text=True, check=False
        )
    except OSError:
        return None
    if proc.returncode != 0:
        return None
    measurements = parse_loudnorm_json(proc.stderr or "")
    if not measurements:
        return None
    required = ("input_i", "input_tp", "input_lra", "input_thresh", "target_offset")
    if any(key not in measurements for key in required):
        return None
    return measurements


FADE_DIVISOR = 4


def clip_audio_filter(segment: Segment, audio: AudioSettings, loudnorm) -> str:
    duration = segment.duration
    fade = min(audio.fade_seconds, duration / FADE_DIVISOR)
    chain = f"loudnorm={loudnorm_targets(audio)}"
    if loudnorm:
        chain += (
            f":measured_I={loudnorm['input_i']}"
            f":measured_TP={loudnorm['input_tp']}"
            f":measured_LRA={loudnorm['input_lra']}"
            f":measured_thresh={loudnorm['input_thresh']}"
            f":offset={loudnorm['target_offset']}"
            ":linear=true"
        )
    return ",".join(
        [
            chain,
            # loudnorm resamples to 192 kHz internally, so this has to come after it.
            f"aresample={SAMPLE_RATE}",
            "aformat=channel_layouts=stereo",
            f"afade=t=in:st=0:d={_secs(fade)}",
            f"afade=t=out:st={_secs(max(0.0, duration - fade))}:d={_secs(fade)}",
            f"atrim=duration={_secs(duration)}",
        ]
    )


@dataclass
class Command:
    label: str
    argv: list[str]
    cwd: Path | None = None


def clip_audio_command(
    tools, segment: Segment, audio: AudioSettings, dest: Path, loudnorm=None
) -> Command:
    argv = [
        tools.ffmpeg,
        "-y",
        "-hide_banner",
        "-nostdin",
        "-loglevel",
        "error",
        *_trim_input(segment),
        "-vn",
        "-af",
        clip_audio_filter(segment, audio, loudnorm),
        "-c:a",
        "pcm_s16le",
        str(dest),
    ]
    return Command(label=dest.name, argv=argv)


STILL_FRACTION = 0.4


def still_command(tools, segment: Segment, dest: Path) -> Command:
    at = segment.media_start + segment.duration * STILL_FRACTION
    argv = [
        tools.ffmpeg,
        "-y",
        "-hide_banner",
        "-nostdin",
        "-loglevel",
        "error",
        "-ss",
        _secs(at),
        "-i",
        str(segment.clip.file),
        "-frames:v",
        "1",
        "-vf",
        "scale=960:-2",
        "-q:v",
        "3",
        str(dest),
    ]
    return Command(label=dest.name, argv=argv)


# A recorder can stamp one frame with a long duration (say 13 s) while the next
# frame still arrives on time. HyperFrames holds that frame for its whole
# duration, so the picture freezes while the separately prepared audio plays on.
# Healthy macOS recordings routinely overrun by up to about 1 s and play fine.
FRAME_OVERRUN_SECONDS = 2.0


def frame_timing_argv(tools, clip: Path) -> list[str]:
    return [
        tools.ffprobe,
        "-hide_banner",
        "-loglevel",
        "error",
        "-select_streams",
        "v:0",
        "-show_entries",
        "packet=pts_time,duration_time",
        "-of",
        "csv=p=0",
        str(clip),
    ]


def find_frame_overrun(
    listing: str, *, start: float = 0.0, end: float = math.inf
) -> tuple[float, float] | None:
    """First `(pts, duration)` overlapping `[start, end)` that runs past the next frame by more than the threshold."""
    frames = []
    for line in listing.splitlines():
        parts = line.strip().split(",")
        if len(parts) < 2:
            continue
        try:
            frames.append((float(parts[0]), float(parts[1])))
        except ValueError:
            continue
    frames.sort()
    for (pts, duration), (next_pts, _) in zip(frames, frames[1:]):
        if (
            pts < end
            and pts + duration > start
            and pts + duration - next_pts > FRAME_OVERRUN_SECONDS
        ):
            return pts, duration
    return None


class FrameTimingUnknown(Exception):
    """ffprobe could not list the clip's video packets."""


def check_frame_timing(tools, segment: Segment, *, runner=None) -> tuple[float, float] | None:
    """The first overrunning frame in the played span, or `None`. Raises `FrameTimingUnknown`."""
    runner = subprocess.run if runner is None else runner
    try:
        proc = runner(
            frame_timing_argv(tools, segment.clip.file), capture_output=True, text=True, check=False
        )
    except OSError as exc:
        raise FrameTimingUnknown(str(exc)) from exc
    if proc.returncode != 0:
        raise FrameTimingUnknown((proc.stderr or "").strip() or f"ffprobe exited {proc.returncode}")
    return find_frame_overrun(
        proc.stdout or "", start=segment.media_start, end=segment.media_start + segment.duration
    )


def retime_video_command(tools, segment: Segment, dest: Path) -> Command:
    """Re-encode the played span at a constant frame rate taken from timestamps, not durations.

    The output starts at the trim point, so the composition plays it from 0.
    """
    argv = [
        tools.ffmpeg,
        "-y",
        "-hide_banner",
        "-nostdin",
        "-loglevel",
        "error",
        "-t",
        _secs(segment.media_start + segment.duration),
        "-i",
        str(segment.clip.file),
        "-map",
        "0:v:0",
        "-an",
        # Trim after fps: a screen recording can go seconds between frames, and
        # seeking past the frame on screen at the trim point would drop it.
        "-vf",
        (
            f"fps={FPS},trim=start={_secs(segment.media_start)},setpts=PTS-STARTPTS"
            f",scale=w='min({CANVAS_W},iw)':h='min({CANVAS_H},ih)'"
            ":force_original_aspect_ratio=decrease:force_divisible_by=2"
        ),
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "18",
        "-pix_fmt",
        "yuv420p",
        "-movflags",
        "+faststart",
        str(dest),
    ]
    return Command(label=dest.name, argv=argv)


def link_or_copy(source: Path, dest: Path) -> None:
    """Hard-link the recording into the composition, copying across filesystems."""
    dest.unlink(missing_ok=True)
    try:
        os.link(source, dest)
    except OSError:
        shutil.copyfile(source, dest)


def render_argv(render: RenderTools, output: Path, quality: str) -> list[str]:
    return hyperframes_argv(
        render,
        "render",
        "--quality",
        "draft" if quality == "draft" else "delivery",
        "--video-frame-format",
        "jpg" if quality == "draft" else "png",
        "--output",
        str(output),
        "--quiet",
    )


def check_argv(render: RenderTools) -> list[str]:
    return hyperframes_argv(render, "check", "--json")


TITLE_SNAP_MIN = 0.5
TITLE_SNAP_BACKOFF = 0.8
SECTION_SNAP_MIN = 0.3
SECTION_SNAP_BACKOFF = 0.5
CLIP_SNAP_MIN = 0.5
CLIP_SNAP_BACKOFF = 0.5
CLIP_SNAP_LOWER_THIRD_DELAY = 1.5
END_SNAP_BACKOFF = 0.9
END_SNAP_MAX = 2.8
SNAPSHOT_DECIMALS = 2


def snapshot_times(manifest: Manifest, plan: list[Segment]) -> list[float]:
    """Settled frames worth eyeballing: title, each card, each lower-third, end."""
    times = []
    for segment in plan:
        if segment.kind == "title":
            times.append(segment.start + max(TITLE_SNAP_MIN, segment.duration - TITLE_SNAP_BACKOFF))
        elif segment.kind == "section":
            times.append(
                segment.start + max(SECTION_SNAP_MIN, segment.duration - SECTION_SNAP_BACKOFF)
            )
        elif segment.kind == "clip":
            lt_mid = min(
                segment.duration - CLIP_SNAP_BACKOFF,
                manifest.timing.lower_third_in + CLIP_SNAP_LOWER_THIRD_DELAY,
            )
            times.append(segment.start + max(CLIP_SNAP_MIN, lt_mid))
        elif segment.kind == "end":
            times.append(segment.start + min(segment.duration - END_SNAP_BACKOFF, END_SNAP_MAX))
    return [round(t, SNAPSHOT_DECIMALS) for t in times]


def poster_time(plan: list[Segment]) -> float:
    title = plan[0]
    return round(
        title.start + max(TITLE_SNAP_MIN, title.duration - TITLE_SNAP_BACKOFF), SNAPSHOT_DECIMALS
    )


def poster_command(tools, rendered: Path, poster: Path, output: Path) -> Command:
    """Bake a settled title frame in as frame 0, so thumbnails aren't a blank card."""
    argv = [
        tools.ffmpeg,
        "-y",
        "-hide_banner",
        "-nostdin",
        "-loglevel",
        "error",
        "-i",
        str(rendered),
        "-i",
        str(poster),
        "-filter_complex",
        "[1:v]scale=1920:1080,format=yuv420p[p];[0:v][p]overlay=0:0:enable='eq(n,0)'[v]",
        "-map",
        "[v]",
        "-map",
        "0:a?",
        "-c:v",
        "libx264",
        "-crf",
        "16",
        "-preset",
        "medium",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "copy",
        "-movflags",
        "+faststart",
        str(output),
    ]
    return Command(label=output.name, argv=argv)


EBUR128_I_RE = re.compile(r"Integrated loudness:\s*I:\s*(-?[\d.]+) LUFS")


def measure_integrated(
    tools, path: Path, *, start: float | None = None, duration: float | None = None, runner=None
) -> float | None:
    """Integrated loudness (LUFS) of a file, or of one window of it."""
    runner = subprocess.run if runner is None else runner
    window = []
    if start is not None:
        window += ["-ss", _secs(start)]
    if duration is not None:
        window += ["-t", _secs(duration)]
    proc = _run_quiet(
        runner,
        [
            tools.ffmpeg,
            "-hide_banner",
            "-nostdin",
            *window,
            "-i",
            str(path),
            "-vn",
            "-af",
            "ebur128",
            "-f",
            "null",
            "-",
        ],
    )
    if proc is None or proc.returncode != 0:
        return None
    matches = EBUR128_I_RE.findall(proc.stderr or "")
    return float(matches[-1]) if matches else None


class _AssemblerParser(argparse.ArgumentParser):
    """Usage errors exit 3 (invalid inputs), not 2 (toolchain unusable)."""

    def error(self, message: str) -> None:
        self.print_usage(sys.stderr)
        raise ManifestError(f"tpm-highlights-video: {message}")


def build_parser() -> argparse.ArgumentParser:
    parser = _AssemblerParser(
        prog="assemble.py",
        description="Assemble a Workiva-branded motion highlights reel from local clips.",
    )
    parser.add_argument(
        "--manifest",
        help="path to manifest.json (required unless --check, --install, or --list-clips)",
    )
    parser.add_argument("--output-dir", help="output folder (default ~/Desktop)")
    parser.add_argument(
        "--output-name",
        default=DEFAULT_OUTPUT_NAME,
        help=f"output filename (default {DEFAULT_OUTPUT_NAME})",
    )
    parser.add_argument("--check", action="store_true", help="report toolchain status and exit")
    parser.add_argument(
        "--install",
        action="store_true",
        help="install whatever is missing (never as administrator) and exit",
    )
    parser.add_argument(
        "--list-clips", metavar="DIR", help="print video files in DIR (non-recursive) and exit"
    )
    parser.add_argument(
        "--validate-only", action="store_true", help="validate the manifest and exit"
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="print the plan and every command, render nothing; with --install, print the install plan only",
    )
    parser.add_argument(
        "--quality",
        choices=QUALITIES,
        default="delivery",
        help="draft for fast previews (default delivery)",
    )
    parser.add_argument(
        "--snapshots", action="store_true", help="also write key frames to <output-dir>/snapshots/"
    )
    parser.add_argument("--force", action="store_true", help="overwrite an existing output file")
    parser.add_argument(
        "--keep-intermediates", action="store_true", help="keep the build/ directory"
    )
    parser.add_argument(
        "--npm-registry", metavar="URL", help="npm registry for the npm and npx calls only"
    )
    parser.add_argument("--ffmpeg", help="override the ffmpeg binary")
    parser.add_argument("--ffprobe", help="override the ffprobe binary")
    parser.add_argument(
        "-v", "--verbose", action="store_true", help="stream FFmpeg and HyperFrames output"
    )
    return parser


def list_clip_files(folder) -> list[Path]:
    """Absolute paths of video files in `folder`, sorted by name. Not recursive."""
    root = Path(folder).expanduser()
    if not root.exists():
        raise ManifestError(f"tpm-highlights-video: folder not found: {root}")
    if not root.is_dir():
        raise ManifestError(f"tpm-highlights-video: not a directory: {root}")
    return [
        Path(_absolute(path))
        for path in sorted(root.iterdir(), key=lambda item: item.name.lower())
        if path.is_file() and path.suffix.lower() in CLIP_EXTENSIONS
    ]


@dataclass(frozen=True)
class InstallStep:
    item: str
    argv: list[str]
    needs_sudo: bool = False
    note: str = ""


def install_plan(
    args, *, env=None, which=None, runner=None, platform: str | None = None
) -> list[InstallStep]:
    """Only the steps for what is actually missing, in dependency order."""
    env = os.environ if env is None else env
    which = shutil.which if which is None else which
    runner = subprocess.run if runner is None else runner
    platform = sys.platform if platform is None else platform
    steps: list[InstallStep] = []

    def package(item: str, brew: str, apt: str, winget: str) -> InstallStep:
        if platform == "darwin":
            brew_bin = which("brew")
            if not brew_bin:
                raise ToolchainError(
                    install_help(
                        f"Homebrew is needed to install {item}",
                        found="no `brew` on PATH",
                        needed="Homebrew",
                    )
                )
            return InstallStep(item, [brew_bin, "install", brew])
        if platform == "win32":
            winget_bin = which("winget")
            if not winget_bin:
                raise ToolchainError(
                    install_help(
                        f"winget is needed to install {item}",
                        found="no `winget` on PATH",
                        needed="winget",
                    )
                )
            return InstallStep(
                item,
                [
                    winget_bin,
                    "install",
                    "--id",
                    winget,
                    "-e",
                    "--accept-package-agreements",
                    "--accept-source-agreements",
                ],
                note="accepts the winget package and source agreements on the user's behalf",
            )
        if which("apt-get"):
            return InstallStep(item, ["sudo", "apt-get", "install", "-y", apt], needs_sudo=True)
        if which("dnf"):
            return InstallStep(item, ["sudo", "dnf", "install", "-y", apt], needs_sudo=True)
        raise ToolchainError(
            install_help(
                f"no package manager found for {item}", found="neither apt-get nor dnf", needed=item
            )
        )

    try:
        resolve_media_tools(args, env=env, which=which)
    except ToolchainError:
        steps.append(package("FFmpeg", "ffmpeg", "ffmpeg", "Gyan.FFmpeg"))

    node_ok = False
    try:
        render = resolve_render_tools(args, env=env, which=which, runner=runner, run_doctor=False)
        node_ok = True
    except ToolchainError:
        render = None
    if not node_ok:
        if platform.startswith("linux") and not which("apt-get") and not which("dnf"):
            raise ToolchainError(
                install_help(
                    "Node.js is missing.",
                    found="no node",
                    needed=f"Node.js {NODE_MIN_MAJOR}+ (try nvm)",
                )
            )
        steps.append(package("Node.js", "node", "nodejs", "OpenJS.NodeJS.LTS"))
        registry = npm_registry(args, env)
        hyperframes = ["npx", "-y"]
        if registry:
            hyperframes += ["--registry", registry]
        hyperframes += [f"hyperframes@{HYPERFRAMES_VERSION}", "browser", "ensure"]
        return steps + [InstallStep("HyperFrames", hyperframes)]

    doctor = _run_quiet(runner, hyperframes_argv(render, "doctor", "--json"), cwd=neutral_cwd())
    rows = parse_doctor(doctor.stdout if doctor else "")
    chrome_ok = any(name == "Chrome" and ok for name, ok, _ in rows)
    if not chrome_ok:
        steps.append(
            InstallStep("HyperFrames Chrome", hyperframes_argv(render, "browser", "ensure"))
        )
    return steps


def install_plan_report(steps: list[InstallStep]) -> str:
    if not steps:
        return "tpm-highlights-video: nothing to install"
    lines = ["tpm-highlights-video: --install would run (nothing has been run):"]
    for step in steps:
        lines.append(f"  {step.item}:")
        lines.append("    " + SETUP.display_command(step.argv))
        if step.needs_sudo:
            lines.append(
                "    needs administrator rights (sudo): the user runs this one; --install stops here"
            )
        if step.note:
            lines.append(f"    note: {step.note}")
    return "\n".join(lines)


def run_install(
    args, *, env=None, emit, runner=None, platform: str | None = None, which=None, dry_run=False
) -> int:
    runner = subprocess.run if runner is None else runner
    steps = install_plan(args, env=env, which=which, runner=runner, platform=platform)
    if dry_run:
        emit(install_plan_report(steps))
        return EXIT_OK
    if not steps:
        emit("tpm-highlights-video: nothing to install")
    for step in steps:
        if step.needs_sudo:
            raise ToolchainError(
                f"tpm-highlights-video: installing {step.item} needs administrator rights (sudo), so it was not run.\n\n"
                f"  Ask the user to run:  {SETUP.display_command(step.argv)}\n"
                "  then re-run --install."
            )
        emit(f"tpm-highlights-video: installing {step.item}")
        emit("  " + SETUP.display_command(step.argv))
        try:
            proc = runner(step.argv, check=False, cwd=neutral_cwd())
        except OSError as exc:
            raise ToolchainError(
                install_help(
                    f"could not start the installer: {exc}",
                    found="installer failed to launch",
                    needed=step.item,
                )
            ) from exc
        code = getattr(proc, "returncode", 0)
        if code not in (0, None):
            raise ToolchainError(
                install_help(
                    f"installing {step.item} exited {code}",
                    found="package install failed",
                    needed=step.item,
                )
            )
    emit(toolchain_report(resolve_toolchain(args, env=env, which=which, runner=runner)))
    return EXIT_OK


def toolchain_report(tc: Toolchain) -> str:
    lines = [
        "tpm-highlights-video: toolchain OK",
        f"  ffmpeg:        {tc.media.ffmpeg} ({tc.media.version})",
        f"  ffprobe:       {tc.media.ffprobe}",
        f"  node:          {tc.render.node} (v{tc.render.node_version})",
        f"  hyperframes:   {HYPERFRAMES_VERSION} via {tc.render.npx}"
        + (f" (registry {SETUP.redact_urls(tc.render.registry)})" if tc.render.registry else ""),
    ]
    for name, ok, detail in tc.render.doctor:
        lines.append(f"  doctor {name + ':':<8} {'ok' if ok else 'FAIL'}  {detail}")
    lines.append(f"  npm:           {tc.render.npm}")
    lines.append(f"  build deps:    {deps_summary()} (installed into build/deps/ at render)")
    faces = font_faces()
    lines.append(
        f"  brand font:    {'Adelle Sans' if faces == list(ADELLE_FACES) else 'Source Sans 3 (Adelle stand-in)'}"
    )
    return "\n".join(lines)


def deps_summary() -> str:
    return ", ".join(f"{name}@{pin}" for name, pin in SETUP.DEPS.items())


def main(argv=None, *, env=None, out=None) -> int:
    parser = build_parser()
    env = os.environ if env is None else env
    emit = print if out is None else out

    try:
        args = parser.parse_args(argv)
        if args.install:
            return run_install(args, env=env, emit=emit, dry_run=args.dry_run)
        if args.list_clips:
            clips = list_clip_files(args.list_clips)
            if not clips:
                raise ManifestError(
                    f"tpm-highlights-video: no video files in {Path(args.list_clips).expanduser()}"
                )
            for path in clips:
                emit(str(path))
            return EXIT_OK
        if args.check:
            emit(toolchain_report(resolve_toolchain(args, env=env)))
            return EXIT_OK
        if not args.manifest:
            raise ManifestError(
                "tpm-highlights-video: --manifest is required (or use --check, --install, or --list-clips)"
            )
        return run(args, env=env, emit=emit)
    except AssembleError as exc:
        print(str(exc), file=sys.stderr)
        return exc.exit_code


def run(args, *, env, emit) -> int:
    manifest_path = Path(args.manifest).expanduser().resolve()
    raw = load_manifest(manifest_path)
    output_name = getattr(args, "output_name", DEFAULT_OUTPUT_NAME)

    if args.validate_only:
        try:
            media = resolve_media_tools(args, env=env)
        except ToolchainError:
            media = None
        manifest, errors = validate_manifest(
            raw,
            base_dir=manifest_path.parent,
            probe=(lambda path: probe_clip(media, path)) if media else None,
        )
        if errors:
            raise ManifestError(format_manifest_errors(errors))
        emit(
            "manifest OK"
            if media
            else "manifest OK (clip durations not checked — no FFmpeg found; wipe-vs-clip rules were skipped)"
        )
        emit("title-card pills:")
        for index, clip in enumerate(manifest.clips[:MAX_PILLS], start=1):
            emit(f"  {index:02d}  {clip.pill_label}")
        return EXIT_OK

    media = resolve_media_tools(args, env=env)
    manifest, errors = validate_manifest(
        raw, base_dir=manifest_path.parent, probe=lambda path: probe_clip(media, path)
    )
    if errors:
        raise ManifestError(format_manifest_errors(errors))

    plan = build_segment_plan(manifest, manifest.clip_infos)
    output_dir = resolve_output_dir(args.output_dir)
    output = output_dir / output_name
    guard_existing_output(output_dir, force=args.force, output_name=output_name)

    if args.dry_run:
        try:
            render_tools = resolve_render_tools(args, env=env, run_doctor=False)
        except ToolchainError:
            render_tools = RenderTools(
                node="node", node_version="?", npx="npx", registry=npm_registry(args, env)
            )
        emit(
            dry_run_report(
                Toolchain(media, render_tools), manifest, plan, output_dir / "build", output, args
            )
        )
        return EXIT_OK

    tc = Toolchain(media=media, render=resolve_render_tools(args, env=env))
    return render(tc, manifest, plan, output_dir, args=args, emit=emit, output_name=output_name)


def _quote_argv(argv: list[str]) -> str:
    return SETUP.display_command(argv)


def dry_run_report(
    tc: Toolchain, manifest: Manifest, plan: list[Segment], build_dir: Path, output: Path, args
) -> str:
    comp = build_dir / "composition"
    lines = [
        "tpm-highlights-video: dry run — nothing was written.",
        "",
        f"  ffmpeg:       {tc.media.ffmpeg} ({tc.media.version})",
        f"  hyperframes:  {HYPERFRAMES_VERSION}",
        f"  theme:        {manifest.theme}   music: {'on' if manifest.music else 'off'}   quality: {args.quality}",
        f"  output:       {output}",
        "",
        "  Segments",
        "    #  kind       start  duration",
    ]
    for position, segment in enumerate(plan):
        lines.append(
            f"    {position:<2} {segment.kind:<8} {segment.start:>7.2f}  {segment.duration:>8.2f}"
        )
    lines += [
        "",
        "  Timeline",
        f"    total {total_duration(plan):.2f}s ({len(plan)} segments, "
        f"{manifest.timing.transition_seconds:g}s wipe at each of {len(plan) - 1} cuts)",
        "",
        "  Chapters",
    ]
    lines += [f"    {line}" for line in chapter_summary(manifest, plan).rstrip().splitlines()]
    lines += ["", f"  Commands (composition = {comp})"]
    deps = build_dir / "deps"
    lines.append(
        f"    [build deps] {_quote_argv(SETUP.deps_argv(tc.render.npm, deps, tc.render.registry))}"
    )
    for segment in plan:
        if segment.kind != "clip":
            continue
        n = (segment.clip_index or 0) + 1
        if segment.info and segment.info.has_audio:
            cmd = clip_audio_command(
                tc.media, segment, manifest.audio, comp / "assets" / "audio" / f"clip{n:02d}.wav"
            )
            lines.append(f"    [{cmd.label}] {_quote_argv(cmd.argv)}")
        cmd = still_command(tc.media, segment, comp / "assets" / "stills" / f"clip{n:02d}.jpg")
        lines.append(f"    [{cmd.label}] {_quote_argv(cmd.argv)}")
    if manifest.music:
        lines.append(
            f"    [score.wav] {_quote_argv([tc.render.node, str(SYNTH_SCRIPT), 'cues.json', 'assets/audio/score.wav'])}"
        )
    lines.append(f"    [check] {_quote_argv(check_argv(tc.render))}")
    lines.append(
        f"    [render] {_quote_argv(render_argv(tc.render, build_dir / 'render.mp4', args.quality))}"
    )
    return "\n".join(lines)


class BuildLog:
    def __init__(self, path: Path):
        self.path = path
        self.lines: list[str] = [
            f"tpm-highlights-video {VERSION} build log",
            f"started {datetime.now().isoformat(timespec='seconds')}",
            "",
        ]

    def record(self, text: str) -> None:
        self.lines.append(text)

    def command(self, command: Command, cwd: Path | None, seconds: float) -> None:
        self.lines.append(f"[{command.label}] {seconds:.1f}s  (cwd={cwd})")
        self.lines.append(f"  {_quote_argv(command.argv)}")

    def warn(self, text: str) -> None:
        self.lines.append(f"{WARNING_PREFIX}{text}")

    def warnings(self) -> list[str]:
        return [line[WARNING_PREFIX_LEN:] for line in self.lines if line.startswith(WARNING_PREFIX)]

    def save(self) -> None:
        self.path.write_text("\n".join(self.lines) + "\n", encoding="utf-8")


def emit_log_warnings(log: BuildLog, emit) -> None:
    for text in log.warnings():
        emit(f"warning: {text}")


def _execute(
    command: Command, log: BuildLog, *, verbose: bool, what: str = "FFmpeg"
) -> subprocess.CompletedProcess:
    started = datetime.now()
    proc = subprocess.run(
        command.argv,
        cwd=str(command.cwd) if command.cwd else None,
        stdout=None if verbose else subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        check=False,
    )
    if verbose and proc.stderr:
        sys.stderr.write(proc.stderr)
    log.command(command, command.cwd, (datetime.now() - started).total_seconds())
    if proc.returncode != 0:
        tail = SETUP.redact_urls(
            "\n".join(
                ((proc.stderr or "") + "\n" + (proc.stdout or ""))
                .strip()
                .splitlines()[-BUILD_LOG_TAIL_LINES:]
            )
        )
        log.record(f"  FAILED (exit {proc.returncode})\n{tail}")
        log.save()
        raise RenderError(
            f"tpm-highlights-video: {what} failed while producing {command.label} "
            f"(exit {proc.returncode}).\n\n"
            f"  Command: {_quote_argv(command.argv)}\n"
            f"  Run from: {command.cwd or os.getcwd()}\n\n{tail}\n\n"
            f"  Full log: {log.path}"
        )
    return proc


IGNORED_CHECK_CODES = frozenset({"nested_structure_needs_subcomposition"})


def summarize_check(stdout: str) -> tuple[int, int, list[str], bool]:
    """`(errors, warnings, messages, parsed)` from `hyperframes check --json`."""
    data = extract_json_report(stdout)
    if data is None:
        return 0, 0, [], False
    issues = []

    def walk(node):
        if isinstance(node, dict):
            if "severity" in node and ("message" in node or "code" in node):
                if node.get("code") not in IGNORED_CHECK_CODES:
                    issues.append(node)
            for value in node.values():
                walk(value)
        elif isinstance(node, list):
            for value in node:
                walk(value)

    walk(data)
    errors = [i for i in issues if str(i.get("severity")).lower() == "error"]
    warnings = [i for i in issues if str(i.get("severity")).lower() == "warning"]
    messages = [
        f"{i.get('severity')}: {i.get('code', '')} {i.get('message', '')}".strip()
        for i in errors + warnings
    ]
    return len(errors), len(warnings), messages, True


def install_build_deps(render: RenderTools, dest: Path, log: BuildLog, *, verbose: bool) -> Path:
    """GSAP and Source Sans 3 from npm into `dest/node_modules`; returns that folder."""
    command = Command(
        label="build deps", argv=SETUP.deps_argv(render.npm, dest, render.registry), cwd=dest
    )
    started = datetime.now()
    try:
        modules = SETUP.install_deps(
            dest, npm=render.npm, registry=render.registry, verbose=verbose
        )
    except SETUP.SetupError as exc:
        log.record(f"[{command.label}] FAILED\n{exc}")
        log.save()
        raise ToolchainError(
            f"tpm-highlights-video: could not install {deps_summary()}.\n\n{exc}"
            + _registry_hint(str(exc))
            + f"\n\n  Full log: {log.path}"
        ) from exc
    log.command(command, dest, (datetime.now() - started).total_seconds())
    return modules


def prepare_composition(
    tc: Toolchain,
    manifest: Manifest,
    plan: list[Segment],
    comp: Path,
    log: BuildLog,
    *,
    modules: Path,
    verbose: bool,
) -> None:
    """Write every asset the composition needs, then its index.html.

    `modules` is the `node_modules` folder `install_build_deps` filled.
    """
    assets_dir = comp / "assets"
    for sub in ("js", "fonts", "clips", "audio", "stills"):
        (assets_dir / sub).mkdir(parents=True, exist_ok=True)
    # npm reads the nearest package.json even for npx. A stub here stops an
    # output folder inside a repo (with its own devEngines) from breaking npx.
    (comp / "package.json").write_text('{"private": true}\n', encoding="utf-8")
    shutil.copyfile(modules.joinpath(*GSAP_FILE), assets_dir / "js" / "gsap.min.js")
    shutil.copyfile(COMPOSITION_SRC / "reel.js", assets_dir / "reel.js")
    shutil.copyfile(COMPOSITION_SRC / "theme.css", assets_dir / "theme.css")
    faces = font_faces()
    fonts_src = (
        BRAND_DIR / "fonts" if faces == list(ADELLE_FACES) else modules / FONT_PACKAGE / "files"
    )
    for name, _ in faces:
        shutil.copyfile(fonts_src / name, assets_dir / "fonts" / name)
    log.record(f"brand font: {', '.join(name for name, _ in faces)}")

    tokens = load_tokens()
    assets: list[ClipAssets] = []
    for segment in plan:
        if segment.kind != "clip":
            continue
        n = (segment.clip_index or 0) + 1
        try:
            overrun = check_frame_timing(tc.media, segment)
        except FrameTimingUnknown as exc:
            overrun = None
            log.warn(
                f"clip {n}: could not check frame timing ({exc}) — used the recording as is; "
                "if its picture freezes while the audio plays on, re-export the recording"
            )
        video_start = segment.media_start
        if overrun:
            video_name = f"clip{n:02d}.mp4"
            video_start = 0.0
            log.warn(
                f"clip {n}: the frame at {overrun[0]:.2f}s claims to last {overrun[1]:.2f}s but the next "
                f"frame starts sooner — re-timed the picture to {FPS} fps so it stays in step with the audio"
            )
            _execute(
                retime_video_command(tc.media, segment, assets_dir / "clips" / video_name),
                log,
                verbose=verbose,
            )
        else:
            video_name = f"clip{n:02d}{segment.clip.file.suffix.lower()}"
            link_or_copy(segment.clip.file, assets_dir / "clips" / video_name)
        audio_rel = None
        if segment.info and segment.info.has_audio:
            measured = measure_loudness(tc.media, segment, manifest.audio)
            if measured is None:
                log.warn(
                    f"clip {n}: loudness measurement failed — falling back to single-pass dynamic loudnorm"
                )
            dest = assets_dir / "audio" / f"clip{n:02d}.wav"
            _execute(
                clip_audio_command(tc.media, segment, manifest.audio, dest, measured),
                log,
                verbose=verbose,
            )
            audio_rel = f"assets/audio/{dest.name}"
        else:
            log.warn(f"clip {n} has no audio stream — it plays silent")
        still = assets_dir / "stills" / f"clip{n:02d}.jpg"
        _execute(still_command(tc.media, segment, still), log, verbose=verbose)
        assets.append(
            ClipAssets(
                video=f"assets/clips/{video_name}",
                audio=audio_rel,
                still=f"assets/stills/{still.name}",
                video_start=video_start,
            )
        )

    score = None
    if manifest.music:
        cues = comp / "cues.json"
        cues.write_text(json.dumps(cue_sheet(manifest, plan), indent=2), encoding="utf-8")
        dest = assets_dir / "audio" / "score.wav"
        _execute(
            Command(
                label="score.wav", argv=[tc.render.node, str(SYNTH_SCRIPT), str(cues), str(dest)]
            ),
            log,
            verbose=verbose,
            what="the music synth",
        )
        score = "assets/audio/score.wav"
        title = plan[0]
        score_gain = score_volume(
            measure_integrated(tc.media, dest, start=title.start, duration=title.duration),
            manifest.audio.target_i,
        )
        log.record(f"music bed gain: {score_gain:g}")
    else:
        score_gain = 1.0

    (comp / "index.html").write_text(
        composition_html(
            manifest, plan, assets, tokens=tokens, faces=faces, score=score, score_gain=score_gain
        ),
        encoding="utf-8",
    )


def reclaim_build_dir(build_dir: Path, *, created: bool, keep: bool, log: BuildLog) -> None:
    """Remove `build/` only when this run created it and the caller did not ask to keep it."""
    if keep:
        log.record("kept build/ (--keep-intermediates)")
        return
    if created:
        shutil.rmtree(build_dir, ignore_errors=True)
        log.record("build/ removed (pass --keep-intermediates to keep it)")
        return
    log.record("left pre-existing build/ in place")


def render(
    tc: Toolchain,
    manifest: Manifest,
    plan: list[Segment],
    output_dir: Path,
    *,
    args,
    emit,
    output_name: str = DEFAULT_OUTPUT_NAME,
) -> int:
    output_dir.mkdir(parents=True, exist_ok=True)
    output = output_dir / output_name
    guard_existing_output(
        output_dir, force=bool(getattr(args, "force", False)), output_name=output_name
    )
    build_dir = output_dir / "build"
    created = not build_dir.exists()
    build_dir.mkdir(parents=True, exist_ok=True)
    log = BuildLog(output_dir / "build-log.txt")
    try:
        return _render_body(
            tc, manifest, plan, output_dir, output, build_dir, created, log, args=args, emit=emit
        )
    finally:
        log.save()


def _render_body(
    tc: Toolchain,
    manifest: Manifest,
    plan: list[Segment],
    output_dir: Path,
    output: Path,
    build_dir: Path,
    created: bool,
    log: BuildLog,
    *,
    args,
    emit,
) -> int:
    verbose = bool(getattr(args, "verbose", False))
    quality = getattr(args, "quality", "delivery")
    log.record(f"ffmpeg: {tc.media.ffmpeg} ({tc.media.version})")
    log.record(
        f"node: {tc.render.node} (v{tc.render.node_version}); hyperframes {HYPERFRAMES_VERSION}"
    )
    log.record(f"theme: {manifest.theme}; music: {manifest.music}; quality: {quality}")

    comp = build_dir / "composition"
    if comp.exists():
        shutil.rmtree(comp)
    modules = install_build_deps(tc.render, build_dir / "deps", log, verbose=verbose)
    prepare_composition(tc, manifest, plan, comp, log, modules=modules, verbose=verbose)

    check = Command(label="hyperframes check", argv=check_argv(tc.render), cwd=comp)
    started = datetime.now()
    proc = subprocess.run(check.argv, cwd=str(comp), capture_output=True, text=True, check=False)
    log.command(check, comp, (datetime.now() - started).total_seconds())
    n_errors, n_warnings, messages, parsed = summarize_check(proc.stdout or "")
    for message in messages[:MAX_LISTED_MESSAGES]:
        log.record(f"  {message}")
    if n_errors or proc.returncode != 0 or not parsed:
        detail = (
            "\n".join(f"  {m}" for m in messages[:MAX_LISTED_MESSAGES])
            or (proc.stderr or proc.stdout or "").strip()[-MAX_LOG_CHARS:]
        )
        log.save()
        headline = (
            f"hyperframes check found {n_errors or 'blocking'} error(s) in the composition."
            if parsed
            else "hyperframes check printed no JSON report, so the composition could not be verified."
        )
        raise RenderError(
            f"tpm-highlights-video: {headline}\n\n"
            f"{detail}\n\n  Composition: {comp / 'index.html'}\n  Full log: {log.path}"
        )
    if n_warnings:
        log.warn(f"hyperframes check reported {n_warnings} warning(s); see the build log")

    snapshots = []
    if getattr(args, "snapshots", False):
        snap_dir = output_dir / "snapshots"
        if snap_dir.exists():
            shutil.rmtree(snap_dir)
        times = snapshot_times(manifest, plan)
        _execute(
            Command(
                label="snapshots",
                argv=hyperframes_argv(
                    tc.render,
                    "snapshot",
                    "--at",
                    ",".join(f"{t:g}" for t in times),
                    "--no-end",
                    "--output",
                    str(snap_dir),
                ),
                cwd=comp,
            ),
            log,
            verbose=verbose,
            what="hyperframes snapshot",
        )
        snapshots = sorted(snap_dir.glob("*.png"))

    rendered = build_dir / "render.mp4"
    _execute(
        Command(label="render.mp4", argv=render_argv(tc.render, rendered, quality), cwd=comp),
        log,
        verbose=verbose,
        what="hyperframes render",
    )

    if quality == "draft":
        shutil.copyfile(rendered, output)
    else:
        poster_dir = build_dir / "poster"
        _execute(
            Command(
                label="poster",
                argv=hyperframes_argv(
                    tc.render,
                    "snapshot",
                    "--at",
                    f"{poster_time(plan):g}",
                    "--no-end",
                    "--output",
                    str(poster_dir),
                ),
                cwd=comp,
            ),
            log,
            verbose=verbose,
            what="hyperframes snapshot",
        )
        posters = sorted(poster_dir.glob("*.png"))
        if posters:
            _execute(poster_command(tc.media, rendered, posters[0], output), log, verbose=verbose)
        else:
            log.warn("poster frame was not captured — frame 0 is the first title frame")
            shutil.copyfile(rendered, output)

    info = probe_clip(tc.media, output)
    planned = total_duration(plan)
    log.record(f"total duration: {info.duration:.3f}s (planned {planned:.3f}s)")
    if abs(info.duration - planned) > DURATION_TOLERANCE_SECONDS:
        log.warn(f"rendered duration {info.duration:.2f}s differs from the planned {planned:.2f}s")
    expects_audio = manifest.music or any(
        s.info and s.info.has_audio for s in plan if s.kind == "clip"
    )
    if expects_audio and not info.has_audio:
        log.warn("the rendered reel has no audio stream")
    loudness = measure_integrated(tc.media, output) if info.has_audio else None
    if loudness is not None:
        log.record(f"integrated loudness: {loudness:.1f} LUFS")
        if abs(loudness - manifest.audio.target_i) > LOUDNESS_TOLERANCE_LU:
            log.warn(f"reel loudness is {loudness:.1f} LUFS (target {manifest.audio.target_i:g})")

    reclaim_build_dir(
        build_dir, created=created, keep=bool(getattr(args, "keep_intermediates", False)), log=log
    )

    emit(
        f"tpm-highlights-video: reel complete ({info.duration:.1f}s, {manifest.theme} theme, music {'on' if manifest.music else 'off'})"
    )
    emit_log_warnings(log, emit)
    for line in chapter_summary(manifest, plan).rstrip("\n").splitlines():
        emit(line)
    for snap in snapshots:
        emit(f"snapshot: {snap}")
    emit(str(output))
    return EXIT_OK


def format_manifest_errors(errors: list[str]) -> str:
    body = "\n".join(f"  - {problem}" for problem in errors)
    return (
        f"tpm-highlights-video: manifest has {len(errors)} problem"
        f"{'' if len(errors) == 1 else 's'}.\n\n{body}\n\n"
        "  Fix every item above and re-run. Missing attribution means re-interviewing\n"
        "  the TPM for who created the clip and what it is about."
    )


if __name__ == "__main__":
    sys.exit(main())
