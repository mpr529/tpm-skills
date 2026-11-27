#!/usr/bin/env python3
"""Tests for `ensure_uv` in `.cursor/lib.sh`.

The pnpm, `wk login`, `~/.bashrc` and registry-auth tests for `.cursor/` are in
`cloud-agent-setup.test.ts`. This file goes when `ensure_uv` does.
"""

from __future__ import annotations

import io
import json
import os
import re
import shlex
import shutil
import subprocess
import tarfile
import tempfile
import unittest
import zipfile
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent


ARTIFACTORY_NPM = "https://workivaeast.jfrog.io/workivaeast/api/npm/npm-prod/"
ARTIFACTORY_PYPI = "https://workivaeast.jfrog.io/workivaeast/api/pypi/pypi-prod/simple"


FAKE_NPM = """#!/bin/sh
echo "$*" >> {state}/npm-args
echo "$PWD" >> {state}/npm-cwd
if [ "$1" = config ]; then
  cat {state}/registry
  exit 0
fi
[ "$1" = pack ] || exit 0
[ -e {state}/npm-fails ] && exit 1
shift
work="$(mktemp -d)"
# Mirrors the real packages: the pnpm wrapper ships a shebang-less sh placeholder
# plus an install.js that links in the native binary from @pnpm/exe.<target>.
for spec in "$@"; do
  case "$spec" in
    pnpm@*)
      version="${{spec#pnpm@}}"
      mkdir -p "$work/wrapper/package"
      printf 'echo %s\\n' "$version" > "$work/wrapper/package/pnpm"
      chmod +x "$work/wrapper/package/pnpm"
      cat > "$work/wrapper/package/install.js" <<'JS'
fs=require("fs");d=__dirname+"/node_modules/@pnpm/";s=d+fs.readdirSync(d)[0]+"/pnpm";fs.linkSync(s,__dirname+"/pnpm.tmp");fs.renameSync(__dirname+"/pnpm.tmp",__dirname+"/pnpm");
JS
      [ -e {state}/npm-bad-install-js ] &&
        echo 'throw new Error("install.js failed")' > "$work/wrapper/package/install.js"
      [ -e {state}/npm-no-bin ] || mkdir -p "$work/wrapper/package/dist"
      tar -czf "pnpm-$version.tgz" -C "$work/wrapper" package ;;
    @pnpm/exe.*)
      name="${{spec#@pnpm/exe.}}"
      target="${{name%@*}}"
      version="${{name##*@}}"
      mkdir -p "$work/native/package"
      printf '#!/bin/sh\\necho %s\\n' "$version" > "$work/native/package/pnpm"
      chmod +x "$work/native/package/pnpm"
      tar -czf "pnpm-exe.$target-$version.tgz" -C "$work/native" package ;;
  esac
done
rm -rf "$work"
exit 0
"""


FAKE_CURL = """#!/bin/sh
echo "$*" >> {state}/curl-args
out=""
url=""
while [ $# -gt 0 ]; do
  case "$1" in
    -o) out="$2"; shift ;;
    http*) url="$1" ;;
  esac
  shift
done
case "$url" in
  */uv/)
    [ -e {state}/uv-index-transport-error ] && exit 6
    code=200
    [ -e {state}/uv-index-status ] && code="$(cat {state}/uv-index-status)"
    [ "$code" = 200 ] && cp {state}/uv.json "$out"
    printf '%s' "$code" ;;
  *.whl)
    [ -e {state}/uv-wheel-404 ] && exit 22
    cp {state}/uv.whl "$out" ;;
  https://github.com/astral-sh/uv/releases/download/0.13.0/*.tar.gz) cp {state}/uv.tar.gz "$out" ;;
  *) exit 22 ;;
esac
"""


UV_VERSION_UNDER_TEST = "0.13.0"


