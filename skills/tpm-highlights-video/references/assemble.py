#!/usr/bin/env python3
"""Assemble a Workiva-branded highlights reel from a manifest of local clips.

Standard library only. The agent writes `manifest.json`; this script validates it,
probes the clips, and drives FFmpeg to produce the output video.

    python3 assemble.py --manifest PATH [--dry-run|--validate-only|--check|--install|--list-clips DIR]

Exit codes: 0 success, 1 internal error, 2 toolchain unusable, 3 invalid manifest,
4 FFmpeg render failure.
"""

from __future__ import annotations

import argparse
import json
import math
import os
import re
import shlex
import shutil
import subprocess
import sys
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path

VERSION = "1.1.0"
GENERATED_BY = f"tpm-highlights-video {VERSION}"
SCHEMA_VERSION = 1

EXIT_OK = 0
EXIT_INTERNAL = 1
EXIT_TOOLCHAIN = 2
EXIT_MANIFEST = 3
EXIT_RENDER = 4

# Brand tokens, shared with tpm-visualize.
STEEL = "0x333333"
ZESTY = "0x66CC66"
PAPER = "0xFFFFFF"

CANVAS_W = 1920
CANVAS_H = 1080
FPS = 30
SAMPLE_RATE = 48000

CLIP_EXTENSIONS = frozenset({".mp4", ".mov", ".m4v", ".webm", ".mkv"})
MIN_CLIP_SECONDS = 1.0
MAX_TITLE_CHARS = 120
MAX_CREATED_BY_CHARS = 80
MAX_ABOUT_CHARS = 240
MAX_SLUG_CHARS = 64

DEFAULT_OUTPUT_NAME = "highlights.mp4"

# `ffmpeg-full` is keg-only, so it never reaches PATH; homebrew-core's `ffmpeg`
# does but is built without libfreetype. Look in the keg first, then select by
# capability so the slim binary can never shadow the capable one.
KEG_FFMPEG_PATHS = (
    "/opt/homebrew/opt/ffmpeg-full/bin/ffmpeg",
    "/usr/local/opt/ffmpeg-full/bin/ffmpeg",
)

MACOS_BOLD_FONTS = (
    "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
    "/System/Library/Fonts/Supplemental/Helvetica.ttc",
    "/System/Library/Fonts/Helvetica.ttc",
)
MACOS_REGULAR_FONTS = (
    "/System/Library/Fonts/Supplemental/Arial.ttf",
    "/System/Library/Fonts/Helvetica.ttc",
)
LINUX_BOLD_FONTS = (
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
    "/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf",
    "/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf",
)
LINUX_REGULAR_FONTS = (
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
    "/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf",
    "/usr/share/fonts/dejavu/DejaVuSans.ttf",
)
WINDOWS_BOLD_FONTS = (r"C:\Windows\Fonts\arialbd.ttf", r"C:\Windows\Fonts\segoeuib.ttf")
WINDOWS_REGULAR_FONTS = (r"C:\Windows\Fonts\arial.ttf", r"C:\Windows\Fonts\segoeui.ttf")

INSTALL_BLOCK = """\
  macOS (Homebrew):   brew install ffmpeg-full
                      ^ `brew install ffmpeg` is NOT enough — the homebrew-core
                        `ffmpeg` formula is built without libfreetype.
  Debian / Ubuntu:    sudo apt-get install -y ffmpeg
  Fedora / RHEL:      sudo dnf install -y ffmpeg
  Windows (winget):   winget install --id Gyan.FFmpeg -e

  The agent can also run `assemble.py --install`, which uses `ffmpeg-full` on
  macOS — never the slim `ffmpeg` formula."""

FONT_BLOCK = """\
  macOS:              install Arial or Helvetica via Font Book
  Debian / Ubuntu:    sudo apt-get install -y fonts-dejavu-core
  Fedora / RHEL:      sudo dnf install -y dejavu-sans-fonts
  Any platform:       --font-bold /path/to/Bold.ttf --font-regular /path/to/Regular.ttf
                      or set TPM_HIGHLIGHTS_FONT_BOLD / TPM_HIGHLIGHTS_FONT_REGULAR

  Then re-run this command. Nothing was installed for you."""


# ---------------------------------------------------------------------------
# Errors
# ---------------------------------------------------------------------------


class AssembleError(Exception):
    """Base class for expected failures that map onto a documented exit code."""

    exit_code = EXIT_INTERNAL


class ToolchainError(AssembleError):
    exit_code = EXIT_TOOLCHAIN


class ManifestError(AssembleError):
    exit_code = EXIT_MANIFEST


class RenderError(AssembleError):
    exit_code = EXIT_RENDER


# ---------------------------------------------------------------------------
# 1. Toolchain preflight
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class Toolchain:
    ffmpeg: str
    ffprobe: str
    version: str
    has_drawtext: bool
    font_bold: str
    font_regular: str


# Flags are T (timeline), S (slice threading), C (command support), or `.`.
# FFmpeg 9 prints two of them where older builds printed three.
FILTER_ROW_RE = re.compile(r"^\s*[TSC.]{1,4}\s+(\S+)\s+\S*->\S*")
VERSION_RE = re.compile(r"ffmpeg version (\S+)")


def install_help(reason: str, *, found: str, needed: str) -> str:
    return (
        f"tpm-highlights-video: {reason}\n\n"
        f"  Found:   {found}\n"
        f"  Needed:  {needed}\n\n"
        f"{INSTALL_BLOCK}"
    )


def font_help(reason: str, *, found: str) -> str:
    return (
        f"tpm-highlights-video: {reason}\n\n"
        f"  Found:   {found}\n"
        f"  Needed:  a TrueType or OpenType font file for the card and callout text\n\n"
        f"{FONT_BLOCK}"
    )


def _absolute(path) -> str:
    """Make a path cwd-independent without canonicalizing symlinks.

    Every FFmpeg process runs with `cwd` set to the build directory, so any path
    that reaches an argv — a binary, the output file — must be absolute before it
    gets there or it is silently re-interpreted against `build/`.
    """
    return os.path.abspath(os.path.expanduser(str(path)))


def _same_file(left, right) -> bool:
    """True when two paths name the same file, even across symlink spellings."""
    try:
        return Path(left).expanduser().resolve() == Path(right).expanduser().resolve()
    except OSError:
        return _absolute(left) == _absolute(right)


def candidate_ffmpeg_paths(args, *, env=None, keg_paths=None, which=None) -> list[str]:
    """Ordered, absolute `ffmpeg` candidates: flag, environment, keg, then PATH."""
    env = os.environ if env is None else env
    keg_paths = KEG_FFMPEG_PATHS if keg_paths is None else keg_paths
    which = shutil.which if which is None else which

    ordered = [
        getattr(args, "ffmpeg", None),
        env.get("TPM_HIGHLIGHTS_FFMPEG"),
        *keg_paths,
        which("ffmpeg"),
    ]
    candidates: list[str] = []
    for entry in ordered:
        if not entry:
            continue
        path = _absolute(entry)
        if path not in candidates and Path(path).is_file():
            candidates.append(path)
    return candidates


def probe_filters(ffmpeg: str) -> set[str]:
    """Return the set of filter names this `ffmpeg` build advertises."""
    try:
        proc = subprocess.run(
            [ffmpeg, "-hide_banner", "-filters"],
            capture_output=True,
            text=True,
            check=False,
        )
    except OSError:
        return set()
    names: set[str] = set()
    for line in (proc.stdout or "").splitlines():
        match = FILTER_ROW_RE.match(line)
        if match:
            names.add(match.group(1))
    return names


def ffmpeg_version(ffmpeg: str) -> str:
    try:
        proc = subprocess.run(
            [ffmpeg, "-hide_banner", "-version"],
            capture_output=True,
            text=True,
            check=False,
        )
    except OSError:
        return "unknown"
    match = VERSION_RE.search(proc.stdout or "")
    return match.group(1) if match else "unknown"


