import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  assertNoDependencies,
  bumpSkillRelease,
  formatRepoFiles,
  hyperframesPin,
  hyperframesSummary,
  npmIntegrity,
  npmView,
  setupDepsIntegrity,
  setupDepsPins,
  setupDepsSummary,
  shippedSkillChanges,
  withSetupIntegrity,
} from './bump-skill-release.mjs';

const SCRIPTS = dirname(fileURLToPath(import.meta.url));

function skillFixture() {
  const root = mkdtempSync(join(tmpdir(), 'bump-skill-'));
  mkdirSync(join(root, 'references'), { recursive: true });
  writeFileSync(
    join(root, 'SKILL.md'),
    `---
name: example
metadata:
  author: TPM Skills Repository <tech-pmo@workiva.com>
  tags: [tpm]
  version: "1.2.3"
  updated: "2026-01-01"
---

# Example
`
  );
  writeFileSync(
    join(root, 'references', 'process-reference.md'),
    `# Example

**Version:** 1.2.3

## Changelog

| Version | Date | Author | Changes |
| --- | --- | --- | --- |
| 1.2.3 | 2026-01-01 | TPM Skills Repository | Initial version |
`
  );
  return root;
}

test('hyperframesPin reads the assemble.py assignment', () => {
  assert.equal(hyperframesPin('HYPERFRAMES_VERSION = "0.8.81"\n'), '0.8.81');
  assert.throws(() => hyperframesPin('no pin\n'), /HYPERFRAMES_VERSION/);
});

test('shippedSkillChanges matches validate_skills shipped-file rules', () => {
  assert.deepEqual(
    shippedSkillChanges([
      'skills/tpm-debate/references/debate_references.md',
      'skills/tpm-critique/SKILL.md',
      'skills/tpm-raid-log/tests/test_x.py',
      'skills/tpm-highlights-video/references/__pycache__/a.pyc',
      'skills/tpm-status-report/evals/evals.json',
      'skills/tpm-program-plan/references/evals/case.md',
      'skills/tpm-consensus/references/evals.md',
      'skills/README.md',
      'package.json',
      '',
    ]),
    ['tpm-consensus', 'tpm-critique', 'tpm-debate']
  );
});

test('bumpSkillRelease patch-bumps frontmatter, version line, and changelog', () => {
  const root = skillFixture();
  const release = bumpSkillRelease(root, 'Bump mermaid to 12.1.0.', { today: '2026-10-06' });
  assert.equal(release?.version, '1.2.4');
  const skill = readFileSync(join(root, 'SKILL.md'), 'utf8');
  const process = readFileSync(join(root, 'references', 'process-reference.md'), 'utf8');
  assert.doesNotMatch(skill, /^(version|updated):/m);
  assert.match(skill, /^ {2}version: "1\.2\.4"$/m);
  assert.match(skill, /^ {2}updated: "2026-10-06"$/m);
  assert.match(process, /^\*\*Version:\*\* 1\.2\.4$/m);
  assert.match(
    process,
    /\| 1\.2\.4 \| 2026-10-06 \| TPM Skills Repository \| Bump mermaid to 12\.1\.0\. \|/
  );
  assert.equal(bumpSkillRelease(root, 'Bump mermaid to 12.1.0.', { today: '2026-10-07' }), null);
  rmSync(root, { recursive: true, force: true });
});

test('bumpSkillRelease minor-bumps and resets the patch number', () => {
  const root = skillFixture();
  const release = bumpSkillRelease(root, 'Adds a CSV export.', {
    today: '2026-10-06',
    level: 'minor',
  });
  assert.equal(release?.version, '1.3.0');
  assert.match(
    readFileSync(join(root, 'references', 'process-reference.md'), 'utf8'),
    /^\*\*Version:\*\* 1\.3\.0$/m
  );
  assert.throws(() => bumpSkillRelease(root, 'Other.', { level: 'major' }), /patch or minor/);
  rmSync(root, { recursive: true, force: true });
});

test('bumpSkillRelease only touches version and updated under metadata', () => {
  const root = skillFixture();
  const nested = `---
name: example
compatibility:
  version: 3.9
  updated: 2020-02-02
metadata:
  author: TPM Skills Repository <tech-pmo@workiva.com>
  version: "1.2.3"
  updated: "2026-01-01"
---

# Example
`;
  writeFileSync(join(root, 'SKILL.md'), nested);
  const release = bumpSkillRelease(root, 'Nested keys.', { today: '2026-10-06' });
  assert.equal(release?.version, '1.2.4');
  assert.equal(
    readFileSync(join(root, 'SKILL.md'), 'utf8'),
    nested
      .replace('version: "1.2.3"', 'version: "1.2.4"')
      .replace('updated: "2026-01-01"', 'updated: "2026-10-06"')
  );
  rmSync(root, { recursive: true, force: true });
});

