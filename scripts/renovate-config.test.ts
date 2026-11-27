import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { hyperframesPin } from './bump-skill-release.ts';
import { VENDOR_BUNDLES, VENDOR_COMMAND, targetPaths, vendorTargets } from './vendor-bundles.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

interface PostUpgradeTasks {
  commands?: string[];
  fileFilters?: string[];
  executionMode?: string;
}

interface PackageRule {
  description?: string;
  groupName?: string;
  matchDatasources?: string[];
  matchFileNames?: string[];
  matchManagers?: string[];
  matchPackageNames?: string[];
  matchUpdateTypes?: string[];
  minimumReleaseAge?: string;
  postUpgradeTasks?: PostUpgradeTasks;
}

interface CustomManager {
  customType?: string;
  datasourceTemplate?: string;
  depNameTemplate?: string;
  managerFilePatterns?: string[];
  matchStrings?: string[];
}

interface RenovateConfig {
  customManagers?: CustomManager[];
  lockFileMaintenance?: {
    enabled?: boolean;
    minimumReleaseAge?: string | null;
    schedule?: string[];
  };
  minimumReleaseAge?: string;
  packageRules: PackageRule[];
  timezone?: string;
}

interface PackageJson {
  packageManager?: string;
  engines?: { node?: string };
  devEngines?: {
    packageManager?: { name?: string; version?: string };
    runtime?: { name?: string; version?: string };
  };
  scripts: Record<string, string>;
}

function readPackageJson(): PackageJson {
  return JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as PackageJson;
}

const DEV_ENGINES_PACKAGE_MANAGER_JSONATA =
  'devEngines.packageManager ? [{ "depName": devEngines.packageManager.name, "currentValue": devEngines.packageManager.version, "datasource": "npm", "versioning": "npm" }] : []';

const DEV_ENGINES_RUNTIME_JSONATA =
  'devEngines.runtime ? [{ "depName": devEngines.runtime.name, "currentValue": devEngines.runtime.version, "datasource": "node-version", "versioning": "node" }] : []';

const ENGINES_NODE_JSONATA =
  'engines.node ? [{ "depName": "node", "currentValue": engines.node, "datasource": "node-version", "versioning": "node" }] : []';

const PNPM_SEMVER_RE = /^\d+\.\d+\.\d+$/;

const NODE_RANGE_RE = /^\^?\d+\.\d+\.\d+$/;

function jsonataManager(
  renovate: RenovateConfig,
  matchSubstring: string
): CustomManager | undefined {
  return renovate.customManagers?.find((manager) =>
    manager.matchStrings?.some((entry) => entry.includes(matchSubstring))
  );
}

function majorFromNodeRange(range: string): string | undefined {
  const match = range.match(/\^?(\d+)/);
  assert.ok(match, `expected Node semver range: ${range}`);
  return match[1];
}

function readRenovateConfig(): RenovateConfig {
  return JSON.parse(readFileSync(join(root, 'renovate.json'), 'utf8')) as RenovateConfig;
}

const STATIC_ALLOWED_COMMANDS = [
  '^pnpm install --frozen-lockfile$',
  '^pnpm run renovate:lockfile$',
  '^pnpm run format$',
  '^pnpm run sync:nvmrc$',
];

function expectedAllowedCommands(): string[] {
  return [
    ...STATIC_ALLOWED_COMMANDS,
    `^${VENDOR_COMMAND}$`,
    '^pnpm run bump:hyperframes-skill$',
    '^pnpm run bump:oxfmt-skills$',
  ];
}

