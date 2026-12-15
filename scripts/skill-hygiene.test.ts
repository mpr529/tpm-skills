import assert from 'node:assert/strict';
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  statSync,
  truncateSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';

import { defined } from './assert-defined.ts';
import {
  allowlistErrors,
  bundleErrors,
  hygieneErrors,
  MAX_SCAN_BYTES,
  networkErrors,
  skillFiles,
} from './skill-hygiene.ts';
import { hasFields, isRecordOf, isString, optional, readJson } from './test-json.ts';

/** Built from parts so the call names never appear whole in this file. */
const EXEC = ['ex', 'ec'].join('');

let tmp = '';
let skill = '';

function setUp(): void {
  tmp = mkdtempSync(join(tmpdir(), 'skill-hygiene-'));
  skill = join(tmp, 'tpm-sample');
  mkdirSync(skill);
}

function tearDown(): void {
  rmSync(tmp, { recursive: true, force: true });
}

function write(rel: string, text: string | Uint8Array): string {
  const path = join(skill, rel);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
  return path;
}

function errors(allowed: Record<string, string> = {}): string[] {
  return hygieneErrors({ skillDir: 'tpm-sample', skillPath: skill, allowedBundles: allowed });
}

/** The `path` part of `[tpm-sample] path:line ...`. */
function flaggedPath(error: string): string {
  return defined(defined(error.split(']')[1]).split(':')[0]).trim();
}

describe('hostnames', () => {
  beforeEach(setUp);
  afterEach(tearDown);

  test('internal hosts are flagged with file, line and fix', () => {
    write('scripts/a.js', "const A = 1;\nconst B = 'https://jira.atl.workiva.net';\n");
    const found = errors();
    assert.equal(found.length, 1, found.join('\n'));
    assert.ok(defined(found[0]).includes('[tpm-sample] scripts/a.js:2'));
    assert.ok(defined(found[0]).includes('`jira.atl.workiva.net`'));
    assert.ok(defined(found[0]).includes('`self` URL'));
    assert.ok(defined(found[0]).includes('JIRA_BASE_URL'));
  });

  test('each flagged family', () => {
    const samples: Record<string, string> = {
      'a.md': 'see https://workiva.atlassian.net/browse/X-1',
      'b.md': 'host wiki.workiva.net here',
      'c.md': 'https://wiki.workiva.com/page',
      'd.json': '{"url": "https://JIRA.ATL.WORKIVA.NET/rest"}',
      'e.yaml': "base: 'https://acme.atlassian.net'",
    };
    for (const [name, text] of Object.entries(samples)) write(`references/${name}`, `${text}\n`);
    const flagged = new Set(errors().map(flaggedPath));
    assert.deepEqual(flagged, new Set(Object.keys(samples).map((name) => `references/${name}`)));
  });

  test('typescript files are scanned for hostnames', () => {
    write('scripts/a.ts', "const BASE = 'https://acme.atlassian.net';\n");
    write('scripts/b.mts', "const BASE = 'https://jira.atl.workiva.net';\n");
    assert.deepEqual(errors().map(flaggedPath), ['scripts/a.ts', 'scripts/b.mts']);
  });

  test('placeholders, emails and non internal urls pass', () => {
    write(
      'references/ok.md',
      'https://jira.example.com/browse/X-1\n' +
        'https://jira.example.net and https://workiva.example\n' +
        'Mail first.last@workiva.com\n' +
        'https://script.google.com/a/macros/workiva.com/s/AKfy/exec\n' +
        'https://github.com/Workiva/tpm-skills\n'
    );
    assert.deepEqual(errors(), []);
  });

  test('ignore marker skips only its line', () => {
    write(
      'references/rule.md',
      'Do not write jira.atl.workiva.net in a skill. <!-- hygiene-ignore: documents the rule -->\n' +
        'Nor https://x.atlassian.net.\n'
    );
    const found = errors();
    assert.equal(found.length, 1, found.join('\n'));
    assert.ok(defined(found[0]).includes('references/rule.md:2'));
  });

  test('ignore marker needs a reason', () => {
    write('references/bare.md', 'https://x.atlassian.net hygiene-ignore\n');
    write('references/empty.md', 'https://x.atlassian.net <!-- hygiene-ignore: -->\n');
    write('references/ok.md', 'https://x.atlassian.net <!-- hygiene-ignore: documents it -->\n');
    const flagged = errors().map(flaggedPath).sort();
    assert.deepEqual(flagged, ['references/bare.md', 'references/empty.md']);
  });

  test('binary and unknown suffixes are not read', () => {
    write('logo.png', Buffer.from('\x89PNG jira.atl.workiva.net', 'latin1'));
    write('notes.bin', 'jira.atl.workiva.net');
    write('scripts/tool.py', "BASE = 'https://jira.atl.workiva.net'\n");
    assert.deepEqual(errors(), []);
  });

  test('crlf files count lines the way the Python reader did', () => {
    write('references/crlf.md', 'one\r\ntwo\rhttps://x.atlassian.net\r\n');
    const found = errors();
    assert.equal(found.length, 1, found.join('\n'));
    assert.ok(defined(found[0]).includes('references/crlf.md:3'));
  });
});

