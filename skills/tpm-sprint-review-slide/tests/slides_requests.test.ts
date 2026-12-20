import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { TestContext } from 'node:test';

import {
  hasFields,
  isArrayOf,
  isNumber,
  isRecord,
  isString,
  readJson,
} from '../../../scripts/test-json.ts';
import type { SlidesRequest } from '../scripts/slides_api.ts';
import * as generate from '../scripts/slides_requests.ts';
import type { SlideData } from '../scripts/slides_requests.ts';

const SKILL = join(import.meta.dirname, '..');
const EXAMPLE = join(SKILL, 'assets/example_slide.json');
const SCRIPT = join(SKILL, 'scripts/slides_requests.ts');
const GOLDEN = join(SKILL, 'tests/fixtures/golden/slides');

const isSlideData = (value: unknown): value is SlideData =>
  isRecord(value) &&
  isString(value['team']) &&
  isRecord(value['sprint']) &&
  isRecord(value['anchor']) &&
  Array.isArray(value['goals']);

function example(): SlideData {
  return readJson(EXAMPLE, isSlideData, 'example_slide.json');
}

function tmpDir(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), 'sprint-slide-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function build(data: SlideData) {
  return generate.buildDeck(data);
}

function allRequests(data: SlideData): SlidesRequest[] {
  return build(data).slides.flatMap((s) => s.requests);
}

function inserted(requests: SlidesRequest[]): string[] {
  return requests.flatMap((r) => (r.insertText ? [r.insertText.text] : []));
}

function links(requests: SlidesRequest[]): string[] {
  return requests.flatMap((r) => {
    const link = r.updateTextStyle?.style.link;
    return link ? [link.url] : [];
  });
}

function errorsFor(mutate: (d: SlideData) => unknown): string[] {
  const data = example();
  mutate(data);
  return generate.validateData(data);
}

/** Goal `i` of the example, which has three. */
function goal(d: SlideData, i: number) {
  const g = d.goals[i];
  assert.ok(g, `example goal ${i}`);
  return g;
}

test('the example slide data is valid', () => {
  assert.deepEqual(generate.validateData(example()), []);
});

test('example builds one slide with every goal, the anchor, and each status pill', () => {
  const texts = inserted(allRequests(example())).join('\n');
  for (const g of example().goals) {
    assert.ok(texts.includes(`Sprint Goal: ${g.goal}`), g.goal);
    assert.ok(texts.includes(`Result: ${g.result}`), g.result);
  }
  assert.ok(texts.includes('Builder Data Hub'));
  assert.ok(texts.includes('NOT MET'));
});

test('the deck is one blank slide on the cream background', () => {
  const deck = build(example());
  assert.equal(deck.slides.length, 1);
  const [create, background] = deck.slides[0]?.requests ?? [];
  assert.deepEqual(create?.createSlide?.slideLayoutReference, { predefinedLayout: 'BLANK' });
  assert.equal(background?.updatePageProperties?.fields, 'pageBackgroundFill.solidFill.color');
});

test('the built slide passes the layout lint with no errors and no overlapping text', () => {
  const { errors, warnings } = build(example()).lint();
  assert.deepEqual(errors, []);
  assert.deepEqual(warnings, []);
});

test('every goal count from 1 to 4 and every anchor level lints clean', () => {
  for (const level of ['L2', 'L1', 'team'] as const) {
    for (let n = 1; n <= 4; n++) {
      const data = example();
      data.anchor.level = level;
      data.goals = Array.from({ length: n }, (_, i) => ({
        ...goal(example(), i % 2),
        total: 5,
        done: i,
      }));
      const { errors, warnings } = build(data).lint();
      assert.deepEqual([errors, warnings], [[], []], `${level} with ${n} goals`);
    }
  }
});

test('L2 chips show only when the anchor is not an L2', () => {
  const chip = 'TPMO-1401  ·  Builder Data Hub';
  assert.ok(!inserted(allRequests(example())).includes(chip));

  const data = example();
  data.anchor.level = 'L1';
  goal(data, 0).l2 = null;
  const texts = inserted(allRequests(data));
  assert.ok(texts.includes(chip));
  assert.ok(texts.includes('Not linked to an L2'));
});

test('the anchor keys link to the Jira base and the L2 chip does not', () => {
  const data = example();
  data.anchor.level = 'L1';
  const requests = allRequests(data);
  assert.deepEqual(links(requests).sort(), [
    'https://jira.example.com/browse/TPMO-1270',
    'https://jira.example.com/browse/TPMO-1401',
  ]);
});

