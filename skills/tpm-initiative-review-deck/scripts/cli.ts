// Shared helpers for the skill's command-line scripts: a Python 3.12 argparse-compatible parser
// and the Python value rules (truthiness, str(), repr(), json.dump) the scripts' output follows.
import { readFileSync, writeFileSync } from 'node:fs';

/** A command-line mistake: printed after the usage text, exit 2. */
export class UsageError extends Error {}

/** A handled failure with its exit code; the message is printed as `<prog>: <message>`. */
export class Failure extends Error {
  code: number;
  constructor(code: number, message: string) {
    super(message);
    this.code = code;
  }
}

/** A missing key in an input object; Python raised KeyError here, exit 1. */
export class KeyError extends Error {
  override name = 'KeyError';
}

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
export type Dict = { [key: string]: unknown };

export function isDict(value: unknown): value is Dict {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function typeName(value: unknown): string {
  if (value === null || value === undefined) return 'NoneType';
  if (Array.isArray(value)) return 'list';
  if (typeof value === 'string') return 'str';
  if (typeof value === 'boolean') return 'bool';
  if (typeof value === 'number') return Number.isInteger(value) ? 'int' : 'float';
  return 'dict';
}

/** Python `obj.get(key, fallback)`: a non-object is an error, as it was in Python. */
/** Python `obj.get` needs a dict; throws what Python does for anything else. */
export function assertHasGet(obj: unknown): asserts obj is Dict {
  if (!isDict(obj)) throw new TypeError(`'${typeName(obj)}' object has no attribute 'get'`);
}

export function get({
  obj,
  key,
  fallback = null,
}: {
  obj: unknown;
  key: string;
  fallback?: unknown;
}): unknown {
  assertHasGet(obj);
  return Object.hasOwn(obj, key) ? obj[key] : fallback;
}

/** Python `obj[key]` on an object read from JSON. */
export function item(obj: unknown, key: string): unknown {
  if (!isDict(obj)) throw new TypeError(`'${typeName(obj)}' object is not subscriptable`);
  if (!Object.hasOwn(obj, key)) throw new KeyError(repr(key));
  return obj[key];
}

/** Python truthiness: None, False, 0, "", [] and {} are false. */
export function truthy(value: unknown): boolean {
  if (Array.isArray(value)) return value.length > 0;
  if (isDict(value)) return Object.keys(value).length > 0;
  return Boolean(value);
}

/** `value or {}`. */
export function orDict(value: unknown): unknown {
  return truthy(value) ? value : {};
}

/** `value or []`. */
export function orList(value: unknown): unknown {
  return truthy(value) ? value : [];
}

/** Iterate a value the way a Python `for` loop over JSON data would. */
export function list(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string') return [...value];
  if (isDict(value)) return Object.keys(value);
  throw new TypeError(`'${typeName(value)}' object is not iterable`);
}

/** A value Python called a string method on, such as `.strip()`. */
export function asText(value: unknown, method = 'strip'): string {
  if (typeof value === 'string') return value;
  throw new TypeError(`'${typeName(value)}' object has no attribute '${method}'`);
}

/** Python `str.splitlines()`: every Unicode line break, and no empty piece after the last one. */
export function splitLines(text: string): string[] {
  const breaks = '\n\r\v\f\x1c\x1d\x1e\x85\u2028\u2029';
  const lines: string[] = [];
  let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (!breaks.includes(text.charAt(i))) continue;
    lines.push(text.slice(start, i));
    if (text.charAt(i) === '\r' && text.charAt(i + 1) === '\n') i += 1;
    start = i + 1;
  }
  if (start < text.length) lines.push(text.slice(start));
  return lines;
}

/** A value used as a Python dict key or set member: lists and objects are unhashable. */
export function hashable(value: unknown): unknown {
  if (Array.isArray(value) || isDict(value)) {
    throw new TypeError(`unhashable type: '${typeName(value)}'`);
  }
  return value;
}

/** Python `len()` and slicing count code points, not UTF-16 units. */
export function pyLen(text: string): number {
  let n = 0;
  for (const _ of text) n++;
  return n;
}

export function pySlice(text: string, start: number, end?: number): string {
  return [...text].slice(start, end).join('');
}

/** Python string ordering (by code point), for `sorted()`. */
export function compareText(a: string, b: string): number {
  const x = [...a];
  const y = [...b];
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    const d = (x[i]?.codePointAt(0) ?? 0) - (y[i]?.codePointAt(0) ?? 0);
    if (d !== 0) return d;
  }
  return x.length - y.length;
}

export function sortedText(values: Iterable<string>): string[] {
  return [...values].sort(compareText);
}