function readAllowedRenovateCommands(): string[] {
  const workflow = readFileSync(join(root, '.github/workflows/renovate.yaml'), 'utf8');
  const block = workflow.match(/allowed-commands:\s*\|\s*\n((?: {8}.+\n?)+)/);
  assert.ok(block, 'expected allowed-commands block in renovate.yaml');
  const lines = (block[1] ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  assert.deepEqual(lines, expectedAllowedCommands());
  return lines;
}

function collectPostUpgradeCommands(config: RenovateConfig): string[] {
  const commands = new Set<string>();
  for (const rule of config.packageRules ?? []) {
    for (const command of rule.postUpgradeTasks?.commands ?? []) {
      commands.add(command);
    }
  }
  return [...commands];
}

const VENDOR_TASKS = {
  commands: ['pnpm install --frozen-lockfile', VENDOR_COMMAND],
  fileFilters: vendorTargets()
    .flatMap(targetPaths)
    .map((path) => (path.endsWith('/references/vendor') ? `${path}/**` : path)),
  executionMode: 'update',
};

test('one renovate packageRule rebuilds every vendor bundle after a vendored package bump', () => {
  const renovate = readRenovateConfig();
  const packages = VENDOR_BUNDLES.flatMap((bundle) => bundle.matchPackageNames);
  const rules = renovate.packageRules.filter((rule) =>
    rule.postUpgradeTasks?.commands?.includes(VENDOR_COMMAND)
  );
  const packageRule = rules.find((rule) => rule.matchPackageNames);
  assert.ok(packageRule, `expected a packageRule that runs ${VENDOR_COMMAND}`);
  assert.deepEqual([...(packageRule.matchPackageNames ?? [])].sort(), [...packages].sort());
  assert.deepEqual(packageRule.matchFileNames, ['package.json']);
  assert.deepEqual(packageRule.postUpgradeTasks, VENDOR_TASKS);
});

test('renovate.json syncs devEngines.packageManager.version via JSONata', () => {
  const renovate = readRenovateConfig();
  const devEnginesManager = jsonataManager(renovate, 'devEngines.packageManager');
  assert.ok(devEnginesManager, 'expected a devEngines.packageManager JSONata custom manager');
  assert.equal(devEnginesManager.customType, 'jsonata');
  assert.deepEqual(devEnginesManager.managerFilePatterns, ['/package.json/']);
  assert.deepEqual(devEnginesManager.matchStrings, [DEV_ENGINES_PACKAGE_MANAGER_JSONATA]);

  const pkg = readPackageJson();
  assert.equal(pkg.devEngines?.packageManager?.name, 'pnpm');
  assert.match(pkg.devEngines?.packageManager?.version ?? '', PNPM_SEMVER_RE);
  assert.equal(
    pkg.packageManager,
    `pnpm@${pkg.devEngines?.packageManager?.version}`,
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

  const pkg = readPackageJson();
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

test('renovate holds every package for 7 days, including the pnpm plugin', () => {
  const renovate = readRenovateConfig();
  assert.equal(renovate.minimumReleaseAge, '7 days');
  const rules = renovate.packageRules.filter((rule) => rule.minimumReleaseAge);
  const pluginRule = rules.find((rule) =>
    rule.matchPackageNames?.includes('@workiva/pnpm-plugin-config')
  );
  assert.ok(pluginRule, 'expected a minimumReleaseAge packageRule for @workiva/pnpm-plugin-config');
  assert.equal(pluginRule.minimumReleaseAge, '7 days');
  assert.deepEqual(pluginRule.matchFileNames, ['pnpm-workspace.yaml']);
  assert.equal(pluginRule.matchManagers, undefined);
  assert.equal(pluginRule.matchDatasources, undefined);
  assert.deepEqual(
    rules.filter((rule) => !rule.matchPackageNames?.length),
    [],
    'no other packageRule may shorten or lengthen the 7 day cooldown'
  );
});

test('pnpm, uv, and Renovate use the same 7 day dependency cooldown', () => {
  const pyproject = readFileSync(join(root, '.github/pyproject.toml'), 'utf8');
  assert.match(pyproject, /exclude-newer\s*=\s*"7 days"/);
  const pnpmfile = readFileSync(join(root, '.pnpmfile.mjs'), 'utf8');
  assert.match(pnpmfile, /MINIMUM_RELEASE_AGE_MINUTES\s*=\s*7 \* 24 \* 60/);
  assert.match(pnpmfile, /config\.minimumReleaseAge\s*=\s*MINIMUM_RELEASE_AGE_MINUTES/);
  const workspace = readFileSync(join(root, 'pnpm-workspace.yaml'), 'utf8');
  assert.doesNotMatch(workspace, /minimumReleaseAge/);
});

test('renovate lock file maintenance runs on the Renovate cron day and rebuilds every vendor bundle', () => {
  const renovate = readRenovateConfig();
  assert.equal(renovate.lockFileMaintenance?.enabled, true);
  const workflow = readFileSync(join(root, '.github/workflows/renovate.yaml'), 'utf8');
  assert.match(workflow, /cron: '0 0 \* \* 6'/);
  assert.equal(renovate.timezone, 'UTC');
  assert.deepEqual(renovate.lockFileMaintenance?.schedule, ['* * * * 6']);
  // A lock refresh has no release timestamp, so Renovate's stability-days check would stay
  // pending forever. pnpm minimumReleaseAge and uv exclude-newer enforce the age instead.
  assert.equal(renovate.lockFileMaintenance?.minimumReleaseAge, null);

  const rule = renovate.packageRules.find((candidate) =>
    candidate.matchUpdateTypes?.includes('lockFileMaintenance')
  );
  assert.ok(rule, 'expected a lockFileMaintenance packageRule in renovate.json');
  assert.deepEqual(rule.postUpgradeTasks, VENDOR_TASKS);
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

function pypiProdUrlFromPyproject(pyproject: string): string {
  const match = pyproject.match(/name = "pypi-prod"\s*\nurl = "([^"]+)"/);
  assert.ok(match, 'expected pypi-prod index url in .github/pyproject.toml');
  return match[1] ?? '';
}

function requestsPinFromPyproject(pyproject: string): string {
  const match = pyproject.match(/"requests==(\d+\.\d+\.\d+)"/);
  assert.ok(match, 'expected a pinned requests==x.y.z dependency in .github/pyproject.toml');
  return match[1] ?? '';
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

  const jiraWorkflow = readFileSync(join(root, '.github/workflows/jira.yml'), 'utf8');
  assert.match(jiraWorkflow, /uv sync --frozen/);
  assert.doesNotMatch(jiraWorkflow, /pip install.*requests/);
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
    additional[1] ?? '',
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
  const pkg = readPackageJson();
  assert.equal(pkg.scripts['bump:hyperframes-skill'], 'node scripts/bump-hyperframes-skill.ts');
});

test('renovate finds the HyperFrames pin in assemble.ts', () => {
  const renovate = readRenovateConfig();
  const manager = renovate.customManagers?.find(
    (candidate) => candidate.depNameTemplate === 'hyperframes'
  );
  assert.ok(manager, 'expected a hyperframes custom manager in renovate.json');
  assert.deepEqual(manager.managerFilePatterns, [
    '/^skills/tpm-highlights-video/scripts/assemble\\.ts$/',
  ]);
  assert.deepEqual(manager.matchStrings, [
    "^export const HYPERFRAMES_VERSION = '(?<currentValue>[^']+)';",
  ]);
  assert.equal(manager.datasourceTemplate, 'npm');
  const assemble = readFileSync(
    join(root, 'skills/tpm-highlights-video/scripts/assemble.ts'),
    'utf8'
  );
  const pins = [
    ...assemble.matchAll(/^export const HYPERFRAMES_VERSION = '(?<currentValue>[^']+)';/gm),
  ];
  assert.equal(pins.length, 1);
  assert.equal(pins[0]?.groups?.['currentValue'], hyperframesPin(assemble));
  assert.match(hyperframesPin(assemble), PNPM_SEMVER_RE);
});

test('renovate reformats and patch-bumps touched skills after Oxfmt bumps', () => {
  const renovate = readRenovateConfig();
  const rule = renovate.packageRules.find((candidate) =>
    candidate.matchPackageNames?.includes('oxfmt')
  );
  assert.ok(rule, 'expected an oxfmt packageRule in renovate.json');
  assert.deepEqual(rule.postUpgradeTasks?.commands, [
    'pnpm install --frozen-lockfile',
    'pnpm run format',
    'pnpm run bump:oxfmt-skills',
  ]);
  assert.ok(rule.postUpgradeTasks?.fileFilters?.includes('**/*.{js,mjs,ts,md,yml,yaml}'));
  const pkg = readPackageJson();
  assert.equal(pkg.scripts['bump:oxfmt-skills'], 'node scripts/bump-oxfmt-skills.ts');
});

test('package.json exposes sync:nvmrc for Renovate node postUpgradeTasks', () => {
  const pkg = readPackageJson();
  assert.equal(pkg.scripts['sync:nvmrc'], 'node scripts/sync-nvmrc.ts');
});

test('package.json exposes renovate:lockfile for Renovate postUpgradeTasks', () => {
  const pkg = readPackageJson();
  assert.equal(pkg.scripts['renovate:lockfile'], 'pnpm install --no-frozen-lockfile');
});

test('package.json exposes one vendor script that runs every registered bundle', () => {
  const pkg = readPackageJson();
  assert.equal(VENDOR_COMMAND, 'pnpm run vendor');
  assert.equal(pkg.scripts['vendor'], 'node scripts/vendor.ts');
  for (const { bundle, vendorScript } of VENDOR_BUNDLES) {
    assert.ok(existsSync(join(root, vendorScript)), `${bundle}: missing ${vendorScript}`);
  }
});

test('every skills/*/references/vendor directory is registered in VENDOR_BUNDLES', () => {
  const skillsDir = join(root, 'skills');
  const vendored = readdirSync(skillsDir)
    .filter((skill) => existsSync(join(skillsDir, skill, 'references', 'vendor')))
    .sort();
  const registered = vendorTargets()
    .map(({ skill }) => skill)
    .sort();
  assert.deepEqual(vendored, registered);
});

test('renovate bumps the Ruff and zizmor pins everywhere they are written', () => {
  const renovate = readRenovateConfig();
  const ruff = jsonataManager(renovate, 'RUFF_VERSION');
  assert.ok(ruff, 'expected a regex manager for RUFF_VERSION');
  assert.deepEqual(ruff.managerFilePatterns, ['/^scripts/lint-python\\.sh$/']);
  assert.match(
    readFileSync(join(root, 'scripts/lint-python.sh'), 'utf8'),
    /^RUFF_VERSION="\d+\.\d+\.\d+"$/m
  );

  const zizmor = jsonataManager(renovate, 'zizmor@');
  assert.ok(zizmor, 'expected a regex manager for zizmor');
  const ci = readFileSync(join(root, '.github/workflows/ci.yml'), 'utf8');
  const policy = readFileSync(join(root, '.github/zizmor.yml'), 'utf8');
  const pin = (text: string): string | undefined => text.match(/zizmor@(\d+\.\d+\.\d+)/)?.[1];
  assert.ok(pin(ci));
  assert.equal(pin(policy), pin(ci), '.github/zizmor.yml names the same zizmor as ci.yml');
  assert.deepEqual(zizmor.managerFilePatterns, [
    '/^\\.github/workflows/ci\\.yml$/',
    '/^\\.github/zizmor\\.yml$/',
  ]);
});

test('renovate bumps the uv version the Cloud Agent install pins', () => {
  const uv = jsonataManager(readRenovateConfig(), 'UV_VERSION');
  assert.ok(uv, 'expected a regex manager for UV_VERSION');
  assert.deepEqual(uv.managerFilePatterns, ['/^\\.cursor/install\\.sh$/']);
  assert.equal(uv.datasourceTemplate, 'pypi');
  assert.match(
    readFileSync(join(root, '.cursor/install.sh'), 'utf8'),
    /^UV_VERSION=\d+\.\d+\.\d+$/m
  );
});
