import assert from 'node:assert/strict';
import { test } from 'node:test';

import { buildDeck } from '../scripts/build_new.ts';
import { buildUpdate } from '../scripts/build_update.ts';
import type { Capability, Review } from '../scripts/review_schema.ts';
import { UPDATE_SECTIONS } from '../scripts/snapshot.ts';
import { at, errorsFor, example, must } from './build_fixtures.ts';
import {
  apply,
  built,
  cell,
  changeOf,
  findElement,
  findShape,
  findTable,
  type ModelPage,
  shape,
  snapshotOf,
  update,
} from './deck_model.ts';

test('an update against the deck it just built changes nothing', () => {
  const model = built(example());
  const plan = buildUpdate({ input: example(), snapshot: snapshotOf(model) });
  assert.deepEqual(plan.changes, []);
  assert.deepEqual(plan.batches, []);
  assert.equal(plan.requiredRevisionId, 'rev-1');
  assert.equal(plan.presentationId, 'deck-1');
  assert.deepEqual(
    plan.slides.map((s) => s.objectId),
    buildDeck(example()).slides.map((s) => s.objectId)
  );
});

test('an update rewrites only what differs, adds and removes rows, and lands idempotent', () => {
  const model = built(example());
  const data = example();
  at(data.milestones, 1).evidence = 'Internal ESG team filed its first supplier batch.';
  data.product_reviews.push({
    ...at(data.product_reviews, 0),
    l2: 'ISSB disclosures',
    date: '2026-10-30',
  });
  data.demo_candidates = [];
  data.jira_as_of = '2026-11-04';
  at(at(data.initiatives, 0).capabilities, 1).status = 'EAP Feb 2027';
  const plan = update({ model, data });
  const refs = plan.changes.map((c) => c.ref);
  assert.ok(refs.includes('s03_tb:2:4'));
  assert.ok(refs.includes('s10_tb:2:0'));
  assert.ok(refs.includes('dm_tb:1:0'));
  assert.ok(refs.includes('s03_pg:notes') && refs.includes('s12_su'));
  assert.ok(refs.includes('l1_01_pg:notes'));
  assert.ok(refs.includes('l1_01_sc'));
  assert.ok(!refs.some((r) => r.startsWith('s04_tb') || r.startsWith('bd_tb')));
  const ms = changeOf(plan, 's03_tb:2:4');
  assert.equal(ms.where, 'Shipped since last review, row 2, Remarks + Data/Metrics + Feedback');
  assert.doesNotMatch(must(ms.before, 'before'), /pending/);
  assert.match(ms.after, /first supplier batch/);
  const structure = at(plan.batches, 0).requests;
  assert.deepEqual(
    structure.map((r) => Object.keys(r)[0]),
    ['insertTableRows']
  );
  assert.equal(cell({ model, tableId: 'dm_tb', row: 1, col: 0 }), 'No demo candidates this review');
  assert.match(findShape(model, 's03_pg_sn').text, /^Reference\nDates from Jira, Nov 4, 2026\./);
  assert.match(findShape(model, 'l1_01_sc').text, /EAP Feb 2027/);
  assert.deepEqual(buildUpdate({ input: data, snapshot: snapshotOf(model) }).changes, []);

  data.product_reviews.pop();
  const shrink = update({ model, data });
  assert.deepEqual(at(shrink.batches, 0).requests, [
    { deleteTableRow: { tableObjectId: 's10_tb', cellLocation: { rowIndex: 2, columnIndex: 0 } } },
  ]);
  assert.equal(at(shrink.changes, 0).where, 'Product reviews, row 2 removed');
  assert.equal(findTable(model, 's10_tb').rows.length, 2);
});

