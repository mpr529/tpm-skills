#!/usr/bin/env node
/**
 * Write .nvmrc major from package.json devEngines.runtime.version.
 * Used by Renovate node group postUpgradeTasks and after manual runtime edits.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const runtimeVersion = pkg.devEngines?.runtime?.version ?? '';
const match = runtimeVersion.match(/\^?(\d+)/);
if (!match) {
  throw new Error(`Cannot parse Node major from devEngines.runtime.version: ${runtimeVersion}`);
}

const nvmrcPath = join(root, '.nvmrc');
const major = match[1];
writeFileSync(nvmrcPath, `${major}\n`);
