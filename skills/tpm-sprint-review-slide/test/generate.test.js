const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const generate = require('../scripts/generate.js');
const JSZip = require('../references/vendor/pptxgenjs/jszip.min.js');

const EXAMPLE = path.join(__dirname, '../references/example_slide.json');
const SCRIPT = path.join(__dirname, '../scripts/generate.js');

function example() {
  return JSON.parse(fs.readFileSync(EXAMPLE, 'utf8'));
}

function tmpDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sprint-slide-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

async function build(data, outPath, options) {
  return generate.writeSlide(
    data,
    outPath,
    require('../references/vendor/pptxgenjs/pptxgen.cjs.js'),
    options
  );
}

async function readPackage(file) {
  const zip = await JSZip.loadAsync(fs.readFileSync(file));
  return {
    zip,
    slides: Object.keys(zip.files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)),
    xml: (name) => zip.file(name).async('string'),
  };
}

// Text of each text box on slide 1, in drawing order.
async function slideTexts(file) {
  const pkg = await readPackage(file);
  assert.equal(pkg.slides.length, 1);
  const xml = await pkg.xml(pkg.slides[0]);
  return [...xml.matchAll(/<p:sp>[\s\S]*?<\/p:sp>/g)]
    .map((sp) =>
      [...sp[0].matchAll(/<a:p>[\s\S]*?<\/a:p>/g)]
        .map((p) => [...p[0].matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((t) => t[1]).join(''))
        .join('\n')
    )
    .filter(Boolean)
    .map((text) => text.replaceAll('&amp;', '&'));
}

function errorsFor(mutate) {
  const data = example();
  mutate(data);
  return generate.validateData(data);
}

test('generate.js requires the vendored pptxgenjs CJS, not the npm package or another skill', () => {
  const src = fs.readFileSync(SCRIPT, 'utf8');
  assert.match(src, /require\('\.\.\/references\/vendor\/pptxgenjs\/pptxgen\.cjs\.js'\)/);
  assert.doesNotMatch(src, /require\(['"]pptxgenjs['"]\)/);
  assert.doesNotMatch(src, /tpm-initiative-(report|review)/);
});

test('the example slide data is valid', () => {
  assert.deepEqual(generate.validateData(example()), []);
});

test('example builds one slide with every goal, the anchor, and each status pill', async (t) => {
  const out = path.join(tmpDir(t), 'slide.pptx');
  await build(example(), out);
  const texts = (await slideTexts(out)).join('\n');
  for (const goal of example().goals) {
    assert.ok(texts.includes(`Sprint Goal: ${goal.goal}`), goal.goal);
    assert.ok(texts.includes(`Result: ${goal.result}`), goal.result);
  }
  assert.ok(texts.includes('Builder Data Hub'));
  assert.ok(texts.includes('NOT MET'));
});

test('L2 chips show only when the anchor is not an L2', async (t) => {
  const dir = tmpDir(t);
  const chip = 'TPMO-1401  ·  Builder Data Hub';
  await build(example(), path.join(dir, 'l2.pptx'));
  assert.ok(!(await slideTexts(path.join(dir, 'l2.pptx'))).includes(chip));

  const data = example();
  data.anchor.level = 'L1';
  data.goals[0].l2 = null;
  await build(data, path.join(dir, 'l1.pptx'));
  const texts = await slideTexts(path.join(dir, 'l1.pptx'));
  assert.ok(texts.includes(chip));
  assert.ok(texts.includes('Not linked to an L2'));
});

test('the L2 chip is not a link, but the anchor keys are', async (t) => {
  const out = path.join(tmpDir(t), 'slide.pptx');
  const data = example();
  data.anchor.level = 'L1';
  await build(data, out);
  const pkg = await readPackage(out);
  const xml = await pkg.xml(pkg.slides[0]);
  const chip = [...xml.matchAll(/<p:sp>[\s\S]*?<\/p:sp>/g)].find((sp) =>
    sp[0].includes('TPMO-1401  ·  Builder Data Hub')
  );
  assert.ok(chip);
  assert.doesNotMatch(chip[0], /hlinkClick/);
  const rels = await pkg.xml('ppt/slides/_rels/slide1.xml.rels');
  assert.match(rels, /https:\/\/jira\.example\.com\/browse\/TPMO-1270/);
  assert.match(rels, /https:\/\/jira\.example\.com\/browse\/TPMO-1401/);
});

test('jira_base sets the link target', async (t) => {
  const out = path.join(tmpDir(t), 'slide.pptx');
  const data = example();
  data.jira_base = 'https://jira.other.example/';
  await build(data, out);
  const rels = await (await readPackage(out)).xml('ppt/slides/_rels/slide1.xml.rels');
  assert.match(rels, /https:\/\/jira\.other\.example\/browse\/TPMO-1401/);
});

test('without a Jira base the keys render as plain text and no link is written', async (t) => {
  const out = path.join(tmpDir(t), 'slide.pptx');
  const data = example();
  delete data.jira_base;
  await build(data, out);
  const pkg = await readPackage(out);
  const xml = await pkg.xml(pkg.slides[0]);
  assert.doesNotMatch(xml, /hlinkClick/);
  assert.match(xml, /TPMO-1270/);
  assert.match(xml, /TPMO-1401/);
  const rels = await pkg.xml('ppt/slides/_rels/slide1.xml.rels');
  assert.doesNotMatch(rels, /\/browse\//);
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

test('validateData rejects a jira_base that is not an http(s) URL', () => {
  assert.match(errorsFor((d) => (d.jira_base = 'jira.example.com'))[0], /jira_base must be/);
  assert.match(errorsFor((d) => (d.jira_base = 'ftp://jira.example.com'))[0], /jira_base must be/);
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
    'scripts/generate.js',
    'scripts/sprint_tools.py',
    'scripts/upload_to_drive.py',
    'references/example_slide.json',
    'references/slide_json.md',
  ];
  for (const f of files) {
    assert.doesNotMatch(fs.readFileSync(path.join(root, f), 'utf8'), /workiva\.(net|com)/i, f);
  }
});

test('theme link colour is white so links read on the dark panel in Google Slides', async (t) => {
  const out = path.join(tmpDir(t), 'slide.pptx');
  await build(example(), out);
  const theme = await (await readPackage(out)).xml('ppt/theme/theme1.xml');
  assert.match(theme, /<a:hlink><a:srgbClr val="FFFFFF"\/><\/a:hlink>/);
  assert.match(theme, /<a:folHlink><a:srgbClr val="FFFFFF"\/><\/a:folHlink>/);
});

test('every paragraph carries at most one paragraph-properties element', async (t) => {
  const out = path.join(tmpDir(t), 'slide.pptx');
  await build(example(), out);
  const pkg = await readPackage(out);
  const xml = await pkg.xml(pkg.slides[0]);
  const paras = [...xml.matchAll(/<a:p>[\s\S]*?<\/a:p>/g)];
  assert.ok(paras.length > 10);
  for (const [para] of paras) {
    assert.ok((para.match(/<a:pPr\b/g) || []).length <= 1, para.slice(0, 200));
  }
});

test('dedupeParagraphProps keeps the first element of each paragraph only', () => {
  const xml =
    '<a:p><a:pPr a="1"><a:buNone/></a:pPr><a:r>x</a:r><a:pPr a="2"><a:buNone/></a:pPr><a:r>y</a:r></a:p>' +
    '<a:p><a:pPr b="1"/><a:r>z</a:r></a:p>';
  assert.equal(
    generate.dedupeParagraphProps(xml),
    '<a:p><a:pPr a="1"><a:buNone/></a:pPr><a:r>x</a:r><a:r>y</a:r></a:p><a:p><a:pPr b="1"/><a:r>z</a:r></a:p>'
  );
});

test('notes land in the notes slide', async (t) => {
  const out = path.join(tmpDir(t), 'slide.pptx');
  const data = example();
  data.notes = 'Keys: TPMO-1 and TPMO-2';
  await build(data, out);
  const pkg = await readPackage(out);
  const notes = Object.keys(pkg.zip.files).find((n) =>
    /^ppt\/notesSlides\/notesSlide\d+\.xml$/.test(n)
  );
  assert.ok(notes, 'no notes slide');
  assert.match(await pkg.xml(notes), /Keys: TPMO-1 and TPMO-2/);
});

test('the logo is embedded with its own aspect ratio, and a missing logo warns', async (t) => {
  const dir = tmpDir(t);
  const withLogo = await build(example(), path.join(dir, 'a.pptx'));
  assert.deepEqual(withLogo.warnings, []);
  const pkg = await readPackage(path.join(dir, 'a.pptx'));
  assert.ok(Object.keys(pkg.zip.files).some((n) => /^ppt\/media\/.*\.png$/.test(n)));
  const size = generate.pngSize(path.join(__dirname, '../references/workiva_logo_steel.png'));
  const xml = await pkg.xml(pkg.slides[0]);
  const ext = xml.match(/<p:pic>[\s\S]*?<a:ext cx="(\d+)" cy="(\d+)"/);
  assert.ok(Math.abs(ext[1] / ext[2] - size.w / size.h) < 0.01);

  const missing = await build(example(), path.join(dir, 'b.pptx'), {
    logo: path.join(dir, 'none.png'),
  });
  assert.match(missing.warnings.join('\n'), /logo not found/);
  const bare = await readPackage(path.join(dir, 'b.pptx'));
  assert.ok(!Object.keys(bare.zip.files).some((n) => /^ppt\/media\/.+/.test(n)));
});

test('progress text and bar follow done and total', async (t) => {
  const out = path.join(tmpDir(t), 'slide.pptx');
  const data = example();
  data.goals[0].done = 3.5;
  data.goals[0].total = 7;
  await build(data, out);
  assert.ok((await slideTexts(out)).includes('3.5 of 7 tickets done'));
});

test('a goal with no total shows no progress text', async (t) => {
  const out = path.join(tmpDir(t), 'slide.pptx');
  const data = example();
  delete data.goals[0].total;
  delete data.goals[0].done;
  await build(data, out);
  const texts = await slideTexts(out);
  assert.equal(texts.filter((x) => /tickets done/.test(x)).length, data.goals.length - 1);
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
  // Absent or null still means "not shown" (null l2 is the "Not linked to an L2" chip).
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

test('parseArgs requires --data and a .pptx output', () => {
  assert.equal(generate.parseArgs(['--data', 'a.json']).errors.length, 0);
  assert.match(generate.parseArgs([]).errors[0], /--data is required/);
  assert.match(generate.parseArgs(['--data']).errors[0], /needs a value/);
  assert.match(generate.parseArgs(['--data', 'a.json', '--out', 'x.txt']).errors[0], /\.pptx/);
  assert.match(generate.parseArgs(['--nope']).errors[0], /unknown argument/);
});

test('parseArgs reads --jira-base and requires a value', () => {
  const args = generate.parseArgs(['--data', 'a.json', '--jira-base', 'https://j.example']);
  assert.equal(args.jiraBase, 'https://j.example');
  assert.deepEqual(args.errors, []);
  assert.equal(generate.parseArgs(['--data', 'a.json']).jiraBase, null);
  assert.match(generate.parseArgs(['--data', 'a.json', '--jira-base']).errors[0], /needs a value/);
});

function cliRelsFor(t, extraArgs, extraEnv, mutate) {
  const dir = tmpDir(t);
  const data = example();
  mutate(data);
  const dataPath = path.join(dir, 'slide.json');
  fs.writeFileSync(dataPath, JSON.stringify(data));
  const out = path.join(dir, 'slide.pptx');
  const env = { ...process.env, JIRA_BASE_URL: '', ...extraEnv };
  const result = spawnSync('node', [SCRIPT, '--data', dataPath, '--out', out, ...extraArgs], {
    encoding: 'utf8',
    env,
  });
  assert.equal(result.status, 0, result.stderr);
  return readPackage(out).then((pkg) => pkg.xml('ppt/slides/_rels/slide1.xml.rels'));
}

test('CLI takes the Jira base from --jira-base or JIRA_BASE_URL, and none means no links', async (t) => {
  const noBase = (d) => delete d.jira_base;
  assert.match(
    await cliRelsFor(t, ['--jira-base', 'https://cli.example'], {}, noBase),
    /https:\/\/cli\.example\/browse\/TPMO-1401/
  );
  assert.match(
    await cliRelsFor(t, [], { JIRA_BASE_URL: 'https://env.example' }, noBase),
    /https:\/\/env\.example\/browse\/TPMO-1401/
  );
  assert.doesNotMatch(await cliRelsFor(t, [], {}, noBase), /\/browse\//);
});

test('CLI writes the slide and prints its path', (t) => {
  const dir = tmpDir(t);
  const out = path.join(dir, 'nested', 'slide.pptx');
  const result = spawnSync('node', [SCRIPT, '--data', EXAMPLE, '--out', out], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), fs.realpathSync(out));
  assert.ok(fs.statSync(out).size > 10000);
});

test('CLI exits 1, names every problem, and writes nothing on invalid data', (t) => {
  const dir = tmpDir(t);
  const bad = example();
  delete bad.team;
  bad.goals[0].status = 'green';
  const dataPath = path.join(dir, 'bad.json');
  fs.writeFileSync(dataPath, JSON.stringify(bad));
  const out = path.join(dir, 'bad.pptx');
  const result = spawnSync('node', [SCRIPT, '--data', dataPath, '--out', out], {
    encoding: 'utf8',
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /team is required/);
  assert.match(result.stderr, /goals\[1\]\.status/);
  assert.match(result.stderr, /no slide was written/);
  assert.equal(fs.existsSync(out), false);
});

test('CLI reports unreadable and malformed data files', (t) => {
  const dir = tmpDir(t);
  const missing = spawnSync('node', [SCRIPT, '--data', path.join(dir, 'nope.json')], {
    encoding: 'utf8',
  });
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /cannot read data file/);
  const broken = path.join(dir, 'broken.json');
  fs.writeFileSync(broken, '{not json');
  const result = spawnSync('node', [SCRIPT, '--data', broken], { encoding: 'utf8', cwd: dir });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /is not valid JSON/);
});
