import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { section, Skill } from '../../../scripts/skill-smoke.ts';
import {
  EMPTY_MARKERS,
  issuesOf,
  plainText,
  rawItems,
  readTicket,
  sectionLines,
  sentLink,
  ticketLink,
} from '../scripts/elevated_risks.ts';
import { readJsonFile } from '../scripts/sheet_rows.ts';

const SKILL = new Skill(import.meta.filename);
const RULES = section({
  text: SKILL.read('references/moving_a_raid_log.md'),
  title: 'Elevated risks in Jira',
});
const HERE = import.meta.dirname;
const SCRIPT = join(HERE, '..', 'scripts', 'elevated_risks.ts');
const ISSUES = join(HERE, 'fixtures', 'jira_issues.json');
const APP_URL = 'https://script.example.com/exec';
const OPTIONS = { base: undefined, appUrl: APP_URL };
const BY_KEY = new Map(
  issuesOf(readJsonFile(ISSUES, 'issues')).map((issue) => [
    String(issue['key']),
    readTicket(issue, OPTIONS),
  ])
);

function ticket(key: string) {
  const found = BY_KEY.get(key);
  assert.ok(found, `${key} not in the fixture`);
  return found;
}

describe('finding the section', () => {
  test('a wiki heading, a panel or a Markdown heading starts it', () => {
    assert.deepEqual(sectionLines('h2. Elevated Risks & Issues\n* a\nh2. Next\n* b'), ['* a']);
    assert.deepEqual(sectionLines('{panel:title=Elevated Risks}\nx\n{panel}\ny'), ['x']);
    assert.deepEqual(sectionLines('## Elevated Risks\n- a\n## Next'), ['- a']);
    assert.equal(sectionLines('h2. Blockers\n* a'), null);
    assert.ok(RULES.includes('`h1.` to `h6.`') && RULES.includes('{panel:title=Elevated Risks…}'));
  });

  test('a ticket without the heading has no section', () => {
    assert.equal(ticket('TPMO-9001').has_section, false);
    assert.deepEqual(ticket('TPMO-9001').items, []);
  });
});

