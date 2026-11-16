const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const extractJira = require('../scripts/extract_jira.js');
const generate = require('../scripts/slides_requests.js');

const SCRIPT = path.join(__dirname, '../scripts/extract_jira.js');
const FIXTURES = path.join(__dirname, 'fixtures');
const FILES = ['jira_initiatives.json', 'jira_epics.json'].map((f) => path.join(FIXTURES, f));
const FIELDS = { next: 'customfield_40001' };

function run(opts = {}) {
  return extractJira.extract({
    keys: ['TPMO-1001', 'TPMO-1002'],
    pulledAt: '2026-11-04',
    files: FILES,
    fields: FIELDS,
    ...opts,
  });
}

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'extract-jira-'));
}

test('extract keeps the named initiatives in order and L2 Epics in Jira link order', () => {
  const data = run();
  assert.equal(data.pulledAt, '2026-11-04');
  assert.deepEqual(
    data.initiatives.map((i) => i.key),
    ['TPMO-1001', 'TPMO-1002']
  );
  assert.deepEqual(
    data.initiatives[0].capabilities.map((c) => c.key),
    ['TPMO-1101', 'TPMO-1102', 'TPMO-1103']
  );
  assert.deepEqual(data.initiatives[1].capabilities, []);
  assert.deepEqual(
    run({ keys: ['TPMO-1002', 'TPMO-1001'] }).initiatives.map((i) => i.key),
    ['TPMO-1002', 'TPMO-1001']
  );
  assert.deepEqual(generate.validateData(data), []);
});

test('extract reads L1 fields, the TPM Lead and Vision sections, and stored health', () => {
  const [a, b] = run().initiatives;
  assert.equal(a.name, 'Unified Evidence Workspace');
  assert.equal(a.status, 'In Progress');
  assert.equal(a.assignee, 'Avery Example');
  assert.equal(a.tpmLead, 'Jordan Sample');
  assert.equal(a.rag, 'At Risk (Yellow)');
  assert.match(a.vision, /^One place where control owners/);
  assert.match(a.vision, /\* Faster review cycles$/);
  assert.equal(b.assignee, null);
  assert.equal(b.rag, 'N/A');
  assert.equal(b.vision, null);
});

test('extract reads each L2: Status Update and its bracketed date, sections, leads, dates', () => {
  const [inbox, library, signoff] = run().initiatives[0].capabilities;
  assert.deepEqual(inbox, {
    key: 'TPMO-1101',
    name: 'Evidence Request Inbox',
    status: 'In Progress',
    assignee: 'Riley Example',
    rag: 'On Track (Green)',
    statusUpdate:
      '[10/27/2026] Beta cohort of 12 customers onboarded. *Bulk reassign* shipped behind a flag; next step is the reviewer queue.',
    statusUpdateDate: '10/27/2026',
    risks: 'Search latency above target for workspaces with more than 50k requests.',
    blockers: null,
    leads: { engineering: 'Casey Example', product: 'Morgan Example', ux: 'Taylor Example' },
    milestones: { eap: '2026-11-16', ga: '2027-02-01', next: null },
    sharedWith: [],
  });
  assert.equal(library.risks, null);
  assert.equal(library.blockers, null);
  assert.equal(library.rag, null);
  assert.equal(library.statusUpdate, null);
  assert.equal(library.statusUpdateDate, null);
  assert.deepEqual(library.sharedWith, ['TPMO-1003']);
  assert.equal(signoff.statusUpdateDate, null);
  assert.equal(signoff.leads.engineering, 'Drew Example');
  assert.equal(signoff.milestones.next, 'Design review 2026-11-20');
  assert.match(signoff.blockers, /TPMO-1201/);
});

test('an empty EAP or GA field falls back to a date in the description section', () => {
  const signoff = run().initiatives[0].capabilities[2];
  assert.equal(signoff.milestones.eap, '2026-12-01');
  assert.equal(signoff.milestones.ga, null);
  const inbox = run().initiatives[0].capabilities[0];
  assert.equal(inbox.milestones.eap, '2026-11-16');
  const desc = 'h2. EAP Date\n11/16/2026\nh2. GA Date\nTBD';
  assert.equal(extractJira.dateSection(desc, ['EAP Date']), '11/16/2026');
  assert.equal(extractJira.dateSection(desc, ['GA Date']), null);
});