describe('bundles', () => {
  beforeEach(setUp);
  afterEach(tearDown);

  test('vendor directory is flagged by name of the directory', () => {
    write('references/vendor/lib.js', 'var x = 1;\n');
    const found = errors();
    assert.equal(found.length, 1, found.join('\n'));
    assert.ok(defined(found[0]).includes('references/vendor/lib.js'));
    assert.ok(defined(found[0]).includes('`vendor/` directory'));
    assert.ok(defined(found[0]).includes('Google Slides MCP'));
    assert.ok(defined(found[0]).includes('third_party_bundles_allowed'));
  });

  test('a font and its licence under references/brand/fonts pass', () => {
    write('references/brand/fonts/SourceSans3-Regular.woff2', new Uint8Array([0, 1, 2, 255]));
    write('references/brand/fonts/AdelleSans-Heavy.woff2', new Uint8Array([119, 79, 70, 50]));
    write('references/brand/fonts/OFL.txt', 'SIL Open Font License, Version 1.1\n');
    assert.deepEqual(errors(), []);
  });

  test('a font under a vendor directory is still flagged', () => {
    write('references/vendor/fonts/SourceSans3-Regular.woff2', new Uint8Array([0, 1, 2, 255]));
    const found = errors();
    assert.equal(found.length, 1, found.join('\n'));
    assert.ok((found[0] ?? '').includes('references/vendor/fonts/SourceSans3-Regular.woff2'));
    assert.ok((found[0] ?? '').includes('`vendor/` directory'));
  });

  test('other vendor style directories', () => {
    for (const name of ['third_party', 'node_modules', 'vendored']) {
      write(`references/${name}/x.js`, 'var x = 1;\n');
    }
    assert.equal(errors().length, 3);
  });

  test('build artifact names and signatures', () => {
    write('scripts/pptxgen.cjs.js', 'module.exports = 1;\n');
    write('scripts/lib.min.js', 'var a=1;\n');
    write('scripts/banner.js', '/*! lib v1.0.0 | MIT */\nvar a = 1;\n');
    write('scripts/wp.js', 'var m = __webpack_require__(1);\n');
    write('scripts/map.js', 'var a = 1;\n//# sourceMappingURL=a.js.map\n');
    write('scripts/imp.js', "const P = require('pptxgenjs');\nconst z = new JSZip();\n");
    write('scripts/long.js', `var a = [${Array(1500).fill('1').join(',')}];\n`);
    const flagged = new Set(
      bundleErrors({ skillDir: 'tpm-sample', skillPath: skill, files: skillFiles(skill) }).map(
        (error) => defined(defined(error.split('] ')[1]).split(' looks')[0])
      )
    );
    assert.deepEqual(
      flagged,
      new Set([
        'scripts/pptxgen.cjs.js',
        'scripts/lib.min.js',
        'scripts/banner.js',
        'scripts/wp.js',
        'scripts/map.js',
        'scripts/imp.js',
        'scripts/long.js',
      ])
    );
  });

  test('typescript files get the same signature and minified checks', () => {
    write('scripts/banner.ts', '/*! lib v1.0.0 | MIT */\nexport const a = 1;\n');
    write('scripts/wp.mts', 'const m = __webpack_require__(1);\n');
    write('scripts/long.ts', `export const a = [${Array(1500).fill('1').join(',')}];\n`);
    write('scripts/ok.ts', "import { readFileSync } from 'node:fs';\nreadFileSync(0);\n");
    const flagged = bundleErrors({
      skillDir: 'tpm-sample',
      skillPath: skill,
      files: skillFiles(skill),
    }).map((error) => defined(defined(error.split('] ')[1]).split(' looks')[0]));
    assert.deepEqual(flagged, ['scripts/banner.ts', 'scripts/long.ts', 'scripts/wp.mts']);
  });

  test('large javascript file is flagged', () => {
    write('scripts/big.js', 'var a = 1;\n'.repeat(30000));
    const found = bundleErrors({
      skillDir: 'tpm-sample',
      skillPath: skill,
      files: skillFiles(skill),
    });
    assert.equal(found.length, 1);
    assert.ok(defined(found[0]).includes('KB of JavaScript'));
  });

  test('ordinary scripts and docs pass', () => {
    write('scripts/build.js', "'use strict';\nconst fs = require('fs');\nfs.readFileSync(0);\n");
    write('tests/build.test.js', '// PptxGenJS is not used; JSZip neither.\n');
    write('references/guide.md', 'Do not vendor PptxGenJS or JSZip.\n');
    assert.deepEqual(errors(), []);
  });

  test('allowlisted skill keeps its bundle but not hostnames', () => {
    write('references/vendor/gsap.min.js', '/*! gsap */\n');
    write('references/notes.md', 'https://x.atlassian.net\n');
    const found = errors({ 'tpm-sample/references/vendor/gsap.min.js': 'offline reel' });
    assert.equal(found.length, 1, found.join('\n'));
    assert.ok(defined(found[0]).includes('atlassian.net'));
  });

  test('allowlist covers only the named file', () => {
    write('references/vendor/gsap.min.js', '/*! gsap */\n');
    write('references/vendor/other.min.js', '/*! other */\n');
    const found = errors({ 'tpm-sample/references/vendor/gsap.min.js': 'offline reel' });
    assert.equal(found.length, 1, found.join('\n'));
    assert.ok(defined(found[0]).includes('references/vendor/other.min.js'));
    assert.ok(defined(found[0]).includes('`tpm-sample/references/vendor/other.min.js`'));
  });

  test('size rule applies to files over the scan limit', () => {
    const path = write('scripts/huge.js', '');
    truncateSync(path, MAX_SCAN_BYTES + 1);
    assert.equal(statSync(path).size, MAX_SCAN_BYTES + 1);
    const found = bundleErrors({
      skillDir: 'tpm-sample',
      skillPath: skill,
      files: skillFiles(skill),
    });
    assert.equal(found.length, 1, found.join('\n'));
    assert.ok(defined(found[0]).includes('KB of JavaScript'));
  });
});

