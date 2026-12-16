import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';

import {
  DEPS,
  EXIT_OK,
  EXIT_SETUP,
  INTEGRITY,
  NPM_TIMEOUT_SECONDS,
  NpmSpawnError,
  NpmTimeout,
  REQUIRED_FILES,
  SetupError,
  depsArgv,
  displayCommand,
  installDeps,
  main,
  missingFiles,
  pinsSummary,
  redactUrls,
  resolveNpm,
  type NpmHost,
  type NpmResult,
  type NpmRunOptions,
  type NpmRunner,
} from '../scripts/setup.ts';

const PINS_PATTERN = /@workiva\/initiative-cli@\d+\.\d+\.\d+/;

const TOKEN_URL = 'https://user:s3cr3t-token@host.example/api/npm/npm/';
const OTHER_INTEGRITY = `sha512-${'A'.repeat(86)}==`;

function writePackage(modules: string, name: string, version: string): void {
  mkdirSync(path.join(modules, name), { recursive: true });
  writeFileSync(path.join(modules, name, 'package.json'), JSON.stringify({ name, version }));
}

function writeHiddenLock(modules: string, integrity: Record<string, string> = INTEGRITY): void {
  const packages: Record<string, unknown> = {};
  for (const [name, digest] of Object.entries(integrity)) {
    packages[`node_modules/${name}`] = { version: DEPS[name], integrity: digest };
  }
  mkdirSync(modules, { recursive: true });
  writeFileSync(path.join(modules, '.package-lock.json'), JSON.stringify({ packages }));
}

function writeRequiredFiles(modules: string): void {
  for (const [name, rel] of REQUIRED_FILES) {
    const target = path.join(modules, name, rel);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, 'x');
  }
}

function writeCompleteTree(
  modules: string,
  {
    versions = DEPS,
    integrity = INTEGRITY,
  }: { versions?: Record<string, string>; integrity?: Record<string, string> } = {}
): void {
  for (const [name, pin] of Object.entries(versions)) writePackage(modules, name, pin);
  writeRequiredFiles(modules);
  writeHiddenLock(modules, integrity);
}

interface FakeNpmOptions {
  status?: number;
  stderr?: string;
  versions?: Record<string, string>;
  integrity?: Record<string, string>;
  before?: (modules: string) => void;
}

class FakeNpm {
  readonly calls: { argv: string[]; options: NpmRunOptions }[] = [];

  readonly options: FakeNpmOptions;

  constructor(options: FakeNpmOptions = {}) {
    this.options = options;
  }

  readonly run: NpmRunner = (argv, options): NpmResult => {
    this.calls.push({ argv: [...argv], options });
    const status = this.options.status ?? 0;
    if (status === 0) {
      const modules = path.join(options.cwd, 'node_modules');
      writeCompleteTree(modules, {
        versions: this.options.versions,
        integrity: this.options.integrity,
      });
      this.options.before?.(modules);
    }
    return { status, stdout: '', stderr: this.options.stderr ?? '' };
  };
}

function thrown(fn: () => unknown): SetupError {
  try {
    fn();
  } catch (error) {
    assert.ok(error instanceof SetupError, `expected SetupError, got ${String(error)}`);
    return error;
  }
  return assert.fail('expected SetupError to be thrown');
}

const firstName = Object.keys(DEPS)[0] ?? '';

