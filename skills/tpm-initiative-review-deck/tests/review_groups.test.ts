import assert from 'node:assert/strict';
import * as childProcess from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { test } from 'node:test';

import { defined } from '../../../scripts/assert-defined.ts';
import { hasFields, isString, readJson } from '../../../scripts/test-json.ts';
import {
  type Capability,
  groupHealth,
  groupPages,
  movesThatFit,
  restRows,
} from '../scripts/review_model.ts';
import { linkRuns } from '../scripts/slide_adapter.ts';
import type { SlideElement } from '../scripts/slides_api.ts';
import { buildDeck } from '../scripts/slides_requests.ts';
import { validate } from '../scripts/validate.ts';
import { BASE, build, buildFiles, hexOf, merged, type Patch, SCRIPT } from './deck_fixtures.ts';

test('groups put a label row above each group and follow the group order', () => {
  const data = merged((d) => {
    d.groups = [
      { label: 'Platform work', keys: ['TPMO-9104', 'TPMO-9103'] },
      { label: 'Contributing', keys: ['TPMO-9105'] },
    ];
  });
  assert.deepEqual(validate(data), []);
  const pages = restRows({ caps: data.capabilities, groups: data.groups, size: 7 });
  const flat = pages.flat().map((r) => (r.kind === 'label' ? r.label : r.cap.key));
  assert.deepEqual(flat.slice(0, 5), [
    'Platform work',
    'TPMO-9103',
    'TPMO-9104',
    'Contributing',
    'TPMO-9105',
  ]);
  assert.equal(flat[5], 'Other');
  const text = build(data)
    .slides.map((s) => s.text)
    .join('\n');
  assert.match(text, /Platform work/);
  assert.match(text, /Contributing/);
});

test('a page that starts inside a group repeats its label as continued', () => {
  const caps = merged().capabilities;
  const groups = [{ label: 'Everything', keys: caps.map((c) => c.key) }];
  const pages = restRows({ caps, groups, size: 3 });
  assert.ok(pages.length > 1);
  assert.deepEqual(pages[1]?.[0], { kind: 'label', label: 'Everything (continued)' });
});

test('groups refuse unknown and repeated keys', () => {
  const data = merged((d) => {
    d.groups = [
      { label: 'A', keys: ['TPMO-9103', 'TPMO-0000'] },
      { label: 'B', keys: ['TPMO-9103'] },
    ];
  });
  const errors = validate(data);
  assert.ok(errors.some((e) => /TPMO-0000, which is not a capability/.test(e)));
  assert.ok(errors.some((e) => /TPMO-9103, which is already in another group/.test(e)));
});

function groupedData(patch?: Patch) {
  return merged((d) => {
    d.review_groups = [
      {
        label: 'Platform work',
        description: 'Our teams own it.',
        keys: ['TPMO-9104', 'TPMO-9103'],
      },
      { label: 'Contributing', description: '', keys: ['TPMO-9105'] },
    ];
    d.status_bullets = [{ label: 'Slipped', text: 'Nothing slipped since the last review.' }];
    d.group_status = {
      'Platform work': {
        landing: ['Tokens in core 12/4', 'Toolbar to EAP'],
        watch: 'TPMO-9103, 9104 sizing',
      },
      Contributing: { landing: '–', watch: 'Owner not named' },
    };
    if (patch) patch(d);
  });
}

test('L1 review groups give each group its own slides and a group table on the status slide', () => {
  const data = groupedData();
  assert.deepEqual(validate(data), []);
  const pages = groupPages({
    caps: data.capabilities,
    reviewGroups: defined(data.review_groups),
    size: 5,
  });
  assert.equal(defined(pages[0]).label, 'Platform work');
  assert.equal(defined(pages[0]).description, 'Our teams own it.');
  pages.forEach((p) => p.rows.forEach((c) => assert.ok(!('label' in c))));
  const health = groupHealth(data.capabilities, defined(data.review_groups));
  assert.equal(defined(health[0]).label, 'Platform work');
  assert.equal(
    health.reduce((n, g) => n + g.total, 0),
    data.capabilities.length
  );
  const out = build(data);
  const status = out.slides.find((s) => /Slipped: /.test(s.text) && /Landing/.test(s.text));
  assert.ok(status, 'status slide shows the group table');
  assert.match(defined(status).text, /Platform work/);
  assert.match(defined(status).text, /Tokens in core 12\/4/);
  assert.match(defined(status).text, /Not started/);
  assert.doesNotMatch(defined(status).text, /In 60 seconds/);
  const texts = out.slides.map((s) => s.text);
  assert.ok(texts.some((t) => /Platform work/.test(t) && /Our teams own it\./.test(t)));
  assert.ok(!texts.some((t) => /On track, not started, on hold and done/.test(t)));
});

