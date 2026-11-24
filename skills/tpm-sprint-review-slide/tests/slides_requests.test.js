const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const generate = require('../scripts/slides_requests.js');

const EXAMPLE = path.join(__dirname, '../assets/example_slide.json');
const SCRIPT = path.join(__dirname, '../scripts/slides_requests.js');

function example() {
  return JSON.parse(fs.readFileSync(EXAMPLE, 'utf8'));
}

function tmpDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sprint-slide-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function build(data) {
  return generate.buildDeck(data);
}

function allRequests(data) {
  return build(data).slides.flatMap((s) => s.requests);
}

function inserted(requests) {
  return requests.filter((r) => r.insertText).map((r) => r.insertText.text);
}

function links(requests) {
  return requests
    .filter((r) => r.updateTextStyle && r.updateTextStyle.style.link)
    .map((r) => r.updateTextStyle.style.link.url);
}

function errorsFor(mutate) {
  const data = example();
  mutate(data);
  return generate.validateData(data);
}

test('the example slide data is valid', () => {
  assert.deepEqual(generate.validateData(example()), []);
});

test('example builds one slide with every goal, the anchor, and each status pill', () => {
  const texts = inserted(allRequests(example())).join('\n');
  for (const goal of example().goals) {
    assert.ok(texts.includes(`Sprint Goal: ${goal.goal}`), goal.goal);
    assert.ok(texts.includes(`Result: ${goal.result}`), goal.result);
  }
  assert.ok(texts.includes('Builder Data Hub'));
  assert.ok(texts.includes('NOT MET'));
});

test('the deck is one blank slide on the cream background', () => {
  const deck = build(example());
  assert.equal(deck.slides.length, 1);
  const [create, background] = deck.slides[0].requests;
  assert.deepEqual(create.createSlide.slideLayoutReference, { predefinedLayout: 'BLANK' });
  assert.equal(background.updatePageProperties.fields, 'pageBackgroundFill.solidFill.color');
});

test('the built slide passes the layout lint with no errors and no overlapping text', () => {
  const { errors, warnings } = build(example()).lint();
  assert.deepEqual(errors, []);
  assert.deepEqual(warnings, []);
});