test('bumpSkillRelease reads and writes metadata keys only at the first indent depth', () => {
  const root = skillFixture();
  const nested = `---
name: example
metadata:
  author: TPM Skills Repository <tech-pmo@workiva.com>
  tool:
    version: "9.9.9"
    updated: "2020-02-02"
  version: "1.2.3"
  updated: "2026-01-01"
---

# Example
`;
  writeFileSync(join(root, 'SKILL.md'), nested);
  const release = bumpSkillRelease(root, 'Nested keys.', { today: '2026-10-06' });
  assert.equal(release?.version, '1.2.4');
  assert.equal(
    readFileSync(join(root, 'SKILL.md'), 'utf8'),
    nested
      .replace('  version: "1.2.3"', '  version: "1.2.4"')
      .replace('  updated: "2026-01-01"', '  updated: "2026-10-06"')
  );
  rmSync(root, { recursive: true, force: true });
});

test('bumpSkillRelease does not take a nested version when the block has none of its own', () => {
  const root = skillFixture();
  writeFileSync(
    join(root, 'SKILL.md'),
    `---
name: example
metadata:
  author: TPM Skills Repository <tech-pmo@workiva.com>
  tool:
    version: "9.9.9"
    updated: "2020-02-02"
---

# Example
`
  );
  assert.throws(() => bumpSkillRelease(root, 'Nested keys.'), /no metadata\.version/);
  rmSync(root, { recursive: true, force: true });
});

test('bumpSkillRelease ignores nested keys when metadata has none', () => {
  const root = skillFixture();
  writeFileSync(
    join(root, 'SKILL.md'),
    `---
name: example
compatibility:
  version: 3.9
metadata:
  author: TPM Skills Repository <tech-pmo@workiva.com>
---

# Example
`
  );
  assert.throws(() => bumpSkillRelease(root, 'Nested keys.'), /no metadata\.version/);
  rmSync(root, { recursive: true, force: true });
});

function bumpCliRepo() {
  const repo = mkdtempSync(join(tmpdir(), 'bump-cli-'));
  mkdirSync(join(repo, 'scripts'));
  for (const file of ['bump-skill.mjs', 'bump-skill-release.mjs']) {
    copyFileSync(join(SCRIPTS, file), join(repo, 'scripts', file));
  }
  mkdirSync(join(repo, 'skills'));
  renameSync(skillFixture(), join(repo, 'skills', 'tpm-example'));
  mkdirSync(join(repo, 'node_modules', '.bin'), { recursive: true });
  writeFileSync(join(repo, 'node_modules', '.bin', 'oxfmt'), '#!/bin/sh\nexit 0\n');
  chmodSync(join(repo, 'node_modules', '.bin', 'oxfmt'), 0o755);
  const run = (...args) =>
    spawnSync('node', [join(repo, 'scripts', 'bump-skill.mjs'), ...args], { encoding: 'utf8' });
  return { repo, run };
}

test('bump:skill CLI bumps the named skill', () => {
  const { repo, run } = bumpCliRepo();
  const result = run(
    '--',
    'tpm-example',
    'minor',
    'Adds',
    'a',
    'dry',
    'run.',
    '--date',
    '2026-10-22'
  );
  assert.equal(result.status, 0, result.stderr);
  const skill = readFileSync(join(repo, 'skills', 'tpm-example', 'SKILL.md'), 'utf8');
  assert.doesNotMatch(skill, /^version:/m);
  assert.match(skill, /^ {2}version: "1\.3\.0"$/m);
  assert.match(skill, /^ {2}updated: "2026-10-22"$/m);
  assert.match(
    readFileSync(join(repo, 'skills', 'tpm-example', 'references', 'process-reference.md'), 'utf8'),
    /\| 1\.3\.0 \| 2026-10-22 \| TPM Skills Repository \| Adds a dry run\. \|/
  );
  rmSync(repo, { recursive: true, force: true });
});

