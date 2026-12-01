/** Smoke tests for the marketplace release tarball produced by `pnpm pack`. */

import assert from 'node:assert/strict';
import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import {
  accessSync,
  constants,
  cpSync,
  globSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { describe, test, type TestContext } from 'node:test';

import { parseManifest } from './validate-marketplace.ts';
import {
  hasFields,
  isArrayOf,
  isRecordOf,
  isString,
  optional,
  parseJson,
  readJson,
} from './test-json.ts';

const REPO_ROOT = join(import.meta.dirname, '..');
const SKILLS = join(REPO_ROOT, 'skills');
const EVALS_NEGATIONS = ['!**/evals', '!**/evals/**'] as const;

interface PackageJson {
  name: string;
  version: string;
  files: string[];
  scripts?: Record<string, string>;
}

const isPackageJson = hasFields<PackageJson>({
  name: isString,
  version: isString,
  files: isArrayOf(isString),
  scripts: optional(isRecordOf(isString)),
});

function readPackageJson(): PackageJson {
  return readJson(join(REPO_ROOT, 'package.json'), isPackageJson, 'package.json');
}

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

function marketplaceSkillNames(): Set<string> {
  const [parsed, errors] = parseManifest(readFileSync(join(REPO_ROOT, 'marketplace.yaml'), 'utf8'));
  assert.deepEqual(errors, []);
  return new Set(
    Object.values(parsed.plugins).flatMap((plugin) =>
      plugin.skills.map((entry) => entry.replace(/^skills\//, ''))
    )
  );
}

/** Tarball members that must not ship: skill tests and any evals path. */
function leakedMembers(members: Iterable<string>): string[] {
  const leaked: string[] = [];
  for (const member of members) {
    const parts = member.split('/');
    if (
      (parts.length > 3 && parts[1] === 'skills' && parts[3] === 'tests') ||
      parts.some((part) => part.toLowerCase() === 'evals')
    ) {
      leaked.push(member);
    }
  }
  return leaked.sort();
}

function which(command: string, path = process.env['PATH'] ?? ''): string | null {
  for (const dir of path.split(delimiter)) {
    if (!dir) continue;
    const candidate = join(dir, command);
    try {
      accessSync(candidate, constants.X_OK);
      if (isFile(candidate)) return candidate;
    } catch {
      // not executable here; keep looking
    }
  }
  return null;
}

/** `ok` when pnpm is on PATH; otherwise `fail` under `REQUIRE_PNPM=1`, else `skip`. */
function pnpmGate(
  pnpm: string | null = which('pnpm'),
  env: NodeJS.ProcessEnv = process.env
): 'ok' | 'fail' | 'skip' {
  if (pnpm !== null) return 'ok';
  return env['REQUIRE_PNPM'] === '1' ? 'fail' : 'skip';
}

// pnpm reads its config and lockfile even to pack; npm always ships README and LICENSE.
const PACK_INPUTS = [
  'package.json',
  'pnpm-workspace.yaml',
  'pnpm-lock.yaml',
  '.pnpmfile.mjs',
  'README.md',
  'LICENSE',
] as const;

/**
 * A copy of what `pnpm pack` reads, in `dest`, so a test can change files without touching the
 * working tree that other test files read at the same time.
 */
function copyPackInputs(dest: string): string {
  const root = join(dest, 'repo');
  for (const entry of [
    ...PACK_INPUTS,
    ...readPackageJson().files.filter((f) => !f.startsWith('!')),
  ]) {
    cpSync(join(REPO_ROOT, entry), join(root, entry), { recursive: true });
  }
  symlinkSync(join(REPO_ROOT, 'node_modules'), join(root, 'node_modules'), 'dir');
  return root;
}

function pack(destination: string, cwd: string = REPO_ROOT): SpawnSyncReturns<string> {
  return spawnSync('pnpm', ['pack', '--pack-destination', destination], {
    cwd,
    encoding: 'utf8',
  });
}

function tarballMembers(tarball: string): Set<string> {
  const listing = spawnSync('tar', ['tzf', tarball], { encoding: 'utf8' });
  assert.equal(listing.status, 0, listing.stderr);
  return new Set(listing.stdout.split('\n').filter(Boolean));
}

function withTmp<T>(body: (tmp: string) => T): T {
  const tmp = mkdtempSync(join(tmpdir(), 'pack-tarball-'));
  try {
    return body(tmp);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

describe('package files', () => {
  test('skill exclusions match ci only markers', () => {
    const { files } = readPackageJson();
    const excluded = new Set(
      files
        .filter((entry) => entry.startsWith('!skills/') && !/[/*]/.test(entry.slice(8)))
        .map((entry) => entry.slice('!skills/'.length))
    );
    const marked = new Set(
      readdirSync(SKILLS).filter(
        (name) =>
          isFile(join(SKILLS, name, 'SKILL.md')) &&
          isFile(join(SKILLS, name, '.no-process-reference'))
      )
    );
    assert.deepEqual(excluded, marked);
  });

  test('files exclude tests and evals', () => {
    const { files } = readPackageJson();
    for (const entry of ['!skills/*/tests', ...EVALS_NEGATIONS]) {
      assert.ok(files.includes(entry), entry);
    }
    assert.ok(!files.some((entry) => /pycache|\.pyc/.test(entry)), 'no Python bytecode rules');
    assert.ok(!files.includes('templates'));
  });

  // Convention guard: npm-packlist applies `files` in order; pnpm 12.9 is order-independent today.
  // With the negations before `skills`, npm ships every evals path, and a positive entry after
  // them would re-include one, so the negations must come after `skills` and end the list.
  test('evals negations follow skills entry', () => {
    const { files } = readPackageJson();
    for (const entry of EVALS_NEGATIONS) {
      assert.ok(files.includes(entry), entry);
      assert.ok(files.indexOf(entry) > files.indexOf('skills'), entry);
    }
    assert.ok(
      files.slice(files.indexOf('!**/evals')).every((entry) => entry.startsWith('!')),
      'no positive `files` entry may follow the evals negations'
    );
  });

  test('leaked members scans every path case insensitively', () => {
    const members = new Set([
      'package/marketplace.yaml',
      'package/skills/a/SKILL.md',
      'package/skills/a/references/evals.md',
      'package/skills/a/evals/evals.json',
      'package/skills/b/references/Evals/case.md',
      'package/skills/c/tests/c.test.ts',
      'package/assets/EVALS/top.json',
    ]);
    assert.deepEqual(leakedMembers(members), [
      'package/assets/EVALS/top.json',
      'package/skills/a/evals/evals.json',
      'package/skills/b/references/Evals/case.md',
      'package/skills/c/tests/c.test.ts',
    ]);
  });
});

describe('pnpm gate', () => {
  test('pnpm on path runs the pack tests', () => {
    assert.equal(pnpmGate('/bin/pnpm', {}), 'ok');
    assert.equal(pnpmGate('/bin/pnpm', { REQUIRE_PNPM: '1' }), 'ok');
  });

  test('missing pnpm skips by default', () => {
    assert.equal(pnpmGate(null, {}), 'skip');
    assert.equal(pnpmGate(null, { REQUIRE_PNPM: '0' }), 'skip');
  });

  test('missing pnpm fails when required', () => {
    assert.equal(pnpmGate(null, { REQUIRE_PNPM: '1' }), 'fail');
  });

  test('test node script requires pnpm', () => {
    const scripts = readPackageJson().scripts ?? {};
    assert.ok(scripts['test:node']?.startsWith('REQUIRE_PNPM=1 '), String(scripts['test:node']));
  });
});

describe('pack tarball', () => {
  /** The package version when the pack tests should run; `null` after skipping. */
  function setUp(t: TestContext): string | null {
    const gate = pnpmGate();
    if (gate === 'fail') {
      assert.fail('pnpm is not on PATH and REQUIRE_PNPM=1; the pack tests must not be skipped');
    }
    if (gate === 'skip') {
      t.skip('pnpm is not on PATH');
      return null;
    }
    return readPackageJson().version;
  }

  test('pack produces expected marketplace contents', (t) => {
    const version = setUp(t);
    if (version === null) return;
    withTmp((tmp) => {
      const tarball = join(tmp, `workiva-tpm-skills-${version}.tgz`);
      const proc = pack(tmp);
      assert.equal(proc.status, 0, proc.stderr || proc.stdout);
      assert.ok(isFile(tarball), `expected workiva-tpm-skills-${version}.tgz in ${tmp}`);
      checkTarball(tarball, version);
    });
  });

  test('pack excludes planted evals', (t) => {
    const version = setUp(t);
    if (version === null) return;
    const skill = [...marketplaceSkillNames()].sort()[0];
    assert.ok(skill !== undefined, 'marketplace.yaml lists no skills');
    const members = withTmp((tmp) => {
      const root = copyPackInputs(tmp);
      for (const planted of [
        join(root, 'skills', skill, 'evals'),
        join(root, 'skills', skill, 'references', 'evals'),
      ]) {
        mkdirSync(join(planted, 'files'), { recursive: true });
        writeFileSync(join(planted, 'evals.json'), '{}\n');
        writeFileSync(join(planted, 'files', 'input.md'), 'x\n');
      }
      const proc = pack(tmp, root);
      assert.equal(proc.status, 0, proc.stderr || proc.stdout);
      return tarballMembers(join(tmp, `workiva-tpm-skills-${version}.tgz`));
    });
    assert.ok(members.has(`package/skills/${skill}/SKILL.md`));
    assert.deepEqual(leakedMembers(members), [], 'planted evals must not ship');
  });

  function checkTarball(tarball: string, version: string): void {
    const members = tarballMembers(tarball);

    assert.ok(members.has('package/marketplace.yaml'));
    assert.ok(members.has('package/assets/logo.png'));
    assert.ok(members.has('package/skills/tpm-status-report/SKILL.md'));
    const packedSkills = new Set(
      [...members]
        .filter((member) => member.startsWith('package/skills/') && member.split('/').length >= 4)
        .map((member) => member.split('/')[2])
    );
    assert.deepEqual(packedSkills, marketplaceSkillNames());
    assert.deepEqual(leakedMembers(members), [], 'tests, evals, and bytecode must not ship');
    assert.ok(![...members].some((member) => member.startsWith('package/templates/')));
    const moduleMarkers = globSync('skills/*/scripts/package.json', { cwd: REPO_ROOT });
    assert.ok(moduleMarkers.length > 0);
    for (const marker of moduleMarkers) {
      assert.ok(members.has(`package/${marker}`), `${marker} keeps the .ts scripts ESM; it ships`);
    }
    assert.deepEqual(
      [...members].filter((member) => /^package\/skills\/[^/]+\/package\.json$/.test(member)),
      [],
      'a skill-root package.json is a repo-only CommonJS marker'
    );
    assert.deepEqual(
      [...members].filter((member) => member.endsWith('/tsconfig.json')),
      [],
      'skills/*/scripts/tsconfig.json only tells tsc and type-integrity validate about the scripts'
    );

    const packedManifest = spawnSync('tar', ['xOf', tarball, 'package/package.json'], {
      encoding: 'utf8',
    });
    assert.equal(packedManifest.status, 0, packedManifest.stderr);
    const packedPackage = parseJson(packedManifest.stdout, isPackageJson, 'packed package.json');
    assert.equal(packedPackage.name, '@workiva/tpm-skills');
    assert.equal(packedPackage.version, version);
    assert.ok(
      !Object.hasOwn(packedPackage.scripts ?? {}, 'prepare'),
      'pnpm pack should strip the prepare lifecycle script from the packed manifest'
    );
  }
});