/** Python `repr(float)`: shortest round-trip digits, `1.0`, `1e+16`, `1e-05`. */
export function floatRepr(value: number): string {
  if (Number.isNaN(value)) return 'NaN';
  if (!Number.isFinite(value)) return value > 0 ? 'Infinity' : '-Infinity';
  if (value === 0) return Object.is(value, -0) ? '-0.0' : '0.0';
  const [mantissa = '', exponent = '0'] = value.toExponential().split('e');
  const sign = mantissa.startsWith('-') ? '-' : '';
  const digits = mantissa.replace('-', '').replace('.', '');
  const exp = Number(exponent);
  if (exp < -4 || exp >= 16) {
    const frac = digits.length > 1 ? `.${digits.slice(1)}` : '';
    const e = Math.abs(exp).toString().padStart(2, '0');
    return `${sign}${digits[0] ?? ''}${frac}e${exp < 0 ? '-' : '+'}${e}`;
  }
  if (exp < 0) return `${sign}0.${'0'.repeat(-exp - 1)}${digits}`;
  const whole = digits.slice(0, exp + 1).padEnd(exp + 1, '0');
  const frac = digits.slice(exp + 1) || '0';
  return `${sign}${whole}.${frac}`;
}

/** A number Python held as a float, so JSON output keeps its `.0`. */
export class PyFloat {
  value: number;
  constructor(value: number) {
    this.value = value;
  }
}

function numberText(value: number): string {
  return Number.isInteger(value) ? BigInt(value).toString() : floatRepr(value);
}

const UNPRINTABLE = /[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Cn}\p{Zl}\p{Zp}\p{Zs}]/u;

/** Python `repr()` of a string, a list or an object read from JSON. */
export function repr(value: unknown): string {
  if (value instanceof PyFloat) return floatRepr(value.value);
  if (typeof value === 'string') {
    const quote = value.includes("'") && !value.includes('"') ? '"' : "'";
    let out = '';
    for (const ch of value) {
      const code = ch.codePointAt(0) ?? 0;
      if (ch === '\\') out += '\\\\';
      else if (ch === quote) out += `\\${quote}`;
      else if (ch === '\n') out += '\\n';
      else if (ch === '\r') out += '\\r';
      else if (ch === '\t') out += '\\t';
      else if (ch !== ' ' && UNPRINTABLE.test(ch)) {
        if (code < 0x100) out += `\\x${code.toString(16).padStart(2, '0')}`;
        else if (code < 0x10000) out += `\\u${code.toString(16).padStart(4, '0')}`;
        else out += `\\U${code.toString(16).padStart(8, '0')}`;
      } else out += ch;
    }
    return `${quote}${out}${quote}`;
  }
  if (Array.isArray(value)) return `[${value.map(repr).join(', ')}]`;
  if (isDict(value)) {
    return `{${Object.entries(value)
      .map(([k, v]) => `${repr(k)}: ${repr(v)}`)
      .join(', ')}}`;
  }
  return pyStr(value);
}

/** Python `str()` of a value read from JSON. */
export function pyStr(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value === null || value === undefined) return 'None';
  if (value === true) return 'True';
  if (value === false) return 'False';
  if (typeof value === 'number') return numberText(value);
  if (value instanceof PyFloat) return floatRepr(value.value);
  return repr(value);
}

function jsonString(text: string, ensureAscii: boolean): string {
  let out = '"';
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if (ch === '"') out += '\\"';
    else if (ch === '\\') out += '\\\\';
    else if (ch === '\n') out += '\\n';
    else if (ch === '\r') out += '\\r';
    else if (ch === '\t') out += '\\t';
    else if (ch === '\b') out += '\\b';
    else if (ch === '\f') out += '\\f';
    else if (code < 0x20 || (ensureAscii && code > 0x7e)) {
      for (let i = 0; i < ch.length; i++) {
        out += `\\u${ch.charCodeAt(i).toString(16).padStart(4, '0')}`;
      }
    } else out += ch;
  }
  return `${out}"`;
}

function scalarJson(v: unknown): string {
  if (v === null || v === undefined) return 'null';
  if (v === true) return 'true';
  if (v === false) return 'false';
  if (typeof v === 'number') return numberText(v);
  if (v instanceof PyFloat) return floatRepr(v.value);
  return pyStr(v);
}

/**
 * Python `json.dumps`: with `indent`, `json.dump(..., indent=2, ensure_ascii=False)` as the
 * scripts wrote files; without, the default compact form with `, ` and `: ` and ASCII escapes.
 * A `Map` is a Python dict whose keys keep their insertion order, even ones that look like
 * integers, and need not be strings.
 */
