#!/usr/bin/env node
/**
 * Parse YAML documents for the Python validators.
 *
 * Reads a JSON array of YAML strings on stdin and writes a JSON array of
 * `{ "value": ... }` or `{ "error": "..." }` results on stdout, one per input.
 * Uses the `yaml` package (YAML 1.2 core schema, duplicate keys rejected) so a
 * skill that passes CI also loads in Claude Code and Cursor.
 */
import { readFileSync } from 'node:fs';

import { parseDocument } from 'yaml';

const inputs = JSON.parse(readFileSync(0, 'utf8'));
const results = inputs.map((text) => {
  const doc = parseDocument(text, { prettyErrors: false, uniqueKeys: true });
  if (doc.errors.length > 0) {
    return { error: doc.errors.map((err) => err.message).join('; ') };
  }
  return { value: doc.toJS() ?? null };
});
process.stdout.write(JSON.stringify(results));
