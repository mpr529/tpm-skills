import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

function readRenovateConfig() {
  return JSON.parse(readFileSync(join(root, 'renovate.json'), 'utf8'));
}

/** Hardcoded patterns — must stay in sync with .github/workflows/renovate.yaml allowed-commands. */
const ALLOWED_RENOVATE_COMMAND_PATTERNS = new Map([
  ['^pnpm install --frozen-lockfile$', /^pnpm install --frozen-lockfile$/],
  ['^pnpm run format$', /^pnpm run format$/],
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

test('renovate.json syncs devEngines.packageManager.version via JSONata', () => {
  const renovate = readRenovateConfig();
  const devEnginesManager = renovate.customManagers?.find((manager) =>
    manager.matchStrings?.some((query) => query.includes('devEngines.packageManager'))
  );
  assert.ok(devEnginesManager, 'expected a devEngines.packageManager JSONata custom manager');
  assert.equal(devEnginesManager.customType, 'jsonata');
  assert.deepEqual(devEnginesManager.managerFilePatterns, ['/package.json/']);
  const pnpmGroup = renovate.packageRules.find(
    (rule) => rule.matchPackageNames?.includes('pnpm') && rule.groupName === 'pnpm'
  );
  assert.ok(pnpmGroup, 'expected a pnpm groupName packageRule in renovate.json');
});

test('renovate.yaml allowed-commands cover every postUpgradeTasks command', () => {
  const allowed = readAllowedRenovateCommands();
  const commands = collectPostUpgradeCommands(readRenovateConfig());
  assert.ok(commands.length >= 2, 'expected postUpgradeTasks commands in renovate.json');
  for (const command of commands) {
    assert.ok(
      allowed.some((pattern) => pattern.test(command)),
      `renovate.yaml must allow postUpgradeTasks command: ${command}`
    );
  }
});