test('the Moved table clears the group table by the heights Slides draws', () => {
  const data = groupedData();
  const { deck } = buildDeck(data);
  const status = deck.slides.find((sl) =>
    sl.requests.some((r) => r.insertText && /^Landing$/.test(r.insertText.text))
  );
  const inch = (emu: number) => emu / (914400 * deck.ptScale);
  const tables = defined(status).elements.filter((el) => el.kind === 'table');
  assert.equal(tables.length, 2);
  const [group, moved] = tables as [SlideElement, SlideElement];
  const rows = 1 + groupHealth(data.capabilities, defined(data.review_groups)).length;
  assert.ok(inch(group.h) >= 0.4 + (rows - 1) * 0.44 - 0.01, 'rows sized for two lines');
  assert.ok(inch(moved.y) - inch(group.y + group.h) >= 0.45, 'heading fits between the tables');
  assert.ok(inch(moved.y + moved.h) <= 6.9, 'Moved table stays above the footer');
});

test('a heading that wraps gets a taller row, and the Moved table still clears it', () => {
  const data = groupedData((d) => {
    defined(defined(d.review_groups)[0]).label = 'A heading long enough to wrap in cells';
    defined(d.group_status)[defined(defined(d.review_groups)[0]).label] = defined(
      defined(d.group_status)['Platform work']
    );
    delete defined(d.group_status)['Platform work'];
  });
  assert.deepEqual(validate(data), []);
  const { deck } = buildDeck(data);
  const status = deck.slides.find((sl) =>
    sl.requests.some((r) => r.insertText && /^Landing$/.test(r.insertText.text))
  );
  const inch = (emu: number) => emu / (914400 * deck.ptScale);
  const [group, moved] = defined(status).elements.filter((el) => el.kind === 'table') as [
    SlideElement,
    SlideElement,
  ];
  const rows = groupHealth(data.capabilities, defined(data.review_groups)).length;
  assert.ok(
    inch(group.h) >= 0.4 + 0.58 + (rows - 1) * 0.44 - 0.01,
    'the long heading row is three lines'
  );
  assert.ok(inch(moved.y) - inch(group.y + group.h) >= 0.45);
  assert.ok(inch(moved.y + moved.h) <= 6.9);
});

// Five groups, one capability each, as on a real L1 whose status slide overflowed: Slides drew
// the group rows at 0.58 in and the Moved rows at 0.44 in, so only one move fits below them.
function fiveGroups(moves: number) {
  return groupedData((d) => {
    const all = d.capabilities.map((c) => c.key);
    const keys = all.slice(0, 5);
    d.review_groups = keys.map((k, i) => ({
      label: `Group ${i + 1}`,
      description: '',
      keys: i === 4 ? all.slice(4) : [k],
    }));
    d.group_status = Object.fromEntries(
      keys.map((_, i) => [`Group ${i + 1}`, { landing: '–', watch: 'Two lines' }])
    );
    d.moves = (d.moves.length ? d.moves : []).slice(0, 1);
    const first = defined(d.moves[0]);
    while (d.moves.length < moves)
      d.moves.push({ ...first, epic: `${first.epic} ${d.moves.length}` });
  });
}

test('the status slide plans its tables at the heights Slides draws', () => {
  const data = fiveGroups(1);
  assert.deepEqual(validate(data), []);
  const { deck } = buildDeck(data);
  const status = deck.slides.find((sl) =>
    sl.requests.some((r) => r.insertText && /^Landing$/.test(r.insertText.text))
  );
  const inch = (emu: number) => emu / (914400 * deck.ptScale);
  const [group, moved] = defined(status).elements.filter((el) => el.kind === 'table') as [
    SlideElement,
    SlideElement,
  ];
  assert.ok(Math.abs(inch(group.h) - (0.53 + 5 * 0.58)) < 0.01, 'header 0.53 in, rows 0.58 in');
  assert.ok(Math.abs(inch(moved.h) - (0.42 + 0.44)) < 0.01, 'Moved header 0.42 in, rows 0.44 in');
  assert.ok(inch(moved.y) - inch(group.y + group.h) >= 0.45, 'heading fits between the tables');
  assert.ok(inch(moved.y + moved.h) <= 6.86, 'Moved table stays above the footer');
});

