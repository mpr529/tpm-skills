import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  defined,
  fencedBlocks,
  registerPackageSmoke,
  section,
  Skill,
  tableWith,
} from '../../../scripts/skill-smoke.ts';

const SKILL = new Skill(import.meta.filename);
const TEMPLATES = SKILL.read('references/templates.md');
const EXAMPLES = SKILL.read('references/examples.md');
const [COMING_SOON, RELEASE, HOW_TO_FIND] = fencedBlocks(TEMPLATES);
assert.ok(
  COMING_SOON !== undefined && RELEASE !== undefined && HOW_TO_FIND !== undefined,
  'templates.md needs the Coming Soon, Release Announcement, and How to find it blocks'
);
const FIELD =
  /^(Release Timing|Status|Overview|How to find it|Availability|Resources|Questions & Feedback\?)/;
const RESOURCE = /^(📄|🎥|📖)\s+([^:]+):/u;

function fields(message: string): string[] {
  return message.split('\n').flatMap((line) => line.match(FIELD)?.[1] ?? []);
}

function resources(message: string): [string, string][] {
  return message.split('\n').flatMap((line) => {
    const match = line.match(RESOURCE);
    return match ? [[defined(match[1]), defined(match[2])] as [string, string]] : [];
  });
}

function example(heading: string): string {
  const block = fencedBlocks(section({ text: EXAMPLES, title: heading }))[0];
  assert.ok(block !== undefined, `examples.md has no code block under ${heading}`);
  return block;
}

function captured(pattern: RegExp, text: string): string {
  const value = text.match(pattern)?.[1];
  assert.ok(value !== undefined, `no line matches ${String(pattern)}`);
  return value;
}

registerPackageSmoke(SKILL);

describe('templates', () => {
  test('headers keep their emoji', () => {
    assert.ok(COMING_SOON.startsWith('Coming Soon 📅\n'));
    assert.ok(RELEASE.startsWith('Release Announcement 🎉\n'));
  });

  test('field order is fixed for each message type', () => {
    assert.deepEqual(fields(COMING_SOON), [
      'Release Timing',
      'Overview',
      'Availability',
      'Resources',
      'Questions & Feedback?',
    ]);
    assert.deepEqual(fields(RELEASE), [
      'Status',
      'Overview',
      'Availability',
      'Resources',
      'Questions & Feedback?',
    ]);
  });

  test('support article is release only', () => {
    assert.deepEqual(
      resources(RELEASE).map(([, name]) => name),
      ['Product Documentation', 'Video Demo', 'Support Article']
    );
    assert.deepEqual(
      resources(COMING_SOON).map(([, name]) => name),
      ['Product Documentation', 'Video Demo']
    );
  });

  test('every template value is a placeholder the skill can leave open', () => {
    for (const message of [COMING_SOON, RELEASE]) {
      assert.ok(message.includes('[Feature Name]'));
      assert.ok(message.includes('[#channel]'));
      assert.equal(message.split('[Link]').length - 1, resources(message).length);
    }
  });

  test('optional how to find it line is ui only', () => {
    assert.ok(HOW_TO_FIND.startsWith('How to find it:'));
    assert.ok(TEMPLATES.includes('Omit it when the feature has no UI path'));
  });

  test('the five product updates channels are listed', () => {
    const channels = [
      ...section({ text: TEMPLATES, title: 'Posting channels' }).matchAll(
        /`(#[a-z-]+-product-updates)`/g
      ),
    ].map((m) => defined(m[1]));
    assert.deepEqual([...new Set(channels)].sort(), [
      '#data-ai-product-updates',
      '#fr-product-updates',
      '#grc-product-updates',
      '#platform-product-updates',
      '#sus-product-updates',
    ]);
  });
});

