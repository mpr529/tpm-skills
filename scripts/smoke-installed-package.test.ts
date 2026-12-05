import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test, type TestContext } from 'node:test';

import {
  DEFAULT_SCRIPT,
  DEFAULT_USAGE,
  NODE_MODULES_ERROR,
  main,
  smokeInstalledPackage,
} from './smoke-installed-package.ts';

const REPO_ROOT = join(import.meta.dirname, '..');
const SCRIPT_USAGE = 'Usage: node scripts/demo.ts';

function tmpDir(t: TestContext, prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** Packs a one-script package whose script prints a usage line and exits 1, like the skills. */
function packFixture(t: TestContext, scriptName: string): { tarball: string; script: string } {
  const root = tmpDir(t, 'smoke-fixture-');
  const pkg = join(root, 'pkg');
  const scripts = join(pkg, 'skills', 'demo', 'scripts');
  mkdirSync(scripts, { recursive: true });
  writeFileSync(join(pkg, 'package.json'), '{"name":"@scope/demo","version":"1.0.0"}\n');
  writeFileSync(join(scripts, 'package.json'), '{"type":"module"}\n');
  const body =
    scriptName.endsWith('.ts') || scriptName.endsWith('.js')
      ? `process.stderr.write('demo: --data is required. ${SCRIPT_USAGE}\\n');\nprocess.exit(1);\n`
      : '';
  writeFileSync(join(scripts, scriptName), body);
  const dest = join(root, 'out');
  mkdirSync(dest);
  const packed = spawnSync('npm', ['pack', '--ignore-scripts', '--pack-destination', dest], {
    cwd: pkg,
    encoding: 'utf8',
  });
  assert.equal(packed.status, 0, packed.stderr);
  const [file] = readdirSync(dest);
  assert.ok(file, 'npm pack wrote a tarball');
  return { tarball: join(dest, file), script: `skills/demo/scripts/${scriptName}` };
}

describe('smokeInstalledPackage', () => {
  test('passes when the script fails in place and runs from a copy', (t) => {
    const { tarball, script } = packFixture(t, 'demo.ts');
    assert.deepEqual(
      smokeInstalledPackage({ tarball, packageName: '@scope/demo', script, usage: SCRIPT_USAGE }),
      []
    );
  });

  test('reports an in-place run that does not fail with the node_modules error', (t) => {
    const { tarball, script } = packFixture(t, 'demo.js');
    const errors = smokeInstalledPackage({
      tarball,
      packageName: '@scope/demo',
      script,
      usage: SCRIPT_USAGE,
    });
    assert.equal(errors.length, 1);
    assert.match(errors[0] ?? '', new RegExp(`did not fail with ${NODE_MODULES_ERROR}`));
  });

  test('reports a copy that does not print the usage line', (t) => {
    const { tarball, script } = packFixture(t, 'demo.ts');
    const errors = smokeInstalledPackage({
      tarball,
      packageName: '@scope/demo',
      script,
      usage: 'Usage: something else',
    });
    assert.equal(errors.length, 1);
    assert.match(errors[0] ?? '', /from a copy outside node_modules did not print/);
    assert.match(errors[0] ?? '', /Exit 1: demo: --data is required/);
  });

  test('reports a tarball npm cannot install', (t) => {
    const missing = join(tmpDir(t, 'smoke-missing-'), 'missing.tgz');
    const errors = smokeInstalledPackage({
      tarball: missing,
      packageName: '@scope/demo',
      script: 'skills/demo/scripts/demo.ts',
      usage: SCRIPT_USAGE,
    });
    assert.equal(errors.length, 1);
    assert.match(errors[0] ?? '', /^npm install .*missing\.tgz failed: /);
  });
});

describe('main', () => {
  test('exits 2 with a usage line unless it gets one tarball', () => {
    const stderr: string[] = [];
    const original = console.error;
    console.error = (message: string) => stderr.push(message);
    try {
      assert.equal(main([]), 2);
      assert.equal(main(['a.tgz', 'b.tgz']), 2);
    } finally {
      console.error = original;
    }
    assert.equal(stderr.length, 2);
    assert.match(stderr[0] ?? '', /^usage: node scripts\/smoke-installed-package\.ts/);
  });

  test('exits 1 and names each error when the tarball does not install', () => {
    const run = spawnSync(
      process.execPath,
      [join(REPO_ROOT, 'scripts/smoke-installed-package.ts'), '/nonexistent/workiva.tgz'],
      { encoding: 'utf8' }
    );
    assert.equal(run.status, 1);
    assert.match(run.stderr, /^ERROR: npm install \/nonexistent\/workiva\.tgz failed: /);
  });

  test('exits 0 for a tarball whose default script runs from a copy', (t) => {
    const root = tmpDir(t, 'smoke-main-');
    const pkgRoot = join(root, 'pkg');
    const scripts = join(pkgRoot, ...DEFAULT_SCRIPT.split('/').slice(0, -1));
    mkdirSync(scripts, { recursive: true });
    writeFileSync(
      join(pkgRoot, 'package.json'),
      '{"name":"@workiva/tpm-skills","version":"1.0.0"}\n'
    );
    writeFileSync(join(scripts, 'package.json'), '{"type":"module"}\n');
    writeFileSync(
      join(pkgRoot, DEFAULT_SCRIPT),
      `process.stderr.write('x: --data is required. ${DEFAULT_USAGE} --data <f>\\n');\nprocess.exit(1);\n`
    );
    const dest = join(root, 'out');
    mkdirSync(dest);
    const packed = spawnSync('npm', ['pack', '--ignore-scripts', '--pack-destination', dest], {
      cwd: pkgRoot,
      encoding: 'utf8',
    });
    assert.equal(packed.status, 0, packed.stderr);
    const [file] = readdirSync(dest);
    const run = spawnSync(
      process.execPath,
      [join(REPO_ROOT, 'scripts/smoke-installed-package.ts'), join(dest, file ?? '')],
      { encoding: 'utf8' }
    );
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /runs from a copy outside node_modules/);
  });
});
