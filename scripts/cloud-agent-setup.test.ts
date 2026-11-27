import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { describe, test } from 'node:test';
import type { TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const LIB_SH = join(root, '.cursor/lib.sh');
const source = readFileSync(LIB_SH, 'utf8');
const BASH = spawnSync('bash', ['-c', 'printf %s "$BASH"'], { encoding: 'utf8' }).stdout;

/** The shell body of `name() { ... }`, up to the closing brace at column 0. */
function shellFunction(name: string): string {
  // A string search for the header keeps `name` out of any RegExp. The leading
  // newline lets a function on the first line match too.
  const src = `\n${source}`;
  const header = `\n${name}() {\n`;
  const start = src.indexOf(header);
  assert.ok(start >= 0, `expected ${name}() in .cursor/lib.sh`);
  const body = src.slice(start + header.length).match(/^([\s\S]*?)\n\}$/m);
  assert.ok(body, `expected ${name}() to end with a closing brace in .cursor/lib.sh`);
  return body[1] ?? '';
}

/** A temp directory removed when the test ends. */
function tempDir(t: TestContext, prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** True when `path` exists as a file, directory or symlink, dangling or not. */
function present(path: string): boolean {
  return lstatSync(path, { throwIfNoEntry: false }) !== undefined;
}

interface ShellResult {
  status: number | null;
  stdout: string;
  stderr: string;
  calls: string;
}

/**
 * Sources .cursor/lib.sh, runs `body` under `set -euo pipefail`, and returns what its stubs logged
 * to `$CALLS` (`$STATE` is `dir`). Stubs are bash functions, not files on PATH: bash calls a
 * function before it searches PATH, so a runner's own `npm`, `curl`, `gh` or `wk` can never stand
 * in for a stub. `env` is the whole environment, so nothing leaks in from the runner.
 */
function runShell(
  dir: string,
  body: string,
  env: Record<string, string> = {},
  cwd: string = dir
): ShellResult {
  const calls = join(dir, 'calls');
  const result = spawnSync(BASH, ['-c', `set -euo pipefail\n. "$LIB_SH"\n${body}`], {
    cwd,
    env: {
      PATH: `${dirname(process.execPath)}:/usr/bin:/bin`,
      HOME: dir,
      CALLS: calls,
      STATE: dir,
      LIB_SH,
      ...env,
    },
    encoding: 'utf8',
  });
  return {
    status: result.status,
    stdout: result.stdout,
    stderr: result.stderr,
    calls: existsSync(calls) ? readFileSync(calls, 'utf8') : '',
  };
}

describe('prepend_cloud_agent_bashrc (CloudAgentBashrcTests)', () => {
  const PREPEND = 'CLOUD_ENV_FILE="$ENV_FILE" prepend_cloud_agent_bashrc "$RC"';

  test('hook runs before noninteractive return', (t) => {
    const dir = tempDir(t, 'cloud-bashrc-');
    const envFile = join(dir, 'env.sh');
    writeFileSync(envFile, 'export CLOUD_AGENT_HOOK_RAN=1\n');
    const bashrc = join(dir, '.bashrc');
    const hook = `[ -f ${envFile} ] && . ${envFile}`;
    writeFileSync(
      bashrc,
      '# stock Ubuntu bashrc\ncase $- in\n    *i*) ;;\n      *) return;;\nesac\n' +
        `echo should_not_run\n${hook}\n`
    );
    const result = runShell(
      dir,
      [PREPEND, PREPEND, `bash -c '. "$RC"; printf %s "hook=$CLOUD_AGENT_HOOK_RAN"'`].join('\n'),
      { ENV_FILE: envFile, RC: bashrc }
    );
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.equal(result.stdout.trim(), 'hook=1');
    assert.doesNotMatch(result.stdout, /should_not_run/);
    const text = readFileSync(bashrc, 'utf8');
    assert.equal(text.split(hook).length - 1, 1, 'the hook appears once');
    assert.ok(text.startsWith(`${hook}\n`));
    assert.ok(text.indexOf(hook) < text.indexOf('return'));
  });

  test('unreadable bashrc is left unchanged', (t) => {
    const dir = tempDir(t, 'cloud-bashrc-');
    const bashrc = join(dir, '.bashrc');
    // A dangling symlink can't be read, so grep exits 2 rather than 1.
    symlinkSync(join(dir, 'missing-target'), bashrc);
    const result = runShell(dir, PREPEND, { ENV_FILE: join(dir, 'env.sh'), RC: bashrc });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /leaving it unchanged/);
    assert.ok(lstatSync(bashrc).isSymbolicLink());
    assert.equal(present(join(dir, 'missing-target')), false);
  });

  test('bashrc with only the hook keeps one copy', (t) => {
    const dir = tempDir(t, 'cloud-bashrc-');
    const envFile = join(dir, 'env.sh');
    const hook = `[ -f ${envFile} ] && . ${envFile}`;
    const bashrc = join(dir, '.bashrc');
    writeFileSync(bashrc, `${hook}\n`);
    const result = runShell(dir, PREPEND, { ENV_FILE: envFile, RC: bashrc });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(readFileSync(bashrc, 'utf8'), `${hook}\n`);
  });
});

