import assert from 'node:assert/strict';
import { test } from 'node:test';

import { relinkRequests, replace, run, writeRuns } from '../scripts/request_utils.ts';

const target = { objectId: 'tb' };

test('writeRuns inserts the joined text once, then styles each non-empty run at its offsets', () => {
  const runs = [
    run({ text: 'Due ', colorName: 'DARK1', bold: false, size: 9 }),
    run({ text: '', colorName: 'DARK1', bold: true, size: 9 }),
    run({
      text: 'ASK-1',
      colorName: 'ACCENT1',
      bold: true,
      size: 9,
      link: 'https://example.com/browse/ASK-1',
    }),
  ];
  const reqs = writeRuns({ target, runs, clear: true });
  assert.deepEqual(reqs[0], { deleteText: { objectId: 'tb', textRange: { type: 'ALL' } } });
  assert.deepEqual(reqs[1], {
    insertText: { objectId: 'tb', insertionIndex: 0, text: 'Due ASK-1' },
  });
  const ranges = reqs
    .slice(2)
    .map((r) => [
      r.updateTextStyle?.textRange.startIndex,
      r.updateTextStyle?.textRange.endIndex,
      r.updateTextStyle?.fields,
    ]);
  assert.deepEqual(ranges, [
    [0, 4, 'fontFamily,bold,italic,foregroundColor,fontSize'],
    [4, 9, 'fontFamily,bold,italic,foregroundColor,fontSize,link'],
  ]);
  const empty = run({ text: '', colorName: 'DARK1', bold: false, size: 9 });
  assert.deepEqual(writeRuns({ target, runs: [empty], clear: false }), []);
});

test('relinkRequests re-sets only the link on linked runs', () => {
  const runs = [
    run({ text: 'See ', colorName: 'DARK1', bold: false, size: 9 }),
    run({
      text: 'cone',
      colorName: 'ACCENT1',
      bold: false,
      size: 9,
      link: 'https://example.com/cone',
    }),
  ];
  const reqs = relinkRequests(target, runs);
  assert.equal(reqs.length, 1);
  assert.deepEqual(reqs[0], {
    updateTextStyle: {
      objectId: 'tb',
      textRange: { type: 'FIXED_RANGE', startIndex: 4, endIndex: 8 },
      style: { link: { url: 'https://example.com/cone' } },
      fields: 'link',
    },
  });
});

test('replace matches the braced token case-sensitively and scopes to pages only when given', () => {
  assert.deepEqual(replace({ token: 'TITLE', value: 'Q4' }), {
    replaceAllText: { containsText: { text: '{{TITLE}}', matchCase: true }, replaceText: 'Q4' },
  });
  assert.deepEqual(
    replace({ token: 'TITLE', value: 'Q4', pageObjectIds: ['p1'] }).replaceAllText?.pageObjectIds,
    ['p1']
  );
});