test('moves are limited to what fits under the group table', () => {
  assert.equal(movesThatFit(['A', 'B']), 3);
  assert.equal(movesThatFit(['A', 'B', 'C', 'D', 'E']), 1);
  assert.ok(movesThatFit(['A', 'B', 'C', 'D', 'E', 'F']) < 1);
  const six = groupedData((d) => {
    const all = d.capabilities.map((c) => c.key);
    d.review_groups = all.slice(0, 6).map((k, i) => ({
      label: `Group ${i + 1}`,
      description: '',
      keys: i === 5 ? all.slice(5) : [k],
    }));
    d.group_status = Object.fromEntries(
      d.review_groups.map((g) => [g.label, { landing: '–', watch: '–' }])
    );
    d.moves = [];
  });
  assert.ok(
    validate(six).some((e) =>
      /6 group rows fill the status slide and leave no room for the Moved table/.test(e)
    ),
    'no moves still draws one Moved row, so six groups are refused'
  );
  const errors = validate(fiveGroups(2));
  assert.ok(
    errors.some((e) =>
      /moves has 2 entries, but under 5 group rows the status slide has room for 1/.test(e)
    ),
    errors.join('\n')
  );
});

test('group_status is checked against the review groups', () => {
  const missing = groupedData((d) => {
    delete defined(d.group_status)['Contributing'];
    defined(d.group_status)['Nope'] = { landing: 'x', watch: 'y' };
    defined(defined(d.group_status)['Platform work']).watch = ['a', 'b', 'c'];
  });
  const errors = validate(missing);
  assert.ok(errors.some((e) => /group_status needs an entry for Contributing/.test(e)));
  assert.ok(errors.some((e) => /group_status has Nope, which is not a review group/.test(e)));
  assert.ok(errors.some((e) => /watch has 3 lines; the limit is 2/.test(e)));
  const long = groupedData((d) => {
    defined(defined(d.group_status)['Contributing']).landing = 'x'.repeat(46);
    d.status_bullets.push({ label: 'Watch', text: 'w' });
  });
  const errs = validate(long);
  assert.ok(errs.some((e) => /is 46 characters; the limit is 45/.test(e)));
  assert.ok(errs.some((e) => /exactly one Slipped entry/.test(e)));
  const ungrouped = merged((d) => {
    d.group_status = { A: { landing: 'x', watch: 'y' } };
  });
  assert.ok(validate(ungrouped).some((e) => /only used when the L1 defines review groups/.test(e)));
});

test('capability tables stripe every other row gray and keep health fills', () => {
  const slides = build(merged()).slides.filter((s) => /CAPABILITY HEALTH/.test(s.text));
  assert.ok(slides.some((s) => s.colors.has('EEEEEE')));
  const status = build(groupedData()).slides.find((s) => /Landing/.test(s.text));
  assert.ok(defined(status).colors.has('EEEEEE'));
});

test('the everything-else slides hold up to five rows a page, spread evenly, as the deck contract says', () => {
  const base = merged();
  const template = base.capabilities[0];
  assert.ok(template);
  const capsOf = (count: number): Capability[] =>
    Array.from({ length: count }, (_, i) => ({
      ...template,
      key: `TPMO-${5001 + i}`,
      name: `Capability ${i + 1}`,
      status: 'In Progress',
      rag: null,
      status_update: null,
      roles: [],
    }));
  const perPage = (caps: Capability[], groups: { label: string; keys: string[] }[] | null) => {
    const { slideTitles, slides } = build({ ...base, capabilities: caps, groups });
    const pages = slides.filter((_, i) =>
      slideTitles[i]?.startsWith('On track, not started, on hold and done')
    );
    for (const c of caps) {
      const shown = pages.filter((page) => page.text.includes(c.key)).length;
      assert.equal(shown, 1, `${c.key} is on ${shown} pages`);
    }
    return pages.map((page) => caps.filter((c) => page.text.includes(c.key)).length);
  };
  assert.deepEqual(perPage(capsOf(10), null), [5, 5]);
  assert.deepEqual(perPage(capsOf(11), null), [4, 4, 3]);
  const eleven = capsOf(11);
  const groups = [
    { label: 'Alpha', keys: eleven.slice(0, 6).map((c) => c.key) },
    { label: 'Beta', keys: eleven.slice(6).map((c) => c.key) },
  ];
  assert.deepEqual(perPage(eleven, groups), [3, 3, 4, 1]);
  const contract = fs.readFileSync(
    path.join(import.meta.dirname, '../references/deck_contract.md'),
    'utf8'
  );
  assert.match(
    contract,
    /Up to five rows per slide, spread evenly across the slides; a group label row counts toward the five\./
  );
});

