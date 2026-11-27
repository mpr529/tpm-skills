/**
 * tpm-release-announcements contract: the Slack templates, the examples that follow them, and the
 * draft-only rule.
 */

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { defined, fencedBlocks, registerPackageSmoke, section, Skill } from './skill-smoke.ts';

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
const RESOURCE = /^(📄|🎥|ℹ️)\s+([^:]+):/u;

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
    assert.ok(COMING_SOON.startsWith('Coming Soon 🗓️\n'));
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
    assert.equal(new Set(channels).size, 5);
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
