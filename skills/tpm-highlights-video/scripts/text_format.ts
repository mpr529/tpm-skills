import { readFileSync } from 'node:fs';

import {
  FLOAT_EXPONENT_BIAS,
  FLOAT_MIN_EXPONENT,
  GENERAL_MIN_EXPONENT,
  GENERAL_PRECISION,
} from './core.ts';
import { displayCommand } from './setup.ts';

// --- Python-compatible text and number formatting ----------------------------------------------
// Manifest limits, error text, and argv numbers must match what the Python assembler produced:
// lengths count code points, whitespace is Python's `str.isspace()` set, and `:.Nf` rounds the
// exact binary value half-to-even (6.125 prints "6.12", where `toFixed` gives "6.13").

const LEADING_SPACE = /^[\t\n\v\f\r\x20\x85\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+/;
const TRAILING_SPACE =
  /[\t\n\v\f\r\x20\x85\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+$/;
const SPACE_RUN = /[\t\n\v\f\r\x20\x85\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+/;
const LINE_BREAK = /\r\n|[\n\v\f\r\x85\u2028\u2029]/;

export function strip(text: string): string {
  return text.replace(LEADING_SPACE, '').replace(TRAILING_SPACE, '');
}

/** Python's `str.split()` with no separator. */
export function words(text: string): string[] {
  return text.split(SPACE_RUN).filter(Boolean);
}

/** Python's `str.splitlines()`. */
export function splitLines({
  text,
  keepEnds = false,
}: {
  text: string;
  keepEnds?: boolean;
}): string[] {
  const lines: string[] = [];
  let rest = text;
  while (rest) {
    const match = rest.match(LINE_BREAK);
    if (!match || match.index === undefined) {
      lines.push(rest);
      break;
    }
    const end = match.index + match[0].length;
    lines.push(rest.slice(0, keepEnds ? end : match.index));
    rest = rest.slice(end);
  }
  return lines;
}

export function charCount(text: string): number {
  return Array.from(text).length;
}

const FLOAT_VIEW = new DataView(new ArrayBuffer(8));

/** `|x|` as `digits / 10**scale`, exactly. */
function exactDecimal(x: number): { digits: bigint; scale: number } {
  FLOAT_VIEW.setFloat64(0, Math.abs(x));
  const bits = FLOAT_VIEW.getBigUint64(0);
  const biased = Number((bits >> 52n) & 0x7ffn);
  let mantissa = bits & 0xfffffffffffffn;
  let exponent = FLOAT_MIN_EXPONENT;
  if (biased !== 0) {
    mantissa |= 1n << 52n;
    exponent = biased - FLOAT_EXPONENT_BIAS;
  }
  if (exponent >= 0) return { digits: mantissa << BigInt(exponent), scale: 0 };
  return { digits: mantissa * 5n ** BigInt(-exponent), scale: -exponent };
}

/** `round(|x| * 10**places)`, half to even, on the exact binary value. */
function scaledHalfEven(x: number, places: number): bigint {
  const { digits, scale } = exactDecimal(x);
  if (places >= scale) return digits * 10n ** BigInt(places - scale);
  const divisor = 10n ** BigInt(scale - places);
  const quotient = digits / divisor;
  const twice = (digits % divisor) * 2n;
  if (twice > divisor || (twice === divisor && quotient % 2n === 1n)) return quotient + 1n;
  return quotient;
}

function nonFinite(x: number): string {
  if (Number.isNaN(x)) return 'nan';
  return x > 0 ? 'inf' : '-inf';
}

function sign(x: number): string {
  return x < 0 || Object.is(x, -0) ? '-' : '';
}

/** Python's `f"{x:.{places}f}"`. */
export function fixed(x: number, places: number): string {
  if (!Number.isFinite(x)) return nonFinite(x);
  const digits = scaledHalfEven(x, places)
    .toString()
    .padStart(places + 1, '0');
  const body = places ? `${digits.slice(0, -places)}.${digits.slice(-places)}` : digits;
  return sign(x) + body;
}

/** Python's `round(x, places)` for a float. */
export function pyRound(x: number, places: number): number {
  return Number.isFinite(x) ? Number(fixed(x, places)) : x;
}

/** Python's `f"{x:g}"`: six significant digits, trailing zeros dropped. */
export function general(x: number): string {
  if (!Number.isFinite(x)) return nonFinite(x);
  if (x === 0) return `${sign(x)}0`;
  const precision = GENERAL_PRECISION;
  const { digits: exact, scale } = exactDecimal(x);
  let exponent = exact.toString().length - 1 - scale;
  let digits = scaledHalfEven(x, precision - 1 - exponent);
  if (digits.toString().length > precision) {
    exponent += 1;
    digits = scaledHalfEven(x, precision - 1 - exponent);
  }
  const text = digits.toString();
  if (exponent >= GENERAL_MIN_EXPONENT && exponent < precision) {
    const places = precision - 1 - exponent;
    const padded = text.padStart(places + 1, '0');
    const body = places > 0 ? `${padded.slice(0, -places)}.${padded.slice(-places)}` : padded;
    return sign(x) + (body.includes('.') ? body.replace(/\.?0+$/, '') : body);
  }
  const mantissa = `${text[0]}.${text.slice(1)}`.replace(/\.?0+$/, '');
  const power = `${exponent < 0 ? '-' : '+'}${String(Math.abs(exponent)).padStart(2, '0')}`;
  return `${sign(x)}${mantissa}e${power}`;
}

export function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

const PY_FLOAT = /^[+-]?(?:(?:\d(?:_?\d)*)?\.\d(?:_?\d)*|\d(?:_?\d)*\.?)(?:[eE][+-]?\d(?:_?\d)*)?$/;
const PY_SPECIAL_FLOAT = /^([+-]?)(inf|infinity|nan)$/i;

/** Python's `float(text)`, or `null` where it raises `ValueError`. */
export function parseFloatStrict(text: string): number | null {
  const value = strip(text);
  const special = value.match(PY_SPECIAL_FLOAT);
  if (special) {
    if (special[2]?.toLowerCase() === 'nan') return Number.NaN;
    return special[1] === '-' ? -Infinity : Infinity;
  }
  if (!PY_FLOAT.test(value)) return null;
  return Number(value.replaceAll('_', ''));
}

/** Python's `str(value)` for values that came out of JSON. */
export function pyStr(value: unknown): string {
  if (value === null || value === undefined) return 'None';
  if (value === true) return 'True';
  if (value === false) return 'False';
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return String(value);
  return JSON.stringify(value);
}

/** Python's `repr(text)` for a string. */
export function pyRepr(text: string): string {
  const escaped = text.replaceAll('\\', '\\\\');
  if (text.includes("'") && !text.includes('"')) return `"${escaped}"`;
  return `'${escaped.replaceAll("'", "\\'")}'`;
}

/** Python's truthiness for values that came out of JSON. */
export function truthy(value: unknown): boolean {
  if (Array.isArray(value)) return value.length > 0;
  if (isObject(value)) return Object.keys(value).length > 0;
  return Boolean(value);
}

export type JsonObject = Record<string, unknown>;

export function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Read a UTF-8 text file the way Python's `read_text` does: CRLF and CR become LF. */
export function readText(file: string): string {
  return readFileSync(file, 'utf8').replace(/\r\n?/g, '\n');
}

/** `argv` as a shell line for a message or log, with any registry token masked. */
export function quoteArgv(argv: readonly string[]): string {
  return displayCommand(argv);
}

export function lastLines(text: string, count: number): string[] {
  return splitLines({ text: strip(text) }).slice(-count);
}