test('a description EAP or GA section may hold a month-name date or a quarter', () => {
  const read = (text) =>
    extractJira.dateSection(`h2. EAP Date\n${text}\nh2. GA Date\nx`, ['EAP Date'], '2026-11-16');
  assert.equal(read('Nov 15, 2026'), 'Nov 15, 2026');
  assert.equal(read('Nov 15'), 'Nov 15');
  assert.equal(read('November 15 2026'), 'November 15 2026');
  assert.equal(read('2026-Q4'), '2026-Q4');
  assert.equal(read('Q4 2026'), 'Q4 2026');
  assert.equal(read('2026-11-15'), '2026-11-15');
  ['Yes', 'No', 'TBD', 'N/A', 'November 2026', 'Yes - Q3', 'Nov 31, 2026'].forEach((text) =>
    assert.equal(read(text), null, text)
  );
  const bare = 'h2. EAP Date\nNov 15';
  assert.equal(extractJira.dateSection(bare, ['EAP Date']), null);
});

test('retired headings sync with the Jira templates and name the fix', () => {
  const titles = (desc, level) => extractJira.retiredHeadings(desc, level).map((r) => r.old);
  const l1 =
    'h2. Product Manager\nx\nh2. Demos\nx\nh2. Product Brief\nx\nh2. Prototypes\nx\nh2. Launch\nh3. PMM Lead\nx';
  assert.deepEqual(titles(l1, 'L1'), [
    'Product Manager',
    'Demos',
    'Product Brief',
    'Prototypes',
    'Launch',
  ]);
  assert.deepEqual(titles('h2. Launch (yes/no)\nYes\nh2. PMM Lead\nx', 'L1'), [
    'Launch (yes/no)',
    'PMM Lead',
  ]);
  assert.deepEqual(titles('h2. Beta\nx\nh2. Launch\nx\nh2. Product Manager\nx', 'L2'), [
    'Launch',
    'Beta',
  ]);
  const warnings = [];
  const issue = { key: 'TPMO-9', fields: { description: 'h2. Launch\nx\nh2. Demos\nx' } };
  extractJira.warnRetired(issue, 'L1', (m) => warnings.push(m));
  assert.deepEqual(warnings, [
    'TPMO-9 uses the retired heading "Demos"; rename it to "Vision Demo"',
    'TPMO-9 uses the retired heading "Launch"; remove the Launch block',
  ]);
});

test('retired headings are never read and are reported as warnings', () => {
  const signoff = run().initiatives[0].capabilities[2];
  assert.equal(signoff.leads.ux, null);
  const warnings = [];
  run({ onWarning: (m) => warnings.push(m) });
  assert.deepEqual(warnings, [
    'TPMO-1103 uses the retired heading "UX Lead"; rename it to "UXD Lead"',
  ]);
  const desc = 'h2. PMO Lead\nJordan\nh2. Engineering Manager\nCasey\nh2. EAP (yes/no)\nYes';
  assert.deepEqual(
    extractJira.retiredHeadings(desc, 'L1').map((r) => r.old),
    ['PMO Lead', 'Engineering Manager']
  );
  assert.deepEqual(
    extractJira.retiredHeadings(desc, 'L2').map((r) => r.old),
    ['PMO Lead', 'Engineering Manager', 'EAP (yes/no)']
  );
  assert.deepEqual(extractJira.retiredHeadings(null, 'L1'), []);
});

test('Next Milestone is read only when --fields names its id', () => {
  const signoff = run({ fields: {} }).initiatives[0].capabilities[2];
  assert.equal(signoff.milestones.next, null);
});

test('extract stops on a missing initiative, a non-Initiative key, or missing L2s', () => {
  assert.throws(
    () => run({ keys: ['TPMO-1001', 'TPMO-4040'] }),
    (err) => err.code === 3 && /TPMO-4040/.test(err.message)
  );
  assert.throws(
    () => run({ keys: ['TPMO-1101'] }),
    (err) => err.code === 2 && /TPMO-1101 is a Epic, not an Initiative/.test(err.message)
  );
  assert.throws(
    () => run({ files: [FILES[0]] }),
    (err) => err.code === 3 && err.message.endsWith('TPMO-1101 TPMO-1102 TPMO-1103')
  );
});

