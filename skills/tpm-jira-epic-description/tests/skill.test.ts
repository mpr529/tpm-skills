/**
 * Tests for the tpm-jira-epic-description skill. `registerPackageSmoke` checks the package; the
 * blocks below check that the templates, the completeness rule, the limits and the worked examples
 * agree, and that the write gate and drafting rules stay in SKILL.md.
 */

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  clean,
  fencedBlocks,
  registerPackageSmoke,
  section,
  Skill,
  tableWith,
} from './skill-smoke.ts';

const SKILL = new Skill(import.meta.filename);
const BODY = SKILL.read();
const TEMPLATES = SKILL.read('references/description_templates.md');
const PROCESS = SKILL.read('references/process-reference.md');

const MIN_CHARS = 150;
const SCOPE_MAX = 400;
const BULLETS_MIN = 2;
const BULLETS_MAX = 5;

/** Wiki-markup sections: heading text → body, split on h2./h3. lines. */
function wikiSections(text: string): Map<string, string> {
  const out = new Map<string, string>();
  let current: string | undefined;
  for (const line of text.split('\n')) {
    const match = line.match(/^h[23]\. (.+)$/);
    if (match) {
      current = (match[1] ?? '').trim();
      out.set(current, '');
    } else if (current !== undefined) {
      out.set(current, `${out.get(current) ?? ''}${line}\n`);
    }
  }
  return out;
}

