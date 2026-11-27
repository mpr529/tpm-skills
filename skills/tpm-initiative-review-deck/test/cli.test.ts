import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  Failure,
  PyFloat,
  UsageError,
  compareText,
  floatRepr,
  get,
  item,
  parseArgs,
  pyJson,
  pyLen,
  pySlice,
  pyStr,
  repr,
  splitLines,
  truthy,
} from '../scripts/cli.ts';
import type { ParserSpec } from '../scripts/cli.ts';

const SPEC: ParserSpec = {
  prog: 'demo.ts',
  usage:
    'usage: demo.ts [-h] --out OUT [--days DAYS] [--dry] [--keys KEYS ...] files [files ...]\n',
  help: 'help text',
  positional: 'files',
  options: [
    { flag: '--out', kind: 'value', required: true },
    { flag: '--days', kind: 'value', int: true },
    { flag: '--dry', kind: 'flag' },
    { flag: '--keys', kind: 'many' },
  ],
};

describe('python values', () => {
  test('truthiness treats empty lists and objects as false', () => {
    assert.deepEqual([null, false, 0, '', [], {}, 'x', [0], { a: 1 }].map(truthy), [
      false,
      false,
      false,
      false,
      false,
      false,
      true,
      true,
      true,
    ]);
  });

  test('get and item raise the way Python did', () => {
    assert.equal(get({ obj: { a: 1 }, key: 'b', fallback: 'x' }), 'x');
    assert.throws(() => get({ obj: [], key: 'a' }), /'list' object has no attribute 'get'/);
    assert.throws(() => item({}, 'a'), { name: 'KeyError', message: "'a'" });
  });

  test('splitlines breaks on every Unicode line break', () => {
    assert.deepEqual(splitLines('a\r\nb\rc\nd\u2028e\x85f\n'), ['a', 'b', 'c', 'd', 'e', 'f']);
    assert.deepEqual(splitLines(''), []);
    assert.deepEqual(splitLines('\n\n'), ['', '']);
  });

  test('length, slices and order count code points', () => {
    assert.equal(pyLen('a😀b'), 3);
    assert.equal(pySlice('a😀bc', 1, 3), '😀b');
    const [bmp, astral] = ['\uffff', '😀'];
    assert.ok(compareText(bmp, astral) < 0);
    assert.ok(bmp > astral, 'JavaScript compares UTF-16 units instead');
  });

  test('repr and str follow Python', () => {
    assert.equal(repr("it's"), '"it\'s"');
    assert.equal(repr('a\nb'), "'a\\nb'");
    assert.equal(repr(['x', 1]), "['x', 1]");
    assert.equal(pyStr(null), 'None');
    assert.equal(pyStr(true), 'True');
    assert.equal(floatRepr(1), '1.0');
    assert.equal(floatRepr(1e16), '1e+16');
    assert.equal(floatRepr(0.00001), '1e-05');
  });

  test('json output matches json.dumps', () => {
    assert.equal(pyJson({ a: [1, 'é'], b: null }), '{"a": [1, "\\u00e9"], "b": null}');
    assert.equal(pyJson({ a: [] }, 2), '{\n  "a": []\n}');
    assert.equal(pyJson({ a: 'é' }, 2), '{\n  "a": "é"\n}');
    assert.equal(pyJson(new PyFloat(1)), '1.0');
    assert.equal(
      pyJson(
        new Map([
          ['2', 1],
          ['1', 2],
        ])
      ),
      '{"2": 1, "1": 2}'
    );
  });
});

describe('argparse', () => {
  test('values, ints, flags and lists are read', () => {
    const args = parseArgs(SPEC, ['a.json', '--out', 'o', '--days=3', '--dry', '--keys', 'X', 'Y']);
    assert.deepEqual(
      [...(args ?? [])],
      [
        ['files', ['a.json']],
        ['--out', 'o'],
        ['--days', 3],
        ['--dry', true],
        ['--keys', ['X', 'Y']],
      ]
    );
  });

  test('a unique prefix names the option', () => {
    assert.equal(parseArgs(SPEC, ['--ou', 'o', 'a'])?.get('--out'), 'o');
  });

  test('help returns null', () => {
    assert.equal(parseArgs(SPEC, ['-h']), null);
    assert.equal(parseArgs(SPEC, ['--help']), null);
  });

  test('mistakes are usage errors with the argparse message', () => {
    assert.throws(() => parseArgs(SPEC, ['a']), {
      message: 'the following arguments are required: --out',
    });
    assert.throws(() => parseArgs(SPEC, ['--out', 'o']), {
      message: 'the following arguments are required: files',
    });
    assert.throws(() => parseArgs(SPEC, ['--out', 'o', 'a', '--days', 'x']), {
      message: "argument --days: invalid int value: 'x'",
    });
    assert.throws(() => parseArgs(SPEC, ['--out', 'o', 'a', '--nope']), {
      message: 'unrecognized arguments: --nope',
    });
    assert.throws(() => parseArgs(SPEC, ['--out']), UsageError);
  });

  test('a failure carries its exit code', () => {
    const err = new Failure(3, 'fetch it');
    assert.deepEqual([err.code, err.message], [3, 'fetch it']);
  });
});
