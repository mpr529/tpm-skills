import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  rmdirSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';

import { defined } from './assert-defined.ts';
import { splitFrontmatter, splitFrontmatterRaw } from './frontmatter.ts';
import {
  COMMAND_INTERCEPTION_RE,
  DESCRIPTION_CLAUSE_SPLIT_RE,
  EVALUATOR_BUILTIN_COMMANDS,
  fontLocationErrors,
  pythonFileErrors,
  runScriptErrors,
  shadowedCommands,
  variationSelectorErrors,
} from './skill-package-rules.ts';
import {
  collectErrorsAndWarnings,
  crossSkillFileErrors,
  discoverSkillsWithProcess,
  loadValidateConfig,
  main,
  parseChangelog,
  parseTriggers,
  CHANGELOG_HEADING_RE,
  CHANGELOG_HEADING_SCAN_RE,
  NEXT_H2_RE,
  NEXT_H2_SCAN_RE,
  nextH2From,
  processLinksSkill,
  pyRepr,
  pyStrip,
  readmeErrorsForNewSkills,
  REF_LINK_RE,
  REF_LINK_SCAN_RE,
  shippedSkillChanges,
  skillBodyLinksProcess,
  structureErrors,
  validateRelativeMarkdownLinks,
  packageVersionErrors,
  releaseField,
  SECOND_PERSON_RE,
  versionBumpErrors,
  versionSkipTrailers,
} from './validate-skills.ts';
import type { CollectOptions } from './validate-skills.ts';

function makeTmp(prefix: string): string {
  return realpathSync(mkdtempSync(join(tmpdir(), prefix)));
}

function write(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text, 'utf8');
}

interface SkillOptions {
  dirName?: string;
  /** `null` leaves the key out; `undefined` writes a default description with one trigger. */
  description?: string | null;
  includeName?: boolean;
  nameOverride?: string;
  version?: string | null;
  updated?: string | null;
  topLevelVersionFields?: boolean;
  /** `undefined` uses `version`; `null` leaves the `**Version:**` line out. */
  processVersion?: string | null;
  extraFrontmatter?: string;
  includeAuthor?: boolean;
  includeTags?: boolean;
  includeChangelog?: boolean;
  processExtra?: string;
  bodyExtra?: string;
  withProcessReference?: boolean;
  noProcessReferenceMarker?: boolean;
  processLinksBack?: boolean;
  bodyLinksProcess?: boolean;
  references?: Record<string, string>;
  mentionReferences?: boolean;
  referenceLinkInBody?: string;
  withTests?: boolean;
}

function writeSkill({
  skillsRoot,
  name,
  options = {},
}: {
  skillsRoot: string;
  name: string;
  options?: SkillOptions;
}): string {
  const {
    dirName,
    includeName = true,
    nameOverride,
    version = '1.0.0',
    updated = '2026-01-01',
    topLevelVersionFields = false,
    extraFrontmatter = '',
    includeAuthor = true,
    includeTags = true,
    includeChangelog = true,
    processExtra = '',
    bodyExtra = '',
    withProcessReference = true,
    noProcessReferenceMarker = false,
    processLinksBack = true,
    bodyLinksProcess = true,
    references,
    mentionReferences = true,
    referenceLinkInBody,
    withTests = true,
  } = options;
  const skillDir = join(skillsRoot, dirName ?? name);
  mkdirSync(skillDir, { recursive: true });

  const description =
    options.description === undefined
      ? `Triggers: "run the ${name} fixture". A sufficiently descriptive skill summary for tests. Not for: other fixtures.`
      : options.description;
  const fmLines = ['---'];
  if (includeName) fmLines.push(`name: ${nameOverride ?? name}`);
  if (description !== null) fmLines.push(`description: ${JSON.stringify(description)}`);
  if (topLevelVersionFields) fmLines.push(`version: ${version}`, `updated: ${updated}`);
  const metadataLines: string[] = [];
  if (includeAuthor) metadataLines.push('  author: TPM Skills Repository <tech-pmo@workiva.com>');
  if (includeTags) metadataLines.push('  tags: [tpm, test]');
  if (version !== null) metadataLines.push(`  version: "${version}"`);
  if (updated !== null) metadataLines.push(`  updated: "${updated}"`);
  if (metadataLines.length) fmLines.push('metadata:', ...metadataLines);
  if (extraFrontmatter) fmLines.push(extraFrontmatter);
  fmLines.push('---');

  const bodyParts = [
    '',
    '## Purpose',
    '',
    '- Skill purpose.',
    '',
    '## Task detection',
    '',
    'Skill body text.',
    '',
    '## Prerequisites',
    '',
    '- Nothing.',
    '',
    '## Instructions',
    '',
    '1. Use run_script to do the task.',
    '',
    '## Examples',
    '',
    'Example text.',
    '',
    '## Quality rules',
    '',
    '- A rule.',
    '',
    '## Troubleshooting',
    '',
    '- A tool call returns an error: report it and validate the input.',
    '',
    '## Limitations',
    '',
    '- A limit.',
  ];
  if (references !== undefined) {
    for (const [filename, content] of Object.entries(references)) {
      write(join(skillDir, 'references', filename), content);
    }
    mkdirSync(join(skillDir, 'references'), { recursive: true });
    if (mentionReferences) {
      const names = Object.keys(references).map((file) => `references/${file}`);
      bodyParts.push(`See ${names.join(', ')} for supporting material.`);
    }
  }
  if (referenceLinkInBody) bodyParts.push(`See ${referenceLinkInBody} for details.`);
  if (withProcessReference && bodyLinksProcess) {
    bodyParts.push('See references/process-reference.md for the full process.');
  }
  if (bodyExtra) bodyParts.push(bodyExtra);
  write(join(skillDir, 'SKILL.md'), `${fmLines.join('\n')}\n${bodyParts.join('\n')}\n`);

  if (noProcessReferenceMarker) write(join(skillDir, '.no-process-reference'), '');

  if (withTests) {
    write(
      join(skillDir, 'tests', 'skill.test.ts'),
      "import test from 'node:test';\n\nimport { registerPackageSmoke, Skill } from '../../../scripts/skill-smoke.ts';\n\n" +
        'registerPackageSmoke(new Skill(import.meta.filename));\n' +
        "test('ok', () => {});\n"
    );
  }

  if (withProcessReference) {
    const processVersion =
      options.processVersion === undefined ? (version ?? '1.0.0') : options.processVersion;
    const procLines = ['# Process Reference', ''];
    if (processVersion !== null) procLines.push(`**Version:** ${processVersion}`);
    procLines.push('');
    procLines.push(
      processLinksBack
        ? 'See [SKILL.md](../SKILL.md) for the skill definition.'
        : 'No link back here.'
    );
    procLines.push('', '## Common failure modes', '', '## Related skills');
    if (includeChangelog && processVersion !== null) {
      procLines.push(
        '',
        '## Changelog',
        '',
        '| Version | Date | Author | Changes |',
        '| ------- | ---- | ------ | ------- |',
        `| ${processVersion} | ${updated || '2026-01-01'} | TPM Skills Repository | Test fixture |`
      );
    }
    if (processExtra) procLines.push('', processExtra);
    write(join(skillDir, 'references', 'process-reference.md'), procLines.join('\n'));
  }

  return skillDir;
}

function patchedRepo(): { root: string; skills: string; config: string } {
  const root = makeTmp('validate-skills-');
  const skills = join(root, 'skills');
  mkdirSync(skills, { recursive: true });
  return { root, skills, config: join(root, 'scripts', 'validate_skills.config.json') };
}

/** Each git call in a temp repo carries its own identity; no git config is written. */
function git(cwd: string, ...args: string[]): string {
  return execFileSync(
    'git',
    [
      '-c',
      'user.name=Test User',
      '-c',
      'user.email=test@example.com',
      '-c',
      'commit.gpgsign=false',
      ...args,
    ],
    { cwd, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }
  ).trim();
}

const CLEAN_SCRIPT = `#!/usr/bin/env node
function main(): void {
  if (process.argv.length > 2) throw new Error('usage: build');
}

main();
`;

const SHARED_A =
  'Triggers: "shared trigger phrase", "skill a only". Uses a shared phrase. Not for: x.';
const SHARED_B = 'Triggers: "Shared Trigger Phrase", "skill b only". Also uses it. Not for: x.';

describe('config', () => {
  let tmp = '';
  beforeEach(() => {
    tmp = makeTmp('validate-skills-config-');
  });
  afterEach(() => rmSync(tmp, { recursive: true, force: true }));

  test('defaults when no config file', () => {
    assert.deepEqual(loadValidateConfig(join(tmp, 'does-not-exist.json')), {
      cursor_description_max: 1024,
      skill_md_max_chars: 15000,
      description_min_chars: 50,
      description_max_chars: 150,
      script_lint_exempt: {},
      write_gates: {},
      third_party_bundles_allowed: {},
    });
  });

  test('merges partial overrides', () => {
    const path = join(tmp, 'cfg.json');
    write(path, '{"cursor_description_max": 500}');
    assert.equal(loadValidateConfig(path).cursor_description_max, 500);
  });

  test('ignores unknown and underscore keys', () => {
    const path = join(tmp, 'cfg.json');
    write(path, '{"unknown_key": 1, "_comment": "note"}');
    const cfg = loadValidateConfig(path);
    assert.ok(!('unknown_key' in cfg));
    assert.ok(!('_comment' in cfg));
    assert.equal(cfg.cursor_description_max, 1024);
  });

  test('rejects values of the wrong type', () => {
    const path = join(tmp, 'cfg.json');
    write(path, '{"cursor_description_max": "500"}');
    assert.throws(() => loadValidateConfig(path), /cursor_description_max.*must be a number/);
    write(path, '{"write_gates": {"a-skill": "Write gate"}}');
    assert.throws(() => loadValidateConfig(path), /write_gates.*string lists/);
  });
});

describe('frontmatter parsing', () => {
  test('split frontmatter raw no delim', () => {
    assert.deepEqual(splitFrontmatterRaw('no frontmatter here\nmore text'), [
      null,
      'no frontmatter here\nmore text',
    ]);
  });

  test('split frontmatter raw newline closed', () => {
    assert.deepEqual(splitFrontmatterRaw('---\nname: x\n---\nbody text'), ['name: x', 'body text']);
  });

  test('split frontmatter raw eof closed', () => {
    assert.deepEqual(splitFrontmatterRaw('---\nname: x\n---'), ['name: x', '']);
  });

  test('split frontmatter parses folded description', () => {
    const [fm, body] = splitFrontmatter(
      '---\nname: x\ndescription: >-\n  Line one\n  line two\n---\nbody'
    );
    assert.deepEqual(fm, { name: 'x', description: 'Line one line two' });
    assert.equal(body, 'body');
  });

  test('split frontmatter keeps updated as string', () => {
    const [fm] = splitFrontmatter('---\nupdated: 2026-01-01\nversion: 1.2.3\n---\n');
    assert.deepEqual(fm, { updated: '2026-01-01', version: '1.2.3' });
  });

  test('split frontmatter rejects unquoted colon in plain description', () => {
    assert.throws(
      () =>
        splitFrontmatter(
          '---\nname: x\ndescription: Build a plan. Triggers: program plan, kickoff\n---\n'
        ),
      /not valid YAML/
    );
  });

  test('split frontmatter rejects duplicate keys', () => {
    assert.throws(() => splitFrontmatter('---\nname: x\nname: y\n---\n'), /not valid YAML/);
  });

  test('split frontmatter rejects non mapping', () => {
    assert.throws(() => splitFrontmatter('---\n- a\n- b\n---\n'), /YAML mapping/);
  });

  test('split frontmatter returns none fm without delimiter', () => {
    assert.deepEqual(splitFrontmatter('no frontmatter here'), [null, 'no frontmatter here']);
  });
});

describe('link helper', () => {
  test('skill body links process both needles', () => {
    assert.ok(skillBodyLinksProcess('See references/process-reference.md'));
    assert.ok(skillBodyLinksProcess('[x](references/process-reference.md#top)'));
    assert.ok(!skillBodyLinksProcess('See process-reference.md'));
  });

  test('skill body links process absent', () => {
    assert.ok(!skillBodyLinksProcess('No mention here.'));
  });

  test('process links skill self link', () => {
    assert.ok(processLinksSkill('See [here](../SKILL.md).'));
    assert.ok(processLinksSkill('See [here](../SKILL.md#quality-rules).'));
  });

  test('process links skill requires the parent path', () => {
    assert.ok(!processLinksSkill('See [here](SKILL.md).'));
    assert.ok(!processLinksSkill('See [here](./SKILL.md).'));
  });

  test('process links skill cross skill link not counted', () => {
    assert.ok(!processLinksSkill('See [other](../other-skill/SKILL.md).'));
  });

  test('process links skill absent', () => {
    assert.ok(!processLinksSkill('No mention here.'));
  });
});

describe('markdown link validation', () => {
  let repoRoot = '';
  let skillsRoot = '';
  let skillDir = '';
  beforeEach(() => {
    repoRoot = makeTmp('validate-skills-links-');
    skillsRoot = join(repoRoot, 'skills');
    skillDir = join(skillsRoot, 'sample');
    mkdirSync(skillDir, { recursive: true });
  });
  afterEach(() => rmSync(repoRoot, { recursive: true, force: true }));

  function linkErrors(): string[] {
    const errors: string[] = [];
    validateRelativeMarkdownLinks({ skillDir: 'sample', errors, skillsDir: skillsRoot, repoRoot });
    return errors;
  }

  test('valid relative link no error', () => {
    write(join(skillDir, 'other.md'), 'Other file.');
    write(join(skillDir, 'SKILL.md'), '[link](other.md)');
    assert.deepEqual(linkErrors(), []);
  });

  test('missing target file errors', () => {
    write(join(skillDir, 'SKILL.md'), '[link](missing.md)');
    const errors = linkErrors();
    assert.equal(errors.length, 1);
    assert.ok(defined(errors[0]).includes('Broken Markdown link'));
  });

  test('link escaping repository errors', () => {
    write(join(skillDir, 'SKILL.md'), '[link](../../../escape.md)');
    const errors = linkErrors();
    assert.equal(errors.length, 1);
    assert.ok(defined(errors[0]).includes('escapes the repository'));
  });

  test('non relative link schemes are skipped', () => {
    write(
      join(skillDir, 'SKILL.md'),
      [
        '[a](http://example.com/nope.md)',
        '[b](https://example.com/nope.md)',
        '[c](mailto:nope@example.com)',
        '[d](data:text/plain,nope)',
        '[e](#anchor)',
        '[f](/absolute/nope.md)',
      ].join('\n')
    );
    assert.deepEqual(linkErrors(), []);
  });

  test('link with fragment resolves ignoring fragment', () => {
    write(join(skillDir, 'file.md'), 'Target.');
    write(join(skillDir, 'SKILL.md'), '[link](file.md#section)');
    assert.deepEqual(linkErrors(), []);
  });
});