test('bump:skill CLI rejects bad input without writing', () => {
  const { repo, run } = bumpCliRepo();
  for (const args of [
    ['tpm-example', 'major', 'Text.'],
    ['tpm-example', 'patch'],
    ['tpm-missing', 'patch', 'Text.'],
    ['tpm-example', 'patch', 'a | b'],
    ['tpm-example', 'patch', 'Text.', '--date', 'today'],
  ]) {
    const result = run(...args);
    assert.equal(result.status, 1, args.join(' '));
    assert.match(result.stderr, /usage: pnpm run bump:skill/);
  }
  assert.match(
    readFileSync(join(repo, 'skills', 'tpm-example', 'SKILL.md'), 'utf8'),
    /^ {2}version: "1\.2\.3"$/m
  );
  rmSync(repo, { recursive: true, force: true });
});

test('formatRepoFiles runs the installed oxfmt, not pnpm', () => {
  const root = mkdtempSync(join(tmpdir(), 'format-repo-'));
  const bin = join(root, 'node_modules', '.bin');
  mkdirSync(bin, { recursive: true });
  const log = join(root, 'args.txt');
  writeFileSync(join(bin, 'oxfmt'), `#!/bin/sh\necho "$@" > "${log}"\n`);
  chmodSync(join(bin, 'oxfmt'), 0o755);
  formatRepoFiles(root, ['a.md', 'b.md']);
  assert.equal(readFileSync(log, 'utf8').trim(), '--no-error-on-unmatched-pattern a.md b.md');
  rmSync(root, { recursive: true, force: true });
});

test('formatRepoFiles names the missing install instead of shelling out', () => {
  const root = mkdtempSync(join(tmpdir(), 'format-repo-'));
  assert.throws(() => formatRepoFiles(root, ['a.md']), /pnpm install --frozen-lockfile/);
  formatRepoFiles(root, []);
  rmSync(root, { recursive: true, force: true });
});

test('setupDepsPins reads the setup.py DEPS block', () => {
  const text =
    'X = 1\n\nDEPS = {\n    "gsap": "3.15.1",\n    "@fontsource/source-sans-3": "5.3.1",\n}\n';
  assert.deepEqual(setupDepsPins(text), {
    gsap: '3.15.1',
    '@fontsource/source-sans-3': '5.3.1',
  });
  assert.throws(() => setupDepsPins('no pins\n'), /DEPS/);
});

test('setupDepsPins reads every shipped setup.py', () => {
  const skills = join(SCRIPTS, '..', 'skills');
  for (const skill of readdirSync(skills)) {
    const setup = join(skills, skill, 'scripts', 'setup.py');
    if (!existsSync(setup)) continue;
    const pins = setupDepsPins(readFileSync(setup, 'utf8'));
    assert.ok(Object.keys(pins).length > 0, `${skill}: no pins in scripts/setup.py`);
    for (const version of Object.values(pins)) assert.match(version, /^\d+\.\d+\.\d+$/);
  }
});

const GSAP_SHA = `sha512-${'A'.repeat(86)}==`;
const FONT_SHA = `sha512-${'B'.repeat(86)}==`;
const SETUP_TEXT = `X = 1

DEPS = {
    "gsap": "3.15.1",
    "@fontsource/source-sans-3": "5.3.1",
}

INTEGRITY = {
    "gsap": "${GSAP_SHA}",
    "@fontsource/source-sans-3": "${FONT_SHA}",
}

TIMEOUT = 300
`;

test('setupDepsPins ignores the INTEGRITY block and setupDepsIntegrity reads it', () => {
  assert.deepEqual(setupDepsPins(SETUP_TEXT), {
    gsap: '3.15.1',
    '@fontsource/source-sans-3': '5.3.1',
  });
  assert.deepEqual(setupDepsIntegrity(SETUP_TEXT), {
    gsap: GSAP_SHA,
    '@fontsource/source-sans-3': FONT_SHA,
  });
  assert.throws(() => setupDepsIntegrity('DEPS = {\n}\n'), /INTEGRITY/);
});

test('withSetupIntegrity rewrites only the INTEGRITY block', () => {
  const fresh = `sha512-${'C'.repeat(86)}==`;
  const text = withSetupIntegrity(SETUP_TEXT, { ...setupDepsIntegrity(SETUP_TEXT), gsap: fresh });
  assert.equal(setupDepsIntegrity(text).gsap, fresh);
  assert.equal(setupDepsIntegrity(text)['@fontsource/source-sans-3'], FONT_SHA);
  assert.deepEqual(setupDepsPins(text), setupDepsPins(SETUP_TEXT));
  assert.ok(text.endsWith('}\n\nTIMEOUT = 300\n'));
  assert.throws(() => withSetupIntegrity(SETUP_TEXT, { gsap: fresh }), /source-sans-3/);
});

