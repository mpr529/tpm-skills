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

import { hasFields, isString, optional, readJson } from './test-json.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const SETUP_SH = join(root, '.cursor/setup.sh');
const WK_AUTH_SH = join(root, '.cursor/wk-auth.sh');
const START_SH = join(root, '.cursor/start.sh');
const setupSource = readFileSync(SETUP_SH, 'utf8');
const BASH = spawnSync('bash', ['-c', 'printf %s "$BASH"'], { encoding: 'utf8' }).stdout;
/** The PATH every shell in this file runs with: this Node, then the system tools. */
const SHELL_PATH = `${dirname(process.execPath)}:/usr/bin:/bin`;

/**
 * Some on-disk tests run setup.sh's real `cp -a --no-preserve=ownership`, `mv -fT`, and
 * `stat -c`, which are GNU options because the Cloud Agent VM is Linux. macOS ships BSD tools,
 * so those tests skip there instead of failing. Under CI they never skip: a runner without GNU
 * tools must fail loudly, not hide the only coverage of the install path.
 */
function skipReasonWithoutGnu(hasGnuTools: boolean, ci: boolean): string | false {
  return hasGnuTools || ci ? false : 'needs GNU cp, mv, and stat, as on the Linux Cloud Agent VM';
}

const SKIP_WITHOUT_GNU = {
  skip: skipReasonWithoutGnu(
    spawnSync(BASH, ['-c', 'cp --version && mv --version && stat --version'], {
      env: { PATH: SHELL_PATH },
      stdio: 'ignore',
    }).status === 0,
    Boolean(process.env['CI'])
  ),
};

test('the GNU tool probe skips off CI only, so a non-GNU CI runner fails instead of skipping', () => {
  assert.equal(skipReasonWithoutGnu(true, false), false);
  assert.equal(skipReasonWithoutGnu(true, true), false);
  assert.equal(skipReasonWithoutGnu(false, true), false);
  assert.match(String(skipReasonWithoutGnu(false, false)), /GNU cp, mv, and stat/);
});

function shellFunction(name: string): string {
  // A string search for the header keeps `name` out of any RegExp. The leading
  // newline lets a function on the first line match too.
  const src = `\n${setupSource}`;
  const header = `\n${name}() {\n`;
  const start = src.indexOf(header);
  assert.ok(start >= 0, `expected ${name}() in .cursor/setup.sh`);
  const body = src.slice(start + header.length).match(/^([\s\S]*?)\n\}$/m);
  assert.ok(body, `expected ${name}() to end with a closing brace in .cursor/setup.sh`);
  return body[1] ?? '';
}

/** `$STATE/usr` stands in for /usr/local. */
const FAKE_ROOT = '$STATE/usr';

