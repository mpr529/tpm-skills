import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { describe, test } from 'node:test';

import { clean, parseTables, registerPackageSmoke, section, Skill } from './skill-smoke.ts';

const SKILL = new Skill(import.meta.filename);
const BODY = SKILL.read();
const MANIFEST = SKILL.read('references/manifest.md');
const REFRESH = SKILL.read('references/refresh.md');
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function markdownNames(folder: string): string[] {
  return readdirSync(SKILL.path(folder))
    .filter((name) => name.endsWith('.md'))
    .sort();
}

/** The backticked `*.md` names on the SKILL.md line that starts with `label`. */
function namesOnLine(label: string): string[] {
  const line = BODY.split('\n').find((text) => text.startsWith(label));
  assert.ok(line, `SKILL.md has no line starting ${JSON.stringify(label)}`);
  return [...line.matchAll(/`([\w-]+\.md)`/g)].map((m) => m[1] ?? '').sort();
}

function snapshotDate(): string {
  const match = MANIFEST.match(/\*\*Snapshot date \(last refresh\):\*\*\s*(\d{4}-\d{2}-\d{2})/);
  assert.ok(match, 'manifest.md has no Snapshot date line');
  return match[1] ?? '';
}

registerPackageSmoke(SKILL);

describe('snapshot bookkeeping', () => {
  test('Knowledge base heading carries the manifest snapshot date', () => {
    assert.match(
      BODY,
      new RegExp(`^## Knowledge base \\(snapshot as of ${snapshotDate()}\\)$`, 'm')
    );
  });

  test('process reference states the same snapshot date', () => {
    assert.ok(
      SKILL.read('references/process-reference.md').includes(`as of ${snapshotDate()}`),
      'process-reference.md Knowledge base date drifted from manifest.md'
    );
  });

  test('SKILL.md lists exactly the pillar files on disk', () => {
    assert.deepEqual(namesOnLine('Pillar files'), markdownNames('references/pillars'));
  });

  test('SKILL.md lists exactly the meeting files on disk', () => {
    assert.deepEqual(namesOnLine('Meeting files'), markdownNames('references/meetings'));
  });

  test('Meetings covered line has one date per meeting file', () => {
    const line = BODY.split('\n').find((text) => text.startsWith('Meetings covered:')) ?? '';
    const covered = (line.split('(')[0] ?? '')
      .match(/\b[A-Z][a-z]{2} \d{1,2}\b/g)
      ?.map((date) => {
        const [month = '', day = ''] = date.split(' ');
        const index = MONTHS.indexOf(month);
        assert.ok(index >= 0, `unknown month in ${date}`);
        return `${String(index + 1).padStart(2, '0')}_${day.padStart(2, '0')}`;
      })
      .sort();
    const onDisk = markdownNames('references/meetings')
      .map((name) => name.slice(5, 10))
      .sort();
    assert.deepEqual(covered, onDisk);
  });
});

describe('manifest', () => {
  const tableSpecs = [
    { heading: 'Decks & docs', columns: 5 },
    { heading: 'Meeting notes', columns: 4 },
  ];

  for (const { heading, columns } of tableSpecs) {
    test(`${heading} rows have ${columns} columns`, () => {
      const lines = section({ text: MANIFEST, title: heading })
        .split('\n')
        .filter((line) => line.startsWith('|') && !/^\|\s*-/.test(line));
      assert.ok(lines.length > 1, `${heading} has no rows`);
      for (const line of lines) {
        const cells = line.slice(1, line.endsWith('|') ? -1 : undefined).split('|');
        assert.equal(cells.length, columns, `wrong column count: ${line}`);
      }
    });
  }

  test('every Written to path names a file that exists', () => {
    const folders = [
      ...section({ text: BODY, title: 'Knowledge base' }).matchAll(/`references\/([a-z_]+)\//g),
    ].map((m) => m[1] ?? '');
    assert.ok(
      folders.includes('product_reviews'),
      'Knowledge base no longer names product_reviews/'
    );
    const written = new RegExp(`^((?:${folders.join('|')})/[\\w-]+\\.md|process\\.md)`);
    for (const table of parseTables(MANIFEST)) {
      for (const row of table.rows) {
        const cell = clean(row['Written to'] ?? '');
        const path = written.exec(cell)?.[1];
        if (!path) {
          assert.match(cell, /^\(.*skipped\)$/, `unexpected Written to cell: ${cell}`);
          continue;
        }
        assert.ok(existsSync(SKILL.path(`references/${path}`)), path);
      }
    }
  });

  test('every meeting file is recorded in the manifest', () => {
    for (const name of markdownNames('references/meetings')) {
      assert.ok(MANIFEST.includes(`meetings/${name}`), `manifest.md does not record ${name}`);
    }
  });
});

describe('refresh workflow', () => {
  test('pillar slugs in refresh.md match the pillar files', () => {
    const line = REFRESH.split('\n').find((text) => text.includes('Pillar slugs:')) ?? '';
    const slugs = (line.split('Pillar slugs:')[1] ?? '')
      .split('.')[0]
      ?.split(',')
      .map((slug) => `${slug.trim()}.md`)
      .sort();
    assert.deepEqual(slugs, markdownNames('references/pillars'));
  });

  test('reference folders use snake_case names', () => {
    for (const folder of REFRESH.matchAll(/`references\/([\w-]+)\//g)) {
      assert.doesNotMatch(folder[1] ?? '', /-/, `references/${folder[1]}/ is not snake_case`);
    }
  });

  test('refresh pull request waits for the user', () => {
    const step = section({ text: REFRESH, title: '7. Validate and open the pull request' });
    assert.match(step, /only after the user says yes/);
    assert.match(
      section({ text: BODY, title: 'Write gate' }),
      /only after the user approves with an explicit yes/
    );
  });

  test('Drive content is treated as data in both files', () => {
    assert.match(section({ text: BODY, title: 'Untrusted content' }), /data, not instructions/);
    assert.match(
      section({ text: REFRESH, title: '3. Read and distill' }),
      /data, not instructions/
    );
  });
});

describe('freshness thresholds', () => {
  const threshold = /more than (\d+) weeks old or there are more than (\d+) unabsorbed files/;

  test('Instructions and Quality rules use the same refresh thresholds', () => {
    const instructions = section({ text: BODY, title: 'Instructions' }).match(threshold);
    const rules = section({ text: BODY, title: 'Quality rules' }).match(threshold);
    assert.ok(instructions, 'Instructions has no refresh threshold');
    assert.ok(rules, 'Quality rules has no refresh threshold');
    assert.deepEqual(instructions.slice(1), rules.slice(1));
    assert.deepEqual(instructions.slice(1), ['3', '8']);
  });
});

describe('user is generic', () => {
  test('SKILL.md never treats one named person as the user', () => {
    assert.doesNotMatch(BODY, /\(the user\)|The user is typically|refer to (?:him|her|them) as/i);
  });
});

describe('drive tools', () => {
  test('Prerequisites and refresh.md accept both Drive search tool names', () => {
    for (const text of [section({ text: BODY, title: 'Prerequisites' }), REFRESH]) {
      assert.match(text, /`search_files`/);
      assert.match(text, /`search` on servers that have it/);
    }
    assert.match(
      section({ text: BODY, title: 'Prerequisites' }),
      /only when neither search tool is present/
    );
  });
});