describe('network', () => {
  beforeEach(setUp);
  afterEach(tearDown);

  test('network calls in scripts are flagged', () => {
    write('scripts/a.js', "const r = await fetch('x');\n");
    write('scripts/b.js', "const https = require('node:https');\n");
    write('scripts/c.mjs', "import http from 'http';\n");
    write('scripts/f.sh', '#!/bin/sh\ncurl -s https://example.com\n');
    write('scripts/g.ts', "spawnSync('curl', ['-s', url]);\n");
    write('scripts/h.js', `${EXEC}Sync(\`curl -s \${url}\`);\n`);
    write('scripts/i.mjs', "const https = await import('node:https');\n");
    write('scripts/j.js', "spawn('/usr/bin/wget', [url]);\n");
    write('scripts/l.js', "const cp = require('child_process');\n");
    write('scripts/m.mjs', "const dns = await import('dns');\n");
    write('scripts/n.js', "const { lookup } = require('node:dns/promises');\n");
    write('scripts/q.js', `${EXEC}('curl -s https://example.com');\n`);
    write('scripts/r.js', "const argv = ['wget', '-q', url];\n");
    write('scripts/s.ts', "const args = ['curl', url];\n");
    const found = networkErrors({
      skillDir: 'tpm-sample',
      skillPath: skill,
      files: skillFiles(skill),
    });
    const files = new Set(
      found.map((error) => defined(defined(error.split('] ')[1]).split(':')[0]))
    );
    assert.deepEqual(
      files,
      new Set([
        'scripts/a.js',
        'scripts/b.js',
        'scripts/c.mjs',
        'scripts/f.sh',
        'scripts/g.ts',
        'scripts/h.js',
        'scripts/i.mjs',
        'scripts/j.js',
        'scripts/l.js',
        'scripts/m.mjs',
        'scripts/n.js',
        'scripts/q.js',
        'scripts/r.js',
        'scripts/s.ts',
      ])
    );
    assert.ok(
      found.every((error) => error.includes('must not phone home') && error.includes('MCP'))
    );
  });

  test('network calls in typescript scripts are flagged', () => {
    write('scripts/a.ts', "const r = await fetch('x');\n");
    write('scripts/lib/b.mts', "import { request } from 'node:https';\n");
    write('scripts/c.ts', "import { spawnSync } from 'node:child_process';\n");
    const found = networkErrors({
      skillDir: 'tpm-sample',
      skillPath: skill,
      files: skillFiles(skill),
    });
    assert.deepEqual(
      found.map((error) => defined(defined(error.split('] ')[1]).split(' makes')[0])),
      ['scripts/a.ts:1', 'scripts/c.ts:1', 'scripts/lib/b.mts:1']
    );
  });

  test('only scripts are scanned and the marker skips a line', () => {
    write('tests/a.test.js', "assert.doesNotMatch(src, /fetch\\(/);\nfetch('x');\n");
    write('references/guide.md', 'curl https://example.com\n');
    write('scripts/ok.js', "fetch('x'); // hygiene-ignore: user-approved status ping\n");
    assert.deepEqual(errors(), []);
    write('scripts/bare.js', "fetch('x'); // hygiene-ignore\n");
    assert.equal(errors().length, 1);
  });

  test('words that merely contain the names pass', () => {
    write('scripts/a.js', 'const prefetch = 1; const refetch = () => 2;\nrefetch();\n');
    write('scripts/c.js', "const msg = 'curl is not needed';\nrunQuery('curl');\n");
    write('scripts/d.ts', "spawnSync('node', ['build.ts']);\n");
    write('scripts/f.js', "const dnsName = 'curly';\nconst x = require('node:path');\n");
    assert.deepEqual(errors(), []);
  });
});

