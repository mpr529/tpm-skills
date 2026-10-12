import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { VENDOR_MANIFEST_SKILLS } from './vendor-manifest-skills.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

const DEV_ENGINES_PACKAGE_MANAGER_JSONATA =
  'devEngines.packageManager ? [{ "depName": devEngines.packageManager.name, "currentValue": devEngines.packageManager.version, "datasource": "npm", "versioning": "npm" }] : []';

const DEV_ENGINES_RUNTIME_JSONATA =
  'devEngines.runtime ? [{ "depName": devEngines.runtime.name, "currentValue": devEngines.runtime.version, "datasource": "node-version", "versioning": "node" }] : []';

const ENGINES_NODE_JSONATA =
  'engines.node ? [{ "depName": "node", "currentValue": engines.node, "datasource": "node-version", "versioning": "node" }] : []';

const PNPM_SEMVER_RE = /^\d+\.\d+\.\d+$/;

const NODE_RANGE_RE = /^\^?\d+\.\d+\.\d+$/;

function jsonataManager(renovate, matchSubstring) {
  return renovate.customManagers?.find((manager) =>
    manager.matchStrings?.some((entry) => entry.includes(matchSubstring))
  );
}

function majorFromNodeRange(range) {
  const match = range.match(/\^?(\d+)/);
  assert.ok(match, `expected Node semver range: ${range}`);
  return match[1];
}

function readRenovateConfig() {
  return JSON.parse(readFileSync(join(root, 'renovate.json'), 'utf8'));
}

/** Static commands plus one rebuild per vendored skill — must match renovate.yaml allowed-commands. */
const STATIC_ALLOWED_COMMANDS = [
  '^pnpm install --frozen-lockfile$',
  '^pnpm run renovate:lockfile$',
  '^pnpm run format$',
  '^pnpm run sync:nvmrc$',
];

function expectedAllowedCommands() {
  return [
    ...STATIC_ALLOWED_COMMANDS,
    ...VENDOR_MANIFEST_SKILLS.map((entry) => `^${entry.rebuildCommand}$`),
    '^pnpm run bump:hyperframes-skill$',
    '^pnpm run bump:oxfmt-skills$',
  ];
}

