#!/usr/bin/env node
import { readFileSync } from 'node:fs';

import { parseDocument } from 'yaml';

const inputs = JSON.parse(readFileSync(0, 'utf8')) as string[];
const results = inputs.map((text) => {
  const doc = parseDocument(text, { prettyErrors: false, uniqueKeys: true });
  if (doc.errors.length > 0) {
    return { error: doc.errors.map((err) => err.message).join('; ') };
  }
  return { value: (doc.toJS() as unknown) ?? null };
});
process.stdout.write(JSON.stringify(results));