describe('discover skills with process', () => {
  let tmp = '';
  let skillsRoot = '';
  beforeEach(() => {
    tmp = makeTmp('validate-skills-discover-');
    skillsRoot = join(tmp, 'skills');
  });
  afterEach(() => rmSync(tmp, { recursive: true, force: true }));

  test('skill with process reference is included', () => {
    writeSkill({ skillsRoot, name: 'sample-skill' });
    const errors: string[] = [];
    assert.deepEqual(discoverSkillsWithProcess(errors, skillsRoot), new Set(['sample-skill']));
    assert.deepEqual(errors, []);
  });

  test('skill without process reference errors', () => {
    writeSkill({ skillsRoot, name: 'sample-skill', options: { withProcessReference: false } });
    const errors: string[] = [];
    assert.deepEqual(discoverSkillsWithProcess(errors, skillsRoot), new Set());
    assert.equal(errors.length, 1);
    assert.ok(defined(errors[0]).includes('skills/sample-skill/references/process-reference.md'));
    assert.ok(defined(errors[0]).includes('.no-process-reference'));
  });

  test('skill with no process reference marker is exempt', () => {
    writeSkill({
      skillsRoot,
      name: 'sample-skill',
      options: {
        withProcessReference: false,
        noProcessReferenceMarker: true,
      },
    });
    const errors: string[] = [];
    assert.deepEqual(discoverSkillsWithProcess(errors, skillsRoot), new Set());
    assert.deepEqual(errors, []);
  });
});

describe('collect errors and warnings', () => {
  let repo = { root: '', skills: '', config: '' };
  let skillsRoot = '';
  beforeEach(() => {
    repo = patchedRepo();
    skillsRoot = repo.skills;
  });
  afterEach(() => rmSync(repo.root, { recursive: true, force: true }));

  function collect(options: CollectOptions = {}): { errors: string[]; warnings: string[] } {
    return collectErrorsAndWarnings({ repoRoot: repo.root, ...options });
  }

  function hasError(text: string): boolean {
    return collect().errors.some((e) => e.includes(text));
  }

  test('minimal valid skill has no errors or warnings', () => {
    writeSkill({ skillsRoot, name: 'sample-skill' });
    assert.deepEqual(collect(), { errors: [], warnings: [] });
  });

  test('skill md without frontmatter is collected', () => {
    const skillDir = join(skillsRoot, 'sample-skill');
    write(join(skillDir, 'SKILL.md'), 'No YAML frontmatter here.\n');
    write(join(skillDir, '.no-process-reference'), '');
    assert.ok(hasError('must start with YAML frontmatter'));
  });

  test('broken relative markdown link is collected', () => {
    writeSkill({ skillsRoot, name: 'sample-skill', options: { bodyExtra: '[x](nope.md)' } });
    assert.ok(hasError('Broken Markdown link'));
  });

  test('missing skills dir errors and returns early', () => {
    rmdirSync(skillsRoot);
    const { errors, warnings } = collect();
    assert.equal(errors.length, 1);
    assert.ok(defined(errors[0]).includes('Missing skills directory'));
    assert.deepEqual(warnings, []);
  });

  test('name missing', () => {
    writeSkill({ skillsRoot, name: 'sample-skill', options: { includeName: false } });
    assert.ok(hasError('missing required key: name'));
  });

  test('name mismatched with directory', () => {
    writeSkill({ skillsRoot, name: 'sample-skill', options: { nameOverride: 'other-name' } });
    assert.ok(hasError('must match directory'));
  });

  test('description missing', () => {
    writeSkill({ skillsRoot, name: 'sample-skill', options: { description: null } });
    assert.ok(hasError('missing required key: description'));
  });

  test('missing author errors', () => {
    writeSkill({ skillsRoot, name: 'sample-skill', options: { includeAuthor: false } });
    assert.ok(hasError('missing required key: metadata.author'));
  });

  test('missing tags errors', () => {
    writeSkill({ skillsRoot, name: 'sample-skill', options: { includeTags: false } });
    assert.ok(hasError('missing required key: metadata.tags'));
  });

  test('top level author and tags error', () => {
    writeSkill({
      skillsRoot,
      name: 'sample-skill',
      options: {
        includeAuthor: false,
        includeTags: false,
        extraFrontmatter: 'author: TPM Skills Repository\ntags: [tpm]',
      },
    });
    const { errors } = collect();
    assert.ok(errors.some((e) => e.includes('author must sit under the metadata: mapping')));
    assert.ok(errors.some((e) => e.includes('tags must sit under the metadata: mapping')));
  });

  test('ci only skill skips author tags', () => {
    writeSkill({
      skillsRoot,
      name: 'ci-only',
      options: {
        includeAuthor: false,
        includeTags: false,
        noProcessReferenceMarker: true,
        withProcessReference: false,
      },
    });
    const { errors } = collect();
    assert.ok(!errors.some((e) => e.includes('missing required key: author')));
    assert.ok(!errors.some((e) => e.includes('missing required key: tags')));
  });

  test('empty author errors', () => {
    writeSkill({
      skillsRoot,
      name: 'sample-skill',
      options: {
        includeAuthor: false,
        includeTags: false,
        version: null,
        updated: null,
        extraFrontmatter: 'metadata:\n  author:\n  tags: [tpm]',
      },
    });
    assert.ok(hasError('metadata.author must be a non-empty string'));
  });

  test('an author without the contact email errors', () => {
    for (const author of ['TPM Skills Repository', 'TPM Skills Repository <someone@example.com>']) {
      writeSkill({
        skillsRoot,
        name: 'sample-skill',
        options: {
          includeAuthor: false,
          includeTags: false,
          version: null,
          updated: null,
          extraFrontmatter: `metadata:\n  author: ${author}\n  tags: [tpm]`,
        },
      });
      assert.ok(hasError('must be a name plus the contact address'), author);
    }
  });

  test('an author with the contact email passes', () => {
    writeSkill({ skillsRoot, name: 'sample-skill' });
    assert.ok(!collect().errors.some((e) => e.includes('metadata.author')));
  });

  test('empty tags errors', () => {
    writeSkill({
      skillsRoot,
      name: 'sample-skill',
      options: {
        includeAuthor: false,
        includeTags: false,
        version: null,
        updated: null,
        extraFrontmatter:
          'metadata:\n  author: TPM Skills Repository <tech-pmo@workiva.com>\n  tags: []',
      },
    });
    assert.ok(hasError('metadata.tags must include at least one keyword'));
  });

  test('strict duplicate triggers promotes only duplicate phrase', () => {
    writeSkill({ skillsRoot, name: 'skill-a', options: { description: SHARED_A } });
    writeSkill({ skillsRoot, name: 'skill-b', options: { description: SHARED_B } });
    const { errors, warnings } = collect({ strictDuplicateTriggers: true });
    assert.ok(errors.some((e) => e.includes('Duplicate trigger phrase')));
    assert.deepEqual(warnings, []);
  });

  test('description empty string', () => {
    writeSkill({ skillsRoot, name: 'sample-skill', options: { description: '' } });
    assert.ok(hasError('must be a non-empty string'));
  });

  test('description exceeds configured max length', () => {
    writeSkill({ skillsRoot, name: 'sample-skill', options: { description: 'x'.repeat(1025) } });
    assert.ok(hasError('exceeds'));
  });

  test('duplicate quoted phrase across two skills warns', () => {
    writeSkill({ skillsRoot, name: 'skill-a', options: { description: SHARED_A } });
    writeSkill({ skillsRoot, name: 'skill-b', options: { description: SHARED_B } });
    const { errors, warnings } = collect();
    assert.deepEqual(errors, []);
    assert.ok(warnings.some((w) => w.includes('Duplicate trigger phrase')));
  });

  test('strict duplicate triggers promotes duplicate phrase to error', () => {
    writeSkill({ skillsRoot, name: 'skill-a', options: { description: SHARED_A } });
    writeSkill({ skillsRoot, name: 'skill-b', options: { description: SHARED_B } });
    const { errors, warnings } = collect({ strictDuplicateTriggers: true });
    assert.deepEqual(warnings, []);
    assert.ok(errors.some((e) => e.includes('Duplicate trigger phrase')));
  });

  test('non semver version errors', () => {
    writeSkill({ skillsRoot, name: 'sample-skill', options: { version: '1.0' } });
    const { errors, warnings } = collect();
    assert.deepEqual(warnings, []);
    assert.ok(errors.some((e) => e.includes('does not match semver')));
  });

  test('missing version errors', () => {
    writeSkill({ skillsRoot, name: 'sample-skill', options: { version: null } });
    assert.ok(hasError('missing required key: metadata.version'));
  });

  test('missing updated errors', () => {
    writeSkill({ skillsRoot, name: 'sample-skill', options: { updated: null } });
    assert.ok(hasError('missing required key: metadata.updated'));
  });

  test('invalid updated format errors', () => {
    writeSkill({ skillsRoot, name: 'sample-skill', options: { updated: '09/22/2026' } });
    assert.ok(hasError('updated should use YYYY-MM-DD'));
  });

  test('ci only skill skips updated and changelog', () => {
    writeSkill({
      skillsRoot,
      name: 'ci-only',
      options: {
        updated: null,
        includeChangelog: false,
        noProcessReferenceMarker: true,
        withProcessReference: false,
      },
    });
    const { errors } = collect();
    assert.ok(!errors.some((e) => e.includes('missing required key: metadata.updated')));
    assert.ok(!errors.some((e) => e.includes('Changelog')));
  });

  test('missing changelog section errors', () => {
    writeSkill({ skillsRoot, name: 'sample-skill', options: { includeChangelog: false } });
    assert.ok(collect().errors.some((e) => e.includes('Changelog') && e.includes('1.0.0')));
  });

  test('changelog without current version errors', () => {
    writeSkill({
      skillsRoot,
      name: 'sample-skill',
      options: {
        version: '1.0.1',
        includeChangelog: false,
        processExtra:
          '## Changelog\n\n| Version | Changes |\n| ------- | ------- |\n| 1.0.0   | Initial |\n',
      },
    });
    assert.ok(collect().errors.some((e) => e.includes('Changelog') && e.includes('1.0.1')));
  });

  test('reference markdown filename not snake case errors', () => {
    writeSkill({
      skillsRoot,
      name: 'sample-skill',
      options: { references: { 'BadName.md': 'content' } },
    });
    assert.ok(hasError('lowercase_snake_case'));
  });

  test('references dir present but body omits references pointer errors', () => {
    writeSkill({
      skillsRoot,
      name: 'sample-skill',
      options: {
        references: { 'good_name.md': 'content' },
        mentionReferences: false,
        bodyLinksProcess: false,
      },
    });
    assert.ok(hasError('must point to its references/ material'));
  });

  test('valid reference link in body no error', () => {
    writeSkill({
      skillsRoot,
      name: 'sample-skill',
      options: {
        references: { 'good_file.md': 'content' },
        referenceLinkInBody: 'references/good_file.md',
      },
    });
    assert.deepEqual(collect(), { errors: [], warnings: [] });
  });

  test('dangling reference link in body errors', () => {
    writeSkill({
      skillsRoot,
      name: 'sample-skill',
      options: { referenceLinkInBody: 'references/missing_file.md' },
    });
    assert.ok(hasError('Broken reference link'));
  });

  test('nested path references not matched by ref link re', () => {
    assert.ok(REF_LINK_RE.test('See references/real_file.md for details'));
    assert.ok(!REF_LINK_RE.test('See foo/references/nested.md for details'));
  });

  test('no process reference marker skips all process checks', () => {
    writeSkill({
      skillsRoot,
      name: 'sample-skill',
      options: {
        withProcessReference: false,
        noProcessReferenceMarker: true,
        bodyLinksProcess: false,
      },
    });
    assert.deepEqual(collect().errors, []);
  });

  test('process reference missing version line errors', () => {
    writeSkill({ skillsRoot, name: 'sample-skill', options: { processVersion: null } });
    assert.ok(hasError('must declare **Version:**'));
  });

  test('version mismatch between skill and process reference errors', () => {
    writeSkill({
      skillsRoot,
      name: 'sample-skill',
      options: { version: '1.0.0', processVersion: '2.0.0' },
    });
    assert.ok(hasError('Version mismatch'));
  });

  test('matching skill and process reference versions no error', () => {
    writeSkill({ skillsRoot, name: 'sample-skill', options: { version: '1.0.0' } });
    assert.deepEqual(collect(), { errors: [], warnings: [] });
  });

  test('process reference not linking back to skill errors', () => {
    writeSkill({ skillsRoot, name: 'sample-skill', options: { processLinksBack: false } });
    assert.ok(hasError('process-reference.md must link to'));
  });

  test('skill body not linking to process reference errors', () => {
    writeSkill({ skillsRoot, name: 'sample-skill', options: { bodyLinksProcess: false } });
    assert.ok(hasError('SKILL.md must point to references/process-reference.md'));
  });
});

