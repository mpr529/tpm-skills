import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, test } from 'node:test';

import {
  collectErrors,
  installableSkills,
  isPublished,
  linkedPaths,
  main,
  parseManifest,
  pyRepr,
} from './validate-marketplace.ts';
import { defined } from './assert-defined.ts';

const VALID_MANIFEST = `# comment line
version: 1

plugins:
  tpm-skills:
    name: Workiva TPM Skills
    description: Skills for TPMs.
    skills:
      - skills/tpm-status-report
`;

interface Repo {
  manifest: string;
  root: string;
  skillsRoot: string;
}

function writeSkill({
  skillsRoot,
  name,
  ciOnly,
}: {
  skillsRoot: string;
  name: string;
  ciOnly: boolean;
}): void {
  const skillDir = join(skillsRoot, name);
  mkdirSync(skillDir, { recursive: true });
  writeFileSync(join(skillDir, 'SKILL.md'), '---\nname: x\n---\n');
  if (ciOnly) writeFileSync(join(skillDir, '.no-process-reference'), '');
}

/** Build a tmp repo with a manifest and skill folders, run `body` on it, then remove it. */
function withRepo<T>({
  manifestText,
  skills,
  body,
}: {
  manifestText: string;
  skills: Record<string, boolean>;
  body: (repo: Repo) => T;
}): T {
  const tmp = mkdtempSync(join(tmpdir(), 'validate-marketplace-'));
  try {
    const root = join(tmp, 'repo');
    const skillsRoot = join(root, 'skills');
    mkdirSync(skillsRoot, { recursive: true });
    for (const [name, ciOnly] of Object.entries(skills)) writeSkill({ skillsRoot, name, ciOnly });
    const manifest = join(root, 'marketplace.yaml');
    writeFileSync(manifest, manifestText);
    return body({ manifest, root, skillsRoot });
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

function anyIncludes(errors: string[], text: string): void {
  assert.ok(
    errors.some((error) => error.includes(text)),
    `no error includes ${JSON.stringify(text)}:\n${errors.join('\n')}`
  );
}

describe('parse manifest', () => {
  test('parses version and plugin fields', () => {
    const [parsed, errors] = parseManifest(VALID_MANIFEST);
    assert.deepEqual(errors, []);
    assert.equal(parsed.version, 1);
    assert.deepEqual(parsed.plugins, {
      'tpm-skills': {
        name: 'Workiva TPM Skills',
        description: 'Skills for TPMs.',
        logo: '',
        skills: ['skills/tpm-status-report'],
      },
    });
  });

  test('reports unexpected content', () => {
    const [, errors] = parseManifest('version: 1\nrogue: value\n');
    assert.equal(errors.length, 1);
    assert.ok(defined(errors[0]).includes('unexpected top-level key'));
    assert.ok(defined(errors[0]).includes('rogue'));
  });

  test('reports duplicate plugin id', () => {
    const text =
      'version: 1\n' +
      'plugins:\n' +
      '  dup:\n' +
      '    name: One\n' +
      '    description: First.\n' +
      '    skills:\n' +
      '      - skills/a\n' +
      '  dup:\n' +
      '    name: Two\n' +
      '    description: Second.\n' +
      '    skills:\n' +
      '      - skills/b\n';
    const [, errors] = parseManifest(text);
    anyIncludes(errors, 'keys must be unique');
  });

  test('inline skills value is rejected', () => {
    const text =
      'version: 1\nplugins:\n  p:\n    name: P\n    description: D.\n    skills: skills/a\n';
    const [, errors] = parseManifest(text);
    anyIncludes(errors, 'skills must be a list');
  });

  test('unknown plugin key is unexpected', () => {
    const text =
      'version: 1\n' +
      'plugins:\n' +
      '  p:\n' +
      '    name: P\n' +
      '    description: D.\n' +
      '    icon: x.png\n' +
      '    skills:\n' +
      '      - skills/a\n';
    const [, errors] = parseManifest(text);
    anyIncludes(errors, "unexpected plugin key 'icon'");
  });

  test('invalid yaml is reported', () => {
    const [, errors] = parseManifest('version: 1\nplugins:\n  p: [unclosed\n');
    anyIncludes(errors, 'not valid YAML');
  });

  test('non integer version is reported', () => {
    const [, errors] = parseManifest('version: one\nplugins: {}\n');
    anyIncludes(errors, 'version must be an integer');
  });

  test('quoted and flow style manifest parses', () => {
    const [parsed, errors] = parseManifest(
      'version: 1\nplugins:\n  p: {name: "P", description: "D: colon ok", skills: [skills/a]}\n'
    );
    assert.deepEqual(errors, []);
    assert.equal(parsed.plugins['p']?.description, 'D: colon ok');
    assert.deepEqual(parsed.plugins['p']?.skills, ['skills/a']);
  });

  test('wrong types are quoted the way Python repr quoted them', () => {
    const [, errors] = parseManifest(
      "version: [1, 'a', {b: null}, true]\nplugins:\n  Bad_Id:\n    \"it's\": x\n"
    );
    assert.deepEqual(errors, [
      "version must be an integer (got [1, 'a', {'b': None}, True])",
      "plugin id 'Bad_Id' must be lowercase kebab-case",
      `[Bad_Id] unexpected plugin key "it's"`,
    ]);
  });
});

describe('installable skills', () => {
  test('skips ci only and non skill folders', () => {
    withRepo({
      manifestText: VALID_MANIFEST,
      skills: { 'tpm-a': false, 'ci-only-example': true },
      body: ({ skillsRoot }) => {
        mkdirSync(join(skillsRoot, 'not-a-skill'));
        assert.deepEqual(installableSkills(skillsRoot), ['tpm-a']);
      },
    });
  });

  test('missing skills directory', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'validate-marketplace-'));
    try {
      assert.deepEqual(installableSkills(join(tmp, 'absent')), []);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe('collect errors', () => {
  test('valid manifest has no errors', () => {
    withRepo({
      manifestText: VALID_MANIFEST,
      skills: { 'tpm-status-report': false, 'ci-only-example': true },
      body: ({ manifest, root, skillsRoot }) => {
        assert.deepEqual(collectErrors({ manifestPath: manifest, repoRoot: root, skillsRoot }), []);
      },
    });
  });

  test('missing manifest', () => {
    withRepo({
      manifestText: VALID_MANIFEST,
      skills: {},
      body: ({ manifest, root, skillsRoot }) => {
        unlinkSync(manifest);
        const errors = collectErrors({ manifestPath: manifest, repoRoot: root, skillsRoot });
        assert.equal(errors.length, 1);
        assert.ok(defined(errors[0]).includes('Missing marketplace manifest'));
      },
    });
  });

  test('unsupported version', () => {
    const text = VALID_MANIFEST.replace('version: 1', 'version: 2');
    withRepo({
      manifestText: text,
      skills: { 'tpm-status-report': false },
      body: ({ manifest, root, skillsRoot }) => {
        anyIncludes(
          collectErrors({ manifestPath: manifest, repoRoot: root, skillsRoot }),
          'Unsupported manifest version 2'
        );
      },
    });
  });

  test('missing version', () => {
    const text = VALID_MANIFEST.replace('version: 1\n', '');
    withRepo({
      manifestText: text,
      skills: { 'tpm-status-report': false },
      body: ({ manifest, root, skillsRoot }) => {
        anyIncludes(
          collectErrors({ manifestPath: manifest, repoRoot: root, skillsRoot }),
          'must declare `version: 1`'
        );
      },
    });
  });

  test('no plugins', () => {
    withRepo({
      manifestText: 'version: 1\nplugins:\n',
      skills: {},
      body: ({ manifest, root, skillsRoot }) => {
        anyIncludes(
          collectErrors({ manifestPath: manifest, repoRoot: root, skillsRoot }),
          'at least one plugin'
        );
      },
    });
  });

  test('plugin missing metadata', () => {
    const text = 'version: 1\nplugins:\n  tpm-skills:\n    name:\n    description:\n    skills:\n';
    withRepo({
      manifestText: text,
      skills: {},
      body: ({ manifest, root, skillsRoot }) => {
        const errors = collectErrors({ manifestPath: manifest, repoRoot: root, skillsRoot });
        anyIncludes(errors, 'non-empty name');
        anyIncludes(errors, 'non-empty description');
        anyIncludes(errors, 'at least one skill');
      },
    });
  });

  test('skill path must resolve', () => {
    withRepo({
      manifestText: VALID_MANIFEST,
      skills: {},
      body: ({ manifest, root, skillsRoot }) => {
        anyIncludes(
          collectErrors({ manifestPath: manifest, repoRoot: root, skillsRoot }),
          'does not resolve to a skill package'
        );
      },
    });
  });

  test('skill path outside skills directory', () => {
    const text = VALID_MANIFEST.replace(
      '      - skills/tpm-status-report',
      '      - shared/assets'
    );
    withRepo({
      manifestText: text,
      skills: {},
      body: ({ manifest, root, skillsRoot }) => {
        anyIncludes(
          collectErrors({ manifestPath: manifest, repoRoot: root, skillsRoot }),
          'must start with `skills/`'
        );
      },
    });
  });

  test('skill listed twice across plugins', () => {
    const text =
      VALID_MANIFEST +
      '  tpm-extras:\n' +
      '    name: Extras\n' +
      '    description: More skills.\n' +
      '    skills:\n' +
      '      - skills/tpm-status-report\n';
    withRepo({
      manifestText: text,
      skills: { 'tpm-status-report': false },
      body: ({ manifest, root, skillsRoot }) => {
        anyIncludes(
          collectErrors({ manifestPath: manifest, repoRoot: root, skillsRoot }),
          'already listed by plugin'
        );
      },
    });
  });

  test('accepts optional logo', () => {
    const text = VALID_MANIFEST.replace(
      '    description: Skills for TPMs.',
      '    description: Skills for TPMs.\n    logo: assets/logo.png'
    );
    withRepo({
      manifestText: text,
      skills: { 'tpm-status-report': false },
      body: ({ manifest, root, skillsRoot }) => {
        const logo = join(root, 'assets', 'logo.png');
        mkdirSync(dirname(logo));
        writeFileSync(logo, 'png');
        assert.deepEqual(collectErrors({ manifestPath: manifest, repoRoot: root, skillsRoot }), []);
      },
    });
  });

  test('rejects logo path outside repo root', () => {
    const text = VALID_MANIFEST.replace(
      '    description: Skills for TPMs.',
      '    description: Skills for TPMs.\n    logo: ../outside.png'
    );
    withRepo({
      manifestText: text,
      skills: { 'tpm-status-report': false },
      body: ({ manifest, root, skillsRoot }) => {
        writeFileSync(join(dirname(root), 'outside.png'), 'png');
        anyIncludes(
          collectErrors({ manifestPath: manifest, repoRoot: root, skillsRoot }),
          'logo must be a relative path under the repo root'
        );
      },
    });
  });

  test('rejects missing logo file', () => {
    const text = VALID_MANIFEST.replace(
      '    description: Skills for TPMs.',
      '    description: Skills for TPMs.\n    logo: assets/missing.png'
    );
    withRepo({
      manifestText: text,
      skills: { 'tpm-status-report': false },
      body: ({ manifest, root, skillsRoot }) => {
        anyIncludes(
          collectErrors({ manifestPath: manifest, repoRoot: root, skillsRoot }),
          'logo file not found: assets/missing.png'
        );
      },
    });
  });

  test('installable skill must be listed', () => {
    withRepo({
      manifestText: VALID_MANIFEST,
      skills: { 'tpm-status-report': false, 'tpm-raid-log': false },
      body: ({ manifest, root, skillsRoot }) => {
        anyIncludes(
          collectErrors({ manifestPath: manifest, repoRoot: root, skillsRoot }),
          'omits installable skill `skills/tpm-raid-log`'
        );
      },
    });
  });
});

/** Mirrors checkComponentLinks in Workiva/ai-marketplace scripts/validate-marketplace.ts. */
describe('published links', () => {
  const REF = 'skills/tpm-status-report/references/guide.md';

  function linkErrors({
    text,
    files = {},
    dangling = [],
  }: {
    text: string;
    files?: Record<string, string>;
    dangling?: readonly string[];
  }): string[] {
    return withRepo({
      manifestText: VALID_MANIFEST,
      skills: { 'tpm-status-report': false },
      body: ({ manifest, root, skillsRoot }) => {
        for (const [rel, body] of Object.entries({ [REF]: text, ...files })) {
          const path = join(root, rel);
          mkdirSync(dirname(path), { recursive: true });
          writeFileSync(path, body);
        }
        return collectErrors({ manifestPath: manifest, repoRoot: root, skillsRoot, dangling });
      },
    });
  }

  test('link into test folder is reported', () => {
    const errors = linkErrors({
      text: '[sample](../tests/fixtures/sample.json)',
      files: {
        'skills/tpm-status-report/tests/fixtures/sample.json': '{}',
      },
    });
    assert.equal(errors.length, 1);
    assert.ok(defined(errors[0]).includes('skills/tpm-status-report/tests/fixtures/sample.json'));
    assert.ok(defined(errors[0]).includes('does not ship'));
  });

  test('backticked relative path into test folder is reported', () => {
    assert.equal(linkErrors({ text: 'See `../tests/fixtures/sample.json`.' }).length, 1);
  });

  test('link into evals folder is reported', () => {
    const errors = linkErrors({
      text: '[case](../evals/case.md)',
      files: {
        'skills/tpm-status-report/evals/case.md': 'x',
      },
    });
    assert.equal(errors.length, 1);
  });

  test('link outside the plugin is reported', () => {
    const errors = linkErrors({ text: '[readme](../../../../README.md)' });
    assert.equal(errors.length, 1);
    assert.ok(defined(errors[0]).includes('points outside the plugin'));
  });

  test('link to a skill the plugin does not list is reported', () => {
    const errors = linkErrors({
      text: '[other](../../other-skill/SKILL.md)',
      files: {
        'skills/other-skill/README.md': 'x',
      },
    });
    assert.equal(errors.length, 1);
  });

  test('published targets and plain names pass', () => {
    const text =
      '[skill](../SKILL.md), `../references/`, [web](https://example.com/a/../b), ' +
      '[anchor](#top), and the `tests/fixtures/` folder are fine.';
    assert.deepEqual(linkErrors({ text }), []);
  });

  test('allowlisted dangling link passes', () => {
    const target = 'skills/tpm-status-report/tests/fixtures/sample.json';
    assert.deepEqual(
      linkErrors({ text: '[s](../tests/fixtures/sample.json)', files: {}, dangling: [target] }),
      []
    );
  });

  test('stale allowlist entry is reported', () => {
    const errors = linkErrors({
      text: 'No links.',
      files: {},
      dangling: ['skills/tpm-status-report/tests/x.json'],
    });
    assert.equal(errors.length, 1);
    assert.ok(defined(errors[0]).includes('matches no dangling link'));
    assert.ok(defined(errors[0]).includes('scripts/validate-marketplace.ts'));
  });

  test('linked paths strips anchors and skips urls', () => {
    assert.deepEqual(linkedPaths('[a](../b.md#c) [d](mailto:x@y.z) [e](/abs) `./f.json`'), [
      '../b.md',
      './f.json',
    ]);
  });

  test('is published leaves out test and evals', () => {
    assert.equal(isPublished('skills/tpm-a/SKILL.md'), true);
    assert.equal(isPublished('skills/tpm-a/references/test/x.md'), true);
    assert.equal(isPublished('skills/tpm-a/tests/x.md'), false);
    assert.equal(isPublished('skills/tpm-a/references/evals/x.md'), false);
    assert.equal(isPublished('skills/tpm-a'), false);
    assert.equal(isPublished('assets/logo.png'), false);
  });
});

describe('main', () => {
  function capture(): { lines: string[]; write: (line: string) => void } {
    const lines: string[] = [];
    return { lines, write: (line) => lines.push(line) };
  }

  test('main reports ok', () => {
    withRepo({
      manifestText: VALID_MANIFEST,
      skills: { 'tpm-status-report': false },
      body: ({ manifest, root, skillsRoot }) => {
        const out = capture();
        const code = main({
          manifestPath: manifest,
          repoRoot: root,
          skillsRoot,
          dangling: [],
          stdout: out.write,
        });
        assert.equal(code, 0);
        assert.ok(out.lines.join('\n').includes('validate_marketplace: OK'));
      },
    });
  });

  test('main applies dangling links', () => {
    const target = 'skills/tpm-status-report/tests/fixtures/sample.json';
    withRepo({
      manifestText: VALID_MANIFEST,
      skills: { 'tpm-status-report': false },
      body: ({ manifest, root, skillsRoot }) => {
        const ref = join(skillsRoot, 'tpm-status-report', 'references', 'guide.md');
        mkdirSync(dirname(ref));
        writeFileSync(ref, '[s](../tests/fixtures/sample.json)');
        const out = capture();
        const err = capture();
        const code = main({
          manifestPath: manifest,
          repoRoot: root,
          skillsRoot,
          dangling: [target],
          stdout: out.write,
          stderr: err.write,
        });
        assert.equal(code, 0, err.lines.join('\n'));
        assert.ok(out.lines.join('\n').includes('validate_marketplace: OK'));
      },
    });
  });

  test('main reports errors', () => {
    withRepo({
      manifestText: VALID_MANIFEST,
      skills: {},
      body: ({ manifest, root, skillsRoot }) => {
        const err = capture();
        const code = main({
          manifestPath: manifest,
          repoRoot: root,
          skillsRoot,
          stderr: err.write,
        });
        assert.equal(code, 1);
        assert.ok(err.lines.join('\n').includes('ERROR:'));
        assert.ok(defined(err.lines.at(-1)).startsWith('\nvalidate_marketplace: '));
      },
    });
  });

  test('the cli passes on the checked-in manifest', () => {
    const result = spawnSync(
      process.execPath,
      [join(import.meta.dirname, 'validate-marketplace.ts')],
      { encoding: 'utf8' }
    );
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, 'validate_marketplace: OK\n');
  });
});

describe('py repr', () => {
  test('matches Python repr for the values YAML can produce', () => {
    assert.equal(pyRepr("it's"), `"it's"`);
    assert.equal(pyRepr(`both ' and "`), `'both \\' and "'`);
    assert.equal(pyRepr('tab\there\\'), "'tab\\there\\\\'");
    assert.equal(pyRepr(1.5), '1.5');
    assert.equal(pyRepr(null), 'None');
    assert.equal(pyRepr(false), 'False');
    assert.equal(pyRepr({ a: [1, 'b'] }), "{'a': [1, 'b']}");
  });
});