describe('link_registry_auth (CloudAgentRegistryAuthTests)', () => {
  /** A HOME with the npm config and the noisy profile `wk login` leaves. */
  function wkHome(t: TestContext): { dir: string; home: string } {
    const dir = tempDir(t, 'cloud-registry-');
    const home = join(dir, 'home');
    mkdirSync(join(home, '.wk/config'), { recursive: true });
    writeFileSync(join(home, '.wk/config/npm.toml'), 'registry = x\n');
    writeFileSync(
      join(home, '.wk/profile'),
      'echo noisy\nexport ARTIFACTORY_PRO_USER=fake-user\nexport ARTIFACTORY_PRO_PASS=fake-pass\n'
    );
    return { dir, home };
  }

  function link(dir: string, home: string): ShellResult {
    return runShell(dir, 'link_registry_auth; link_registry_auth', {
      HOME: home,
      ARTIFACTORY_PRO_USER: 'inherited-user',
      ARTIFACTORY_PRO_PASS: 'inherited-pass',
    });
  }

  test('links npmrc and writes private netrc', (t) => {
    const { dir, home } = wkHome(t);
    const result = link(dir, home);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, '');
    assert.equal(readlinkSync(join(home, '.npmrc')), join(home, '.wk/config/npm.toml'));
    const managed = join(home, '.config/tpm-skills/netrc');
    assert.equal(readlinkSync(join(home, '.netrc')), managed);
    assert.equal(statSync(managed).mode & 0o777, 0o600);
    assert.equal(
      readFileSync(managed, 'utf8'),
      'machine workivaeast.jfrog.io login fake-user password fake-pass\n'
    );
  });

  test('leaves files it did not create', (t) => {
    const { dir, home } = wkHome(t);
    writeFileSync(join(home, '.npmrc'), 'mine\n');
    writeFileSync(join(home, '.netrc'), 'mine\n');
    const result = link(dir, home);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(readFileSync(join(home, '.npmrc'), 'utf8'), 'mine\n');
    assert.equal(readFileSync(join(home, '.netrc'), 'utf8'), 'mine\n');
    assert.match(result.stderr, /not managed by tpm-skills/);
  });

  test('fails without artifactory credentials', (t) => {
    const { dir, home } = wkHome(t);
    writeFileSync(join(home, '.wk/profile'), '');
    const result = link(dir, home);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /uv installs will 401/);
    assert.equal(present(join(home, '.netrc')), false);
  });
});

/** GitHub App installation token shape: `ghs_` plus a three-segment JWT. */
function ghsToken(exp: number): string {
  const segment = (json: string) => Buffer.from(json).toString('base64url');
  return `ghs_${segment('{"alg": "none"}')}.${segment(`{"iss": "github", "exp": ${exp}}`)}.sig`;
}

/**
 * `gh auth token` prints the nth line of `$STATE/tokens` on its nth call (calls past the end
 * repeat the last line), or exits 1 on a `FAIL` line. `wk` prints the verification-failed line
 * wk-backend prints, with exit 0, until its `$STATE/succeed-on`th call prints Authentication
 * Complete. Both log each call to `$CALLS`.
 */