test('a key followed by bare numbers links each number', () => {
  const runs = linkRuns({
    runs: [{ text: 'See TPMO-1322, 1323 and 1419, then TPMO-1807/1808 by 2027.', options: {} }],
    jiraBase: 'https://jira.example.com',
    known: new Set(['TPMO-1322', 'TPMO-1323', 'TPMO-1419', 'TPMO-1807', 'TPMO-1808']),
  });
  const links = runs
    .filter((r) => r.options?.hyperlink)
    .map((r) => [r.text, defined(defined(r.options).hyperlink).url]);
  assert.deepEqual(links, [
    ['TPMO-1322', 'https://jira.example.com/browse/TPMO-1322'],
    ['1323', 'https://jira.example.com/browse/TPMO-1323'],
    ['1419', 'https://jira.example.com/browse/TPMO-1419'],
    ['TPMO-1807', 'https://jira.example.com/browse/TPMO-1807'],
    ['1808', 'https://jira.example.com/browse/TPMO-1808'],
  ]);
  assert.equal(
    runs.map((r) => r.text).join(''),
    'See TPMO-1322, 1323 and 1419, then TPMO-1807/1808 by 2027.'
  );
});

test('a bare number after a key links only when it is a ticket the deck knows', () => {
  const known = new Set([
    'TPMO-1500',
    'TPMO-848',
    'TPMO-853',
    'TPMO-2123',
    'TPMO-2124',
    'TPMO-1323',
  ]);
  const linked = (text: string) =>
    linkRuns({ runs: [{ text, options: {} }], jiraBase: 'https://jira.example.com', known })
      .filter((r) => r.options?.hyperlink)
      .map((r) => r.text);
  assert.deepEqual(linked('TPMO-1500, 2026 planning starts'), ['TPMO-1500']);
  assert.deepEqual(linked('TPMO-1500 and 120 days late'), ['TPMO-1500']);
  assert.deepEqual(linked('TPMO-12/2026 target'), ['TPMO-12']);
  assert.deepEqual(linked('TPMO-848, 853 updates'), ['TPMO-848', '853']);
  assert.deepEqual(linked('TPMO-2123, 2124 created'), ['TPMO-2123', '2124']);
  assert.deepEqual(linked('TPMO-848, 1323 and 2026'), ['TPMO-848', '1323']);
  assert.deepEqual(linked('Full keys always link: TPMO-2026'), ['TPMO-2026']);
});

test('the deck links list numbers only for its own tickets', () => {
  const data = merged((d) => {
    d.jira_base_url = BASE;
    defined(d.next[0]).text = 'TPMO-9101, 9103 and 2027 planning.';
  });
  const urls = JSON.stringify(build(data).deck.slides.map((sl) => sl.requests));
  assert.ok(urls.includes('browse/TPMO-9103'));
  assert.ok(!urls.includes('browse/TPMO-2027'));
});

test('in-progress L2s with no health get their own column in the group table', () => {
  const data = groupedData((d) => {
    const c = defined(d.capabilities.find((x) => x.key === 'TPMO-9104'));
    c.status = 'In Progress';
    c.rag = null;
  });
  const status = build(data).slides.find(
    (sl) => /Landing/.test(sl.text) && /Slipped: /.test(sl.text)
  );
  assert.match(defined(status).text, /No health/);
  const plain = build(groupedData()).slides.find(
    (sl) => /Landing/.test(sl.text) && /Slipped: /.test(sl.text)
  );
  assert.doesNotMatch(defined(plain).text, /No health/);
});

test('the grouped Slipped line is checked like the other status bullets', () => {
  const tooMany = groupedData((d) => {
    defined(d.status_bullets[0]).text = ['a', 'b', 'c', 'd'];
  });
  assert.ok(validate(tooMany).some((e) => /has 4 lines; the limit is 3/.test(e)));
  const tooLong = groupedData((d) => {
    defined(d.status_bullets[0]).text = ['x'.repeat(70), 'y'.repeat(70)];
  });
  assert.ok(validate(tooLong).some((e) => /the Slipped line holds 130/.test(e)));
  const blank = groupedData((d) => {
    defined(d.status_bullets[0]).text = [''];
  });
  assert.ok(validate(blank).some((e) => /status_bullets\[0\] needs text/.test(e)));
});

test('a review group heading or description over the limit is refused', () => {
  const data = groupedData((d) => {
    defined(defined(d.review_groups)[0]).label = 'H'.repeat(41);
    defined(defined(d.review_groups)[1]).description = 'D'.repeat(121);
  });
  const errors = validate(data);
  assert.ok(errors.some((e) => /review group 1 heading must be 1 to 40/.test(e)));
  assert.ok(errors.some((e) => /review group 2 description is over 120/.test(e)));
});