test('an update keeps each typed allocation percent beside its L2 when the list grows', () => {
  const model = built(example());
  findShape(model, 'l1_01_ac').text = '60%\n40%';
  assert.deepEqual(buildUpdate({ input: example(), snapshot: snapshotOf(model) }).changes, []);

  const data = example();
  at(data.initiatives, 0).capabilities.unshift({
    key: 'TPMO-1198',
    name: 'Taxonomy mapping',
    status: 'Planned',
    health: 'on_track',
  });
  const plan = update({ model, data, options: { only: ['appendix'] } });
  const alloc = changeOf(plan, 'l1_01_ac');
  assert.equal(alloc.before, '60%\n40%', 'the change list shows the column it rewrites');
  assert.equal(alloc.after, '—%\n60%\n40%');
  assert.equal(findShape(model, 'l1_01_ac').text, '—%\n60%\n40%');
  assert.equal(findShape(model, 'l1_01_fc').text.split('\n')[0], 'Taxonomy mapping');
  assert.deepEqual(update({ model, data, options: { only: ['appendix'] } }).changes, []);
});

test('typed allocation percents follow their L2 through a reorder and a swap of the same length', () => {
  const model = built(example());
  findShape(model, 'l1_01_ac').text = '60%\n40%';
  const [first, second] = findShape(model, 'l1_01_fc').text.split('\n');

  const reordered = example();
  at(reordered.initiatives, 0).capabilities.reverse();
  const moved = update({ model, data: reordered, options: { only: ['appendix'] } });
  assert.equal(findShape(model, 'l1_01_fc').text, `${second}\n${first}`);
  assert.equal(findShape(model, 'l1_01_ac').text, '40%\n60%');
  assert.equal(changeOf(moved, 'l1_01_ac').before, '60%\n40%');

  const swapped = example();
  const caps = at(swapped.initiatives, 0).capabilities;
  caps.reverse();
  caps[1] = {
    key: 'TPMO-1198',
    name: 'Taxonomy mapping',
    status: 'Planned',
    health: 'on_track',
  };
  update({ model, data: swapped, options: { only: ['appendix'] } });
  assert.equal(findShape(model, 'l1_01_fc').text, `${second}\nTaxonomy mapping`);
  assert.equal(findShape(model, 'l1_01_ac').text, '40%\n—%');
});

test('typed allocation percents stay aligned when an L1 lists more L2s than the slide holds', () => {
  const data = example();
  const caps: Capability[] = Array.from({ length: 12 }, (_, i) => ({
    key: `TPMO-${2000 + i}`,
    name: `Capability ${i + 1}`,
    status: 'In progress',
    health: 'on_track',
  }));
  at(data.initiatives, 0).capabilities = caps;
  const model = built(data);
  const typed = Array.from({ length: 10 }, (_, i) => `${i + 1}%`);
  findShape(model, 'l1_01_ac').text = [...typed, ' '].join('\n');
  assert.deepEqual(buildUpdate({ input: data, snapshot: snapshotOf(model) }).changes, []);

  at(data.initiatives, 0).capabilities = caps.slice(1);
  update({ model, data, options: { only: ['appendix'] } });
  const names = findShape(model, 'l1_01_fc').text.split('\n');
  const allocs = findShape(model, 'l1_01_ac').text.split('\n');
  assert.equal(names.length, 11);
  assert.equal(names[0], 'Capability 2');
  assert.deepEqual(allocs, [...typed.slice(1), '—%', '—%']);
  assert.equal(names[9], 'Capability 11');
});

test('an allocation column that no longer has one line per L2 is reset, and --keep leaves it', () => {
  const model = built(example());
  findShape(model, 'l1_01_ac').text = '60%';
  const plan = buildUpdate({ input: example(), snapshot: snapshotOf(model) });
  assert.deepEqual(
    plan.changes.map((c) => [c.ref, c.before, c.after]),
    [['l1_01_ac', '60%', '—%\n—%']]
  );
  const kept = update({ model, data: example(), options: { keep: ['l1_01_ac'] } });
  assert.deepEqual(kept.changes, []);
  assert.equal(findShape(model, 'l1_01_ac').text, '60%');
});