const WK_LOGIN_STUBS = [
  'gh() {',
  '  local n total line',
  '  n=$(($(cat "$STATE/gh-calls" 2>/dev/null || echo 0) + 1))',
  '  echo "$n" > "$STATE/gh-calls"',
  '  total=$(wc -l < "$STATE/tokens")',
  '  if [ "$n" -gt "$total" ]; then n=$total; fi',
  '  line=$(sed -n "${n}p" "$STATE/tokens")',
  '  if [ "$line" = FAIL ]; then',
  '    echo "gh $* failed" >> "$CALLS"',
  '    echo "no token" >&2',
  '    return 1',
  '  fi',
  '  echo "gh $* -> $line" >> "$CALLS"',
  '  printf "%s\\n" "$line"',
  '}',
  'wk() {',
  '  echo "wk $* with token ${HOMEBREW_GITHUB_API_TOKEN-}" >> "$CALLS"',
  '  if [ "$(grep -c "^wk " "$CALLS")" -lt "$(cat "$STATE/succeed-on")" ]; then',
  '    echo "Installation token verification failed: Unable to verify installation token"',
  '    return 0',
  '  fi',
  '  echo "Cloud Agent Authentication Complete"',
  '}',
].join('\n');

describe('wk_login waits out the snapshot expired installation token (CloudAgentWkLoginTests)', () => {
  interface Login {
    result: ShellResult;
    /** The token each `wk login` call received. */
    seen: string[];
    /** The arguments of each `wk` call. */
    args: string[];
    /** Every token `gh` printed, so a test can tell a rejected token from a stub that printed nothing. */
    served: string[];
  }

  function login(
    t: TestContext,
    tokens: string[],
    { succeedOn = 1, attempts = 5, inherited = '' } = {}
  ): Login {
    const dir = tempDir(t, 'cloud-wk-login-');
    writeFileSync(join(dir, 'tokens'), `${tokens.join('\n')}\n`);
    writeFileSync(join(dir, 'succeed-on'), String(succeedOn));
    const result = runShell(dir, `${WK_LOGIN_STUBS}\nwk_login`, {
      WK_LOGIN_ATTEMPTS: String(attempts),
      WK_LOGIN_INTERVAL_SECONDS: '0',
      ...(inherited ? { HOMEBREW_GITHUB_API_TOKEN: inherited } : {}),
    });
    const seen: string[] = [];
    const args: string[] = [];
    const served: string[] = [];
    for (const line of result.calls.split('\n')) {
      const wk = line.match(/^wk (.*) with token (.*)$/);
      if (wk) {
        args.push(wk[1] ?? '');
        seen.push(wk[2] ?? '');
      }
      const gh = line.match(/^gh auth token -> (.*)$/);
      if (gh) served.push(gh[1] ?? '');
    }
    return { result, seen, args, served };
  }

  const now = () => Math.floor(Date.now() / 1000);

  test('waits out expired snapshot installation token', (t) => {
    const expired = ghsToken(now() - 3600);
    const fresh = ghsToken(now() + 3600);
    const { result, seen, args, served } = login(t, [expired, expired, fresh]);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(served, [expired, expired, fresh]);
    assert.deepEqual(seen, [fresh]);
    assert.deepEqual(args, ['login --force']);
    assert.match(result.stderr, /retrying/);
    assert.doesNotMatch(result.stdout + result.stderr, /ghs_/);
  });

  test('retries when wk exits zero without authentication complete', (t) => {
    const fresh = ghsToken(now() + 3600);
    const { result, seen } = login(t, [fresh], { succeedOn: 3 });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(seen, [fresh, fresh, fresh]);
    assert.match(result.stderr, /retrying/);
    assert.match(result.stdout, /Authentication Complete/);
  });

  test('never sends an expired installation token', (t) => {
    const expired = ghsToken(now() - 60);
    const { result, seen, served } = login(t, [expired], { attempts: 3 });
    assert.notEqual(result.status, 0);
    assert.deepEqual(served, [expired, expired, expired]);
    assert.deepEqual(seen, []);
    assert.match(result.stderr, /wk login failed/);
    assert.doesNotMatch(result.stderr, /ghs_/);
  });

  test('retries while gh auth token is not ready', (t) => {
    const fresh = ghsToken(now() + 3600);
    const { result, seen } = login(t, ['FAIL', 'FAIL', fresh]);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(seen, [fresh]);
  });

  test('ignores an inherited token', (t) => {
    const fresh = ghsToken(now() + 3600);
    const { result, seen } = login(t, [fresh], { inherited: ghsToken(now() - 7200) });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(seen, [fresh]);
    assert.doesNotMatch(result.stderr, /retrying/);
  });

  test('sends a non-installation token on the first attempt', (t) => {
    const pat = 'ghp_not-a-real-token';
    const { result, seen } = login(t, [pat]);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(seen, [pat]);
    assert.doesNotMatch(result.stderr, /retrying/);
  });
});

