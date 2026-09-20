import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { VENDOR_MANIFEST_SKILLS } from './vendor-manifest-skills.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

function readRenovateConfig() {
  return JSON.parse(readFileSync(join(root, 'renovate.json'), 'utf8'));
}

/** Hardcoded patterns — must stay in sync with .github/workflows/renovate.yaml allowed-commands. */
const ALLOWED_RENOVATE_COMMAND_PATTERNS = new Map([
  ['^pnpm install --frozen-lockfile$', /^pnpm install --frozen-lockfile$/],
  ['^pnpm run format$', /^pnpm run format$/],
  ['^pnpm run vendor:tpm-visualize-mermaid$', /^pnpm run vendor:tpm-visualize-mermaid$/],
]);

function readAllowedRenovateCommands() {
  const workflow = readFileSync(join(root, '.github/workflows/renovate.yaml'), 'utf8');
  const block = workflow.match(/allowed-commands:\s*\|\s*\n((?: {8}.+\n?)+)/);
  assert.ok(block, 'expected allowed-commands block in renovate.yaml');
  const lines = block[1]
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  assert.deepEqual(lines, [...ALLOWED_RENOVATE_COMMAND_PATTERNS.keys()]);
  return [...ALLOWED_RENOVATE_COMMAND_PATTERNS.values()];
}

function collectPostUpgradeCommands(config) {
  const commands = new Set();
  for (const rule of config.packageRules ?? []) {
    for (const command of rule.postUpgradeTasks?.commands ?? []) {
      commands.add(command);
    }
  }
  return [...commands];
}

test('renovate vendor postUpgradeTasks cover tpm-visualize mermaid outputs', () => {
  const renovate = readRenovateConfig();
  const visualize = VENDOR_MANIFEST_SKILLS.find((entry) => entry.skill === 'tpm-visualize');
  assert.ok(visualize, 'expected tpm-visualize in vendor-manifest skill registry');

  const vendorRule = renovate.packageRules.find((rule) =>
    rule.postUpgradeTasks?.commands?.includes(visualize.rebuildCommand)
  );
  assert.ok(vendorRule, 'expected a mermaid vendor packageRule in renovate.json');
  assert.ok(vendorRule.matchPackageNames.includes('mermaid'));
  assert.deepEqual(vendorRule.postUpgradeTasks.fileFilters, [
    'skills/tpm-visualize/vendor-manifest.json',
    'skills/tpm-visualize/references/vendor/**',
    'skills/tpm-visualize/references/third_party_notices.md',
  ]);
  assert.deepEqual(
    vendorRule.postUpgradeTasks.fileFilters.sort(),
    visualize.gitDiffPaths
      .map((path) => (path.endsWith('/references/vendor') ? `${path}/**` : path))
      .sort()
  );
});

test('renovate.yaml allowed-commands cover every postUpgradeTasks command', () => {
  const allowed = readAllowedRenovateCommands();
  const commands = collectPostUpgradeCommands(readRenovateConfig());
  assert.ok(commands.length >= 3, 'expected postUpgradeTasks commands in renovate.json');
  for (const command of commands) {
    assert.ok(
      allowed.some((pattern) => pattern.test(command)),
      `renovate.yaml must allow postUpgradeTasks command: ${command}`
    );
  }
});

test('package.json exposes vendor:tpm-visualize-mermaid for Renovate postUpgradeTasks', () => {
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  assert.equal(
    pkg.scripts['vendor:tpm-visualize-mermaid'],
    'node scripts/vendor-tpm-visualize-mermaid.mjs'
  );
});