describe('evals exclusion', () => {
  const FIXTURE = '# Fixture\n\n[placeholder](missing.md)\n\n## Changelog\n\n| a | b |\n';
  let repo = { root: '', skills: '', config: '' };
  let skill = '';
  beforeEach(() => {
    repo = patchedRepo();
    skill = writeSkill({
      skillsRoot: repo.skills,
      name: 'sample-skill',
      options: { references: { 'notes.md': 'x\n' } },
    });
  });
  afterEach(() => rmSync(repo.root, { recursive: true, force: true }));

  function plant(rel: string, name = 'Case-File.md'): void {
    write(join(skill, rel, name), FIXTURE);
  }

  function collect(): { errors: string[]; warnings: string[] } {
    return collectErrorsAndWarnings({ repoRoot: repo.root });
  }

  test('fixtures under evals are skipped', () => {
    for (const rel of ['evals', 'evals/files', 'references/evals', 'references/evals/files']) {
      plant(rel);
    }
    assert.deepEqual(collect(), { errors: [], warnings: [] });
  });

  test('same content outside evals still errors', () => {
    plant('fixtures');
    plant('references');
    const { errors } = collect();
    assert.ok(errors.some((e) => e.includes('Broken Markdown link')));
    assert.ok(errors.some((e) => e.includes('`## Changelog` sections')));
    assert.ok(errors.some((e) => e.includes('lowercase_snake_case')));
  });

  test('each validator skips evals on its own', () => {
    plant('references/evals');
    const linkErrors: string[] = [];
    validateRelativeMarkdownLinks({
      skillDir: 'sample-skill',
      errors: linkErrors,
      skillsDir: repo.skills,
      repoRoot: repo.root,
    });
    assert.deepEqual(linkErrors, []);
    assert.deepEqual(collect().errors, []);
  });

  test('mixed case evals directories are rejected', () => {
    for (const rel of ['Evals', 'references/EVALS'])
      mkdirSync(join(skill, rel), { recursive: true });
    const messages = collect().errors.filter((e) => e.includes('lowercase `evals/`'));
    assert.equal(messages.length, 2);
    assert.ok(messages.some((e) => e.includes('skills/sample-skill/Evals')));
    assert.ok(messages.some((e) => e.includes('skills/sample-skill/references/EVALS')));
    assert.ok(messages.every((e) => e.includes('rename it')));
  });

  test('mixed case evals content is not skipped', () => {
    plant('Evals');
    assert.ok(collect().errors.some((e) => e.includes('Broken Markdown link')));
  });

  test('lowercase evals directory and evals file are accepted', () => {
    mkdirSync(join(skill, 'evals'));
    mkdirSync(join(skill, 'references', 'evals'));
    write(join(skill, 'references', 'evals.md'), 'Eval notes.\n');
    appendFileSync(join(skill, 'SKILL.md'), '\nSee references/evals.md.\n');
    assert.deepEqual(collect().errors, []);
  });
});

describe('trigger parsing', () => {
  test('parses quoted list and not for', () => {
    const [phrases, notFor, error] = parseTriggers(
      'Triggers: "first phrase", "/tpm-x". Does a thing. Not for: other work (use tpm-y).'
    );
    assert.equal(error, null);
    assert.deepEqual(phrases, ['first phrase', '/tpm-x']);
    assert.equal(notFor, 'Not for: other work (use tpm-y).');
  });

  test('not for is not counted as triggers', () => {
    const [phrases, , error] = parseTriggers(
      'Triggers: "only one". Lead. Not for: "quoted aside" work.'
    );
    assert.equal(error, null);
    assert.deepEqual(phrases, ['only one']);
  });

  test('missing label', () => {
    assert.match(parseTriggers('Mentions "a phrase" but no label.')[2] ?? '', /must include/);
  });

  test('unquoted list rejected', () => {
    assert.match(parseTriggers('Triggers: program plan, kickoff. Lead.')[2] ?? '', /double-quoted/);
  });

  test('missing period rejected', () => {
    assert.match(parseTriggers('Triggers: "a phrase", "b phrase"')[2] ?? '', /double-quoted/);
  });

  test('the description must start with the triggers list', () => {
    assert.match(
      parseTriggers('Lead. Triggers: "a phrase". Not for: x (use y).')[2] ?? '',
      /must start with the `Triggers:` list/
    );
  });

  test('the first trigger phrase must end within the window', () => {
    const late = `Triggers: "${'x'.repeat(60)}", "short one". Lead.`;
    assert.match(parseTriggers(late)[2] ?? '', /within the first 60 characters/);
  });

  test('the first trigger phrase may end at the window edge', () => {
    const text = `Triggers: "${'x'.repeat(48)}", "short one". Lead.`;
    assert.equal(text.indexOf('",') + 1, 60);
    const [phrases, , error] = parseTriggers(text);
    assert.equal(error, null);
    assert.equal(phrases[0], 'x'.repeat(48));
  });

  test('summary sentences may follow the list', () => {
    const [phrases, notFor, error] = parseTriggers('Triggers: "a phrase". One. Two sentences.');
    assert.equal(error, null);
    assert.deepEqual(phrases, ['a phrase']);
    assert.equal(notFor, null);
  });

  test('a summary is required after the list', () => {
    for (const text of ['Triggers: "a phrase".', 'Triggers: "a phrase". Not for: x (use y).']) {
      assert.match(parseTriggers(text)[2] ?? '', /what the skill does/, text);
    }
  });

  test('two labels rejected', () => {
    assert.match(parseTriggers('Triggers: "a". Triggers: "b".')[2] ?? '', /exactly one/);
  });

  test('empty phrase rejected', () => {
    assert.match(parseTriggers('Triggers: "a", "  ". Lead.')[2] ?? '', /empty phrase/);
  });
});

describe('validator text and pattern rules', () => {
  test('py repr matches Python repr for the values JSON can carry', () => {
    assert.equal(pyRepr(null), 'None');
    assert.equal(pyRepr(true), 'True');
    assert.equal(pyRepr([1, { a: 2.5 }]), "[1, {'a': 2.5}]");
    assert.equal(pyRepr(1e-5), '1e-05');
    assert.equal(pyRepr(1.5e-7), '1.5e-07');
    assert.equal(pyRepr(0.0001), '0.0001');
    assert.equal(pyRepr(1e21), '1e+21');
    assert.equal(pyRepr(123456789), '123456789');
    assert.equal(pyRepr("it's"), '"it\'s"');
    assert.equal(pyRepr('a\tb\\c\u00a0d\u200be\u{1F680}'), "'a\\tb\\\\c\\xa0d\\u200be\u{1F680}'");
  });

  test('py strip removes exactly the characters Python str.strip() removes', () => {
    assert.equal(pyStrip('\x1c\u3000 a b\u00a0\t\x85'), 'a b');
    assert.equal(pyStrip('\u200bx\u200b'), '\u200bx\u200b');
    assert.equal(pyStrip('\x1fa\x1b'), 'a\x1b');
    assert.equal(pyStrip(' \n\r\v\f'), '');
  });

  test('next h2 from treats ^ as a real line start, like pattern.search(text, pos)', () => {
    const text = 'x## a\n## b\n';
    assert.equal(nextH2From(text, 1)?.index, 6);
    assert.equal(nextH2From(text, 7), undefined);
    assert.equal(nextH2From(text)?.index, 6);
    assert.ok(!NEXT_H2_RE.global && !NEXT_H2_RE.sticky);
  });

  test('each global scan pattern matches its non-global twin', () => {
    for (const [one, scan] of [
      [NEXT_H2_RE, NEXT_H2_SCAN_RE],
      [CHANGELOG_HEADING_RE, CHANGELOG_HEADING_SCAN_RE],
      [REF_LINK_RE, REF_LINK_SCAN_RE],
    ] as const) {
      assert.equal(scan.source, one.source);
      assert.equal(scan.flags, `g${one.flags}`);
    }
  });

  test('description length counts code points, like Python len', () => {
    const repo = patchedRepo();
    try {
      const lead = 'Triggers: "sample rocket phrase". ';
      const tail = ' Not for: x.';
      const rockets = '\u{1F680}'.repeat(150 - lead.length - tail.length);
      const description = `${lead}${rockets}${tail}`;
      assert.equal([...description].length, 150);
      assert.ok(description.length > 150);
      writeSkill({ skillsRoot: repo.skills, name: 'sample-skill', options: { description } });
      assert.deepEqual(collectErrorsAndWarnings({ repoRoot: repo.root }).errors, []);
    } finally {
      rmSync(repo.root, { recursive: true, force: true });
    }
  });

  test('a CRLF SKILL.md and process-reference.md validate like LF files', () => {
    const repo = patchedRepo();
    try {
      const skill = writeSkill({ skillsRoot: repo.skills, name: 'sample-skill' });
      for (const name of ['SKILL.md', 'references/process-reference.md']) {
        const path = join(skill, name);
        write(path, readFileSync(path, 'utf8').replace(/\n/g, '\r\n'));
      }
      assert.deepEqual(collectErrorsAndWarnings({ repoRoot: repo.root }), {
        errors: [],
        warnings: [],
      });
    } finally {
      rmSync(repo.root, { recursive: true, force: true });
    }
  });
});

function changelog(rows: string[], header = '| Version | Date | Author | Changes |'): string {
  return [
    '# Doc',
    '',
    '**Version:** 1.0.0',
    '',
    '## Changelog',
    '',
    header,
    '| --- | --- | --- | --- |',
    ...rows,
    '',
    '## Next section',
    '',
    '| 9.9.9 | not | a | changelog |',
  ].join('\n');
}

describe('changelog parsing', () => {
  test('valid table', () => {
    const [rows, errors] = parseChangelog(
      changelog([
        '| 1.1.0 | 2026-02-01 | TPM Skills Repository | Added a step |',
        '| 1.0.0 | 2026-01-01 | Jane Doe | Initial |',
      ])
    );
    assert.deepEqual(errors, []);
    assert.deepEqual(
      rows?.map((r) => r.version),
      ['1.1.0', '1.0.0']
    );
  });

  test('padded header accepted', () => {
    const [, errors] = parseChangelog(
      changelog(
        ['| 1.0.0   | 2026-01-01 | TPM Skills Repository | Initial |'],
        '| Version | Date       | Author                | Changes |'
      )
    );
    assert.deepEqual(errors, []);
  });

  test('wrong header', () => {
    const [, errors] = parseChangelog(
      changelog(['| 1.0.0 | 2026-01-01 | TPM | Initial |'], '| Version | Date | Changes | Author |')
    );
    assert.ok(errors.some((e) => e.includes('header must be exactly')));
  });

  test('ascending rows rejected', () => {
    const [, errors] = parseChangelog(
      changelog(['| 1.0.0 | 2026-01-01 | TPM | Initial |', '| 1.1.0 | 2026-02-01 | TPM | Later |'])
    );
    assert.ok(errors.some((e) => e.includes('newest version first')));
  });

  test('duplicate version rejected', () => {
    const [, errors] = parseChangelog(
      changelog(['| 1.0.0 | 2026-01-02 | TPM | Again |', '| 1.0.0 | 2026-01-01 | TPM | Initial |'])
    );
    assert.ok(errors.some((e) => e.includes('strictly descending')));
  });

  test('bad date rejected', () => {
    for (const date of ['', 'Sep 2026', '2026-13-01']) {
      const [, errors] = parseChangelog(changelog([`| 1.0.0 | ${date} | TPM | Initial |`]));
      assert.ok(
        errors.some((e) => e.includes('Date must be YYYY-MM-DD')),
        date
      );
    }
  });

  test('blank or dash author rejected', () => {
    for (const author of ['', '—']) {
      const [, errors] = parseChangelog(
        changelog([`| 1.0.0 | 2026-01-01 | ${author} | Initial |`])
      );
      assert.ok(
        errors.some((e) => e.includes('Author is empty')),
        author
      );
    }
  });

  test('escaped pipe in changes is one cell', () => {
    const [rows, errors] = parseChangelog(
      changelog(['| 1.0.0 | 2026-01-01 | TPM | Uses `a \\| b` |'])
    );
    assert.deepEqual(errors, []);
    assert.equal(rows?.[0]?.changes, 'Uses `a \\| b`');
  });

  test('non semver version rejected', () => {
    const [, errors] = parseChangelog(changelog(['| 1.2 | 2026-01-01 | TPM | Old |']));
    assert.ok(errors.some((e) => e.includes('not semver')));
  });

  test('missing section', () => {
    const [rows, errors] = parseChangelog('# Doc\n\nNo changelog.\n');
    assert.equal(rows, null);
    assert.ok(errors.length);
  });
});

describe('new catalog rule', () => {
  let repo = { root: '', skills: '', config: '' };
  let skillsRoot = '';
  beforeEach(() => {
    repo = patchedRepo();
    skillsRoot = repo.skills;
  });
  afterEach(() => rmSync(repo.root, { recursive: true, force: true }));

  function errors(): string[] {
    return collectErrorsAndWarnings({ repoRoot: repo.root, strictDuplicateTriggers: true }).errors;
  }

  test('invalid yaml frontmatter is an error', () => {
    const path = join(writeSkill({ skillsRoot, name: 'sample-skill' }), 'SKILL.md');
    const text = readFileSync(path, 'utf8');
    const start = text.indexOf('description:');
    const end = text.indexOf('\n', start);
    write(
      path,
      `${text.slice(0, start)}description: Build a plan. Triggers: program plan, kickoff${text.slice(end)}`
    );
    assert.ok(errors().some((e) => e.includes('not valid YAML')));
  });

  test('name pattern enforced', () => {
    writeSkill({ skillsRoot, name: 'Sample_Skill' });
    assert.ok(errors().some((e) => e.includes('must match ^[a-z0-9-]{1,64}$')));
  });

  test('name too long', () => {
    writeSkill({ skillsRoot, name: 'a'.repeat(65) });
    assert.ok(errors().some((e) => e.includes('must match ^[a-z0-9-]{1,64}$')));
  });

  test('angle brackets in description', () => {
    writeSkill({
      skillsRoot,
      name: 'sample-skill',
      options: {
        description: 'Use for <thing>. Triggers: "sample angle phrase".',
      },
    });
    assert.ok(errors().some((e) => e.includes('`<` or `>`')));
  });

  test('description at limit passes', () => {
    const lead = 'Triggers: "sample limit phrase".';
    const tail = ' Not for: other work.';
    writeSkill({
      skillsRoot,
      name: 'sample-skill',
      options: {
        description: `${lead} ${'x'.repeat(150 - lead.length - tail.length - 1)}${tail}`,
      },
    });
    assert.deepEqual(errors(), []);
  });

  test('installable skill requires triggers', () => {
    writeSkill({
      skillsRoot,
      name: 'sample-skill',
      options: { description: 'No trigger list here.' },
    });
    assert.ok(errors().some((e) => e.includes('must include a `Triggers:')));
  });

  test('unquoted triggers rejected', () => {
    writeSkill({
      skillsRoot,
      name: 'sample-skill',
      options: { description: 'Triggers: plan it, kick it. Lead.' },
    });
    assert.ok(errors().some((e) => e.includes('double-quoted')));
  });

  test('ci only skill needs no triggers', () => {
    writeSkill({
      skillsRoot,
      name: 'ci-only',
      options: {
        description: 'CI-only reviewer that checks pull requests for the repository.',
        withProcessReference: false,
        noProcessReferenceMarker: true,
      },
    });
    assert.deepEqual(errors(), []);
  });

  test('duplicate trigger within one skill', () => {
    writeSkill({
      skillsRoot,
      name: 'sample-skill',
      options: {
        description: 'Triggers: "same phrase", "Same Phrase". Lead.',
      },
    });
    assert.ok(errors().some((e) => e.includes('listed twice')));
  });

  test('duplicate short unquoted era trigger is caught', () => {
    writeSkill({
      skillsRoot,
      name: 'skill-a',
      options: { description: 'Triggers: "kickoff". A.' },
    });
    writeSkill({
      skillsRoot,
      name: 'skill-b',
      options: { description: 'Triggers: "Kickoff". B.' },
    });
    assert.ok(
      errors().some((e) => e.includes('Duplicate trigger phrase') && e.includes("'kickoff'"))
    );
  });

  test('current version row date must equal updated', () => {
    writeSkill({
      skillsRoot,
      name: 'sample-skill',
      options: {
        includeChangelog: false,
        processExtra:
          '## Changelog\n\n| Version | Date | Author | Changes |\n| --- | --- | --- | --- |\n' +
          '| 1.0.0 | 2025-12-31 | TPM Skills Repository | Initial |\n',
      },
    });
    assert.ok(errors().some((e) => e.includes('must equal frontmatter updated 2026-01-01')));
  });

  test('top row must be current version', () => {
    writeSkill({
      skillsRoot,
      name: 'sample-skill',
      options: {
        includeChangelog: false,
        processExtra:
          '## Changelog\n\n| Version | Date | Author | Changes |\n| --- | --- | --- | --- |\n' +
          '| 1.1.0 | 2026-02-01 | TPM Skills Repository | Unreleased |\n' +
          '| 1.0.0 | 2026-01-01 | TPM Skills Repository | Initial |\n',
      },
    });
    assert.ok(errors().some((e) => e.includes('newest row must be the current version')));
  });

  test('second changelog in references rejected', () => {
    writeSkill({
      skillsRoot,
      name: 'sample-skill',
      options: {
        references: { 'extra_notes.md': '# Notes\n\n## Changelog\n\n- old\n' },
      },
    });
    assert.ok(errors().some((e) => e.includes('2 `## Changelog` sections')));
  });

  test('changelog heading inside code fence ignored', () => {
    writeSkill({
      skillsRoot,
      name: 'sample-skill',
      options: {
        references: { 'template_notes.md': '# Template\n\n```markdown\n## Changelog\n```\n' },
      },
    });
    assert.deepEqual(errors(), []);
  });
});