def platform_font_candidates() -> tuple[tuple[str, ...], tuple[str, ...]]:
    if sys.platform == "darwin":
        return MACOS_BOLD_FONTS, MACOS_REGULAR_FONTS
    if sys.platform.startswith("win"):
        return WINDOWS_BOLD_FONTS, WINDOWS_REGULAR_FONTS
    return LINUX_BOLD_FONTS, LINUX_REGULAR_FONTS


def _first_existing(paths) -> str | None:
    for entry in paths:
        if entry and Path(entry).expanduser().is_file():
            return _absolute(entry)
    return None


def resolve_fonts(args, *, env=None, font_candidates=None) -> tuple[str, str]:
    env = os.environ if env is None else env
    bold_defaults, regular_defaults = (
        platform_font_candidates() if font_candidates is None else font_candidates
    )
    bold = _first_existing(
        [
            getattr(args, "font_bold", None),
            env.get("TPM_HIGHLIGHTS_FONT_BOLD"),
            *bold_defaults,
        ]
    )
    if not bold:
        raise ToolchainError(
            font_help(
                "no usable font was found.",
                found="none of the candidate font files exist on this machine",
            )
        )
    regular = (
        _first_existing(
            [
                getattr(args, "font_regular", None),
                env.get("TPM_HIGHLIGHTS_FONT_REGULAR"),
                *regular_defaults,
            ]
        )
        or bold
    )
    return bold, regular


def resolve_toolchain(
    args,
    *,
    env=None,
    keg_paths=None,
    which=None,
    filter_probe=None,
    version_probe=None,
    font_candidates=None,
) -> Toolchain:
    """Select the first `drawtext`-capable FFmpeg and a usable font pair."""
    env = os.environ if env is None else env
    which = shutil.which if which is None else which
    filter_probe = probe_filters if filter_probe is None else filter_probe
    version_probe = ffmpeg_version if version_probe is None else version_probe

    candidates = candidate_ffmpeg_paths(args, env=env, keg_paths=keg_paths, which=which)
    if not candidates:
        raise ToolchainError(
            install_help(
                "no usable FFmpeg was found.",
                found="no `ffmpeg` on PATH, in the Homebrew keg, or via --ffmpeg",
                needed="`ffmpeg` and `ffprobe` from a build with libfreetype (`drawtext`)",
            )
        )

    chosen = None
    for candidate in candidates:
        if "drawtext" in filter_probe(candidate):
            chosen = candidate
            break
    if chosen is None:
        incapable = candidates[0]
        raise ToolchainError(
            install_help(
                "this FFmpeg cannot render text.",
                found=(
                    f"{incapable} ({version_probe(incapable)}) — no `drawtext` filter\n"
                    f"           (checked {len(candidates)} candidate binar"
                    f"{'y' if len(candidates) == 1 else 'ies'})"
                ),
                needed="an FFmpeg built with libfreetype, so `drawtext` is available",
            )
        )

    ffprobe = _first_existing(
        [
            getattr(args, "ffprobe", None),
            env.get("TPM_HIGHLIGHTS_FFPROBE"),
            str(Path(chosen).with_name("ffprobe")),
            which("ffprobe"),
        ]
    )
    if not ffprobe:
        raise ToolchainError(
            install_help(
                "`ffprobe` is missing.",
                found=f"`ffmpeg` at {chosen}, but no `ffprobe` beside it or on PATH",
                needed="`ffprobe` from the same FFmpeg build as `ffmpeg`",
            )
        )

    bold, regular = resolve_fonts(args, env=env, font_candidates=font_candidates)
    return Toolchain(
        ffmpeg=chosen,
        ffprobe=ffprobe,
        version=version_probe(chosen),
        has_drawtext=True,
        font_bold=bold,
        font_regular=regular,
    )


# ---------------------------------------------------------------------------
# 2. Manifest model and validation
# ---------------------------------------------------------------------------


@dataclass
class Timing:
    title_seconds: float = 4.0
    section_seconds: float = 2.2
    lower_third_in: float = 0.3
    lower_third_out: float = 3.5
    lower_third_fade: float = 0.25
    transition_seconds: float = 0.4
    end_slate_seconds: float = 2.0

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


@dataclass
class AudioSettings:
    target_i: float = -16.0
    target_tp: float = -1.5
    target_lra: float = 11.0
    fade_seconds: float = 0.2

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

    def to_dict(self) -> dict:
        return {
            "file": str(self.file),
            "created_by": self.created_by,
            "about": self.about,
        }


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
    # Probe results captured during validation, so the render need not re-probe.
    # Empty when the manifest was validated without a probe. Not serialized.
    clip_infos: list[ClipInfo] = field(default_factory=list)

    def to_dict(self) -> dict:
        return {
            "schema_version": self.schema_version,
            "title": self.title,
            "date": self.date,
            "slug": self.slug,
            "generated_by": GENERATED_BY,
            "title_card": self.title_card,
            "lower_thirds": self.lower_thirds,
            "section_cards": self.section_cards,
            "clips": [clip.to_dict() for clip in self.clips],
            "timing": self.timing.to_dict(),
            "audio": self.audio.to_dict(),
        }


@dataclass(frozen=True)
class ClipInfo:
    duration: float
    has_audio: bool
    width: int
    height: int


SLUG_STRIP_RE = re.compile(r"[^a-z0-9]+")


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


def _parse_timing(raw, errors: list[str]) -> Timing:
    timing = Timing()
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

        if not created_by:
            errors.append(f"{label}: created_by is required (who made this clip?)")
        elif len(created_by) > MAX_CREATED_BY_CHARS:
            errors.append(f"{label}: created_by must be {MAX_CREATED_BY_CHARS} characters or fewer")
        if not about:
            errors.append(f"{label}: about is required (what is this clip about?)")
        elif len(about) > MAX_ABOUT_CHARS:
            errors.append(f"{label}: about must be {MAX_ABOUT_CHARS} characters or fewer")

        if not raw_file:
            errors.append(f"{label}: file is required (path to the recording)")
            continue

        path = Path(raw_file).expanduser()
        if not path.is_absolute() and base_dir is not None:
            path = (base_dir / path).resolve()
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

        if probe is not None:
            try:
                info = probe(path)
            except AssembleError as exc:
                errors.append(f"{label}: {exc}")
                continue
            if info.duration < MIN_CLIP_SECONDS:
                errors.append(
                    f"{label}: duration {info.duration:g}s is too short "
                    f"(minimum {MIN_CLIP_SECONDS:.1f}s)"
                )
                continue
            infos.append(info)

        clips.append(Clip(file=path, created_by=created_by, about=about))
    return clips, infos


def validate_manifest(raw: dict, *, probe=None, base_dir: Path | None = None):
    """Return `(Manifest, errors)`, accumulating every problem in a single pass."""
    errors: list[str] = []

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

    timing = _parse_timing(raw.get("timing"), errors)
    audio = _parse_audio(raw.get("audio"), errors)
    # title_card is always True — the field is accepted for backward compat
    # but the value is ignored.
    _as_bool(raw.get("title_card"), default=True, field="title_card", errors=errors)
    title_card = True
    lower_thirds = _as_bool(
        raw.get("lower_thirds"), default=True, field="lower_thirds", errors=errors
    )
    section_cards = _as_bool(
        raw.get("section_cards"), default=True, field="section_cards", errors=errors
    )
    clips, infos = _validate_clips(raw.get("clips"), errors, base_dir=base_dir, probe=probe)

    # A transition has to fade across every segment, clips included, so this can
    # only be checked once the clips have been probed.
    segment_seconds = [timing.end_slate_seconds, timing.title_seconds]
    if section_cards:
        segment_seconds.append(timing.section_seconds)
    segment_seconds += [info.duration for info in infos]
    shortest = min(segment_seconds)
    if timing.transition_seconds >= shortest:
        errors.append(
            f"timing.transition_seconds must be < {shortest:.1f} "
            "(the shortest segment it has to fade across)"
        )

    slug = slugify(_clean(raw.get("slug")) or title)
    schema_version = raw.get("schema_version", SCHEMA_VERSION)
    if not isinstance(schema_version, int) or schema_version < 1:
        errors.append("schema_version must be a positive integer")
        schema_version = SCHEMA_VERSION
    elif schema_version > SCHEMA_VERSION:
        errors.append(
            f"schema_version {schema_version} is newer than this assembler "
            f"({SCHEMA_VERSION}) — upgrade tpm-highlights-video"
        )

    manifest = Manifest(
        title=title,
        date=date,
        clips=clips,
        slug=slug,
        schema_version=schema_version,
        timing=timing,
        audio=audio,
        title_card=title_card,
        lower_thirds=lower_thirds,
        section_cards=section_cards,
        clip_infos=infos,
    )
    return manifest, errors


