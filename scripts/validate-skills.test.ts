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
  splitFrontmatter,
  splitFrontmatterRaw,
  structureErrors,
  validateRelativeMarkdownLinks,
  packageVersionErrors,
  versionBumpErrors,
  versionSkipTrailers,
} from './validate-skills.ts';
import type { CollectOptions } from './validate-skills.ts';
import { defined } from './assert-defined.ts';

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

/** Write a minimal (optionally defective) skill package for tests. */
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
      ? `A sufficiently descriptive skill summary for tests. Triggers: "run the ${name} fixture".`
      : options.description;
  const fmLines = ['---'];
  if (includeName) fmLines.push(`name: ${nameOverride ?? name}`);
  if (description !== null) fmLines.push(`description: ${JSON.stringify(description)}`);
  if (version !== null) fmLines.push(`version: ${version}`);
  if (updated !== null) fmLines.push(`updated: ${updated}`);
  const metadataLines: string[] = [];
  if (includeAuthor) metadataLines.push('  author: TPM Skills Repository');
  if (includeTags) metadataLines.push('  tags: [tpm, test]');
  if (metadataLines.length) fmLines.push('metadata:', ...metadataLines);
  if (extraFrontmatter) fmLines.push(extraFrontmatter);
  fmLines.push('---');

  const bodyParts = ['', '## Task detection', '', '## Quality rules', '', 'Skill body text.'];
  if (references !== undefined) {
    for (const [filename, content] of Object.entries(references)) {
      write(join(skillDir, 'references', filename), content);
    }
    mkdirSync(join(skillDir, 'references'), { recursive: true });
    if (mentionReferences) bodyParts.push('See references/ for supporting material.');
  }
  if (referenceLinkInBody) bodyParts.push(`See ${referenceLinkInBody} for details.`);
  if (withProcessReference && bodyLinksProcess) {
    bodyParts.push('See process-reference.md for the full process.');
  }
  if (bodyExtra) bodyParts.push(bodyExtra);
  write(join(skillDir, 'SKILL.md'), `${fmLines.join('\n')}\n${bodyParts.join('\n')}\n`);

  if (noProcessReferenceMarker) write(join(skillDir, '.no-process-reference'), '');

  if (withTests) {
    write(
      join(skillDir, 'test', 'skill.test.ts'),
      "import test from 'node:test';\n\ntest('ok', () => {});\n"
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
        ? 'See [SKILL.md](./SKILL.md) for the skill definition.'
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
    write(join(skillDir, 'process-reference.md'), procLines.join('\n'));
  }

  return skillDir;
}

/** An isolated repo root with an empty `skills/`, in place of the Python tests' patched globals. */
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

const SHARED_A = 'Uses a shared phrase. Triggers: "shared trigger phrase", "skill a only".';
const SHARED_B = 'Also uses it. Triggers: "Shared Trigger Phrase", "skill b only".';