export function pyJson(value: unknown, indent?: number): string {
  const ensureAscii = indent === undefined;
  const key = (k: unknown) => jsonString(typeof k === 'string' ? k : scalarJson(k), ensureAscii);
  const render = (v: unknown, depth: number): string => {
    if (typeof v === 'string') return jsonString(v, ensureAscii);
    if (v instanceof PyFloat || (!Array.isArray(v) && !isDict(v))) return scalarJson(v);
    const entries: string[] = Array.isArray(v)
      ? v.map((x) => render(x, depth + 1))
      : [...(v instanceof Map ? v.entries() : Object.entries(v))].map(
          ([k, x]) => `${key(k)}: ${render(x, depth + 1)}`
        );
    const [open, close] = Array.isArray(v) ? ['[', ']'] : ['{', '}'];
    if (!entries.length) return `${open}${close}`;
    if (indent === undefined) return `${open}${entries.join(', ')}${close}`;
    const pad = ' '.repeat(indent * (depth + 1));
    return `${open}\n${pad}${entries.join(`,\n${pad}`)}\n${' '.repeat(indent * depth)}${close}`;
  };
  return render(value, 0);
}

/** Read a JSON file as untrusted data. */
export function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, 'utf8'));
}

export function writeJsonFile({
  path,
  value,
  trailingNewline = false,
}: {
  path: string;
  value: unknown;
  trailingNewline?: boolean;
}): void {
  writeFileSync(path, pyJson(value, 2) + (trailingNewline ? '\n' : ''), 'utf8');
}

export function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

// ---------------------------------------------------------------- argparse

/** `value` is nargs=None, `flag` is store_true, `many` is nargs='*', `some` is nargs='+'. */
export type OptionKind = 'value' | 'flag' | 'many' | 'some';

export interface OptionSpec {
  flag: string;
  kind: OptionKind;
  int?: boolean;
  required?: boolean;
}

export interface ParserSpec {
  prog: string;
  /** The usage block argparse prints before an error, ending in a newline. */
  usage: string;
  /** The full `--help` text. */
  help: string;
  /** A nargs='+' positional, added before the options. */
  positional?: string;
  options: OptionSpec[];
}

export type ArgValue = string | number | boolean | string[];
export type Args = Map<string, ArgValue>;

type Token =
  | { kind: 'A'; text: string }
  | { kind: '-'; text: string }
  | { kind: 'O'; text: string; option?: string; explicit?: string; sep?: string };

const HELP_FLAGS = ['-h', '--help'];

function classify(spec: ParserSpec, argv: string[]): Token[] {
  const known = [...HELP_FLAGS, ...spec.options.map((o) => o.flag)];
  const tokens: Token[] = [];
  let rest = false;
  for (const text of argv) {
    if (rest) {
      tokens.push({ kind: 'A', text });
      continue;
    }
    if (text === '--') {
      rest = true;
      tokens.push({ kind: '-', text });
      continue;
    }
    if (!text.startsWith('-') || text === '-') {
      tokens.push({ kind: 'A', text });
      continue;
    }
    if (known.includes(text)) {
      tokens.push({ kind: 'O', text, option: text });
      continue;
    }
    const eq = text.indexOf('=');
    const name = eq === -1 ? text : text.slice(0, eq);
    const explicit = eq === -1 ? undefined : text.slice(eq + 1);
    if (explicit !== undefined && known.includes(name)) {
      tokens.push({ kind: 'O', text, option: name, explicit, sep: '=' });
      continue;
    }
    const matches: Token[] = [];
    if (text.startsWith('--')) {
      for (const option of known) {
        if (option.startsWith(name)) {
          matches.push({
            kind: 'O',
            text,
            option,
            explicit,
            sep: explicit === undefined ? '' : '=',
          });
        }
      }
    } else {
      for (const option of known) {
        if (option === text.slice(0, 2)) {
          matches.push({ kind: 'O', text, option, explicit: text.slice(2), sep: '' });
        } else if (option.startsWith(text)) {
          matches.push({ kind: 'O', text, option });
        }
      }
    }
    if (matches.length > 1) {
      const names = matches.map((m) => (m.kind === 'O' ? m.option : '')).join(', ');
      throw new UsageError(`ambiguous option: ${text} could match ${names}`);
    }
    const [match] = matches;
    if (match) tokens.push(match);
    else if (/^-\d+\n?$|^-\d*\.\d+\n?$/.test(text) || text.includes(' ')) {
      tokens.push({ kind: 'A', text });
    } else tokens.push({ kind: 'O', text });
  }
  return tokens;
}