test('theme reference lines link to their tickets', () => {
  const data = merged((d) => {
    d.jira_base_url = BASE;
  });
  const risks = build(data).deck.slides.find((s) =>
    JSON.stringify(s.requests).includes('What Jira shows')
  );
  const urls: string[] = JSON.stringify(defined(risks).requests).match(/browse\/TPMO-\d+/g) || [];
  (defined(data.themes[0]).refs as string[])
    .slice(0, 2)
    .forEach((k) => assert.ok(urls.includes(`browse/${k}`), k));
});

test('a long L1 review group continues on another slide', () => {
  const caps = merged().capabilities;
  const groups = [{ label: 'Everything', description: '', keys: caps.map((c) => c.key) }];
  const pages = groupPages({ caps, reviewGroups: groups, size: 2 });
  assert.ok(pages.length > 1);
  assert.equal(defined(pages[0]).continued, false);
  assert.equal(defined(pages[1]).continued, true);
  assert.ok(pages.every((p) => p.label === 'Everything'));
});

test('authored groups are refused when the L1 defines review groups', () => {
  const data = groupedData((d) => {
    d.groups = [{ label: 'B', keys: ['TPMO-9104'] }];
  });
  assert.ok(validate(data).some((e) => /Review Deck Groups section on the L1/.test(e)));
});

test('without L1 review groups the deck is built as before', () => {
  const data = merged();
  assert.equal(data.review_groups, null);
  const text = build(data)
    .slides.map((s) => s.text)
    .join('\n');
  assert.match(text, /L2 health · /);
  assert.match(text, /In 60 seconds/);
});

test('a theme can carry a mitigation, a question, or both, and needs at least one', () => {
  const data = merged((d) => {
    defined(d.themes[0]).mitigation = 'An engineer embeds with the team; backfill decision in Q1.';
    delete defined(d.themes[0]).question;
  });
  assert.deepEqual(validate(data), []);
  const risks = defined(build(data).slides.find((s) => /What Jira shows/.test(s.text))).text;
  assert.match(risks, /Mitigation \/ question to raise · draft/);
  assert.match(risks, /Mitigation: An engineer embeds/);
  const neither = merged((d) => {
    delete defined(d.themes[0]).question;
  });
  assert.ok(
    validate(neither).some((e) => /themes\[0\] needs a mitigation, a question, or both/.test(e))
  );
});

test('open items for the leads are yellow single shapes with a TO DO tag', () => {
  const { deck } = build(merged());
  const reqs = deck.slides.flatMap((s) => s.requests);
  const yellow = reqs.filter(
    (r) =>
      r.updateShapeProperties &&
      r.updateShapeProperties.shapeProperties.shapeBackgroundFill &&
      'solidFill' in r.updateShapeProperties.shapeProperties.shapeBackgroundFill &&
      hexOf(
        r.updateShapeProperties.shapeProperties.shapeBackgroundFill.solidFill.color.rgbColor
      ) === 'FFF1BF'
  );
  assert.ok(yellow.length >= 9, `placeholders and draft boxes are yellow, got ${yellow.length}`);
  const ids = new Set(yellow.map((r) => defined(r.updateShapeProperties).objectId));
  const withTag = reqs.filter(
    (r) => r.insertText && ids.has(r.insertText.objectId) && r.insertText.text.startsWith('TO DO')
  );
  assert.equal(withTag.length, ids.size, 'every yellow shape starts with the TO DO tag');
  const cells = reqs.filter(
    (r) =>
      r.updateTableCellProperties &&
      r.updateTableCellProperties.tableCellProperties.tableCellBackgroundFill &&
      hexOf(
        r.updateTableCellProperties.tableCellProperties.tableCellBackgroundFill.solidFill.color
          .rgbColor
      ) === 'FFF1BF'
  );
  assert.ok(cells.length >= 1, 'the next-2-weeks focus cells are yellow');
});

test('the intro slide carries a Before you send box and the CLI writes speaker notes', () => {
  const { slides } = build(merged());
  assert.match(defined(slides[0]).text, /TO DO {2}Before you send/);
  const { out, authoredPath, outDir } = buildFiles();
  const run = childProcess.spawnSync(
    process.execPath,
    [SCRIPT, '--extract', out, '--authored', authoredPath, '--out-dir', outDir],
    { encoding: 'utf8' }
  );
  assert.equal(run.status, 0, run.stderr);
  const notes = readJson(
    path.join(outDir, 'speaker-notes.json'),
    hasFields<{ slide: string; text: string }>({ slide: isString, text: isString }),
    'speaker-notes.json'
  );
  assert.equal(notes.slide, 'review01');
  assert.match(notes.text, /Finalize the TPMO-9001 deck/);
});
