import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  bumpSkillRelease,
  fingerprintFiles,
  formatRepoFiles,
  hyperframesPin,
  maybeBumpSkillRelease,
  shippedSkillChanges,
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
  const release = bumpSkillRelease(root, 'Vendor mermaid 12.1.0.', { today: '2026-10-06' });
  assert.equal(release?.version, '1.2.4');
  const skill = readFileSync(join(root, 'SKILL.md'), 'utf8');
  const process = readFileSync(join(root, 'references', 'process-reference.md'), 'utf8');
  assert.doesNotMatch(skill, /^(version|updated):/m);
  assert.match(skill, /^ {2}version: "1\.2\.4"$/m);
  assert.match(skill, /^ {2}updated: "2026-10-06"$/m);
  assert.match(process, /^\*\*Version:\*\* 1\.2\.4$/m);
  assert.match(
    process,
    /\| 1\.2\.4 \| 2026-10-06 \| TPM Skills Repository \| Vendor mermaid 12\.1\.0\. \|/
  );
  assert.equal(bumpSkillRelease(root, 'Vendor mermaid 12.1.0.', { today: '2026-10-07' }), null);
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

test('maybeBumpSkillRelease skips an unchanged vendor fingerprint', () => {
  const root = skillFixture();
  const bundle = join(root, 'bundle.js');
  writeFileSync(bundle, 'same\n');
  const before = fingerprintFiles([bundle]);
  assert.equal(
    maybeBumpSkillRelease({
      skillRoot: root,
      watchPaths: [bundle],
      before,
      summary: 'Vendor mermaid 12.1.0.',
      today: '2026-10-06',
    }),
    null
  );
  assert.match(readFileSync(join(root, 'SKILL.md'), 'utf8'), /^ {2}version: "1\.2\.3"$/m);

  writeFileSync(bundle, 'changed\n');
  const release = maybeBumpSkillRelease({
    skillRoot: root,
    watchPaths: [bundle],
    before,
    summary: 'Vendor mermaid 12.1.0.',
    today: '2026-10-06',
  });
  assert.equal(release?.version, '1.2.4');
  rmSync(root, { recursive: true, force: true });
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