const PNPM_VERSION = '12.17.0';
const ARTIFACTORY_NPM = 'https://workivaeast.jfrog.io/workivaeast/api/npm/npm-prod/';
/** Everything the pnpm install helpers and the npm stub run besides node, so PATH holds nothing else. */
const PNPM_TOOLS = [
  'cat',
  'chmod',
  'cp',
  'dirname',
  'grep',
  'gzip',
  'ln',
  'mkdir',
  'mktemp',
  'mv',
  'readlink',
  'rm',
  'tar',
].map((tool) => {
  const found = spawnSync(BASH, ['-c', `command -v ${tool}`], { encoding: 'utf8' }).stdout.trim();
  assert.ok(found, `${tool} is needed to run the install helpers`);
  return found;
});

/**
 * `npm config` prints `$STATE/registry`. `npm pack` writes tarballs shaped like the real packages:
 * the pnpm wrapper ships a shebang-less sh placeholder plus an install.js that links in the native
 * binary from @pnpm/exe.<target>. Marker files in `$STATE` make it fail (`npm-fail`), ship an
 * install.js that throws (`npm-bad-install-js`), or leave out `dist/` (`npm-no-bin`). `corepack`,
 * `curl` and `gh` only log, so a test can tell they never ran.
 */
const PNPM_STUBS = [
  'uname() { echo x86_64; }',
  'corepack() { echo "corepack $*" >> "$CALLS"; return 1; }',
  'curl() { echo "curl $*" >> "$CALLS"; return 22; }',
  'gh() { echo "gh $*" >> "$CALLS"; return 1; }',
  'npm() {',
  '  echo "npm $* (in $PWD)" >> "$CALLS"',
  '  if [ "$1" = config ]; then cat "$STATE/registry"; return 0; fi',
  '  [ "$1" = pack ] || return 0',
  '  [ -e "$STATE/npm-fail" ] && return 1',
  '  shift',
  '  local work spec version name target',
  '  work="$(mktemp -d)"',
  '  for spec in "$@"; do',
  '    case "$spec" in',
  '      pnpm@*)',
  '        version="${spec#pnpm@}"',
  '        mkdir -p "$work/wrapper/package"',
  `        printf 'echo %s\\n' "$version" > "$work/wrapper/package/pnpm"`,
  '        chmod +x "$work/wrapper/package/pnpm"',
  `        echo 'fs=require("fs");d=__dirname+"/node_modules/@pnpm/";s=d+fs.readdirSync(d)[0]+"/pnpm";fs.linkSync(s,__dirname+"/pnpm.tmp");fs.renameSync(__dirname+"/pnpm.tmp",__dirname+"/pnpm");' > "$work/wrapper/package/install.js"`,
  '        if [ -e "$STATE/npm-bad-install-js" ]; then',
  `          echo 'throw new Error("install.js failed")' > "$work/wrapper/package/install.js"`,
  '        fi',
  '        [ -e "$STATE/npm-no-bin" ] || mkdir -p "$work/wrapper/package/dist"',
  '        tar -czf "pnpm-$version.tgz" -C "$work/wrapper" package ;;',
  '      @pnpm/exe.*)',
  '        name="${spec#@pnpm/exe.}"',
  '        target="${name%@*}"',
  '        version="${name##*@}"',
  '        mkdir -p "$work/native/package"',
  `        printf '#!/bin/sh\\necho %s\\n' "$version" > "$work/native/package/pnpm"`,
  '        chmod +x "$work/native/package/pnpm"',
  '        tar -czf "pnpm-exe.$target-$version.tgz" -C "$work/native" package ;;',
  '    esac',
  '  done',
  '  rm -rf "$work"',
  '}',
].join('\n');

interface PnpmOptions {
  registry?: string;
  /** A pnpm already on PATH: our own install, the same without its shebang, or someone else's. */
  existing?: 'managed' | 'placeholder' | 'foreign';
  npm?: 'ok' | 'fail' | 'no-bin' | 'bad-install-js';
}

