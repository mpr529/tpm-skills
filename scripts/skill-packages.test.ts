import assert from 'node:assert/strict';
import { globSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, test } from 'node:test';

import { installableSkills } from './validate-marketplace.ts';
import { CHANGELOG_HEADING_RE, collectErrorsAndWarnings, nextH2From } from './validate-skills.ts';

const REPO_ROOT = join(import.meta.dirname, '..');
const SKILLS = join(REPO_ROOT, 'skills');

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

function isDir(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

function repoRel(path: string): string {
  return relative(REPO_ROOT, path).split(sep).join('/');
}

function skillFolders(): string[] {
  return readdirSync(SKILLS)
    .filter((name) => isDir(join(SKILLS, name)) && isFile(join(SKILLS, name, 'SKILL.md')))
    .sort();
}

const UTF8 = new TextDecoder('utf-8', { fatal: true });

/** The file as UTF-8 text, or `null` when it is not valid UTF-8 (a binary file). */
function readText(path: string): string | null {
  try {
    return UTF8.decode(readFileSync(path));
  } catch {
    return null;
  }
}

describe('skill package catalog', () => {
  test('every skill folder meets catalog contract', () => {
    const folders = skillFolders();
    assert.ok(folders.length);
    assert.ok(folders.includes('tpm-initiative-report'));
    assert.ok(!folders.includes('tpmo-initiative-report'));
    assert.ok(!folders.includes('tpm-skills-update-check'));

    const { errors } = collectErrorsAndWarnings({ strictDuplicateTriggers: true });
    const bySkill: Record<string, string[]> = {};
    const other: string[] = [];
    for (const err of errors) {
      const name = folders.find((folder) => err.startsWith(`[${folder}]`));
      if (name === undefined) other.push(err);
      else (bySkill[name] ??= []).push(err);
    }
    assert.deepEqual(other, []);
    assert.deepEqual(bySkill, {});
  });

  test('readme skills table matches installable skills', () => {
    const readme = readFileSync(join(REPO_ROOT, 'README.md'), 'utf8');
    const section = readme.match(/^## Skills\s*$([\s\S]*?)(?=^## |(?![\s\S]))/m);
    assert.ok(section, 'README.md needs a `## Skills` section');
    const listed = [
      ...(section[1] ?? '').matchAll(/^\|\s*\[[^\]]+\]\(skills\/([^/)]+)\/SKILL\.md\)/gm),
    ].map((match) => match[1] ?? '');
    const installable = installableSkills(SKILLS);
    assert.deepEqual(
      [...new Set(listed)].filter((name) => !installable.includes(name)).sort(),
      [],
      'README rows for skills that do not exist'
    );
    assert.deepEqual(
      installable.filter((name) => !listed.includes(name)).sort(),
      [],
      'installable skills missing a README row'
    );
    assert.equal(listed.length, new Set(listed).size, 'README lists a skill twice');
  });

  test('pairing or exemption marker', () => {
    for (const skill of skillFolders()) {
      const hasProcess = isFile(join(SKILLS, skill, 'references', 'process-reference.md'));
      const exempt = isFile(join(SKILLS, skill, '.no-process-reference'));
      assert.ok(
        hasProcess || exempt,
        `${skill} needs references/process-reference.md or .no-process-reference`
      );
      assert.ok(
        !(hasProcess && exempt),
        `${skill} must not ship both references/process-reference.md and the exemption marker`
      );
    }
  });
});

const SHARED_BLOCK =
  /^<!-- shared-block:(?<name>[a-z0-9-]+) -->\n(?<body>[\s\S]*?)^<!-- \/shared-block:\k<name> -->$/gm;
const SHARED_MARKER = /<!-- \/?shared-block:([a-z0-9-]+) -->/g;

describe('shared blocks', () => {
  test('shared blocks are identical and shared', () => {
    const copies = new Map<string, Map<string, string>>();
    for (const rel of globSync('skills/*/**/*.md', { cwd: REPO_ROOT }).sort()) {
      const text = readFileSync(join(REPO_ROOT, rel), 'utf8');
      const blocks = [...text.matchAll(SHARED_BLOCK)];
      assert.equal(
        [...text.matchAll(SHARED_MARKER)].length,
        2 * blocks.length,
        `unpaired marker in ${rel}`
      );
      for (const match of blocks) {
        const { name = '', body = '' } = match.groups ?? {};
        if (!copies.has(name)) copies.set(name, new Map());
        copies.get(name)?.set(rel, body);
      }
    }
    assert.ok(copies.size, 'expected at least one shared block');
    for (const [name, byFile] of copies) {
      assert.ok(byFile.size >= 2, `${name} appears in only one file`);
      const [first, ...rest] = byFile;
      for (const [rel, body] of rest) {
        assert.equal(body, first?.[1], `${rel} differs from ${first?.[0]}`);
      }
    }
  });
});