const SETUP_FUNCTION_NAMES = [...setupSource.matchAll(/^([a-z_]+)\(\) \{$/gm)].map(
  (match) => match[1] ?? ''
);

/**
 * Shell definitions for `names` (default: every function setup.sh defines). setup.sh runs its
 * steps at the top level, so tests define its functions instead of sourcing it. Every /usr/local
 * path in them points at `fakeRoot` instead, unless `fakeRoot` is null.
 */
function setupFunctions(
  names: string[] = SETUP_FUNCTION_NAMES,
  fakeRoot: string | null = FAKE_ROOT
): string {
  return names
    .map((name) => {
      const body = shellFunction(name);
      return `${name}() {\n${fakeRoot === null ? body : body.replaceAll('/usr/local', fakeRoot)}\n}`;
    })
    .join('\n');
}

/** A temp directory removed when the test ends. */
function tempDir(t: TestContext, prefix: string): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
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
 * Sources .cursor/wk-auth.sh, defines setup.sh's functions against the fake root, runs `body`
 * under `set -euo pipefail`, and returns what its stubs logged to `$CALLS` (`$STATE` is `dir`).
 * Stubs are bash functions, not files on PATH: bash calls a function before it searches PATH, so
 * a runner's own `npm`, `curl`, `gh`, `wk` or `sudo` can never stand in for a stub. `env` is the
 * whole environment, so nothing leaks in from the runner.
 */
function runShell({
  dir,
  body,
  env = {},
  cwd = dir,
}: {
  dir: string;
  body: string;
  env?: Record<string, string>;
  cwd?: string;
}): ShellResult {
  const calls = join(dir, 'calls');
  const script = `set -euo pipefail\n. "$WK_AUTH_SH"\n${setupFunctions()}\n${body}`;
  const result = spawnSync(BASH, ['-c', script], {
    cwd,
    env: {
      PATH: SHELL_PATH,
      HOME: dir,
      CALLS: calls,
      STATE: dir,
      WK_AUTH_SH,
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

/** Hostnames in the URLs `text` names outside comments. */
function urlHosts(text: string): string[] {
  const code = text.replace(/^\s*#.*$/gm, '');
  return [...new Set([...code.matchAll(/https?:\/\/([a-z0-9.-]+)/gi)].map((m) => m[1] ?? ''))];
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
    const result = runShell({
      dir,
      body: [PREPEND, PREPEND, `bash -c '. "$RC"; printf %s "hook=$CLOUD_AGENT_HOOK_RAN"'`].join(
        '\n'
      ),
      env: { ENV_FILE: envFile, RC: bashrc },
    });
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
    const result = runShell({
      dir,
      body: PREPEND,
      env: { ENV_FILE: join(dir, 'env.sh'), RC: bashrc },
    });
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
    const result = runShell({ dir, body: PREPEND, env: { ENV_FILE: envFile, RC: bashrc } });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(readFileSync(bashrc, 'utf8'), `${hook}\n`);
  });

  test('the env file puts wk on PATH and loads the wk profile without output', (t) => {
    const dir = tempDir(t, 'cloud-env-file-');
    mkdirSync(join(dir, '.wk'));
    writeFileSync(join(dir, '.wk/profile'), 'echo noisy\nexport WK_PROFILE_LOADED=1\n');
    const envFile = join(dir, 'env.sh');
    const result = runShell({
      dir,
      body: [
        'sudo() { "$@"; }',
        'CLOUD_ENV_FILE="$ENV_FILE" write_cloud_env_file',
        `bash -c '. "$ENV_FILE"; printf "%s %s" "$WK_PROFILE_LOADED" "$PATH"'`,
      ].join('\n'),
      env: { ENV_FILE: envFile },
    });
    assert.equal(result.status, 0, result.stderr);
    const [loaded, path] = result.stdout.split(' ');
    assert.equal(loaded, '1');
    assert.equal(path?.split(':')[0], join(dir, '.wk/bin'));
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
    return runShell({
      dir,
      body: 'link_registry_auth; link_registry_auth',
      env: {
        HOME: home,
        ARTIFACTORY_PRO_USER: 'inherited-user',
        ARTIFACTORY_PRO_PASS: 'inherited-pass',
      },
    });
  }

  test('links npmrc to the wk npm config', (t) => {
    const { dir, home } = wkHome(t);
    const result = link(dir, home);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, '');
    assert.equal(readlinkSync(join(home, '.npmrc')), join(home, '.wk/config/npm.toml'));
    assert.equal(present(join(home, '.netrc')), false, 'the install has no uv, so no netrc');
  });

  test('leaves an npmrc it did not create', (t) => {
    const { dir, home } = wkHome(t);
    writeFileSync(join(home, '.npmrc'), 'mine\n');
    const result = link(dir, home);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(readFileSync(join(home, '.npmrc'), 'utf8'), 'mine\n');
    assert.match(result.stderr, /not managed by tpm-skills/);
  });
});

function ghsToken(exp: number): string {
  const segment = (json: string) => Buffer.from(json).toString('base64url');
  return `ghs_${segment('{"alg": "none"}')}.${segment(`{"iss": "github", "exp": ${exp}}`)}.sig`;
}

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

  function login({
    t,
    tokens,
    succeedOn = 1,
    attempts = 5,
    inherited = '',
  }: {
    t: TestContext;
    tokens: string[];
    succeedOn?: number;
    attempts?: number;
    inherited?: string;
  }): Login {
    const dir = tempDir(t, 'cloud-wk-login-');
    writeFileSync(join(dir, 'tokens'), `${tokens.join('\n')}\n`);
    writeFileSync(join(dir, 'succeed-on'), String(succeedOn));
    const result = runShell({
      dir,
      body: `${WK_LOGIN_STUBS}\nwk_login`,
      env: {
        WK_LOGIN_ATTEMPTS: String(attempts),
        WK_LOGIN_INTERVAL_SECONDS: '0',
        ...(inherited ? { HOMEBREW_GITHUB_API_TOKEN: inherited } : {}),
      },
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
    const { result, seen, args, served } = login({ t, tokens: [expired, expired, fresh] });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(served, [expired, expired, fresh]);
    assert.deepEqual(seen, [fresh]);
    assert.deepEqual(args, ['login --force']);
    assert.match(result.stderr, /retrying/);
    assert.doesNotMatch(result.stdout + result.stderr, /ghs_/);
  });

  test('retries when wk exits zero without authentication complete', (t) => {
    const fresh = ghsToken(now() + 3600);
    const { result, seen } = login({ t, tokens: [fresh], succeedOn: 3 });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(seen, [fresh, fresh, fresh]);
    assert.match(result.stderr, /retrying/);
    assert.match(result.stdout, /Authentication Complete/);
  });

  test('never sends an expired installation token', (t) => {
    const expired = ghsToken(now() - 60);
    const { result, seen, served } = login({ t, tokens: [expired], attempts: 3 });
    assert.notEqual(result.status, 0);
    assert.deepEqual(served, [expired, expired, expired]);
    assert.deepEqual(seen, []);
    assert.match(result.stderr, /wk login failed/);
    assert.doesNotMatch(result.stderr, /ghs_/);
  });

  test('retries while gh auth token is not ready', (t) => {
    const fresh = ghsToken(now() + 3600);
    const { result, seen } = login({ t, tokens: ['FAIL', 'FAIL', fresh] });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(seen, [fresh]);
  });

  test('ignores an inherited token', (t) => {
    const fresh = ghsToken(now() + 3600);
    const { result, seen } = login({ t, tokens: [fresh], inherited: ghsToken(now() - 7200) });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(seen, [fresh]);
    assert.doesNotMatch(result.stderr, /retrying/);
  });

  test('sends a non-installation token on the first attempt', (t) => {
    const pat = 'ghp_not-a-real-token';
    const { result, seen } = login({ t, tokens: [pat] });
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
  'ls',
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
 * `sudo` runs its command. `npm config` prints `$STATE/registry`. `npm pack` writes tarballs
 * shaped like the real packages: the pnpm wrapper ships a shebang-less sh placeholder plus an
 * install.js that links in the native binary from @pnpm/exe.<target>. Marker files in `$STATE`
 * make it fail (`npm-fail`), ship an install.js that throws (`npm-bad-install-js`), or leave out
 * `dist/` (`npm-no-bin`). `corepack`, `curl` and `gh` only log, so a test can tell they never ran.
 */
const PNPM_STUBS = [
  'uname() { echo x86_64; }',
  'sudo() { "$@"; }',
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
  /**
   * A pnpm already installed: our own under the fake /usr/local, the same without its shebang, or
   * someone else's on PATH.
   */
  existing?: 'managed' | 'placeholder' | 'foreign';
  npm?: 'ok' | 'fail' | 'no-bin' | 'bad-install-js';
}

interface PnpmRun {
  result: ShellResult;
  /** The PATH directory holding the tools above (`$BIN`). */
  bin: string;
  repo: string;
  /** `$TMPDIR`, outside the repo. */
  tmp: string;
  /** The fake /usr/local/lib. */
  lib: string;
  /** Where pnpm $PNPM_VERSION is installed. */
  live: string;
  /** The fake /usr/local/cargo/bin/pnpm, first on the PATH `cloud_path` sets. */
  link: string;
  /** The arguments of each npm call. */
  npmArgs: string[];
  /** The arguments of each `npm pack`. */
  packs: string[];
  /** The directory each npm call ran in. */
  npmDirs: string[];
}

/** A file the seeded `managed` or `placeholder` install holds and a new install does not. */
const OLD_MARKER = 'old-install';

function runPnpm({
  t,
  body,
  options = {},
}: {
  t: TestContext;
  body: string;
  options?: PnpmOptions;
}): PnpmRun {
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
  const usr = join(dir, 'usr');
  const lib = join(usr, 'lib');
  const live = join(lib, `pnpm-${PNPM_VERSION}`);
  const link = join(usr, 'cargo/bin/pnpm');
  // Every image has a /usr/local/bin.
  mkdirSync(join(usr, 'bin'), { recursive: true });
  if (options.existing === 'managed' || options.existing === 'placeholder') {
    mkdirSync(live, { recursive: true });
    mkdirSync(dirname(link), { recursive: true });
    const shebang = options.existing === 'placeholder' ? '' : '#!/bin/sh\n';
    writeFileSync(join(live, 'pnpm'), `${shebang}echo ${PNPM_VERSION}\n`);
    chmodSync(join(live, 'pnpm'), 0o755);
    writeFileSync(join(live, OLD_MARKER), '');
    symlinkSync(join(live, 'pnpm'), link);
    symlinkSync(link, join(usr, 'bin/pnpm'));
  } else if (options.existing === 'foreign') {
    writeFileSync(join(bin, 'pnpm'), `#!/bin/sh\necho ${PNPM_VERSION}\n`);
    chmodSync(join(bin, 'pnpm'), 0o755);
  }
  writeFileSync(
    join(repo, 'package.json'),
    JSON.stringify({ devEngines: { packageManager: { name: 'pnpm', version: PNPM_VERSION } } })
  );
  const result = runShell({
    dir,
    body: `${PNPM_STUBS}\nPNPM_VERSION=${PNPM_VERSION}\n${body}`,
    env: { PATH: bin, HOME: home, TMPDIR: tmp, BIN: bin },
    cwd: repo,
  });
  const npmArgs: string[] = [];
  const npmDirs: string[] = [];
  for (const line of result.calls.split('\n')) {
    const npm = line.match(/^npm (.*) \(in (.*)\)$/);
    if (!npm) continue;
    npmArgs.push(npm[1] ?? '');
    npmDirs.push(npm[2] ?? '');
  }
  const packs = npmArgs.filter((args) => args.startsWith('pack '));
  return { result, bin, repo, tmp, lib, live, link, npmArgs, packs, npmDirs };
}

/**
 * Runs `file -v` through a bare execve(2), with no shell or execvp fallback. A spawnSync or a
 * shell would run a shebang-less placeholder with /bin/sh instead of failing with ENOEXEC.
 */
function execveProbe(file: string) {
  return spawnSync(
    process.execPath,
    ['-e', 'process.execve(process.argv[1], [process.argv[1], "-v"])', file],
    { encoding: 'utf8' }
  );
}

/** The seeded install is still the live one and the pnpm link still resolves to it. */
function assertOldPnpmIsLive(run: PnpmRun) {
  assert.deepEqual(readdirSync(run.lib), [`pnpm-${PNPM_VERSION}`]);
  assert.equal(realpathSync(run.link), realpathSync(join(run.live, 'pnpm')));
  assert.ok(existsSync(join(run.live, OLD_MARKER)), 'the old install is still live');
}

function assertPreviousPnpmSurvives(run: PnpmRun) {
  assert.equal(run.result.status, 0, run.result.stderr);
  assert.deepEqual(run.result.stdout.split(/\s+/).filter(Boolean), [
    'install-failed',
    PNPM_VERSION,
  ]);
  assertOldPnpmIsLive(run);
}

const INSTALL_OR_FAIL = [
  'cloud_path',
  'install_pnpm_from_artifactory || echo install-failed',
  'pnpm --version',
].join('\n');

/** Installs with `faults` defined first, then prints the status and what /usr/local holds. */
function installStatus(faults: string[]): string {
  return [
    ...faults,
    'status=0',
    'install_pnpm_from_artifactory || status=$?',
    'echo "status=$status"',
    'ls "$STATE/usr/lib" "$STATE/usr/bin" "$STATE/usr/cargo/bin"',
  ].join('\n');
}

describe('ensure_pnpm installs only from Artifactory (CloudAgentArtifactoryInstallTests, pnpm)', () => {
  test('setup.sh never runs corepack, so CI and the VM take the same pnpm install path', () => {
    const body = shellFunction('ensure_pnpm').replace(/^\s*#.*$/gm, '');
    assert.doesNotMatch(body, /\bcorepack\b/);
    assert.match(body, /install_pnpm_from_artifactory/);
  });

  test('setup.sh installs pnpm from Artifactory even when a corepack is on PATH', (t) => {
    const dir = tempDir(t, 'cloud-pnpm-corepack-');
    const result = runShell({
      dir,
      body: [
        // The VM's failure: corepack is visible to `command -v`, but `sudo corepack` is not found.
        'corepack() { echo "corepack $*" >> "$CALLS"; }',
        'sudo() { echo "sudo: $1: command not found" >&2; return 1; }',
        'pnpm() { cat "$STATE/version" 2>/dev/null || echo 0.0.0; }',
        'PNPM_VERSION=9.9.9',
        'cloud_path() { :; }',
        'install_pnpm_from_artifactory() { echo artifactory >> "$CALLS"; echo 9.9.9 > "$STATE/version"; }',
        'ensure_pnpm',
        'echo done',
      ].join('\n'),
    });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trim(), 'done');
    assert.equal(result.calls, 'artifactory\n');
  });

  test(
    'pnpm comes from the artifactory npm package, not corepack or github',
    SKIP_WITHOUT_GNU,
    (t) => {
      const run = runPnpm({ t, body: 'ensure_pnpm\npnpm --version' });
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
      assert.ok(lstatSync(run.link).isSymbolicLink());
      assert.ok(realpathSync(run.link).startsWith(`${realpathSync(run.live)}/`));
      for (const name of ['ensure_pnpm', 'install_pnpm_from_artifactory']) {
        const code = shellFunction(name).replace(/^\s*#.*$/gm, '');
        assert.doesNotMatch(
          code,
          /\b(corepack|curl|gh)\b|github\.com/,
          `${name} downloads only via npm`
        );
      }
    }
  );

  test('setup.sh packs pnpm and its native package from npm, then installs them with sudo', (t) => {
    const run = runPnpm({
      t,
      body: [
        'sudo() { echo "sudo $*" >> "$CALLS"; }',
        setupFunctions(
          ['swap_in_dir', 'install_tree', 'swap_in_link', 'install_pnpm_from_artifactory'],
          null
        ),
        'install_pnpm_from_artifactory',
      ].join('\n'),
    });
    const calls = run.result.calls;
    assert.equal(run.result.status, 0, run.result.stderr);
    assert.deepEqual(run.packs, ['pack --loglevel=error pnpm@12.17.0 @pnpm/exe.linux-x64@12.17.0']);
    assert.match(
      calls,
      /^sudo cp -a --no-preserve=ownership \S+\/pnpm\/\. \/usr\/local\/lib\/pnpm-12\.17\.0\.staging\/$/m,
      'the build is copied beside the live dir, not onto it'
    );
    assert.match(
      calls,
      /^sudo mv \/usr\/local\/lib\/pnpm-12\.17\.0\.staging \/usr\/local\/lib\/pnpm-12\.17\.0$/m
    );
    assert.match(
      calls,
      /^sudo ln -s \/usr\/local\/lib\/pnpm-12\.17\.0\/pnpm \/usr\/local\/cargo\/bin\/pnpm\.new$/m
    );
    assert.match(
      calls,
      /^sudo ln -s \/usr\/local\/cargo\/bin\/pnpm \/usr\/local\/bin\/pnpm\.new$/m
    );
    assert.doesNotMatch(calls, /^(corepack|curl|gh) /m, 'no download outside npm');
  });

  test('setup.sh stops before any sudo when Artifactory will not serve pnpm', (t) => {
    const run = runPnpm({
      t,
      body: [
        'sudo() { echo "sudo $*" >> "$CALLS"; }',
        setupFunctions(
          ['swap_in_dir', 'install_tree', 'swap_in_link', 'install_pnpm_from_artifactory'],
          null
        ),
        'install_pnpm_from_artifactory',
      ].join('\n'),
      options: { npm: 'fail' },
    });
    assert.notEqual(run.result.status, 0);
    assert.match(run.result.stderr, /could not fetch pnpm 12\.17\.0 .* from Artifactory/);
    assert.doesNotMatch(run.result.calls, /sudo/);
    assert.doesNotMatch(run.result.calls, /^(curl|gh) /m);
  });

  test('pnpm installs outside the repo so devEngines cannot block npm', SKIP_WITHOUT_GNU, (t) => {
    const run = runPnpm({ t, body: 'ensure_pnpm' });
    assert.equal(run.result.status, 0, run.result.stderr);
    assert.equal(run.packs.length, 1, 'npm pack ran once');
    assert.match(
      run.packs[0] ?? '',
      new RegExp(
        `^pack --loglevel=error pnpm@${PNPM_VERSION.replaceAll('.', '\\.')} @pnpm/exe\\.linux-x64@`
      )
    );
    // The pack directory is gone by now, so compare paths as bash printed them.
    for (const cwd of run.npmDirs) {
      assert.ok(
        cwd !== run.repo && !cwd.startsWith(`${run.repo}/`),
        `npm ran inside the repo: ${cwd}`
      );
    }
  });

  test('pnpm is left alone when the pinned version is already installed', (t) => {
    const run = runPnpm({ t, body: 'ensure_pnpm', options: { existing: 'managed' } });
    assert.equal(run.result.status, 0, run.result.stderr);
    assert.doesNotMatch(run.result.calls, /^npm /m);
    assertOldPnpmIsLive(run);
  });

  test("pnpm can be exec'd directly by a bare execve", SKIP_WITHOUT_GNU, (t) => {
    const run = runPnpm({ t, body: 'ensure_pnpm' });
    assert.equal(run.result.status, 0, run.result.stderr);
    const probe = execveProbe(run.link);
    assert.equal(probe.status, 0, probe.stderr);
    assert.ok(probe.stdout.trim().endsWith(PNPM_VERSION), probe.stdout);
  });

  test(
    'a shebang-less placeholder pnpm is replaced at the pinned version',
    SKIP_WITHOUT_GNU,
    (t) => {
      const run = runPnpm({ t, body: 'ensure_pnpm', options: { existing: 'placeholder' } });
      assert.equal(run.result.status, 0, run.result.stderr);
      assert.equal(run.packs.length, 1);
      assert.equal(realpathSync(run.link), realpathSync(join(run.live, 'pnpm')));
      assert.ok(readFileSync(join(run.live, 'pnpm'), 'utf8').startsWith('#!'));
      assert.ok(statSync(join(run.live, 'dist')).isDirectory());
      const probe = execveProbe(run.link);
      assert.equal(probe.status, 0, probe.stderr);
      assert.ok(probe.stdout.trim().endsWith(PNPM_VERSION), probe.stdout);
    }
  );

  test('pnpm_is_directly_executable accepts only ELF or a shebang', (t) => {
    const run = runPnpm({
      t,
      body: [
        'd="$(mktemp -d)"',
        `printf '\\177ELF\\002\\001' > "$d/elf"`,
        `printf '#!/bin/sh\\n' > "$d/script"`,
        `printf 'echo 1\\n' > "$d/placeholder"`,
        'ln -s "$d/elf" "$d/link-to-elf"',
        'ln -s "$d/gone" "$d/dangling"',
        'for f in elf script placeholder link-to-elf dangling missing; do',
        '  if pnpm_is_directly_executable "$d/$f"; then echo "$f yes"; else echo "$f no"; fi',
        'done',
      ].join('\n'),
    });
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

  test('a failed install.js stops the install and leaves the previous pnpm live', (t) => {
    const run = runPnpm({
      t,
      body: 'install_pnpm_from_artifactory\necho after',
      options: {
        existing: 'managed',
        npm: 'bad-install-js',
      },
    });
    assert.notEqual(run.result.status, 0);
    assert.doesNotMatch(run.result.stdout, /after/);
    assert.match(run.result.stderr, /install\.js failed/);
    assertOldPnpmIsLive(run);
    assert.equal(present(join(run.live, 'dist')), false);
  });

  test('a failed link swap leaves the pnpm link resolving to a working pnpm', (t) => {
    // A directory where swap_in_link builds its new link makes the rename fail.
    const run = runPnpm({
      t,
      body: `mkdir "$STATE/usr/cargo/bin/pnpm.new"\n${INSTALL_OR_FAIL}`,
      options: {
        existing: 'managed',
      },
    });
    assert.equal(run.result.status, 0, run.result.stderr);
    assert.deepEqual(run.result.stdout.split(/\s+/).filter(Boolean), [
      'install-failed',
      PNPM_VERSION,
    ]);
    assert.equal(realpathSync(run.link), realpathSync(join(run.live, 'pnpm')));
  });

  test('setup.sh keeps the working pnpm when copying the new build fails', (t) => {
    const run = runPnpm({
      t,
      body: installStatus(['cp() { return 1; }']),
      options: { existing: 'managed' },
    });
    assert.match(run.result.stdout, /^status=1$/m, run.result.stderr);
    assertOldPnpmIsLive(run);
    assert.doesNotMatch(run.result.stdout, /\.staging|\.old/, 'no leftovers beside the live dir');
  });

  test('setup.sh restores the old pnpm when moving the new build into place fails', (t) => {
    const run = runPnpm({
      t,
      body: installStatus([
        'mv() { if [[ "$*" == *.staging* ]]; then return 1; fi; command mv "$@"; }',
      ]),
      options: { existing: 'managed' },
    });
    assert.match(run.result.stdout, /^status=1$/m, run.result.stderr);
    assertOldPnpmIsLive(run);
    assert.doesNotMatch(run.result.stdout, /\.staging|\.old/);
  });

  test(
    'setup.sh replaces a working pnpm with the new build and leaves no leftovers',
    SKIP_WITHOUT_GNU,
    (t) => {
      const run = runPnpm({ t, body: installStatus([]), options: { existing: 'managed' } });
      assert.match(run.result.stdout, /^status=0$/m, run.result.stderr);
      assert.equal(present(join(run.live, OLD_MARKER)), false);
      assert.ok(statSync(join(run.live, 'dist')).isDirectory());
      assert.equal(realpathSync(run.link), realpathSync(join(run.live, 'pnpm')));
      assert.doesNotMatch(run.result.stdout, /\.staging|\.old|\.new/);
    }
  );

  test('pnpm from another source is replaced even at the pinned version', SKIP_WITHOUT_GNU, (t) => {
    const run = runPnpm({ t, body: 'ensure_pnpm', options: { existing: 'foreign' } });
    assert.equal(run.result.status, 0, run.result.stderr);
    assert.equal(run.packs.length, 1);
    assert.ok(lstatSync(run.link).isSymbolicLink());
  });

  test('a failed pnpm install leaves the previous pnpm working', (t) => {
    const run = runPnpm({
      t,
      body: INSTALL_OR_FAIL,
      options: { existing: 'managed', npm: 'fail' },
    });
    assertPreviousPnpmSurvives(run);
  });

  test('a pnpm install without a bin leaves the previous pnpm working', (t) => {
    const run = runPnpm({
      t,
      body: INSTALL_OR_FAIL,
      options: { existing: 'managed', npm: 'no-bin' },
    });
    assertPreviousPnpmSurvives(run);
    assert.match(run.result.stderr, /missing pnpm or dist\//);
  });

  test('a failed pnpm install into an empty /usr/local leaves nothing behind', (t) => {
    const run = runPnpm({
      t,
      body: 'install_pnpm_from_artifactory || echo install-failed',
      options: {
        npm: 'fail',
      },
    });
    assert.equal(run.result.status, 0, run.result.stderr);
    assert.deepEqual(run.result.stdout.split(/\s+/).filter(Boolean), ['install-failed']);
    assert.deepEqual(present(run.lib) ? readdirSync(run.lib) : [], []);
    assert.equal(present(run.link), false);
  });

  test('pnpm is installed into staging and swapped in', SKIP_WITHOUT_GNU, (t) => {
    const run = runPnpm({ t, body: 'ensure_pnpm', options: { existing: 'foreign' } });
    assert.equal(run.result.status, 0, run.result.stderr);
    assert.equal(run.packs.length, 1);
    assert.equal(present(`${run.live}.staging`), false);
    assert.ok(existsSync(join(run.live, 'pnpm')));
    assert.ok(statSync(join(run.live, 'dist')).isDirectory());
    assert.equal(present(join(run.live, 'node_modules')), false);
  });
});

describe('ensure_node installs the devEngines.runtime major from nodejs.org', () => {
  /** Runs install_node_from_tarball against the fake root, which starts with a real Node file. */
  function installNodeOnDisk({
    t,
    faults,
    cargoBin,
  }: {
    t: TestContext;
    faults: string[];
    cargoBin: boolean;
  }): ShellResult {
    const dir = tempDir(t, 'cloud-node-tarball-');
    const tree = join(dir, 'node-v9.9.9-linux-x64');
    mkdirSync(join(tree, 'bin'), { recursive: true });
    for (const bin of ['node', 'npm', 'npx']) {
      const file = join(tree, 'bin', bin);
      writeFileSync(file, `#!/bin/sh\n${bin === 'node' ? 'echo v9.9.9' : `echo new ${bin}`}\n`);
      chmodSync(file, 0o755);
    }
    const tarball = join(dir, 'node.tar.xz');
    const packed = spawnSync('tar', ['-cJf', tarball, '-C', dir, 'node-v9.9.9-linux-x64']);
    assert.equal(packed.status, 0, String(packed.stderr));
    return runShell({
      dir,
      body: [
        'sudo() { "$@"; }',
        `mkdir -p ${FAKE_ROOT}/bin${cargoBin ? ` ${FAKE_ROOT}/cargo/bin` : ''}`,
        `printf '#!/bin/sh\\necho v1.1.1\\n' > ${FAKE_ROOT}/bin/node; chmod +x ${FAKE_ROOT}/bin/node`,
        ...faults,
        'status=0',
        `install_node_from_tarball "${tarball}" 9.9.9 || status=$?`,
        'echo "status=$status"',
        `echo "node=$(${FAKE_ROOT}/bin/node)"`,
        cargoBin ? `echo "cargo=$(${FAKE_ROOT}/cargo/bin/npm)"` : 'true',
        `echo "mode=$(stat -c %a ${FAKE_ROOT}/lib/nodejs-9.9.9 2>/dev/null)"`,
        `ls ${FAKE_ROOT}/lib ${FAKE_ROOT}/bin`,
      ].join('\n'),
    });
  }

  test('setup.sh leaves the current Node alone when installing the new one fails', (t) => {
    const result = installNodeOnDisk({ t, faults: ['cp() { return 1; }'], cargoBin: true });
    assert.match(result.stdout, /^status=1$/m, result.stderr);
    assert.match(result.stdout, /^node=v1\.1\.1$/m, 'node is still the old build');
    assert.doesNotMatch(result.stdout, /nodejs/, 'nothing half-installed is left behind');
  });

  test('setup.sh switches the node link last, so a rerun after a partial switch finishes the job', (t) => {
    const result = installNodeOnDisk({
      t,
      faults: ['mv() { if [[ "$*" == *bin/npx.new* ]]; then return 1; fi; command mv "$@"; }'],
      cargoBin: true,
    });
    assert.match(result.stdout, /^status=1$/m, result.stderr);
    assert.match(
      result.stdout,
      /^node=v1\.1\.1$/m,
      'node still reports the old version, so ensure_node retries'
    );
  });

  test(
    'setup.sh installs Node beside /usr/local, then switches the links over',
    SKIP_WITHOUT_GNU,
    (t) => {
      const result = installNodeOnDisk({ t, faults: [], cargoBin: true });
      assert.match(result.stdout, /^status=0$/m, result.stderr);
      assert.match(result.stdout, /^node=v9\.9\.9$/m);
      assert.match(result.stdout, /^cargo=new npm$/m);
      assert.match(result.stdout, /^nodejs-9\.9\.9$/m);
      assert.match(result.stdout, /^mode=755$/m, 'the install dir is traversable by every user');
      assert.doesNotMatch(result.stdout, /\.staging|\.old|\.new/);
    }
  );

  test(
    'setup.sh skips the cargo links when the image has no /usr/local/cargo/bin',
    SKIP_WITHOUT_GNU,
    (t) => {
      const result = installNodeOnDisk({ t, faults: [], cargoBin: false });
      assert.match(result.stdout, /^status=0$/m, result.stderr);
      assert.match(result.stdout, /^node=v9\.9\.9$/m);
    }
  );

  test('setup.sh checks the Node tarball against the release SHASUMS256.txt', () => {
    const body = shellFunction('ensure_node');
    assert.match(body, /https:\/\/nodejs\.org\/dist\/v\$\{patch\}\/SHASUMS256\.txt/);
    assert.match(body, /sha256sum --check/);
    assert.ok(
      body.indexOf('sha256sum --check') < body.indexOf('install_node_from_tarball'),
      'the checksum is checked before anything is unpacked'
    );
    assert.doesNotMatch(setupSource, /\bnvm\b/);
  });
});

describe('setup.sh and start.sh shape (Cloud Agent install and boot)', () => {
  test('setup.sh downloads only Node from outside Artifactory', () => {
    assert.deepEqual(urlHosts(setupSource), ['nodejs.org']);
    const code = setupSource.replace(/^\s*#.*$/gm, '');
    assert.doesNotMatch(code, /\bgh\b|GITHUB_TOKEN|api\.github\.com|github\.com/);
  });

  test('wk-auth.sh installs wk only through the attestation-verified wk-backend bootstrap', () => {
    const wkAuth = readFileSync(WK_AUTH_SH, 'utf8');
    assert.deepEqual(urlHosts(wkAuth), ['h.inf.workiva.net']);
    assert.match(wkAuth, /"\$\{WK_BACKEND_URL\}\/cli\/version\/latest"/);
    assert.match(wkAuth, /\/dl\/wk\/\$\{tag\}\//);
    assert.match(wkAuth, /gh attestation verify/);
    assert.ok(wkAuth.includes('--repo Workiva/wk'));
    assert.ok(wkAuth.includes('--signer-workflow Workiva/wk/.github/workflows/workflow.yml'));
    assert.ok(wkAuth.includes('--source-ref "refs/tags/${tag}"'));
    assert.doesNotMatch(wkAuth, /install\.sh|WK_VERSION|WK_SHA256/);
    assert.ok(wkAuth.includes('--config -'));
    assert.doesNotMatch(wkAuth, /-H "\$\{auth\}"/);
  });

  test('ensure_wk_cli installs only the attestation-verified wk binary', SKIP_WITHOUT_GNU, (t) => {
    const stubs = [
      'cloud_agent_vm() { return 0; }',
      'uname() { if [ "$1" = "-m" ]; then echo x86_64; else echo Linux; fi; }',
      'gh() {',
      '  echo "gh $*" >> "$CALLS"',
      '  if [ "$1" = "auth" ]; then echo gho_test_token; return 0; fi',
      '  if [ "$1" = "attestation" ] && [ "${WK_TEST_ATTEST_FAIL:-}" = "1" ]; then return 1; fi',
      '  return 0',
      '}',
      'curl() {',
      '  echo "curl $*" >> "$CALLS"',
      '  case " $* " in *" --config "*) cat >> "$CALLS.config" ;; esac',
      '  local out="" url=""',
      '  while [ $# -gt 0 ]; do',
      '    case "$1" in',
      '      -o) out="$2"; shift 2 ;;',
      '      http*) url="$1"; shift ;;',
      '      *) shift ;;',
      '    esac',
      '  done',
      '  case "$url" in',
      '    */cli/version/latest) printf \'%s\' \'{"version":"v9.9.9"}\' ;;',
      "    *.sigstore.json) printf '%s' '{}' > \"$out\" ;;",
      "    */dl/wk/v9.9.9/wk.linux-amd64) printf '%s\\n' '#!/bin/bash' 'echo wk 9.9.9' > \"$out\" ;;",
      '    *) echo "unexpected curl url: $url" >&2; return 1 ;;',
      '  esac',
      '}',
      'ensure_wk_cli',
    ].join('\n');
    const dir = tempDir(t, 'wk-install-');
    const run = runShell({ dir, body: stubs });
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.calls, /\/cli\/version\/latest/);
    assert.doesNotMatch(run.calls, /Authorization:Token/);
    assert.match(
      readFileSync(join(dir, 'calls.config'), 'utf8'),
      /Authorization:Token gho_test_token/
    );
    assert.match(run.calls, /\/dl\/wk\/v9\.9\.9\/wk\.linux-amd64/);
    assert.match(
      run.calls,
      /gh attestation verify \S+ --bundle \S+\.sigstore\.json --repo Workiva\/wk --signer-workflow Workiva\/wk\/\.github\/workflows\/workflow\.yml --source-ref refs\/tags\/v9\.9\.9/
    );
    assert.doesNotMatch(run.calls, /install\.sh/);
    const installed = join(dir, '.wk/bin/wk');
    assert.match(readFileSync(installed, 'utf8'), /echo wk 9\.9\.9/);
    assert.notEqual(lstatSync(installed).mode & 0o111, 0, 'installed wk is executable');

    const failDir = tempDir(t, 'wk-install-fail-');
    const failed = runShell({ dir: failDir, body: stubs, env: { WK_TEST_ATTEST_FAIL: '1' } });
    assert.equal(failed.status, 1, failed.stderr);
    assert.match(failed.stderr, /failed attestation verification/);
    assert.equal(present(join(failDir, '.wk/bin/wk')), false);
  });

  test('setup.sh and start.sh install no uv and sync no Python project', () => {
    for (const file of [SETUP_SH, START_SH]) {
      const code = readFileSync(file, 'utf8').replace(/^\s*#.*$/gm, '');
      assert.doesNotMatch(code, /\buvx?\b|pyproject|python3?\b|pypi/i, file);
    }
  });

  test('cloud_agent_vm accepts the Cursor hostname, or the CI shim on GitHub Actions only', () => {
    const probe = (host: string, env: Record<string, string>) =>
      spawnSync(
        BASH,
        [
          '-c',
          `source "${WK_AUTH_SH}"\nuname() { echo Linux; }\nhostname() { echo ${host}; }\ncloud_agent_vm`,
        ],
        { env: { PATH: process.env['PATH'] ?? '', ...env } }
      ).status;
    assert.equal(probe('cursor', {}), 0);
    assert.equal(probe('runner', {}), 1);
    assert.equal(probe('runner', { CLOUD_AGENT_CI: '1' }), 1, 'needs GITHUB_ACTIONS too');
    assert.equal(probe('runner', { GITHUB_ACTIONS: 'true' }), 1);
    assert.equal(probe('runner', { CLOUD_AGENT_CI: '1', GITHUB_ACTIONS: 'true' }), 0);
  });

  test('setup.sh runs wk login in CI too, and drops the gh token before pnpm install', () => {
    assert.match(setupSource, /\ncloud_agent_vm \|\| \{ echo "refusing: not a Cloud Agent VM"/);
    assert.doesNotMatch(setupSource, /\bci_shim\b/);
    assert.match(setupSource, /\ncloud_path\ncloud_wk_login\n/);
    assert.match(
      setupSource,
      /\ncloud_wk_login\n[\s\S]*\nunset GH_TOKEN\n[\s\S]*\npnpm install --frozen-lockfile\n/
    );
    assert.match(setupSource, /\nensure_node\ncloud_path\n/);
    assert.match(setupSource, /\nensure_pnpm\npnpm install --frozen-lockfile\n$/);
  });

  test('setup.sh reads the Node major and pnpm version from devEngines with sed, before Node is installed', () => {
    const versioned = hasFields<{ version: string }>({ version: isString });
    const devEngines = readJson(
      join(root, 'package.json'),
      hasFields<{
        devEngines: { runtime: { version: string }; packageManager: { version: string } };
      }>({ devEngines: hasFields({ runtime: versioned, packageManager: versioned }) }),
      'package.json'
    ).devEngines;
    const expected: [string, string | undefined][] = [
      ['NODE_MAJOR', devEngines.runtime.version.match(/\d+/)?.[0]],
      ['PNPM_VERSION', devEngines.packageManager.version],
    ];
    for (const [name, want] of expected) {
      const line = setupSource.split('\n').find((row) => row.startsWith(`${name}=`));
      assert.ok(line, `expected a ${name} assignment`);
      assert.doesNotMatch(line, /\bnode\b/);
      const result = spawnSync(BASH, ['-c', `cd "${root}" && ${line} && printf %s "$${name}"`], {
        env: { PATH: '/usr/bin:/bin' },
        encoding: 'utf8',
      });
      assert.ok(want, `devEngines has no value for ${name}`);
      assert.equal(result.stdout, want, name);
    }
  });

  test('setup.sh rejects a malformed Node major or pnpm version before either reaches sudo', () => {
    const rows = setupSource
      .split('\n')
      .filter((row) => row.startsWith('[[ ') && /\$\{(NODE_MAJOR|PNPM_VERSION)\}/.test(row));
    assert.equal(rows.length, 2, rows.join('\n'));
    const cases: [string, string, boolean][] = [
      ['NODE_MAJOR', '22', true],
      ['NODE_MAJOR', '22.1', false],
      ['NODE_MAJOR', 'lts/*', false],
      ['NODE_MAJOR', '22/../x', false],
      ['PNPM_VERSION', '10.33.0', true],
      ['PNPM_VERSION', '10.33', false],
      ['PNPM_VERSION', '1.0.0/../../../tmp/victim', false],
      ['PNPM_VERSION', 'github:evil/repo', false],
      ['PNPM_VERSION', '10.33.0-rc.1', false],
    ];
    for (const [name, value, ok] of cases) {
      const row = rows.find((candidate) => candidate.includes(`\${${name}}`));
      assert.ok(row, `no check for ${name}`);
      const result = spawnSync(BASH, ['-c', `${row}\necho passed`], {
        env: { PATH: SHELL_PATH, [name]: value },
        encoding: 'utf8',
      });
      if (ok) {
        assert.equal(result.stdout.trim(), 'passed', `${name}=${value}: ${result.stderr}`);
      } else {
        assert.equal(result.status, 1, `${name}=${value} was accepted`);
        assert.ok(!result.stdout.includes('passed'), `${name}=${value} was accepted`);
        assert.ok(result.stderr.includes(value), `${name}=${value}: ${result.stderr}`);
      }
    }
  });

  test('setup.sh and start.sh run from any directory and source wk-auth.sh', () => {
    for (const file of [SETUP_SH, START_SH]) {
      const text = readFileSync(file, 'utf8');
      assert.ok(text.includes('CURSOR_DIR="$(cd "$(dirname "$0")" && pwd)"'), file);
      assert.ok(text.includes('source "${CURSOR_DIR}/wk-auth.sh"'), file);
    }
  });

  test('start.sh refreshes wk login on every boot, fails when it does, and installs nothing', () => {
    const start = readFileSync(START_SH, 'utf8');
    assert.ok(start.includes('[ "$(hostname)" = "cursor" ] || exit 0'));
    assert.match(start, /if ! cloud_wk_login; then[\s\S]*?exit 1\nfi/);
    assert.doesNotMatch(start, /ensure_node|ensure_pnpm|pnpm install/);
  });

  test('start.sh exits quietly off a Cloud Agent VM', (t) => {
    const dir = tempDir(t, 'cloud-start-');
    const bin = join(dir, 'bin');
    mkdirSync(bin);
    writeFileSync(join(bin, 'hostname'), '#!/bin/sh\necho runner\n');
    writeFileSync(join(bin, 'wk'), `#!/bin/sh\necho "wk $*" >> "${join(dir, 'calls')}"\n`);
    chmodSync(join(bin, 'hostname'), 0o755);
    chmodSync(join(bin, 'wk'), 0o755);
    const result = spawnSync(BASH, [START_SH], {
      env: { PATH: `${bin}:/usr/bin:/bin`, HOME: dir },
      encoding: 'utf8',
    });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, '');
    assert.equal(present(join(dir, 'calls')), false, 'wk never ran');
  });

  test('environment.json installs with setup.sh and boots with start.sh', () => {
    const environment = readJson(
      join(root, '.cursor/environment.json'),
      hasFields<{ install?: string; start?: string }>({
        install: optional(isString),
        start: optional(isString),
      }),
      '.cursor/environment.json'
    );
    assert.equal(environment.install, 'bash .cursor/setup.sh');
    assert.equal(environment.start, 'bash .cursor/start.sh');
    for (const retired of ['.cursor/install.sh', '.cursor/lib.sh']) {
      assert.equal(existsSync(join(root, retired)), false, `${retired} is retired`);
    }
  });
});
