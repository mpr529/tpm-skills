import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import {
  extractLinks,
  githubSlug,
  headingSlugs,
  lineIgnored,
  markdownSection,
  packageScripts,
  parsePipeTable,
  pnpmRunRefs,
  repoRoot,
} from './docs-lib.ts';

test('markdownSection stops at the next heading at the same level or above', () => {
  const md = '# Top\n## One\nbody\n### Sub\nmore\n## Two\nx\n';
  assert.equal(markdownSection(md, 'One'), 'body\n### Sub\nmore');
  assert.equal(markdownSection(md, 'Sub'), 'more');
  assert.equal(markdownSection(md, 'Two'), 'x\n');
  assert.equal(markdownSection(md, 'Missing'), '');
});

test('parsePipeTable keys the first table by its header and drops the divider', () => {
  assert.deepEqual(parsePipeTable('intro\n| a | b |\n| - | :-: |\n| `X` | — |\n|y|\n\n| c |\n'), [
    { a: '`X`', b: '—' },
    { a: 'y', b: '' },
  ]);
  assert.deepEqual(parsePipeTable('no table\n'), []);
});

test('extractLinks skips code, external schemes and ignored lines, and finds HTML hrefs', () => {
  const md = [
    'See [a](./a.md#x) and `[b](b.md)`, <a href="c/">c</a>, [d](https://x.y), [e](#top).',
    '```',
    '[f](f.md)',
    '```',
    '[g](g.md) <!-- docs-drift-ignore: moved upstream -->',
  ].join('\n');
  assert.deepEqual(extractLinks(md), ['./a.md#x', '#top', 'c/']);
});

test('githubSlug and headingSlugs match GitHub heading anchors', () => {
  assert.equal(githubSlug('Versioning a skill change'), 'versioning-a-skill-change');
  assert.equal(githubSlug('`gha-renovate` pin & input rules'), 'gha-renovate-pin--input-rules');
  assert.equal(githubSlug('What’s new? (v2)'), 'whats-new-v2');
  assert.equal(githubSlug('Adding a [skill](x.md)'), 'adding-a-skill');
  assert.deepEqual(
    [...headingSlugs('# A\n## A\n```\n# not a heading\n```\n<a id="custom"></a>\n')],
    ['a', 'a-1', 'custom']
  );
});

test('pnpmRunRefs finds scripts in prose and fenced code, minus ignored lines', () => {
  const md = [
    'Run `pnpm run ci`, then pnpm run format.',
    '```bash',
    'pnpm run bump:skill -- tpm-x patch "y"',
    '```',
    'pnpm validate:skills is not a run command.',
    'pnpm run fetch:vendored <!-- docs-drift-ignore: ai-marketplace script -->',
  ].join('\n');
  assert.deepEqual(pnpmRunRefs(md), ['ci', 'format', 'bump:skill']);
});

test('packageScripts reads the scripts a package.json declares', () => {
  assert.ok(packageScripts().has('test:node'));
  assert.ok(packageScripts(join(repoRoot, 'package.json')).has('format'));
  const dir = mkdtempSync(join(tmpdir(), 'docs-lib-'));
  try {
    writeFileSync(join(dir, 'package.json'), '{"name":"x"}');
    assert.deepEqual(packageScripts(join(dir, 'package.json')), new Set());
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('lineIgnored needs a reason after docs-drift-ignore', () => {
  assert.equal(lineIgnored('x <!-- docs-drift-ignore: historical --> y'), true);
  assert.equal(lineIgnored('x <!-- docs-drift-ignore: --> y'), false);
  assert.equal(lineIgnored('x docs-drift-ignore: no comment'), false);
});
