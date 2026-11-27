#!/usr/bin/env python3
"""Smoke tests for repository shell scripts."""

from __future__ import annotations

import base64
import io
import json
import os
import re
import shlex
import shutil
import subprocess
import tarfile
import tempfile
import time
import unittest
import zipfile
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent


class CloudAgentBashrcTests(unittest.TestCase):
    def test_hook_runs_before_noninteractive_return(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            env_file = root / "env.sh"
            env_file.write_text("export CLOUD_AGENT_HOOK_RAN=1\n", encoding="utf-8")
            bashrc = root / ".bashrc"
            stale_hook = f"[ -f {env_file} ] && . {env_file}\n"
            bashrc.write_text(
                "# stock Ubuntu bashrc\n"
                "case $- in\n"
                "    *i*) ;;\n"
                "      *) return;;\n"
                "esac\n"
                "echo should_not_run\n" + stale_hook,
                encoding="utf-8",
            )
            lib = shlex.quote(str(REPO_ROOT / ".cursor" / "lib.sh"))
            env = shlex.quote(str(env_file))
            rc = shlex.quote(str(bashrc))
            runner = root / "run.sh"
            runner.write_text(
                "\n".join(
                    [
                        "#!/usr/bin/env bash",
                        "set -euo pipefail",
                        f". {lib}",
                        f"CLOUD_ENV_FILE={env} prepend_cloud_agent_bashrc {rc}",
                        f"CLOUD_ENV_FILE={env} prepend_cloud_agent_bashrc {rc}",
                        f"bash -c '. {rc}; printf %s \"hook=$CLOUD_AGENT_HOOK_RAN\"'",
                        "",
                    ]
                ),
                encoding="utf-8",
            )
            proc = subprocess.run(
                ["bash", str(runner)],
                cwd=REPO_ROOT,
                capture_output=True,
                text=True,
                check=False,
            )
            self.assertEqual(proc.returncode, 0, proc.stderr or proc.stdout)
            self.assertEqual(proc.stdout.strip(), "hook=1")
            self.assertNotIn("should_not_run", proc.stdout)
            text = bashrc.read_text(encoding="utf-8")
        hook = f"[ -f {env_file} ] && . {env_file}"
        self.assertEqual(text.count(hook), 1)
        self.assertTrue(text.startswith(hook + "\n"))
        self.assertLess(text.index(hook), text.index("return"))

    @staticmethod
    def _prepend(env_file: Path, bashrc: Path) -> subprocess.CompletedProcess[str]:
        lib = shlex.quote(str(REPO_ROOT / ".cursor" / "lib.sh"))
        script = (
            f". {lib}; CLOUD_ENV_FILE={shlex.quote(str(env_file))} "
            f"prepend_cloud_agent_bashrc {shlex.quote(str(bashrc))}"
        )
        return subprocess.run(
            ["bash", "-c", "set -euo pipefail; " + script],
            capture_output=True,
            text=True,
            check=False,
        )

    def test_unreadable_bashrc_is_left_unchanged(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            bashrc = root / ".bashrc"
            # A dangling symlink can't be read, so grep exits 2 rather than 1.
            bashrc.symlink_to(root / "missing-target")
            proc = self._prepend(root / "env.sh", bashrc)
            self.assertNotEqual(proc.returncode, 0)
            self.assertIn("leaving it unchanged", proc.stderr)
            self.assertTrue(bashrc.is_symlink())
            self.assertFalse((root / "missing-target").exists())

    def test_bashrc_with_only_the_hook_keeps_one_copy(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            env_file = root / "env.sh"
            hook = f"[ -f {env_file} ] && . {env_file}"
            bashrc = root / ".bashrc"
            bashrc.write_text(hook + "\n", encoding="utf-8")
            proc = self._prepend(env_file, bashrc)
            self.assertEqual(proc.returncode, 0, proc.stderr)
            self.assertEqual(bashrc.read_text(encoding="utf-8"), hook + "\n")


class CloudAgentRegistryAuthTests(unittest.TestCase):
    @staticmethod
    def _home(root: Path) -> Path:
        home = root / "home"
        (home / ".wk" / "config").mkdir(parents=True)
        (home / ".wk" / "config" / "npm.toml").write_text("registry = x\n", encoding="utf-8")
        (home / ".wk" / "profile").write_text(
            "echo noisy\nexport ARTIFACTORY_PRO_USER=fake-user\n"
            "export ARTIFACTORY_PRO_PASS=fake-pass\n",
            encoding="utf-8",
        )
        return home

    @staticmethod
    def _link(home: Path) -> subprocess.CompletedProcess[str]:
        lib = shlex.quote(str(REPO_ROOT / ".cursor" / "lib.sh"))
        env = {
            **os.environ,
            "HOME": str(home),
            "ARTIFACTORY_PRO_USER": "inherited-user",
            "ARTIFACTORY_PRO_PASS": "inherited-pass",
        }
        return subprocess.run(
            ["bash", "-c", f"set -euo pipefail; . {lib}; link_registry_auth; link_registry_auth"],
            env=env,
            capture_output=True,
            text=True,
            check=False,
        )

    def test_links_npmrc_and_writes_private_netrc(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            home = self._home(Path(tmp))
            proc = self._link(home)
            self.assertEqual(proc.returncode, 0, proc.stderr)
            self.assertEqual(proc.stdout, "")
            npmrc = home / ".npmrc"
            self.assertEqual(os.readlink(npmrc), str(home / ".wk" / "config" / "npm.toml"))
            netrc = home / ".netrc"
            managed = home / ".config" / "tpm-skills" / "netrc"
            self.assertEqual(os.readlink(netrc), str(managed))
            self.assertEqual(managed.stat().st_mode & 0o777, 0o600)
            self.assertEqual(
                managed.read_text(encoding="utf-8"),
                "machine workivaeast.jfrog.io login fake-user password fake-pass\n",
            )

    def test_leaves_files_it_did_not_create(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            home = self._home(Path(tmp))
            (home / ".npmrc").write_text("mine\n", encoding="utf-8")
            (home / ".netrc").write_text("mine\n", encoding="utf-8")
            proc = self._link(home)
            self.assertEqual(proc.returncode, 0, proc.stderr)
            self.assertEqual((home / ".npmrc").read_text(encoding="utf-8"), "mine\n")
            self.assertEqual((home / ".netrc").read_text(encoding="utf-8"), "mine\n")
            self.assertIn("not managed by tpm-skills", proc.stderr)

    def test_fails_without_artifactory_credentials(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            home = self._home(Path(tmp))
            (home / ".wk" / "profile").write_text("", encoding="utf-8")
            proc = self._link(home)
            self.assertNotEqual(proc.returncode, 0)
            self.assertIn("uv installs will 401", proc.stderr)
            self.assertFalse((home / ".netrc").exists())


def ghs_token(exp: int) -> str:
    """GitHub App installation token shape: `ghs_` plus a three-segment JWT."""

    def segment(value: dict) -> str:
        raw = json.dumps(value).encode("utf-8")
        return base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")

    return f"ghs_{segment({'alg': 'none'})}.{segment({'iss': 'github', 'exp': exp})}.sig"


FAKE_GH = """#!/usr/bin/env bash
set -euo pipefail
state={state}
n=0
if [ -f "$state/gh-calls" ]; then n=$(cat "$state/gh-calls"); fi
n=$((n + 1))
printf '%s\\n' "$n" > "$state/gh-calls"
total=$(wc -l < "$state/tokens")
if [ "$n" -gt "$total" ]; then n=$total; fi
line=$(sed -n "${{n}}p" "$state/tokens")
if [ "$line" = "FAIL" ]; then
  echo "no token" >&2
  exit 1
fi
printf '%s\\n' "$line" >> "$state/gh-served"
printf '%s\\n' "$line"
"""

FAKE_WK = """#!/usr/bin/env bash
set -euo pipefail
state={state}
printf '%s\\n' "${{HOMEBREW_GITHUB_API_TOKEN-}}" >> "$state/wk-seen"
printf '%s\\n' "$*" >> "$state/wk-args"
n=$(wc -l < "$state/wk-seen")
if [ "$n" -lt "$(cat "$state/succeed-on")" ]; then
  echo "Installation token verification failed: Unable to verify installation token"
  exit 0
fi
echo "Cloud Agent Authentication Complete"
"""


class CloudAgentWkLoginTests(unittest.TestCase):
    """`wk_login` must wait out the snapshot's expired installation token."""

    @staticmethod
    def _login(
        tokens: list[str], succeed_on: int = 1, attempts: int = 5, inherited: str = ""
    ) -> tuple[subprocess.CompletedProcess[str], list[str], list[str], list[str]]:
        """Run `wk_login` against fake `gh` and `wk`.

        `tokens[n]` is what the nth `gh auth token` prints; `FAIL` makes it exit 1,
        and calls past the end repeat the last entry. `succeed_on` is the 1-based
        `wk login` call that prints Authentication Complete; earlier calls exit 0
        with the verification-failed line wk-backend prints. The last list is every
        token `gh` printed, so a test can tell a token `wk_login` rejected from a
        stub that printed nothing.
        """
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            bin_dir = root / "bin"
            state = root / "state"
            bin_dir.mkdir()
            state.mkdir()
            (state / "tokens").write_text("\n".join(tokens) + "\n", encoding="utf-8")
            (state / "succeed-on").write_text(str(succeed_on), encoding="utf-8")
            quoted = shlex.quote(str(state))
            for name, body in (("gh", FAKE_GH), ("wk", FAKE_WK)):
                path = bin_dir / name
                path.write_text(body.format(state=quoted), encoding="utf-8")
                path.chmod(0o755)
            env = {
                **os.environ,
                "HOME": str(root),
                "PATH": f"{bin_dir}{os.pathsep}{os.environ['PATH']}",
                "WK_LOGIN_ATTEMPTS": str(attempts),
                "WK_LOGIN_INTERVAL_SECONDS": "0",
            }
            env.pop("HOMEBREW_GITHUB_API_TOKEN", None)
            if inherited:
                env["HOMEBREW_GITHUB_API_TOKEN"] = inherited
            lib = shlex.quote(str(REPO_ROOT / ".cursor" / "lib.sh"))
            proc = subprocess.run(
                ["bash", "--noprofile", "--norc", "-c", f"set -euo pipefail; . {lib}; wk_login"],
                env=env,
                capture_output=True,
                text=True,
                check=False,
            )

            def lines(name: str) -> list[str]:
                path = state / name
                if not path.exists():
                    return []
                return [line for line in path.read_text(encoding="utf-8").splitlines() if line]

            return proc, lines("wk-seen"), lines("wk-args"), lines("gh-served")

    def test_waits_out_expired_snapshot_installation_token(self) -> None:
        now = int(time.time())
        expired, fresh = ghs_token(now - 3600), ghs_token(now + 3600)
        proc, seen, args, served = self._login([expired, expired, fresh])
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(served, [expired, expired, fresh])
        self.assertEqual(seen, [fresh])
        self.assertEqual(args, ["login --force"])
        self.assertIn("retrying", proc.stderr)
        self.assertNotIn("ghs_", proc.stdout + proc.stderr)

    def test_retries_when_wk_exits_zero_without_authentication_complete(self) -> None:
        fresh = ghs_token(int(time.time()) + 3600)
        proc, seen, _, _ = self._login([fresh], succeed_on=3)
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(seen, [fresh, fresh, fresh])
        self.assertIn("retrying", proc.stderr)
        self.assertIn("Authentication Complete", proc.stdout)

    def test_never_sends_an_expired_installation_token(self) -> None:
        expired = ghs_token(int(time.time()) - 60)
        proc, seen, _, served = self._login([expired], attempts=3)
        self.assertNotEqual(proc.returncode, 0)
        self.assertEqual(served, [expired] * 3)
        self.assertEqual(seen, [])
        self.assertIn("wk login failed", proc.stderr)
        self.assertNotIn("ghs_", proc.stderr)

    def test_retries_while_gh_auth_token_is_not_ready(self) -> None:
        fresh = ghs_token(int(time.time()) + 3600)
        proc, seen, _, _ = self._login(["FAIL", "FAIL", fresh])
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(seen, [fresh])

    def test_ignores_an_inherited_token(self) -> None:
        now = int(time.time())
        fresh = ghs_token(now + 3600)
        proc, seen, _, _ = self._login([fresh], inherited=ghs_token(now - 7200))
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(seen, [fresh])
        self.assertNotIn("retrying", proc.stderr)

    def test_sends_a_non_installation_token_on_the_first_attempt(self) -> None:
        pat = "ghp_not-a-real-token"
        proc, seen, _, _ = self._login([pat])
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(seen, [pat])
        self.assertNotIn("retrying", proc.stderr)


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


class CloudAgentArtifactoryInstallTests(unittest.TestCase):
    """`ensure_pnpm` installs only from Artifactory. `ensure_uv` installs from Artifactory and
    falls back to the astral-sh/uv GitHub release only when Artifactory cannot serve uv."""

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

    @classmethod
    def _packs(cls, root: Path) -> list[str]:
        return [line for line in cls._lines(root, "npm-args") if line.startswith("pack ")]

    def test_pnpm_comes_from_the_artifactory_npm_package_not_corepack_or_github(self) -> None:
        proc, root = self._run("ensure_pnpm @BIN@\npnpm --version")
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertTrue(proc.stdout.strip().endswith(self.VERSION))
        packs = self._packs(root)
        self.assertEqual(len(packs), 1)
        self.assertIn(f"pnpm@{self.VERSION}", packs[0])
        self.assertRegex(packs[0], rf"@pnpm/exe\.linux-(x64|arm64)@{re.escape(self.VERSION)}")
        self.assertEqual([line for line in self._lines(root, "npm-args") if "install" in line], [])
        self.assertTrue((root / "bin" / "pnpm").is_symlink())
        self.assertIn(
            str(root / "home" / ".local" / "lib" / f"pnpm-{self.VERSION}"),
            os.path.realpath(root / "bin" / "pnpm"),
        )

    def test_pnpm_installs_outside_the_repo_so_devengines_cannot_block_npm(self) -> None:
        proc, root = self._run("ensure_pnpm @BIN@")
        self.assertEqual(proc.returncode, 0, proc.stderr)
        for cwd in self._lines(root, "npm-cwd"):
            self.assertNotEqual(os.path.realpath(cwd), os.path.realpath(root))

    def test_pnpm_is_left_alone_when_the_pinned_version_is_already_installed(self) -> None:
        proc, root = self._run("ensure_pnpm @BIN@", existing_pnpm=True)
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(self._lines(root, "npm-args"), [])

    def test_pnpm_can_be_exec_d_directly_by_a_python_subprocess(self) -> None:
        # A shebang-less placeholder runs from a shell but fails with ENOEXEC from
        # subprocess.run, which broke scripts/test_pack_tarball.py on cloud VMs.
        probe = "python3 -c \"import subprocess; subprocess.run(['pnpm', '-v'], check=True)\""
        proc, _ = self._run(f"ensure_pnpm @BIN@\n{probe}")
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertTrue(proc.stdout.strip().endswith(self.VERSION))

    def test_a_shebang_less_placeholder_pnpm_is_replaced_at_the_pinned_version(self) -> None:
        probe = "python3 -c \"import subprocess; subprocess.run(['pnpm', '-v'], check=True)\""
        proc, root = self._run(f"ensure_pnpm @BIN@\n{probe}", existing_placeholder_pnpm=True)
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(len(self._packs(root)), 1)
        live = root / "home" / ".local" / "lib" / f"pnpm-{self.VERSION}"
        self.assertEqual(os.path.realpath(root / "bin" / "pnpm"), os.path.realpath(live / "pnpm"))
        self.assertTrue((live / "pnpm").read_bytes().startswith(b"#!"))
        self.assertTrue((live / "dist").is_dir())

    def test_pnpm_is_directly_executable_accepts_only_elf_or_a_shebang(self) -> None:
        body = "\n".join(
            [
                'd="$(mktemp -d)"',
                "printf '\\177ELF\\002\\001' > \"$d/elf\"",
                "printf '#!/bin/sh\\n' > \"$d/script\"",
                "printf 'echo 1\\n' > \"$d/placeholder\"",
                'ln -s "$d/elf" "$d/link-to-elf"',
                'ln -s "$d/gone" "$d/dangling"',
                "for f in elf script placeholder link-to-elf dangling missing; do",
                '  if pnpm_is_directly_executable "$d/$f"; then echo "$f yes"; else echo "$f no"; fi',
                "done",
            ]
        )
        proc, _ = self._run(body)
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(
            proc.stdout.splitlines(),
            [
                "elf yes",
                "script yes",
                "placeholder no",
                "link-to-elf yes",
                "dangling no",
                "missing no",
            ],
        )
        self.assertEqual(proc.stderr, "")

    def test_a_failed_install_js_stops_with_an_error_and_cleans_up_under_set_e(self) -> None:
        # install.sh runs with set -e and calls ensure_pnpm as a plain command, so
        # a failing step must return through the cleanup, not exit mid-function.
        body = "\n".join(
            [
                f"install_pnpm_from_artifactory {self.VERSION} @BIN@",
                "echo after",
            ]
        )
        tmpdir = tempfile.TemporaryDirectory()
        self.addCleanup(tmpdir.cleanup)
        proc, root = self._run(
            body,
            existing_pnpm=True,
            npm_install="bad-install-js",
            env_extra={"TMPDIR": tmpdir.name},
        )
        self.assertNotEqual(proc.returncode, 0)
        self.assertNotIn("after", proc.stdout)
        self.assertIn("could not unpack pnpm", proc.stderr)
        self.assertEqual(os.listdir(tmpdir.name), [])
        live = root / "home" / ".local" / "lib" / f"pnpm-{self.VERSION}"
        self.assertEqual(os.path.realpath(root / "bin" / "pnpm"), os.path.realpath(live / "pnpm"))
        self.assertFalse((live / "dist").exists())

    def test_a_failed_link_swap_puts_the_previous_pnpm_back(self) -> None:
        # A directory where swap_in_link builds its new link makes the rename fail.
        body = "\n".join(
            [
                "mkdir @BIN@/pnpm.new",
                f"install_pnpm_from_artifactory {self.VERSION} @BIN@ || echo install-failed",
                "pnpm --version",
            ]
        )
        proc, root = self._run(body, existing_pnpm=True)
        self._assert_previous_pnpm_survives(proc, root)
        self.assertFalse(
            (root / "home" / ".local" / "lib" / f"pnpm-{self.VERSION}" / "dist").exists()
        )

    def test_pnpm_from_another_source_is_replaced_even_at_the_pinned_version(self) -> None:
        proc, root = self._run("ensure_pnpm @BIN@", existing_foreign_pnpm=True)
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(len(self._packs(root)), 1)
        self.assertTrue((root / "bin" / "pnpm").is_symlink())

    def _assert_previous_pnpm_survives(self, proc: subprocess.CompletedProcess[str], root: Path):
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(proc.stdout.split(), ["install-failed", self.VERSION])
        lib = root / "home" / ".local" / "lib"
        self.assertEqual(sorted(path.name for path in lib.iterdir()), [f"pnpm-{self.VERSION}"])
        self.assertEqual(
            os.path.realpath(root / "bin" / "pnpm"),
            os.path.realpath(lib / f"pnpm-{self.VERSION}" / "pnpm"),
        )

    def test_a_failed_pnpm_install_leaves_the_previous_pnpm_working(self) -> None:
        body = "\n".join(
            [
                "install_pnpm_from_artifactory " + self.VERSION + " @BIN@ || echo install-failed",
                "pnpm --version",
            ]
        )
        proc, root = self._run(body, existing_pnpm=True, npm_install="fail")
        self._assert_previous_pnpm_survives(proc, root)

    def test_a_pnpm_install_without_a_bin_leaves_the_previous_pnpm_working(self) -> None:
        body = "\n".join(
            [
                "install_pnpm_from_artifactory " + self.VERSION + " @BIN@ || echo install-failed",
                "pnpm --version",
            ]
        )
        proc, root = self._run(body, existing_pnpm=True, npm_install="no-bin")
        self._assert_previous_pnpm_survives(proc, root)
        self.assertIn("missing a native pnpm or dist/", proc.stderr)

    def test_a_failed_pnpm_install_into_an_empty_home_leaves_nothing_behind(self) -> None:
        body = f"install_pnpm_from_artifactory {self.VERSION} @BIN@ || echo install-failed"
        proc, root = self._run(body, npm_install="fail")
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(proc.stdout.split(), ["install-failed"])
        lib = root / "home" / ".local" / "lib"
        self.assertEqual(list(lib.iterdir()) if lib.exists() else [], [])
        self.assertFalse((root / "bin" / "pnpm").exists())

    def test_pnpm_is_installed_into_staging_and_swapped_in(self) -> None:
        proc, root = self._run("ensure_pnpm @BIN@", existing_foreign_pnpm=True)
        self.assertEqual(proc.returncode, 0, proc.stderr)
        live = root / "home" / ".local" / "lib" / f"pnpm-{self.VERSION}"
        self.assertEqual(len(self._packs(root)), 1)
        self.assertFalse(Path(f"{live}.staging").exists())
        self.assertTrue((live / "pnpm").exists())
        self.assertTrue((live / "dist").is_dir())
        self.assertFalse((live / "node_modules").exists())

    def test_pnpm_refuses_a_registry_that_is_not_artifactory(self) -> None:
        proc, root = self._run("ensure_pnpm @BIN@", registry="https://registry.npmjs.org/")
        self.assertNotEqual(proc.returncode, 0)
        self.assertIn("not Artifactory", proc.stderr)
        self.assertEqual(self._packs(root), [])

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
