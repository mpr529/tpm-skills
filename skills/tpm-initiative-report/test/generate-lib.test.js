const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const generate = require('../scripts/generate.js');

test('generate.js requires the vendored pptxgenjs CJS, not the npm package name', () => {
  const src = readFileSync(join(__dirname, '../scripts/generate.js'), 'utf8');
  assert.match(src, /require\('\.\.\/references\/vendor\/pptxgenjs\/pptxgen\.cjs\.js'\)/);
  assert.doesNotMatch(src, /require\(['"]pptxgenjs['"]\)/);
});

test('clean strips Jira wiki markup', () => {
  assert.equal(generate.clean('h1. Title [link|http://x] *bold*'), 'Title link bold');
  assert.equal(generate.clean(''), '');
});

test('trimWords keeps short text and only word-breaks after 20 chars', () => {
  assert.equal(generate.trimWords('short', 20), 'short');
  assert.equal(generate.trimWords('alpha beta', 8), 'alpha be');
  assert.equal(
    generate.trimWords('123456789012345678901 extra leftover', 32),
    '123456789012345678901 extra'
  );
});

test('pillColor and epicSortOrder group statuses', () => {
  assert.equal(generate.pillColor('Done'), '3DAA6B');
  assert.equal(generate.pillColor('In Progress'), 'E8961A');
  assert.equal(generate.pillColor('Open'), generate.pillColor('Backlog'));
  assert.equal(generate.epicSortOrder('Closed'), 0);
  assert.equal(generate.epicSortOrder('In Progress'), 1);
  assert.equal(generate.epicSortOrder('New'), 2);
});

test('textOn returns white on dark brand colors', () => {
  assert.equal(generate.textOn('0074E8'), 'FFFFFF');
  assert.equal(generate.textOn('FCF4E8'), '333333');
});

test('coverMonthYear includes the current year', () => {
  assert.match(generate.coverMonthYear(), new RegExp(String(new Date().getFullYear())));
});

test('longestEpicName and computeSectionEpicFont stay bounded', () => {
  assert.equal(generate.longestEpicName([]), 'Epic');
  assert.equal(generate.longestEpicName([{ name: 'A' }, { name: 'Longer name' }]), 'Longer name');
  const font = generate.computeSectionEpicFont({
    initiatives: [{ epics: [{ name: 'Short' }, { name: 'Also short' }] }],
  });
  assert.ok(font >= 7 && font <= 15, font);
});