describe('setup', () => {
  let tmp: string;
  let dest: string;
  beforeEach(() => {
    tmp = realpathSync(mkdtempSync(path.join(tmpdir(), 'hv-setup-')));
    dest = path.join(tmp, 'deps');
  });
  afterEach(() => rmSync(tmp, { recursive: true, force: true }));

  test('pins are exact versions', () => {
    assert.ok(Object.keys(DEPS).length > 0);
    assert.match(pinsSummary(), new RegExp(`^${PINS_PATTERN.source}$`));
    for (const [name, pin] of Object.entries(DEPS)) assert.match(pin, /^\d+\.\d+\.\d+$/, name);
  });

  test('every pin has a sha512 integrity', () => {
    assert.deepEqual(Object.keys(INTEGRITY).sort(), Object.keys(DEPS).sort());
    for (const [name, digest] of Object.entries(INTEGRITY)) {
      assert.match(digest, /^sha512-[A-Za-z0-9+/]{86}==$/, name);
    }
  });

  test('install writes a private package.json and returns node_modules', () => {
    const npm = new FakeNpm();
    const modules = installDeps(dest, { npm: ['/x/npm'], runner: npm.run });
    assert.equal(modules, path.join(dest, 'node_modules'));
    assert.deepEqual(JSON.parse(readFileSync(path.join(dest, 'package.json'), 'utf8')), {
      private: true,
      dependencies: DEPS,
    });
    const call = npm.calls[0];
    assert.deepEqual(call?.argv.slice(0, 4), ['/x/npm', 'ci', '--prefix', dest]);
    assert.ok(call?.argv.includes('--ignore-scripts'));
    assert.ok(call?.argv.includes('--prefer-offline'));
    assert.ok(!call?.argv.includes('--no-package-lock'));
    assert.ok(!call?.argv.includes('--registry'));
    assert.equal(call?.options.cwd, dest);
    assert.equal(call?.options.timeoutMs, NPM_TIMEOUT_SECONDS * 1000);
  });

  test('the lockfile pins every package to its sha512', () => {
    installDeps(dest, { npm: ['npm'], runner: new FakeNpm().run });
    const lock = JSON.parse(readFileSync(path.join(dest, 'package-lock.json'), 'utf8')) as {
      lockfileVersion: number;
      packages: Record<string, Record<string, unknown>>;
    };
    assert.equal(lock.lockfileVersion, 3);
    assert.deepEqual(lock.packages[''], { dependencies: DEPS });
    for (const [name, pin] of Object.entries(DEPS)) {
      const entry = lock.packages[`node_modules/${name}`];
      assert.deepEqual(entry, { version: pin, integrity: INTEGRITY[name] });
      assert.ok(!('resolved' in (entry ?? {})));
    }
  });

  test('a scoped package follows the registry override', () => {
    const argv = depsArgv({ npm: ['npm'], dest, registry: 'https://mirror.example' });
    assert.ok(argv.includes('--registry'));
    assert.ok(argv.includes('--@workiva:registry=https://mirror.example'));
    assert.equal(argv.filter((arg) => arg === '--registry').length, 1);
    assert.ok(!depsArgv({ npm: ['npm'], dest }).some((arg) => arg.startsWith('--@')));
  });

  test('the npm command prefix leads the argv', () => {
    assert.deepEqual(depsArgv({ npm: ['/n/node', '/n/npm-cli.js'], dest }).slice(0, 3), [
      '/n/node',
      '/n/npm-cli.js',
      'ci',
    ]);
  });

  test('npm gets the real path when the folder is behind a symlink', () => {
    const real = path.join(tmp, 'real');
    mkdirSync(real);
    const link = path.join(tmp, 'link');
    symlinkSync(real, link, 'dir');
    const npm = new FakeNpm();
    const modules = installDeps(path.join(link, 'deps'), { npm: ['npm'], runner: npm.run });
    const argv = npm.calls[0]?.argv ?? [];
    assert.equal(argv[argv.indexOf('--prefix') + 1], path.join(real, 'deps'));
    assert.equal(npm.calls[0]?.options.cwd, path.join(real, 'deps'));
    assert.equal(modules, path.join(real, 'deps', 'node_modules'));
  });

  test('the registry reaches npm', () => {
    const npm = new FakeNpm();
    installDeps(dest, { npm: ['npm'], registry: 'https://mirror.example', runner: npm.run });
    const argv = npm.calls[0]?.argv ?? [];
    assert.equal(argv[argv.indexOf('--registry') + 1], 'https://mirror.example');
  });

  test('a folder with every pin is reused without npm', () => {
    writeCompleteTree(path.join(dest, 'node_modules'));
    const npm = new FakeNpm();
    installDeps(dest, { npm: ['npm'], runner: npm.run });
    assert.deepEqual(npm.calls, []);
  });

  test('required files belong to pinned packages', () => {
    for (const [name] of REQUIRED_FILES) assert.ok(name in DEPS, name);
  });

  test('a partial tree with matching versions is reinstalled', () => {
    const modules = path.join(dest, 'node_modules');
    for (const [name, pin] of Object.entries(DEPS)) writePackage(modules, name, pin);
    assert.deepEqual(
      missingFiles(modules),
      REQUIRED_FILES.map(([name, rel]) => `${name}/${rel}`)
    );
    const npm = new FakeNpm();
    installDeps(dest, { npm: ['npm'], runner: npm.run });
    assert.equal(npm.calls.length, 1);
    assert.deepEqual(missingFiles(modules), []);
  });

  test('each missing required file forces a reinstall', () => {
    for (const [name, rel] of REQUIRED_FILES) {
      const modules = path.join(dest, 'node_modules');
      writeCompleteTree(modules);
      unlinkSync(path.join(modules, name, rel));
      const npm = new FakeNpm();
      installDeps(dest, { npm: ['npm'], runner: npm.run });
      assert.equal(npm.calls.length, 1, `${name}/${rel}`);
      assert.ok(existsSync(path.join(modules, name, rel)), `${name}/${rel}`);
    }
  });

  test('an install that leaves a required file missing raises', () => {
    const npm = new FakeNpm({
      before: (modules) =>
        unlinkSync(path.join(modules, '@workiva', 'initiative-cli', 'bundle', 'initiative.mjs')),
    });
    const error = thrown(() => installDeps(dest, { npm: ['npm'], runner: npm.run }));
    assert.ok(error.message.includes('@workiva/initiative-cli/bundle/initiative.mjs'));
  });

  test("a tree without npm's integrity record is reinstalled", () => {
    const modules = path.join(dest, 'node_modules');
    writeCompleteTree(modules);
    unlinkSync(path.join(modules, '.package-lock.json'));
    const npm = new FakeNpm();
    installDeps(dest, { npm: ['npm'], runner: npm.run });
    assert.equal(npm.calls.length, 1);
  });

  test('a tree with another integrity is reinstalled', () => {
    writeCompleteTree(path.join(dest, 'node_modules'), {
      integrity: { ...INTEGRITY, [firstName]: OTHER_INTEGRITY },
    });
    const npm = new FakeNpm();
    installDeps(dest, { npm: ['npm'], runner: npm.run });
    assert.equal(npm.calls.length, 1);
  });

  test('an install that records another integrity raises', () => {
    const npm = new FakeNpm({ integrity: { ...INTEGRITY, [firstName]: OTHER_INTEGRITY } });
    const error = thrown(() => installDeps(dest, { npm: ['npm'], runner: npm.run }));
    assert.ok(error.message.includes(`${firstName} integrity`));
  });

  test('a stale version is reinstalled', () => {
    writePackage(path.join(dest, 'node_modules'), firstName, '0.0.1');
    const npm = new FakeNpm();
    installDeps(dest, { npm: ['npm'], runner: npm.run });
    assert.equal(npm.calls.length, 1);
  });

  test('npm failure raises with the stderr tail', () => {
    const npm = new FakeNpm({
      status: 1,
      stderr: 'npm error code E401\nnpm error Incorrect password',
    });
    const error = thrown(() => installDeps(dest, { npm: ['npm'], runner: npm.run }));
    assert.ok(error.message.includes('exited 1'));
    assert.ok(error.message.includes('E401'));
  });

  test('a wrong version after install raises', () => {
    const npm = new FakeNpm({ versions: { ...DEPS, [firstName]: '0.0.1' } });
    const error = thrown(() => installDeps(dest, { npm: ['npm'], runner: npm.run }));
    assert.ok(error.message.includes(`${firstName}@${DEPS[firstName]}`));
  });

  test('an npm timeout is a setup error', () => {
    const runner: NpmRunner = () => {
      throw new NpmTimeout('timed out');
    };
    const error = thrown(() => installDeps(dest, { npm: ['npm'], runner, timeoutSeconds: 7 }));
    assert.ok(error.message.includes('timed out after 7s'));
    assert.ok(error.message.includes('npm ci'));
  });

  test('the timeout reaches the npm subprocess', () => {
    const npm = new FakeNpm();
    installDeps(dest, { npm: ['npm'], runner: npm.run, timeoutSeconds: 42 });
    assert.equal(npm.calls[0]?.options.timeoutMs, 42_000);
  });

  test('a different package.json is never overwritten', () => {
    mkdirSync(dest, { recursive: true });
    const mine = '{"name": "my-app", "dependencies": {"left-pad": "^1.0.0"}}\n';
    for (const text of [
      mine,
      'not json',
      '[]',
      '{"private": true, "dependencies": {"x": "^1.0.0"}}',
    ]) {
      writeFileSync(path.join(dest, 'package.json'), text);
      const npm = new FakeNpm();
      const error = thrown(() => installDeps(dest, { npm: ['npm'], runner: npm.run }));
      assert.ok(error.message.includes('refusing to overwrite'), text);
      assert.equal(readFileSync(path.join(dest, 'package.json'), 'utf8'), text);
      assert.deepEqual(npm.calls, []);
      assert.equal(existsSync(path.join(dest, 'package-lock.json')), false);
    }
  });

  test('a package.json from an older run is replaced', () => {
    mkdirSync(dest, { recursive: true });
    writeFileSync(
      path.join(dest, 'package.json'),
      JSON.stringify({
        private: true,
        dependencies: { '@workiva/initiative-cli': '3.0.0', 'old-pkg': '1.2.3' },
      })
    );
    installDeps(dest, { npm: ['npm'], runner: new FakeNpm().run });
    assert.deepEqual(JSON.parse(readFileSync(path.join(dest, 'package.json'), 'utf8')), {
      private: true,
      dependencies: DEPS,
    });
  });

  test('main refuses a folder holding a different package.json', () => {
    mkdirSync(dest, { recursive: true });
    writeFileSync(path.join(dest, 'package.json'), '{"name": "mine"}\n');
    const err: string[] = [];
    const code = main(['--deps', dest, '--npm', '/x/npm'], { err: (line) => err.push(line) });
    assert.equal(code, EXIT_SETUP);
    assert.ok(err.join('\n').includes('refusing to overwrite'));
    assert.equal(readFileSync(path.join(dest, 'package.json'), 'utf8'), '{"name": "mine"}\n');
  });

  test('main reports a timeout with exit 2', () => {
    const err: string[] = [];
    const code = main(['--deps', dest, '--npm', '/x/npm'], {
      runner: () => {
        throw new NpmTimeout('timed out');
      },
      err: (line) => err.push(line),
    });
    assert.equal(code, EXIT_SETUP);
    assert.ok(err.join('\n').includes('timed out'));
  });

  test('main installs and names every pin', () => {
    const out: string[] = [];
    const npm = new FakeNpm();
    const code = main(['--deps', dest, '--npm', '/x/npm'], {
      runner: npm.run,
      out: (line) => out.push(line),
    });
    assert.equal(code, EXIT_OK);
    assert.equal(npm.calls.length, 1);
    assert.match(out.join('\n'), new RegExp(`^setup\\.ts: ${PINS_PATTERN.source} in `, 'm'));
  });

  test('main rejects missing and unknown arguments with exit 2', () => {
    for (const argv of [[], ['--deps'], ['--deps', dest, '--bogus']]) {
      const err: string[] = [];
      assert.equal(main(argv, { err: (line) => err.push(line) }), EXIT_SETUP, argv.join(' '));
      assert.ok(err.join('\n').includes('usage: setup.ts'), argv.join(' '));
    }
  });

  test('npm that cannot start raises', () => {
    const runner: NpmRunner = () => {
      throw new NpmSpawnError('spawn /missing/npm ENOENT');
    };
    const error = thrown(() => installDeps(dest, { npm: ['/missing/npm'], runner }));
    assert.ok(error.message.includes('could not start npm'));
  });

  test('redactUrls masks the userinfo of every url', () => {
    assert.equal(
      redactUrls('--registry https://user:tok@host.example/api/npm/'),
      '--registry https://***@host.example/api/npm/'
    );
    assert.equal(
      redactUrls('a http://t@x.example/ b https://u:p@y.example/z'),
      'a http://***@x.example/ b https://***@y.example/z'
    );
    assert.equal(redactUrls('https://user:p@ss@host.example/'), 'https://***@host.example/');
    assert.equal(redactUrls('https://mirror.example/a@b'), 'https://mirror.example/a@b');
  });

  test('displayCommand quotes like a shell and masks the token', () => {
    assert.equal(displayCommand(['npm', 'ci', '', 'a b', "it's"]), `npm ci '' 'a b' 'it'"'"'s'`);
    assert.equal(
      displayCommand(['npm', '--registry', TOKEN_URL]),
      "npm --registry 'https://***@host.example/api/npm/npm/'"
    );
  });

  test('a token in the registry url is masked in every message but not in argv', () => {
    const npm = new FakeNpm({ status: 1, stderr: `npm error fetch ${TOKEN_URL}initiative-cli` });
    const error = thrown(() =>
      installDeps(dest, { npm: ['npm'], registry: TOKEN_URL, runner: npm.run })
    );
    assert.ok(!error.message.includes('s3cr3t-token'));
    assert.ok(error.message.includes("--registry 'https://***@host.example/api/npm/npm/'"));
    assert.ok(error.message.includes('--@workiva:registry=https://***@host.example/api/npm/npm/'));
    const argv = npm.calls[0]?.argv ?? [];
    assert.equal(argv[argv.indexOf('--registry') + 1], TOKEN_URL);
    assert.ok(argv.includes(`--@workiva:registry=${TOKEN_URL}`));
  });

  test('a token in the registry url is masked when npm cannot start or times out', () => {
    for (const error of [new NpmSpawnError('boom'), new NpmTimeout('timed out')]) {
      const runner: NpmRunner = () => {
        throw error;
      };
      const raised = thrown(() => installDeps(dest, { npm: ['npm'], registry: TOKEN_URL, runner }));
      assert.ok(!raised.message.includes('s3cr3t-token'), error.name);
      assert.ok(raised.message.includes('https://***@host.example'), error.name);
    }
  });

  test('dry run masks the token in the printed command', () => {
    const out: string[] = [];
    const code = main(
      ['--deps', dest, '--npm', '/x/npm', '--dry-run', '--npm-registry', TOKEN_URL],
      {
        out: (line) => out.push(line),
      }
    );
    assert.equal(code, EXIT_OK);
    const text = out.join('\n');
    assert.ok(!text.includes('s3cr3t-token'));
    assert.ok(text.includes("--registry 'https://***@host.example/api/npm/npm/'"));
  });

  test('dry run prints the command and installs nothing', () => {
    const out: string[] = [];
    const code = main(['--deps', dest, '--npm', '/x/npm', '--dry-run'], {
      out: (line) => out.push(line),
    });
    assert.equal(code, EXIT_OK);
    assert.ok(out.join('\n').includes('/x/npm ci --prefix'));
    assert.equal(existsSync(dest), false);
  });
});

