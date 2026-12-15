import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import type { SpawnSyncReturns } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const GUARD_SCRIPT = join(root, 'scripts', 'check-marketplace-pnpm-config.sh');

const REAL_WORKSPACE = "configDependencies:\n  '@workiva/pnpm-plugin-config': 2.0.30\n";
const ENTRY = "'@workiva/pnpm-plugin-config'";
const INTEGRITY =
  'sha512-wRi91+AkXXRB6YF1qaT7lN5lJMKWMipQ4YvqJNZ+/XBi1JF1HUvn68j020bjbcCBI+XDqJ/Weygr9g3BoxRs6g==';
const BOM = '\ufeff';
const REGISTRY = 'https://workivaeast.jfrog.io/workivaeast/api/npm/npm-prod/';
const PLUGIN_INTEGRITY =
  'sha512-wRi91+AkXXRB6YF1qaT7lN5lJMKWMipQ4YvqJNZ+/XBi1JF1HUvn68j020bjbcCBI+XDqJ/Weygr9g3BoxRs6g==';
const PLUGIN_TARBALL = `${REGISTRY}@workiva/pnpm-plugin-config/-/@workiva/pnpm-plugin-config-2.0.30.tgz`;
const REAL_LOCKFILE = `---
lockfileVersion: '9.0'

importers:

  .:
    configDependencies:
      '@workiva/pnpm-plugin-config':
        specifier: 2.0.30
        version: 2.0.30
    packageManagerDependencies:
      pnpm:
        specifier: 11.16.0
        version: 11.16.0

packages:

  '@reflink/reflink@0.1.19':
    resolution: {integrity: sha512-DmCG8GzysnCZ15bres3N5AHCmwBwYgp0As6xjhQ47rAUTUXxJiK+lLUxaGsX3hd/30qUpVElh05PbGuxRPgJwA==}
    engines: {node: '>= 10'}

  '@workiva/pnpm-plugin-config@2.0.30':
    resolution: {integrity: ${PLUGIN_INTEGRITY}, tarball: ${PLUGIN_TARBALL}}

snapshots:

  '@workiva/pnpm-plugin-config@2.0.30': {}

---
lockfileVersion: '9.0'

settings:
  autoInstallPeers: true
  excludeLinksFromLockfile: false

pnpmfileChecksum: sha256-x2foE0rqPKIw7H1XV9ItsvD5OxGFKaL2Ces3HKDjR8A=

importers:

  .:
    dependencies:
      '@workiva/tpm-skills':
        specifier: ~0.2.111
        version: 0.2.111

packages:

  '@workiva/tpm-skills@0.2.111':
    resolution: {integrity: sha512-8z0xrO09yfbHjS1ui3ebWTg28nXq7KmA5SH7Q9+eNBsluxrzBViZ82q+s/waXMDPGZkOFjUp86DvKzFowoNG/w==, tarball: ${REGISTRY}@workiva/tpm-skills/-/@workiva/tpm-skills-0.2.111.tgz}
    engines: {node: ^26.0.0}

snapshots:

  '@workiva/tpm-skills@0.2.111': {}
`;
const PLUGIN_RESOLUTION = `    resolution: {integrity: ${PLUGIN_INTEGRITY}, tarball: ${PLUGIN_TARBALL}}\n`;

interface GuardTree {
  files?: string[];
  brokenSymlinks?: string[];
  lockfile?: string | Buffer | null;
  directories?: string[];
}

/** Every occurrence, like Python's `str.replace`; split/join keeps `$` in `to` literal. */
function swap({ text, from, to }: { text: string; from: string; to: string }): string {
  return text.split(from).join(to);
}