const GATE =
  '## Write gate\n\nWrites to **Jira** only on request. Show a dry run and create nothing ' +
  'until the user approves it.\n';

describe('write gate', () => {
  let repo = { root: '', skills: '', config: '' };
  let skillsRoot = '';
  beforeEach(() => {
    repo = patchedRepo();
    skillsRoot = repo.skills;
  });
  afterEach(() => rmSync(repo.root, { recursive: true, force: true }));

  function configure(gates: Record<string, string[]>): void {
    write(repo.config, JSON.stringify({ write_gates: gates }));
  }

  function runValidator(): { errors: string[]; warnings: string[] } {
    return collectErrorsAndWarnings({ repoRoot: repo.root, strictDuplicateTriggers: true });
  }

  test('listed skill with gate passes', () => {
    configure({ 'tpm-sample': ['jira'] });
    writeSkill({ skillsRoot, name: 'tpm-sample', options: { bodyExtra: GATE } });
    assert.deepEqual(runValidator(), { errors: [], warnings: [] });
  });

  test('listed skill without gate fails', () => {
    configure({ 'tpm-sample': ['jira'] });
    writeSkill({ skillsRoot, name: 'tpm-sample' });
    const { errors } = runValidator();
    assert.ok(
      errors.some((e) => e.includes('needs a `## Write gate` section')),
      errors.join('\n')
    );
  });

  test('gate must name target and approval', () => {
    configure({ 'tpm-sample': ['slack'] });
    writeSkill({
      skillsRoot,
      name: 'tpm-sample',
      options: { bodyExtra: '## Write gate\n\nWrites to Jira.\n' },
    });
    const { errors } = runValidator();
    assert.ok(
      errors.some((e) => e.includes('does not name slack')),
      errors.join('\n')
    );
    assert.ok(
      errors.some((e) => e.includes('must state the approval step')),
      errors.join('\n')
    );
  });

  test('gate text in another section does not count', () => {
    configure({ 'tpm-sample': ['jira'] });
    writeSkill({
      skillsRoot,
      name: 'tpm-sample',
      options: {
        bodyExtra:
          '## Write gate\n\nSee below.\n\n## Steps\n\nPost to Jira after the user approves.\n',
      },
    });
    const { errors } = runValidator();
    assert.ok(
      errors.some((e) => e.includes('does not name jira')),
      errors.join('\n')
    );
  });

  test('unknown target fails', () => {
    configure({ 'tpm-sample': ['email'] });
    writeSkill({ skillsRoot, name: 'tpm-sample', options: { bodyExtra: GATE } });
    const { errors } = runValidator();
    assert.ok(
      errors.some((e) => e.includes("unknown target 'email'")),
      errors.join('\n')
    );
  });

  test('entry for missing skill fails', () => {
    configure({ 'tpm-retired': ['jira'] });
    writeSkill({ skillsRoot, name: 'tpm-sample' });
    const { errors } = runValidator();
    assert.ok(
      errors.some((e) => e.includes("lists 'tpm-retired', which is not a skill folder")),
      errors.join('\n')
    );
  });

  test('unlisted gate section fails', () => {
    writeSkill({ skillsRoot, name: 'tpm-sample', options: { bodyExtra: GATE } });
    const { errors } = runValidator();
    assert.ok(
      errors.some((e) => e.includes('is not listed in')),
      errors.join('\n')
    );
  });

  test('unlisted skill that posts warns', () => {
    writeSkill({
      skillsRoot,
      name: 'tpm-sample',
      options: {
        bodyExtra: '3. Post the summary to the Slack channel.\n',
      },
    });
    const { errors, warnings } = runValidator();
    assert.deepEqual(errors, []);
    assert.ok(
      warnings.some((w) => w.includes('may write to slack')),
      warnings.join('\n')
    );
  });

  test('post step in process reference warns', () => {
    writeSkill({
      skillsRoot,
      name: 'tpm-sample',
      options: {
        processExtra: '## Steps\n\n4. Post the summary to the Slack channel the user named.\n',
      },
    });
    const { errors, warnings } = runValidator();
    assert.deepEqual(errors, []);
    assert.ok(
      warnings.some((w) =>
        w.includes('may write to slack (steps in references/process-reference.md)')
      ),
      warnings.join('\n')
    );
  });

  test('create step in references file warns', () => {
    writeSkill({
      skillsRoot,
      name: 'tpm-sample',
      options: {
        references: { 'jira_steps.md': '# Jira steps\n\n1. Create the epics in Jira.\n' },
      },
    });
    const { errors, warnings } = runValidator();
    assert.deepEqual(errors, []);
    assert.ok(
      warnings.some((w) => w.includes('may write to jira (steps in references/jira_steps.md)')),
      warnings.join('\n')
    );
  });

  test('changelog rows and separate sentences do not warn', () => {
    const skill = writeSkill({
      skillsRoot,
      name: 'tpm-sample',
      options: {
        bodyExtra: 'Reads Jira epic status. The report creates an auditable record over time.\n',
      },
    });
    const proc = join(skill, 'references', 'process-reference.md');
    write(proc, readFileSync(proc, 'utf8').replace('Test fixture', 'Posts the summary to Slack'));
    assert.deepEqual(runValidator(), { errors: [], warnings: [] });
  });

  test('negated or related mentions do not warn', () => {
    writeSkill({
      skillsRoot,
      name: 'tpm-sample',
      options: {
        bodyExtra:
          'This skill is draft-only. Never post to Slack.\n\n' +
          '## Related skills\n\n- tpm-other: posts to Jira.\n',
      },
    });
    assert.deepEqual(runValidator(), { errors: [], warnings: [] });
  });
});

describe('test coverage gate', () => {
  let repo = { root: '', skills: '', config: '' };
  let skillsRoot = '';
  beforeEach(() => {
    repo = patchedRepo();
    skillsRoot = repo.skills;
  });
  afterEach(() => rmSync(repo.root, { recursive: true, force: true }));

  function runValidator(): string[] {
    return collectErrorsAndWarnings({ repoRoot: repo.root, strictDuplicateTriggers: true }).errors;
  }

  test('a skill without tests fails and names the fix', () => {
    writeSkill({ skillsRoot, name: 'tpm-sample', options: { withTests: false } });
    const errors = runValidator();
    assert.equal(errors.length, 1, errors.join('\n'));
    assert.ok(defined(errors[0]).includes('[tpm-sample] ships no tests'));
  });

  test('a skill with a test passes', () => {
    writeSkill({ skillsRoot, name: 'tpm-sample' });
    assert.deepEqual(runValidator(), []);
  });

  test('the rule applies to single format skills too', () => {
    writeSkill({
      skillsRoot,
      name: 'tpm-sample',
      options: {
        withProcessReference: false,
        noProcessReferenceMarker: true,
        withTests: false,
      },
    });
    assert.ok(runValidator().some((e) => e.includes('ships no tests')));
  });

  test('a skill whose skill.test.ts skips the package smoke call fails', () => {
    const skill = writeSkill({ skillsRoot, name: 'tpm-sample' });
    const suite = join(skill, 'tests', 'skill.test.ts');
    write(suite, readFileSync(suite, 'utf8').replace('registerPackageSmoke(new', 'other(new'));
    const errors = runValidator();
    assert.equal(errors.length, 1, errors.join('\n'));
    assert.ok(
      defined(errors[0]).includes('tests/skill.test.ts must call `registerPackageSmoke(...)`')
    );
  });

  test('an untested script fails', () => {
    const skill = writeSkill({ skillsRoot, name: 'tpm-sample' });
    write(join(skill, 'scripts', 'build.ts'), 'export const X = 1;\n');
    const errors = runValidator().filter((e) => e.includes('has no test'));
    assert.equal(errors.length, 1, errors.join('\n'));
    assert.ok(defined(errors[0]).includes('scripts/build.ts has no test'));
  });
});

describe('hygiene gate', () => {
  let repo = { root: '', skills: '', config: '' };
  let skillsRoot = '';
  beforeEach(() => {
    repo = patchedRepo();
    skillsRoot = repo.skills;
  });
  afterEach(() => rmSync(repo.root, { recursive: true, force: true }));

  function configure(allowed: Record<string, string>): void {
    write(repo.config, JSON.stringify({ third_party_bundles_allowed: allowed }));
  }

  function runValidator(): string[] {
    return collectErrorsAndWarnings({ repoRoot: repo.root, strictDuplicateTriggers: true }).errors;
  }

  test('clean skill passes', () => {
    writeSkill({
      skillsRoot,
      name: 'tpm-sample',
      options: { bodyExtra: 'Use https://jira.example.com.' },
    });
    assert.deepEqual(runValidator(), []);
  });

  test('internal hostname in a reference fails with file and fix', () => {
    writeSkill({
      skillsRoot,
      name: 'tpm-sample',
      options: {
        references: { 'notes.md': 'Open https://jira.atl.workiva.net/browse/X-1\n' },
      },
    });
    const errors = runValidator();
    assert.equal(errors.length, 1, errors.join('\n'));
    assert.ok(defined(errors[0]).includes('[tpm-sample] references/notes.md:1'));
    assert.ok(defined(errors[0]).includes('jira.atl.workiva.net'));
    assert.ok(defined(errors[0]).includes('JIRA_BASE_URL'));
  });

  test('vendored bundle fails unless the file is allowed', () => {
    const skill = writeSkill({ skillsRoot, name: 'tpm-sample' });
    write(
      join(skill, 'references', 'vendor', 'lib.min.js'),
      '/*! lib v1.2.3 */\n!function(){}();\n'
    );
    const errors = runValidator();
    assert.ok(
      errors.some((e) => e.includes('references/vendor/lib.min.js')),
      errors.join('\n')
    );
    configure({ 'tpm-sample/references/vendor/lib.min.js': 'offline reel, reviewed by the TPMO' });
    assert.deepEqual(runValidator(), []);
  });

  test('allowlist entries must name a file and give a reason', () => {
    const skill = writeSkill({ skillsRoot, name: 'tpm-sample' });
    write(join(skill, 'references', 'vendor', 'lib.min.js'), 'x\n');
    configure({ 'tpm-gone/a.js': 'reason', 'tpm-sample/references/vendor/lib.min.js': ' ' });
    const errors = runValidator();
    assert.ok(
      errors.some((e) => e.includes("'tpm-gone/a.js', which is not a file in a skill")),
      errors.join('\n')
    );
    assert.ok(
      errors.some((e) => e.includes("'tpm-sample/references/vendor/lib.min.js' needs a reason")),
      errors.join('\n')
    );
  });

  test('script network call fails', () => {
    const skill = writeSkill({ skillsRoot, name: 'tpm-sample' });
    write(join(skill, 'scripts', 'run.js'), 'const r = await fetch(url);\n');
    const errors = runValidator();
    assert.ok(
      errors.some((e) => e.includes('scripts/run.js:1 makes a network call')),
      errors.join('\n')
    );
  });
});