describe('resolveNpm', () => {
  function host(files: readonly string[], overrides: Partial<NpmHost> = {}): NpmHost {
    const present = new Set(files.map((file) => file.toLowerCase()));
    return {
      platform: 'linux',
      which: () => null,
      isFile: (file) => present.has(file.toLowerCase()),
      ...overrides,
    };
  }

  test('prefers the npm beside node, then PATH', () => {
    assert.deepEqual(
      resolveNpm('/n/bin/node', host(['/n/bin/npm'], { which: () => '/usr/bin/npm' })),
      {
        npm: '/n/bin/npm',
        npmCommand: ['/n/bin/npm'],
      }
    );
    assert.deepEqual(resolveNpm('/n/bin/node', host([], { which: () => '/usr/bin/npm' })), {
      npm: '/usr/bin/npm',
      npmCommand: ['/usr/bin/npm'],
    });
    assert.ok('missing' in resolveNpm('/n/bin/node', host([])));
  });

  test('on Windows npm.cmd runs as npm-cli.js with the same node', () => {
    const dir = 'C:\\Program Files\\nodejs';
    const cmd = `${dir}\\npm.cmd`;
    const cli = `${dir}\\node_modules\\npm\\bin\\npm-cli.js`;
    const windows = { platform: 'win32' } as const;
    assert.deepEqual(resolveNpm(`${dir}\\node.exe`, host([cmd, cli], windows)), {
      npm: cmd,
      npmCommand: [`${dir}\\node.exe`, cli],
    });
    const missing = resolveNpm(`${dir}\\node.exe`, host([cmd], windows));
    assert.ok('missing' in missing && missing.missing.includes('npm-cli.js'));
  });

  test('on Windows an npm exe on PATH is spawned directly', () => {
    const shim = 'C:\\tools\\npm.exe';
    const found = resolveNpm(
      'C:\\node\\node.exe',
      host([shim], { platform: 'win32', which: () => shim })
    );
    assert.deepEqual(found, { npm: shim, npmCommand: [shim] });
  });
});