function runGuard(
  workspace: string | Buffer | null,
  { files = [], brokenSymlinks = [], lockfile = null, directories = [] }: GuardTree = {}
): SpawnSyncReturns<string> {
  const tmp = mkdtempSync(join(tmpdir(), 'marketplace-guard-'));
  try {
    if (lockfile !== null) writeFileSync(join(tmp, 'pnpm-lock.yaml'), lockfile);
    for (const name of directories) mkdirSync(join(tmp, name), { recursive: true });
    if (workspace !== null) writeFileSync(join(tmp, 'pnpm-workspace.yaml'), workspace);
    for (const name of files) {
      mkdirSync(dirname(join(tmp, name)), { recursive: true });
      writeFileSync(join(tmp, name), 'module.exports = {}\n');
    }
    for (const name of brokenSymlinks) {
      mkdirSync(dirname(join(tmp, name)), { recursive: true });
      symlinkSync(join(tmp, 'does-not-exist'), join(tmp, name));
    }
    return spawnSync('bash', [GUARD_SCRIPT, tmp], { encoding: 'utf8' });
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

function assertPasses(workspace: string | Buffer | null, tree?: GuardTree): void {
  const proc = runGuard(workspace, tree);
  assert.equal(proc.status, 0, proc.stderr);
}

function assertBlocked({
  workspace,
  message,
  tree,
}: {
  workspace: string | Buffer | null;
  message: string;
  tree?: GuardTree;
}): void {
  const proc = runGuard(workspace, tree);
  assert.equal(proc.status, 1, `${JSON.stringify(String(workspace))} passed the guard`);
  assert.ok(
    proc.stderr.includes(message),
    `expected ${JSON.stringify(message)} in:\n${proc.stderr}`
  );
}

describe('marketplace pnpm config guard', () => {
  test('passes the real ai-marketplace workspace', () => {
    assertPasses(REAL_WORKSPACE);
  });

  test('passes the real workspace with a BOM and CRLF', () => {
    assertPasses(BOM + REAL_WORKSPACE);
    assertPasses(swap({ text: REAL_WORKSPACE, from: '\n', to: '\r\n' }));
  });

  test('allows the plugin with an integrity and other allowed keys', () => {
    assertPasses(
      `configDependencies:\n  ${ENTRY}: 2.0.30+${INTEGRITY}\n` +
        "minimumReleaseAgeExclude:\n  - foo\noverrides:\n  a: '{b}'\npackages:\n- x\nautoInstallPeers: true\n"
    );
  });

  test('allows double-quoted and quoted values and trailing comments', () => {
    assertPasses('configDependencies:\n  "@workiva/pnpm-plugin-config": "2.0.30"  # pinned\n');
    assertPasses("configDependencies:\n  '@workiva/pnpm-plugin-config': '2.0.30'\n");
  });

  test('allows empty and comment-only workspaces', () => {
    assertPasses('');
    assertPasses('# nothing here\n\n');
    assertPasses('packages:\n  - .\n');
  });

  test('allows blank lines and comments inside the block', () => {
    assertPasses(`configDependencies:\n\n  # the shared config\n\n  ${ENTRY}: 2.0.30\n\n# end\n`);
  });

  test('allows a comment after configDependencies', () => {
    assertPasses(`configDependencies: # shared pnpm config\n  ${ENTRY}: 2.0.30\n`);
    assertPasses(`configDependencies:   \n  ${ENTRY}: 2.0.30\n`);
  });

  test('blocks a pnpmfile written as flow style or a complex key', async (t) => {
    for (const text of [
      '{pnpmfile: hook.cjs}\n',
      '{"pnpmfile": "hook.cjs"}\n',
      '[pnpmfile]\n',
      '? pnpmfile\n: hook.cjs\n',
      '&a pnpmfile: hook.cjs\n',
      '!!str pnpmfile: hook.cjs\n',
      '*a pnpmfile: hook.cjs\n',
      '"pnpmfile": hook.cjs\n',
      "'pnpmfile': hook.cjs\n",
      '---\npnpmfile: hook.cjs\n',
    ]) {
      await t.test(JSON.stringify(text), () =>
        assertBlocked({ workspace: text, message: '::error::' })
      );
    }
  });

  test('blocks a pnpmfile setting in plain block style', async (t) => {
    for (const setting of [
      'pnpmfile: hook.cjs',
      'globalPnpmfile: hook.cjs',
      'pnpmfiles: [a]',
      'registry: https://x',
    ]) {
      await t.test(setting, () =>
        assertBlocked({
          workspace: `configDependencies:\n  ${ENTRY}: 2.0.30\n${setting}\n`,
          message: 'is not on the allowlist',
        })
      );
    }
  });

  test('blocks configDependencies written any other way', async (t) => {
    for (const text of [
      '  configDependencies:\n    evil: 1.0.0\n',
      'configDependencies: {evil: 1.0.0}\n',
      'configDependencies: [evil]\n',
      'configDependencies: &a\n  evil: 1.0.0\n',
      '&a configDependencies:\n  evil: 1.0.0\n',
      '? configDependencies\n: {evil: 1.0.0}\n',
      '"configDependencies":\n  evil: 1.0.0\n',
      '!!map configDependencies:\n  evil: 1.0.0\n',
      'a: &x\nconfigDependencies: *x\n',
      'configDependencies: evil\n',
    ]) {
      await t.test(JSON.stringify(text), () =>
        assertBlocked({ workspace: text, message: '::error::' })
      );
    }
  });

  test('blocks an indented first line', () => {
    assertBlocked({
      workspace: `  ${ENTRY}: 2.0.30\n`,
      message: 'the first content line is indented',
    });
    assertBlocked({
      workspace: `\n# c\n  pnpmfile: x\nconfigDependencies:\n  ${ENTRY}: 2.0.30\n`,
      message: 'is indented',
    });
  });

  test('blocks a BOM before a bypass', () => {
    assertBlocked({ workspace: BOM + 'pnpmfile: hook.cjs\n', message: 'is not on the allowlist' });
    assertBlocked({ workspace: BOM + '{pnpmfile: hook.cjs}\n', message: 'cannot classify' });
    assertBlocked({
      workspace: BOM + 'configDependencies:\n  evil: 1.0.0\n',
      message: 'configDependencies may only list',
    });
    assertBlocked({
      workspace: BOM + 'configDependencies: {evil: 1.0.0}\n',
      message: 'not a plain block mapping',
    });
  });

  test('blocks any other config dependency', () => {
    assertBlocked({
      workspace: `configDependencies:\n  ${ENTRY}: 2.0.30\n  evil-plugin: 1.0.0+sha512-abc\n`,
      message: 'configDependencies may only list',
    });
    assertBlocked({
      workspace: `configDependencies:\n  evil-plugin: 1.0.0\n  ${ENTRY}: 2.0.30\n`,
      message: 'configDependencies may only list',
    });
  });

  test('blocks the plugin name with a different source', async (t) => {
    for (const source of [
      'link:./x',
      'file:./x.tgz',
      'workspace:*',
      'https://example.com/x.tgz',
      'github:evil/x',
      '*',
    ]) {
      await t.test(source, () =>
        assertBlocked({
          workspace: `configDependencies:\n  ${ENTRY}: ${source}\n`,
          message: 'configDependencies may only list',
        })
      );
    }
    assertBlocked({
      workspace: `configDependencies:\n  ${ENTRY}:\n    tarball: https://example.com/x.tgz\n`,
      message: 'configDependencies may only list',
    });
  });

  test('blocks a lookalike or repeated plugin', () => {
    assertBlocked({
      workspace: "configDependencies:\n  '@workiva/pnpm-plugin-config-evil': 1.0.0+sha512-abc\n",
      message: 'configDependencies may only list',
    });
    assertBlocked({
      workspace: `configDependencies:\n  ${ENTRY}: 2.0.30\n  ${ENTRY}: 3.0.0\n`,
      message: 'twice',
    });
  });

  test('blocks duplicate and continued top-level keys', () => {
    assertBlocked({
      workspace: 'packages:\n- a\npackages:\n- b\n',
      message: 'duplicate top-level key',
    });
    assertBlocked({
      workspace: 'autoInstallPeers: true\n  pnpmfile: x\n',
      message: 'cannot be classified',
    });
  });

  test('blocks a list item outside a block key', () => {
    assertBlocked({ workspace: 'autoInstallPeers: true\n- a\n', message: 'list item' });
    assertBlocked({ workspace: `configDependencies:\n- ${ENTRY}\n`, message: 'list item' });
  });

  test('blocks tabs, control characters and non-ASCII', () => {
    const message = 'tab, control character or non-ASCII';
    assertBlocked({ workspace: `configDependencies:\n\t${ENTRY}: 2.0.30\n`, message });
    assertBlocked({ workspace: 'packages:\n- a\x0b\n', message });
    assertBlocked({ workspace: 'packages:\n- caf\u00e9\n', message });
    assertBlocked({ workspace: Buffer.from('packages:\n- a\x00b\n', 'latin1'), message });
    assertBlocked({ workspace: 'packages:\n- a\rpnpmfile: x\n', message });
  });

  test('blocks a pnpmfile in the checkout', async (t) => {
    for (const name of ['.pnpmfile.cjs', '.pnpmfile.mjs', 'pnpmfile.mjs', 'pnpmfile.cjs']) {
      await t.test(name, () =>
        assertBlocked({
          workspace: REAL_WORKSPACE,
          message: `${name} exists`,
          tree: { files: [name] },
        })
      );
    }
  });

  test('blocks a broken symlink named like a pnpmfile', () => {
    assertBlocked({
      workspace: REAL_WORKSPACE,
      message: '.pnpmfile.cjs exists',
      tree: { brokenSymlinks: ['.pnpmfile.cjs'] },
    });
  });

  test('blocks an .npmrc in the checkout', () => {
    assertBlocked({
      workspace: REAL_WORKSPACE,
      message: '.npmrc in the ai-marketplace checkout',
      tree: { files: ['.npmrc'] },
    });
  });

  test('blocks a broken symlink named .npmrc', () => {
    assertBlocked({
      workspace: REAL_WORKSPACE,
      message: '.npmrc in the ai-marketplace checkout',
      tree: {
        brokenSymlinks: ['.npmrc'],
      },
    });
  });

  test('blocks a directory named .npmrc', () => {
    assertBlocked({
      workspace: REAL_WORKSPACE,
      message: '.npmrc in the ai-marketplace checkout',
      tree: {
        directories: ['.npmrc'],
      },
    });
  });

  test('blocks an empty .npmrc', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'marketplace-guard-'));
    let proc: SpawnSyncReturns<string>;
    try {
      writeFileSync(join(tmp, 'pnpm-workspace.yaml'), REAL_WORKSPACE);
      writeFileSync(join(tmp, '.npmrc'), '');
      proc = spawnSync('bash', [GUARD_SCRIPT, tmp], { encoding: 'utf8' });
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
    assert.equal(proc.status, 1);
    assert.ok(proc.stderr.includes('.npmrc in the ai-marketplace checkout'), proc.stderr);
  });

  test('blocks a nested .npmrc anywhere in the checkout', async (t) => {
    for (const nested of [
      'packages/app/.npmrc',
      'a/b/c/d/.npmrc',
      '.github/.npmrc',
      'node_modules/.npmrc',
      'dir with spaces/.npmrc',
    ]) {
      await t.test(nested, () => {
        const proc = runGuard(REAL_WORKSPACE, { files: [nested] });
        assert.equal(proc.status, 1, nested);
        assert.ok(proc.stderr.includes(nested), proc.stderr);
      });
    }
  });

  test('blocks a nested .npmrc symlink or directory', () => {
    assertBlocked({
      workspace: REAL_WORKSPACE,
      message: 'packages/app/.npmrc',
      tree: {
        directories: ['packages', 'packages/app'],
        brokenSymlinks: ['packages/app/.npmrc'],
      },
    });
    assertBlocked({
      workspace: REAL_WORKSPACE,
      message: 'sub/.npmrc',
      tree: { directories: ['sub', 'sub/.npmrc'] },
    });
  });

  test('lists every .npmrc it finds', () => {
    const proc = runGuard(REAL_WORKSPACE, { files: ['.npmrc', 'x/.npmrc', 'y/z/.npmrc'] });
    assert.equal(proc.status, 1);
    for (const name of ['.npmrc', 'x/.npmrc', 'y/z/.npmrc']) {
      assert.ok(proc.stderr.includes(name), `${name} missing from:\n${proc.stderr}`);
    }
  });

  test('ignores files that only resemble .npmrc and the .git directory', () => {
    assertPasses(REAL_WORKSPACE, {
      files: ['npmrc', 'docs/npmrc.md', '.npmrc.example', 'x/my.npmrc', '.git/.npmrc'],
    });
  });

  test('passes the real ai-marketplace lockfile', () => {
    assertPasses(REAL_WORKSPACE, { lockfile: REAL_LOCKFILE });
  });

  test('passes without a lockfile', () => {
    assertPasses(REAL_WORKSPACE, { lockfile: null });
  });

  test('blocks a plugin tarball on another host', async (t) => {
    for (const host of [
      'http://127.0.0.1:18082/plugin.tgz',
      'https://evil.example.com/workivaeast/api/npm/npm-prod/x.tgz',
      'https://workivaeastXjfrog.io/workivaeast/api/npm/npm-prod/x.tgz',
      'https://workivaeast.jfrog.io.evil.example.com/workivaeast/api/npm/npm-prod/x.tgz',
      'https://workivaeast.jfrog.io/workivaeast/api/npm/npm-prod/../../evil-repo/x.tgz',
      'file:../plugin.tgz',
    ]) {
      await t.test(host, () =>
        assertBlocked({
          workspace: REAL_WORKSPACE,
          message: 'pnpm-lock.yaml line',
          tree: {
            lockfile: swap({ text: REAL_LOCKFILE, from: PLUGIN_TARBALL, to: host }),
          },
        })
      );
    }
  });

  test('blocks a tarball on another host for any package', () => {
    const lockfile = swap({
      text: REAL_LOCKFILE,
      from: `${REGISTRY}@workiva/tpm-skills`,
      to: 'https://evil.example.com/tpm-skills',
    });
    assertBlocked({
      workspace: REAL_WORKSPACE,
      message: 'pnpm-lock.yaml line',
      tree: { lockfile },
    });
  });

  test('blocks git and directory resolutions', async (t) => {
    for (const resolution of [
      '{type: git, repo: https://evil.example.com/x.git, commit: abc123}',
      '{directory: ../plugin, type: directory}',
      `{integrity: ${PLUGIN_INTEGRITY}, type: git}`,
      `{integrity: ${PLUGIN_INTEGRITY}, repo: https://evil.example.com/x.git}`,
      `{tarball: ${REGISTRY}x.tgz}`,
      '{integrity: sha256-abc}',
    ]) {
      await t.test(resolution, () => {
        const lockfile = swap({
          text: REAL_LOCKFILE,
          from: '{integrity: sha512-DmCG8GzysnCZ15bres3N5AHCmwBwYgp0As6xjhQ47rAUTUXxJiK+lLUxaGsX3hd/30qUpVElh05PbGuxRPgJwA==}',
          to: resolution,
        });
        assertBlocked({
          workspace: REAL_WORKSPACE,
          message: 'pnpm-lock.yaml line',
          tree: { lockfile },
        });
      });
    }
  });

  test('blocks a resolution that is not one canonical line', async (t) => {
    for (const resolution of [
      `    resolution:\n      integrity: ${PLUGIN_INTEGRITY}\n      tarball: https://evil.example.com/x.tgz`,
      `      resolution: {integrity: ${PLUGIN_INTEGRITY}}`,
      `    'resolution': {integrity: ${PLUGIN_INTEGRITY}, tarball: https://evil.example.com/x.tgz}`,
      `    resolution : {integrity: ${PLUGIN_INTEGRITY}, tarball: https://evil.example.com/x.tgz}`,
      `  {resolution: {integrity: ${PLUGIN_INTEGRITY}, tarball: https://evil.example.com/x.tgz}}`,
    ]) {
      await t.test(JSON.stringify(resolution), () => {
        const lockfile = swap({
          text: REAL_LOCKFILE,
          from: `    resolution: {integrity: ${PLUGIN_INTEGRITY}, tarball: ${PLUGIN_TARBALL}}`,
          to: resolution,
        });
        assertBlocked({
          workspace: REAL_WORKSPACE,
          message: 'pnpm-lock.yaml line',
          tree: { lockfile },
        });
      });
    }
  });

  test('blocks every YAML spelling of a redirected resolution', async (t) => {
    const integrity = PLUGIN_INTEGRITY;
    const evil = 'http://127.0.0.1:18082/plugin.tgz';
    const anchor = `x-r: &r {integrity: ${integrity}, tarball: ${evil}}\n\n`;
    const spellings: Record<string, [resolution: string, preamble: string]> = {
      'explicit key': [`    ? resolution\n    : {integrity: ${integrity}, tarball: ${evil}}\n`, ''],
      'explicit key with a block value': [
        `    ? resolution\n    : integrity: ${integrity}\n      tarball: ${evil}\n`,
        '',
      ],
      'block mapping': [
        `    resolution:\n      integrity: ${integrity}\n      tarball: ${evil}\n`,
        '',
      ],
      'double-quoted keys': [
        `    "resolution": {"integrity": ${integrity}, "tarball": "${evil}"}\n`,
        '',
      ],
      'single-quoted keys': [
        `    'resolution': {'integrity': ${integrity}, 'tarball': '${evil}'}\n`,
        '',
      ],
      tag: [`    resolution: !!map {integrity: ${integrity}, tarball: ${evil}}\n`, ''],
      'flow package entry': [`  {resolution: {integrity: ${integrity}, tarball: ${evil}}}\n`, ''],
      'flow mapping over two lines': [
        `    resolution: {integrity: ${integrity},\n      tarball: ${evil}}\n`,
        '',
      ],
      'trailing comment': [`    resolution: {integrity: ${integrity}, tarball: ${evil}} # x\n`, ''],
      'three-space indent': [`   resolution: {integrity: ${integrity}, tarball: ${evil}}\n`, ''],
      'explicit tarball key': [
        `    resolution: {integrity: ${integrity}, ? tarball : ${evil}}\n`,
        '',
      ],
      'alias to an anchored mapping': ['    resolution: *r\n', anchor],
      'merge key': ['    resolution: {<<: *r}\n', anchor],
    };
    for (const [name, [resolution, preamble]] of Object.entries(spellings)) {
      await t.test(name, () => {
        const lockfile = swap({
          text: REAL_LOCKFILE,
          from: PLUGIN_RESOLUTION,
          to: resolution,
        }).replace("packages:\n\n  '@reflink", () => `${preamble}packages:\n\n  '@reflink`);
        assert.notEqual(lockfile, REAL_LOCKFILE);
        assertBlocked({
          workspace: REAL_WORKSPACE,
          message: 'pnpm-lock.yaml line',
          tree: { lockfile },
        });
      });
    }
  });

  test('blocks explicit keys, anchors, aliases and tags anywhere in the lockfile', async (t) => {
    for (const [extra, reason] of [
      ['  ? settings\n  : 1\n', 'explicit key'],
      ['  - ? a\n', 'explicit key'],
      ['  a: &anchor 1\n', 'anchor, alias or tag'],
      ['  b: *anchor\n', 'anchor, alias or tag'],
      ['  c: !!str 1\n', 'anchor, alias or tag'],
      ['  d: {e: &x 1}\n', 'anchor, alias or tag'],
      ['  f: [*x]\n', 'anchor, alias or tag'],
      ["  g: it's\n", 'quote'],
      ['  h: "y\n', 'quote'],
    ] as const) {
      await t.test(JSON.stringify(extra), () =>
        assertBlocked({
          workspace: REAL_WORKSPACE,
          message: reason,
          tree: { lockfile: REAL_LOCKFILE + extra },
        })
      );
    }
  });

  test('blocks any line that mentions tarball or resolution', async (t) => {
    for (const extra of [
      '  resolution:\n',
      '  Resolution: {}\n',
      '  TARBALL: https://evil.example.com/x.tgz\n',
      "  'tarball': x\n",
      "  '@scope/some-resolution-helper@1.0.0':\n",
      '  note: tarball\n',
      '  # resolution\n',
    ]) {
      await t.test(JSON.stringify(extra), () =>
        assertBlocked({
          workspace: REAL_WORKSPACE,
          message: 'pnpm-lock.yaml line',
          tree: { lockfile: REAL_LOCKFILE + extra },
        })
      );
    }
  });

  test('passes quoted punctuation that looks like YAML syntax', () => {
    const extra =
      "  specifier: '*'\n" +
      "  range: '>=1 <2 || ^3'\n" +
      "  bang: '!x'\n" +
      "  amp: 'a & b'\n" +
      "  question: '? x'\n" +
      '  cpu: [x64]\n' +
      "  engines: {node: '>= 10'}\n";
    assertPasses(REAL_WORKSPACE, { lockfile: REAL_LOCKFILE + extra });
  });

  test('blocks YAML escapes and control bytes in the lockfile', async (t) => {
    for (const extra of [
      '  "\\u0072esolution": {tarball: https://evil.example.com/x.tgz}\n',
      '  "\\x74arball": https://evil.example.com/x.tgz\n',
      '  a:\tb\n',
      '  caf\u00e9: 1\n',
      '  a: b\x0bc\n',
    ]) {
      await t.test(JSON.stringify(extra), () =>
        assertBlocked({
          workspace: REAL_WORKSPACE,
          message: 'cannot be checked',
          tree: { lockfile: REAL_LOCKFILE + extra },
        })
      );
    }
  });

  test('normalizes a CRLF and BOM lockfile like the workspace file', () => {
    const crlf = swap({ text: REAL_LOCKFILE, from: '\n', to: '\r\n' });
    assertPasses(REAL_WORKSPACE, { lockfile: crlf });
    assertPasses(REAL_WORKSPACE, { lockfile: BOM + crlf });
    assertPasses(REAL_WORKSPACE, { lockfile: BOM + REAL_LOCKFILE });
    assertPasses(REAL_WORKSPACE, { lockfile: crlf.replace(/[\r\n]+$/, '') });
  });

  test('still checks every line of a CRLF or BOM lockfile', async (t) => {
    const redirected = swap({
      text: REAL_LOCKFILE,
      from: PLUGIN_TARBALL,
      to: 'http://127.0.0.1:18082/plugin.tgz',
    });
    for (const [name, text] of [
      ['crlf', swap({ text: redirected, from: '\n', to: '\r\n' })],
      ['bom', BOM + redirected],
      ['bom and crlf', BOM + swap({ text: redirected, from: '\n', to: '\r\n' })],
      [
        'explicit key in crlf',
        swap({ text: REAL_LOCKFILE + '  ? resolution\n', from: '\n', to: '\r\n' }),
      ],
    ] as const) {
      await t.test(name, () =>
        assertBlocked({
          workspace: REAL_WORKSPACE,
          message: 'pnpm-lock.yaml line',
          tree: { lockfile: text },
        })
      );
    }
  });

  test('a CR that is not part of a CRLF line end fails the lockfile', async (t) => {
    // pnpm's YAML parser reads a lone CR as a line end. The guard strips only a CR directly
    // before an LF, so a CR anywhere else must fail instead of hiding a line from the checks.
    const evil = `integrity: ${PLUGIN_INTEGRITY}, tarball: http://127.0.0.1:18082/plugin.tgz`;
    const loneCrVariants: Record<string, string> = {
      'lone CR inside a line': `${REAL_LOCKFILE}  note: x\r    resolution: {${evil}}\n`,
      'lone CR line ends': swap({ text: REAL_LOCKFILE, from: '\n', to: '\r' }),
      'double CR before LF': swap({ text: REAL_LOCKFILE, from: '\n', to: '\r\r\n' }),
      'CRLF then a CR before more text': `${REAL_LOCKFILE}\r\n\r  x: 1\n`,
      'CR hiding a canonical line': `${REAL_LOCKFILE}  a: b\r    resolution: {integrity: ${PLUGIN_INTEGRITY}}\n`,
      'BOM then CR line ends': BOM + swap({ text: REAL_LOCKFILE, from: '\n', to: '\r' }),
    };
    for (const [name, text] of Object.entries(loneCrVariants)) {
      await t.test(name, () =>
        assertBlocked({
          workspace: REAL_WORKSPACE,
          message: 'cannot be checked',
          tree: { lockfile: text },
        })
      );
    }
  });

  test('a lone CR still fails the workspace file', () => {
    const message = 'tab, control character or non-ASCII';
    assertBlocked({ workspace: `${REAL_WORKSPACE}packages:\r- a\n`, message });
    assertBlocked({ workspace: swap({ text: REAL_WORKSPACE, from: '\n', to: '\r\r\n' }), message });
  });

  test('blocks a lockfile that is not a regular file', () => {
    assertBlocked({
      workspace: REAL_WORKSPACE,
      message: 'not a regular file',
      tree: { brokenSymlinks: ['pnpm-lock.yaml'] },
    });
    assertBlocked({
      workspace: REAL_WORKSPACE,
      message: 'not a regular file',
      tree: { directories: ['pnpm-lock.yaml'] },
    });
  });

  test('fails closed without a workspace file', () => {
    assertBlocked({ workspace: null, message: 'is missing' });
  });

  test('runs no package manager or their code', () => {
    const commands = readFileSync(GUARD_SCRIPT, 'utf8')
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith('#'));
    for (const line of commands) {
      assert.ok(!/^(pnpm|npm|npx|node|corepack|yarn)\b/.test(line), line);
    }
  });
});
