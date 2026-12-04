#!/usr/bin/env node
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { readJsonFile, stringAt } from './json-file.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = readJsonFile(join(root, 'package.json'));
const runtimeVersion = stringAt(pkg, 'devEngines', 'runtime', 'version') ?? '';
const match = runtimeVersion.match(/\^?(\d+)/);
if (!match) {
  throw new Error(`Cannot parse Node major from devEngines.runtime.version: ${runtimeVersion}`);
}

const nvmrcPath = join(root, '.nvmrc');
const major = match[1];
writeFileSync(nvmrcPath, `${major}\n`);