test('extract says when missing L2s came back as errors', () => {
  const dir = tmpDir();
  try {
    const epics = JSON.parse(fs.readFileSync(FILES[1], 'utf8'));
    epics.results[1] = {
      success: false,
      item_id: 'TPMO-1102',
      error: 'Jira authentication failed',
    };
    const file = path.join(dir, 'epics.json');
    fs.writeFileSync(file, JSON.stringify(epics));
    assert.throws(
      () => run({ files: [FILES[0], file] }),
      (err) => err.code === 3 && /came back as errors.*TPMO-1102$/.test(err.message)
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function withBareInwardIssues(dir, keys) {
  const initiatives = JSON.parse(fs.readFileSync(FILES[0], 'utf8'));
  initiatives.results.forEach((result) =>
    result.data.fields.issuelinks.forEach((link) => {
      if (link.inwardIssue && keys.includes(link.inwardIssue.key)) delete link.inwardIssue.fields;
    })
  );
  const file = path.join(dir, 'initiatives.json');
  fs.writeFileSync(file, JSON.stringify(initiatives));
  return file;
}

test('an L2 link whose inwardIssue has no issuetype is kept and its type read from the fetched issue', () => {
  const dir = tmpDir();
  try {
    const bare = withBareInwardIssues(dir, ['TPMO-1101', 'TPMO-1102', 'TPMO-1103']);
    const data = run({ files: [bare, FILES[1]] });
    assert.deepEqual(
      data.initiatives[0].capabilities.map((c) => c.key),
      ['TPMO-1101', 'TPMO-1102', 'TPMO-1103']
    );
    assert.throws(
      () => run({ files: [bare] }),
      (err) => err.code === 3 && err.message.endsWith('TPMO-1101 TPMO-1102 TPMO-1103')
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a linked issue with no issuetype is dropped once its fetched type is not an Epic', () => {
  const dir = tmpDir();
  try {
    const bare = withBareInwardIssues(dir, ['TPMO-1950']);
    assert.throws(
      () => run({ files: [bare, FILES[1]] }),
      (err) => err.code === 3 && err.message.endsWith('TPMO-1950')
    );
    const story = path.join(dir, 'story.json');
    const epics = JSON.parse(fs.readFileSync(FILES[1], 'utf8'));
    const fetched = JSON.parse(JSON.stringify(epics.results[0]));
    fetched.item_id = fetched.data.key = 'TPMO-1950';
    fetched.data.fields.issuetype = { name: 'Story' };
    fs.writeFileSync(story, JSON.stringify({ results: [fetched] }));
    const data = run({ files: [bare, FILES[1], story] });
    assert.deepEqual(
      data.initiatives[0].capabilities.map((c) => c.key),
      ['TPMO-1101', 'TPMO-1102', 'TPMO-1103']
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a shared link with no issuetype takes its type from the fetched issue, else warns', () => {
  const dir = tmpDir();
  try {
    const epics = JSON.parse(fs.readFileSync(FILES[1], 'utf8'));
    epics.results.forEach((result) =>
      result.data.fields.issuelinks.forEach((link) => {
        if (link.outwardIssue && link.outwardIssue.key === 'TPMO-1003')
          delete link.outwardIssue.fields;
      })
    );
    const file = path.join(dir, 'epics.json');
    fs.writeFileSync(file, JSON.stringify(epics));
    const warnings = [];
    const data = run({ files: [FILES[0], file], onWarning: (m) => warnings.push(m) });
    assert.deepEqual(data.initiatives[0].capabilities[1].sharedWith, []);
    assert.ok(
      warnings.includes(
        'TPMO-1102 links out to TPMO-1003 with no issue type, so it is not marked SHARED; include TPMO-1003 in the fetch to check'
      ),
      warnings.join('\n')
    );
    const third = JSON.parse(fs.readFileSync(FILES[0], 'utf8')).results[0];
    const initiative = JSON.parse(JSON.stringify(third));
    initiative.item_id = initiative.data.key = 'TPMO-1003';
    initiative.data.fields.issuelinks = [];
    const extra = path.join(dir, 'third.json');
    fs.writeFileSync(extra, JSON.stringify({ results: [initiative] }));
    const found = run({ files: [FILES[0], file, extra] });
    assert.deepEqual(found.initiatives[0].capabilities[1].sharedWith, ['TPMO-1003']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('section and personSection read headings and panels, and treat placeholders as empty', () => {
  const desc = 'h2. Blockers\n-\nh3. TPM Lead\n\n* *Jordan Sample*\nh2. Vision\nTBD';
  assert.equal(extractJira.section(desc, ['Blockers']), null);
  assert.equal(extractJira.section(desc, ['Vision']), null);
  assert.equal(extractJira.personSection(desc, ['TPM Lead']), 'Jordan Sample');
  assert.equal(
    extractJira.section('{panel:title=Vision|bgColor=#fff}\nShip it.\n{panel}', ['Vision']),
    'Ship it.'
  );
  assert.equal(extractJira.section(null, ['Vision']), null);
  const mixed =
    'h2. elevated risks & issues\nVendor delay.\n{panel:title=Blockers}\nNone\n{panel}\nh2. Vision Demo\nhttps://example.test/demo';
  assert.equal(extractJira.section(mixed, ['Elevated Risks & Issues']), 'Vendor delay.');
  assert.equal(extractJira.section(mixed, ['Elevated Risks']), null);
  assert.equal(extractJira.section(mixed, ['Vision']), null);
  assert.equal(extractJira.section(mixed, ['Blockers']), null);
  assert.equal(extractJira.section('h2. Risks (.*)\nx', ['Risks (.*)']), 'x');
  assert.equal(extractJira.section('h2. Risks abc\nx', ['Risks (.*)']), null);
});

test('section keeps the text around panels instead of dropping it', () => {
  assert.equal(
    extractJira.section(
      'h2. Blockers\n{panel:bgColor=#ffffe0}\nWaiting on the roles API.\n{panel}',
      ['Blockers']
    ),
    'Waiting on the roles API.'
  );
  assert.equal(
    extractJira.section('h2. Blockers\n{panel:title=Detail}\nx\n{panel}\nSecond blocker.', [
      'Blockers',
    ]),
    'Second blocker.'
  );
  assert.equal(
    extractJira.section('h2. Blockers\n{panel:title=Blockers}\nWaiting on X.\n{panel}', [
      'Blockers',
    ]),
    'Waiting on X.'
  );
  assert.equal(
    extractJira.section('h2. Blockers\n\n{panel:title=Blockers}\nNone\n{panel}', ['Blockers']),
    null
  );
});

test('section reads headings inside a titled panel, and a title in any parameter position', () => {
  const team =
    'h2. Vision\nShip it.\n{panel:title=Team}\nh3. TPM Lead\nJane Doe\nh3. Engineering Lead\nBob Lee\n{panel}\nAfter the panel.';
  assert.equal(extractJira.personSection(team, ['TPM Lead']), 'Jane Doe');
  assert.equal(extractJira.personSection(team, ['Engineering Lead']), 'Bob Lee');
  assert.equal(extractJira.section(team, ['Vision']), 'Ship it.\nAfter the panel.');
  assert.deepEqual(
    extractJira
      .retiredHeadings('{panel:title=Team}\nh3. PMO Lead\nJane Doe\n{panel}', 'L1')
      .map((r) => r.old),
    ['PMO Lead']
  );
  const titledLater =
    'h2. Vision\nOur vision.\n{panel:borderStyle=dashed|title=Blockers}\nWaiting on legal.\n{panel}';
  assert.equal(extractJira.section(titledLater, ['Blockers']), 'Waiting on legal.');
  assert.equal(extractJira.section(titledLater, ['Vision']), 'Our vision.');
  assert.equal(
    extractJira.section('h2. Vision\nV. {panel:title=Blockers}B.{panel} After.', ['Blockers']),
    'B.'
  );
});

test('section treats a placeholder as the answer and drops template hint lines', () => {
  assert.equal(
    extractJira.section(
      'h2. Blockers\nNone\nh2. Vision\nV.\n{panel:title=Blockers}\nWaiting on the roles API.\n{panel}',
      ['Blockers']
    ),
    null
  );
  assert.equal(
    extractJira.section(
      'h2. Vision\n{panel:bgColor=#deebff}\n[Describe the end state in 2-4 sentences]\n{panel}',
      ['Vision']
    ),
    null
  );
  assert.equal(
    extractJira.section('h2. Vision\n[Roadmap|https://example.test/roadmap]', ['Vision']),
    '[Roadmap|https://example.test/roadmap]'
  );
  assert.equal(extractJira.personSection('h2. TPM Lead\n[~jane.doe]', ['TPM Lead']), '[~jane.doe]');
  ['[TPMO-1234]', '[https://example.test/x]'].forEach((link) => {
    assert.equal(extractJira.section(`h2. Blockers\n${link}`, ['Blockers']), link);
    assert.equal(
      extractJira.section(`h2. Risks\nWaiting on:\n${link}\n[Describe the risk]`, ['Risks']),
      `Waiting on:\n${link}`
    );
  });
});

test('section reads a titled panel opened inside an untitled wrapper panel', () => {
  const wrapped =
    'h2. Vision\nV.\n{panel:bgColor=#eee}\n{panel:title=Blockers}\nWaiting on X.\n{panel}\n{panel}';
  assert.equal(extractJira.section(wrapped, ['Blockers']), 'Waiting on X.');
  assert.equal(extractJira.section(wrapped, ['Vision']), 'V.');
  const around =
    'h2. Vision\nV1.\n{panel}\nV2.\n{panel:title=Blockers}\nB.\n{panel}\nV3.\n{panel}\nV4.';
  assert.equal(extractJira.section(around, ['Blockers']), 'B.');
  assert.equal(extractJira.section(around, ['Vision']), 'V1.\nV2.\nV3.\nV4.');
});

test('section does not nest panels: a bare {panel} closes the open one, without a stray mark', () => {
  const nested =
    'h2. Vision\nV.\n{panel:title=Blockers}\nA\n{panel:bgColor=#fff}\nB\n{panel}\nC\n{panel}';
  assert.equal(extractJira.section(nested, ['Blockers']), 'A\nB');
  assert.equal(extractJira.section(nested, ['Vision']), 'V.\nC');
});

test('display reads user pickers, options, and plain values', () => {
  assert.equal(extractJira.display({ displayName: 'Avery Example' }), 'Avery Example');
  assert.equal(extractJira.display({ value: 'On Track (Green)' }), 'On Track (Green)');
  assert.equal(extractJira.display('  '), null);
  assert.equal(extractJira.display(null), null);
});

test('the CLI writes a data file that slides_requests.js accepts, and exits 1 on bad arguments', () => {
  const dir = tmpDir();
  try {
    const fields = path.join(dir, 'fields.json');
    fs.writeFileSync(fields, JSON.stringify(FIELDS));
    const out = path.join(dir, 'data.json');
    const ok = spawnSync(
      process.execPath,
      [
        SCRIPT,
        '--keys',
        'TPMO-1001,TPMO-1002',
        '--pulled',
        '2026-11-04',
        '--fields',
        fields,
        '--out',
        out,
        ...FILES,
      ],
      { encoding: 'utf8' }
    );
    assert.equal(ok.status, 0, ok.stderr);
    assert.match(ok.stdout, /2 initiatives, 3 capabilities/);
    assert.deepEqual(generate.validateData(JSON.parse(fs.readFileSync(out, 'utf8'))), []);

    const bad = spawnSync(process.execPath, [SCRIPT, '--pulled', '11/04/2026'], {
      encoding: 'utf8',
    });
    assert.equal(bad.status, 1);
    assert.match(bad.stderr, /--keys needs/);
    assert.match(bad.stderr, /--pulled must be YYYY-MM-DD/);

    fs.writeFileSync(fields, JSON.stringify({ health: 'customfield_1' }));
    const unknown = spawnSync(
      process.execPath,
      [
        SCRIPT,
        '--keys',
        'TPMO-1001',
        '--pulled',
        '2026-11-04',
        '--fields',
        fields,
        '--out',
        out,
        ...FILES,
      ],
      { encoding: 'utf8' }
    );
    assert.equal(unknown.status, 2);
    assert.match(unknown.stderr, /unknown names health/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