test('an update leaves a deck built from the template without an allocation column as it is', () => {
  const model = built(example());
  for (const page of model) {
    page.elements = page.elements.filter((el) => !/^l1_\d+_(ac|al|h3)$/.test(el.objectId));
  }
  const plan = buildUpdate({ input: example(), snapshot: snapshotOf(model) });
  assert.deepEqual(plan.changes, []);
  assert.ok(!plan.skipped.some((s) => s.ref.endsWith('_ac')));
});

test('hand edits show as changes with the deck text, and --keep leaves them', () => {
  const model = built(example());
  at(findTable(model, 'bd_tb').rows, 1)[3] = 'Report as shipped, with week-1 adoption.';
  findShape(model, 's10_su').text = 'Two reviews since the last session.';
  const plan = buildUpdate({ input: example(), snapshot: snapshotOf(model) });
  assert.deepEqual(
    plan.changes.map((c) => [c.ref, c.before]),
    [
      ['s10_su', 'Two reviews since the last session.'],
      ['bd_tb:1:3', 'Report as shipped, with week-1 adoption.'],
    ]
  );
  const kept = update({
    model,
    data: example(),
    options: { keep: ['bd_tb:1:3', 's10_su', 'bd_tb:9:9'] },
  });
  assert.deepEqual(kept.changes, []);
  assert.deepEqual(
    kept.kept.map((k) => k.ref),
    ['s10_su', 'bd_tb:1:3']
  );
  assert.deepEqual(kept.unusedKeep, ['bd_tb:9:9']);
  assert.equal(
    cell({ model, tableId: 'bd_tb', row: 1, col: 3 }),
    'Report as shipped, with week-1 adoption.'
  );
});

test('--keep leaves a row the review no longer has, and removes the others', () => {
  const model = built(example());
  const reviews = findTable(model, 's10_tb');
  const width = at(reviews.rows, 0).length;
  const handRow = (label: string) => [label, ...Array.from({ length: width - 1 }, () => '')];
  reviews.rows.push(handRow('Row to drop'), handRow('Row the TPM added'));
  const last = reviews.rows.length - 1;

  const plan = buildUpdate({ input: example(), snapshot: snapshotOf(model) });
  assert.deepEqual(
    plan.changes.map((c) => [c.ref, c.before, c.after]),
    [
      [`s10_tb:${last}`, 'Row the TPM added', ''],
      [`s10_tb:${last - 1}`, 'Row to drop', ''],
    ]
  );

  const kept = update({ model, data: example(), options: { keep: [`s10_tb:${last}`] } });
  assert.deepEqual(
    kept.kept.map((k) => [k.ref, k.deck]),
    [[`s10_tb:${last}`, 'Row the TPM added']]
  );
  assert.deepEqual(kept.unusedKeep, []);
  assert.deepEqual(at(kept.batches, 0).requests, [
    {
      deleteTableRow: {
        tableObjectId: 's10_tb',
        cellLocation: { rowIndex: last - 1, columnIndex: 0 },
      },
    },
  ]);
  assert.equal(reviews.rows.length, last);
  assert.equal(at(reviews.rows, last - 1)[0], 'Row the TPM added');
  assert.deepEqual(
    update({ model, data: example(), options: { keep: [`s10_tb:${last - 1}`] } }).changes,
    []
  );
});

