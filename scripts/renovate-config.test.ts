import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { hyperframesPin, setupDepsIntegrity, setupDepsPins } from './bump-skill-release.ts';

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
  extractVersionTemplate?: string;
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
    '^pnpm run bump:hyperframes-skill$',
    '^pnpm run bump:setup-deps-skills$',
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

const SETUP_FILE_PATTERN = /^skills\/[^/]+\/scripts\/setup\.ts$/;
const SETUP_PIN_PATTERNS = [
  /^ {2}(?<depName>[a-z][\w-]*): '(?<currentValue>\d[^']*)',$/gm,
  /^ {2}'(?<depName>[^']+)': '(?<currentValue>\d[^']*)',$/gm,
];

function setupFiles(): string[] {
  const skillsDir = join(root, 'skills');
  return readdirSync(skillsDir)
    .map((skill) => `skills/${skill}/scripts/setup.ts`)
    .filter((path) => existsSync(join(root, path)));
}

test('renovate bumps every scripts/setup.ts DEPS pin and patch-bumps the skill', () => {
  const renovate = readRenovateConfig();
  const manager = jsonataManager(renovate, '(?<depName>');
  assert.ok(manager, 'expected a regex manager for the setup.ts DEPS pins');
  assert.equal(manager.customType, 'regex');
  assert.equal(manager.datasourceTemplate, 'npm');
  const files = setupFiles();
  assert.ok(files.length > 0, 'expected at least one skills/*/scripts/setup.ts');
  assert.deepEqual(manager.managerFilePatterns, ['/^skills/[^/]+/scripts/setup\\.ts$/']);
  assert.deepEqual(
    manager.matchStrings,
    SETUP_PIN_PATTERNS.map((pattern) => pattern.source.replace(' {2}', '  '))
  );
  const pinPatterns = SETUP_PIN_PATTERNS;
  const matchPins = (text: string): string[] =>
    pinPatterns.flatMap((pattern) =>
      [...text.matchAll(pattern)].map(
        (m) => `${m.groups?.['depName']}@${m.groups?.['currentValue']}`
      )
    );
  for (const path of files) {
    assert.match(path, SETUP_FILE_PATTERN);
    const text = readFileSync(join(root, path), 'utf8');
    const block = text.match(/^export const DEPS[^=]*= \{\n((?: {2}.*\n)*?)\};/m);
    assert.ok(block, `${path}: expected an export const DEPS = { ... } block`);
    const lines = (block[1] ?? '').split('\n').filter(Boolean);
    const matched = matchPins(text);
    assert.equal(matched.length, lines.length, `${path}: every DEPS line must match the manager`);
    for (const entry of matched) assert.match(entry, /@\d+\.\d+\.\d+$/);

    const pins = setupDepsPins(text);
    assert.deepEqual(
      matched.sort(),
      Object.entries(pins)
        .map(([name, version]) => `${name}@${version}`)
        .sort(),
      `${path}: the manager and setupDepsPins must read the same DEPS`
    );
    const integrity = setupDepsIntegrity(text);
    assert.deepEqual(Object.keys(integrity).sort(), Object.keys(pins).sort());
    for (const digest of Object.values(integrity)) {
      assert.match(digest, /^sha512-[A-Za-z0-9+/]{86}==$/);
      assert.deepEqual(matchPins(`  x: '${digest}',\n  'x': '${digest}',\n`), [], 'skip INTEGRITY');
    }
  }

  const rule = renovate.packageRules.find((candidate) =>
    candidate.postUpgradeTasks?.commands?.includes('pnpm run bump:setup-deps-skills')
  );
  assert.ok(rule, 'expected a packageRule that runs bump:setup-deps-skills');
  assert.deepEqual(rule.matchFileNames, ['skills/*/scripts/setup.ts']);
  assert.deepEqual(rule.postUpgradeTasks?.fileFilters, [
    'skills/*/SKILL.md',
    'skills/*/references/process-reference.md',
    'skills/*/scripts/setup.ts',
  ]);
  const pkg = readPackageJson();
  assert.equal(pkg.scripts['bump:setup-deps-skills'], 'node scripts/bump-setup-deps-skills.ts');
});

test('no skill vendors a third-party bundle and no Renovate rule rebuilds one', () => {
  const skillsDir = join(root, 'skills');
  const vendored = readdirSync(skillsDir).filter((skill) =>
    existsSync(join(skillsDir, skill, 'references', 'vendor'))
  );
  assert.deepEqual(vendored, []);
  const commands = collectPostUpgradeCommands(readRenovateConfig());
  assert.ok(!commands.includes('pnpm run vendor'));
  const pkg = readPackageJson();
  assert.equal(pkg.scripts['vendor'], undefined);
  assert.equal(pkg.scripts['check:vendor'], undefined);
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

  const npmRule = rules.find((rule) => rule.matchDatasources?.includes('npm'));
  assert.ok(npmRule, 'expected a minimumReleaseAge packageRule for the npm datasource');
  assert.deepEqual(npmRule.matchDatasources, ['npm', 'node-version']);
  assert.equal(npmRule.minimumReleaseAge, '7 days');
  assert.equal(npmRule.matchPackageNames, undefined);
  assert.equal(npmRule.matchFileNames, undefined);

  const pypiRule = rules.find((rule) => rule.matchDatasources?.includes('pypi'));
  assert.ok(pypiRule, 'expected a minimumReleaseAge packageRule for the pypi datasource');
  assert.deepEqual(pypiRule.matchDatasources, ['pypi']);
  assert.equal(pypiRule.minimumReleaseAge, '7 days');
  assert.equal(pypiRule.matchPackageNames, undefined);
  assert.equal(pypiRule.matchFileNames, undefined);

  const githubRule = rules.find((rule) => rule.matchDatasources?.includes('github-tags'));
  assert.ok(githubRule, 'expected a minimumReleaseAge packageRule for the GitHub datasources');
  assert.deepEqual(githubRule.matchDatasources, [
    'github-tags',
    'github-releases',
    'github-release-attachments',
  ]);
  assert.equal(githubRule.matchPackageNames, undefined);
  // GitHub Actions use github-tags too; scoping to these files keeps the preset's Workiva/ actions
  // exemption.
  assert.deepEqual(githubRule.matchFileNames, [
    'scripts/install-skill-evaluator.sh',
    '.cursor/wk-auth.sh',
  ]);

  assert.equal(rules.length, 4, 'no other packageRule may shorten or lengthen the 7 day cooldown');
  for (const rule of rules) {
    assert.equal(rule.minimumReleaseAge, '7 days');
  }

  const index = (rule: PackageRule): number => renovate.packageRules.indexOf(rule);
  assert.ok(index(npmRule) > index(pluginRule), 'npm hold must follow the plugin rule');
});

test('pnpm and Renovate use the same 7 day dependency cooldown', () => {
  const pnpmfile = readFileSync(join(root, '.pnpmfile.mjs'), 'utf8');
  assert.match(pnpmfile, /MINIMUM_RELEASE_AGE_MINUTES\s*=\s*7 \* 24 \* 60/);
  assert.match(pnpmfile, /config\.minimumReleaseAge\s*=\s*MINIMUM_RELEASE_AGE_MINUTES/);
  const workspace = readFileSync(join(root, 'pnpm-workspace.yaml'), 'utf8');
  assert.doesNotMatch(workspace, /minimumReleaseAge/);
});

test('renovate lock file maintenance runs on the Renovate cron day', () => {
  const renovate = readRenovateConfig();
  assert.equal(renovate.lockFileMaintenance?.enabled, true);
  const workflow = readFileSync(join(root, '.github/workflows/renovate.yaml'), 'utf8');
  assert.match(workflow, /cron: '0 0 \* \* 6'/);
  assert.equal(renovate.timezone, 'UTC');
  assert.deepEqual(renovate.lockFileMaintenance?.schedule, ['* * * * 6']);
  // A lock refresh has no release timestamp, so Renovate's stability-days check would stay
  // pending forever. pnpm minimumReleaseAge enforces the age instead.
  assert.equal(renovate.lockFileMaintenance?.minimumReleaseAge, null);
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
      'skills/tpm-highlights-video/references/process-reference.md',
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

test('renovate bumps the zizmor pin everywhere it is written', () => {
  const renovate = readRenovateConfig();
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

test('renovate has no manager for a uv the Cloud Agent install no longer pins', () => {
  const renovate = readRenovateConfig();
  assert.equal(jsonataManager(renovate, 'UV_VERSION'), undefined);
  assert.ok(!JSON.stringify(renovate).includes('.cursor/install'));
});

test('renovate has no ruff manager and no uv project to maintain', () => {
  const renovate = readRenovateConfig();
  assert.equal(
    renovate.customManagers?.find((manager) => manager.depNameTemplate === 'ruff'),
    undefined
  );
  assert.doesNotMatch(JSON.stringify(renovate), /ruff|uv\.lock|pyproject|pep621/i);
  assert.equal(existsSync(join(root, '.github/pyproject.toml')), false);
  assert.equal(existsSync(join(root, '.github/uv.lock')), false);
});

const INSTALLER = 'scripts/install-skill-evaluator.sh';

test('renovate bumps every pin in install-skill-evaluator.sh', () => {
  const renovate = readRenovateConfig();
  const text = readFileSync(join(root, INSTALLER), 'utf8');
  const managers = (renovate.customManagers ?? []).filter((manager) =>
    manager.managerFilePatterns?.includes('/^scripts/install-skill-evaluator\\.sh$/')
  );
  const found = new Map<string, { datasource?: string; value?: string; digest?: string }>();
  const matchedLines = new Set<string>();
  for (const manager of managers) {
    for (const matchString of manager.matchStrings ?? []) {
      for (const match of text.matchAll(new RegExp(matchString, 'gm'))) {
        const groups = match.groups ?? {};
        const depName =
          manager.depNameTemplate === '{{{lowercase depName}}}'
            ? groups['depName']?.toLowerCase()
            : manager.depNameTemplate;
        assert.ok(depName, matchString);
        found.set(depName, {
          datasource: manager.datasourceTemplate,
          value: groups['currentValue'],
          digest: groups['currentDigest'],
        });
        for (const line of match[0].split('\n')) matchedLines.add(line);
      }
    }
  }
  assert.deepEqual(Object.fromEntries([...found].map(([name, dep]) => [name, dep.datasource])), {
    'NVIDIA/SkillEvaluator': 'github-tags',
    skillspector: 'pypi',
    semgrep: 'pypi',
    'gitleaks/gitleaks': 'github-releases',
  });
  assert.match(found.get('NVIDIA/SkillEvaluator')?.value ?? '', /^v\d+\.\d+\.\d+$/);
  assert.match(found.get('NVIDIA/SkillEvaluator')?.digest ?? '', /^[0-9a-f]{40}$/);
  for (const name of ['skillspector', 'semgrep', 'gitleaks/gitleaks']) {
    assert.match(found.get(name)?.value ?? '', /^\d+\.\d+\.\d+$/, name);
  }
  const gitleaks = managers.find((manager) => manager.depNameTemplate === 'gitleaks/gitleaks');
  assert.equal(gitleaks?.extractVersionTemplate, '^v(?<version>.*)$');
  // A new pin in the installer needs a manager here, or Renovate never bumps it.
  const pinLines = text
    .split('\n')
    .filter((line) => /^[A-Z_]+_(VERSION|COMMIT|SHA256)=/.test(line));
  assert.deepEqual(
    pinLines.filter((line) => !matchedLines.has(line)),
    []
  );
});

test('renovate bumps the Cloud Agent wk pin and its SHA-256 from Workiva/wk releases', () => {
  const manager = readRenovateConfig().customManagers?.find(
    (candidate) => candidate.depNameTemplate === 'Workiva/wk'
  );
  assert.ok(manager, 'expected a Workiva/wk custom manager in renovate.json');
  assert.equal(manager.datasourceTemplate, 'github-release-attachments');
  assert.deepEqual(manager.managerFilePatterns, ['/^\\.cursor/wk-auth\\.sh$/']);
  const wkAuth = readFileSync(join(root, '.cursor/wk-auth.sh'), 'utf8');
  assert.equal(manager.matchStrings?.length, 1);
  const matches = [...wkAuth.matchAll(new RegExp(manager.matchStrings?.[0] ?? '', 'gm'))];
  assert.equal(matches.length, 1, 'expected one WK_VERSION/WK_SHA256 pair');
  assert.match(matches[0]?.groups?.['currentValue'] ?? '', /^v\d+\.\d+\.\d+$/);
  assert.match(matches[0]?.groups?.['currentDigest'] ?? '', /^[0-9a-f]{64}$/);
});