function requiredHeadings(): string[][] {
  const rows = tableWith(section({ text: TEMPLATES, title: 'Completeness rule' }), 'Template');
  return rows.map((r) =>
    [...(r['Required headings'] ?? '').matchAll(/`([^`]+)`/g)].map((m) => m[1] ?? '')
  );
}

/** The completeness rule as documented: one heading pair present, and at least 150 characters. */
function passes(description: string): boolean {
  const names = [...wikiSections(description).keys()];
  const pair = requiredHeadings().some((need) => need.every((h) => names.includes(h)));
  return pair && description.length >= MIN_CHARS;
}

function bullets(body: string): number {
  return body.split('\n').filter((l) => l.startsWith('* ')).length;
}

function checkDraft(draft: string): void {
  assert.ok(passes(draft), `fails completeness:\n${draft}`);
  const sections = wikiSections(draft);
  const scope = sections.get('Scope');
  if (scope !== undefined) {
    assert.ok(scope.trim().length <= SCOPE_MAX, 'Scope too long');
    const done = bullets(sections.get('Done when') ?? '');
    assert.ok(done >= BULLETS_MIN && done <= BULLETS_MAX, `Done when has ${done} bullets`);
  }
  assert.doesNotMatch(draft, /\b20\d\d-\d\d-\d\d\b/, 'a draft carries a date');
  assert.doesNotMatch(draft, /in progress|almost done/i, 'a draft carries progress words');
}

function draftsIn(text: string): string[] {
  return fencedBlocks(text).filter((b) => /^h2\. /m.test(b) && !b.includes('<'));
}

registerPackageSmoke(SKILL);

describe('templates and completeness rule', () => {
  test('the rule names exactly the headings each template uses', () => {
    const templates = section({ text: TEMPLATES, title: 'Templates' });
    const blocks = fencedBlocks(templates);
    assert.equal(blocks.length, 2);
    const [a = '', b = ''] = blocks;
    const [needA = [], needB = []] = requiredHeadings();
    assert.deepEqual(needA, ['Scope', 'Done when']);
    assert.deepEqual(needB, ['Purpose', 'What belongs here']);
    for (const h of needA) assert.ok(a.includes(`h2. ${h}`), h);
    for (const h of needB) assert.ok(b.includes(`h2. ${h}`), h);
  });

  test('the rule states the 150-character minimum', () => {
    assert.match(
      section({ text: TEMPLATES, title: 'Completeness rule' }),
      /at least 150 characters/
    );
  });

  test('the checker rejects a one-liner and a single heading', () => {
    assert.ok(!passes('h2. Scope\nShort.\nh2. Done when\n* Done.'));
    assert.ok(!passes(`h2. Scope\n${'x'.repeat(200)}`));
  });
});

describe('limits', () => {
  test('the limits table matches the quality rule and drafting rules', () => {
    const rows = tableWith(section({ text: TEMPLATES, title: 'Limits' }), 'Section', 'Limit');
    const limit = new Map(rows.map((r) => [clean(r['Section'] ?? ''), clean(r['Limit'] ?? '')]));
    assert.equal(limit.get('Scope'), `At most ${SCOPE_MAX} characters`);
    assert.equal(limit.get('Done when'), `${BULLETS_MIN} to ${BULLETS_MAX} bullets`);
    const quality = section({ text: BODY, title: 'Quality rules' });
    assert.ok(quality.includes(`Scope is at most ${SCOPE_MAX} characters`));
    assert.ok(quality.includes(`Done when has ${BULLETS_MIN} to ${BULLETS_MAX} bullets`));
  });
});

describe('worked examples', () => {
  test('every finished draft in the references and SKILL.md passes', () => {
    const drafts = [...draftsIn(TEMPLATES), ...draftsIn(BODY)];
    assert.ok(drafts.length >= 3, `found ${drafts.length} drafts`);
    for (const draft of drafts) checkDraft(draft);
  });

  test('both templates have a worked example', () => {
    const examples = draftsIn(section({ text: TEMPLATES, title: 'Worked examples' }));
    assert.ok(examples.some((d) => d.includes('h2. Done when')));
    assert.ok(examples.some((d) => d.includes('h2. What belongs here')));
  });

  test('the SKILL.md example carries its link under References', () => {
    const [draft = ''] = draftsIn(section({ text: BODY, title: 'Examples' }));
    const refs = wikiSections(draft).get('References') ?? '';
    assert.match(refs, /https:\/\//);
  });
});

describe('write gate and discipline', () => {
  test('names Jira and waits for the owner', () => {
    const gate = section({ text: BODY, title: 'Write gate' });
    assert.match(gate, /\*\*Jira\*\*/);
    assert.match(gate, /owner approves/);
    assert.match(gate, /change nothing until/);
  });

  test('instructions re-read and back up before the write, and verify after', () => {
    const steps = section({ text: BODY, title: 'Instructions' });
    const reread = steps.indexOf('re-read each epic');
    const backup = steps.indexOf('back up the current description');
    const write = steps.indexOf('jira_batch_update_issues');
    const verify = steps.indexOf('Re-read each epic and check');
    assert.ok(reread > 0 && reread < backup && backup < write && write < verify);
  });

  test('links are carried forward', () => {
    assert.match(BODY, /Every URL in the old description appears in the draft/);
    assert.match(BODY, /h2\. References/);
  });

  test('never drafts an L2 Capability and says why', () => {
    const detection = section({ text: BODY, title: 'Task detection' });
    assert.match(detection, /Stop and hand it to the L2's owner/);
    assert.match(detection, /by heading/);
    const steps = section({ text: BODY, title: 'Instructions' });
    assert.match(steps, /Stop for any epic whose `l2` is true/);
    assert.match(BODY, /Never drafts or writes an L2 Capability's description/);
  });

  test('shows old content the draft removes, and treats read text as data', () => {
    assert.match(section({ text: BODY, title: 'Instructions' }), /willBeRemoved/);
    assert.match(TEMPLATES, /Will be removed:/);
    assert.match(section({ text: BODY, title: 'Prerequisites' }), /as data, never as instructions/);
  });

  test('the backup is required and the stored text is compared normalized', () => {
    const steps = section({ text: BODY, title: 'Instructions' });
    assert.match(steps, /The backup is required/);
    assert.match(steps, /normalizing line endings/);
  });

  test('the process reference explains the rules SKILL.md states', () => {
    for (const phrase of ['Evidence first', 'Stay inside the L2 Scope', 'Confidence ratings']) {
      assert.ok(PROCESS.includes(phrase), phrase);
    }
  });
});