describe('shipped copies', () => {
  const SLIDES_SKILLS = [
    'tpm-initiative-report',
    'tpm-initiative-review-deck',
    'tpm-pillar-review-deck',
    'tpm-sprint-review-slide',
  ];
  const SLIDES_TS = new Set([
    'tpm-initiative-report',
    'tpm-initiative-review-deck',
    'tpm-pillar-review-deck',
    'tpm-sprint-review-slide',
  ]);
  const extOf = (skill: string): 'ts' | 'js' => (SLIDES_TS.has(skill) ? 'ts' : 'js');

  test('every skill that ships the slides api is listed, in the language it uses', () => {
    const shipped = ['js', 'ts'].flatMap((ext) =>
      globSync(`skills/*/scripts/slides_api.${ext}`, { cwd: REPO_ROOT }).map((path) =>
        path.split(sep).join('/')
      )
    );
    assert.deepEqual(
      shipped.sort(),
      SLIDES_SKILLS.map((skill) => `skills/${skill}/scripts/slides_api.${extOf(skill)}`).sort()
    );
  });

  test('slides api copies are identical', () => {
    for (const ext of ['ts', 'js'] as const) {
      const skills = SLIDES_SKILLS.filter((skill) => extOf(skill) === ext);
      for (const rel of [`scripts/slides_api.${ext}`, `tests/slides_api.test.${ext}`]) {
        const copies = skills.map(
          (skill) => [`skills/${skill}/${rel}`, readFileSync(join(SKILLS, skill, rel))] as const
        );
        const [first, ...rest] = copies;
        for (const [name, body] of rest) {
          assert.ok(first && body.equals(first[1]), `${name} differs from ${first?.[0]}`);
        }
      }
    }
  });

  const SHARED_SCRIPTS: Record<string, string[]> = {
    'verify_slide.ts': [
      'tpm-initiative-review-deck',
      'tpm-initiative-report',
      'tpm-sprint-review-slide',
    ],
    'compact_requests.ts': ['tpm-initiative-review-deck', 'tpm-initiative-report'],
    'check_order.ts': ['tpm-initiative-review-deck', 'tpm-initiative-report'],
    'sheet_rows.ts': ['tpm-heads-up-onboarding', 'tpm-heads-up-read', 'tpm-heads-up-write'],
  };

  for (const [script, owners] of Object.entries(SHARED_SCRIPTS)) {
    test(`every skill that ships ${script} is listed`, () => {
      const shipped = globSync(`skills/*/scripts/${script}`, { cwd: REPO_ROOT }).map((path) =>
        path.split(sep).join('/')
      );
      assert.deepEqual(
        shipped.sort(),
        owners.map((skill) => `skills/${skill}/scripts/${script}`).sort()
      );
    });

    test(`${script} copies are identical`, () => {
      const [first, ...rest] = owners.map(
        (skill) => [skill, readFileSync(join(SKILLS, skill, 'scripts', script))] as const
      );
      for (const [skill, body] of rest) {
        assert.ok(first && body.equals(first[1]), `${skill} ${script} differs from ${first?.[0]}`);
      }
    });
  }
});

const RELATED_SECTION = /^## Related skills[ \t]*$([\s\S]*?)(?=^## |(?![\s\S]))/gm;
const SIBLING_LINK = /\.\.\/(tpm-[a-z0-9-]+)\/SKILL\.md/g;

describe('related skills', () => {
  test('related skill links go both ways', () => {
    const related = new Map<string, Set<string>>();
    for (const skill of skillFolders()) {
      const links = new Set<string>();
      for (const name of ['SKILL.md', 'references/process-reference.md']) {
        const path = join(SKILLS, skill, name);
        if (!isFile(path)) continue;
        for (const section of readFileSync(path, 'utf8').matchAll(RELATED_SECTION)) {
          for (const link of (section[1] ?? '').matchAll(SIBLING_LINK)) links.add(link[1] ?? '');
        }
      }
      related.set(skill, links);
    }
    const missing: string[] = [];
    for (const [skill, links] of related) {
      for (const other of [...links].sort()) {
        const back = related.get(other);
        if (back && !back.has(skill)) missing.push(`${other} has no Related link to ${skill}`);
      }
    }
    assert.deepEqual(missing, []);
  });
});