def uv_wheel_fixture(state: Path, *, sha_matches: bool = True, wheel_unpacks: bool = True) -> None:
    """Writes a PEP 691 index and a wheel holding fake uv and uvx scripts.

    With `wheel_unpacks=False` the wheel has no `uvx`, so its (valid) SHA-256 passes and
    unpacking fails."""
    wheel = state / "uv.whl"
    with zipfile.ZipFile(wheel, "w") as zf:
        for tool in ("uv", "uvx") if wheel_unpacks else ("uv",):
            zf.writestr(
                f"uv-{UV_VERSION_UNDER_TEST}.data/scripts/{tool}",
                f'#!/bin/sh\necho "uv {UV_VERSION_UNDER_TEST} (fake)"\n',
            )
    digest = subprocess.run(
        ["sha256sum", str(wheel)], capture_output=True, text=True, check=True
    ).stdout.split()[0]
    if not sha_matches:
        digest = "0" * 64
    files = []
    for arch in ("x86_64", "aarch64"):
        # Two wheels match per arch, the later-sorting one listed first with a digest
        # that would fail the check. The pick must be the lowest glibc floor, whatever
        # order the index lists them in. Its URL holds a space to keep the digest/URL
        # split honest.
        files.append(
            {
                "filename": f"uv-{UV_VERSION_UNDER_TEST}-py3-none-manylinux_2_28_{arch}.whl",
                "hashes": {"sha256": "4" * 64},
                "url": f"../../packages/ef/gh/uv-{UV_VERSION_UNDER_TEST}-py3-none-manylinux_2_28_{arch}.whl",
            }
        )
        files.append(
            {
                "filename": f"uv-{UV_VERSION_UNDER_TEST}-py3-none-manylinux_2_17_{arch}.manylinux2014_{arch}.whl",
                "hashes": {"sha256": digest},
                "url": f"../../packages/ab cd/uv-{UV_VERSION_UNDER_TEST}-py3-none-manylinux_2_17_{arch}.manylinux2014_{arch}.whl",
            }
        )
    files.append(
        {
            "filename": f"uv-{UV_VERSION_UNDER_TEST}-py3-none-win_amd64.whl",
            "hashes": {"sha256": "2" * 64},
            "url": "../../packages/ab/cd/win.whl",
        }
    )
    files.append(
        {
            "filename": "uv-9.9.9-py3-none-manylinux_2_17_x86_64.manylinux2014_x86_64.whl",
            "hashes": {"sha256": "3" * 64},
            "url": "../../packages/ab/cd/other.whl",
        }
    )
    (state / "uv.json").write_text(json.dumps({"meta": {"api-version": "1.4"}, "files": files}))


def uv_github_release_fixture(state: Path) -> str:
    """Writes a uv release tarball (both Linux arches) and returns its SHA-256."""
    tarball = state / "uv.tar.gz"
    with tarfile.open(tarball, "w:gz") as tf:
        for arch in ("x86_64", "aarch64"):
            for tool in ("uv", "uvx"):
                data = f'#!/bin/sh\necho "uv {UV_VERSION_UNDER_TEST} (github)"\n'.encode()
                info = tarfile.TarInfo(f"uv-{arch}-unknown-linux-gnu/{tool}")
                info.size = len(data)
                info.mode = 0o755
                tf.addfile(info, io.BytesIO(data))
    return subprocess.run(
        ["sha256sum", str(tarball)], capture_output=True, text=True, check=True
    ).stdout.split()[0]