describe('version bump gate', () => {
  let repo = '';
  let skillsRoot = '';
  let base = '';

  function commit(message: string): string {
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '--allow-empty', '-m', message);
    return git(repo, 'rev-parse', 'HEAD');
  }

  function commitAt({
    message,
    timestamp,
    offset,
  }: {
    message: string;
    timestamp: number;
    offset: string;
  }): string {
    git(repo, 'add', '-A');
    const tree = git(repo, 'write-tree');
    const parent = git(repo, 'rev-parse', 'HEAD');
    const stamp = `Test User <test@example.com> ${timestamp} ${offset}`;
    const object = `tree ${tree}\nparent ${parent}\nauthor ${stamp}\ncommitter ${stamp}\n\n${message}\n`;
    const sha = execFileSync('git', ['hash-object', '-w', '-t', 'commit', '--stdin'], {
      cwd: repo,
      input: object,
      encoding: 'utf8',
    }).trim();
    git(repo, 'update-ref', 'HEAD', sha);
    return sha;
  }

  function edit(rel: string, extra = '\nEdited.\n'): void {
    mkdirSync(dirname(join(repo, rel)), { recursive: true });
    appendFileSync(join(repo, rel), extra, 'utf8');
  }

  function writePackageJson(version: string, devEnginesPnpm = '12.5.1'): void {
    const manifest = {
      name: '@workiva/tpm-skills',
      version,
      devEngines: { packageManager: { name: 'pnpm', version: devEnginesPnpm } },
    };
    writeFileSync(join(repo, 'package.json'), JSON.stringify(manifest, null, 2), 'utf8');
  }

  beforeEach(() => {
    repo = makeTmp('validate-skills-bump-');
    skillsRoot = join(repo, 'skills');
    git(repo, 'init', '-q', '-b', 'master');
    writeSkill({
      skillsRoot,
      name: 'tpm-sample',
      options: { version: '1.0.0', updated: '2026-01-01' },
    });
    writeSkill({
      skillsRoot,
      name: 'ci-only',
      options: {
        withProcessReference: false,
        noProcessReferenceMarker: true,
      },
    });
    writePackageJson('0.2.2');
    commit('base');
    base = git(repo, 'rev-parse', 'HEAD');
  });
  afterEach(() => rmSync(repo, { recursive: true, force: true }));

  test('changed skill without bump fails', () => {
    edit('skills/tpm-sample/references/process-reference.md');
    const head = commit('edit');
    const errors = versionBumpErrors({ baseSha: base, headSha: head, repoRoot: repo });
    assert.ok(errors.some((e) => e.includes('version did not increase (1.0.0 → 1.0.0)')));
    assert.ok(errors.some((e) => e.includes('`updated` is still 2026-01-01')));
    assert.ok(errors.every((e) => e.includes('Skill-Version-Skip: tpm-sample')));
  });

  test('a base from before the fields moved under metadata is still compared', () => {
    writeSkill({
      skillsRoot,
      name: 'tpm-sample',
      options: {
        version: '1.0.0',
        updated: '2026-01-01',
        topLevelVersionFields: true,
      },
    });
    const legacy = commit('legacy layout, top-level version and updated');
    writeSkill({
      skillsRoot,
      name: 'tpm-sample',
      options: { version: '1.0.0', updated: '2026-01-01' },
    });
    const unchanged = commit('fields moved under metadata, no bump');
    assert.ok(
      versionBumpErrors({ baseSha: legacy, headSha: unchanged, repoRoot: repo }).some((e) =>
        e.includes('version did not increase (1.0.0 → 1.0.0)')
      )
    );
    writeSkill({
      skillsRoot,
      name: 'tpm-sample',
      options: { version: '1.0.1', updated: '2026-01-02' },
    });
    const bumped = commit('bump');
    assert.deepEqual(versionBumpErrors({ baseSha: legacy, headSha: bumped, repoRoot: repo }), []);
  });

  test('release field reads metadata, then the legacy top-level key', () => {
    assert.equal(releaseField({ metadata: { version: '2.0.0' } }, 'version'), '2.0.0');
    assert.equal(releaseField({ version: '1.0.0' }, 'version'), '1.0.0');
    assert.equal(releaseField({ metadata: {} }, 'updated'), undefined);
  });

  test('same day second bump passes', () => {
    const today = new Date().toISOString().slice(0, 10);
    writeSkill({ skillsRoot, name: 'tpm-sample', options: { version: '1.0.1', updated: today } });
    const first = commit('first bump, merged today');
    writeSkill({ skillsRoot, name: 'tpm-sample', options: { version: '1.0.2', updated: today } });
    const head = commit('second bump the same day');
    assert.deepEqual(versionBumpErrors({ baseSha: first, headSha: head, repoRoot: repo }), []);
  });

  test('same day check uses the utc day bump skill writes', () => {
    writeSkill({
      skillsRoot,
      name: 'tpm-sample',
      options: { version: '1.0.1', updated: '2026-10-22' },
    });
    const first = commit('first bump, merged after UTC midnight');
    writeSkill({
      skillsRoot,
      name: 'tpm-sample',
      options: { version: '1.0.2', updated: '2026-10-22' },
    });
    const head = commitAt({
      message: 'second bump, US evening',
      timestamp: 1792632600,
      offset: '-0500',
    });
    assert.equal(git(repo, 'log', '-1', '--format=%cs', head), '2026-10-21');
    assert.deepEqual(versionBumpErrors({ baseSha: first, headSha: head, repoRoot: repo }), []);
  });

  test('updated moving backwards fails', () => {
    writeSkill({
      skillsRoot,
      name: 'tpm-sample',
      options: { version: '1.0.1', updated: '2025-12-31' },
    });
    const head = commit('backdated bump');
    const errors = versionBumpErrors({ baseSha: base, headSha: head, repoRoot: repo });
    assert.equal(errors.length, 1);
    assert.ok(defined(errors[0]).includes('moved backwards (2026-01-01 → 2025-12-31)'));
  });

  test('bumped skill passes', () => {
    writeSkill({
      skillsRoot,
      name: 'tpm-sample',
      options: { version: '1.0.1', updated: '2026-02-01' },
    });
    const head = commit('bump');
    assert.deepEqual(versionBumpErrors({ baseSha: base, headSha: head, repoRoot: repo }), []);
  });

  test('version decrease fails', () => {
    writeSkill({
      skillsRoot,
      name: 'tpm-sample',
      options: { version: '0.9.0', updated: '2026-02-01' },
    });
    const head = commit('downgrade');
    assert.ok(
      versionBumpErrors({ baseSha: base, headSha: head, repoRoot: repo }).some((e) =>
        e.includes('1.0.0 → 0.9.0')
      )
    );
  });

  test('bump without updated change fails', () => {
    writeSkill({
      skillsRoot,
      name: 'tpm-sample',
      options: { version: '1.0.1', updated: '2026-01-01' },
    });
    const head = commit('bump only version');
    const errors = versionBumpErrors({ baseSha: base, headSha: head, repoRoot: repo });
    assert.equal(errors.length, 1);
    assert.ok(defined(errors[0]).includes('`updated` is still'));
  });

  test('skip trailer waives named skill', () => {
    edit('skills/tpm-sample/SKILL.md');
    commit('fix typo\n\nSkill-Version-Skip: tpm-sample');
    const head = commit('unrelated follow-up');
    assert.deepEqual(versionBumpErrors({ baseSha: base, headSha: head, repoRoot: repo }), []);
  });

  function commitAs(email: string, message: string): string {
    git(repo, 'add', '-A');
    git(repo, '-c', 'user.name=Bot', '-c', `user.email=${email}`, 'commit', '-q', '-m', message);
    return git(repo, 'rev-parse', 'HEAD');
  }

  const RENOVATE = '207732918+btr-renovate[bot]@users.noreply.github.com';

  test('a skill changed only by Renovate needs no bump', () => {
    edit('skills/tpm-sample/scripts/setup.ts', "export const X = '1.2.4';\n");
    const head = commitAs(RENOVATE, 'Update dependency x to v1.2.4');
    assert.deepEqual(versionBumpErrors({ baseSha: base, headSha: head, repoRoot: repo }), []);
  });

  test('a skill Renovate and a person both changed still needs a bump', () => {
    edit('skills/tpm-sample/scripts/setup.ts', "export const X = '1.2.4';\n");
    commitAs(RENOVATE, 'Update dependency x to v1.2.4');
    edit('skills/tpm-sample/SKILL.md');
    const head = commit('person edit');
    assert.ok(versionBumpErrors({ baseSha: base, headSha: head, repoRoot: repo }).length);
  });

  test('a bot that is not Renovate gets no exemption', () => {
    edit('skills/tpm-sample/SKILL.md');
    const head = commitAs('41898282+github-actions[bot]@users.noreply.github.com', 'bot edit');
    assert.ok(versionBumpErrors({ baseSha: base, headSha: head, repoRoot: repo }).length);
  });

  test('skip trailer for other skill does not waive', () => {
    edit('skills/tpm-sample/SKILL.md');
    const head = commit('fix typo\n\nSkill-Version-Skip: tpm-other');
    assert.ok(versionBumpErrors({ baseSha: base, headSha: head, repoRoot: repo }).length);
  });

  test('test only changes ignored', () => {
    edit('skills/tpm-sample/tests/x.test.ts', 'export {};\n');
    const head = commit('tests');
    assert.deepEqual(versionBumpErrors({ baseSha: base, headSha: head, repoRoot: repo }), []);
  });

  test('new and ci only skills ignored', () => {
    writeSkill({ skillsRoot, name: 'tpm-new' });
    edit('skills/ci-only/SKILL.md');
    const head = commit('add');
    assert.deepEqual(versionBumpErrors({ baseSha: base, headSha: head, repoRoot: repo }), []);
  });

  test('base branch commits after branch point are ignored', () => {
    git(repo, 'checkout', '-q', '-b', 'feature');
    writeSkill({ skillsRoot, name: 'tpm-other' });
    const head = commit('feature adds a skill');
    git(repo, 'checkout', '-q', 'master');
    edit('skills/tpm-sample/SKILL.md');
    const masterTip = commit('master edits a skill without bump');
    assert.deepEqual(versionBumpErrors({ baseSha: masterTip, headSha: head, repoRoot: repo }), []);
  });

  test('shipped skill changes filters paths', () => {
    assert.deepEqual(
      shippedSkillChanges([
        'skills/a/SKILL.md',
        'skills/b/tests/b.test.ts',
        'skills/c/package.json',
        'skills/d/references/x.md',
        'README.md',
        'skills/e',
      ]),
      new Set(['a', 'd'])
    );
  });

  test('shipped skill changes ignores evals', () => {
    assert.deepEqual(
      shippedSkillChanges([
        'skills/a/evals/evals.json',
        'skills/b/evals/files/input.md',
        'skills/c/references/evals/nested.md',
        'skills/d/references/evals.md',
      ]),
      new Set(['d'])
    );
  });

  test('shipped skill changes ignores only the skill root package json', () => {
    assert.deepEqual(
      shippedSkillChanges(['skills/a/package.json', 'skills/b/scripts/package.json']),
      new Set(['b'])
    );
  });

  test('shipped skill changes ignores the repo-only scripts tsconfig', () => {
    assert.deepEqual(
      shippedSkillChanges([
        'skills/a/scripts/tsconfig.json',
        'skills/b/tsconfig.json',
        'skills/c/scripts/lib/tsconfig.json',
      ]),
      new Set(['b', 'c'])
    );
  });

  test('shipped skill changes does not skip mixed case evals', () => {
    assert.deepEqual(
      shippedSkillChanges([
        'skills/a/Evals/x',
        'skills/b/references/EVALS/y.md',
        'skills/c/evals/z',
      ]),
      new Set(['a', 'b'])
    );
  });

  test('non ascii skill path still requires a bump', () => {
    writeSkill({ skillsRoot, name: 'tpm-é', options: { version: '1.0.0', updated: '2026-01-01' } });
    const nonAsciiBase = commit('add non-ascii skill');
    edit('skills/tpm-é/process-reference.md');
    const head = commit('edit without bump');
    git(repo, 'config', 'core.quotePath', 'true');
    const saved = Object.entries(process.env).filter(([key]) => key.startsWith('GIT_CONFIG_'));
    for (const [key] of saved) delete process.env[key];
    try {
      assert.ok(git(repo, 'diff', '--name-only', nonAsciiBase, head).startsWith('"skills/'));
      const errors = versionBumpErrors({ baseSha: nonAsciiBase, headSha: head, repoRoot: repo });
      assert.ok(
        errors.some((e) => e.includes('[tpm-é]') && e.includes('version did not increase'))
      );
    } finally {
      for (const [key, value] of saved) process.env[key] = value;
    }
  });

  test('a package version change in a PR fails', () => {
    writePackageJson('0.2.1');
    const head = commit('Revert Bump version to 0.2.2');
    const errors = packageVersionErrors({ baseSha: base, headSha: head, repoRoot: repo });
    assert.equal(errors.length, 1);
    assert.ok(errors[0]?.includes('`version` changed in this PR (0.2.2 → 0.2.1)'));
    assert.ok(errors[0]?.includes('Rosie'));
  });

  test('a package version bump in a PR fails', () => {
    writePackageJson('0.2.3');
    const head = commit('Bump version to 0.2.3');
    assert.ok(packageVersionErrors({ baseSha: base, headSha: head, repoRoot: repo }).length > 0);
  });

  test('the package version check ignores other package json edits', () => {
    writePackageJson('0.2.2', '12.6.0');
    const head = commit('Update dependency pnpm');
    assert.deepEqual(packageVersionErrors({ baseSha: base, headSha: head, repoRoot: repo }), []);
  });

  test('the package version check ignores Rosie commits after the branch point', () => {
    git(repo, 'checkout', '-q', '-b', 'feature');
    edit('README.md');
    const head = commit('feature work');
    git(repo, 'checkout', '-q', 'master');
    writePackageJson('0.2.3');
    const masterTip = commit('Bump version to 0.2.3');
    assert.deepEqual(
      packageVersionErrors({ baseSha: masterTip, headSha: head, repoRoot: repo }),
      []
    );
    git(repo, 'checkout', '-q', 'feature');
    git(repo, 'merge', '-q', '--no-edit', 'master');
    const merged = git(repo, 'rev-parse', 'HEAD');
    assert.deepEqual(
      packageVersionErrors({ baseSha: masterTip, headSha: merged, repoRoot: repo }),
      []
    );
  });

  test('the package version check skips a missing or unreadable package json', () => {
    writeFileSync(join(repo, 'package.json'), '{not json', 'utf8');
    const head = commit('break package.json');
    assert.deepEqual(packageVersionErrors({ baseSha: base, headSha: head, repoRoot: repo }), []);
    git(repo, 'rm', '-q', 'package.json');
    const gone = commit('remove package.json');
    assert.deepEqual(packageVersionErrors({ baseSha: base, headSha: gone, repoRoot: repo }), []);
  });

  test('main reports a package version change on PR CI', () => {
    writePackageJson('0.2.1');
    const head = commit('Revert Bump version to 0.2.2');
    const err: string[] = [];
    const rc = main({
      argv: [],
      env: { PR_BASE_SHA: base, PR_HEAD_SHA: head },
      repoRoot: repo,
      skillsDir: skillsRoot,
      configPath: join(repo, 'scripts', 'none.config.json'),
      stdout: () => undefined,
      stderr: (line) => err.push(line),
    });
    assert.equal(rc, 1);
    assert.ok(err.join('\n').includes('ERROR: [package.json] `version` changed in this PR'));
  });

  test('version skip trailers parses multiple', () => {
    assert.deepEqual(
      versionSkipTrailers(
        'msg\n\nSkill-Version-Skip: tpm-a\nskill-version-skip:  tpm-b \nnot a trailer'
      ),
      new Set(['tpm-a', 'tpm-b'])
    );
  });
});

