#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

interface PackageJson {
  devEngines?: { runtime?: { version?: string } };
}

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as PackageJson;
const runtimeVersion = pkg.devEngines?.runtime?.version ?? '';
const match = runtimeVersion.match(/\^?(\d+)/);
if (!match) {
  throw new Error(`Cannot parse Node major from devEngines.runtime.version: ${runtimeVersion}`);
}

const nvmrcPath = join(root, '.nvmrc');
const major = match[1];
writeFileSync(nvmrcPath, `${major}\n`);
