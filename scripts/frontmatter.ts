import { parseDocument } from 'yaml';

export function isMapping(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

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
  return [JSON.parse(JSON.stringify((doc.toJS() as unknown) ?? null)) as unknown, null];
}

export function frontmatterFromParse(
  value: unknown,
  error: string | null
): Record<string, unknown> {
  if (error) throw new Error(`Frontmatter is not valid YAML: ${error}`);
  if (!isMapping(value)) throw new Error('Frontmatter must be a YAML mapping of keys to values');
  return value;
}

export function splitFrontmatter(text: string): [Record<string, unknown> | null, string] {
  const [fmText, body] = splitFrontmatterRaw(text);
  if (fmText === null) return [null, text];
  return [frontmatterFromParse(...loadYaml(fmText)), body];
}