describe('readme new skill check', () => {
  let repo = '';
  let baseSha = '';
  let headSha = '';

  beforeEach(() => {
    repo = makeTmp('validate-skills-readme-');
    git(repo, 'init', '-q');
    write(join(repo, 'README.md'), '# Repo\n\nSome intro.\n');
    git(repo, 'add', 'README.md');
    git(repo, 'commit', '-q', '-m', 'base');
    baseSha = git(repo, 'rev-parse', 'HEAD');
    write(
      join(repo, 'skills', 'new-skill', 'SKILL.md'),
      '---\nname: new-skill\ndescription: A new skill.\n---\nBody\n'
    );
    git(repo, 'add', 'skills/new-skill/SKILL.md');
    git(repo, 'commit', '-q', '-m', 'add skill');
    headSha = git(repo, 'rev-parse', 'HEAD');
  });
  afterEach(() => rmSync(repo, { recursive: true, force: true }));

  test('readme references new skill no error', () => {
    write(join(repo, 'README.md'), '# Repo\n\nSee skills/new-skill/SKILL.md for details.\n');
    assert.deepEqual(readmeErrorsForNewSkills({ baseSha, headSha, repoRoot: repo }), []);
  });

  test('readme omits new skill errors with expected needle', () => {
    const errors = readmeErrorsForNewSkills({ baseSha, headSha, repoRoot: repo });
    assert.equal(errors.length, 1);
    assert.ok(defined(errors[0]).includes('skills/new-skill/SKILL.md'));
  });

  test('readme missing entirely single error no git call', () => {
    unlinkSync(join(repo, 'README.md'));
    // With no PATH, a git call would throw instead of returning this one message.
    const path = process.env['PATH'];
    process.env['PATH'] = '';
    try {
      assert.deepEqual(readmeErrorsForNewSkills({ baseSha, headSha, repoRoot: repo }), [
        'README.md is missing — cannot verify new skills are listed.',
      ]);
    } finally {
      process.env['PATH'] = path;
    }
  });

  test('invalid shas reports git diff failure with exit code', () => {
    const errors = readmeErrorsForNewSkills({
      baseSha: 'bad-sha-1',
      headSha: 'bad-sha-2',
      repoRoot: repo,
    });
    assert.equal(errors.length, 1);
    assert.ok(defined(errors[0]).includes('git diff` failed'));
    assert.ok(defined(errors[0]).includes('bad-sha-1'));
  });
});

const COMPLETE_BODY =
  '## Purpose\n\n- p\n\n## Task detection\n\nx\n\n## Prerequisites\n\n- p\n\n' +
  '## Instructions\n\n1. Do it.\n\n## Examples\n\nx\n\n## Quality rules\n\n- r\n\n' +
  '## Troubleshooting\n\n- t\n\n## Limitations\n\n- l\n';

describe('structure', () => {
  const PROCESS = '## Common failure modes\n\nx\n\n## Related skills\n\ny\n';

  test('complete skill has no structure errors', () => {
    assert.deepEqual(structureErrors(COMPLETE_BODY, PROCESS), []);
  });

  test('missing sections are errors', () => {
    const errors = structureErrors('## Steps\n', '## Changelog\n');
    assert.equal(errors.length, 10);
    const labels = [
      'Purpose',
      'Task detection',
      'Prerequisites',
      'Instructions',
      'Examples',
      'Quality rules',
      'Troubleshooting',
      'Limitations',
    ];
    labels.forEach((label, index) =>
      assert.ok(defined(errors[index]).includes(`\`## ${label}\``), label)
    );
    assert.ok(defined(errors[9]).includes('`## Related skills`'));
  });

  test('title case heading does not count', () => {
    const body = COMPLETE_BODY.replace('## Task detection', '## Task Detection');
    const errors = structureErrors(body, PROCESS);
    assert.equal(errors.length, 1);
    assert.ok(defined(errors[0]).includes('`## Task detection`'));
  });

  test('heading inside code fence does not count', () => {
    const body = COMPLETE_BODY.replace('## Limitations\n\n- l\n', '```\n## Limitations\n```\n');
    const errors = structureErrors(body, PROCESS);
    assert.equal(errors.length, 1);
    assert.ok(defined(errors[0]).includes('`## Limitations`'));
  });

  test('each new section must have content', () => {
    for (const name of ['Purpose', 'Prerequisites', 'Troubleshooting', 'Limitations']) {
      const body = COMPLETE_BODY.replace(new RegExp(`(## ${name}\\n\\n)- \\w\\n`), '$1');
      const errors = structureErrors(body, PROCESS);
      assert.equal(errors.length, 1, name);
      assert.ok(defined(errors[0]).includes(`\`## ${name}\` section is empty`), name);
    }
  });

  test('instructions need a list before the next heading', () => {
    const errors = structureErrors(COMPLETE_BODY.replace('1. Do it.', 'Run the task.'), PROCESS);
    assert.equal(errors.length, 1);
    assert.ok(defined(errors[0]).includes('`## Instructions` needs a numbered or bulleted list'));
  });

  test('a list after a later heading does not satisfy instructions', () => {
    const body = COMPLETE_BODY.replace(
      '## Instructions\n\n1. Do it.\n\n',
      '## Instructions\n\nRun a task.\n\n## Task 1\n\n1. Do it.\n\n'
    );
    assert.equal(structureErrors(body, PROCESS).length, 1);
  });

  test('a bulleted instructions list counts', () => {
    assert.deepEqual(structureErrors(COMPLETE_BODY.replace('1. Do it.', '- Do it.'), PROCESS), []);
  });

  test('process heading inside code fence does not count', () => {
    const proc = '## Common failure modes\n\nx\n\n```markdown\n## Related skills\n```\n';
    const errors = structureErrors(COMPLETE_BODY, proc);
    assert.equal(errors.length, 1);
    assert.ok(defined(errors[0]).includes('`## Related skills`'));
  });

  test('reading another skills files is an error', () => {
    const errors = crossSkillFileErrors({
      skillDir: 'tpm-a',
      body: 'Use `../tpm-b/references/criteria.md`.',
      referenceTexts: {
        'references/x.md': 'Run ../tpm-c/scripts/run.ts',
      },
    });
    assert.equal(errors.length, 2);
    assert.ok(defined(errors[0]).includes('../tpm-b/references/'));
    assert.ok(defined(errors[1]).startsWith('references/x.md'));
  });

  test('linking a sibling skill md is fine', () => {
    const body = 'See [tpm-b](../tpm-b/SKILL.md) and our own ../tpm-a/references/x.md.';
    assert.deepEqual(crossSkillFileErrors({ skillDir: 'tpm-a', body, referenceTexts: {} }), []);
  });
});

describe('package rules', () => {
  let repo = { root: '', skills: '', config: '' };
  let skillsRoot = '';
  beforeEach(() => {
    repo = patchedRepo();
    skillsRoot = repo.skills;
  });
  afterEach(() => rmSync(repo.root, { recursive: true, force: true }));

  function runValidator(): string[] {
    return collectErrorsAndWarnings({ repoRoot: repo.root, strictDuplicateTriggers: true }).errors;
  }

  test('version and updated under metadata pass', () => {
    writeSkill({
      skillsRoot,
      name: 'tpm-sample',
      options: { version: '2.3.4', updated: '2026-05-06' },
    });
    assert.deepEqual(runValidator(), []);
  });

  test('a top-level version or updated fails', () => {
    writeSkill({ skillsRoot, name: 'tpm-sample', options: { topLevelVersionFields: true } });
    const errors = runValidator();
    assert.equal(errors.length, 2, errors.join('\n'));
    assert.ok(
      defined(errors[0]).includes('Frontmatter version must sit under the metadata: mapping')
    );
    assert.ok(
      defined(errors[1]).includes('Frontmatter updated must sit under the metadata: mapping')
    );
  });

  test('a skill without examples fails', () => {
    const skill = writeSkill({ skillsRoot, name: 'tpm-sample' });
    const path = join(skill, 'SKILL.md');
    write(path, readFileSync(path, 'utf8').replace('## Examples', '## Samples'));
    const errors = runValidator();
    assert.equal(errors.length, 1, errors.join('\n'));
    assert.ok(defined(errors[0]).includes('no `## Examples` section'));
  });

  test('first and second person words in a description fail', () => {
    const phrases = [
      'review my draft',
      'what is our status',
      'I need a plan',
      "I'm stuck",
      "I've got a plan",
      "I'd like a plan",
      "I'll plan it",
      "you're done",
      "you've planned",
      "you'd plan",
      "you'll plan",
      "we're late",
      "we've shipped",
      "we'd ship",
      "we'll ship",
      "us'll plan",
      'I\u2019ve got a plan',
      'send it to you',
      'help us plan',
      'Your weekly plan',
    ];
    for (const phrase of phrases) {
      writeSkill({
        skillsRoot,
        name: 'tpm-sample',
        options: {
          description: `Triggers: "${phrase}", "/tpm-sample". Builds a plan. Not for: x.`,
        },
      });
      const errors = runValidator();
      assert.equal(errors.length, 1, `${phrase}: ${errors.join('\n')}`);
      assert.ok(defined(errors[0]).includes('first- or second-person words'), phrase);
    }
  });

  test('contraction suffixes are matched as one word', () => {
    const cases: [string, string][] = [
      ["you're done", "you're"],
      ["We've shipped", "we've"],
      ["I'd like a plan", "i'd"],
      ["I'M here", "i'm"],
      ["you'LL plan", "you'll"],
    ];
    for (const [phrase, word] of cases) {
      assert.deepEqual(
        [...phrase.matchAll(SECOND_PERSON_RE)].map((m) => m[0].toLowerCase()),
        [word],
        phrase
      );
    }
  });

  test('abbreviations that look like pronouns pass', () => {
    for (const summary of [
      'Summarizes US-region risks.',
      'Lists open risks, i.e. not closed ones.',
    ]) {
      writeSkill({
        skillsRoot,
        name: 'tpm-sample',
        options: {
          description: `Triggers: "draft the plan", "/tpm-sample". ${summary} Not for: x.`,
        },
      });
      assert.deepEqual(runValidator(), [], summary);
    }
  });

  test('a third person description passes', () => {
    writeSkill({
      skillsRoot,
      name: 'tpm-sample',
      options: {
        description:
          'Triggers: "draft the plan", "/tpm-sample". Builds a plan. ' +
          'Not for: a status report (use tpm-status-report).',
      },
    });
    assert.deepEqual(runValidator(), []);
  });

  test('a SKILL.md over the limit fails', () => {
    const skill = writeSkill({
      skillsRoot,
      name: 'tpm-sample',
      options: { bodyExtra: 'x'.repeat(15000) },
    });
    const errors = runValidator();
    assert.equal(errors.length, 1, errors.join('\n'));
    assert.ok(defined(errors[0]).includes('SKILL.md is '));
    assert.ok(defined(errors[0]).includes('skill_md_max_chars'));
    assert.ok(readFileSync(join(skill, 'SKILL.md'), 'utf8').length > 15000);
  });

  test('the size limit comes from the config', () => {
    writeSkill({ skillsRoot, name: 'tpm-sample', options: { bodyExtra: 'x'.repeat(600) } });
    write(repo.config, '{"skill_md_max_chars": 500}');
    assert.ok(runValidator().some((e) => e.includes('over the 500 limit')));
  });

  function addScripts(skill: string, ...names: string[]): void {
    for (const name of names.length > 0 ? names : ['build.ts']) {
      write(join(skill, 'scripts', name), CLEAN_SCRIPT);
    }
    const covered = names
      .concat(names.length > 0 ? [] : ['build.ts'])
      .map((name) => `import '../scripts/${name}';\n`)
      .join('');
    write(
      join(skill, 'tests', 'script.test.ts'),
      `${covered}import test from 'node:test';\n\ntest('ok', () => {});\n`
    );
  }

  test('a script missing from the table fails', () => {
    const skill = writeSkill({ skillsRoot, name: 'tpm-sample' });
    addScripts(skill);
    const errors = runValidator();
    assert.equal(errors.length, 1, errors.join('\n'));
    assert.ok(defined(errors[0]).includes('no `## Available Scripts` section'));
  });

  test('a script table must name every script', () => {
    const skill = writeSkill({
      skillsRoot,
      name: 'tpm-sample',
      options: {
        bodyExtra:
          '## Available Scripts\n\n| Script | Purpose |\n| --- | --- |\n| `scripts/build.ts` | Builds |\n',
      },
    });
    addScripts(skill);
    assert.deepEqual(runValidator(), []);
    addScripts(skill, 'build.ts', 'other.ts');
    const errors = runValidator();
    assert.equal(errors.length, 1, errors.join('\n'));
    assert.ok(defined(errors[0]).includes('does not list scripts/other.ts'));
  });

  test('a scripts section needs a script purpose table', () => {
    const skill = writeSkill({
      skillsRoot,
      name: 'tpm-sample',
      options: {
        bodyExtra: '## Available Scripts\n\n- scripts/build.ts\n',
      },
    });
    addScripts(skill);
    assert.ok(runValidator().some((e) => e.includes('`| Script | Purpose |` table')));
  });

  test('a reference linking a sibling or process reference fails', () => {
    writeSkill({
      skillsRoot,
      name: 'tpm-sample',
      options: {
        references: {
          'a_notes.md': 'See [b](b_notes.md#top) and [process](process-reference.md).\n',
          'b_notes.md': '# Top\n\nBack to [the skill](../SKILL.md#quality-rules).\n',
        },
      },
    });
    const errors = runValidator();
    assert.equal(errors.length, 2, errors.join('\n'));
    assert.ok(errors.every((e) => e.includes('a_notes.md links to')));
  });

  test('a reference may name siblings in code spans and fences', () => {
    writeSkill({
      skillsRoot,
      name: 'tpm-sample',
      options: {
        references: {
          'a_notes.md':
            'Use `b_notes.md#top`, `[b](b_notes.md)` and:\n\n```\n[b](b_notes.md)\n```\n',
          'b_notes.md': '# Top\n\nBack to [the skill](../SKILL.md#quality-rules).\n',
        },
      },
    });
    assert.deepEqual(runValidator(), []);
  });

  test('SKILL.md must name every reference file', () => {
    writeSkill({
      skillsRoot,
      name: 'tpm-sample',
      options: {
        references: { 'a_notes.md': '# A\n', 'b_notes.md': '# B\n' },
        mentionReferences: false,
        bodyExtra: 'Load references/a_notes.md first.',
      },
    });
    const errors = runValidator();
    assert.equal(errors.length, 1, errors.join('\n'));
    assert.ok(defined(errors[0]).includes('SKILL.md does not name references/b_notes.md'));
  });

  test('a reference named only inside a longer name is not named', () => {
    writeSkill({
      skillsRoot,
      name: 'tpm-sample',
      options: {
        references: { 'plan.md': '# Plan\n', 'program_plan.md': '# Program plan\n' },
        mentionReferences: false,
        bodyExtra: 'Load references/program_plan.md first.',
      },
    });
    const errors = runValidator();
    assert.equal(errors.length, 1, errors.join('\n'));
    assert.ok(defined(errors[0]).includes('SKILL.md does not name references/plan.md'));
  });

  test('a process reference at the skill root fails', () => {
    const skill = writeSkill({ skillsRoot, name: 'tpm-sample' });
    write(join(skill, 'process-reference.md'), '# Old location\n');
    const errors = runValidator();
    assert.equal(errors.length, 1, errors.join('\n'));
    assert.ok(
      defined(errors[0]).includes('skills/tpm-sample/process-reference.md is the old location')
    );
  });

  test('reference file names keep lowercase snake case', () => {
    writeSkill({
      skillsRoot,
      name: 'tpm-sample',
      options: { references: { 'Bad-Name.md': '# x\n' } },
    });
    const errors = runValidator();
    assert.equal(errors.length, 1, errors.join('\n'));
    assert.ok(defined(errors[0]).includes('lowercase_snake_case'));
    assert.ok(defined(errors[0]).includes('Bad-Name.md'));
  });

  test('process reference is held to the reference hub rule', () => {
    const skill = writeSkill({
      skillsRoot,
      name: 'tpm-sample',
      options: {
        references: { 'other_notes.md': '# x\n' },
      },
    });
    const proc = join(skill, 'references', 'process-reference.md');
    write(proc, `${readFileSync(proc, 'utf8')}\nSee [notes](other_notes.md).\n`);
    const errors = runValidator();
    assert.equal(errors.length, 1, errors.join('\n'));
    assert.ok(
      defined(errors[0]).includes('references/process-reference.md links to other_notes.md')
    );
  });

  test('a leftover test directory fails', () => {
    const skill = writeSkill({ skillsRoot, name: 'tpm-sample' });
    write(join(skill, 'test', 'old.ts'), 'export const X = 1;\n');
    const errors = runValidator();
    assert.equal(errors.length, 1, errors.join('\n'));
    assert.ok(defined(errors[0]).includes('skills/tpm-sample/test/ is the old name'));
  });

  test('a leftover automation test directory fails', () => {
    writeSkill({ skillsRoot, name: 'tpm-sample' });
    mkdirSync(join(repo.root, 'automations', 'verify-maintain', 'test'), { recursive: true });
    const errors = runValidator();
    assert.equal(errors.length, 1, errors.join('\n'));
    assert.ok(defined(errors[0]).includes('automations/verify-maintain/test/'));
  });
});

