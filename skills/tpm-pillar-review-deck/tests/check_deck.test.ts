// check_deck.ts reads the deck the speaker-notes step saves and flags template text the build
// should have replaced. The decks here start from tests/fixtures/deck_built.json, a synthetic
// built deck, with leftovers written into it.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import type { TestContext } from 'node:test';

import { isArrayOf, isRecord, readJson } from '../../../scripts/test-json.ts';
import { PROMPTS, checkDeck, report, slidesOf } from '../scripts/check_deck.ts';
import { KT_PLACEHOLDERS } from '../scripts/deck_constants.ts';

const SCRIPT = join(import.meta.dirname, '../scripts/check_deck.ts');
const BUILT = join(import.meta.dirname, 'fixtures/deck_built.json');

type Dict = Record<string, unknown>;

function deck(): Dict {
  return readJson(BUILT, isRecord, 'deck_built.json');
}

function slides(d: Dict): Dict[] {
  const list = d['slides'];
  assert.ok(isArrayOf(isRecord)(list));
  return list;
}

function slide(d: Dict, id: string): Dict {
  const found = slides(d).find((s) => s['objectId'] === id);
  assert.ok(found, `no slide ${id}`);
  return found;
}

const run = (content: string): Dict => ({ textRun: { content } });

function shape(id: string, text: string): Dict {
  return { objectId: id, shape: { text: { textElements: [{}, run(`${text}\n`)] } } };
}

function addShape(d: Dict, slideId: string, el: Dict): void {
  const s = slide(d, slideId);
  const els = s['pageElements'];
  assert.ok(Array.isArray(els));
  els.push(el);
}

function table(id: string, cells: string[][]): Dict {
  return {
    objectId: id,
    table: {
      tableRows: cells.map((row, r) => ({
        tableCells: row.map((text, c) => ({
          location: { rowIndex: r, columnIndex: c },
          text: { textElements: [run(`${text}\n`)] },
        })),
      })),
    },
  };
}

function cli(t: TestContext, value: unknown): { status: number | null; stdout: string } {
  const dir = mkdtempSync(join(tmpdir(), 'check-deck-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'deck.json');
  writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value));
  const r = spawnSync(process.execPath, [SCRIPT, '--deck', file], { encoding: 'utf8' });
  return { status: r.status, stdout: r.stdout };
}

describe('check_deck finds template text the build left behind', () => {
  test('a built deck with only key topic prompts is clean', () => {
    const result = checkDeck(slides(deck()));
    assert.deepEqual(result.findings, []);
    assert.equal(result.prompts.get('kt2_pg'), 7);
    assert.equal(result.prompts.get('kt3_pg'), 7);
    assert.match(report(result).at(-1) ?? '', /^check_deck: ok: 16 slides/);
  });

  test('every key topic prompt the builder writes counts as a prompt, not a leftover', () => {
    for (const prompt of Object.values(KT_PLACEHOLDERS)) assert.ok(PROMPTS.has(prompt), prompt);
  });

  test('a leftover token is flagged on a slide and in the speaker notes', () => {
    const d = deck();
    addShape(d, 's03_pg', shape('s03_extra', 'Owner: {{PM_LEAD}}'));
    const s01 = slide(d, 's01_pg');
    const props = s01['slideProperties'];
    assert.ok(isRecord(props) && isRecord(props['notesPage']));
    props['notesPage']['pageElements'] = [shape('s01_pg_sn', 'Reference\n{{JIRA_AS_OF}}')];
    const { findings } = checkDeck(slides(d));
    assert.deepEqual(
      findings.map((f) => [f.slide, f.where, f.kind, f.text]),
      [
        ['s01_pg', 's01_pg_sn', 'token', '{{JIRA_AS_OF}}'],
        ['s03_pg', 's03_extra', 'token', '{{PM_LEAD}}'],
      ]
    );
  });

  test('a template placeholder row is flagged by table cell, on template pages and copies', () => {
    const d = deck();
    addShape(d, 's03_pg', table('s03_left', [['Use case', '[L2 capability]']]));
    addShape(d, 'l1_02_pg', shape('l1_02_xx', '[L2 name]'));
    const { findings } = checkDeck(slides(d));
    assert.deepEqual(
      findings.map((f) => `${f.slide} ${f.where} ${f.kind} ${f.text}`),
      [
        's03_pg s03_left cell 0,1 placeholder [L2 capability]',
        'l1_02_pg l1_02_xx placeholder [L2 name]',
      ]
    );
  });

  test("today's actions, the TPM's own slides and bracketed notes are left alone", () => {
    const d = deck();
    addShape(d, 's11_pg', table('s11_more', [['[Action]', '[Owner]']]));
    slides(d).push({ objectId: 'tpm_added', pageElements: [shape('tpm_x', '[TBD with Finance]')] });
    const s04 = slide(d, 's04_pg');
    const props = s04['slideProperties'];
    assert.ok(isRecord(props) && isRecord(props['notesPage']));
    props['notesPage']['pageElements'] = [shape('s04_pg_sn', '[ask Avery]\nReference')];
    assert.deepEqual(checkDeck(slides(d)).findings, []);
  });

  test('a key topic prompt on a non-key-topic slide still counts as a prompt', () => {
    const d = deck();
    addShape(d, 's02_pg', shape('s02_list', KT_PLACEHOLDERS.list));
    const result = checkDeck(slides(d));
    assert.deepEqual(result.findings, []);
    assert.equal(result.prompts.get('s02_pg'), 1);
  });

  test('the deck is found under a content wrapper or as MCP text', () => {
    const d = deck();
    assert.equal(slidesOf({ content: d })?.length, 16);
    assert.equal(slidesOf([{ type: 'text', text: JSON.stringify(d) }])?.length, 16);
    assert.equal(slidesOf({ nothing: true }), null);
  });

  test('exit codes: 0 clean, 3 leftovers, 2 unusable input', (t) => {
    const clean = cli(t, deck());
    assert.equal(clean.status, 0);
    assert.match(clean.stdout, /kt2_pg: 7 key topic prompt\(s\) left for the TPM/);
    const d = deck();
    addShape(d, 'dm_pg', shape('dm_extra', '{{SESSION_DATE}} [Presenter]'));
    const left = cli(t, d);
    assert.equal(left.status, 3);
    assert.match(left.stdout, /dm_pg dm_extra: leftover token "\{\{SESSION_DATE\}\}"/);
    assert.match(left.stdout, /dm_pg dm_extra: template placeholder "\[Presenter\]"/);
    assert.match(left.stdout, /check_deck: 2 leftover\(s\) in 16 slides/);
    assert.equal(cli(t, 'not json').status, 2);
    assert.equal(cli(t, { slides: 'none' }).status, 2);
  });
});