function readAllowedRenovateCommands() {
  const workflow = readFileSync(join(root, '.github/workflows/renovate.yaml'), 'utf8');
  const block = workflow.match(/allowed-commands:\s*\|\s*\n((?: {8}.+\n?)+)/);
  assert.ok(block, 'expected allowed-commands block in renovate.yaml');
  const lines = block[1]
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  assert.deepEqual(lines, expectedAllowedCommands());
  return lines;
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

function renovateFileFilters(entry) {
  return entry.gitDiffPaths.map((path) =>
    path.endsWith(`/${entry.vendorRoot}`) || path === entry.vendorRoot ? `${path}/**` : path
  );
}

test('renovate vendor postUpgradeTasks cover every VENDOR_MANIFEST_SKILLS entry', () => {
  const renovate = readRenovateConfig();
  assert.ok(VENDOR_MANIFEST_SKILLS.length >= 1, 'expected at least one vendored skill');

  for (const entry of VENDOR_MANIFEST_SKILLS) {
    assert.ok(
      Array.isArray(entry.matchPackageNames) && entry.matchPackageNames.length > 0,
      `${entry.skill}: registry entry must declare matchPackageNames for Renovate`
    );

    const vendorRule = renovate.packageRules.find(
      (rule) =>
        rule.matchPackageNames && rule.postUpgradeTasks?.commands?.includes(entry.rebuildCommand)
    );
    assert.ok(
      vendorRule,
      `${entry.skill}: expected a vendor packageRule in renovate.json for ${entry.rebuildCommand}`
    );
    for (const name of entry.matchPackageNames) {
      assert.ok(
        vendorRule.matchPackageNames?.includes(name),
        `${entry.skill}: renovate packageRule must match ${name}`
      );
    }
    assert.deepEqual(
      vendorRule.postUpgradeTasks.fileFilters.sort(),
      renovateFileFilters(entry).sort()
    );
  }
});

test('renovate.json syncs devEngines.packageManager.version via JSONata', () => {
  const renovate = readRenovateConfig();
  const devEnginesManager = jsonataManager(renovate, 'devEngines.packageManager');
  assert.ok(devEnginesManager, 'expected a devEngines.packageManager JSONata custom manager');
  assert.equal(devEnginesManager.customType, 'jsonata');
  assert.deepEqual(devEnginesManager.managerFilePatterns, ['/package.json/']);
  assert.deepEqual(devEnginesManager.matchStrings, [DEV_ENGINES_PACKAGE_MANAGER_JSONATA]);

  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  assert.equal(pkg.devEngines?.packageManager?.name, 'pnpm');
  assert.match(pkg.devEngines?.packageManager?.version ?? '', PNPM_SEMVER_RE);
  assert.equal(
    pkg.packageManager,
    `pnpm@${pkg.devEngines.packageManager.version}`,
    'packageManager should match devEngines.packageManager.version'
  );

  const pnpmGroup = renovate.packageRules.find(
    (rule) => rule.matchPackageNames?.includes('pnpm') && rule.groupName === 'pnpm'
  );
  assert.ok(pnpmGroup, 'expected a pnpm groupName packageRule in renovate.json');
});

test('renovate.json syncs devEngines.runtime.version via JSONata', () => {
  const renovate = readRenovateConfig();
  const runtimeManager = jsonataManager(renovate, 'devEngines.runtime');
  assert.ok(runtimeManager, 'expected a devEngines.runtime JSONata custom manager');
  assert.equal(runtimeManager.customType, 'jsonata');
  assert.deepEqual(runtimeManager.managerFilePatterns, ['/package.json/']);
  assert.deepEqual(runtimeManager.matchStrings, [DEV_ENGINES_RUNTIME_JSONATA]);

  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  assert.equal(pkg.devEngines?.runtime?.name, 'node');
  const runtimeVersion = pkg.devEngines?.runtime?.version ?? '';
  assert.match(runtimeVersion, NODE_RANGE_RE);
  assert.equal(
    pkg.engines?.node,
    runtimeVersion,
    'engines.node should match devEngines.runtime.version'
  );

  const enginesManager = jsonataManager(renovate, 'engines.node');
  assert.ok(enginesManager, 'expected an engines.node JSONata custom manager');
  assert.equal(enginesManager.customType, 'jsonata');
  assert.deepEqual(enginesManager.managerFilePatterns, ['/package.json/']);
  assert.deepEqual(enginesManager.matchStrings, [ENGINES_NODE_JSONATA]);

  const nvmrc = readFileSync(join(root, '.nvmrc'), 'utf8').trim();
  assert.equal(
    nvmrc.split('\n')[0],
    majorFromNodeRange(runtimeVersion),
    '.nvmrc major should match devEngines.runtime'
  );

  const nodeGroup = renovate.packageRules.find(
    (rule) => rule.matchPackageNames?.includes('node') && rule.groupName === 'node'
  );
  assert.ok(nodeGroup, 'expected a node groupName packageRule in renovate.json');
  assert.equal(nodeGroup.description, 'One PR for devEngines.runtime + engines.node bumps');
  assert.deepEqual(nodeGroup.postUpgradeTasks, {
    commands: ['pnpm run sync:nvmrc'],
    fileFilters: ['.nvmrc', 'package.json'],
    executionMode: 'update',
  });
});

test('renovate lock file maintenance runs on the Renovate cron day and rebuilds every vendor bundle', () => {
  const renovate = readRenovateConfig();
  assert.equal(renovate.lockFileMaintenance?.enabled, true);
  const workflow = readFileSync(join(root, '.github/workflows/renovate.yaml'), 'utf8');
  // The workflow only runs Saturdays; Renovate's default Monday schedule would never fire.
  assert.match(workflow, /cron: '0 0 \* \* 6'/);
  // Pin UTC so Saturday 00:00 UTC is not Friday evening in a preset timezone.
  assert.equal(renovate.timezone, 'UTC');
  assert.deepEqual(renovate.lockFileMaintenance.schedule, ['* * * * 6']);
  // A lock refresh has no release timestamp, so Renovate's stability-days check would stay
  // pending forever. pnpm minimumReleaseAge and uv exclude-newer enforce the age instead.
  assert.equal(renovate.lockFileMaintenance.minimumReleaseAge, null);

  const rule = renovate.packageRules.find((candidate) =>
    candidate.matchUpdateTypes?.includes('lockFileMaintenance')
  );
  assert.ok(rule, 'expected a lockFileMaintenance packageRule in renovate.json');
  assert.deepEqual(rule.postUpgradeTasks, {
    commands: [
      'pnpm install --frozen-lockfile',
      ...VENDOR_MANIFEST_SKILLS.map((entry) => entry.rebuildCommand),
    ],
    fileFilters: VENDOR_MANIFEST_SKILLS.flatMap(renovateFileFilters),
    executionMode: 'update',
  });
});

test('renovate.yaml allowed-commands cover every postUpgradeTasks command', () => {
  const allowed = readAllowedRenovateCommands();
  const commands = collectPostUpgradeCommands(readRenovateConfig());
  assert.ok(commands.length >= 3, 'expected postUpgradeTasks commands in renovate.json');
  for (const command of commands) {
    assert.ok(
      allowed.includes(`^${command}$`),
      `renovate.yaml must allow postUpgradeTasks command: ${command}`
    );
  }
});

function pypiProdUrlFromPyproject(pyproject) {
  const match = pyproject.match(/name = "pypi-prod"\s*\nurl = "([^"]+)"/);
  assert.ok(match, 'expected pypi-prod index url in .github/pyproject.toml');
  return match[1];
}