test('jira_base sets the link target', () => {
  const data = example();
  data.jira_base = 'https://jira.other.example/';
  assert.ok(links(allRequests(data)).includes('https://jira.other.example/browse/TPMO-1401'));
});

test('without a Jira base the keys render as plain text and no link is written', () => {
  const data = example();
  delete data.jira_base;
  const requests = allRequests(data);
  assert.deepEqual(links(requests), []);
  const texts = inserted(requests).join('\n');
  assert.match(texts, /TPMO-1270/);
  assert.match(texts, /TPMO-1401/);
});

test('resolveJiraBase prefers slide.json, then --jira-base, then JIRA_BASE_URL, with no default', () => {
  const env = { JIRA_BASE_URL: 'https://env.example' };
  assert.equal(
    generate.resolveJiraBase({
      data: { jira_base: ' https://data.example ' },
      args: { jiraBase: 'https://cli.example' },
      env,
    }),
    'https://data.example'
  );
  assert.equal(
    generate.resolveJiraBase({ data: {}, args: { jiraBase: 'https://cli.example' }, env }),
    'https://cli.example'
  );
  assert.equal(generate.resolveJiraBase({ data: {}, args: {}, env }), 'https://env.example');
  assert.equal(generate.resolveJiraBase({ data: {}, args: {}, env: {} }), null);
  assert.equal(generate.resolveJiraBase({ data: { jira_base: '  ' }, args: {}, env: {} }), null);
});

test('prepareData applies the CLI resolution order without mutating its input', () => {
  const env = { JIRA_BASE_URL: 'https://env.example' };
  const data = { team: 'T', jira_base: '   ' };
  assert.equal(generate.prepareData({ data, args: {}, env }).jira_base, 'https://env.example');
  assert.equal(
    generate.prepareData({ data, args: { jiraBase: 'https://cli.example' }, env }).jira_base,
    'https://cli.example'
  );
  assert.equal(generate.prepareData({ data, args: {}, env: {} }).jira_base, null);
  assert.equal(
    generate.prepareData({
      data: { ...data, jira_self: 'https://self.example/rest/api/2/issue/1' },
      args: {},
      env,
    }).jira_base,
    'https://self.example'
  );
  assert.equal(data.jira_base, '   ');
  assert.deepEqual(
    generate.validateData(generate.prepareData({ data: example(), args: {}, env: {} })),
    []
  );
  assert.equal(generate.prepareData({ data: null, args: {}, env }), null);
});

test('an invalid jira_base is not replaced by --jira-base or JIRA_BASE_URL', () => {
  const data = { ...example(), jira_base: 'jira.example.com' };
  const prepared = generate.prepareData({
    data,
    args: { jiraBase: 'https://cli.example' },
    env: {},
  });
  assert.equal(prepared.jira_base, 'jira.example.com');
  assert.match(generate.validateData(prepared)[0] ?? '', /jira_base must be an http\(s\) URL/);
});

test('browse percent-encodes the key', () => {
  assert.equal(
    generate.browse('https://jira.example.com/', 'TPMO-1'),
    'https://jira.example.com/browse/TPMO-1'
  );
  assert.equal(
    generate.browse('https://jira.example.com', 'A B/../C'),
    'https://jira.example.com/browse/A%20B%2F..%2FC'
  );
});

test('baseFromSelf derives the Jira base from an issue self URL', () => {
  assert.equal(
    generate.baseFromSelf('https://jira.example.com/rest/api/2/issue/10042'),
    'https://jira.example.com'
  );
  assert.equal(
    generate.baseFromSelf('https://jira.example.com:8443/jira/rest/api/latest/issue/TPMO-1'),
    'https://jira.example.com:8443/jira'
  );
  assert.equal(
    generate.baseFromSelf('https://jira.example.com/rest/agile/1.0/sprint/7'),
    'https://jira.example.com'
  );
  assert.equal(generate.baseFromSelf('https://jira.example.com/browse/TPMO-1'), null);
  assert.equal(generate.baseFromSelf('jira.example.com/rest/api/2/issue/1'), null);
  assert.equal(generate.baseFromSelf(undefined), null);
});