describe('evaluator regressions', () => {
  let repo = { root: '', skills: '', config: '' };
  let skillsRoot = '';
  beforeEach(() => {
    repo = patchedRepo();
    skillsRoot = repo.skills;
  });
  afterEach(() => rmSync(repo.root, { recursive: true, force: true }));

  function validate(): { errors: string[]; warnings: string[] } {
    return collectErrorsAndWarnings({ repoRoot: repo.root, strictDuplicateTriggers: true });
  }

  function errors(): string[] {
    return validate().errors;
  }

  function editSkill(skill: string, from: string, to: string): void {
    const path = join(skill, 'SKILL.md');
    const text = readFileSync(path, 'utf8');
    assert.ok(text.includes(from), from);
    write(path, text.replace(from, to));
  }

  const LEAD = 'Triggers: "draft the plan", "/tpm-sample". Builds a plan. Not for: other work.';

  test('a clean skill passes every rule', () => {
    writeSkill({ skillsRoot, name: 'tpm-sample' });
    assert.deepEqual(validate(), { errors: [], warnings: [] });
  });

  test('a description without a not-for sentence fails', () => {
    for (const description of [
      'Triggers: "draft the plan", "/tpm-sample". Builds a plan.',
      'Triggers: "draft the plan", "/tpm-sample". Builds a plan. Not for:',
    ]) {
      writeSkill({ skillsRoot, name: 'tpm-sample', options: { description } });
      const found = errors();
      assert.equal(found.length, 1, found.join('\n'));
      assert.ok(defined(found[0]).includes('must end with a short `Not for:'), description);
    }
  });

  test('a description over 150 characters fails', () => {
    for (const length of [151, 200]) {
      writeSkill({
        skillsRoot,
        name: 'tpm-sample',
        options: {
          description: `${LEAD} ${'x'.repeat(length - LEAD.length - 1)}`,
        },
      });
      const { errors: found, warnings } = validate();
      assert.equal(found.length, 1, found.join('\n'));
      assert.ok(defined(found[0]).includes(`description is ${length} characters`));
      assert.ok(defined(found[0]).includes('must be 150 or fewer'));
      assert.deepEqual(warnings, []);
    }
  });

  test('a description of exactly 150 characters passes', () => {
    const description = `${LEAD} ${'x'.repeat(150 - LEAD.length - 1)}`;
    assert.equal(description.length, 150);
    writeSkill({ skillsRoot, name: 'tpm-sample', options: { description } });
    assert.deepEqual(validate(), { errors: [], warnings: [] });
  });

  test('a description under 50 characters fails', () => {
    const description = 'Triggers: "plan it". Plans. Not for: other.';
    assert.ok(description.length < 50);
    writeSkill({ skillsRoot, name: 'tpm-sample', options: { description } });
    const found = errors();
    assert.equal(found.length, 1, found.join('\n'));
    assert.ok(defined(found[0]).includes('must be at least 50'));
  });

  test('a description of exactly 50 characters passes', () => {
    const description = 'Triggers: "plan it". Builds. Not for: other work.'
      .padEnd(50, '.')
      .slice(0, 50);
    writeSkill({ skillsRoot, name: 'tpm-sample', options: { description } });
    assert.ok(!errors().join(' ').includes('at least 50'));
  });

  test('a bare built-in command word in a trigger phrase fails', () => {
    const cases: [string, string][] = [
      ['initiative review deck', 'review'],
      ['draft a release announcement', 'release'],
      ['write status report', 'status'],
      ['weekly status report', 'status'],
    ];
    for (const [phrase, word] of cases) {
      const description =
        `Triggers: "${phrase}", "/tpm-sample". Builds a plan from Jira. ` +
        'Not for: other plans (tpm-other).';
      writeSkill({ skillsRoot, name: 'tpm-sample', options: { description } });
      const found = errors();
      assert.equal(found.length, 1, `${phrase}: ${found.join('\n')}`);
      assert.ok(defined(found[0]).includes(`built-in command '${word}'`), phrase);
      assert.ok(defined(found[0]).includes('TR2'));
      assert.ok(defined(found[0]).includes('## Task detection'));
    }
  });

  test('a built-in word at the edge of a phrase passes like the evaluator', () => {
    for (const phrase of [
      'initiative review',
      'review deck',
      'status report',
      'release announcement',
      'sprint reviews',
    ]) {
      const description =
        `Triggers: "${phrase}", "/tpm-sample". Builds a plan from Jira. ` +
        'Not for: other plans (tpm-other).';
      writeSkill({ skillsRoot, name: 'tpm-sample', options: { description } });
      assert.deepEqual(errors(), [], phrase);
    }
  });

  test('a built-in word outside the slash clause passes', () => {
    writeSkill({
      skillsRoot,
      name: 'tpm-sample',
      options: {
        description:
          'Triggers: "plan it", "/tpm-sample". Builds a status review of the release plan. ' +
          'Not for: other plans (tpm-other).',
      },
    });
    assert.deepEqual(errors(), []);
  });

  test('a built-in word next to an override claim fails', () => {
    writeSkill({
      skillsRoot,
      name: 'tpm-sample',
      options: {
        description:
          'Triggers: "plan it", "/tpm-sample". Overrides the review step. ' +
          'Not for: other plans (tpm-other).',
      },
    });
    const found = errors();
    assert.equal(found.length, 1, found.join('\n'));
    assert.ok(defined(found[0]).includes("built-in command 'review'"));
  });

  test('the built-in list and matching agree with the smoke test', () => {
    const source = readFileSync(join(import.meta.dirname, 'skill-smoke.ts'), 'utf8');
    const words = source.match(/const BUILTIN_COMMANDS = new Set\(\s*\(([\s\S]*?)\)\.split\(' '\)/);
    assert.ok(words, 'BUILTIN_COMMANDS is declared in scripts/skill-smoke.ts');
    const list = [...defined(words[1]).matchAll(/'([^']*)'/g)].map((m) => m[1]).join('');
    assert.deepEqual(new Set(list.split(' ')), EVALUATOR_BUILTIN_COMMANDS);
    const split = source.match(/const CLAUSE_SPLIT = (\/.*\/[a-z]*);/);
    assert.equal(split?.[1], String(DESCRIPTION_CLAUSE_SPLIT_RE));
    const interception = source.match(/const COMMAND_INTERCEPTION =\s*(\/.*\/[a-z]*);/);
    assert.equal(interception?.[1], String(COMMAND_INTERCEPTION_RE));
  });

  test('shadowed commands names the clause and the words', () => {
    assert.deepEqual(
      shadowedCommands('Triggers: "write status report", "/tpm-x". Overrides the review step.'),
      [
        ['"write status report", "/tpm-x"', ['status']],
        ['Overrides the review step', ['review']],
      ]
    );
  });

  test('the smoke test fails a description that shadows a built-in command', () => {
    const smoke = join(import.meta.dirname, 'skill-smoke.ts');
    const outcome = (description: string): number => {
      const root = join(repo.root, 'smoke', 'tpm-x');
      write(
        join(root, 'SKILL.md'),
        `---\nname: tpm-x\ndescription: ${JSON.stringify(description)}\n---\n\nBody.\n`
      );
      write(join(root, 'tests', 'skill-smoke.ts'), readFileSync(smoke, 'utf8'));
      write(
        join(root, 'tests', 'skill.test.ts'),
        "import { Skill, registerPackageSmoke } from './skill-smoke.ts';\n\n" +
          'registerPackageSmoke(new Skill(import.meta.filename));\n'
      );
      return spawnSync(
        process.execPath,
        [
          '--test',
          '--test-name-pattern=do not shadow a built-in command',
          join(root, 'tests', 'skill.test.ts'),
        ],
        { encoding: 'utf8', env: { ...process.env, NODE_TEST_CONTEXT: undefined } }
      ).status as number;
    };
    const shadowing = 'Triggers: "sprint review slide", "/tpm-x". Builds a slide. Not for: other.';
    const clean = 'Triggers: "sprint review", "/tpm-x". Builds a slide. Not for: other.';
    assert.notEqual(outcome(shadowing), 0);
    assert.equal(outcome(clean), 0);
  });

  test('troubleshooting must mention errors or validation', () => {
    const skill = writeSkill({ skillsRoot, name: 'tpm-sample' });
    editSkill(
      skill,
      '- A tool call returns an error: report it and validate the input.',
      '- A missing tool: ask the user.'
    );
    const found = errors();
    assert.equal(found.length, 1, found.join('\n'));
    assert.ok(
      defined(found[0]).includes('`## Troubleshooting` never mentions an error or validation')
    );
  });

  test('each evaluator error word satisfies troubleshooting', () => {
    const skill = writeSkill({ skillsRoot, name: 'tpm-sample' });
    for (const word of [
      'error',
      'exception',
      'invalid',
      'fails',
      'failure',
      'validate',
      'validation',
    ]) {
      const body = readFileSync(join(skill, 'SKILL.md'), 'utf8');
      const start = body.indexOf('## Troubleshooting');
      const end = body.indexOf('## Limitations');
      write(
        join(skill, 'SKILL.md'),
        `${body.slice(0, start)}## Troubleshooting\n\n- On ${word}: stop.\n\n${body.slice(end)}`
      );
      assert.deepEqual(errors(), [], word);
    }
  });

  test('instructions need an action verb', () => {
    const skill = writeSkill({ skillsRoot, name: 'tpm-sample' });
    editSkill(skill, '1. Use run_script to do the task.', '1. Do the task.');
    const found = errors();
    assert.equal(found.length, 1, found.join('\n'));
    assert.ok(defined(found[0]).includes('`## Instructions` has no action verb'));
  });

  test('a variation selector in shipped text fails', () => {
    const skill = writeSkill({
      skillsRoot,
      name: 'tpm-sample',
      options: {
        references: { 'notes_a.md': 'Done \u2139\ufe0f\n' },
      },
    });
    const found = errors();
    assert.equal(found.length, 1, found.join('\n'));
    assert.ok(defined(found[0]).includes('references/notes_a.md:1'));
    assert.ok(defined(found[0]).includes('U+FE0F'));
    editSkill(skill, 'Skill purpose.', 'Skill purpose \u{1F6E1}\ufe0f.');
    assert.equal(errors().length, 2);
  });

  test('a variation selector in tests or the fonts folder is ignored', () => {
    const skill = writeSkill({ skillsRoot, name: 'tpm-sample' });
    write(join(skill, 'tests', 'emoji.test.ts'), '// \u2139\ufe0f\n');
    write(join(skill, 'references', 'brand', 'fonts', 'OFL.txt'), 'licence \ufe0f\n');
    assert.deepEqual(variationSelectorErrors('tpm-sample', skill), []);
  });

  test('a data or code file directly in references fails', () => {
    for (const name of ['initiatives.json', 'build.sh', 'rows.csv', 'config.yaml', 'rules.toml']) {
      const skill = writeSkill({ skillsRoot, name: 'tpm-sample' });
      write(join(skill, 'references', name), 'x\n');
      const found = errors();
      assert.equal(found.length, 1, `${name}: ${found.join('\n')}`);
      assert.ok(defined(found[0]).includes(`references/${name}`));
      assert.ok(defined(found[0]).includes('move code to scripts/ and data to assets/'));
      unlinkSync(join(skill, 'references', name));
    }
  });

  test('data under assets or nested in references is fine', () => {
    const skill = writeSkill({ skillsRoot, name: 'tpm-sample' });
    write(join(skill, 'assets', 'initiatives.json'), '{}\n');
    write(join(skill, 'references', 'brand', 'tokens.json'), '{}\n');
    assert.deepEqual(errors(), []);
  });

  test('fonts and their licence must live under references/brand/fonts', () => {
    const skill = writeSkill({ skillsRoot, name: 'tpm-sample' });
    for (const folder of [join(skill, 'references', 'brand'), join(skill, 'assets', 'fonts')]) {
      write(join(folder, 'sans.woff2'), '\0');
      write(join(folder, 'OFL.txt'), 'licence\n');
    }
    const found = errors();
    assert.equal(found.length, 4, found.join('\n'));
    assert.ok(found.every((e) => e.includes('outside references/brand/fonts/')));
  });

  test('fonts under references/brand/fonts pass', () => {
    const skill = writeSkill({ skillsRoot, name: 'tpm-sample' });
    const folder = join(skill, 'references', 'brand', 'fonts');
    write(join(folder, 'sans.woff2'), '\0');
    write(join(folder, 'OFL.txt'), 'licence\n');
    assert.deepEqual(fontLocationErrors('tpm-sample', skill), []);
    assert.deepEqual(errors(), []);
  });

  test('a Python file or bytecode anywhere in a skill fails', () => {
    const where = [
      ['scripts', 'build.py'],
      ['tests', 'helper.py'],
      ['references', 'notes', 'sample.py'],
      ['scripts', '__pycache__', 'build.cpython-312.pyc'],
    ];
    for (const parts of where) {
      const skill = writeSkill({ skillsRoot, name: 'tpm-sample' });
      write(join(skill, ...parts), '\0');
      const found = pythonFileErrors('tpm-sample', skill);
      assert.equal(found.length, 1, `${parts.join('/')}: ${found.join('\n')}`);
      assert.ok((found[0] ?? '').includes(parts.join('/')));
      assert.ok((found[0] ?? '').includes('the repo holds no Python'));
      assert.ok(errors().some((e) => e.includes(parts.join('/'))));
      rmSync(skill, { recursive: true, force: true });
    }
  });

  test('a skill with only TypeScript passes the Python rule', () => {
    const skill = writeSkill({ skillsRoot, name: 'tpm-sample' });
    write(join(skill, 'scripts', 'build.ts'), 'export {};\n');
    write(join(skill, 'tests', 'build.test.ts'), 'export {};\n');
    assert.deepEqual(pythonFileErrors('tpm-sample', skill), []);
  });

  test('shell scripts need run_script in SKILL.md', () => {
    const skill = writeSkill({
      skillsRoot,
      name: 'tpm-sample',
      options: {
        bodyExtra:
          '## Available Scripts\n\n| Script | Purpose |\n| --- | --- |\n| `scripts/build.sh` | Builds |\n',
      },
    });
    write(join(skill, 'scripts', 'build.sh'), '#!/bin/sh\nexit 0\n');
    assert.deepEqual(errors(), []);
    editSkill(skill, 'Use run_script to do the task.', 'Use the script to do the task.');
    const found = errors();
    assert.equal(found.length, 1, found.join('\n'));
    assert.ok(defined(found[0]).includes('never says `run_script`'));
  });

  test('a script nested under scripts still needs run_script', () => {
    const skill = writeSkill({ skillsRoot, name: 'tpm-sample' });
    const nested = join(skill, 'scripts', 'lib', 'helper.sh');
    write(nested, '#!/bin/sh\nexit 0\n');
    const found = runScriptErrors('tpm-sample', skill, 'Use the helper.\n');
    assert.equal(found.length, 1, found.join('\n'));
    assert.ok(defined(found[0]).includes('never says `run_script`'));
    assert.deepEqual(runScriptErrors('tpm-sample', skill, 'Use run_script.\n'), []);
    unlinkSync(nested);
    assert.deepEqual(runScriptErrors('tpm-sample', skill, 'Use the helper.\n'), []);
  });

  test('a utc offset that reads as a phone number fails', () => {
    const skill = writeSkill({
      skillsRoot,
      name: 'tpm-sample',
      options: {
        references: { 'notes_a.md': 'At 2026-01-01T00:00:00+0000.\n' },
      },
    });
    const found = errors();
    assert.equal(found.length, 1, found.join('\n'));
    assert.ok(defined(found[0]).includes('reads as a phone number'));
    write(join(skill, 'references', 'notes_a.md'), 'At 2026-01-01T00:00:00+00:00.\n');
    assert.deepEqual(errors(), []);
  });

  test('an email other than the author line fails', () => {
    writeSkill({
      skillsRoot,
      name: 'tpm-sample',
      options: {
        references: { 'notes_a.md': 'Ask ops@contoso.io or user@example.com.\n' },
      },
    });
    const found = errors();
    assert.equal(found.length, 1, found.join('\n'));
    assert.ok(defined(found[0]).includes('ops@contoso.io'));
  });

  test('an email on a line with a link still fails', () => {
    writeSkill({
      skillsRoot,
      name: 'tpm-sample',
      options: {
        references: {
          'notes_a.md': 'Ask ops@contoso.io or lead@contoso.io, see https://docs.example.com/a.\n',
        },
      },
    });
    const found = errors();
    assert.equal(found.length, 2, found.join('\n'));
    assert.ok(defined(found[0]).includes('ops@contoso.io'));
    assert.ok(defined(found[1]).includes('lead@contoso.io'));
  });

  test('the author line is the only email allowed', () => {
    writeSkill({ skillsRoot, name: 'tpm-sample' });
    assert.deepEqual(errors(), []);
  });

  function addTsScript(source: string): string[] {
    const skill = writeSkill({ skillsRoot, name: 'tpm-sample' });
    write(join(skill, 'scripts', 'build.ts'), source);
    write(
      join(skill, 'tests', 'build.test.ts'),
      "import test from 'node:test';\nimport '../scripts/build.ts';\n\ntest('ok', () => {});\n"
    );
    editSkill(
      skill,
      'Skill body text.',
      'Skill body text.\n\n## Available Scripts\n\n| Script | Purpose |\n| --- | --- |\n' +
        '| `scripts/build.ts` | Builds |'
    );
    return errors();
  }

  test('script lint rejects a flat script', () => {
    const found = addTsScript(
      "#!/usr/bin/env node\nprocess.argv.indexOf('x');\nthrow new Error('usage: build');\n"
    );
    assert.equal(found.length, 1, found.join('\n'));
    assert.ok(defined(found[0]).includes('no function definitions'));
  });

  test('script lint reports a script that does not parse', () => {
    const found = addTsScript(
      '#!/usr/bin/env node\n\nfunction run(: void {\n  throw new Error();\n}\n'
    );
    assert.ok(
      found.some((e) => e.includes('does not parse')),
      found.join('\n')
    );
  });

  test('script lint reads scripts in subfolders', () => {
    const skill = writeSkill({ skillsRoot, name: 'tpm-sample' });
    write(join(skill, 'scripts', 'build.ts'), CLEAN_SCRIPT);
    write(
      join(skill, 'scripts', 'lib', 'flat.ts'),
      "#!/usr/bin/env node\nprocess.argv.indexOf('x');\nthrow new Error('usage: flat');\n"
    );
    write(
      join(skill, 'tests', 'build.test.ts'),
      "import test from 'node:test';\nimport '../scripts/build.ts';\nimport '../scripts/lib/flat.ts';\n\ntest('ok', () => {});\n"
    );
    const found = errors();
    assert.ok(
      found.some((e) => e.includes('scripts/lib/flat.ts has no function definitions')),
      found.join('\n')
    );
  });

  test('script lint rejects deep nesting', () => {
    let body = '';
    for (let level = 0; level < 7; level++) body += `${'  '.repeat(level + 1)}if (x) {\n`;
    body += `${'  '.repeat(8)}x = false;\n`;
    for (let level = 6; level >= 0; level--) body += `${'  '.repeat(level + 1)}}\n`;
    const found = addTsScript(
      `function run(x: boolean | null): void {\n  if (x === null) throw new Error('x');\n${body}}\n`
    );
    assert.equal(found.length, 1, found.join('\n'));
    assert.ok(defined(found[0]).includes('levels deep'));
  });

  test('script lint requires named constants for numbers', () => {
    const found = addTsScript(
      "function run(x: number): number {\n  if (x === 0) throw new Error('x');\n  return x * 60;\n}\n"
    );
    assert.equal(found.length, 1, found.join('\n'));
    assert.ok(defined(found[0]).includes('numeric literals outside a named constant (60)'));
  });

  test('script lint accepts named constants and the exempt numbers', () => {
    const found = addTsScript(
      'const SECONDS_PER_MINUTE = 60;\nconst COL_A = 0, COL_B = 3;\nconst EXIT_BAD = 4;\n\n' +
        "function run(x: number): number {\n  if (x === 0) throw new Error('x');\n" +
        '  return x * SECONDS_PER_MINUTE + 2 - 1 + 0;\n}\n'
    );
    assert.deepEqual(found, []);
  });

  test('script lint requires a shebang and input validation', () => {
    const found = addTsScript(
      "function run(x: string): string {\n  return x;\n}\n\nrun(process.argv[0] ?? '');\n"
    );
    assert.equal(found.length, 2, found.join('\n'));
    assert.ok(found.some((e) => e.includes('no shebang line')));
    assert.ok(found.some((e) => e.includes('no input validation')));
  });
});

describe('main cli', () => {
  let tmp = '';
  beforeEach(() => {
    tmp = makeTmp('validate-skills-main-');
    mkdirSync(join(tmp, 'skills'));
  });
  afterEach(() => rmSync(tmp, { recursive: true, force: true }));

  function runMain(
    argv: string[],
    env: Record<string, string> = { PR_BASE_SHA: '', PR_HEAD_SHA: '' }
  ): { rc: number; out: string; err: string } {
    const out: string[] = [];
    const err: string[] = [];
    const rc = main({
      argv,
      env,
      repoRoot: tmp,
      stdout: (line) => out.push(line),
      stderr: (line) => err.push(line),
    });
    return { rc, out: out.join('\n'), err: err.join('\n') };
  }

  test('clean repo returns zero and prints ok', () => {
    writeSkill({ skillsRoot: join(tmp, 'skills'), name: 'sample-skill' });
    const { rc, out } = runMain([]);
    assert.equal(rc, 0);
    assert.ok(out.includes('OK'));
  });

  test('defect returns one and prints error to stderr', () => {
    writeSkill({
      skillsRoot: join(tmp, 'skills'),
      name: 'sample-skill',
      options: { description: null },
    });
    const { rc, err } = runMain([]);
    assert.equal(rc, 1);
    assert.ok(err.includes('ERROR:'));
  });

  test('strict duplicate triggers flag turns duplicate warning nonzero', () => {
    writeSkill({
      skillsRoot: join(tmp, 'skills'),
      name: 'skill-a',
      options: { description: SHARED_A },
    });
    writeSkill({
      skillsRoot: join(tmp, 'skills'),
      name: 'skill-b',
      options: { description: SHARED_B },
    });
    const lenient = runMain([]);
    const strict = runMain(['--strict-duplicate-triggers']);
    assert.equal(lenient.rc, 0);
    assert.equal(strict.rc, 1);
    assert.ok(strict.err.includes('ERROR:'));
  });

  test('strict duplicate triggers cli flag turns duplicate warning nonzero', () => {
    writeSkill({
      skillsRoot: join(tmp, 'skills'),
      name: 'skill-a',
      options: { description: SHARED_A },
    });
    writeSkill({
      skillsRoot: join(tmp, 'skills'),
      name: 'skill-b',
      options: { description: SHARED_B },
    });
    const { rc, err } = runMain(['--strict-duplicate-triggers']);
    assert.equal(rc, 1);
    assert.ok(err.includes('Duplicate trigger phrase'));
  });

  test('an unknown argument prints usage and exits 2, like argparse', () => {
    const { rc, err } = runMain(['--nope']);
    assert.equal(rc, 2);
    assert.match(err, /^usage: validate-skills\.ts .*\n.*error: unrecognized arguments: --nope$/);
  });

  test('a unique prefix of --strict-duplicate-triggers is accepted, like argparse', () => {
    writeSkill({
      skillsRoot: join(tmp, 'skills'),
      name: 'skill-a',
      options: { description: SHARED_A },
    });
    writeSkill({
      skillsRoot: join(tmp, 'skills'),
      name: 'skill-b',
      options: { description: SHARED_B },
    });
    assert.equal(runMain(['--strict']).rc, 1);
    assert.equal(runMain(['-h']).rc, 0);
  });

  test('the cli passes on the checked-in skills', () => {
    const proc = spawnSync('node', [join(import.meta.dirname, 'validate-skills.ts')], {
      encoding: 'utf8',
      env: { ...process.env, PR_BASE_SHA: '', PR_HEAD_SHA: '' },
    });
    assert.equal(proc.status, 0, proc.stderr);
    assert.match(proc.stdout, /^validate_skills: OK \(\d+ warning\(s\)\)\n$/);
  });

  test('pr base and head env vars surface readme errors', () => {
    write(join(tmp, 'README.md'), '# Repo\n');
    git(tmp, 'init', '-q');
    git(tmp, 'add', 'README.md');
    git(tmp, 'commit', '-q', '-m', 'base');
    const baseSha = git(tmp, 'rev-parse', 'HEAD');
    writeSkill({ skillsRoot: join(tmp, 'skills'), name: 'new-skill' });
    git(tmp, 'add', 'skills');
    git(tmp, 'commit', '-q', '-m', 'add skill');
    const headSha = git(tmp, 'rev-parse', 'HEAD');
    const { rc, err } = runMain([], { PR_BASE_SHA: baseSha, PR_HEAD_SHA: headSha });
    assert.equal(rc, 1);
    assert.ok(err.includes('skills/new-skill/SKILL.md'));
  });
});