describe('items', () => {
  test('bullets are items and a wrapped line joins the bullet above', () => {
    assert.deepEqual(rawItems([' * one', '   wrapped', '** two']), ['one wrapped', 'two']);
    assert.deepEqual(ticket('TPMO-9002').items, [
      'Vendor support load may exceed the two agreed hours (Rising Concern), which would delay failover tests',
      'Jordan Avery flagged that backups are untested',
    ]);
  });

  test('with no bullets each line is an item, and *bold* is text', () => {
    assert.deepEqual(ticket('TPMO-9004').items, [
      'Audit logs may not cover exports',
      'Bold note that is text, not a bullet',
    ]);
    assert.ok(RULES.includes('A line starting `*bold*` is text, not a bullet'));
  });

  test('markup is dropped and a mention becomes a name, never an email', () => {
    assert.equal(
      plainText('[~jordan.avery] said {color:#de350b}*now*{color}'),
      'Jordan Avery said now'
    );
    assert.equal(plainText('[~accountid:5b10ac8d82e05b22cc7d4ef5] said'), 'a Jira user said');
    assert.ok(RULES.includes('`[~jordan.avery]` becomes Jordan Avery'));
  });

  test('empty markers mean no risks', () => {
    assert.deepEqual(ticket('TPMO-9003').items, []);
    assert.equal(ticket('TPMO-9003').has_section, true);
    for (const marker of EMPTY_MARKERS) {
      assert.ok(RULES.includes(`\`${marker}\``), marker);
      assert.deepEqual(
        readTicket(
          { key: 'X-1', fields: { description: `h2. Elevated Risks\n${marker}` } },
          OPTIONS
        ).items,
        []
      );
    }
  });

  test('lines Heads Up sent and link-only items are set apart', () => {
    assert.deepEqual(ticket('TPMO-9002').sent_by_heads_up, ['R-0042']);
    assert.deepEqual(ticket('TPMO-9002').link_only, [
      '[Risk register|https://docs.example.com/register]',
    ]);
    assert.ok(RULES.includes('`?risk=`'));
  });

  test('only a link to the Heads Up app counts as sent by Heads Up', () => {
    const description = [
      'h2. Elevated Risks',
      '* [R-0007|https://script.example.com/exec?risk=R-0007]',
      '* Vendor tracker shows [V-1|https://tracker.example.com/view?risk=V-1] is late',
    ].join('\n');
    const read = readTicket({ key: 'X-2', fields: { description } }, OPTIONS);
    assert.deepEqual(read.sent_by_heads_up, ['R-0007']);
    assert.deepEqual(read.items, [
      'Vendor tracker shows [V-1|https://tracker.example.com/view?risk=V-1] is late',
    ]);
    assert.ok(RULES.includes('`APP_URL?risk=`'));
  });

  test('a Heads Up link is matched by origin and path, never by a pattern built from the app URL', () => {
    const riskId = (text: string, appUrl = APP_URL) => sentLink(text, appUrl)?.riskId;
    assert.equal(riskId(`${APP_URL}?risk=R-1`), 'R-1');
    assert.equal(riskId(`${APP_URL}/?risk=R-12&x=1`, `${APP_URL}/`), 'R-12');
    assert.equal(riskId(`[R-7|${APP_URL}?risk=R-7] raised`), 'R-7');
    assert.equal(riskId(`${APP_URL}?risk=`), null);
    assert.equal(riskId(`${APP_URL}?risk=soon`), null);
    assert.equal(sentLink(`${APP_URL}?other=1`, APP_URL), null);
    assert.equal(sentLink('no link here', APP_URL), null);
    for (const other of [
      'https://script.example.org/exec?risk=R-1',
      'https://script.example.com/exec2?risk=R-1',
      'https://script.example.com/other/exec?risk=R-1',
      'http://script.example.com/exec?risk=R-1',
      'https://scriptXexample.com/exec?risk=R-1',
    ]) {
      assert.equal(sentLink(other, APP_URL), null, other);
    }
    assert.equal(sentLink(`${APP_URL}?risk=R-1`, 'not a url'), null);
  });

  test('a description that is not text is unreadable, not a ticket with no section', () => {
    const adf = { type: 'doc', version: 1, content: [] };
    const read = readTicket({ key: 'X-3', fields: { description: adf } }, OPTIONS);
    assert.equal(read.unreadable, true);
    assert.equal(read.has_section, false);
    assert.equal(
      readTicket({ key: 'X-4', fields: { description: null } }, OPTIONS).unreadable,
      false
    );
    assert.equal(ticket('TPMO-9001').unreadable, false);
  });

  test('the Markdown section ends at the next heading', () => {
    assert.deepEqual(ticket('TPMO-9006').items, ['Data residency review may block the EU launch']);
  });
});

describe('links and output', () => {
  test('the ticket link comes from self, then JIRA_BASE_URL, then none', () => {
    const issue = { key: 'TPMO-1', self: 'https://jira.example.com/rest/api/2/issue/1' };
    assert.equal(ticketLink(issue, undefined), 'https://jira.example.com/browse/TPMO-1');
    assert.equal(
      ticketLink({ key: 'TPMO-1' }, 'https://jira.example.com/'),
      'https://jira.example.com/browse/TPMO-1'
    );
    assert.equal(ticketLink({ key: 'TPMO-1' }, undefined), null);
    assert.ok(RULES.includes('`JIRA_BASE_URL`') && RULES.includes('Never ask for a URL'));
  });

  test('prints valid JSON with the item count', () => {
    const result = spawnSync(process.execPath, [SCRIPT, '--app-url', APP_URL, '--issues', ISSUES], {
      encoding: 'utf8',
      env: { ...process.env, JIRA_BASE_URL: '' },
    });
    assert.equal(result.status, 0, result.stderr);
    const parsed: unknown = JSON.parse(result.stdout);
    assert.ok(typeof parsed === 'object' && parsed !== null && 'summary' in parsed);
    assert.deepEqual(parsed.summary, {
      total_items: 5,
      tickets_with_items: ['TPMO-9002', 'TPMO-9004', 'TPMO-9006'],
      unreadable: [],
    });
  });

  test('bad input exits 2', () => {
    const run = (...args: string[]) =>
      spawnSync(process.execPath, [SCRIPT, '--app-url', APP_URL, ...args]).status;
    assert.equal(run(), 2);
    assert.equal(run('--issues', join(HERE, 'fixtures', 'ledgers.json')), 2);
    assert.equal(run('--issues', join(HERE, 'fixtures', 'missing.json')), 2);
    const noUrl = spawnSync(process.execPath, [SCRIPT, '--issues', ISSUES], { encoding: 'utf8' });
    assert.equal(noUrl.status, 2);
    assert.match(noUrl.stderr, /--app-url/);
  });
});