function requestsPinFromPyproject(pyproject) {
  const match = pyproject.match(/"requests==(\d+\.\d+\.\d+)"/);
  assert.ok(match, 'expected a pinned requests==x.y.z dependency in .github/pyproject.toml');
  return match[1];
}

test('github Python scripts pin requests via pep621 uv project', () => {
  const pyproject = readFileSync(join(root, '.github/pyproject.toml'), 'utf8');
  const pypiProdUrl = pypiProdUrlFromPyproject(pyproject);
  const requestsVersion = requestsPinFromPyproject(pyproject);
  assert.match(pyproject, /exclude-newer\s*=\s*"7 days"/);
  assert.match(pyproject, /name\s*=\s*"pypi-prod"/);
  assert.match(
    pyproject,
    new RegExp(`url\\s*=\\s*"${pypiProdUrl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`)
  );
  assert.doesNotMatch(
    pyproject,
    /^\s*default\s*=\s*true\s*$/m,
    'pypi-prod must not be a pyproject default; CI sets UV_DEFAULT_INDEX'
  );

  const lock = readFileSync(join(root, '.github/uv.lock'), 'utf8');
  assert.match(lock, /name = "requests"/);
  assert.match(lock, new RegExp(`version = "${requestsVersion}"`));
  assert.match(lock, /pypi-prod/);

  assert.equal(existsSync(join(root, '.github/requirements.txt')), false);

  for (const workflow of ['jira.yml', 'pr-review-digest.yml']) {
    const yaml = readFileSync(join(root, '.github/workflows', workflow), 'utf8');
    assert.match(yaml, /uv sync --frozen/);
    assert.doesNotMatch(yaml, /pip install.*requests/);
  }
  const runner = readFileSync(join(root, 'scripts/run-github-python-tests.sh'), 'utf8');
  assert.match(runner, /pyproject\.toml/);
  assert.doesNotMatch(
    runner,
    new RegExp(pypiProdUrl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
    'run-github-python-tests.sh must read pypi-prod url from pyproject.toml, not hardcode it'
  );
  assert.match(runner, /uv sync --frozen/);
  assert.match(runner, /uv run/);
  assert.doesNotMatch(runner, /pip install.*requests/);
  assert.doesNotMatch(runner, /python3 -m pip/);

  const ci = readFileSync(join(root, '.github/workflows/ci.yml'), 'utf8');
  const additional = ci.match(/additional-checks:\s*\|\s*\n((?: {8}.+\n)+)/);
  assert.ok(additional, 'expected additional-checks block in ci.yml');
  assert.doesNotMatch(
    additional[1],
    /run-github-python-tests/,
    'Node PATH in additional-checks has no pip; Python tests need setup-uv'
  );
  assert.match(ci, /astral-sh\/setup-uv/);
  assert.match(ci, /run-github-python-tests\.sh/);
});

test('pnpm-workspace.yaml pins configDependencies as a plain semver (ADR 18)', () => {
  const yaml = readFileSync(join(root, 'pnpm-workspace.yaml'), 'utf8');
  assert.match(
    yaml,
    /^ {2}'@workiva\/pnpm-plugin-config': \d+\.\d+\.\d+$/m,
    'gha-renovate jsonata manager expects an inline version, not a +sha512 suffix'
  );
  assert.doesNotMatch(yaml, /\+sha512-/);
});

test('renovate refreshes pnpm-lock.yaml after @workiva/pnpm-plugin-config bumps', () => {
  const renovate = readRenovateConfig();
  const rule = renovate.packageRules.find((candidate) =>
    candidate.matchPackageNames?.includes('@workiva/pnpm-plugin-config')
  );
  assert.ok(rule, 'expected a @workiva/pnpm-plugin-config packageRule in renovate.json');
  assert.deepEqual(rule.matchFileNames, ['pnpm-workspace.yaml']);
  assert.deepEqual(rule.postUpgradeTasks, {
    commands: ['pnpm run renovate:lockfile'],
    fileFilters: ['pnpm-lock.yaml'],
    executionMode: 'update',
  });
});

test('renovate patch-bumps tpm-highlights-video when the HyperFrames pin changes', () => {
  const renovate = readRenovateConfig();
  const rule = renovate.packageRules.find((candidate) =>
    candidate.matchPackageNames?.includes('hyperframes')
  );
  assert.ok(rule, 'expected a hyperframes packageRule in renovate.json');
  assert.deepEqual(rule.postUpgradeTasks, {
    commands: ['pnpm run bump:hyperframes-skill'],
    fileFilters: [
      'skills/tpm-highlights-video/SKILL.md',
      'skills/tpm-highlights-video/process-reference.md',
    ],
    executionMode: 'update',
  });
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  assert.equal(pkg.scripts['bump:hyperframes-skill'], 'node scripts/bump-hyperframes-skill.mjs');
});

test('renovate reformats and patch-bumps touched skills after Oxfmt bumps', () => {
  const renovate = readRenovateConfig();
  const rule = renovate.packageRules.find((candidate) =>
    candidate.matchPackageNames?.includes('oxfmt')
  );
  assert.ok(rule, 'expected an oxfmt packageRule in renovate.json');
  assert.deepEqual(rule.postUpgradeTasks.commands, [
    'pnpm install --frozen-lockfile',
    'pnpm run format',
    'pnpm run bump:oxfmt-skills',
  ]);
  // Format and bump outputs (SKILL.md, process-reference.md) must survive the filter.
  assert.ok(rule.postUpgradeTasks.fileFilters.includes('**/*.{js,mjs,md,yml,yaml}'));
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  assert.equal(pkg.scripts['bump:oxfmt-skills'], 'node scripts/bump-oxfmt-skills.mjs');
});

test('package.json exposes sync:nvmrc for Renovate node postUpgradeTasks', () => {
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  assert.equal(pkg.scripts['sync:nvmrc'], 'node scripts/sync-nvmrc.mjs');
});

test('package.json exposes renovate:lockfile for Renovate postUpgradeTasks', () => {
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  assert.equal(pkg.scripts['renovate:lockfile'], 'pnpm install --no-frozen-lockfile');
});

test('package.json exposes a rebuild script for every VENDOR_MANIFEST_SKILLS entry', () => {
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  for (const entry of VENDOR_MANIFEST_SKILLS) {
    const scriptName = entry.rebuildCommand.replace(/^pnpm run /, '');
    assert.equal(
      pkg.scripts[scriptName],
      `node ${entry.vendorScript}`,
      `${entry.skill}: package.json scripts.${scriptName} must run ${entry.vendorScript}`
    );
  }
});

test('every skills/*/references/vendor directory is registered in VENDOR_MANIFEST_SKILLS', () => {
  const skillsDir = join(root, 'skills');
  const vendored = readdirSync(skillsDir)
    .filter((skill) => existsSync(join(skillsDir, skill, 'references', 'vendor')))
    .sort();
  const registered = VENDOR_MANIFEST_SKILLS.filter(
    (entry) => entry.vendorRoot === 'references/vendor'
  )
    .map((entry) => entry.skill)
    .sort();
  assert.deepEqual(vendored, registered);
});
