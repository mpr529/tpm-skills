import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { groupTopLevelCases } from './junit-group-by-file.ts';

const script = join(dirname(fileURLToPath(import.meta.url)), 'junit-group-by-file.ts');

const report = [
  '<?xml version="1.0" encoding="utf-8"?>',
  '<testsuites>',
  '\t<testcase name="a" time="0.5" classname="test" file="/repo/scripts/a.test.ts"/>',
  '\t<testsuite name="suite" time="0.1" tests="1" failures="0" skipped="0">',
  '\t\t<testcase name="in suite" time="0.1" classname="suite" file="/repo/scripts/a.test.ts"/>',
  '\t</testsuite>',
  '\t<testcase name="b" time="0.25" classname="test" file="/repo/skills/b &amp; c/tests/b.test.ts" failure="boom">',
  '\t\t<failure type="testCodeFailure" message="boom">',
  'expected 1 &lt; 2',
  '\t\t</failure>',
  '\t</testcase>',
  '\t<testcase name="c &lt;title> keeps a raw >" time="0.25" classname="test" file="/repo/scripts/a.test.ts"/>',
  '\t<!-- tests 4 -->',
  '\t<!-- fail 1 -->',
  '</testsuites>',
  '',
].join('\n');

test('wraps top-level cases in one testsuite per file, relative to the repo', () => {
  const out = groupTopLevelCases(report, '/repo');
  assert.ok(!/<testsuites>\s*<testcase/.test(out), 'no testcase stays directly under testsuites');
  assert.match(
    out,
    /<testsuite name="scripts\/a\.test\.ts" tests="2" failures="0" errors="0" skipped="0" time="0\.750000">\s*<testcase name="a" time="0\.5" classname="scripts\/a\.test\.ts"/
  );
  assert.match(
    out,
    /<testsuite name="skills\/b &amp; c\/tests\/b\.test\.ts" tests="1" failures="1" errors="0" skipped="0" time="0\.250000">/
  );
  assert.match(
    out,
    /classname="skills\/b &amp; c\/tests\/b\.test\.ts" file="\/repo\/skills\/b &amp; c\/tests\/b\.test\.ts" failure="boom">\n\t\t<failure type="testCodeFailure" message="boom">\nexpected 1 &lt; 2\n/
  );
  assert.match(
    out,
    /<testsuite name="suite"[^>]*>\n\t\t<testcase name="in suite"[^>]*classname="suite"/
  );
  assert.match(out, /<!-- tests 4 -->\s*<!-- fail 1 -->\s*<\/testsuites>\n$/);
  assert.equal(out.match(/<testcase\b/g)?.length, 4);
});

test('leaves a report with every case already in a testsuite unchanged', () => {
  const nested = [
    '<testsuites>',
    '\t<testsuite name="suite">',
    '\t\t<testcase name="x" time="0.1" classname="suite" file="/repo/x.test.ts"/>',
    '\t</testsuite>',
    '</testsuites>',
  ].join('\n');
  assert.equal(groupTopLevelCases(nested, '/repo'), nested);
});

test('the CLI rewrites every report it is given and warns on a missing one', () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'junit-group-')));
  try {
    const top = (file: string) =>
      `<testsuites>\n<testcase name="t" time="0.1" classname="test" file="${join(dir, file)}"/>\n</testsuites>\n`;
    writeFileSync(join(dir, 'node.xml'), top('scripts/n.test.ts'));
    writeFileSync(join(dir, 'skills.xml'), top('skills/s/tests/s.test.ts'));
    const result = spawnSync(process.execPath, [script, 'node.xml', 'missing.xml', 'skills.xml'], {
      cwd: dir,
      encoding: 'utf8',
    });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /::warning::missing\.xml was not written/);
    assert.match(
      readFileSync(join(dir, 'node.xml'), 'utf8'),
      /<testsuite name="scripts\/n\.test\.ts" tests="1"/
    );
    assert.match(
      readFileSync(join(dir, 'skills.xml'), 'utf8'),
      /<testsuite name="skills\/s\/tests\/s\.test\.ts" tests="1"/
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the CLI fails with no report to group', () => {
  const result = spawnSync(process.execPath, [script], { encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Usage: junit-group-by-file\.ts <report\.xml>\.\.\./);
});