test('jira_self wins over every other source, and a bad one is rejected', () => {
  const env = { JIRA_BASE_URL: 'https://env.example' };
  const data = {
    jira_self: 'https://issue.example/rest/api/2/issue/1',
    jira_base: 'https://b.example',
  };
  assert.equal(
    generate.resolveJiraBase({ data, args: { jiraBase: 'https://cli.example' }, env }),
    'https://issue.example'
  );
  assert.equal(
    generate.resolveJiraBase({ data: { jira_self: 'nonsense' }, args: {}, env }),
    'https://env.example'
  );
  assert.match(
    errorsFor((d) => (d.jira_self = 'https://x.example/browse/A-1'))[0] ?? '',
    /jira_self must be/
  );
  const d = example();
  delete d.jira_base;
  d.jira_self = 'https://issue.example/rest/api/2/issue/9';
  d.jira_base = generate.resolveJiraBase({ data: d, args: {}, env: {} });
  assert.ok(links(allRequests(d)).includes('https://issue.example/browse/TPMO-1270'));
});

test('validateData rejects a jira_base that is not http(s) and a logo_url that is not https', () => {
  assert.match(errorsFor((d) => (d.jira_base = 'jira.example.com'))[0] ?? '', /jira_base must be/);
  assert.match(
    errorsFor((d) => (d.jira_base = 'ftp://jira.example.com'))[0] ?? '',
    /jira_base must be/
  );
  assert.match(errorsFor((d) => (d.logo_url = 'logo.png'))[0] ?? '', /logo_url must be/);
  assert.match(
    errorsFor((d) => (d.logo_url = 'http://assets.example/logo.png'))[0] ?? '',
    /logo_url must be a public https/
  );
  assert.deepEqual(
    errorsFor((d) => (d.jira_base = 'http://jira.example')),
    []
  );
  assert.deepEqual(
    errorsFor((d) => delete d.jira_base),
    []
  );
  assert.deepEqual(
    errorsFor((d) => (d.jira_base = null)),
    []
  );
});

test('no shipped script or sample hardcodes a Workiva host', () => {
  const files = [
    'scripts/slides_requests.ts',
    'scripts/slides_api.ts',
    'scripts/sprint_tools.ts',
    'assets/example_slide.json',
    'references/slide_json.md',
    'SKILL.md',
  ];
  for (const f of files) {
    assert.doesNotMatch(readFileSync(join(SKILL, f), 'utf8'), /(?<!@)workiva\.(net|com)/i, f);
  }
});

test('the skill ships no PptxGenJS, JSZip, or PPTX tooling', () => {
  assert.ok(!existsSync(join(SKILL, 'references/vendor')));
  assert.ok(!existsSync(join(SKILL, 'vendor-manifest.json')));
  for (const f of ['scripts/slides_requests.ts', 'scripts/slides_api.ts']) {
    assert.doesNotMatch(readFileSync(join(SKILL, f), 'utf8'), /pptxgen|jszip|\.pptx/i, f);
  }
});

test('notes ride in the plan, not in the batch', (t) => {
  const dir = join(tmpDir(t), 'out');
  const notes = example().notes ?? '';
  const plan = generate.buildPlan({ rawData: example(), outDir: dir });
  assert.equal(plan.slides[0]?.notes, notes);
  assert.ok(!readFileSync(join(dir, 'batch-01.json'), 'utf8').includes(notes));
});