test('an update adds the board and key effort slides to a deck built without them', () => {
  const noBoard: Review = example();
  delete noBoard.board;
  delete noBoard.solutions;
  const model = built(noBoard);
  assert.equal(findTable(model, 's02_tb').rows.length, 8);
  const plan = update({ model, data: example() });
  const structure = at(plan.batches, 0).requests;
  assert.deepEqual(structure.slice(0, 2), [
    {
      duplicateObject: {
        objectId: 's10_pg',
        objectIds: {
          s10_pg: 'bd_pg',
          s10_eb: 'bd_eb',
          s10_ti: 'bd_ti',
          s10_su: 'bd_su',
          s10_tb: 'bd_tb',
          s10_ft: 'bd_ft',
        },
      },
    },
    { updateSlidesPosition: { slideObjectIds: ['bd_pg'], insertionIndex: 3 } },
  ]);
  assert.deepEqual(structure[3], {
    updateSlidesPosition: { slideObjectIds: ['sl_pg'], insertionIndex: 4 },
  });
  assert.equal(at(model, 3).objectId, 'bd_pg');
  assert.equal(at(model, 4).objectId, 'sl_pg');
  assert.equal(findShape(model, 'bd_ti').text, 'Board Roadmap Check');
  assert.equal(findShape(model, 'sl_ti').text, 'Key Efforts by Solution');
  assert.equal(cell({ model, tableId: 'bd_tb', row: 0, col: 4 }), 'Action');
  assert.equal(cell({ model, tableId: 'bd_tb', row: 0, col: 1 }), 'Current representation');
  assert.ok(
    findTable(model, 'bd_tb').spans?.['0:2']?.covered,
    'the header spans item and board says'
  );
  assert.equal(cell({ model, tableId: 'bd_tb', row: 2, col: 1 }), 'ISSB disclosures');
  assert.equal(findTable(model, 'bd_tb').borders?.[2], 19050, 'same solution: thin border');
  assert.deepEqual(
    findTable(model, 's02_tb')
      .rows.map((r) => r[1])
      .slice(1, 4),
    ['Shipped since last review', 'Board roadmap and key efforts', "Last review's actions"]
  );
  assert.equal(cell({ model, tableId: 's02_tb', row: 8, col: 3 }), '13–16');
  const fresh = built(example());
  assert.deepEqual(
    model.map((p) => p.objectId),
    fresh.map((p) => p.objectId)
  );
  assert.deepEqual(findTable(model, 'bd_tb').rows, findTable(fresh, 'bd_tb').rows);
  assert.deepEqual(
    plan.skipped.filter((s) => s.ref.endsWith(':notes')).map((s) => s.ref),
    ['bd_pg:notes', 'sl_pg:notes']
  );
  const second = update({ model, data: example() });
  assert.deepEqual(
    second.changes.map((c) => c.ref),
    ['bd_pg:notes', 'sl_pg:notes']
  );
  assert.equal(findShape(model, 'bd_pg_sn').text, findShape(fresh, 'bd_pg_sn').text);
  assert.deepEqual(buildUpdate({ input: example(), snapshot: snapshotOf(model) }).changes, []);
});

test('key topics: an update fills prompts, syncs the title and lines, never rewrites cards', () => {
  const data = example();
  const model = built(data);
  findShape(model, 'kt1_c0').text = 'WHERE WE ARE\n\nRewritten by the TPM.';
  const topic = at(data.key_topics, 0);
  topic.owner = 'Avery Lee and Jordan Park';
  topic.related = 'ISSB filers';
  topic.context = 'A newer draft.';
  data.key_topics.push({
    title: 'Double materiality rework',
    source: 'Written by the TPM',
    ask: 'Fund two engineers in Q1.',
  });
  const plan = update({ model, data });
  const change = (ref: string) => plan.changes.find((c) => c.ref === ref);
  assert.ok(change('kt2_pg:title') && change('kt2_pg:ask'));
  const owner = changeOf(plan, 'kt1_pg:owner');
  assert.deepEqual([owner.before, owner.after], ['Avery Lee', 'Avery Lee and Jordan Park']);
  assert.equal(
    changeOf(plan, 'kt1_pg:related').before,
    'ISSB filers on the regulatory reporting launch'
  );
  assert.equal(
    findShape(model, 'kt1_own').text,
    'Owner: Avery Lee and Jordan Park    Supports: ISSB filers'
  );
  assert.equal(findShape(model, 'kt1_c0').text, 'WHERE WE ARE\n\nRewritten by the TPM.');
  assert.deepEqual(
    plan.skipped.filter((s) => s.ref.startsWith('kt1')).map((s) => s.ref),
    ['kt1_pg:context']
  );
  assert.equal(findShape(model, 'kt2_ti').text, 'Double materiality rework');
  assert.equal(findShape(model, 'kt2_c2').text, 'ASK OF LEADERSHIP\n\nFund two engineers in Q1.');
  assert.equal(
    findShape(model, 'kt2_c1').text,
    'OPTIONS\n\n[Options considered, recommended option first]'
  );
  assert.equal(cell({ model, tableId: 's02_tb', row: 4, col: 1 }), 'Key topics (2)');
  assert.deepEqual(buildUpdate({ input: data, snapshot: snapshotOf(model) }).changes, []);
});