describe('examples', () => {
  test('examples follow their template', () => {
    for (const [heading, template] of [
      ['Release Announcement', RELEASE],
      ['Coming Soon', COMING_SOON],
    ] as const) {
      const sample = example(heading);
      assert.equal(sample.split('\n')[0], template.split('\n')[0], heading);
      const expected = fields(template);
      const actual = fields(sample).filter((f) => f !== 'How to find it');
      assert.deepEqual(actual, expected, heading);
      assert.deepEqual(resources(sample), resources(template), heading);
    }
  });

  test('how to find it sits right after overview', () => {
    const order = fields(example('Release Announcement'));
    const overview = order.indexOf('Overview');
    assert.ok(overview >= 0, 'the release example has no Overview');
    assert.equal(order[overview + 1], 'How to find it');
  });

  test('release example status is one of the allowed values', () => {
    const status = captured(/^Status: (.+)$/m, example('Release Announcement'));
    assert.match(status, /^(Available Now|Rolling Out .+)$/);
  });

  test('coming soon example gives a timeframe not a date', () => {
    const timing = captured(/^Release Timing: (.+)$/m, example('Coming Soon'));
    assert.ok(timing.includes('approximately'));
    assert.doesNotMatch(timing, /\d{4}-\d{2}-\d{2}/);
  });

  test('overview is at most two sentences', () => {
    for (const heading of ['Release Announcement', 'Coming Soon']) {
      const overview = captured(/^Overview: (.+)$/m, example(heading));
      assert.ok([...overview.matchAll(/[.!?](?:\s|$)/g)].length <= 2, heading);
    }
  });

  test('unknown links and channel stay placeholders', () => {
    for (const heading of ['Release Announcement', 'Coming Soon']) {
      const sample = example(heading);
      assert.ok(sample.includes('[Link]'), heading);
      assert.ok(sample.includes('[#channel]'), heading);
      assert.doesNotMatch(sample, /https?:\/\//);
    }
  });
});

describe('draft only', () => {
  test('skill never posts', () => {
    const body = SKILL.read();
    assert.ok(body.includes('This skill is draft-only. Never post to Slack'));
    assert.doesNotMatch(body, /\b(post_message|chat\.postMessage|slack_send)\b/i);
  });

  test('lead time rule uses the same threshold everywhere', () => {
    const body = SKILL.read();
    assert.deepEqual(new Set([...body.matchAll(/(\d+) days/g)].map((m) => m[1])), new Set(['21']));
  });

  test('both channels are asked never assumed', () => {
    const body = SKILL.read();
    assert.ok(body.replaceAll('\n', ' ').includes('always ask the user which channel to use'));
    assert.match(body, /Always\s+ask/);
  });
});

const FACT_SHEET = SKILL.read('references/fact_sheet.md');
const PDLC = SKILL.read('references/pdlc_sources.md');
const BRIEF = section({ text: FACT_SHEET, title: 'PDLC reader' })
  .split('\n')
  .filter((line) => line.startsWith('> '))
  .join('\n');
const FACT_FIELDS = [
  'feature_name',
  'what',
  'why',
  'date',
  'status',
  'link',
  'channel_candidate',
  'internal_only',
  'coming_soon',
];

function instruction(number: number): string {
  const line = section({ text: SKILL.read(), title: 'Instructions' })
    .split('\n')
    .find((l) => l.startsWith(`${number}. `));
  assert.ok(line !== undefined, `no Instructions step ${number}`);
  return line;
}

describe('project fact sheet', () => {
  test('step 2 sends the reading to one sub-agent and points at the fact sheet file', () => {
    const step = instruction(2);
    assert.ok(step.includes('[`references/fact_sheet.md`](references/fact_sheet.md) first'));
    assert.ok(step.includes('One read-only sub-agent reads the PDLC project folder'));
    assert.ok(step.includes('each fact naming its file'));
    assert.ok(step.includes('parallel fan-out'));
    assert.ok(step.includes('Check every date and link against the file it names before drafting'));
    assert.ok(step.includes('Without sub-agents, read the sources yourself'));
  });

  test('the reader is named in both hosts and is read only', () => {
    const reader = section({ text: FACT_SHEET, title: 'PDLC reader' });
    assert.ok(reader.includes('Claude Code: the Agent tool'));
    assert.ok(reader.includes('Cursor: the Task tool'));
    assert.ok(reader.includes('never calls a tool that writes'));
    assert.ok(SKILL.read().includes('Every sub-agent is read-only'));
  });

  test('the brief asks for every fact-sheet field and a file for each fact', () => {
    for (const field of FACT_FIELDS) assert.ok(BRIEF.includes(`\`${field}\``), field);
    assert.ok(BRIEF.includes('"file": "<path in the project folder>"'));
    assert.ok(BRIEF.includes('"where":'));
    assert.ok(BRIEF.includes('Answer with JSON only'));
    assert.ok(BRIEF.includes('never infer, round or build one'));
  });

  test('the brief reads the PDLC files in the order pdlc_sources.md gives', () => {
    const order = tableWith(
      section({ text: PDLC, title: 'What to read, in order' }),
      'File',
      'Use it for'
    ).map((row) => defined(row['File']).split(' ')[0]?.replaceAll('`', ''));
    assert.deepEqual(order, [
      'artifacts/release-notes.md',
      'artifacts/release-brief.md',
      'state.yaml',
      'artifacts/product-brief.md',
      'release-plan.md',
    ]);
    const positions = [
      'release-notes.md',
      'release-brief.md',
      'state.yaml',
      'product brief',
      'release-plan.md',
    ].map((name) => BRIEF.indexOf(name));
    assert.ok(
      positions.every((at) => at >= 0),
      'brief names every file'
    );
    assert.deepEqual(
      [...positions].sort((a, b) => a - b),
      positions
    );
  });

  test('the process reference usage guide names every file the reader reads', () => {
    const guide = section({
      text: SKILL.read('references/process-reference.md'),
      title: '1. From a project name',
      level: 3,
    });
    for (const name of [
      'release notes',
      'release brief',
      '`state.yaml`',
      'product brief',
      '`release-plan.md`',
    ]) {
      assert.ok(guide.includes(name), name);
    }
  });

  test('the fallback fan-out covers the four sources with read-only tools', () => {
    const fallback = section({ text: FACT_SHEET, title: 'Fallback fan-out' });
    assert.ok(fallback.includes('start four read-only sub-agents at once'));
    const rows = tableWith(fallback, 'Source', 'Tools (read only)', 'file names');
    assert.deepEqual(
      rows.map((r) => r['Source']),
      ['`jira`', '`confluence`', '`drive`', '`slack`']
    );
    const tools = rows.map((r) => r['Tools (read only)'] ?? '').join(' ');
    for (const tool of [
      'jira_search_issues',
      'confluence_search_pages',
      'search_files',
      'read_file_content',
      'search_messages',
    ]) {
      assert.ok(tools.includes(`\`${tool}\``), tool);
    }
    assert.doesNotMatch(tools, /\b(post_message|create_|update_|send_)/);
    assert.ok(fallback.includes('"unavailable": true'));
  });

  test('the main agent checks each date and link against its named file', () => {
    const check = section({ text: FACT_SHEET, title: 'Check the facts before drafting' });
    assert.ok(check.includes('For every date and link that will go into the draft'));
    assert.ok(check.includes("grep -n -F '<value>'"));
    assert.ok(check.includes('`state.yaml` is searched, not read into context'));
    assert.ok(check.includes('the date stays `TBA` or the link `[Link]`'));
    assert.ok(check.includes('Leave every `internal_only` item out of the message'));
  });

  test('without sub-agents the main agent reads the sources and says so', () => {
    const fallback = section({ text: FACT_SHEET, title: 'Without sub-agents' });
    assert.ok(fallback.includes('read the sources yourself'));
    assert.ok(fallback.includes('no separate reader built it'));
    assert.ok(fallback.includes('The checks above still apply'));
  });

  test('a bad reader answer gets one retry, then the fact is missing', () => {
    assert.ok(
      section({ text: FACT_SHEET, title: 'PDLC reader' }).includes(
        'ask the same sub-agent once to answer again'
      )
    );
    assert.ok(
      section({ text: SKILL.read(), title: 'Troubleshooting' }).includes(
        'ask once more for the shape'
      )
    );
  });
});

describe('drafting rules', () => {
  const rules = section({ text: TEMPLATES, title: 'Filling the template' });

  test('step 4 points at the drafting rules in templates.md', () => {
    assert.ok(instruction(4).includes('"Filling the template" rules'));
    assert.ok(rules.includes('Read this before Step 4'));
  });

  test('status values, placeholders and the support article rule live in templates.md', () => {
    assert.ok(rules.includes('"Available Now" or "Rolling Out [date within 1 week]"'));
    assert.ok(rules.includes('a missing link stays `[Link]` and a missing date stays `TBA`'));
    assert.ok(rules.includes('never drop a template line because its value is missing'));
    assert.ok(rules.includes('**Support Article** line is Release-only'));
    assert.ok(rules.includes('**Overview** is 1-2 sentences'));
    assert.ok(rules.includes('Never reuse a channel from another feature'));
  });
});