function toInt(flag: string, text: string): number {
  if (!/^\s*[+-]?\d+(_\d+)*\s*$/.test(text)) {
    throw new UsageError(`argument ${flag}: invalid int value: ${repr(text)}`);
  }
  return Number(text.trim().replaceAll('_', ''));
}

/** Parse `argv` the way the Python script's argparse parser did; `null` means `--help`. */
export function parseArgs(spec: ParserSpec, argv: string[]): Args | null {
  const tokens = classify(spec, argv);
  const args: Args = new Map();
  const extras: string[] = [];
  let positionalDone = spec.positional === undefined;
  let i = 0;
  while (i < tokens.length) {
    const token = tokens[i];
    if (token === undefined) break;
    if (token.kind !== 'O') {
      let j = i;
      while (j < tokens.length && tokens[j]?.kind !== 'O') j++;
      const run = tokens.slice(i, j);
      if (!positionalDone && run.some((t) => t.kind === 'A') && spec.positional !== undefined) {
        args.set(
          spec.positional,
          run.filter((t) => t.kind === 'A').map((t) => t.text)
        );
        positionalDone = true;
      } else {
        extras.push(...run.map((t) => t.text));
      }
      i = j;
      continue;
    }
    const flag = token.option;
    if (flag === undefined) {
      extras.push(token.text);
      i++;
      continue;
    }
    if (HELP_FLAGS.includes(flag)) {
      const explicit = token.explicit;
      if (
        explicit !== undefined &&
        (token.sep === '=' || explicit === '' || explicit.startsWith('-'))
      ) {
        throw new UsageError(`argument -h/--help: ignored explicit argument ${repr(explicit)}`);
      }
      return null;
    }
    const option = spec.options.find((o) => o.flag === flag);
    if (option === undefined) throw new Error(`unknown option ${flag}`);
    let next = i + 1;
    if (option.kind === 'flag') {
      if (token.explicit !== undefined) {
        throw new UsageError(`argument ${flag}: ignored explicit argument ${repr(token.explicit)}`);
      }
      args.set(flag, true);
    } else if (token.explicit !== undefined) {
      const value = token.explicit;
      args.set(flag, option.kind === 'value' ? (option.int ? toInt(flag, value) : value) : [value]);
    } else if (option.kind === 'value') {
      const value = tokens[next];
      if (value?.kind !== 'A') throw new UsageError(`argument ${flag}: expected one argument`);
      args.set(flag, option.int ? toInt(flag, value.text) : value.text);
      next++;
    } else {
      const values: string[] = [];
      while (tokens[next]?.kind === 'A') values.push(tokens[next++]?.text ?? '');
      if (option.kind === 'some' && !values.length) {
        throw new UsageError(`argument ${flag}: expected at least one argument`);
      }
      args.set(flag, values);
    }
    i = next;
  }
  const missing = [
    ...(positionalDone || spec.positional === undefined ? [] : [spec.positional]),
    ...spec.options.filter((o) => o.required && !args.has(o.flag)).map((o) => o.flag),
  ];
  if (missing.length) {
    throw new UsageError(`the following arguments are required: ${missing.join(', ')}`);
  }
  if (extras.length) throw new UsageError(`unrecognized arguments: ${extras.join(' ')}`);
  return args;
}

export function argText(args: Args, flag: string): string | undefined {
  const value = args.get(flag);
  return typeof value === 'string' ? value : undefined;
}

export function argTexts(args: Args, flag: string): string[] {
  const value = args.get(flag);
  return Array.isArray(value) ? value : [];
}

export function argFlag(args: Args, name: string): boolean {
  return args.get(name) === true;
}

export function argInt({
  args,
  name,
  fallback,
}: {
  args: Args;
  name: string;
  fallback: number;
}): number {
  const value = args.get(name);
  return typeof value === 'number' ? value : fallback;
}

/**
 * Run a script body and turn its outcome into an exit code: `Failure` prints
 * `<name>: <message>`, `UsageError` prints the usage text, and anything else (a crash in
 * Python) prints one line and exits 1.
 */
export function runMain(name: string, spec: ParserSpec | null, body: () => number | void): number {
  try {
    return body() ?? 0;
  } catch (err) {
    if (err instanceof Failure) {
      process.stderr.write(`${name}: ${err.message}\n`);
      return err.code;
    }
    if (err instanceof UsageError && spec) {
      process.stderr.write(`${spec.usage}${spec.prog}: error: ${err.message}\n`);
      return 2;
    }
    process.stderr.write(
      `${name}: ${err instanceof Error ? `${err.name}: ${err.message}` : String(err)}\n`
    );
    return 1;
  }
}