test('a slide the TPM added among the key topics counts as one in the agenda', () => {
  const model = built(example());
  const added: ModelPage = {
    objectId: 'added_pg',
    elements: [shape('added_ti', 'Design and research staffing')],
  };
  model.splice(model.findIndex((p) => p.objectId === 'kt1_pg') + 1, 0, added);
  const plan = update({ model, data: example() });
  assert.equal(cell({ model, tableId: 's02_tb', row: 4, col: 1 }), 'Key topics (2)');
  assert.equal(cell({ model, tableId: 's02_tb', row: 4, col: 3 }), '7–10');
  assert.equal(cell({ model, tableId: 's02_tb', row: 5, col: 3 }), '11');
  assert.ok(plan.slides.some((s) => s.label === 'Slide added in the deck (added_pg)'));
});

test('a deck built before the shorter text gets it from an update', () => {
  const model = built(example(), ['shorter slide text']);
  assert.equal(findShape(model, 's03_ti').text, 'Milestones Achieved since Previous Review');
  const plan = update({ model, data: example(), options: { only: ['text', 'appendix'] } });
  assert.deepEqual(
    plan.batches.map((b) => b.label),
    ['shorter slide text', 'appendix']
  );
  const fresh = built(example());
  for (const id of [
    's03_ti',
    's04_su',
    's10_su',
    'dm_su',
    'bd_ti',
    'sl_su',
    'kt1_ti',
    'l1_01_eb',
  ]) {
    assert.equal(findShape(model, id).text, findShape(fresh, id).text, id);
  }
  assert.deepEqual(buildUpdate({ input: example(), snapshot: snapshotOf(model) }).changes, []);
});

test('an update deletes the gray notes an older deck has and drops the key from L1 eyebrows', () => {
  const model = built(example());
  const page = (id: string) =>
    must(
      model.find((p) => p.objectId === id),
      id
    );
  page('s03_pg').elements.push(shape('s03_nt', 'Dates from Jira, Nov 3, 2026.'));
  page('bd_pg').elements.push(shape('bd_nt', 'Board columns from the Oct BoD update.'));
  page('l1_01_pg').elements.push(shape('l1_01_src', 'Health and dates from Jira.'));
  findShape(model, 'l1_02_eb').text = 'SUSTAINABILITY  |  INITIATIVES  |  TPMO-1002';
  const kept = buildUpdate({
    input: example(),
    snapshot: snapshotOf(model),
    options: { keep: ['bd_nt'] },
  });
  assert.deepEqual(
    kept.kept.map((k) => k.ref),
    ['bd_nt']
  );
  const plan = update({ model, data: example() });
  assert.deepEqual(
    plan.changes.map((c) => [c.ref, c.after]),
    [
      ['s03_nt', ''],
      ['bd_nt', ''],
      ['l1_01_src', ''],
      ['l1_02_eb', 'SUSTAINABILITY  |  INITIATIVES'],
    ]
  );
  for (const id of ['s03_nt', 'bd_nt', 'l1_01_src']) {
    assert.throws(() => findElement(model, id), /no element/);
  }
  assert.deepEqual(buildUpdate({ input: example(), snapshot: snapshotOf(model) }).changes, []);
});

