"""
Parse YAML through `scripts/yaml-to-json.mjs` (the `yaml` npm devDependency).

CI's Python here is stdlib-only (no PyYAML), but every job that runs these
validators has run `pnpm install`, so a real YAML parser is one `node` call away.
"""

from __future__ import annotations

import json
import subprocess
from pathlib import Path

BRIDGE = Path(__file__).resolve().parent / "yaml-to-json.mjs"


class YamlBridgeError(RuntimeError):
    """The Node YAML bridge could not run (node missing or `pnpm install` not done)."""


def load_many(texts: list[str]) -> list[tuple[object, str | None]]:
    """Parse each YAML string; return (value, None) or (None, error message) per input."""
    if not texts:
        return []
    try:
        proc = subprocess.run(
            ["node", str(BRIDGE)],
            input=json.dumps(texts),
            capture_output=True,
            text=True,
            check=False,
        )
    except FileNotFoundError as exc:
        raise YamlBridgeError("node is not on PATH; the YAML parser needs Node.") from exc
    if proc.returncode != 0:
        raise YamlBridgeError(
            f"{BRIDGE.name} failed (exit {proc.returncode}); run `pnpm install` first. "
            f"{proc.stderr.strip()}"
        )
    return [(item.get("value"), item.get("error")) for item in json.loads(proc.stdout)]


def load(text: str) -> tuple[object, str | None]:
    return load_many([text])[0]
