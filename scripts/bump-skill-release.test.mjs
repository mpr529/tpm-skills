import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import {
  bumpSkillRelease,
  fingerprintFiles,
  formatRepoFiles,
  hyperframesPin,
  maybeBumpSkillRelease,
  shippedSkillChanges,
} from './bump-skill-release.mjs';

function skillFixture() {
  const root = mkdtempSync(join(tmpdir(), 'bump-skill-'));
  mkdirSync(root, { recursive: true });
  writeFileSync(
    join(root, 'SKILL.md'),
    `---
name: example
version: 1.2.3
updated: 2026-01-01
---

# Example
`
  );
  writeFileSync(
    join(root, 'process-reference.md'),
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
      'skills/tpm-raid-log/test/test_x.py',
      'skills/tpm-highlights-video/references/__pycache__/a.pyc',
      'skills/README.md',
      'package.json',
      '',
    ]),
    ['tpm-critique', 'tpm-debate']
  );
});

test('bumpSkillRelease patch-bumps frontmatter, version line, and changelog', () => {
  const root = skillFixture();
  const release = bumpSkillRelease(root, 'Vendor mermaid 12.1.0.', { today: '2026-10-06' });
  assert.equal(release?.version, '1.2.4');
  const skill = readFileSync(join(root, 'SKILL.md'), 'utf8');
  const process = readFileSync(join(root, 'process-reference.md'), 'utf8');
  assert.match(skill, /^version: 1\.2\.4$/m);
  assert.match(skill, /^updated: 2026-10-06$/m);
  assert.match(process, /^\*\*Version:\*\* 1\.2\.4$/m);
  assert.match(
    process,
    /\| 1\.2\.4 \| 2026-10-06 \| TPM Skills Repository \| Vendor mermaid 12\.1\.0\. \|/
  );
  assert.equal(bumpSkillRelease(root, 'Vendor mermaid 12.1.0.', { today: '2026-10-07' }), null);
  rmSync(root, { recursive: true, force: true });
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
  assert.match(readFileSync(join(root, 'SKILL.md'), 'utf8'), /^version: 1\.2\.3$/m);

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