test('an L2 another pillar builds is left off the slides and named in its L1 notes', () => {
  const data = example();
  const l1 = at(data.initiatives, 0);
  l1.excluded = [{ key: 'TPMO-1199', name: 'Managed Links', owner: 'R&P' }];
  assert.equal(errorsFor(data), '');
  const model = built(data);
  assert.ok(!/Managed Links/.test(findShape(model, 'l1_01_fc').text));
  assert.match(
    findShape(model, 'l1_01_pg_sn').text,
    /\nLinked to this L1 in Jira but owned by another pillar:\nManaged Links: TPMO-1199 \(R&P\)$/
  );
  Object.assign(l1, { excluded: [{ key: 'x', name: 'Managed Links' }] });
  const errors = errorsFor(data);
  assert.match(errors, /initiatives\[0\]\.excluded\[0\]\.key: expected a Jira key/);
  assert.match(errors, /initiatives\[0\]\.excluded\[0\]\.owner: required/);
});

test('an update merges an older board header, reads merged cells by column, and lands idempotent', () => {
  const model = built(example());
  const bd = findTable(model, 'bd_tb');
  delete bd.spans;
  bd.rows[0] = ['Initiative/Use Case (L1)', 'Board item', 'Board says', 'Now', 'Call'];
  const plan = update({ model, data: example(), options: { only: ['board'] } });
  assert.deepEqual(
    plan.changes.map((c) => c.ref),
    ['bd_tb:0:1', 'bd_tb:0:2', 'bd_tb:0:3', 'bd_tb:0:4', 'bd_tb:merge']
  );
  assert.deepEqual(bd.rows[0], [
    'Initiative/Use Case (L1)',
    'Current representation',
    '',
    'Status',
    'Action',
  ]);
  assert.ok(findTable(model, 'bd_tb').spans?.['0:2']?.covered);
  const again = buildUpdate({
    input: example(),
    snapshot: snapshotOf(model),
    options: { only: ['board'] },
  });
  assert.deepEqual(again.changes, [], 'the merged header reads back as the builder wrote it');
  at(bd.rows, 2)[2] = 'GA · Feb';
  const edit = buildUpdate({
    input: example(),
    snapshot: snapshotOf(model),
    options: { only: ['board'] },
  });
  assert.deepEqual(
    edit.changes.map((c) => [c.ref, c.where]),
    [['bd_tb:2:2', 'Board roadmap check, row 2, Board says']],
    'body cells keep their own column names'
  );
});

test('deleting an unused key topic slide renumbers the agenda on an --only agenda update', () => {
  const model = built(example());
  const slides = (label: string) =>
    at(
      must(
        findTable(model, 's02_tb').rows.find((r) => at(r, 1).startsWith(label)),
        label
      ),
      3
    );
  const before = { topics: slides('Key topics'), appendix: slides('Appendix') };
  apply(model, [{ deleteObject: { objectId: 'kt3_pg' } }]);
  update({ model, data: example(), options: { only: ['agenda'] } });
  const [a, b] = before.topics.split('–').map(Number);
  assert.equal(slides('Key topics'), `${a}–${must(b) - 1}`);
  const [x, y] = before.appendix.split('–').map(Number);
  assert.equal(slides('Appendix'), `${must(x) - 1}–${must(y) - 1}`);
});