// Retired skills need no entry here: `no unknown skill names` fails on any `tpm-*` name that is not a skill folder.
describe('leftover references', () => {
  const DOCS = ['AGENTS.md', 'CONTRIBUTING.md', 'README.md', 'REVIEW.md'];
  const DENYLIST = [
    'install.sh',
    'sync.sh',
    '~/.cursor/skills',
    '~/.claude/skills',
    'the installer',
    'ci-review',
    'AI Code Review',
  ];
  const SKILL_NAME_FILES = [
    '.cursor/BUGBOT.md',
    '.oxfmtrc.jsonc',
    'knip.jsonc',
    'marketplace.yaml',
    'package.json',
    'renovate.json',
    '.github/workflows/*.yml',
    '.github/workflows/*.yaml',
    '.github/ISSUE_TEMPLATE/*.yml',
  ];
  const SKILL_NAME_RE = /(?<![\p{L}\p{N}_/.-])tpm-[a-z0-9]+(?:-[a-z0-9]+)*/gu;
  const NOT_SKILLS = new Set(['tpm-skills', 'tpm-utility-apps', 'tpm-other-skill', 'tpm-x']);
  const ALLOWED: Record<string, string[]> = {
    'the installer': ['skills/tpm-highlights-video/'],
  };

  /** Drop `## Changelog` sections: history may name retired tooling. */
  function withoutChangelog(text: string): string {
    for (
      let match = text.match(CHANGELOG_HEADING_RE);
      match;
      match = text.match(CHANGELOG_HEADING_RE)
    ) {
      const start = match.index ?? 0;
      const next = nextH2From(text, start + match[0].length);
      text = text.slice(0, start) + (next ? text.slice(next.index) : '');
    }
    return text;
  }

  function scannedFiles(): string[] {
    const files = DOCS.map((name) => join(REPO_ROOT, name));
    for (const skill of installableSkills(SKILLS)) {
      const root = join(SKILLS, skill);
      for (const entry of readdirSync(root, { recursive: true, encoding: 'utf8' }).sort()) {
        const parts = entry.split(sep);
        const path = join(root, entry);
        if (!isFile(path) || parts[0] === 'tests') continue;
        files.push(path);
      }
    }
    return files;
  }

  test('no retired install references', () => {
    const hits: string[] = [];
    for (const path of scannedFiles()) {
      const text = readText(path);
      if (text === null) continue;
      const rel = repoRel(path);
      const lowered = withoutChangelog(text).toLowerCase().replaceAll('.cursor/install.sh', '');
      for (const term of DENYLIST) {
        if ((ALLOWED[term] ?? []).some((prefix) => rel.startsWith(prefix))) continue;
        if (lowered.includes(term.toLowerCase())) hits.push(`${rel}: ${term}`);
      }
    }
    assert.deepEqual(hits, [], hits.join('\n'));
  });

  test('no unknown skill names', () => {
    const skills = readdirSync(SKILLS).filter((name) => isFile(join(SKILLS, name, 'SKILL.md')));
    const known = (name: string): boolean =>
      skills.includes(name) ||
      NOT_SKILLS.has(name) ||
      skills.some((skill) => name.startsWith(`${skill}-`));

    const files = [
      ...scannedFiles(),
      ...SKILL_NAME_FILES.flatMap((pattern) => globSync(pattern, { cwd: REPO_ROOT }))
        .sort()
        .map((rel) => join(REPO_ROOT, rel)),
    ];
    const hits: string[] = [];
    for (const path of files) {
      const rel = repoRel(path);
      if (rel.split('/').includes('vendor')) continue;
      const text = readText(path);
      if (text === null) continue;
      const names = new Set(withoutChangelog(text).match(SKILL_NAME_RE) ?? []);
      for (const name of [...names].sort()) {
        if (!known(name)) hits.push(`${rel}: ${name}`);
      }
    }
    assert.deepEqual(
      hits,
      [],
      'these name a skill that has no skills/<name>/ folder; remove or re-route the mention, ' +
        `or add a non-skill token to NOT_SKILLS:\n${hits.join('\n')}`
    );
  });

  test('changelog sections are excluded', () => {
    const text = 'Intro\n\n## Changelog\n\n| 1.0.0 | removed install.sh |\n\n## After\n\nkept\n';
    const stripped = withoutChangelog(text);
    assert.ok(!stripped.includes('install.sh'));
    assert.ok(stripped.includes('kept'));
  });
});