test('npmIntegrity returns a sha512 from npm view and rejects anything else', () => {
  const calls = [];
  const view = (name, version) => {
    calls.push(`${name}@${version}`);
    return `${GSAP_SHA}\n`;
  };
  assert.equal(npmIntegrity('gsap', '3.15.1', view), GSAP_SHA);
  assert.deepEqual(calls, ['gsap@3.15.1']);
  assert.throws(() => npmIntegrity('gsap', '3.15.1', () => 'not-a-hash'), /sha512/);
  assert.throws(() => npmIntegrity('gsap', '3.15.1', () => ''), /sha512/);
});

test('npmView runs npm outside the repo so its devEngines cannot block it', () => {
  const calls = [];
  const exec = (command, args, options) => {
    calls.push({ command, args, cwd: options.cwd });
    return GSAP_SHA;
  };
  assert.equal(npmView('gsap', '3.15.1', 'dist.integrity', exec), GSAP_SHA);
  assert.deepEqual(calls, [
    { command: 'npm', args: ['view', 'gsap@3.15.1', 'dist.integrity'], cwd: tmpdir() },
  ]);
  let dir = calls[0].cwd;
  while (dirname(dir) !== dir) {
    assert.ok(!existsSync(join(dir, 'package.json')), `${dir}/package.json would steer npm`);
    dir = dirname(dir);
  }
});

test('every shipped setup.py has a sha512 INTEGRITY for each DEPS pin', () => {
  const skills = join(SCRIPTS, '..', 'skills');
  for (const skill of readdirSync(skills)) {
    const setup = join(skills, skill, 'scripts', 'setup.py');
    if (!existsSync(setup)) continue;
    const text = readFileSync(setup, 'utf8');
    const integrity = setupDepsIntegrity(text);
    assert.deepEqual(Object.keys(integrity).sort(), Object.keys(setupDepsPins(text)).sort());
    for (const digest of Object.values(integrity)) {
      assert.match(digest, /^sha512-[A-Za-z0-9+/]{86}==$/);
    }
  }
});

test('changelog summaries say what changed, not "vendor"', () => {
  assert.equal(hyperframesSummary('0.9.1'), 'Bump hyperframes to 0.9.1.');
  assert.equal(
    setupDepsSummary({ gsap: '3.15.2', '@fontsource/source-sans-3': '5.3.2' }),
    'Install gsap 3.15.2 and @fontsource/source-sans-3 5.3.2 at build.'
  );
  for (const script of ['bump-hyperframes-skill.mjs', 'bump-setup-deps-skills.mjs']) {
    assert.doesNotMatch(readFileSync(join(SCRIPTS, script), 'utf8'), /Vendor/);
  }
});

test('assertNoDependencies accepts a package with none and rejects one with some', () => {
  assertNoDependencies('gsap', '3.15.1', () => '\n');
  assertNoDependencies('gsap', '3.15.1', () => '{}');
  assert.throws(
    () => assertNoDependencies('left-pad', '1.0.0', () => "{ 'a': '^1.0.0' }"),
    /has dependencies/
  );
});

test('the setup.py block readers use fixed patterns, never a RegExp built from input', () => {
  assert.doesNotMatch(
    readFileSync(join(SCRIPTS, 'bump-skill-release.mjs'), 'utf8'),
    /new RegExp\(/
  );
  assert.deepEqual(
    setupDepsPins('DEPS = {\n    "a": "1.0.0",\n}\nINTEGRITY = {\n    "a": "x",\n}\n'),
    {
      a: '1.0.0',
    }
  );
  assert.deepEqual(
    setupDepsIntegrity('DEPS = {\n    "a": "1.0.0",\n}\nINTEGRITY = {\n    "a": "x",\n}\n'),
    { a: 'x' }
  );
});

test('bumpSkillRelease refuses a SKILL.md whose metadata has no version', () => {
  const root = skillFixture();
  const skillPath = join(root, 'SKILL.md');
  writeFileSync(
    skillPath,
    readFileSync(skillPath, 'utf8')
      .replace(/^ {2}version: .*\n/m, '')
      .replace(/^ {2}updated: .*\n/m, '')
  );
  assert.throws(
    () => bumpSkillRelease(root, 'Adds a dry run.', { today: '2026-10-22' }),
    /no metadata\.version/
  );
  rmSync(root, { recursive: true, force: true });
});
