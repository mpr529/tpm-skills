/**
 * tpm-heads-up-read contract: the computed rules are exact, the skill stays read-only, and the
 * vocabularies agree across its reference files.
 */

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { clean, defined, registerPackageSmoke, section, Skill, tableWith } from './skill-smoke.ts';

const SKILL = new Skill(import.meta.filename);
const RULES = SKILL.read('references/computed_rules.md');
const MODEL = SKILL.read('references/data_model.md');
const DEFINITIONS = SKILL.read('references/definitions.md');
const CONFIG = SKILL.read('references/heads_up_config.md');
const CHAT = SKILL.read('references/chat_display.md');
const IMPACTS = ['Timeline & Delivery', 'Customer Value', 'Cost & Liability'];
const SEVERITY = ['Minor', 'Moderate', 'Major', 'Critical'];
const LIKELIHOOD = ['Unlikely', 'Possible', 'Likely', 'Almost certain'];
const RANK: Record<string, number> = { High: 3, Medium: 2, Low: 1 };

/** `severity|likelihood` -> priority from the Priority table. */
function priorityMatrix(): Map<string, string> {
  const rows = tableWith(section({ text: RULES, title: 'Priority' }), 'Unlikely', 'Almost certain');
  const matrix = new Map<string, string>();
  for (const row of rows) {
    const severity = clean(Object.values(row)[0] ?? '');
    for (const likelihood of LIKELIHOOD) {
      matrix.set(`${severity}|${likelihood}`, clean(row[likelihood] ?? ''));
    }
  }
  return matrix;
}

/** The documented rule: Unrated when either is blank, else the matrix cell. */
function priority(severity: string, likelihood: string): string {
  if (!severity || !likelihood) return 'Unrated';
  const value = priorityMatrix().get(`${severity}|${likelihood}`);
  assert.ok(value !== undefined, `no priority for ${severity} severity, ${likelihood} likelihood`);
  return value;
}

function rank(severity: string, likelihood: string): number {
  return RANK[priority(severity, likelihood)] ?? Number.NaN;
}

function thresholds(): Record<string, number> {
  const line = RULES.match(/\*\*High 7 · Medium 14 · Low 30 · Unrated 7\*\*/);
  assert.ok(line, 'stale thresholds line changed; update the contract with the rule');
  return Object.fromEntries([...line[0].matchAll(/(\w+) (\d+)/g)].map((m) => [m[1], Number(m[2])]));
}

/** Exactly the threshold is not due; one more day is. */
function updateDue(daysSinceUpdate: number, level: string): boolean {
  const days = thresholds()[level];
  assert.ok(days !== undefined, `no threshold for ${level}`);
  return daysSinceUpdate > days;
}

/** The shared 'names from email' rule in references/data_model.md. */
function displayName(email: string): string {
  const local = email.split('@')[0] ?? '';
  return local.split(/[._]/).filter(Boolean).map(capitalize).join(' ');
}

function capitalize(word: string): string {
  return word
    .replace(/\d+$/, '')
    .split('-')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join('-');
}