interface PnpmRun {
  result: ShellResult;
  /** The Node bin directory ensure_pnpm links into (`$BIN`). */
  bin: string;
  repo: string;
  /** `$TMPDIR`, outside the repo. */
  tmp: string;
  lib: string;
  /** Where pnpm $PNPM_VERSION is installed. */
  live: string;
  /** The arguments of each npm call. */
  npmArgs: string[];
  /** The arguments of each `npm pack`. */
  packs: string[];
  /** The directory each npm call ran in. */
  npmDirs: string[];
}

/**
 * Runs `body` from a repo whose package.json pins pnpm $PNPM_VERSION, with PATH limited to `$BIN`
 * (the tools above, linked in) and `~/.local/bin`, and the npm stub above.
 */
function runPnpm(t: TestContext, body: string, options: PnpmOptions = {}): PnpmRun {
  const dir = tempDir(t, 'cloud-pnpm-');
  const bin = join(dir, 'bin');
  const home = join(dir, 'home');
  const repo = join(dir, 'repo');
  const tmp = join(dir, 'tmp');
  for (const path of [bin, home, repo, tmp]) mkdirSync(path);
  symlinkSync(process.execPath, join(bin, 'node'));
  for (const tool of PNPM_TOOLS) symlinkSync(tool, join(bin, basename(tool)));
  writeFileSync(join(dir, 'registry'), `${options.registry ?? ARTIFACTORY_NPM}\n`);
  if (options.npm && options.npm !== 'ok') writeFileSync(join(dir, `npm-${options.npm}`), '');
  const lib = join(home, '.local/lib');
  const live = join(lib, `pnpm-${PNPM_VERSION}`);
  if (options.existing === 'managed' || options.existing === 'placeholder') {
    mkdirSync(live, { recursive: true });
    const shebang = options.existing === 'placeholder' ? '' : '#!/bin/sh\n';
    writeFileSync(join(live, 'pnpm'), `${shebang}echo ${PNPM_VERSION}\n`);
    chmodSync(join(live, 'pnpm'), 0o755);
    symlinkSync(join(live, 'pnpm'), join(bin, 'pnpm'));
  } else if (options.existing === 'foreign') {
    writeFileSync(join(bin, 'pnpm'), `#!/bin/sh\necho ${PNPM_VERSION}\n`);
    chmodSync(join(bin, 'pnpm'), 0o755);
  }
  writeFileSync(
    join(repo, 'package.json'),
    JSON.stringify({ packageManager: `pnpm@${PNPM_VERSION}+sha512.abc` })
  );
  const result = runShell(
    dir,
    `${PNPM_STUBS}\n${body}`,
    { PATH: `${bin}:${home}/.local/bin`, HOME: home, TMPDIR: tmp, BIN: bin },
    repo
  );
  const npmArgs: string[] = [];
  const npmDirs: string[] = [];
  for (const line of result.calls.split('\n')) {
    const npm = line.match(/^npm (.*) \(in (.*)\)$/);
    if (!npm) continue;
    npmArgs.push(npm[1] ?? '');
    npmDirs.push(npm[2] ?? '');
  }
  const packs = npmArgs.filter((args) => args.startsWith('pack '));
  return { result, bin, repo, tmp, lib, live, npmArgs, packs, npmDirs };
}

/**
 * Runs `file -v` through a bare execve(2), as Python's subprocess.run does. A spawnSync or a shell
 * would run a shebang-less placeholder with /bin/sh instead of failing with ENOEXEC.
 */
function execveProbe(file: string) {
  return spawnSync(
    process.execPath,
    ['-e', 'process.execve(process.argv[1], [process.argv[1], "-v"])', file],
    { encoding: 'utf8' }
  );
}

function assertPreviousPnpmSurvives(run: PnpmRun) {
  assert.equal(run.result.status, 0, run.result.stderr);
  assert.deepEqual(run.result.stdout.split(/\s+/).filter(Boolean), [
    'install-failed',
    PNPM_VERSION,
  ]);
  assert.deepEqual(readdirSync(run.lib), [`pnpm-${PNPM_VERSION}`]);
  assert.equal(realpathSync(join(run.bin, 'pnpm')), realpathSync(join(run.live, 'pnpm')));
}

const INSTALL_OR_FAIL = [
  `install_pnpm_from_artifactory ${PNPM_VERSION} "$BIN" || echo install-failed`,
  'pnpm --version',
].join('\n');