test('speaker notes carry every Jira key under a heading and keep the TPM text above it', () => {
  const model = built(example());
  const notes = (id: string) => findShape(model, `${id}_sn`).text;
  assert.equal(
    notes('s03_pg'),
    [
      'Reference',
      'Dates from Jira, Nov 3, 2026.',
      'No data or customer feedback yet: Supplier emissions intake.',
      'CSRD report builder: TPMO-1101',
      'Supplier emissions intake: TPMO-1102',
    ].join('\n')
  );
  assert.match(notes('bd_pg'), /\nISSB disclosures: TPMO-1103$/m);
  assert.match(notes('l1_01_pg'), /\nRegulatory reporting: TPMO-1001\n/);
  assert.ok(
    !findTable(model, 's03_tb')
      .rows.flat()
      .some((t) => /TPMO-/.test(t))
  );
  assert.ok(!/TPMO-/.test(findShape(model, 'l1_01_fc').text));
  findShape(model, 's03_pg_sn').text = `Open with the GA numbers.\n${notes('s03_pg')}`;
  const data = example();
  data.milestones.pop();
  const plan = update({ model, data, options: { only: ['notes'] } });
  assert.equal(at(plan.changes, 0).ref, 's03_pg:notes');
  assert.equal(
    notes('s03_pg'),
    [
      'Open with the GA numbers.',
      'Reference',
      'Dates from Jira, Nov 3, 2026.',
      'CSRD report builder: TPMO-1101',
    ].join('\n')
  );
  findShape(model, 'dm_pg_sn').text = 'Ask Dana to demo.';
  update({ model, data, options: { only: ['notes'] } });
  assert.equal(
    notes('dm_pg'),
    'Ask Dana to demo.\nReference\nLeads confirm each candidate and presenter.'
  );
  const snap = snapshotOf(model);
  for (const slide of snap.slides) {
    const notesPage = must(slide.slideProperties?.notesPage, 'notesPage');
    delete notesPage.pageElements;
  }
  const blind = buildUpdate({
    input: example(),
    snapshot: snap,
    options: { only: ['notes'] },
  });
  assert.deepEqual(blind.batches, []);
  assert.match(at(blind.skipped, 0).reason, /read left out the speaker notes/);
});

test('--only limits an update to the named sections', () => {
  const model = built(example());
  const data = example();
  at(data.previous_actions, 1).status = 'Done';
  at(data.demo_candidates, 0).ready = 'Nov 20';
  assert.ok(UPDATE_SECTIONS.includes('previous_actions'));
  const plan = update({ model, data, options: { only: ['previous_actions'] } });
  assert.deepEqual(
    plan.changes.map((c) => c.ref),
    ['s04_tb:2:3']
  );
  assert.equal(cell({ model, tableId: 'dm_tb', row: 1, col: 4 }), 'Now');
  assert.throws(
    () =>
      buildUpdate({
        input: data,
        snapshot: snapshotOf(model),
        options: { only: ['tables'] },
      }),
    /unknown section tables/
  );
});

test('an update stops on a deck it did not build, a changed L1 list, or a missing revision', () => {
  const model = built(example());
  const data = example();
  data.initiatives.pop();
  assert.throws(
    () => buildUpdate({ input: data, snapshot: snapshotOf(model) }),
    /appendix has 3 L1 slides and review.json has 2/
  );
  const swapped = example();
  swapped.initiatives.reverse();
  assert.throws(
    () => buildUpdate({ input: swapped, snapshot: snapshotOf(model) }),
    /appendix slide 1 is not TPMO-1003/
  );
  const foreign = snapshotOf(model);
  foreign.slides = foreign.slides.filter((s) => s.objectId !== 's10_pg');
  assert.throws(
    () => buildUpdate({ input: example(), snapshot: foreign }),
    /slide s10_pg is missing/
  );
  const noRevision = snapshotOf(model);
  delete noRevision.revisionId;
  assert.throws(
    () => buildUpdate({ input: example(), snapshot: noRevision }),
    /revisionId is missing/
  );
});

test('update text swaps skip shapes they cannot rewrite safely', () => {
  const model = built(example());
  findShape(model, 'dm_su').text = 'Demo Candidates';
  findShape(model, 's04_su').text = 'Line one\nLine two';
  const plan = buildUpdate({ input: example(), snapshot: snapshotOf(model) });
  assert.deepEqual(
    plan.skipped.map((s) => s.ref),
    ['s04_su', 'dm_su']
  );
  assert.ok(!plan.changes.some((c) => c.ref === 'dm_su' || c.ref === 's04_su'));
});