describe('allowlist', () => {
  beforeEach(setUp);
  afterEach(tearDown);

  test('missing file and blank reason are errors', () => {
    write('references/vendor/lib.min.js', 'x\n');
    const found = allowlistErrors(
      {
        'tpm-gone/a.js': 'why',
        'tpm-sample': 'whole skill',
        'tpm-sample/references/vendor/lib.min.js': '',
        'tpm-sample/references/vendor/nope.js': 'why',
      },
      tmp
    );
    assert.equal(found.length, 4, found.join('\n'));
    const joined = found.join('\n');
    assert.ok(joined.includes("'tpm-gone/a.js', which is not a file in a skill"));
    assert.ok(joined.includes("'tpm-sample', which is not a file in a skill"));
    assert.ok(joined.includes("'tpm-sample/references/vendor/nope.js', which is not a file"));
    assert.ok(joined.includes("'tpm-sample/references/vendor/lib.min.js' needs a reason"));
  });

  test('valid entry has no errors', () => {
    write('references/vendor/lib.min.js', 'x\n');
    assert.deepEqual(
      allowlistErrors({ 'tpm-sample/references/vendor/lib.min.js': 'offline' }, tmp),
      []
    );
  });
});

describe('repo', () => {
  test('every checked in skill is clean', () => {
    const repo = join(import.meta.dirname, '..');
    const config = readJson(
      join(repo, 'scripts', 'validate_skills.config.json'),
      hasFields<{ third_party_bundles_allowed?: Record<string, string> }>({
        third_party_bundles_allowed: optional(isRecordOf(isString)),
      }),
      'validate_skills.config.json'
    );
    const allowed = config.third_party_bundles_allowed ?? {};
    const skills = join(repo, 'skills');
    const problems = readdirSync(skills)
      .sort()
      .filter((name) => statSync(join(skills, name)).isDirectory())
      .flatMap((name) =>
        hygieneErrors({ skillDir: name, skillPath: join(skills, name), allowedBundles: allowed })
      );
    assert.deepEqual(problems, []);
  });
});