describe('config', () => {
  let tmp = '';
  beforeEach(() => {
    tmp = makeTmp('validate-skills-config-');
  });
  afterEach(() => rmSync(tmp, { recursive: true, force: true }));

  test('defaults when no config file', () => {
    assert.deepEqual(loadValidateConfig(join(tmp, 'does-not-exist.json')), {
      cursor_description_max: 1024,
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
    assert.ok(skillBodyLinksProcess('See process-reference.md'));
    assert.ok(skillBodyLinksProcess('See ./process-reference.md'));
  });

  test('skill body links process absent', () => {
    assert.ok(!skillBodyLinksProcess('No mention here.'));
  });

  test('process links skill self link', () => {
    assert.ok(processLinksSkill('See [here](SKILL.md).'));
  });

  test('process links skill dot self link', () => {
    assert.ok(processLinksSkill('See [here](./SKILL.md).'));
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
    assert.ok(defined(errors[0]).includes('skills/sample-skill/process-reference.md'));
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
        extraFrontmatter: 'metadata:\n  author:\n  tags: [tpm]',
      },
    });
    assert.ok(hasError('metadata.author must be a non-empty string'));
  });

  test('empty tags errors', () => {
    writeSkill({
      skillsRoot,
      name: 'sample-skill',
      options: {
        includeAuthor: false,
        includeTags: false,
        extraFrontmatter: 'metadata:\n  author: TPM Skills Repository\n  tags: []',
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
    assert.ok(hasError('missing required key: version'));
  });

  test('missing updated errors', () => {
    writeSkill({ skillsRoot, name: 'sample-skill', options: { updated: null } });
    assert.ok(hasError('missing required key: updated'));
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
    assert.ok(!errors.some((e) => e.includes('missing required key: updated')));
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
    assert.ok(hasError('SKILL.md must point to process-reference.md'));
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
    assert.deepEqual(collect().errors, []);
  });
});

describe('trigger parsing', () => {
  test('parses quoted list and not for', () => {
    const [phrases, notFor, error] = parseTriggers(
      'Does a thing. Triggers: "first phrase", "/tpm-x". Not for: other work (use tpm-y).'
    );
    assert.equal(error, null);
    assert.deepEqual(phrases, ['first phrase', '/tpm-x']);
    assert.equal(notFor, 'Not for: other work (use tpm-y).');
  });

  test('not for is not counted as triggers', () => {
    const [phrases, , error] = parseTriggers(
      'Lead. Triggers: "only one". Not for: "quoted aside" work.'
    );
    assert.equal(error, null);
    assert.deepEqual(phrases, ['only one']);
  });

  test('missing label', () => {
    assert.match(parseTriggers('Mentions "a phrase" but no label.')[2] ?? '', /must include/);
  });

  test('unquoted list rejected', () => {
    assert.match(parseTriggers('Lead. Triggers: program plan, kickoff.')[2] ?? '', /double-quoted/);
  });

  test('missing period rejected', () => {
    assert.match(parseTriggers('Lead. Triggers: "a phrase", "b phrase"')[2] ?? '', /double-quoted/);
  });

  test('trailing text other than not for rejected', () => {
    assert.match(parseTriggers('Lead. Triggers: "a phrase". More prose.')[2] ?? '', /Not for:/);
  });

  test('two labels rejected', () => {
    assert.match(parseTriggers('Triggers: "a". Triggers: "b".')[2] ?? '', /exactly one/);
  });

  test('empty phrase rejected', () => {
    assert.match(parseTriggers('Lead. Triggers: "a", "  ".')[2] ?? '', /empty phrase/);
  });
});

describe('python parity', () => {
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
      const lead = ' Triggers: "sample rocket phrase".';
      writeSkill({
        skillsRoot: repo.skills,
        name: 'sample-skill',
        options: { description: `${'\u{1F680}'.repeat(900)}${lead}` },
      });
      assert.deepEqual(collectErrorsAndWarnings({ repoRoot: repo.root }).errors, []);
    } finally {
      rmSync(repo.root, { recursive: true, force: true });
    }
  });

  test('a CRLF SKILL.md and process-reference.md validate like LF files', () => {
    const repo = patchedRepo();
    try {
      const skill = writeSkill({ skillsRoot: repo.skills, name: 'sample-skill' });
      for (const name of ['SKILL.md', 'process-reference.md']) {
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
    writeSkill({
      skillsRoot,
      name: 'sample-skill',
      options: {
        description: `${'x'.repeat(1024 - lead.length - 1)} ${lead}`,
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
      options: { description: 'Lead. Triggers: plan it, kick it.' },
    });
    assert.ok(errors().some((e) => e.includes('double-quoted')));
  });

  test('ci only skill needs no triggers', () => {
    writeSkill({
      skillsRoot,
      name: 'ci-only',
      options: {
        description: 'CI-only reviewer.',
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
        description: 'Lead. Triggers: "same phrase", "Same Phrase".',
      },
    });
    assert.ok(errors().some((e) => e.includes('listed twice')));
  });

  test('duplicate short unquoted era trigger is caught', () => {
    writeSkill({
      skillsRoot,
      name: 'skill-a',
      options: { description: 'A. Triggers: "kickoff".' },
    });
    writeSkill({
      skillsRoot,
      name: 'skill-b',
      options: { description: 'B. Triggers: "Kickoff".' },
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
      warnings.some((w) => w.includes('may write to slack (steps in process-reference.md)')),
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
    const proc = join(skill, 'process-reference.md');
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

  test('an untested script fails', () => {
    const skill = writeSkill({ skillsRoot, name: 'tpm-sample' });
    write(join(skill, 'scripts', 'build.ts'), 'export const X = 1;\n');
    const errors = runValidator();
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

  /** Commit the index with a fixed committer date and UTC offset, built as a raw commit object. */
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
    edit('skills/tpm-sample/process-reference.md');
    const head = commit('edit');
    const errors = versionBumpErrors({ baseSha: base, headSha: head, repoRoot: repo });
    assert.ok(errors.some((e) => e.includes('version did not increase (1.0.0 → 1.0.0)')));
    assert.ok(errors.some((e) => e.includes('`updated` is still 2026-01-01')));
    assert.ok(errors.every((e) => e.includes('Skill-Version-Skip: tpm-sample')));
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

  test('skip trailer for other skill does not waive', () => {
    edit('skills/tpm-sample/SKILL.md');
    const head = commit('fix typo\n\nSkill-Version-Skip: tpm-other');
    assert.ok(versionBumpErrors({ baseSha: base, headSha: head, repoRoot: repo }).length);
  });

  test('test only changes ignored', () => {
    edit('skills/tpm-sample/test/x.test.ts', 'export {};\n');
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
        'skills/b/test/b.test.ts',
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

describe('structure', () => {
  const PROCESS = '## Common failure modes\n\nx\n\n## Related skills\n\ny\n';

  test('complete skill has no structure errors', () => {
    const body = '## Task detection\n\nx\n\n## Quality rules\n\ny\n';
    assert.deepEqual(structureErrors(body, PROCESS), []);
  });

  test('missing sections are errors', () => {
    const errors = structureErrors('## Steps\n', '## Changelog\n');
    assert.equal(errors.length, 4);
    assert.ok(defined(errors[0]).includes('`## Task detection`'));
    assert.ok(defined(errors[3]).includes('`## Related skills`'));
  });

  test('title case heading does not count', () => {
    const errors = structureErrors('## Task Detection\n\n## Quality rules\n', PROCESS);
    assert.equal(errors.length, 1);
    assert.ok(defined(errors[0]).includes('`## Task detection`'));
  });

  test('heading inside code fence does not count', () => {
    const errors = structureErrors('## Task detection\n\n```\n## Quality rules\n```\n', PROCESS);
    assert.equal(errors.length, 1);
    assert.ok(defined(errors[0]).includes('`## Quality rules`'));
  });

  test('process heading inside code fence does not count', () => {
    const body = '## Task detection\n\nx\n\n## Quality rules\n\ny\n';
    const proc = '## Common failure modes\n\nx\n\n```markdown\n## Related skills\n```\n';
    const errors = structureErrors(body, proc);
    assert.equal(errors.length, 1);
    assert.ok(defined(errors[0]).includes('`## Related skills`'));
  });

  test('reading another skills files is an error', () => {
    const errors = crossSkillFileErrors({
      skillDir: 'tpm-a',
      body: 'Use `../tpm-b/references/criteria.md`.',
      referenceTexts: {
        'references/x.md': 'Run ../tpm-c/scripts/run.py',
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