class CloudAgentUvInstallTests(unittest.TestCase):
    """`ensure_uv` installs from Artifactory and falls back to the astral-sh/uv GitHub release
    only when Artifactory cannot serve uv."""

    VERSION = "12.17.0"

    def _run(
        self,
        body: str,
        *,
        registry: str = ARTIFACTORY_NPM,
        existing_pnpm: bool = False,
        existing_foreign_pnpm: bool = False,
        existing_placeholder_pnpm: bool = False,
        npm_install: str = "ok",
        uv_sha_matches: bool = True,
        uv_index_status: str = "200",
        uv_index_transport_error: bool = False,
        uv_wheel_missing: bool = False,
        uv_wheel_unpacks: bool = True,
        uv_pin: str | None = "match",
        env_extra: dict[str, str] | None = None,
    ) -> tuple[subprocess.CompletedProcess[str], Path]:
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        bin_dir = root / "bin"
        state = root / "state"
        home = root / "home"
        for directory in (bin_dir, state, home):
            directory.mkdir()
        for tool in (
            "node",
            "grep",
            "chmod",
            "rm",
            "mkdir",
            "ln",
            "awk",
            "env",
            "cat",
            "dirname",
            "tee",
            "readlink",
            "python3",
            "mktemp",
            "cp",
            "uname",
            "sha256sum",
            "tar",
            "gzip",
            "sed",
            "mv",
        ):
            found = shutil.which(tool)
            self.assertIsNotNone(found, f"{tool} is needed to run the install helpers")
            (bin_dir / tool).symlink_to(found)
        (state / "registry").write_text(registry + "\n", encoding="utf-8")
        uv_wheel_fixture(state, sha_matches=uv_sha_matches, wheel_unpacks=uv_wheel_unpacks)
        tarball_sha = uv_github_release_fixture(state)
        (state / "uv-index-status").write_text(uv_index_status)
        if npm_install == "fail":
            (state / "npm-fails").touch()
        elif npm_install == "no-bin":
            (state / "npm-no-bin").touch()
        elif npm_install == "bad-install-js":
            (state / "npm-bad-install-js").touch()
        if uv_index_transport_error:
            (state / "uv-index-transport-error").touch()
        if uv_wheel_missing:
            (state / "uv-wheel-404").touch()
        pins: dict[str, str] = {}
        if uv_pin is not None:
            pin = tarball_sha if uv_pin == "match" else uv_pin
            pins = {"UV_RELEASE_SHA256_X86_64": pin, "UV_RELEASE_SHA256_AARCH64": pin}
        quoted = shlex.quote(str(state))
        for name, body_text in (("npm", FAKE_NPM), ("curl", FAKE_CURL)):
            path = bin_dir / name
            path.write_text(body_text.format(state=quoted), encoding="utf-8")
            path.chmod(0o755)
        if existing_pnpm or existing_placeholder_pnpm:
            managed = home / ".local" / "lib" / f"pnpm-{self.VERSION}"
            managed.mkdir(parents=True)
            shebang = "" if existing_placeholder_pnpm else "#!/bin/sh\n"
            (managed / "pnpm").write_text(f"{shebang}echo {self.VERSION}\n", encoding="utf-8")
            (managed / "pnpm").chmod(0o755)
            (bin_dir / "pnpm").symlink_to(managed / "pnpm")
        elif existing_foreign_pnpm:
            pnpm = bin_dir / "pnpm"
            pnpm.write_text(f"#!/bin/sh\necho {self.VERSION}\n", encoding="utf-8")
            pnpm.chmod(0o755)
        (root / "package.json").write_text(
            json.dumps({"packageManager": f"pnpm@{self.VERSION}+sha512.abc"})
        )
        script = "\n".join(
            [
                "set -euo pipefail",
                f". {shlex.quote(str(REPO_ROOT / '.cursor' / 'lib.sh'))}",
                body.replace("@BIN@", shlex.quote(str(bin_dir))),
            ]
        )
        proc = subprocess.run(
            [shutil.which("bash") or "bash", "-c", script],
            cwd=root,
            env={
                "PATH": f"{bin_dir}{os.pathsep}{home / '.local' / 'bin'}",
                "HOME": str(home),
                **pins,
                **(env_extra or {}),
            },
            capture_output=True,
            text=True,
            check=False,
        )
        return proc, root

    @staticmethod
    def _lines(root: Path, name: str) -> list[str]:
        path = root / "state" / name
        return path.read_text(encoding="utf-8").splitlines() if path.exists() else []

    def test_uv_comes_from_the_artifactory_pypi_wheel_with_its_published_sha256(self) -> None:
        proc, root = self._run(
            f'ensure_uv 0.13.0 {ARTIFACTORY_PYPI}\n"$HOME/.local/bin/uv" --version'
        )
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertIn("uv 0.13.0 (fake)", proc.stdout)
        curl = self._lines(root, "curl-args")
        self.assertEqual(len(curl), 2)
        self.assertIn(f"{ARTIFACTORY_PYPI}/uv/", curl[0])
        self.assertIn("application/vnd.pypi.simple.v1+json", curl[0])
        self.assertIn(
            "https://workivaeast.jfrog.io/workivaeast/api/pypi/pypi-prod/packages/ab cd/"
            "uv-0.13.0-py3-none-manylinux_2_17_",
            curl[1],
        )
        self.assertNotIn("manylinux_2_28", curl[1])
        self.assertIn("--netrc", curl[1])
        for tool in ("uv", "uvx"):
            self.assertTrue((root / "home" / ".local" / "bin" / tool).is_symlink())
        source = root / "home" / ".local" / "lib" / "uv-0.13.0" / "source"
        self.assertEqual(source.read_text(encoding="utf-8").strip(), "artifactory")
        self.assertNotIn("falling back", proc.stderr)

    def _github_curls(self, root: Path) -> list[str]:
        return [line for line in self._lines(root, "curl-args") if "github.com" in line]

    def _assert_uv_not_installed(self, root: Path) -> None:
        self.assertFalse((root / "home" / ".local" / "bin" / "uv").exists())
        self.assertFalse((root / "home" / ".local" / "lib" / "uv-0.13.0").exists())

    def test_uv_is_not_installed_when_the_wheel_fails_its_sha256(self) -> None:
        proc, root = self._run(f"ensure_uv 0.13.0 {ARTIFACTORY_PYPI}", uv_sha_matches=False)
        self.assertNotEqual(proc.returncode, 0)
        self.assertIn("SHA-256", proc.stderr)
        self._assert_uv_not_installed(root)
        self.assertEqual(self._github_curls(root), [])

    def test_uv_does_not_fall_back_on_auth_server_or_transport_errors(self) -> None:
        cases = {
            "401": {"uv_index_status": "401"},
            "403": {"uv_index_status": "403"},
            "500": {"uv_index_status": "500"},
            "503": {"uv_index_status": "503"},
            "transport": {"uv_index_transport_error": True},
            "wheel download 404": {"uv_wheel_missing": True},
            "wheel does not unpack": {"uv_wheel_unpacks": False},
        }
        for name, options in cases.items():
            with self.subTest(name):
                proc, root = self._run(f"ensure_uv 0.13.0 {ARTIFACTORY_PYPI}", **options)
                self.assertNotEqual(proc.returncode, 0)
                self.assertNotIn("falling back", proc.stderr)
                self.assertEqual(self._github_curls(root), [])
                self._assert_uv_not_installed(root)

    def test_uv_falls_back_only_for_a_confirmed_absence_and_fails_without_the_pin(self) -> None:
        proc, root = self._run(f"ensure_uv 0.13.1 {ARTIFACTORY_PYPI}")
        self.assertNotEqual(proc.returncode, 0)
        self.assertIn("lists no uv 0.13.1 manylinux wheel", proc.stderr)
        self.assertIn("falling back", proc.stderr)
        self.assertTrue(
            any("releases/download/0.13.1/" in line for line in self._github_curls(root))
        )
        self.assertFalse((root / "home" / ".local" / "bin" / "uv").exists())

    def test_uv_falls_back_to_the_pinned_github_release_when_the_index_answers_404(self) -> None:
        proc, root = self._run(
            f'ensure_uv 0.13.0 {ARTIFACTORY_PYPI}\n"$HOME/.local/bin/uv" --version',
            uv_index_status="404",
        )
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertIn("uv 0.13.0 (github)", proc.stdout)
        self.assertIn("HTTP 404", proc.stderr)
        self.assertIn("falling back to the SHA-256-pinned astral-sh/uv GitHub release", proc.stderr)
        github = self._github_curls(root)
        self.assertEqual(len(github), 1)
        self.assertIn("https://github.com/astral-sh/uv/releases/download/0.13.0/uv-", github[0])
        self.assertIn("-unknown-linux-gnu.tar.gz", github[0])
        self.assertNotIn(".sha256", github[0])
        self.assertNotIn("--netrc", github[0])
        lib = root / "home" / ".local" / "lib" / "uv-0.13.0"
        self.assertEqual((lib / "source").read_text(encoding="utf-8").strip(), "github-release")
        for tool in ("uv", "uvx"):
            link = root / "home" / ".local" / "bin" / tool
            self.assertTrue(link.is_symlink())
            self.assertEqual(os.path.realpath(link), os.path.realpath(lib / "bin" / tool))

    def test_uv_github_fallback_checks_the_repo_pin_and_installs_nothing_on_a_mismatch(
        self,
    ) -> None:
        for name, pin in (("wrong pin", "0" * 64), ("no pin", None), ("short pin", "abc123")):
            with self.subTest(name):
                proc, root = self._run(
                    f"ensure_uv 0.13.0 {ARTIFACTORY_PYPI}", uv_index_status="404", uv_pin=pin
                )
                self.assertNotEqual(proc.returncode, 0)
                self.assertIn("pinned SHA-256", proc.stderr)
                self._assert_uv_not_installed(root)
                self.assertFalse(any(".sha256" in line for line in self._github_curls(root)))

    def test_uv_from_the_github_fallback_is_kept_while_artifactory_still_404s(self) -> None:
        proc, root = self._run(
            f"ensure_uv 0.13.0 {ARTIFACTORY_PYPI}\nensure_uv 0.13.0 {ARTIFACTORY_PYPI}",
            uv_index_status="404",
        )
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertIn("keeping the pinned astral-sh/uv GitHub release install", proc.stderr)
        curl = self._lines(root, "curl-args")
        self.assertEqual(len(curl), 3)
        self.assertIn(f"{ARTIFACTORY_PYPI}/uv/", curl[2])
        self.assertEqual(len(self._github_curls(root)), 1)

    def test_uv_from_the_github_fallback_is_replaced_once_artifactory_serves_it(self) -> None:
        body = "\n".join(
            [
                f"ensure_uv 0.13.0 {ARTIFACTORY_PYPI}",
                'cat "$HOME/.local/lib/uv-0.13.0/source"',
                'state="$(dirname @BIN@)/state"',
                'rm "$state/uv-index-status"',
                f"ensure_uv 0.13.0 {ARTIFACTORY_PYPI}",
                'cat "$HOME/.local/lib/uv-0.13.0/source"',
                '"$HOME/.local/bin/uv" --version',
            ]
        )
        proc, root = self._run(body, uv_index_status="404")
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(
            proc.stdout.split(), ["github-release", "artifactory", "uv", "0.13.0", "(fake)"]
        )
        self.assertEqual(len(self._github_curls(root)), 1)

    def test_a_failed_upgrade_leaves_the_working_github_release_uv_in_place(self) -> None:
        body = "\n".join(
            [
                f"ensure_uv 0.13.0 {ARTIFACTORY_PYPI}",
                'state="$(dirname @BIN@)/state"',
                'rm "$state/uv-index-status"',
                f"ensure_uv 0.13.0 {ARTIFACTORY_PYPI} || echo upgrade-failed",
                'cat "$HOME/.local/lib/uv-0.13.0/source"',
                '"$HOME/.local/bin/uv" --version',
                '"$HOME/.local/bin/uvx" --version',
            ]
        )
        proc, root = self._run(body, uv_index_status="404", uv_wheel_unpacks=False)
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(
            proc.stdout.split(),
            [
                "upgrade-failed",
                "github-release",
                "uv",
                "0.13.0",
                "(github)",
                "uv",
                "0.13.0",
                "(github)",
            ],
        )
        lib = root / "home" / ".local" / "lib"
        for tool in ("uv", "uvx"):
            link = root / "home" / ".local" / "bin" / tool
            self.assertEqual(
                os.path.realpath(link), os.path.realpath(lib / "uv-0.13.0" / "bin" / tool)
            )
        self.assertEqual(sorted(path.name for path in lib.iterdir()), ["uv-0.13.0"])

    def test_a_failed_swap_puts_the_previous_directory_back(self) -> None:
        body = "\n".join(
            [
                'mkdir -p "$HOME/live"',
                'echo previous > "$HOME/live/marker"',
                'swap_in_dir "$HOME/missing-staging" "$HOME/live" || echo swap-failed',
                'cat "$HOME/live/marker"',
            ]
        )
        proc, root = self._run(body)
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(proc.stdout.split(), ["swap-failed", "previous"])
        self.assertEqual(
            sorted(path.name for path in (root / "home").iterdir() if path.name != ".local"),
            ["live"],
        )

    def test_uv_from_the_github_fallback_fails_closed_when_artifactory_errors(self) -> None:
        body = "\n".join(
            [
                f"ensure_uv 0.13.0 {ARTIFACTORY_PYPI}",
                'state="$(dirname @BIN@)/state"',
                'printf 500 > "$state/uv-index-status"',
                f"ensure_uv 0.13.0 {ARTIFACTORY_PYPI}",
            ]
        )
        proc, root = self._run(body, uv_index_status="404")
        self.assertNotEqual(proc.returncode, 0)
        self.assertIn("HTTP 500", proc.stderr)
        self.assertEqual(len(self._github_curls(root)), 1)

    def test_start_replaces_a_github_release_uv_through_ensure_uv_with_the_install_pins(
        self,
    ) -> None:
        start = (REPO_ROOT / ".cursor" / "start.sh").read_text(encoding="utf-8")
        self.assertIn("load_uv_pins", start)
        self.assertIn('ensure_uv "$UV_VERSION" "$PYPI_PROD_INDEX"', start)
        self.assertIn("github-release", start)
        proc, _ = self._run(
            'load_uv_pins\nprintf "%s %s %s\\n" "$UV_VERSION" "$UV_RELEASE_SHA256_X86_64" '
            '"$UV_RELEASE_SHA256_AARCH64"\npypi_prod_index',
            uv_pin=None,
        )
        self.assertEqual(proc.returncode, 0, proc.stderr)
        version, x86, aarch64, index = proc.stdout.split()
        install = (REPO_ROOT / ".cursor" / "install.sh").read_text(encoding="utf-8")
        self.assertEqual(version, re.search(r"^UV_VERSION=(.+)$", install, re.M).group(1))
        self.assertRegex(x86, r"^[0-9a-f]{64}$")
        self.assertRegex(aarch64, r"^[0-9a-f]{64}$")
        self.assertNotEqual(x86, aarch64)
        self.assertTrue(index.startswith("https://workivaeast.jfrog.io/"))

    def test_ci_accepts_the_github_release_uv_only_when_the_step_opts_in(self) -> None:
        ci = (REPO_ROOT / ".github" / "workflows" / "ci.yml").read_text(encoding="utf-8")
        self.assertIn('[ "$ALLOW_GITHUB_UV" = 1 ] ||', ci)
        self.assertIn(
            "exit 1", ci.split('[ "$ALLOW_GITHUB_UV" = 1 ] ||', 1)[1].split("::warning::", 1)[0]
        )
        self.assertRegex(ci, r"UV_ALLOW_GITHUB_RELEASE: '[01]'")

    def test_uv_from_another_source_is_replaced_even_at_the_pinned_version(self) -> None:
        body = "\n".join(
            [
                'mkdir -p "$HOME/.local/bin"',
                'printf \'#!/bin/sh\\necho "uv 0.13.0 (github)"\\n\' > "$HOME/.local/bin/uv"',
                'chmod +x "$HOME/.local/bin/uv"',
                f"ensure_uv 0.13.0 {ARTIFACTORY_PYPI}",
                '"$HOME/.local/bin/uv" --version',
            ]
        )
        proc, root = self._run(body)
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertIn("uv 0.13.0 (fake)", proc.stdout)
        self.assertEqual(len(self._lines(root, "curl-args")), 2)

    def test_uv_is_left_alone_when_the_pinned_version_is_already_installed(self) -> None:
        proc, root = self._run(
            f"ensure_uv 0.13.0 {ARTIFACTORY_PYPI}\nensure_uv 0.13.0 {ARTIFACTORY_PYPI}"
        )
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(len(self._lines(root, "curl-args")), 2)

    def test_uv_refuses_an_index_that_is_not_artifactory(self) -> None:
        proc, root = self._run("ensure_uv 0.13.0 https://pypi.org/simple")
        self.assertNotEqual(proc.returncode, 0)
        self.assertIn("not Artifactory", proc.stderr)
        self.assertEqual(self._lines(root, "curl-args"), [])

    def test_setup_scripts_download_from_github_releases_only_for_the_uv_fallback(self) -> None:
        text = "\n".join(
            (REPO_ROOT / ".cursor" / name).read_text(encoding="utf-8")
            for name in ("lib.sh", "install.sh", "start.sh")
        )
        for forbidden in ("github.com/pnpm", "api.github.com"):
            with self.subTest(forbidden=forbidden):
                self.assertNotIn(forbidden, text)
        self.assertEqual(
            re.findall(r"https://github\.com/[^\s\"]*releases/download", text),
            ["https://github.com/astral-sh/uv/releases/download"],
        )
        urls = sorted(set(re.findall(r"https://[A-Za-z0-9.-]+", text)))
        self.assertEqual(
            urls,
            [
                "https://github.com",
                "https://h.inf.workiva.net",
                "https://raw.githubusercontent.com",
            ],
            "a new outside download in .cursor/ needs an Artifactory route, or a line in the PR body saying none exists",
        )


if __name__ == "__main__":
    unittest.main()