test('every goal count from 1 to 4 and every anchor level lints clean', () => {
  for (const level of ['L2', 'L1', 'team']) {
    for (let n = 1; n <= 4; n++) {
      const data = example();
      data.anchor.level = level;
      data.goals = Array.from({ length: n }, (_, i) => ({
        ...example().goals[i % 2],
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
  data.goals[0].l2 = null;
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
    generate.resolveJiraBase(
      { jira_base: ' https://data.example ' },
      { jiraBase: 'https://cli.example' },
      env
    ),
    'https://data.example'
  );
  assert.equal(
    generate.resolveJiraBase({}, { jiraBase: 'https://cli.example' }, env),
    'https://cli.example'
  );
  assert.equal(generate.resolveJiraBase({}, {}, env), 'https://env.example');
  assert.equal(generate.resolveJiraBase({}, {}, {}), null);
  assert.equal(generate.resolveJiraBase({ jira_base: '  ' }, {}, {}), null);
});

test('prepareData applies the CLI resolution order without mutating its input', () => {
  const env = { JIRA_BASE_URL: 'https://env.example' };
  const data = { team: 'T', jira_base: '   ' };
  assert.equal(generate.prepareData(data, {}, env).jira_base, 'https://env.example');
  assert.equal(
    generate.prepareData(data, { jiraBase: 'https://cli.example' }, env).jira_base,
    'https://cli.example'
  );
  assert.equal(generate.prepareData(data, {}, {}).jira_base, null);
  assert.equal(
    generate.prepareData({ ...data, jira_self: 'https://self.example/rest/api/2/issue/1' }, {}, env)
      .jira_base,
    'https://self.example'
  );
  assert.equal(data.jira_base, '   ');
  assert.deepEqual(generate.validateData(generate.prepareData(example(), {}, {})), []);
  assert.equal(generate.prepareData(null, {}, env), null);
});

test('an invalid jira_base is not replaced by --jira-base or JIRA_BASE_URL', () => {
  const data = { ...example(), jira_base: 'jira.example.com' };
  const prepared = generate.prepareData(data, { jiraBase: 'https://cli.example' }, {});
  assert.equal(prepared.jira_base, 'jira.example.com');
  assert.match(generate.validateData(prepared)[0], /jira_base must be an http\(s\) URL/);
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
    generate.resolveJiraBase(data, { jiraBase: 'https://cli.example' }, env),
    'https://issue.example'
  );
  assert.equal(generate.resolveJiraBase({ jira_self: 'nonsense' }, {}, env), 'https://env.example');
  assert.match(
    errorsFor((d) => (d.jira_self = 'https://x.example/browse/A-1'))[0],
    /jira_self must be/
  );
  const d = example();
  delete d.jira_base;
  d.jira_self = 'https://issue.example/rest/api/2/issue/9';
  d.jira_base = generate.resolveJiraBase(d, {}, {});
  assert.ok(links(allRequests(d)).includes('https://issue.example/browse/TPMO-1270'));
});

test('validateData rejects a jira_base that is not http(s) and a logo_url that is not https', () => {
  assert.match(errorsFor((d) => (d.jira_base = 'jira.example.com'))[0], /jira_base must be/);
  assert.match(errorsFor((d) => (d.jira_base = 'ftp://jira.example.com'))[0], /jira_base must be/);
  assert.match(errorsFor((d) => (d.logo_url = 'logo.png'))[0], /logo_url must be/);
  assert.match(
    errorsFor((d) => (d.logo_url = 'http://assets.example/logo.png'))[0],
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
  const root = path.join(__dirname, '..');
  const files = [
    'scripts/slides_requests.js',
    'scripts/slides_api.js',
    'scripts/sprint_tools.py',
    'assets/example_slide.json',
    'references/slide_json.md',
    'SKILL.md',
  ];
  for (const f of files) {
    assert.doesNotMatch(
      fs.readFileSync(path.join(root, f), 'utf8'),
      /(?<!@)workiva\.(net|com)/i,
      f
    );
  }
});

test('the skill ships no PptxGenJS, JSZip, or PPTX tooling', () => {
  const root = path.join(__dirname, '..');
  assert.ok(!fs.existsSync(path.join(root, 'references/vendor')));
  assert.ok(!fs.existsSync(path.join(root, 'vendor-manifest.json')));
  for (const f of ['scripts/slides_requests.js', 'scripts/slides_api.js']) {
    assert.doesNotMatch(fs.readFileSync(path.join(root, f), 'utf8'), /pptxgen|jszip|\.pptx/i, f);
  }
});

test('notes ride in the plan, not in the batch', (t) => {
  const dir = path.join(tmpDir(t), 'out');
  const plan = generate.buildPlan(example(), dir);
  assert.equal(plan.slides[0].notes, example().notes);
  assert.ok(!fs.readFileSync(path.join(dir, 'batch-01.json'), 'utf8').includes(example().notes));
});

test('buildPlan resolves the Jira base from its args and environment', (t) => {
  const dir = path.join(tmpDir(t), 'out');
  const data = example();
  delete data.jira_base;
  generate.buildPlan(data, dir, { jiraBase: 'https://cli.example' }, {});
  const batch = fs.readFileSync(path.join(dir, 'batch-01.json'), 'utf8');
  assert.match(batch, /https:\/\/cli\.example\/browse\//);
});

test('a logo_url becomes an image; without one the slide gets a text wordmark', () => {
  const withLogo = example();
  withLogo.logo_url = 'https://assets.example/logo.png';
  const images = allRequests(withLogo).filter((r) => r.createImage);
  assert.equal(images.length, 1);
  assert.equal(images[0].createImage.url, 'https://assets.example/logo.png');
  assert.equal(allRequests(example()).filter((r) => r.createImage).length, 0);
  assert.ok(inserted(allRequests(example())).includes('workiva'));
});

test('progress text and bar follow done and total', () => {
  const data = example();
  data.goals[0].done = 3;
  data.goals[0].total = 4;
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
    errorsFor((d) => (d.goals[0].status = 'green')).join('\n'),
    /goals\[1\]\.status must be one of met, partial, missed/
  );
});

test('validateData names each missing required field', () => {
  const cases = [
    [(d) => delete d.team, 'team is required'],
    [(d) => delete d.sprint.name, 'sprint.name is required'],
    [(d) => delete d.anchor.title, 'anchor.title is required'],
    [(d) => delete d.goals[0].goal, 'goals[1].goal is required'],
    [(d) => delete d.goals[0].result, 'goals[1].result is required'],
    [(d) => (d.team = '  '), 'team is required'],
  ];
  for (const [mutate, message] of cases) {
    assert.ok(
      errorsFor(mutate).some((e) => e.includes(message)),
      message
    );
  }
  assert.deepEqual(generate.validateData(null).length, 1);
  assert.ok(errorsFor((d) => delete d.sprint).some((e) => e.includes('sprint.name is required')));
});

test('validateData checks the optional parent, l2 and l1 blocks when they are there', () => {
  const cases = [
    [(d) => (d.anchor.parent = { key: 'TPMO-1' }), 'anchor.parent.name is required'],
    [(d) => (d.anchor.parent = 'TPMO-1'), 'anchor.parent must be an object'],
    [(d) => (d.goals[0].l2 = { name: 'Capability' }), 'goals[1].l2.key is required'],
    [(d) => (d.goals[0].l1 = { key: 'TPMO-1', name: '' }), 'goals[1].l1.name is required'],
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
      d.goals[0].l2 = null;
      delete d.goals[0].l1;
    }),
    []
  );
});

test('validateData reports every problem at once', () => {
  const errors = errorsFor((d) => {
    delete d.team;
    delete d.anchor.title;
    d.goals[1].status = 'green';
  });
  assert.equal(errors.length, 3);
});

test('validateData rejects an unknown anchor level', () => {
  assert.match(errorsFor((d) => (d.anchor.level = 'L3')).join('\n'), /anchor\.level/);
});

test('validateData rejects a result over 110 characters', () => {
  const errors = errorsFor((d) => (d.goals[0].result = 'x '.repeat(56)));
  assert.match(errors.join('\n'), /goals\[1\]\.result is 112 characters; keep it to 110/);
  assert.deepEqual(
    errorsFor((d) => (d.goals[0].result = 'ok '.repeat(36) + 'ok')),
    []
  );
});

test('validateData rejects non-numeric or negative progress counts', () => {
  assert.match(errorsFor((d) => (d.goals[0].total = '7')).join('\n'), /goals\[1\]\.total/);
  assert.match(errorsFor((d) => (d.goals[0].done = -1)).join('\n'), /goals\[1\]\.done/);
});

test('validateData rejects text that cannot fit its card', () => {
  const errors = errorsFor((d) => {
    d.goals = [0, 1, 2, 3].map(() => ({ ...d.goals[0] }));
    d.goals[2].goal = 'A very long sprint goal. '.repeat(20);
  });
  assert.match(errors.join('\n'), /goal 3's goal does not fit its card at 10pt/);
});

test('fitPt shrinks long text and keeps short text at the maximum', () => {
  assert.equal(generate.fitPt('Short goal', 3.0, 1.5, 16, 10), 16);
  assert.ok(generate.fitPt('word '.repeat(80), 3.0, 1.0, 16, 10) < 16);
});

test('chipText colours an unlinked goal and prefixes the L1 on the team level', () => {
  assert.equal(generate.chipText({}, 'L1').label, 'Not linked to an L2');
  const goal = { l2: { key: 'TPMO-9', name: 'Cap' }, l1: { key: 'TPMO-1', name: 'Init' } };
  assert.equal(generate.chipText(goal, 'L1').label, 'TPMO-9  ·  Cap');
  assert.equal(generate.chipText(goal, 'team').label, 'Init  ›  TPMO-9  ·  Cap');
});

test('parseArgs requires --data and --out-dir', () => {
  assert.equal(generate.parseArgs(['--data', 'a.json', '--out-dir', 'out']).errors.length, 0);
  assert.match(generate.parseArgs([]).errors[0], /--data is required/);
  assert.match(generate.parseArgs(['--data']).errors[0], /needs a value/);
  assert.match(generate.parseArgs(['--data', 'a.json']).errors[0], /--out-dir is required/);
  assert.match(generate.parseArgs(['--nope']).errors[0], /unknown argument/);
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
  assert.match(generate.parseArgs(['--data', 'a.json', '--jira-base']).errors[0], /needs a value/);
});

function runCli(t, extraArgs, extraEnv, mutate) {
  const dir = tmpDir(t);
  const data = example();
  mutate(data);
  const dataPath = path.join(dir, 'slide.json');
  fs.writeFileSync(dataPath, JSON.stringify(data));
  const outDir = path.join(dir, 'out');
  const env = { ...process.env, JIRA_BASE_URL: '', ...extraEnv };
  const result = spawnSync(
    'node',
    [SCRIPT, '--data', dataPath, '--out-dir', outDir, ...extraArgs],
    {
      encoding: 'utf8',
      env,
    }
  );
  return { result, outDir };
}

test('CLI takes the Jira base from --jira-base or JIRA_BASE_URL, and none means no links', (t) => {
  const noBase = (d) => delete d.jira_base;
  const batchOf = ({ result, outDir }) => {
    assert.equal(result.status, 0, result.stderr);
    return fs.readFileSync(path.join(outDir, 'batch-01.json'), 'utf8');
  };
  assert.match(
    batchOf(runCli(t, ['--jira-base', 'https://cli.example'], {}, noBase)),
    /https:\/\/cli\.example\/browse\/TPMO-1401/
  );
  assert.match(
    batchOf(runCli(t, [], { JIRA_BASE_URL: 'https://env.example' }, noBase)),
    /https:\/\/env\.example\/browse\/TPMO-1401/
  );
  assert.doesNotMatch(batchOf(runCli(t, [], {}, noBase)), /\/browse\//);
});

test('CLI treats a blank jira_base as unset instead of failing validation', (t) => {
  const blank = (d) => (d.jira_base = '   ');
  const plain = runCli(t, [], {}, blank);
  assert.equal(plain.result.status, 0, plain.result.stderr);
  assert.doesNotMatch(
    fs.readFileSync(path.join(plain.outDir, 'batch-01.json'), 'utf8'),
    /\/browse\//
  );
  const viaEnv = runCli(t, [], { JIRA_BASE_URL: 'https://env.example' }, blank);
  assert.equal(viaEnv.result.status, 0, viaEnv.result.stderr);
  assert.match(
    fs.readFileSync(path.join(viaEnv.outDir, 'batch-01.json'), 'utf8'),
    /https:\/\/env\.example\/browse\/TPMO-1401/
  );
});

test('CLI writes plan.json and one batch file that is a bare requests array', (t) => {
  const { result, outDir } = runCli(t, [], {}, () => {});
  assert.equal(result.status, 0, result.stderr);
  const plan = JSON.parse(fs.readFileSync(path.join(outDir, 'plan.json'), 'utf8'));
  assert.equal(plan.slideCount, 1);
  assert.equal(plan.slides[0].batch, 'batch-01.json');
  const batch = JSON.parse(fs.readFileSync(path.join(outDir, 'batch-01.json'), 'utf8'));
  assert.ok(Array.isArray(batch));
  assert.equal(plan.slides[0].requests, batch.length);
});

test('CLI exits 1, names every problem, and writes nothing on invalid data', (t) => {
  const { result, outDir } = runCli(t, [], {}, (d) => {
    delete d.team;
    d.goals[0].status = 'green';
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /team is required/);
  assert.match(result.stderr, /goals\[1\]\.status/);
  assert.match(result.stderr, /no batch was written/);
  assert.ok(!fs.existsSync(outDir));
});

test('CLI reports unreadable and malformed data files', (t) => {
  const dir = tmpDir(t);
  const missing = spawnSync(
    'node',
    [SCRIPT, '--data', path.join(dir, 'nope.json'), '--out-dir', dir],
    {
      encoding: 'utf8',
    }
  );
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /cannot read data file/);
  const bad = path.join(dir, 'bad.json');
  fs.writeFileSync(bad, '{not json');
  const malformed = spawnSync('node', [SCRIPT, '--data', bad, '--out-dir', dir], {
    encoding: 'utf8',
  });
  assert.equal(malformed.status, 1);
  assert.match(malformed.stderr, /not valid JSON/);
});