def resolve_output_dir(output_dir: str | None) -> Path:
    if output_dir:
        return Path(_absolute(output_dir))
    return Path(_absolute(Path.home() / "Desktop"))


def describes_same_project(existing: Path, manifest: Manifest) -> bool:
    """True when `existing` is a leftover manifest for this project.

    Identity is the slug, not the date. That only matters with an explicit
    `--output-dir`: the default folder name embeds the date, so a date edit
    relocates the project and this check is never consulted.
    """
    try:
        raw = json.loads(existing.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return False
    if not isinstance(raw, dict):
        return False
    title = _clean(raw.get("title"))
    slug = slugify(_clean(raw.get("slug")) or title)
    return slug == manifest.slug


def guard_existing_output(
    output_dir: Path,
    *,
    force: bool,
    output_name: str = DEFAULT_OUTPUT_NAME,
    manifest: Manifest | None = None,
    manifest_path: Path | None = None,
) -> None:
    """Refuse to clobber an existing output file without `--force`."""
    if force:
        return

    if (output_dir / output_name).exists():
        raise ManifestError(
            f"tpm-highlights-video: {output_dir / output_name} already exists.\n\n"
            "  Re-run with --force to replace it, or pass a different --output-dir."
        )


# ---------------------------------------------------------------------------
# 3. Probing and the segment plan
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class Segment:
    kind: str  # title | section | clip | end
    name: str
    duration: float
    clip_index: int | None = None
    clip: Clip | None = None
    info: ClipInfo | None = None


def parse_probe_payload(payload: str) -> ClipInfo:
    try:
        data = json.loads(payload)
    except ValueError as exc:
        raise RenderError(f"ffprobe returned unreadable JSON: {exc}") from exc

    streams = data.get("streams") or []
    video = next((s for s in streams if s.get("codec_type") == "video"), {})
    has_audio = any(s.get("codec_type") == "audio" for s in streams)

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

    return ClipInfo(
        duration=duration,
        has_audio=has_audio,
        width=int(_as_float(video.get("width"), 0.0)),
        height=int(_as_float(video.get("height"), 0.0)),
    )


def probe_clip(tc: Toolchain, clip: Path, *, runner=None) -> ClipInfo:
    runner = subprocess.run if runner is None else runner
    argv = [
        tc.ffprobe,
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
        tail = (proc.stderr or "").strip().splitlines()[-3:]
        raise RenderError(f"ffprobe failed for {clip}: {' '.join(tail) or 'no output'}")
    return parse_probe_payload(proc.stdout)


def build_segment_plan(manifest: Manifest, infos: list[ClipInfo]) -> list[Segment]:
    # zip() would silently drop the tail and produce a short reel.
    if len(infos) != len(manifest.clips):
        raise AssembleError(
            f"tpm-highlights-video: internal error — {len(manifest.clips)} clips but "
            f"{len(infos)} probe results. Please report this."
        )
    timing = manifest.timing
    segments: list[Segment] = []
    if manifest.title_card:
        segments.append(Segment(kind="title", name="", duration=timing.title_seconds))
    for index, (clip, info) in enumerate(zip(manifest.clips, infos)):
        if manifest.section_cards:
            segments.append(
                Segment(
                    kind="section",
                    name="",
                    duration=timing.section_seconds,
                    clip_index=index,
                    clip=clip,
                    info=info,
                )
            )
        segments.append(
            Segment(
                kind="clip",
                name="",
                duration=info.duration,
                clip_index=index,
                clip=clip,
                info=info,
            )
        )
    segments.append(Segment(kind="end", name="", duration=timing.end_slate_seconds))
    return [
        Segment(
            kind=segment.kind,
            name=f"seg_{position:02d}.mp4",
            duration=segment.duration,
            clip_index=segment.clip_index,
            clip=segment.clip,
            info=segment.info,
        )
        for position, segment in enumerate(segments)
    ]


def stitch_offsets(durations: list[float], transition: float) -> list[float]:
    """Offset of the k-th transition: `sum(d[0..k-1]) - k * transition`."""
    offsets: list[float] = []
    running = 0.0
    for index, duration in enumerate(durations[:-1]):
        running += duration
        offsets.append(running - (index + 1) * transition)
    return offsets


def total_duration(durations: list[float], transition: float) -> float:
    if not durations:
        return 0.0
    return sum(durations) - transition * (len(durations) - 1)


def segment_start_times(durations: list[float], transition: float) -> list[float]:
    """When each segment begins in the finished reel (after dip-to-black overlaps)."""
    starts: list[float] = []
    running = 0.0
    for index, duration in enumerate(durations):
        starts.append(running)
        running += duration
        if index < len(durations) - 1:
            running -= transition
    return starts


def format_timestamp(seconds: float) -> str:
    """Nearest-second timestamp: `m:ss`, or `h:mm:ss` past one hour."""
    if not math.isfinite(seconds) or seconds < 0:
        seconds = 0.0
    whole = int(seconds + 0.5)
    hours, rem = divmod(whole, 3600)
    minutes, secs = divmod(rem, 60)
    if hours:
        return f"{hours}:{minutes:02d}:{secs:02d}"
    return f"{minutes}:{secs:02d}"


def chapter_summary(manifest: Manifest, plan: list[Segment], durations: list[float]) -> str:
    """Plain-text rundown a TPM can paste into Slack. One chapter per clip."""
    transition = manifest.timing.transition_seconds
    starts = segment_start_times(durations, transition)
    total = total_duration(durations, transition)
    lines = [f"{manifest.title} — {format_timestamp(total)}"]
    for segment, start in zip(plan, starts):
        stamp = format_timestamp(start)
        if segment.kind == "title":
            lines.append(f"{stamp}  Title")
        elif segment.kind == "section" and segment.clip is not None:
            lines.append(
                f"{stamp}  {segment.clip.about} — {segment.clip.created_by}"
            )
        elif segment.kind == "end":
            lines.append(f"{stamp}  End")
    return "\n".join(lines) + "\n"


# ---------------------------------------------------------------------------
# 4. Text layout
# ---------------------------------------------------------------------------

# Fonts are copied into the build directory under these names, and every FFmpeg
# process runs with `cwd` set there, so no absolute path ever reaches the filter
# parser — not even `/System/Library/Fonts/Supplemental/Arial Bold.ttf`.
FONT_BOLD = "font-bold.ttf"
FONT_REGULAR = "font-regular.ttf"

# `drawtext` does not wrap, so wrapping happens here against an average-advance
# model. Generous margins keep the estimate from ever overflowing the canvas.
AVG_ADVANCE_RATIO = 0.52

TITLE_FONT_SIZE = 84
TITLE_MAX_WIDTH = 1480
TITLE_MAX_LINES = 3
SECTION_FONT_SIZE = 56
SECTION_MAX_WIDTH = 1480
SECTION_MAX_LINES = 3
END_FONT_SIZE = 56
END_MAX_WIDTH = 1480
END_MAX_LINES = 2
DATE_FONT_SIZE = 36
BYLINE_FONT_SIZE = 32

LOWER_THIRD_W = 1300
LOWER_THIRD_X = 110
# The band is anchored by its bottom edge and grows upward, so a two-line callout
# cannot push the attribution out of the box. One line reproduces the approved
# 160 px band at y=790 exactly.
LOWER_THIRD_BOTTOM = 950
LOWER_THIRD_ALPHA = 0.86
LT_ABOUT_FONT_SIZE = 48
LT_MAX_WIDTH = 1180
LT_MAX_LINES = 2
LT_PAD_TOP = 34
LT_PAD_BOTTOM = 22
LT_LINE_HEIGHT = 56
LT_LINE_SPACING = 8
LT_GAP = 10
LT_BYLINE_HEIGHT = 38

# Title-card pills — numbered section summaries at the bottom of the title card.
PILL_FONT_SIZE = 22
PILL_HEIGHT = 38
PILL_PAD_X = 14
PILL_NUM_DESC_GAP = 8
PILL_GAP = 12
PILL_Y = 870
PILL_START_X = 120
PILL_MAX_X = 1800
PILL_BG_COLOR = "0x3D3D3D"
PILL_BORDER_COLOR = "0x555555"
PILL_BORDER_T = 2
PILL_MAX_DESC_CHARS = 25

# Section card / lower-third progress counter.
COUNTER_FONT_SIZE = 28
LT_COUNTER_FONT_SIZE = 20


def _secs(value: float) -> str:
    return f"{float(value):.3f}"


def _num(value: float) -> str:
    return f"{float(value):g}"


def max_chars_per_line(font_size: int, max_width_px: int) -> int:
    return max(1, int(max_width_px / (AVG_ADVANCE_RATIO * font_size)))


def wrap_text(text: str, *, font_size: int, max_width_px: int, max_lines: int) -> str:
    """Greedy word wrap against the average-advance model, ellipsized at `max_lines`."""
    limit = max_chars_per_line(font_size, max_width_px)
    words = (text or "").split()
    if not words:
        return ""

    lines: list[str] = []
    current = ""
    for word in words:
        while len(word) > limit:
            if current:
                lines.append(current)
                current = ""
            lines.append(word[:limit])
            word = word[limit:]
        if not current:
            current = word
        elif len(current) + 1 + len(word) <= limit:
            current = f"{current} {word}"
        else:
            lines.append(current)
            current = word
    if current:
        lines.append(current)

    if len(lines) > max_lines:
        lines = lines[:max_lines]
        last = lines[-1]
        if len(last) + 1 > limit:
            last = last[: max(0, limit - 1)].rstrip()
        lines[-1] = f"{last}…"
    return "\n".join(lines)


def write_textfile(build_dir: Path, name: str, content: str) -> str:
    """Write `content` into the build directory and return its bare filename."""
    Path(build_dir).mkdir(parents=True, exist_ok=True)
    (Path(build_dir) / name).write_text(content, encoding="utf-8")
    return name


def prepare_build_dir(build_dir: Path, tc: Toolchain) -> tuple[Path, bool]:
    """Create `build/` if needed and copy fonts in under bare names.

    Returns `(path, created)` so the caller can leave a pre-existing directory
    alone at the end of the run instead of `rmtree`-ing someone else's files.
    """
    build_dir = Path(build_dir)
    created = not build_dir.exists()
    build_dir.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(tc.font_bold, build_dir / FONT_BOLD)
    shutil.copyfile(tc.font_regular, build_dir / FONT_REGULAR)
    return build_dir, created


# ---------------------------------------------------------------------------
# 4b. Pill layout
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class PillSpec:
    x: int
    width: int
    num_file: str
    desc_file: str


_PILL_FILLER_WORDS = {
    "a", "an", "the", "in", "of", "for", "and", "with", "on", "to",
    "from", "via", "demo", "demos", "workflow", "workflows", "feature",
    "features", "new", "using", "within", "across",
}


def pill_desc(about: str) -> str:
    """Shorten about text to fit a title-card pill without ellipsis.

    Progressively strips filler words and then trims trailing words until
    the result fits within PILL_MAX_DESC_CHARS.  Never adds '…'.
    """
    about = (about or "").strip()
    if len(about) <= PILL_MAX_DESC_CHARS:
        return about
    words = about.split()
    kept = [w for w in words if w.lower() not in _PILL_FILLER_WORDS]
    if not kept:
        kept = words[:1]
    result = " ".join(kept)
    while len(result) > PILL_MAX_DESC_CHARS and len(kept) > 1:
        kept.pop()
        result = " ".join(kept)
    if len(result) > PILL_MAX_DESC_CHARS:
        result = result[:PILL_MAX_DESC_CHARS].rstrip()
    return result


def _pill_text_width(text: str, font_size: int) -> int:
    return int(len(text) * AVG_ADVANCE_RATIO * font_size)


def layout_pills(clips: list[Clip], font_size: int = PILL_FONT_SIZE) -> list[PillSpec]:
    """Compute pill positions across the title card. Stops when pills exceed PILL_MAX_X."""
    pills: list[PillSpec] = []
    x = PILL_START_X
    for index, clip in enumerate(clips):
        num = f"{index + 1:02d}"
        desc = pill_desc(clip.about)
        num_w = _pill_text_width(num, font_size)
        desc_w = _pill_text_width(desc, font_size)
        width = PILL_PAD_X + num_w + PILL_NUM_DESC_GAP + desc_w + PILL_PAD_X
        if x + width > PILL_MAX_X and pills:
            break
        pills.append(PillSpec(
            x=x,
            width=width,
            num_file=f"t_pill_{index + 1:02d}_num.txt",
            desc_file=f"t_pill_{index + 1:02d}_desc.txt",
        ))
        x += width + PILL_GAP
    return pills


# ---------------------------------------------------------------------------
# 5. Filter graph builders
# ---------------------------------------------------------------------------


def _drawtext(
    *,
    font: str,
    textfile: str,
    size: int,
    color: str,
    x: str,
    y: str,
    line_spacing: int | None = None,
) -> str:
    parts = [
        f"drawtext=fontfile={font}",
        f"textfile={textfile}",
        # `textfile=` keeps text out of the graph, but drawtext still runs strftime
        # and `%{…}` expansion over the file's contents; "100% done" would abort the
        # render. Every string here is free text typed by a TPM, so expand nothing.
        "expansion=none",
        f"fontsize={size}",
        f"fontcolor={color}",
        f"x={x}",
        f"y={y}",
    ]
    if line_spacing is not None:
        parts.append(f"line_spacing={line_spacing}")
    return ":".join(parts)


def _silent_audio(seconds: float) -> str:
    return (
        f"anullsrc=channel_layout=stereo:sample_rate={SAMPLE_RATE},"
        f"atrim=duration={_secs(seconds)},asetpts=PTS-STARTPTS[a]"
    )


def _card_base(seconds: float) -> str:
    return f"color=c={STEEL}:s={CANVAS_W}x{CANVAS_H}:d={_secs(seconds)}:r={FPS},format=rgb24"


def title_card_graph(
    title_file: str,
    date_file: str,
    seconds: float,
    *,
    pills: list[PillSpec] | None = None,
) -> str:
    parts = [
        _card_base(seconds),
        f"drawbox=x=160:y=380:w=8:h=320:color={ZESTY}:t=fill",
        _drawtext(
            font=FONT_BOLD,
            textfile=title_file,
            size=TITLE_FONT_SIZE,
            color=PAPER,
            x="210",
            y="(h-text_h)/2-40",
            line_spacing=18,
        ),
        _drawtext(
            font=FONT_REGULAR,
            textfile=date_file,
            size=DATE_FONT_SIZE,
            color=ZESTY,
            x="210",
            y="760",
        ),
    ]
    for pill in (pills or []):
        parts.append(
            f"drawbox=x={pill.x}:y={PILL_Y}:w={pill.width}:h={PILL_HEIGHT}"
            f":color={PILL_BG_COLOR}:t=fill"
        )
        parts.append(
            f"drawbox=x={pill.x}:y={PILL_Y}:w={pill.width}:h={PILL_HEIGHT}"
            f":color={PILL_BORDER_COLOR}:t={PILL_BORDER_T}"
        )
        num_x = pill.x + PILL_PAD_X
        num_w = _pill_text_width("01", PILL_FONT_SIZE)
        desc_x = num_x + num_w + PILL_NUM_DESC_GAP
        parts.append(
            _drawtext(
                font=FONT_BOLD,
                textfile=pill.num_file,
                size=PILL_FONT_SIZE,
                color=ZESTY,
                x=str(num_x),
                y=str(PILL_Y + 8),
            )
        )
        parts.append(
            _drawtext(
                font=FONT_REGULAR,
                textfile=pill.desc_file,
                size=PILL_FONT_SIZE,
                color=PAPER,
                x=str(desc_x),
                y=str(PILL_Y + 8),
            )
        )
    parts.append("format=yuv420p[v]")
    video = ",".join(parts)
    return f"{video};{_silent_audio(seconds)}"


def section_card_graph(
    about_file: str,
    by_file: str,
    seconds: float,
    *,
    counter_file: str | None = None,
) -> str:
    parts = [
        _card_base(seconds),
        f"drawbox=x=160:y=470:w=8:h=140:color={ZESTY}:t=fill",
    ]
    if counter_file:
        parts.append(
            _drawtext(
                font=FONT_BOLD,
                textfile=counter_file,
                size=COUNTER_FONT_SIZE,
                color=ZESTY,
                x="210",
                y="370",
            )
        )
    parts.extend([
        _drawtext(
            font=FONT_BOLD,
            textfile=about_file,
            size=SECTION_FONT_SIZE,
            color=PAPER,
            x="210",
            y="(h-text_h)/2-30",
            line_spacing=14,
        ),
        _drawtext(
            font=FONT_REGULAR,
            textfile=by_file,
            size=BYLINE_FONT_SIZE,
            color=ZESTY,
            x="210",
            y="780",
        ),
        "format=yuv420p[v]",
    ])
    video = ",".join(parts)
    return f"{video};{_silent_audio(seconds)}"


def end_slate_graph(title_file: str, date_file: str, seconds: float) -> str:
    video = ",".join(
        [
            _card_base(seconds),
            _drawtext(
                font=FONT_BOLD,
                textfile=title_file,
                size=END_FONT_SIZE,
                color=PAPER,
                x="(w-text_w)/2",
                y="(h-text_h)/2-60",
                line_spacing=14,
            ),
            f"drawbox=x=810:y=580:w=300:h=8:color={ZESTY}:t=fill",
            _drawtext(
                font=FONT_REGULAR,
                textfile=date_file,
                size=BYLINE_FONT_SIZE,
                color=ZESTY,
                x="(w-text_w)/2",
                y="640",
            ),
            "format=yuv420p[v]",
        ]
    )
    return f"{video};{_silent_audio(seconds)}"


def lower_third_about_height(about_lines: int) -> int:
    lines = max(1, about_lines)
    return lines * LT_LINE_HEIGHT + (lines - 1) * LT_LINE_SPACING


def lower_third_height(about_lines: int) -> int:
    return (
        LT_PAD_TOP
        + lower_third_about_height(about_lines)
        + LT_GAP
        + LT_BYLINE_HEIGHT
        + LT_PAD_BOTTOM
    )


def lower_third_graph(
    about_file: str,
    by_file: str,
    timing: Timing,
    *,
    about_lines: int = 1,
    counter_file: str | None = None,
) -> str:
    """The translucent callout band, produced as an RGBA overlay labelled `[lt]`."""
    fade_out_start = timing.lower_third_out - timing.lower_third_fade
    height = lower_third_height(about_lines)
    byline_y = LT_PAD_TOP + lower_third_about_height(about_lines) + LT_GAP
    parts = [
        f"color=c={STEEL}:s={LOWER_THIRD_W}x{height}"
        f":d={_secs(timing.lower_third_out)}:r={FPS}",
        "format=rgba",
        f"colorchannelmixer=aa={LOWER_THIRD_ALPHA}",
        f"drawbox=x=0:y=0:w=6:h={height}:color={ZESTY}:t=fill",
        _drawtext(
            font=FONT_BOLD,
            textfile=about_file,
            size=LT_ABOUT_FONT_SIZE,
            color=PAPER,
            x="40",
            y=str(LT_PAD_TOP),
            line_spacing=LT_LINE_SPACING,
        ),
        _drawtext(
            font=FONT_REGULAR,
            textfile=by_file,
            size=BYLINE_FONT_SIZE,
            color=ZESTY,
            x="40",
            y=str(byline_y),
        ),
    ]
    if counter_file:
        parts.append(
            _drawtext(
                font=FONT_REGULAR,
                textfile=counter_file,
                size=LT_COUNTER_FONT_SIZE,
                color=ZESTY,
                x=str(LOWER_THIRD_W - 100),
                y=str(LT_PAD_TOP),
            )
        )
    parts.extend([
        f"fade=t=in:st={_secs(timing.lower_third_in)}"
        f":d={_secs(timing.lower_third_fade)}:alpha=1",
        f"fade=t=out:st={_secs(fade_out_start)}"
        f":d={_secs(timing.lower_third_fade)}:alpha=1[lt]",
    ])
    return ",".join(parts)


def loudnorm_targets(audio: AudioSettings) -> str:
    return (
        f"I={_num(audio.target_i)}:TP={_num(audio.target_tp)}:LRA={_num(audio.target_lra)}"
    )


def _clip_audio_chain(info: ClipInfo, audio: AudioSettings, loudnorm) -> str:
    duration = info.duration
    if not info.has_audio:
        return _silent_audio(duration)

    fade = min(audio.fade_seconds, duration / 4)
    fade_out_start = max(0.0, duration - fade)
    chain = [f"[0:a]loudnorm={loudnorm_targets(audio)}"]
    if loudnorm:
        chain[0] += (
            f":measured_I={loudnorm['input_i']}"
            f":measured_TP={loudnorm['input_tp']}"
            f":measured_LRA={loudnorm['input_lra']}"
            f":measured_thresh={loudnorm['input_thresh']}"
            f":offset={loudnorm['target_offset']}"
            ":linear=true"
        )
    chain.extend(
        [
            # loudnorm resamples to 192 kHz internally, so this has to come after it.
            f"aresample={SAMPLE_RATE}",
            "aformat=channel_layouts=stereo",
            f"afade=t=in:st=0:d={_secs(fade)}",
            f"afade=t=out:st={_secs(fade_out_start)}:d={_secs(fade)}",
            f"atrim=duration={_secs(duration)}",
            "asetpts=PTS-STARTPTS[a]",
        ]
    )
    return ",".join(chain)


def clip_graph(
    *,
    info: ClipInfo,
    about_file: str,
    by_file: str,
    timing: Timing,
    audio: AudioSettings,
    loudnorm=None,
    about_lines: int = 1,
    lower_thirds: bool = True,
    counter_file: str | None = None,
) -> str:
    """Normalize one clip to the canonical intermediate, optionally with a callout."""
    audio_chain = _clip_audio_chain(info, audio, loudnorm)
    video = [
        f"[0:v]scale={CANVAS_W}:{CANVAS_H}:force_original_aspect_ratio=decrease",
        f"pad={CANVAS_W}:{CANVAS_H}:(ow-iw)/2:(oh-ih)/2:color={STEEL}",
        "setsar=1",
        f"fps={FPS}",
    ]
    if not lower_thirds:
        video += [
            f"trim=duration={_secs(info.duration)}",
            "setpts=PTS-STARTPTS",
            "tpad=stop_mode=clone:stop=-1",
            "format=yuv420p[v]",
        ]
        return ";".join([",".join(video), audio_chain])

    video.append("format=rgb24[base]")
    band = lower_third_graph(
        about_file, by_file, timing, about_lines=about_lines, counter_file=counter_file,
    )
    band_y = LOWER_THIRD_BOTTOM - lower_third_height(about_lines)
    composite = ",".join(
        [
            f"[base][lt]overlay=x={LOWER_THIRD_X}:y={band_y}:eof_action=pass:shortest=0",
            f"trim=duration={_secs(info.duration)}",
            "setpts=PTS-STARTPTS",
            "tpad=stop_mode=clone:stop=-1",
            "format=yuv420p[v]",
        ]
    )
    return ";".join([",".join(video), band, composite, audio_chain])


def stitch_graph(offset: float, transition: float) -> str:
    """Two-input dip-to-black join.

    FFmpeg 9's `xfade` ends the video track at the longest *input file* when
    three or more clips are chained in one graph — audio keeps going, picture
    dies. Pairwise joins do not have that ceiling.
    """
    return ";".join(
        [
            f"[0:v]fps={FPS},settb=AVTB,setpts=PTS-STARTPTS[v0]",
            f"[1:v]fps={FPS},settb=AVTB,setpts=PTS-STARTPTS[v1]",
            f"[0:a]aresample={SAMPLE_RATE},asetpts=PTS-STARTPTS[a0]",
            f"[1:a]aresample={SAMPLE_RATE},asetpts=PTS-STARTPTS[a1]",
            f"[v0][v1]xfade=transition=fadeblack"
            f":duration={_secs(transition)}:offset={_secs(offset)}[vx]",
            f"[a0][a1]acrossfade=d={_secs(transition)}:c1=tri:c2=tri[ax]",
            f"[vx]fps={FPS},settb=AVTB,setpts=PTS-STARTPTS,format=yuv420p[v]",
            f"[ax]asetpts=PTS-STARTPTS[a]",
        ]
    )


# ---------------------------------------------------------------------------
# 5b. Loudness analysis
# ---------------------------------------------------------------------------


def loudnorm_pass1_argv(tc: Toolchain, clip: Path, audio: AudioSettings) -> list[str]:
    return [
        tc.ffmpeg,
        "-hide_banner",
        "-nostdin",
        "-i",
        str(clip),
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


def measure_loudness(tc: Toolchain, clip: Path, audio: AudioSettings, *, runner=None) -> dict | None:
    """Pass 1 of the two-pass loudnorm. Returns `None` so the caller can degrade."""
    runner = subprocess.run if runner is None else runner
    try:
        proc = runner(
            loudnorm_pass1_argv(tc, clip, audio),
            capture_output=True,
            text=True,
            check=False,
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


# ---------------------------------------------------------------------------
# CLI
# ---------------------------------------------------------------------------


class _AssemblerParser(argparse.ArgumentParser):
    """Usage errors exit 3 (invalid inputs), not 2 (toolchain unusable)."""

    def error(self, message: str) -> None:
        self.print_usage(sys.stderr)
        raise ManifestError(f"tpm-highlights-video: {message}")


def build_parser() -> argparse.ArgumentParser:
    parser = _AssemblerParser(
        prog="assemble.py",
        description="Assemble a Workiva-branded highlights reel from local clips.",
    )
    parser.add_argument(
        "--manifest",
        help="path to manifest.json (required unless --check, --install, or --list-clips)",
    )
    parser.add_argument("--output-dir", help="output folder (default ~/Desktop)")
    parser.add_argument(
        "--output-name",
        default=DEFAULT_OUTPUT_NAME,
        help=f"filename for the output (default {DEFAULT_OUTPUT_NAME})",
    )
    parser.add_argument("--check", action="store_true", help="report toolchain status and exit")
    parser.add_argument(
        "--install",
        action="store_true",
        help="install a drawtext-capable FFmpeg (ffmpeg-full on macOS) and exit",
    )
    parser.add_argument(
        "--list-clips",
        metavar="DIR",
        help="print video files in DIR (non-recursive) and exit",
    )
    parser.add_argument(
        "--validate-only", action="store_true", help="validate the manifest and exit"
    )
    parser.add_argument(
        "--dry-run", action="store_true", help="print every FFmpeg command, render nothing"
    )
    parser.add_argument(
        "--force", action="store_true", help="overwrite an existing output file"
    )
    parser.add_argument(
        "--keep-intermediates", action="store_true", help="keep the build/ directory"
    )
    parser.add_argument("--font-bold", help="override the bold face")
    parser.add_argument("--font-regular", help="override the regular face")
    parser.add_argument("--ffmpeg", help="override the ffmpeg binary")
    parser.add_argument("--ffprobe", help="override the ffprobe binary")
    parser.add_argument("-v", "--verbose", action="store_true", help="stream FFmpeg output")
    return parser


def list_clip_files(folder) -> list[Path]:
    """Absolute paths of video files in `folder`, sorted by name. Not recursive."""
    root = Path(folder).expanduser()
    if not root.exists():
        raise ManifestError(f"tpm-highlights-video: folder not found: {root}")
    if not root.is_dir():
        raise ManifestError(f"tpm-highlights-video: not a directory: {root}")
    clips = [
        Path(_absolute(path))
        for path in sorted(root.iterdir(), key=lambda item: item.name.lower())
        if path.is_file() and path.suffix.lower() in CLIP_EXTENSIONS
    ]
    return clips


def install_command(*, platform: str | None = None, which=None) -> list[str]:
    """The one-shot package command that yields a drawtext-capable FFmpeg."""
    platform = sys.platform if platform is None else platform
    which = shutil.which if which is None else which
    if platform == "darwin":
        brew = which("brew")
        if not brew:
            raise ToolchainError(
                install_help(
                    "Homebrew is required to install ffmpeg-full on macOS",
                    found="no `brew` on PATH",
                    needed="Homebrew, then `brew install ffmpeg-full`",
                )
            )
        return [brew, "install", "ffmpeg-full"]
    if platform.startswith("linux"):
        if which("apt-get"):
            return ["sudo", "apt-get", "install", "-y", "ffmpeg"]
        if which("dnf"):
            return ["sudo", "dnf", "install", "-y", "ffmpeg"]
        raise ToolchainError(
            install_help(
                "no supported package manager found",
                found="neither apt-get nor dnf on PATH",
                needed="ffmpeg from your distro (must include libfreetype / drawtext)",
            )
        )
    if platform == "win32":
        winget = which("winget")
        if not winget:
            raise ToolchainError(
                install_help(
                    "winget is required to install FFmpeg on Windows",
                    found="no `winget` on PATH",
                    needed="winget, then Gyan.FFmpeg",
                )
            )
        return [
            winget,
            "install",
            "--id",
            "Gyan.FFmpeg",
            "-e",
            "--accept-package-agreements",
            "--accept-source-agreements",
        ]
    raise ToolchainError(
        install_help(
            f"no install recipe for platform {platform!r}",
            found=platform,
            needed="a drawtext-capable FFmpeg listed in the install block",
        )
    )


def run_install(
    args,
    *,
    env=None,
    emit,
    runner=None,
    platform: str | None = None,
    which=None,
) -> int:
    argv = install_command(platform=platform, which=which)
    if (platform or sys.platform) == "darwin" and argv[-1] != "ffmpeg-full":
        raise ToolchainError(
            "tpm-highlights-video: internal error — macOS install must be ffmpeg-full"
        )
    emit("tpm-highlights-video: installing a drawtext-capable FFmpeg (one-time)")
    emit("  " + " ".join(argv))
    runner = subprocess.run if runner is None else runner
    try:
        proc = runner(argv, check=False)
    except OSError as exc:
        raise ToolchainError(
            install_help(
                f"could not start the installer: {exc}",
                found="installer failed to launch",
                needed="a drawtext-capable FFmpeg",
            )
        ) from exc
    code = getattr(proc, "returncode", 0)
    if code not in (0, None):
        raise ToolchainError(
            install_help(
                f"installer exited {code}",
                found="package install failed",
                needed="a drawtext-capable FFmpeg",
            )
        )
    emit(toolchain_report(resolve_toolchain(args, env=env)))
    return EXIT_OK


def toolchain_report(tc: Toolchain) -> str:
    return "\n".join(
        [
            "tpm-highlights-video: toolchain OK",
            f"  ffmpeg:        {tc.ffmpeg} ({tc.version})",
            f"  ffprobe:       {tc.ffprobe}",
            f"  drawtext:      {'yes' if tc.has_drawtext else 'no'}",
            f"  font (bold):   {tc.font_bold}",
            f"  font (reg):    {tc.font_regular}",
        ]
    )


def main(argv=None, *, env=None, out=None) -> int:
    parser = build_parser()
    env = os.environ if env is None else env
    emit = print if out is None else out

    try:
        args = parser.parse_args(argv)
        if args.install:
            return run_install(args, env=env, emit=emit)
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
                "tpm-highlights-video: --manifest is required "
                "(or use --check, --install, or --list-clips)"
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
        # Probe when a usable FFmpeg is around, so the clip-duration and
        # transition-length rules are checked here rather than at render time.
        try:
            tc = resolve_toolchain(args, env=env)
        except ToolchainError:
            tc = None
        _, errors = validate_manifest(
            raw,
            base_dir=manifest_path.parent,
            probe=(lambda path: probe_clip(tc, path)) if tc else None,
        )
        if errors:
            raise ManifestError(format_manifest_errors(errors))
        emit(
            "manifest OK"
            if tc
            else "manifest OK (clip durations not checked — no usable FFmpeg found)"
        )
        return EXIT_OK

    tc = resolve_toolchain(args, env=env)
    manifest, errors = validate_manifest(
        raw,
        base_dir=manifest_path.parent,
        probe=lambda path: probe_clip(tc, path),
    )
    if errors:
        raise ManifestError(format_manifest_errors(errors))

    plan = build_segment_plan(manifest, manifest.clip_infos)

    output_dir = resolve_output_dir(args.output_dir)
    output = output_dir / output_name
    guard_existing_output(output_dir, force=args.force, output_name=output_name)
    build_dir = output_dir / "build"

    if args.dry_run:
        emit(dry_run_report(tc, manifest, plan, build_dir, output))
        return EXIT_OK

    return render(
        tc, manifest, plan, output_dir,
        args=args, emit=emit, output_name=output_name,
        manifest_path=manifest_path,
    )


# ---------------------------------------------------------------------------
# 6. Rendering
# ---------------------------------------------------------------------------

INTERMEDIATE_ENCODE = (
    "-c:v", "libx264", "-crf", "18", "-preset", "veryfast",
    "-pix_fmt", "yuv420p", "-r", str(FPS),
    "-c:a", "aac", "-b:a", "192k", "-ar", str(SAMPLE_RATE), "-ac", "2",
)
FINAL_ENCODE = (
    "-c:v", "libx264", "-crf", "20", "-preset", "medium",
    "-pix_fmt", "yuv420p", "-r", str(FPS),
    "-c:a", "aac", "-b:a", "192k", "-ar", str(SAMPLE_RATE), "-ac", "2",
    "-movflags", "+faststart",
)


@dataclass
class Command:
    label: str
    argv: list[str]


def _byline(name: str) -> str:
    return f"Created by {name}"


def segment_texts(manifest: Manifest, plan: list[Segment]) -> dict[str, str]:
    """Every string that reaches `drawtext`, keyed by its build-directory filename."""
    total_clips = len(manifest.clips)
    texts: dict[str, str] = {
        "t_title.txt": wrap_text(
            manifest.title,
            font_size=TITLE_FONT_SIZE,
            max_width_px=TITLE_MAX_WIDTH,
            max_lines=TITLE_MAX_LINES,
        ),
        "t_date.txt": manifest.date,
        "t_end_title.txt": wrap_text(
            manifest.title,
            font_size=END_FONT_SIZE,
            max_width_px=END_MAX_WIDTH,
            max_lines=END_MAX_LINES,
        ),
        "t_end_date.txt": manifest.date,
    }
    # Pill text files for the title card.
    pills = layout_pills(manifest.clips)
    for index, clip in enumerate(manifest.clips):
        num = f"{index + 1:02d}"
        pill_key_num = f"t_pill_{index + 1:02d}_num.txt"
        pill_key_desc = f"t_pill_{index + 1:02d}_desc.txt"
        if any(p.num_file == pill_key_num for p in pills):
            texts[pill_key_num] = num
            texts[pill_key_desc] = pill_desc(clip.about)
    # Counter and section/clip text files.
    for segment in plan:
        if segment.clip is None or segment.clip_index is None:
            continue
        index = segment.clip_index + 1
        counter_text = f"{index:02d} / {total_clips:02d}"
        texts[f"t_counter_{index:02d}.txt"] = counter_text
        if segment.kind == "section":
            texts[f"t_sec_{index:02d}_about.txt"] = wrap_text(
                segment.clip.about,
                font_size=SECTION_FONT_SIZE,
                max_width_px=SECTION_MAX_WIDTH,
                max_lines=SECTION_MAX_LINES,
            )
            texts[f"t_sec_{index:02d}_by.txt"] = _byline(segment.clip.created_by)
        elif segment.kind == "clip" and manifest.lower_thirds:
            texts[f"t_lt_{index:02d}_about.txt"] = lower_third_text(segment.clip.about)
            texts[f"t_lt_{index:02d}_by.txt"] = _byline(segment.clip.created_by)
    return texts


def lower_third_text(about: str) -> str:
    return wrap_text(
        about,
        font_size=LT_ABOUT_FONT_SIZE,
        max_width_px=LT_MAX_WIDTH,
        max_lines=LT_MAX_LINES,
    )


def segment_graph(segment: Segment, manifest: Manifest, loudnorm=None) -> str:
    index = (segment.clip_index or 0) + 1
    counter_file = f"t_counter_{index:02d}.txt"
    if segment.kind == "title":
        pills = layout_pills(manifest.clips)
        return title_card_graph("t_title.txt", "t_date.txt", segment.duration, pills=pills)
    if segment.kind == "end":
        return end_slate_graph("t_end_title.txt", "t_end_date.txt", segment.duration)
    if segment.kind == "section":
        return section_card_graph(
            f"t_sec_{index:02d}_about.txt",
            f"t_sec_{index:02d}_by.txt",
            segment.duration,
            counter_file=counter_file,
        )
    about = segment.clip.about if segment.clip else ""
    return clip_graph(
        info=segment.info,
        about_file=f"t_lt_{index:02d}_about.txt",
        by_file=f"t_lt_{index:02d}_by.txt",
        timing=manifest.timing,
        audio=manifest.audio,
        loudnorm=loudnorm,
        about_lines=len(lower_third_text(about).split("\n")),
        lower_thirds=manifest.lower_thirds,
        counter_file=counter_file if manifest.lower_thirds else None,
    )


def segment_command(
    tc: Toolchain, segment: Segment, manifest: Manifest, *, loudnorm=None, verbose=False
) -> Command:
    argv = [tc.ffmpeg, "-y", "-hide_banner", "-nostdin"]
    argv += ["-loglevel", "info" if verbose else "error"]
    if segment.kind == "clip" and segment.clip is not None:
        argv += ["-i", str(segment.clip.file)]
    argv += [
        "-filter_complex",
        segment_graph(segment, manifest, loudnorm),
        "-map", "[v]",
        "-map", "[a]",
        "-t", _secs(segment.duration),
        *INTERMEDIATE_ENCODE,
        segment.name,
    ]
    return Command(label=segment.name, argv=argv)


def _stitch_argv(
    tc: Toolchain,
    left: str,
    right: str,
    dest: str,
    *,
    offset: float,
    duration: float,
    transition: float,
    encode: tuple[str, ...],
    verbose: bool,
) -> list[str]:
    argv = [tc.ffmpeg, "-y", "-hide_banner", "-nostdin"]
    argv += ["-loglevel", "info" if verbose else "error"]
    argv += ["-i", left, "-i", right]
    argv += ["-filter_complex", stitch_graph(offset, transition)]
    argv += [
        "-map", "[v]",
        "-map", "[a]",
        "-t", _secs(duration),
        *encode,
        dest,
    ]
    return argv


def stitch_commands(
    tc: Toolchain, plan: list[Segment], durations: list[float], transition: float,
    output: Path, *, verbose=False
) -> list[Command]:
    """Join segments pairwise. One mega-graph truncates video on FFmpeg 9."""
    if not plan:
        return []
    if len(plan) == 1:
        argv = [tc.ffmpeg, "-y", "-hide_banner", "-nostdin"]
        argv += ["-loglevel", "info" if verbose else "error"]
        argv += [
            "-i", plan[0].name,
            "-map", "0:v",
            "-map", "0:a",
            *FINAL_ENCODE,
            str(output),
        ]
        return [Command(label=output.name, argv=argv)]

    commands: list[Command] = []
    current = plan[0].name
    running = durations[0]
    for index in range(1, len(plan)):
        is_last = index == len(plan) - 1
        dest = str(output) if is_last else f"join_{index:02d}.mp4"
        out_dur = running + durations[index] - transition
        argv = _stitch_argv(
            tc,
            current,
            plan[index].name,
            dest,
            offset=running - transition,
            duration=out_dur,
            transition=transition,
            encode=FINAL_ENCODE if is_last else INTERMEDIATE_ENCODE,
            verbose=verbose,
        )
        commands.append(Command(label=Path(dest).name, argv=argv))
        current = dest if is_last else f"join_{index:02d}.mp4"
        running = out_dur
    return commands


def dry_run_report(
    tc: Toolchain, manifest: Manifest, plan: list[Segment], build_dir: Path, output: Path
) -> str:
    durations = [segment.duration for segment in plan]
    transition = manifest.timing.transition_seconds
    lines = [
        "tpm-highlights-video: dry run — nothing was written.",
        "",
        f"  ffmpeg:  {tc.ffmpeg} ({tc.version})",
        f"  output:  {output}",
        "",
        "  Segments",
        "    #  kind     duration  file",
    ]
    for position, segment in enumerate(plan):
        lines.append(
            f"    {position:<2} {segment.kind:<8} {segment.duration:>8.2f}  {segment.name}"
        )
    offsets = stitch_offsets(durations, transition)
    rundown = chapter_summary(manifest, plan, durations).rstrip()
    lines += [
        "",
        "  Timeline",
        f"    total {total_duration(durations, transition):.2f}s "
        f"({len(plan)} segments, {len(offsets)} × {transition:g}s transitions)",
        f"    transition offsets: {', '.join(f'{o:.2f}' for o in offsets) or 'none'}",
        "",
        "  Chapters",
    ]
    for line in rundown.splitlines():
        lines.append(f"    {line}")
    lines += [
        "",
        f"  Commands (cwd = {build_dir})",
    ]
    commands = [
        segment_command(tc, segment, manifest) for segment in plan
    ]
    commands.extend(stitch_commands(tc, plan, durations, transition, output))
    for command in commands:
        lines.append(f"    [{command.label}] {_quote_argv(command.argv)}")
    return "\n".join(lines)


def _quote_argv(argv: list[str]) -> str:
    """Render an argv as a copy-pasteable shell command for the log and --dry-run."""
    return shlex.join(argv)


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

    def command(self, command: Command, cwd: Path, seconds: float) -> None:
        self.lines.append(f"[{command.label}] {seconds:.1f}s  (cwd={cwd})")
        self.lines.append(f"  {_quote_argv(command.argv)}")

    def warn(self, text: str) -> None:
        self.lines.append(f"WARNING: {text}")

    def save(self) -> None:
        self.path.write_text("\n".join(self.lines) + "\n", encoding="utf-8")


def _execute(command: Command, cwd: Path, log: BuildLog, *, verbose: bool) -> None:
    started = datetime.now()
    proc = subprocess.run(
        command.argv,
        cwd=str(cwd),
        stdout=None if verbose else subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        check=False,
    )
    if verbose and proc.stderr:
        sys.stderr.write(proc.stderr)
    log.command(command, cwd, (datetime.now() - started).total_seconds())
    if proc.returncode != 0:
        tail = "\n".join((proc.stderr or "").strip().splitlines()[-12:])
        log.record(f"  FAILED (exit {proc.returncode})\n{tail}")
        log.save()
        raise RenderError(
            f"tpm-highlights-video: FFmpeg failed while rendering {command.label} "
            f"(exit {proc.returncode}).\n\n"
            f"  Command: {_quote_argv(command.argv)}\n"
            f"  Run from: {cwd}\n\n{tail}\n\n"
            f"  Full log: {log.path}"
        )


def reclaim_build_dir(build_dir: Path, *, created: bool, keep: bool, log: "BuildLog") -> None:
    """Remove `build/` only when this run created it and the caller did not ask to keep it."""
    if keep:
        log.record("kept build/ (--keep-intermediates)")
        return
    if created:
        shutil.rmtree(build_dir, ignore_errors=True)
        log.record("build/ removed (pass --keep-intermediates to keep it)")
        return
    log.record("left pre-existing build/ in place")


def _cleanup_artifacts(log_path: Path, manifest_path: Path | None) -> None:
    """Remove build-log.txt and manifest.json after a successful render."""
    log_path.unlink(missing_ok=True)
    if manifest_path is not None:
        manifest_path.unlink(missing_ok=True)


def render(
    tc: Toolchain,
    manifest: Manifest,
    plan: list[Segment],
    output_dir: Path,
    *,
    args,
    emit,
    output_name: str = DEFAULT_OUTPUT_NAME,
    manifest_path: Path | None = None,
) -> int:
    output_dir.mkdir(parents=True, exist_ok=True)
    output = output_dir / output_name
    guard_existing_output(
        output_dir,
        force=bool(getattr(args, "force", False)),
        output_name=output_name,
    )
    build_dir, created_build_dir = prepare_build_dir(output_dir / "build", tc)
    log_path = output_dir / "build-log.txt"
    log = BuildLog(log_path)
    succeeded = False
    try:
        result = _render_body(
            tc,
            manifest,
            plan,
            output_dir,
            output,
            build_dir,
            created_build_dir,
            log,
            args=args,
            emit=emit,
        )
        succeeded = result == EXIT_OK
        return result
    finally:
        if succeeded:
            _cleanup_artifacts(log_path, manifest_path)
        else:
            log.save()


def _render_body(
    tc: Toolchain,
    manifest: Manifest,
    plan: list[Segment],
    output_dir: Path,
    output: Path,
    build_dir: Path,
    created_build_dir: bool,
    log: BuildLog,
    *,
    args,
    emit,
) -> int:
    log.record(f"ffmpeg: {tc.ffmpeg} ({tc.version})")
    log.record(f"fonts:  {tc.font_bold} / {tc.font_regular}")
    log.record("")

    for name, content in segment_texts(manifest, plan).items():
        write_textfile(build_dir, name, content)

    measurements: dict[int, dict | None] = {}
    for index, clip in enumerate(manifest.clips):
        info = next(
            (s.info for s in plan if s.kind == "clip" and s.clip_index == index), None
        )
        if info is None or not info.has_audio:
            measurements[index] = None
            log.warn(f"clip {index + 1} has no audio stream — inserting silence")
            continue
        measured = measure_loudness(tc, clip.file, manifest.audio)
        measurements[index] = measured
        if measured is None:
            log.warn(
                f"clip {index + 1}: loudness measurement failed — "
                "falling back to single-pass dynamic loudnorm"
            )

    for segment in plan:
        loudnorm = (
            measurements.get(segment.clip_index) if segment.kind == "clip" else None
        )
        command = segment_command(
            tc, segment, manifest, loudnorm=loudnorm, verbose=args.verbose
        )
        _execute(command, build_dir, log, verbose=args.verbose)

    # Stitch against the durations FFmpeg actually produced, not the nominal plan.
    actual = [probe_clip(tc, build_dir / segment.name).duration for segment in plan]
    log.record(f"segment durations: {', '.join(f'{d:.3f}' for d in actual)}")
    transition = manifest.timing.transition_seconds
    for command in stitch_commands(
        tc, plan, actual, transition, output, verbose=args.verbose
    ):
        _execute(command, build_dir, log, verbose=args.verbose)

    log.record(f"total duration: {total_duration(actual, transition):.3f}s")
    rundown = chapter_summary(manifest, plan, actual)
    reclaim_build_dir(
        build_dir,
        created=created_build_dir,
        keep=bool(getattr(args, "keep_intermediates", False)),
        log=log,
    )

    emit(f"tpm-highlights-video: reel complete ({total_duration(actual, transition):.1f}s)")
    for line in rundown.rstrip("\n").splitlines():
        emit(line)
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
