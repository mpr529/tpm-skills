import assert from 'node:assert/strict';
import { rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';

import { escapeHtml } from '../scripts/composition.ts';
import {
  charCount,
  fixed,
  general,
  parseFloatStrict,
  pyRound,
  readText,
  splitLines,
  strip,
  words,
} from '../scripts/text_format.ts';
import { tempDir } from './assemble_fixtures.ts';

test('escapeHtml matches Python html.escape with quote=True', () => {
  assert.equal(
    escapeHtml(`Tom & "Jerry's" <b>&amp;</b>`),
    'Tom &amp; &quot;Jerry&#x27;s&quot; &lt;b&gt;&amp;amp;&lt;/b&gt;'
  );
  assert.equal(escapeHtml('plain text'), 'plain text');
  assert.equal(escapeHtml(42), '42');
});

describe('python compatible formatting', () => {
  test('fixed rounds the exact binary value half to even', () => {
    const cases: [number, number, string][] = [
      [6.125, 2, '6.12'],
      [13.625, 2, '13.62'],
      [16.125, 2, '16.12'],
      [2.0625, 3, '2.062'],
      [0.125, 2, '0.12'],
      [0.375, 2, '0.38'],
      [1.005, 2, '1.00'],
      [2.675, 2, '2.67'],
      [25.6875, 2, '25.69'],
      [15.275, 2, '15.28'],
      [0, 3, '0.000'],
      [-0.0, 1, '-0.0'],
      [-0.0001, 2, '-0.00'],
      [7.5, 0, '8'],
      [6.5, 0, '6'],
      [1e21, 1, '1000000000000000000000.0'],
      [Infinity, 2, 'inf'],
      [Number.NaN, 2, 'nan'],
    ];
    for (const [value, places, expected] of cases) {
      assert.equal(fixed(value, places), expected, `${value} to ${places}`);
    }
  });

  test('general matches python g formatting', () => {
    const cases: [number, string][] = [
      [6.125, '6.125'],
      [-16, '-16'],
      [-1.5, '-1.5'],
      [11, '11'],
      [0.72, '0.72'],
      [2.062, '2.062'],
      [1234.5678, '1234.57'],
      [100000, '100000'],
      [1234567, '1.23457e+06'],
      [999999.5, '1e+06'],
      [0.0001, '0.0001'],
      [0.00001, '1e-05'],
      [1e16, '1e+16'],
      [0, '0'],
      [-0.0, '-0'],
      [Infinity, 'inf'],
    ];
    for (const [value, expected] of cases) assert.equal(general(value), expected, String(value));
  });

  test('round and float parsing follow python', () => {
    assert.equal(pyRound(2.0625, 3), 2.062);
    assert.equal(pyRound(18.1875, 3), 18.188);
    assert.equal(parseFloatStrict(' 1_000.5 '), 1000.5);
    assert.equal(parseFloatStrict('-Infinity'), -Infinity);
    assert.ok(Number.isNaN(parseFloatStrict('nan') ?? 0));
    for (const bad of ['', ' ', '1__0', '_1', '0x1', '1e', '.', 'infinit']) {
      assert.equal(parseFloatStrict(bad), null, bad);
    }
  });

  test('whitespace, lines, and lengths follow python strings', () => {
    assert.equal(strip('\u00a0\u2003 title\t\n'), 'title');
    assert.equal(strip('\ufefftitle'), '\ufefftitle');
    assert.deepEqual(words(' a\u3000b\r\nc '), ['a', 'b', 'c']);
    assert.deepEqual(splitLines({ text: 'a\r\nb\rc\n\nd' }), ['a', 'b', 'c', '', 'd']);
    assert.deepEqual(splitLines({ text: 'a\r\nb\n', keepEnds: true }), ['a\r\n', 'b\n']);
    assert.deepEqual(splitLines({ text: '' }), []);
    assert.equal(charCount('café 🎬'), 6);
  });

  test('read text turns crlf and cr line endings into lf', () => {
    const dir = tempDir();
    try {
      const file = path.join(dir, 'template.html');
      writeFileSync(file, '<p>\r\n  @@TITLE@@\r</p>\r\n', 'utf8');
      assert.equal(readText(file), '<p>\n  @@TITLE@@\n</p>\n');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