test('buildPlan resolves the Jira base from its args and environment', (t) => {
  const dir = join(tmpDir(t), 'out');
  const data = example();
  delete data.jira_base;
  generate.buildPlan({
    rawData: data,
    outDir: dir,
    args: { jiraBase: 'https://cli.example' },
    env: {},
  });
  const batch = readFileSync(join(dir, 'batch-01.json'), 'utf8');
  assert.match(batch, /https:\/\/cli\.example\/browse\//);
});

test('a logo_url becomes an image; without one the slide gets a text wordmark', () => {
  const withLogo = example();
  withLogo.logo_url = 'https://assets.example/logo.png';
  const images = allRequests(withLogo).flatMap((r) => (r.createImage ? [r.createImage] : []));
  assert.equal(images.length, 1);
  assert.equal(images[0]?.url, 'https://assets.example/logo.png');
  assert.equal(allRequests(example()).filter((r) => r.createImage).length, 0);
  assert.ok(inserted(allRequests(example())).includes('workiva'));
});

test('progress text and bar follow done and total', () => {
  const data = example();
  goal(data, 0).done = 3;
  goal(data, 0).total = 4;
  const requests = allRequests(data);
  assert.ok(inserted(requests).includes('3 of 4 tickets done'));
});

test('a goal with no total shows no progress text', () => {
  const data = example();
  data.goals.forEach((g) => {
    delete g.done;
    delete g.total;
  });
  assert.ok(!inserted(allRequests(data)).some((t) => /tickets done/.test(t)));
});

test('validateData rejects a bad goal count and an unknown status', () => {
  assert.match(errorsFor((d) => (d.goals = [])).join('\n'), /need 1-4 goals, got 0/);
  assert.match(
    errorsFor((d) => (d.goals = [...d.goals, ...d.goals, ...d.goals])).join('\n'),
    /need 1-4 goals/
  );
  assert.match(
    errorsFor((d) => (goal(d, 0).status = 'green' as 'met')).join('\n'),
    /goals\[1\]\.status must be one of met, partial, missed/
  );
});

test('validateData names each missing required field', () => {
  const cases: [(d: SlideData) => unknown, string][] = [
    [(d) => delete (d as Partial<SlideData>).team, 'team is required'],
    [(d) => delete (d.sprint as Partial<SlideData['sprint']>).name, 'sprint.name is required'],
    [(d) => delete (d.anchor as Partial<SlideData['anchor']>).title, 'anchor.title is required'],
    [
      (d) => delete (goal(d, 0) as Partial<SlideData['goals'][0]>).goal,
      'goals[1].goal is required',
    ],
    [
      (d) => delete (goal(d, 0) as Partial<SlideData['goals'][0]>).result,
      'goals[1].result is required',
    ],
    [
      (d) => delete (goal(d, 0) as Partial<SlideData['goals'][0]>).status,
      'goals[1].status is required',
    ],
    [(d) => delete (d.anchor as Partial<SlideData['anchor']>).level, 'anchor.level is required'],
    [(d) => (d.team = '  '), 'team is required'],
  ];
  for (const [mutate, message] of cases) {
    assert.ok(
      errorsFor(mutate).some((e) => e.includes(message)),
      message
    );
  }
  assert.deepEqual(generate.validateData(null).length, 1);
  assert.ok(
    errorsFor((d) => delete (d as Partial<SlideData>).sprint).some((e) =>
      e.includes('sprint.name is required')
    )
  );
});

test('validateData checks the optional parent, l2 and l1 blocks when they are there', () => {
  const cases: [(d: SlideData) => unknown, string][] = [
    [(d) => (d.anchor.parent = { key: 'TPMO-1' } as never), 'anchor.parent.name is required'],
    [(d) => (d.anchor.parent = 'TPMO-1' as never), 'anchor.parent must be an object'],
    [(d) => (goal(d, 0).l2 = { name: 'Capability' } as never), 'goals[1].l2.key is required'],
    [(d) => (goal(d, 0).l1 = { key: 'TPMO-1', name: '' }), 'goals[1].l1.name is required'],
  ];
  for (const [mutate, message] of cases) {
    assert.ok(
      errorsFor(mutate).some((e) => e.includes(message)),
      message
    );
  }
  assert.deepEqual(
    errorsFor((d) => {
      delete d.anchor.parent;
      goal(d, 0).l2 = null;
      delete goal(d, 0).l1;
    }),
    []
  );
});

test('validateData reports every problem at once', () => {
  const errors = errorsFor((d) => {
    delete (d as Partial<SlideData>).team;
    delete (d.anchor as Partial<SlideData['anchor']>).title;
    goal(d, 1).status = 'green' as 'met';
  });
  assert.equal(errors.length, 3);
});

test('validateData rejects an unknown anchor level', () => {
  assert.match(errorsFor((d) => (d.anchor.level = 'L3' as 'L1')).join('\n'), /anchor\.level/);
});

test('validateData rejects a result over 110 characters', () => {
  const errors = errorsFor((d) => (goal(d, 0).result = 'x '.repeat(56)));
  assert.match(errors.join('\n'), /goals\[1\]\.result is 112 characters; keep it to 110/);
  assert.deepEqual(
    errorsFor((d) => (goal(d, 0).result = 'ok '.repeat(36) + 'ok')),
    []
  );
});

test('validateData rejects non-numeric or negative progress counts', () => {
  assert.match(
    errorsFor((d) => (goal(d, 0).total = '7' as unknown as number)).join('\n'),
    /goals\[1\]\.total/
  );
  assert.match(errorsFor((d) => (goal(d, 0).done = -1)).join('\n'), /goals\[1\]\.done/);
});

test('validateData rejects text that cannot fit its card', () => {
  const errors = errorsFor((d) => {
    d.goals = [0, 1, 2, 3].map(() => ({ ...goal(d, 0) }));
    goal(d, 2).goal = 'A very long sprint goal. '.repeat(20);
  });
  assert.match(errors.join('\n'), /goal 3's goal does not fit its card at 10pt/);
});

test('fitPt shrinks long text and keeps short text at the maximum', () => {
  assert.equal(generate.fitPt({ text: 'Short goal', w: 3.0, h: 1.5, maxPt: 16, minPt: 10 }), 16);
  assert.ok(
    generate.fitPt({ text: 'word '.repeat(80), w: 3.0, h: 1.0, maxPt: 16, minPt: 10 }) < 16
  );
});

test('chipText colours an unlinked goal and prefixes the L1 on the team level', () => {
  assert.equal(generate.chipText({}, 'L1').label, 'Not linked to an L2');
  const g = { l2: { key: 'TPMO-9', name: 'Cap' }, l1: { key: 'TPMO-1', name: 'Init' } };
  assert.equal(generate.chipText(g, 'L1').label, 'TPMO-9  ·  Cap');
  assert.equal(generate.chipText(g, 'team').label, 'Init  ›  TPMO-9  ·  Cap');
});

test('parseArgs requires --data and --out-dir', () => {
  assert.equal(generate.parseArgs(['--data', 'a.json', '--out-dir', 'out']).errors.length, 0);
  assert.match(generate.parseArgs([]).errors[0] ?? '', /--data is required/);
  assert.match(generate.parseArgs(['--data']).errors[0] ?? '', /needs a value/);
  assert.match(generate.parseArgs(['--data', 'a.json']).errors[0] ?? '', /--out-dir is required/);
  assert.match(generate.parseArgs(['--nope']).errors[0] ?? '', /unknown argument/);
});

test('parseArgs reads --jira-base and requires a value', () => {
  const args = generate.parseArgs([
    '--data',
    'a.json',
    '--out-dir',
    'o',
    '--jira-base',
    'https://j.example',
  ]);
  assert.equal(args.jiraBase, 'https://j.example');
  assert.deepEqual(args.errors, []);
  assert.equal(generate.parseArgs(['--data', 'a.json', '--out-dir', 'o']).jiraBase, null);
  assert.match(
    generate.parseArgs(['--data', 'a.json', '--jira-base']).errors[0] ?? '',
    /needs a value/
  );
});

test('the usage text names the TypeScript script', () => {
  assert.match(
    generate.parseArgs([]).errors[0] ?? '',
    /Usage: node scripts\/slides_requests\.ts --data <slide\.json> --out-dir <dir>/
  );
});

function runCli({
  t,
  extraArgs,
  extraEnv,
  mutate,
}: {
  t: TestContext;
  extraArgs: string[];
  extraEnv: Record<string, string>;
  mutate: (d: SlideData) => unknown;
}) {
  const dir = tmpDir(t);
  const data = example();
  mutate(data);
  const dataPath = join(dir, 'slide.json');
  writeFileSync(dataPath, JSON.stringify(data));
  const outDir = join(dir, 'out');
  const env = { ...process.env, JIRA_BASE_URL: '', ...extraEnv };
  const result = spawnSync(
    process.execPath,
    [SCRIPT, '--data', dataPath, '--out-dir', outDir, ...extraArgs],
    {
      encoding: 'utf8',
      env,
    }
  );
  return { result, outDir };
}

test('CLI takes the Jira base from --jira-base or JIRA_BASE_URL, and none means no links', (t) => {
  const noBase = (d: SlideData) => delete d.jira_base;
  const batchOf = ({ result, outDir }: ReturnType<typeof runCli>) => {
    assert.equal(result.status, 0, result.stderr);
    return readFileSync(join(outDir, 'batch-01.json'), 'utf8');
  };
  assert.match(
    batchOf(
      runCli({ t, extraArgs: ['--jira-base', 'https://cli.example'], extraEnv: {}, mutate: noBase })
    ),
    /https:\/\/cli\.example\/browse\/TPMO-1401/
  );
  assert.match(
    batchOf(
      runCli({
        t,
        extraArgs: [],
        extraEnv: { JIRA_BASE_URL: 'https://env.example' },
        mutate: noBase,
      })
    ),
    /https:\/\/env\.example\/browse\/TPMO-1401/
  );
  assert.doesNotMatch(
    batchOf(runCli({ t, extraArgs: [], extraEnv: {}, mutate: noBase })),
    /\/browse\//
  );
});

test('CLI treats a blank jira_base as unset instead of failing validation', (t) => {
  const blank = (d: SlideData) => (d.jira_base = '   ');
  const plain = runCli({ t, extraArgs: [], extraEnv: {}, mutate: blank });
  assert.equal(plain.result.status, 0, plain.result.stderr);
  assert.doesNotMatch(readFileSync(join(plain.outDir, 'batch-01.json'), 'utf8'), /\/browse\//);
  const viaEnv = runCli({
    t,
    extraArgs: [],
    extraEnv: { JIRA_BASE_URL: 'https://env.example' },
    mutate: blank,
  });
  assert.equal(viaEnv.result.status, 0, viaEnv.result.stderr);
  assert.match(
    readFileSync(join(viaEnv.outDir, 'batch-01.json'), 'utf8'),
    /https:\/\/env\.example\/browse\/TPMO-1401/
  );
});

test('CLI writes plan.json and one batch file that is a bare requests array', (t) => {
  const { result, outDir } = runCli({ t, extraArgs: [], extraEnv: {}, mutate: () => {} });
  assert.equal(result.status, 0, result.stderr);
  const plan = readJson(
    join(outDir, 'plan.json'),
    hasFields<{ slideCount: number; slides: { batch: string; requests: number }[] }>({
      slideCount: isNumber,
      slides: isArrayOf(
        hasFields<{ batch: string; requests: number }>({ batch: isString, requests: isNumber })
      ),
    }),
    'plan.json'
  );
  assert.equal(plan.slideCount, 1);
  assert.equal(plan.slides[0]?.batch, 'batch-01.json');
  const batch: unknown = JSON.parse(readFileSync(join(outDir, 'batch-01.json'), 'utf8'));
  assert.ok(Array.isArray(batch));
  assert.equal(plan.slides[0]?.requests, batch.length);
});

test('CLI exits 1, names every problem, and writes nothing on invalid data', (t) => {
  const { result, outDir } = runCli({
    t,
    extraArgs: [],
    extraEnv: {},
    mutate: (d) => {
      delete (d as Partial<SlideData>).team;
      goal(d, 0).status = 'green' as 'met';
    },
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /team is required/);
  assert.match(result.stderr, /goals\[1\]\.status/);
  assert.match(result.stderr, /no batch was written/);
  assert.ok(!existsSync(outDir));
});

test('CLI reports unreadable and malformed data files', (t) => {
  const dir = tmpDir(t);
  const missing = spawnSync(
    process.execPath,
    [SCRIPT, '--data', join(dir, 'nope.json'), '--out-dir', dir],
    { encoding: 'utf8' }
  );
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /cannot read data file/);
  const bad = join(dir, 'bad.json');
  writeFileSync(bad, '{not json');
  const malformed = spawnSync(process.execPath, [SCRIPT, '--data', bad, '--out-dir', dir], {
    encoding: 'utf8',
  });
  assert.equal(malformed.status, 1);
  assert.match(malformed.stderr, /not valid JSON/);
});

interface GoldenRun {
  name: string;
  args: string[];
  status: number;
  stdout: string;
  stderr: string;
}

// Recorded from the JavaScript builder before the TypeScript port; the port must match it byte for
// byte, including what it prints.
test('CLI output matches the golden files recorded before the TypeScript port', (t) => {
  const runs = readJson(
    join(GOLDEN, 'cli.json'),
    isArrayOf(
      hasFields<GoldenRun>({
        name: isString,
        args: isArrayOf(isString),
        status: isNumber,
        stdout: isString,
        stderr: isString,
      })
    ),
    'cli.json'
  );
  assert.ok(runs.length >= 5);
  for (const run of runs) {
    const out = join(tmpDir(t), 'out');
    const args = run.args.map((arg) => (arg === '<out>' ? out : arg));
    const proc = spawnSync(process.execPath, [SCRIPT, ...args], {
      cwd: SKILL,
      encoding: 'utf8',
      env: { ...process.env, JIRA_BASE_URL: '' },
    });
    assert.equal(proc.status, run.status, `${run.name}: ${proc.stderr}`);
    assert.equal(proc.stdout.replaceAll(out, '<out>'), run.stdout, run.name);
    assert.equal(proc.stderr, run.stderr, run.name);
    if (run.status !== 0) {
      assert.ok(!existsSync(out), `${run.name} wrote output`);
      continue;
    }
    for (const file of ['plan.json', 'batch-01.json']) {
      assert.equal(
        readFileSync(join(out, file), 'utf8'),
        readFileSync(join(GOLDEN, run.name, file), 'utf8'),
        `${run.name}/${file}`
      );
    }
  }
});