describe('ensure_pnpm installs only from Artifactory (CloudAgentArtifactoryInstallTests, pnpm)', () => {
  test('pnpm comes from the artifactory npm package, not corepack or github', (t) => {
    const run = runPnpm(t, 'ensure_pnpm "$BIN"\npnpm --version');
    assert.equal(run.result.status, 0, run.result.stderr);
    assert.ok(run.result.stdout.trim().endsWith(PNPM_VERSION), run.result.stdout);
    assert.equal(run.packs.length, 1);
    assert.match(run.packs[0] ?? '', /(^| )pnpm@12\.17\.0( |$)/);
    assert.match(run.packs[0] ?? '', / @pnpm\/exe\.linux-x64@12\.17\.0( |$)/);
    assert.deepEqual(
      run.npmArgs.filter((args) => args.includes('install')),
      []
    );
    assert.doesNotMatch(run.result.calls, /^(corepack|curl|gh) /m, 'no download outside npm');
    assert.ok(lstatSync(join(run.bin, 'pnpm')).isSymbolicLink());
    assert.ok(realpathSync(join(run.bin, 'pnpm')).startsWith(`${realpathSync(run.live)}/`));
    for (const name of ['ensure_pnpm', 'install_pnpm_from_artifactory']) {
      const code = shellFunction(name).replace(/^\s*#.*$/gm, '');
      assert.doesNotMatch(
        code,
        /\b(corepack|curl|gh)\b|github\.com/,
        `${name} downloads only via npm`
      );
    }
  });

  test('pnpm installs outside the repo so devEngines cannot block npm', (t) => {
    const run = runPnpm(t, 'ensure_pnpm "$BIN"');
    assert.equal(run.result.status, 0, run.result.stderr);
    assert.ok(run.npmDirs.length >= 2, 'npm config and npm pack both ran');
    // The pack directory is gone by now, so compare paths as bash printed them.
    for (const repo of new Set([run.repo, realpathSync(run.repo)])) {
      for (const cwd of run.npmDirs) {
        assert.ok(cwd !== repo && !cwd.startsWith(`${repo}/`), `npm ran inside the repo: ${cwd}`);
      }
    }
  });

  test('pnpm is left alone when the pinned version is already installed', (t) => {
    const run = runPnpm(t, 'ensure_pnpm "$BIN"', { existing: 'managed' });
    assert.equal(run.result.status, 0, run.result.stderr);
    assert.doesNotMatch(run.result.calls, /^npm /m);
  });

  test("pnpm can be exec'd directly by a bare execve, as a python subprocess does", (t) => {
    const run = runPnpm(t, 'ensure_pnpm "$BIN"');
    assert.equal(run.result.status, 0, run.result.stderr);
    const probe = execveProbe(join(run.bin, 'pnpm'));
    assert.equal(probe.status, 0, probe.stderr);
    assert.ok(probe.stdout.trim().endsWith(PNPM_VERSION), probe.stdout);
  });

  test('a shebang-less placeholder pnpm is replaced at the pinned version', (t) => {
    const run = runPnpm(t, 'ensure_pnpm "$BIN"', { existing: 'placeholder' });
    assert.equal(run.result.status, 0, run.result.stderr);
    assert.equal(run.packs.length, 1);
    assert.equal(realpathSync(join(run.bin, 'pnpm')), realpathSync(join(run.live, 'pnpm')));
    assert.ok(readFileSync(join(run.live, 'pnpm'), 'utf8').startsWith('#!'));
    assert.ok(statSync(join(run.live, 'dist')).isDirectory());
    const probe = execveProbe(join(run.bin, 'pnpm'));
    assert.equal(probe.status, 0, probe.stderr);
    assert.ok(probe.stdout.trim().endsWith(PNPM_VERSION), probe.stdout);
  });

  test('pnpm_is_directly_executable accepts only ELF or a shebang', (t) => {
    const run = runPnpm(
      t,
      [
        'd="$(mktemp -d)"',
        `printf '\\177ELF\\002\\001' > "$d/elf"`,
        `printf '#!/bin/sh\\n' > "$d/script"`,
        `printf 'echo 1\\n' > "$d/placeholder"`,
        'ln -s "$d/elf" "$d/link-to-elf"',
        'ln -s "$d/gone" "$d/dangling"',
        'for f in elf script placeholder link-to-elf dangling missing; do',
        '  if pnpm_is_directly_executable "$d/$f"; then echo "$f yes"; else echo "$f no"; fi',
        'done',
      ].join('\n')
    );
    assert.equal(run.result.status, 0, run.result.stderr);
    assert.deepEqual(run.result.stdout.trimEnd().split('\n'), [
      'elf yes',
      'script yes',
      'placeholder no',
      'link-to-elf yes',
      'dangling no',
      'missing no',
    ]);
    assert.equal(run.result.stderr, '');
  });

  test('a failed install.js stops with an error and cleans up under set -e', (t) => {
    // install.sh runs with set -e and calls ensure_pnpm as a plain command, so
    // a failing step must return through the cleanup, not exit mid-function.
    const run = runPnpm(t, `install_pnpm_from_artifactory ${PNPM_VERSION} "$BIN"\necho after`, {
      existing: 'managed',
      npm: 'bad-install-js',
    });
    assert.notEqual(run.result.status, 0);
    assert.doesNotMatch(run.result.stdout, /after/);
    assert.match(run.result.stderr, /could not unpack pnpm/);
    assert.deepEqual(readdirSync(run.tmp), []);
    assert.equal(realpathSync(join(run.bin, 'pnpm')), realpathSync(join(run.live, 'pnpm')));
    assert.equal(present(join(run.live, 'dist')), false);
  });

  test('a failed link swap puts the previous pnpm back', (t) => {
    // A directory where swap_in_link builds its new link makes the rename fail.
    const run = runPnpm(t, `mkdir "$BIN/pnpm.new"\n${INSTALL_OR_FAIL}`, { existing: 'managed' });
    assertPreviousPnpmSurvives(run);
    assert.equal(present(join(run.live, 'dist')), false);
  });

  test('pnpm from another source is replaced even at the pinned version', (t) => {
    const run = runPnpm(t, 'ensure_pnpm "$BIN"', { existing: 'foreign' });
    assert.equal(run.result.status, 0, run.result.stderr);
    assert.equal(run.packs.length, 1);
    assert.ok(lstatSync(join(run.bin, 'pnpm')).isSymbolicLink());
  });

  test('a failed pnpm install leaves the previous pnpm working', (t) => {
    const run = runPnpm(t, INSTALL_OR_FAIL, { existing: 'managed', npm: 'fail' });
    assertPreviousPnpmSurvives(run);
  });

  test('a pnpm install without a bin leaves the previous pnpm working', (t) => {
    const run = runPnpm(t, INSTALL_OR_FAIL, { existing: 'managed', npm: 'no-bin' });
    assertPreviousPnpmSurvives(run);
    assert.match(run.result.stderr, /missing a native pnpm or dist\//);
  });

  test('a failed pnpm install into an empty home leaves nothing behind', (t) => {
    const run = runPnpm(
      t,
      `install_pnpm_from_artifactory ${PNPM_VERSION} "$BIN" || echo install-failed`,
      { npm: 'fail' }
    );
    assert.equal(run.result.status, 0, run.result.stderr);
    assert.deepEqual(run.result.stdout.split(/\s+/).filter(Boolean), ['install-failed']);
    assert.deepEqual(present(run.lib) ? readdirSync(run.lib) : [], []);
    assert.equal(present(join(run.bin, 'pnpm')), false);
  });

  test('pnpm is installed into staging and swapped in', (t) => {
    const run = runPnpm(t, 'ensure_pnpm "$BIN"', { existing: 'foreign' });
    assert.equal(run.result.status, 0, run.result.stderr);
    assert.equal(run.packs.length, 1);
    assert.equal(present(`${run.live}.staging`), false);
    assert.ok(existsSync(join(run.live, 'pnpm')));
    assert.ok(statSync(join(run.live, 'dist')).isDirectory());
    assert.equal(present(join(run.live, 'node_modules')), false);
  });

  test('pnpm refuses a registry that is not artifactory', (t) => {
    const run = runPnpm(t, 'ensure_pnpm "$BIN"', { registry: 'https://registry.npmjs.org/' });
    assert.notEqual(run.result.status, 0);
    assert.match(run.result.stderr, /not Artifactory/);
    assert.deepEqual(run.packs, []);
  });
});