/** A chat label with its leading emoji and any '(no emoji)' note removed. */
function chatName(cell: string): string {
  return clean(cell)
    .replace(/^[^\p{L}\p{N}_(]+/u, '')
    .replace(/\s*\(no emoji\)$/, '')
    .trim();
}

/** The leading emoji of a chat label; empty when it has none. */
function chatEmoji(cell: string): string {
  return (clean(cell).match(/^[^\p{L}\p{N}_(]*/u)?.[0] ?? '').trim();
}

function storedValue(column: string): string {
  const rows = tableWith(section({ text: MODEL, title: 'Stored values' }), 'Column');
  const row = rows.find((r) => clean(r['Column'] ?? '') === column);
  assert.ok(row, `no stored values row for ${column}`);
  return row['Values and notes'] ?? '';
}

/** A '·'-separated stored-values cell as a list, without emphasis marks. */
function storedList(column: string): string[] {
  return clean(storedValue(column))
    .split('·')
    .map((s) => s.trim());
}

function assertDistinctEmojis(emojis: string[], what: string): void {
  assert.ok(emojis.every(Boolean), `every ${what} label needs an emoji: ${emojis.join(' ')}`);
  assert.equal(
    new Set(emojis).size,
    emojis.length,
    `${what} emojis must differ: ${emojis.join(' ')}`
  );
}

function sorted(values: number[]): number[] {
  return [...values].sort((a, b) => a - b);
}

registerPackageSmoke(SKILL);

describe('priority', () => {
  test('matrix is four by four over the stored severity and likelihood values', () => {
    const keys = [...priorityMatrix().keys()].map((key) => key.split('|'));
    assert.deepEqual(new Set(keys.map(([severity]) => severity)), new Set(SEVERITY));
    assert.deepEqual(new Set(keys.map(([, likelihood]) => likelihood)), new Set(LIKELIHOOD));
    assert.deepEqual(new Set(priorityMatrix().values()), new Set(Object.keys(RANK)));
  });

  test('matrix matches the published cells', () => {
    const expected: Record<string, string[]> = {
      Critical: ['Medium', 'High', 'High', 'High'],
      Major: ['Low', 'Medium', 'High', 'High'],
      Moderate: ['Low', 'Low', 'Medium', 'Medium'],
      Minor: ['Low', 'Low', 'Low', 'Low'],
    };
    for (const [severity, cells] of Object.entries(expected)) {
      assert.deepEqual(
        LIKELIHOOD.map((likelihood) => priority(severity, likelihood)),
        cells,
        severity
      );
    }
  });

  test('priority never drops as severity or likelihood rises', () => {
    for (const [s, severity] of SEVERITY.entries()) {
      for (const [l, likelihood] of LIKELIHOOD.entries()) {
        const here = rank(severity, likelihood);
        const higherSeverity = SEVERITY[s + 1];
        const higherLikelihood = LIKELIHOOD[l + 1];
        if (higherSeverity) assert.ok(rank(higherSeverity, likelihood) >= here);
        if (higherLikelihood) assert.ok(rank(severity, higherLikelihood) >= here);
      }
    }
  });

  test('blank severity or likelihood is unrated', () => {
    assert.equal(priority('', 'Likely'), 'Unrated');
    assert.equal(priority('Major', ''), 'Unrated');
    assert.ok(RULES.replaceAll('It is **', '**').includes('Unrated** if either is blank'));
  });

  test('likelihood bands are contiguous', () => {
    const line = DEFINITIONS.match(
      /Unlikely \(under (\d+)%\) · Possible \((\d+) to (\d+)%\) · Likely \((\d+) to (\d+)%\) · Almost certain \(over (\d+)%\)/
    );
    assert.ok(line, 'no likelihood bands line in definitions');
    assert.deepEqual(line.slice(1).map(Number), [20, 20, 50, 50, 80, 80]);
  });

  test('severity table has every severity for every impact', () => {
    const rows = tableWith(
      section({ text: DEFINITIONS, title: 'Severity' }),
      'Severity',
      ...IMPACTS
    );
    assert.deepEqual(
      rows.map((r) => r['Severity']),
      SEVERITY
    );
    for (const row of rows) {
      for (const impact of IMPACTS) {
        assert.ok(clean(row[impact] ?? ''), `${row['Severity']} has no ${impact} cell`);
      }
    }
  });
});

describe('stale', () => {
  test('thresholds follow priority urgency', () => {
    const t = thresholds();
    assert.deepEqual(t, { High: 7, Medium: 14, Low: 30, Unrated: 7 });
    assert.ok(defined(t['High']) < defined(t['Medium']));
    assert.ok(defined(t['Medium']) < defined(t['Low']));
  });

  test('exactly the threshold is not due', () => {
    for (const [level, days] of Object.entries(thresholds())) {
      assert.equal(updateDue(days, level), false, level);
      assert.equal(updateDue(days + 1, level), true, level);
    }
  });

  test('dates are counted in chicago calendar days', () => {
    assert.ok(RULES.includes('America/Chicago'));
    assert.ok(RULES.includes('whole calendar days'));
  });

  test('closed risks never count as open stale or missing a next step', () => {
    assert.ok(RULES.includes('never include Closed or deleted risks'));
  });

  test('each open stale and next step rule excludes closed', () => {
    const bullets =
      section({ text: RULES, title: 'Open, stale, no next step' }).match(/^- .*$/gm) ?? [];
    assert.equal(bullets.length, 3, 'one bullet each for open, update due, no next step');
    for (const bullet of bullets) {
      assert.ok(bullet.includes('not Closed'), bullet);
    }
  });

  test('urgency order is documented most urgent first', () => {
    const order = section({ text: RULES, title: 'Order' });
    const positions = ['Materialized', 'Raised to L1', 'Priority', 'oldest first'].map((w) =>
      order.indexOf(w)
    );
    assert.ok(
      positions.every((p) => p >= 0),
      'an urgency term is missing from Order'
    );
    assert.deepEqual(positions, sorted(positions));
  });
});

describe('vocabulary', () => {
  test('stored values in the data model match the matrix axes', () => {
    const values = (name: string): string[] =>
      storedList(name).map((v) => defined(v.split(' (')[0]));
    assert.deepEqual(values('severity').slice(0, 4), SEVERITY);
    assert.deepEqual(values('likelihood').slice(0, 4), LIKELIHOOD);
  });

  test('impact and source values match the definitions', () => {
    const source = storedList('source');
    assert.equal(source.length, 6);
    for (const name of source) {
      assert.ok(DEFINITIONS.includes(`**${name}**`), name);
    }
    for (const impact of ['Timeline', 'Customer', 'Cost']) {
      assert.ok(storedValue('impact').includes(impact), impact);
    }
  });

  test('statuses are the four the write side accepts', () => {
    assert.deepEqual(storedList('status'), ['Open', 'Responding', 'Monitoring', 'Closed']);
  });

  test('statuses table matches the stored status values', () => {
    const rows = tableWith(section({ text: MODEL, title: 'Statuses' }), 'Status', 'Meaning');
    assert.deepEqual(
      rows.map((r) => clean(r['Status'] ?? '')),
      storedList('status')
    );
  });

  test('impact labels match stored values and definitions', () => {
    const rows = tableWith(
      section({ text: CHAT, title: 'Labels' }),
      'Impact (stored)',
      'In chat (default)'
    );
    const stored = rows.map((r) => clean(r['Impact (stored)'] ?? ''));
    const declared = storedValue('impact').match(/stored ([^.]*)\./)?.[1];
    assert.ok(declared !== undefined, "the impact cell no longer lists 'stored ...' values");
    assert.deepEqual(
      stored,
      [...declared.matchAll(/`(\w+)`/g)].map((m) => m[1])
    );
    const shortByFull = new Map<string, string>();
    for (const row of tableWith(section({ text: DEFINITIONS, title: 'Impact' }), 'Impact', 'Ask')) {
      const match = clean(row['Impact'] ?? '').match(/^(.*?) \((\w+)\)$/);
      assert.ok(match, `no '(Short)' name in ${JSON.stringify(row['Impact'])}`);
      shortByFull.set(defined(match[1]), defined(match[2]));
    }
    assert.deepEqual([...shortByFull.keys()].sort(), [...IMPACTS].sort());
    for (const [index, row] of rows.entries()) {
      const value = defined(stored[index]);
      const full = chatName(row['In chat (default)'] ?? '');
      const short = row['Short on dense lists'] ?? '';
      assert.ok(shortByFull.has(full), `${value} is shown as ${JSON.stringify(full)}`);
      assert.ok(full.startsWith(value), `${value} is shown as ${JSON.stringify(full)}`);
      assert.equal(shortByFull.get(full), chatName(short), full);
      assert.equal(chatEmoji(short), chatEmoji(row['In chat (default)'] ?? ''), full);
    }
    assertDistinctEmojis(
      rows.map((r) => chatEmoji(r['In chat (default)'] ?? '')),
      'impact'
    );
  });

  test('source labels match stored values', () => {
    const rows = tableWith(section({ text: CHAT, title: 'Labels' }), 'Source (stored)', 'In chat');
    assert.deepEqual(
      rows.map((r) => clean(r['Source (stored)'] ?? '')),
      storedList('source')
    );
    for (const row of rows) {
      assert.equal(chatName(row['In chat'] ?? ''), clean(row['Source (stored)'] ?? ''));
    }
    assertDistinctEmojis(
      rows.map((r) => chatEmoji(r['In chat'] ?? '')),
      'source'
    );
  });

  test('priority labels match the matrix and the urgency order', () => {
    const rows = tableWith(section({ text: CHAT, title: 'Labels' }), 'Priority', 'In chat');
    const priorities = rows.map((r) => clean(r['Priority'] ?? ''));
    assert.deepEqual(priorities, ['High', 'Medium', 'Low', 'Unrated']);
    for (const row of rows) {
      assert.equal(chatName(row['In chat'] ?? ''), clean(row['Priority'] ?? ''));
    }
    assertDistinctEmojis(
      rows.slice(0, 3).map((r) => chatEmoji(r['In chat'] ?? '')),
      'priority'
    );
    assert.equal(chatEmoji(rows[3]?.['In chat'] ?? ''), '', 'Unrated has no emoji');
    assert.deepEqual(
      new Set(priorities.filter((p) => p !== 'Unrated')),
      new Set(priorityMatrix().values())
    );
    const order = section({ text: RULES, title: 'Order' }).match(/Priority \(([^)]*)\)/)?.[1];
    assert.ok(order !== undefined, "the Order rule no longer lists 'Priority (...)'");
    assert.deepEqual(order.split(', '), priorities);
  });
});

describe('names from email', () => {
  test('documented examples', () => {
    assert.equal(displayName('jordan.avery@example.com'), 'Jordan Avery');
    assert.equal(displayName('kaylen.williams-henry@example.com'), 'Kaylen Williams-Henry');
    assert.equal(displayName('jdoe2@example.com'), 'Jdoe');
  });

  test('examples appear in the skill reference', () => {
    for (const example of ['Jordan Avery', 'Kaylen Williams-Henry', '"Jdoe"']) {
      assert.ok(MODEL.includes(example), example);
    }
  });
});

describe('read only', () => {
  test('only the two read tools are named', () => {
    const tools = new Set(
      [...SKILL.read().matchAll(/`((?:get|append|update|batch|insert|copy)_[a-z_]+)`/g)].map(
        (m) => m[1]
      )
    );
    assert.deepEqual(tools, new Set(['get_spreadsheet', 'get_values']));
  });

  test('rules forbid changes credentials and emails', () => {
    const body = SKILL.read();
    assert.ok(
      section({ text: body, title: 'Limitations' }).includes(
        'Never call a tool that changes the spreadsheet'
      )
    );
    const rules = section({ text: body, title: 'Rules' });
    assert.ok(rules.includes('Do not read tokens or credentials'));
    assert.ok(rules.includes('never an email address'));
  });

  test('change requests are handed to the write skill', () => {
    assert.ok(
      section({ text: SKILL.read(), title: 'Limitations' }).includes('`tpm-heads-up-write`')
    );
  });

  test('skill declares itself read only in its frontmatter tags', () => {
    assert.ok((SKILL.frontmatter()['metadata.tags'] ?? '').includes('read-only'));
  });
});

describe('config', () => {
  test('spreadsheet id looks like a sheet id not a placeholder', () => {
    const id = CONFIG.match(/`SPREADSHEET_ID`[^|]*\|\s*`([^`]+)`/)?.[1];
    assert.ok(id !== undefined, 'no SPREADSHEET_ID row');
    assert.match(id, /^[A-Za-z0-9_-]{30,}$/);
  });

  test('app url ends at exec so links can append a query', () => {
    const url = CONFIG.match(/`APP_URL`\s*\|\s*`([^`]+)`/)?.[1];
    assert.ok(url !== undefined, 'no APP_URL row');
    assert.ok(url.endsWith('/exec'));
    assert.ok(CONFIG.includes('already ends in `/exec`'));
  });
});
