import { parseDocument } from 'yaml';

import { isRecord } from './json-file.ts';

export function splitFrontmatterRaw(text: string): [string | null, string] {
  if (!text.startsWith('---')) return [null, text];
  const rest = text.slice(3).replace(/^\n+/, '');
  for (const separator of ['\n---\n', '\r\n---\r\n', '\n---', '\r\n---']) {
    const index = rest.indexOf(separator);
    if (index !== -1) return [rest.slice(0, index), rest.slice(index + separator.length)];
  }
  return [null, text];
}

/** Parse YAML into plain JSON values; `[value, null]` or `[null, error message]`. */
export function loadYaml(text: string): [unknown, string | null] {
  const doc = parseDocument(text, { prettyErrors: false, uniqueKeys: true });
  if (doc.errors.length) return [null, doc.errors.map((err) => err.message).join('; ')];
  // The JSON round trip matches what the validator always saw: `.inf` and `.nan` become null.
  const plain: unknown = doc.toJS();
  const roundTripped: unknown = JSON.parse(JSON.stringify(plain ?? null));
  return [roundTripped, null];
}

export function frontmatterFromParse(
  value: unknown,
  error: string | null
): Record<string, unknown> {
  if (error) throw new Error(`Frontmatter is not valid YAML: ${error}`);
  if (!isRecord(value)) throw new Error('Frontmatter must be a YAML mapping of keys to values');
  return value;
}

export function splitFrontmatter(text: string): [Record<string, unknown> | null, string] {
  const [fmText, body] = splitFrontmatterRaw(text);
  if (fmText === null) return [null, text];
  return [frontmatterFromParse(...loadYaml(fmText)), body];
}
