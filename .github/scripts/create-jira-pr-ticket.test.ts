import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, mock, test } from 'node:test';

import {
  APP_COMPONENTS,
  ConnectionError,
  FALLBACK_COMPONENT,
  HttpError,
  RequestError,
  RequestTimeout,
  RuntimeError,
  TPMO_BOARD_ID,
  ValueError,
  addIssueToActiveSprint,
  assignTitledTicketIfUnassigned,
  buildIssueSummary,
  buildPrependedTitle,
  changelogMentionsSprint,
  componentNamesForPaths,
  createTpmoTask,
  describeRequestError,
  envFlag,
  issueAlreadyInSprint,
  issueChangelogMentionsSprint,
  issueHasAssignee,
  issueHasBeenInASprint,
  jiraAssigneeSearchQueries,
  main,
  pickActiveSprint,
  pickInProgressTransitionId,
  pickJiraUsername,
  placeIssueOnActiveSprint,
  prTrackingLabel,
  pyRepr,
  repoSlug,
  reportSprintWarning,
  reportTransitionFailure,
  reportUnresolvedAssignee,
  resolveBoardId,
  resolveJiraBaseUrl,
  setIssueComponentsIfEmpty,
  titleHasJiraKey,
  titleUpdateForTicket,
  tpmoKeyInTitle,
  transitionJiraIssueToInProgress,
  tryAddIssueToActiveSprint,
  withFetch,
  workEmailsFromCommits,
} from './create-jira-pr-ticket.ts';
import {
  bodyOf,
  capture,
  FakeFetch,
  withEnv,
  type RecordedRequest,
  type Reply,
} from './test-support.ts';

const BASE = 'https://jira.atl.workiva.net';
const REPOSITORY = 'Workiva/tpm-skills';
const PR_PATH = '/repos/Workiva/tpm-skills/pulls/112';
const PR_URL = 'https://github.com/Workiva/tpm-skills/pull/112';
const LABEL = 'gh-pr-Workiva-tpm-skills-112';
const WORK = 'workiva.com';
const LEGACY_WORK = 'webfilings.com';

const globalFetch = mock.method(globalThis, 'fetch', async () => {
  throw new Error('a test reached the global fetch');
});

beforeEach(() => {
  delete process.env['JIRA_BOARD_ID'];
});

afterEach(() => {
  assert.equal(globalFetch.mock.callCount(), 0, 'pass a FakeFetch through withFetch');
});

/** Run `fn` with every request it makes answered by `fake`. */
function using<T>(fake: FakeFetch, fn: () => Promise<T>): Promise<T> {
  return withFetch(fake.fetch, fn);
}

function httpError(status: number, text: string): HttpError {
  return new HttpError(text, { status, reason: '', text });
}

function jqlOf(request: RecordedRequest): string {
  return request.query['jql'] ?? '';
}

describe('titleHasJiraKey', () => {
  test('detects leading key', () => {
    assert.equal(titleHasJiraKey('TPMO-933 Fix whitespace'), true);
  });

  test('detects embedded key', () => {
    assert.equal(titleHasJiraKey('Fix TPMO-933 whitespace'), true);
  });

  test('no key returns false', () => {
    assert.equal(titleHasJiraKey('Fix dashboard list whitespace'), false);
  });

  test('lowercase word does not match', () => {
    assert.equal(titleHasJiraKey('some random title with word-123'), false);
  });

  test('rm style keys match', () => {
    assert.equal(titleHasJiraKey('RM-382694 Release foo'), true);
  });
});

describe('buildPrependedTitle', () => {
  test('prepends when missing', () => {
    assert.equal(
      buildPrependedTitle('Add tpm-critique search', 'TPMO-940'),
      'TPMO-940 Add tpm-critique search'
    );
  });

  test('empty title becomes ticket only', () => {
    assert.equal(buildPrependedTitle('   ', 'TPMO-940'), 'TPMO-940');
  });

  test('keeps a title that already names the key, in any case', () => {
    assert.equal(buildPrependedTitle('TPMO-940 Fix it', 'TPMO-940'), 'TPMO-940 Fix it');
    assert.equal(buildPrependedTitle('fix it (tpmo-940)', 'tpmo-940'), 'fix it (tpmo-940)');
  });

  test('a key that is only part of a longer token does not count', () => {
    assert.equal(buildPrependedTitle('TPMO-9400 Fix it', 'TPMO-940'), 'TPMO-940 TPMO-9400 Fix it');
    assert.equal(buildPrependedTitle('XTPMO-940 Fix it', 'TPMO-940'), 'TPMO-940 XTPMO-940 Fix it');
    assert.equal(
      buildPrependedTitle('TPMO-940_x Fix it', 'TPMO-940'),
      'TPMO-940 TPMO-940_x Fix it'
    );
  });

  test('finds the key after an earlier partial match', () => {
    assert.equal(
      buildPrependedTitle('TPMO-9400 and TPMO-940', 'TPMO-940'),
      'TPMO-9400 and TPMO-940'
    );
  });

  test('rejects anything that is not a Jira key instead of searching with it', () => {
    for (const bad of ['', 'TPMO', 'TPMO-', '940', 'TPMO-94a', '.*', 'TPMO-940|x', '1ABC-2']) {
      assert.throws(() => buildPrependedTitle('Fix it', bad), ValueError, bad);
    }
  });
});

describe('titleUpdateForTicket', () => {
  test('returns prepended title', () => {
    assert.equal(
      titleUpdateForTicket('Add skill validator', 'TPMO-940'),
      'TPMO-940 Add skill validator'
    );
  });

  test('skips when key already present', () => {
    assert.equal(titleUpdateForTicket('TPMO-940 Add skill validator', 'TPMO-941'), null);
  });

  test('uses current title after user edit', () => {
    assert.equal(
      titleUpdateForTicket('Renamed by author', 'TPMO-940'),
      'TPMO-940 Renamed by author'
    );
  });
});

describe('prTrackingLabel', () => {
  test('stable label', () => {
    assert.equal(prTrackingLabel(REPOSITORY, '107'), 'gh-pr-Workiva-tpm-skills-107');
  });
});

describe('repoSlug', () => {
  test('uses repo name', () => {
    assert.equal(repoSlug(REPOSITORY), 'tpm-skills');
  });
});

describe('resolveJiraBaseUrl', () => {
  test('defaults when empty', () => {
    assert.equal(resolveJiraBaseUrl(''), BASE);
  });

  test('strips trailing slash path', () => {
    assert.equal(resolveJiraBaseUrl(`${BASE}/`), BASE);
  });

  test('rejects non https', () => {
    assert.throws(() => resolveJiraBaseUrl('http://jira.atl.workiva.net'), ValueError);
  });

  test('reads JIRA_BASE_URL when called without an argument', async () => {
    await withEnv({ JIRA_BASE_URL: 'https://jira.example.net/x' }, () => {
      assert.equal(resolveJiraBaseUrl(), 'https://jira.example.net');
    });
  });
});

describe('buildIssueSummary', () => {
  test('includes repo and number', () => {
    const summary = buildIssueSummary({
      prTitle: 'Add skill validator',
      prNumber: '107',
      repository: REPOSITORY,
    });
    assert.ok(summary.includes('Workiva/tpm-skills#107:'));
    assert.ok(summary.includes('Add skill validator'));
  });

  test('truncates long titles', () => {
    const summary = buildIssueSummary({
      prTitle: 'x'.repeat(300),
      prNumber: '1',
      repository: REPOSITORY,
    });
    assert.ok(Array.from(summary).length <= 255);
  });
});

describe('jiraAssigneeSearchQueries', () => {
  test('prefers display name before login', () => {
    assert.deepEqual(
      jiraAssigneeSearchQueries({ githubLogin: 'patquinn-wk', githubDisplayName: 'Pat Quinn' }),
      ['Pat Quinn', 'patquinn-wk']
    );
  });

  test('login only when no display name', () => {
    assert.deepEqual(
      jiraAssigneeSearchQueries({ githubLogin: 'patquinn-wk', githubDisplayName: null }),
      ['patquinn-wk']
    );
  });

  test('commit emails and usernames come first', () => {
    assert.deepEqual(
      jiraAssigneeSearchQueries({
        githubLogin: 'jamieellis-wf',
        githubDisplayName: null,
        workEmails: [`jamie.ellis@${WORK}`],
      }),
      [`jamie.ellis@${WORK}`, 'jamie.ellis', 'jamieellis-wf']
    );
  });
});

function commit(login: string | null, email: string): object {
  return {
    author: login ? { login } : null,
    commit: { author: { email } },
  };
}

describe('workEmailsFromCommits', () => {
  test('keeps author work emails most frequent first', () => {
    const commits = [
      commit('robinmayes-wf', `robin.mayes@${LEGACY_WORK}`),
      commit('robinmayes-wf', `Robin.Mayes@${WORK}`),
      commit('robinmayes-wf', `robin.mayes@${WORK}`),
    ];
    assert.deepEqual(workEmailsFromCommits(commits, 'RobinMayes-wf'), [
      `robin.mayes@${WORK}`,
      `robin.mayes@${LEGACY_WORK}`,
    ]);
  });

  test('ignores other authors bots and personal email', () => {
    const commits = [
      commit('jamieellis-wf', 'jamie@example.com'),
      commit('cursoragent', 'cursoragent@cursor.com'),
      commit(null, `someone.else@${WORK}`),
      commit('patquinn-wk', `pat.quinn@${WORK}`),
    ];
    assert.deepEqual(workEmailsFromCommits(commits, 'jamieellis-wf'), []);
  });

  test('non list response is empty', () => {
    assert.deepEqual(workEmailsFromCommits({ message: 'x' }, 'a'), []);
  });
});

describe('envFlag', () => {
  test('truthy values', () => {
    for (const value of ['true', 'True', '1', 'yes']) {
      assert.equal(envFlag('PR_IS_DRAFT', { PR_IS_DRAFT: value }), true, value);
    }
  });

  test('falsey values', () => {
    for (const value of ['', 'false', '0', 'no']) {
      assert.equal(envFlag('PR_IS_DRAFT', { PR_IS_DRAFT: value }), false, value);
    }
  });

  test('reads process.env by default', async () => {
    await withEnv({ PR_IS_DRAFT: 'true' }, () => assert.equal(envFlag('PR_IS_DRAFT'), true));
    await withEnv({ PR_IS_DRAFT: null }, () => assert.equal(envFlag('PR_IS_DRAFT'), false));
  });
});

describe('pickJiraUsername', () => {
  test('exact display name match', () => {
    const users = [
      { name: 'pat.quinn', displayName: 'Pat Quinn' },
      { name: 'other.user', displayName: 'Other User' },
    ];
    assert.equal(pickJiraUsername(users, { displayName: 'Pat Quinn' }), 'pat.quinn');
  });

  test('single result without display name', () => {
    const users = [{ name: 'pat.quinn', displayName: 'Pat Quinn' }];
    assert.equal(pickJiraUsername(users, { displayName: null }), 'pat.quinn');
  });

  test('exact username query beats prefix matches', () => {
    const users = [
      { name: 'jamie.ellis', displayName: 'Jamie Ellis' },
      { name: 'jamie.ellis2', displayName: 'Jamie Ellis' },
    ];
    assert.equal(
      pickJiraUsername(users, { displayName: null, query: 'jamie.ellis' }),
      'jamie.ellis'
    );
  });

  test('exact email query match', () => {
    const users = [
      { name: 'sam.lee', emailAddress: `Sam.Lee@${WORK}` },
      { name: 'sam.leeman', emailAddress: `sam.leeman@${WORK}` },
    ];
    assert.equal(
      pickJiraUsername(users, { displayName: null, query: `sam.lee@${WORK}` }),
      'sam.lee'
    );
  });

  test('ambiguous results return none', () => {
    const users = [
      { name: 'pat.quinn', displayName: 'Pat Quinn' },
      { name: 'pat.quinn2', displayName: 'Pat Quinn Jr.' },
    ];
    assert.equal(pickJiraUsername(users, { displayName: null }), null);
  });
});

describe('pickInProgressTransitionId', () => {
  test('picks transition whose to status is in progress', () => {
    const transitions = [
      { id: '11', name: 'To Do', to: { name: 'Not Yet Started' } },
      { id: '21', name: 'Start work', to: { name: 'In Progress' } },
    ];
    assert.equal(pickInProgressTransitionId(transitions), '21');
  });

  test('picks transition named in progress', () => {
    const transitions = [{ id: '21', name: 'In Progress', to: { name: 'Working on it' } }];
    assert.equal(pickInProgressTransitionId(transitions), '21');
  });

  test('returns none when no in progress transition', () => {
    const transitions = [{ id: '31', name: 'Done', to: { name: 'Done' } }];
    assert.equal(pickInProgressTransitionId(transitions), null);
  });
});

describe('transitionJiraIssueToInProgress', () => {
  test('skips when already in progress', async () => {
    const fake = new FakeFetch().on({
      method: 'GET',
      path: '/rest/api/2/issue/TPMO-939',
      reply: {
        body: { fields: { status: { name: 'In Progress' } } },
      },
    });
    const { stdout } = await capture(() =>
      using(fake, () =>
        transitionJiraIssueToInProgress({
          jiraBaseUrl: BASE,
          jiraToken: 'token',
          issueKey: 'TPMO-939',
        })
      )
    );
    assert.ok(stdout.includes('Jira issue TPMO-939 is already In Progress'));
    assert.equal(fake.requests.length, 1);
    assert.equal(fake.requests[0]?.method, 'GET');
    assert.ok(fake.requests[0]?.path.includes('/issue/TPMO-939'));
  });

  test('posts matching transition id', async () => {
    const fake = new FakeFetch()
      .on({
        method: 'GET',
        path: '/rest/api/2/issue/TPMO-939',
        reply: {
          body: { fields: { status: { name: 'Not Yet Started' } } },
        },
      })
      .on({
        method: 'GET',
        path: '/rest/api/2/issue/TPMO-939/transitions',
        reply: {
          body: { transitions: [{ id: '21', name: 'In Progress', to: { name: 'In Progress' } }] },
        },
      })
      .on({ method: 'POST', path: '/rest/api/2/issue/TPMO-939/transitions', reply: {} });
    const { stdout } = await capture(() =>
      using(fake, () =>
        transitionJiraIssueToInProgress({
          jiraBaseUrl: BASE,
          jiraToken: 'token',
          issueKey: 'TPMO-939',
        })
      )
    );
    assert.ok(stdout.includes('Transitioned Jira issue TPMO-939 to In Progress.'));
    assert.equal(fake.requests.length, 3);
    const last = fake.requests[2];
    assert.equal(last?.method, 'POST');
    assert.equal(last?.path, '/rest/api/2/issue/TPMO-939/transitions');
    assert.deepEqual(last?.body, { transition: { id: '21' } });
  });

  test('skips post when no in progress transition', async () => {
    const fake = new FakeFetch()
      .on({
        method: 'GET',
        path: '/rest/api/2/issue/TPMO-939',
        reply: {
          body: { fields: { status: { name: 'Not Yet Started' } } },
        },
      })
      .on({
        method: 'GET',
        path: '/rest/api/2/issue/TPMO-939/transitions',
        reply: {
          body: { transitions: [{ id: '31', name: 'Done', to: { name: 'Done' } }] },
        },
      });
    const { stderr } = await capture(() =>
      using(fake, () =>
        transitionJiraIssueToInProgress({
          jiraBaseUrl: BASE,
          jiraToken: 'token',
          issueKey: 'TPMO-939',
        })
      )
    );
    assert.equal(fake.requests.length, 2);
    assert.equal(fake.requests[1]?.method, 'GET');
    assert.ok(stderr.includes('No In Progress transition for TPMO-939'));
  });
});

describe('titled ticket assignee', () => {
  test('tpmo key in title skips other projects', () => {
    assert.equal(tpmoKeyInTitle('FEDX-12 TPMO-933 fix'), 'TPMO-933');
    assert.equal(tpmoKeyInTitle('FEDX-12 fix'), null);
    assert.equal(tpmoKeyInTitle('no key here'), null);
  });

  test('issue has assignee reads only the assignee field', async () => {
    const cases: [unknown, boolean][] = [
      [{ fields: { assignee: { name: 'someone' } } }, true],
      [{ fields: { assignee: null } }, false],
      [{ fields: {} }, false],
      [null, false],
    ];
    for (const [issue, expected] of cases) {
      const fake = new FakeFetch().on({
        method: 'GET',
        path: '/rest/api/2/issue/TPMO-1',
        reply: issue === null ? {} : { body: issue },
      });
      assert.equal(
        await using(fake, () =>
          issueHasAssignee({ jiraBaseUrl: 'https://jira', jiraToken: 'j', issueKey: 'TPMO-1' })
        ),
        expected
      );
      assert.equal(fake.requests.length, 1);
      assert.equal(fake.requests[0]?.origin, 'https://jira');
      assert.equal(fake.requests[0]?.path, '/rest/api/2/issue/TPMO-1');
      assert.deepEqual(fake.requests[0]?.query, { fields: 'assignee' });
      assert.equal(fake.requests[0]?.headers['Authorization'], 'Bearer j');
    }
  });

  test('assigned ticket is left alone without an author lookup', async () => {
    const fake = new FakeFetch().on({
      method: 'GET',
      path: '/rest/api/2/issue/TPMO-1',
      reply: {
        body: { fields: { assignee: { name: 'someone' } } },
      },
    });
    let resolved = 0;
    await capture(() =>
      using(fake, () =>
        assignTitledTicketIfUnassigned({
          jiraBaseUrl: 'https://jira',
          jiraToken: 'j',
          issueKey: 'TPMO-1',
          resolveAssignee: () => {
            resolved += 1;
            return 'pat.quinn';
          },
        })
      )
    );
    assert.equal(resolved, 0);
    assert.equal(fake.requests.length, 1);
  });

  test('unassigned ticket gets the author', async () => {
    const fake = new FakeFetch()
      .on({
        method: 'GET',
        path: '/rest/api/2/issue/TPMO-1',
        reply: { body: { fields: { assignee: null } } },
      })
      .on({ method: 'PUT', path: '/rest/api/2/issue/TPMO-1/assignee', reply: {} });
    await capture(() =>
      using(fake, () =>
        assignTitledTicketIfUnassigned({
          jiraBaseUrl: 'https://jira',
          jiraToken: 'j',
          issueKey: 'TPMO-1',
          resolveAssignee: () => 'pat.quinn',
        })
      )
    );
    const last = fake.requests.at(-1);
    assert.equal(last?.method, 'PUT');
    assert.equal(last?.path, '/rest/api/2/issue/TPMO-1/assignee');
    assert.deepEqual(last?.body, { name: 'pat.quinn' });
  });

  test('unresolved author or no key assigns nobody', async () => {
    const fake = new FakeFetch().on({
      method: 'GET',
      path: '/rest/api/2/issue/TPMO-1',
      reply: {
        body: { fields: { assignee: null } },
      },
    });
    await capture(() =>
      using(fake, async () => {
        await assignTitledTicketIfUnassigned({
          jiraBaseUrl: 'https://jira',
          jiraToken: 'j',
          issueKey: 'TPMO-1',
          resolveAssignee: () => null,
        });
        await assignTitledTicketIfUnassigned({
          jiraBaseUrl: 'https://jira',
          jiraToken: 'j',
          issueKey: null,
          resolveAssignee: () => 'x',
        });
      })
    );
    assert.deepEqual(
      fake.requests.map((request) => request.method),
      ['GET']
    );
  });

  test('jira failure warns without the request url', async () => {
    const fake = new FakeFetch().on({
      method: 'GET',
      path: '/rest/api/2/issue/TPMO-1',
      reply: {
        status: 403,
        statusText: 'Forbidden',
      },
    });
    const { stderr } = await capture(() =>
      using(fake, () =>
        assignTitledTicketIfUnassigned({
          jiraBaseUrl: 'https://jira.example.net',
          jiraToken: 'j',
          issueKey: 'TPMO-1',
          resolveAssignee: () => 'x',
        })
      )
    );
    assert.ok(stderr.includes('::warning::Could not assign Jira issue TPMO-1: HTTP 403 Forbidden'));
    assert.ok(!stderr.includes('jira.example.net'));
    assert.ok(!stderr.includes('sam.lee'));
  });

  test('main checks the titled ticket and keeps the title', async () => {
    const fake = scenario({ titles: ['TPMO-777 chore: foo'], tickets: [null], users: [] });
    const { result, stdout } = await runMain(fake);
    assert.equal(result, 0);
    assert.equal(fake.matching('GET', '/rest/api/2/issue/TPMO-777').length, 1);
    const lookups = fake.matching('GET', '/rest/api/2/search');
    assert.equal(lookups.length, 1);
    assert.equal(
      jqlOf(lookups[0] as RecordedRequest),
      `project = TPMO AND labels = "${LABEL}" ORDER BY created DESC`
    );
    assert.equal(lookups[0]?.origin, BASE);
    assert.equal(lookups[0]?.headers['Authorization'], 'Bearer j');
    assert.equal(fake.matching('PATCH').length, 0);
    assert.ok(stdout.includes('PR title already includes a Jira key; leaving title unchanged.'));
    assert.ok(stdout.includes('leaving TPMO-777 unassigned'));
    assert.ok(!stdout.includes('creating the TPMO ticket'));
  });
});

describe('reportTransitionFailure', () => {
  test('emits github actions warning', async () => {
    const { stderr } = await capture(() =>
      reportTransitionFailure('TPMO-947', new HttpError('403'))
    );
    assert.ok(stderr.includes('::warning::'));
    assert.ok(stderr.includes('TPMO-947'));
    assert.ok(stderr.includes('In Progress'));
  });
});

describe('reportUnresolvedAssignee', () => {
  test('emits github actions warning with search count', async () => {
    const { stdout } = await capture(() =>
      reportUnresolvedAssignee({ authorLogin: 'samlee-wf', queries: ['samlee-wf'] })
    );
    assert.ok(stdout.includes('::warning title=Jira assignee::'));
    assert.ok(stdout.includes("'samlee-wf'"));
    assert.ok(stdout.includes('tried 1 Jira user search)'));
    assert.ok(stdout.includes('creating the TPMO ticket unassigned'));
  });

  test('names the outcome it is given', async () => {
    const { stdout } = await capture(() =>
      reportUnresolvedAssignee({
        authorLogin: 'samlee-wf',
        queries: [],
        outcome: 'leaving TPMO-7 unassigned',
      })
    );
    assert.ok(stdout.includes('leaving TPMO-7 unassigned'));
    assert.ok(!stdout.includes('creating'));
  });

  test('never puts commit emails in the public annotation', async () => {
    const queries = [`sam.lee@${WORK}`, 'sam.lee', 'Sam Lee', 'samlee-wf'];
    const { stdout } = await capture(() =>
      reportUnresolvedAssignee({ authorLogin: 'samlee-wf', queries })
    );
    assert.ok(!stdout.includes(`sam.lee@${WORK}`));
    assert.ok(!stdout.includes('sam.lee'));
    assert.ok(!stdout.includes('Sam Lee'));
    assert.ok(stdout.includes('tried 4 Jira user searches, 1 from commit email'));
  });
});

describe('describeRequestError', () => {
  const URL_WITH_QUERY =
    'https://jira.example.net/rest/api/2/user/search?username=sam.lee%40workiva.com';

  test('http error keeps status and reason and drops the url', () => {
    const error = new HttpError(`404 Client Error: Not Found for url: ${URL_WITH_QUERY}`, {
      status: 404,
      reason: 'Not Found',
      text: '',
    });
    assert.equal(describeRequestError(error), 'HTTP 404 Not Found');
  });

  test('http error without a reason', () => {
    const error = new HttpError(URL_WITH_QUERY, { status: 502, reason: '', text: '' });
    assert.equal(describeRequestError(error), 'HTTP 502');
  });

  test('other request errors report only their type', () => {
    const error = new ConnectionError(`Max retries exceeded with url: ${URL_WITH_QUERY}`);
    assert.equal(describeRequestError(error), 'ConnectionError');
    assert.equal(describeRequestError(new HttpError(URL_WITH_QUERY)), 'HTTPError');
    assert.equal(describeRequestError(new RequestTimeout('timed out')), 'Timeout');
  });

  test('non request errors keep their message', () => {
    assert.equal(describeRequestError(new ValueError('no active sprint')), 'no active sprint');
    assert.equal(describeRequestError(new RuntimeError('no active sprint')), 'no active sprint');
  });

  test('sprint and transition warnings drop the url', async () => {
    const error = new HttpError(`403 for url: ${URL_WITH_QUERY}`, {
      status: 403,
      reason: 'Forbidden',
      text: '',
    });
    const { stderr } = await capture(() => {
      reportTransitionFailure('TPMO-947', error);
      reportSprintWarning('TPMO-947', error);
    });
    assert.ok(!stderr.includes('jira.example.net'));
    assert.ok(!stderr.includes('workiva.com'));
    assert.ok(stderr.includes('to In Progress: HTTP 403 Forbidden'));
    assert.ok(stderr.includes('active TPMO sprint: HTTP 403 Forbidden'));
  });
});

describe('pyRepr', () => {
  test('quotes the way Python does', () => {
    assert.equal(pyRepr('abc'), "'abc'");
    assert.equal(pyRepr("it's"), `"it's"`);
    assert.equal(pyRepr(`it's "x"`), `'it\\'s "x"'`);
    assert.equal(pyRepr('a\nb\\'), "'a\\nb\\\\'");
  });
});

describe('request layer', () => {
  test('a network failure becomes a ConnectionError that keeps the url out', async () => {
    const fake = new FakeFetch().on({
      method: 'GET',
      path: '/rest/api/2/issue/TPMO-1',
      reply: { fail: 'connection' },
    });
    await assert.rejects(
      using(fake, () =>
        issueHasAssignee({ jiraBaseUrl: BASE, jiraToken: 'j', issueKey: 'TPMO-1' })
      ),
      (error: unknown) =>
        error instanceof ConnectionError && !error.message.includes('jira.atl.workiva.net')
    );
  });

  test('a timeout becomes a RequestTimeout', async () => {
    const fake = new FakeFetch().on({
      method: 'GET',
      path: '/rest/api/2/issue/TPMO-1',
      reply: { fail: 'timeout' },
    });
    await assert.rejects(
      using(fake, () =>
        issueHasAssignee({ jiraBaseUrl: BASE, jiraToken: 'j', issueKey: 'TPMO-1' })
      ),
      RequestTimeout
    );
  });

  test('an http error carries the status, reason and body for describeRequestError', async () => {
    const fake = new FakeFetch().on({
      method: 'GET',
      path: '/rest/api/2/issue/TPMO-1',
      reply: {
        status: 403,
        statusText: 'Forbidden',
        text: 'nope',
      },
    });
    await assert.rejects(
      using(fake, () =>
        issueHasAssignee({ jiraBaseUrl: BASE, jiraToken: 'j', issueKey: 'TPMO-1' })
      ),
      (error: unknown) => {
        assert.ok(error instanceof HttpError);
        assert.deepEqual(error.response, { status: 403, reason: 'Forbidden', text: 'nope' });
        assert.equal(describeRequestError(error), 'HTTP 403 Forbidden');
        return true;
      }
    );
  });

  test('a server error says so', async () => {
    const fake = new FakeFetch().on({
      method: 'GET',
      path: '/rest/api/2/issue/TPMO-1',
      reply: {
        status: 503,
        statusText: 'Unavailable',
      },
    });
    await assert.rejects(
      using(fake, () =>
        issueHasAssignee({ jiraBaseUrl: BASE, jiraToken: 'j', issueKey: 'TPMO-1' })
      ),
      /^HTTPError: 503 Server Error:/
    );
  });

  test('a body that is not JSON is a request error', async () => {
    const fake = new FakeFetch().on({
      method: 'GET',
      path: '/rest/api/2/issue/TPMO-1',
      reply: { text: '<html>' },
    });
    await assert.rejects(
      using(fake, () =>
        issueHasAssignee({ jiraBaseUrl: BASE, jiraToken: 'j', issueKey: 'TPMO-1' })
      ),
      RequestError
    );
  });

  test('jira requests send bearer auth and json headers', async () => {
    const fake = new FakeFetch().on({
      method: 'GET',
      path: '/rest/api/2/issue/TPMO-1',
      reply: { body: { fields: {} } },
    });
    await using(fake, () =>
      issueHasAssignee({ jiraBaseUrl: `${BASE}/`, jiraToken: 'j', issueKey: 'TPMO-1' })
    );
    assert.equal(fake.requests[0]?.headers['Authorization'], 'Bearer j');
    assert.equal(fake.requests[0]?.headers['Accept'], 'application/json');
  });
});

describe('main transition', () => {
  test('transitions after creating ticket', async () => {
    const fake = scenario();
    const { result } = await runMain(fake);
    assert.equal(result, 0);
    const transitions = fake.matching('POST', '/rest/api/2/issue/TPMO-947/transitions');
    assert.equal(transitions.length, 1);
    assert.deepEqual(transitions[0]?.body, { transition: { id: '21' } });
    assert.equal(transitions[0]?.origin, BASE);
    assert.equal(transitions[0]?.headers['Authorization'], 'Bearer j');
    const sprintAdds = fake.matching('POST', '/rest/agile/1.0/sprint/7/issue');
    assert.equal(sprintAdds.length, 1);
    assert.deepEqual(sprintAdds[0]?.body, { issues: ['TPMO-947'] });
    assert.equal(
      fake
        .matching('GET', '/rest/api/2/search')
        .filter((r) => jqlOf(r).includes('sprint is not EMPTY')).length,
      0,
      'a new ticket needs no sprint history lookup'
    );
    assert.deepEqual(fake.unmatched, []);
  });

  test('transitions when reusing ticket', async () => {
    const fake = scenario({
      tickets: ['TPMO-947'],
      sprintAnswer: { issues: [] },
      changelog: { total: 1, histories: [{ items: [{ field: 'status' }] }] },
    });
    const { result } = await runMain(fake);
    assert.equal(result, 0);
    assert.equal(fake.matching('POST', '/rest/api/2/issue/TPMO-947/transitions').length, 1);
    assert.deepEqual(fake.matching('PUT', '/rest/api/2/issue/TPMO-947/assignee')[0]?.body, {
      name: 'pat.quinn',
    });
    assert.equal(
      fake
        .matching('GET', '/rest/api/2/search')
        .filter((r) => jqlOf(r).includes('sprint is not EMPTY')).length,
      1,
      'a reused ticket checks whether it has been on a sprint'
    );
    assert.equal(fake.matching('POST', '/rest/agile/1.0/sprint/7/issue').length, 1);
    assert.deepEqual(fake.unmatched, []);
  });

  test('title still updates when transition fails', async () => {
    const fake = scenario({ transition: { status: 403, statusText: 'Forbidden', text: 'denied' } });
    const { result } = await runMain(fake);
    assert.equal(result, 0);
    const patches = fake.matching('PATCH');
    assert.equal(patches.length, 1);
    assert.deepEqual(patches[0]?.body, { title: 'TPMO-947 chore: foo' });
  });

  test('title still updates when transition times out', async () => {
    const fake = scenario({ transition: { fail: 'timeout' } });
    const { result, stderr } = await runMain(fake);
    assert.equal(result, 0);
    assert.ok(stderr.includes('::warning::Failed to transition Jira issue TPMO-947'));
    const patches = fake.matching('PATCH');
    assert.equal(patches.length, 1);
    assert.deepEqual(patches[0]?.body, { title: 'TPMO-947 chore: foo' });
  });

  test('title still updates when component set fails', async () => {
    const fake = scenario({ componentPut: { status: 400, statusText: 'Bad Request' } });
    const { result, stderr } = await runMain(fake);
    assert.equal(result, 0);
    const creates = fake.matching('POST', '/rest/api/2/issue');
    assert.equal(creates.length, 1);
    const fields = bodyOf<{ fields: Record<string, unknown> }>(creates[0]).fields;
    assert.ok(!('components' in fields));
    assert.ok(stderr.includes('::warning::Jira components: failed to set components on TPMO-947'));
    const patches = fake.matching('PATCH');
    assert.equal(patches.length, 1);
    assert.deepEqual(patches[0]?.body, { title: 'TPMO-947 chore: foo' });
  });

  test('creates the ticket with the resolved assignee, labels and capped summary', async () => {
    const fake = scenario();
    await runMain(fake);
    const [create] = fake.matching('POST', '/rest/api/2/issue');
    const fields = bodyOf<{ fields: Record<string, unknown> }>(create).fields;
    assert.deepEqual(fields['project'], { key: 'TPMO' });
    assert.deepEqual(fields['issuetype'], { name: 'Task' });
    assert.deepEqual(fields['assignee'], { name: 'pat.quinn' });
    assert.deepEqual(fields['labels'], [LABEL, 'github-pr', 'tpm-skills']);
    assert.equal(fields['summary'], 'Workiva/tpm-skills#112: chore: foo');
    assert.equal(
      fields['description'],
      [
        'Auto-created when this pull request was opened.',
        '',
        'Repository: Workiva/tpm-skills',
        'Pull request: #112',
        'Title: chore: foo',
        'Author: patquinn-wk',
        `URL: ${PR_URL}`,
      ].join('\n')
    );
  });

  test('a draft pull request is assigned and gets no ticket', async () => {
    const fake = scenario();
    const { result, stdout } = await runMain(fake, { PR_IS_DRAFT: 'true' });
    assert.equal(result, 0);
    assert.ok(
      stdout.includes('Draft pull request; assigned on GitHub and skipping Jira ticket creation.')
    );
    assert.equal(fake.matching('POST', '/repos/Workiva/tpm-skills/issues/112/assignees').length, 1);
    assert.equal(fake.matching('POST', '/rest/api/2/issue').length, 0);
  });

  test('missing env vars exit 1 and name them', async () => {
    const { result, stderr } = await capture(() => main({ GITHUB_TOKEN: 'g' }));
    assert.equal(result, 1);
    assert.equal(
      stderr,
      'Missing required env var(s): GITHUB_REPOSITORY, PR_NUMBER, JIRA_API_TOKEN'
    );
  });

  test('a bad JIRA_BASE_URL exits 1', async () => {
    const { result, stderr } = await capture(() => main(envWith({ JIRA_BASE_URL: 'http://jira' })));
    assert.equal(result, 1);
    assert.ok(stderr.includes('Jira base URL must be https with a host'));
  });

  test('a pull request that cannot be loaded exits 1 without the request url', async () => {
    const fake = new FakeFetch().on({
      method: 'GET',
      path: PR_PATH,
      reply: { status: 404, statusText: 'Not Found' },
    });
    const { result, stderr } = await runMain(fake);
    assert.equal(result, 1);
    assert.equal(stderr, 'Failed to load pull request #112: HTTP 404 Not Found');
  });

  test('components come from the repository block, not the pull request files', async () => {
    const fake = scenario();
    await runMain(fake);
    assert.equal(fake.matching('GET', `${PR_PATH}/files`).length, 0);
    assert.equal(fake.matching('GET', '/rest/api/2/project/TPMO/components').length, 1);
    assert.deepEqual(fake.matching('PUT', '/rest/api/2/issue/TPMO-947')[0]?.body, {
      fields: { components: [{ name: 'tpm-skills' }] },
    });
  });
});

describe('main keyed title', () => {
  const keyed = { titles: ['TPMO-947 chore: foo'], assigned: true };

  test('retries components and sprint for the tracked ticket', async () => {
    const fake = scenario({
      ...keyed,
      tickets: ['TPMO-947'],
      sprintAnswer: { issues: [] },
      changelog: { total: 1, histories: [{ items: [{ field: 'status' }] }] },
    });
    const { result } = await runMain(fake);
    assert.equal(result, 0);
    const lookups = fake
      .matching('GET', '/rest/api/2/search')
      .filter((r) => jqlOf(r).includes('labels ='));
    assert.equal(lookups.length, 1);
    assert.equal(
      jqlOf(lookups[0] as RecordedRequest),
      `project = TPMO AND labels = "${LABEL}" ORDER BY created DESC`
    );
    assert.equal(lookups[0]?.origin, BASE);
    assert.equal(lookups[0]?.headers['Authorization'], 'Bearer j');
    const [componentPut] = fake.matching('PUT', '/rest/api/2/issue/TPMO-947');
    assert.deepEqual(componentPut?.body, {
      fields: { components: [{ name: FALLBACK_COMPONENT }] },
    });
    assert.ok(
      fake
        .matching('GET', '/rest/api/2/search')
        .some((r) => jqlOf(r) === 'key = TPMO-947 AND sprint is not EMPTY'),
      'a reused ticket checks whether it has been on a sprint'
    );
    assert.equal(fake.matching('POST', '/rest/agile/1.0/sprint/7/issue').length, 1);
    assert.equal(fake.matching('PATCH').length, 0);
    assert.equal(fake.matching('POST', '/rest/api/2/issue').length, 0);
    assert.equal(fake.matching('POST', '/rest/api/2/issue/TPMO-947/transitions').length, 0);
  });

  test('component failure still retries sprint', async () => {
    const fake = scenario({
      ...keyed,
      tickets: ['TPMO-947'],
      componentPut: { status: 400, statusText: 'Bad Request' },
    });
    const { result, stderr } = await runMain(fake);
    assert.equal(result, 0);
    assert.ok(stderr.includes('::warning::Jira components:'));
    assert.ok(
      fake
        .matching('GET', '/rest/api/2/search')
        .some((r) => jqlOf(r).includes('sprint is not EMPTY'))
    );
  });

  test('no tracked ticket leaves the ticket alone', async () => {
    const fake = scenario({ ...keyed, tickets: [null] });
    const { result } = await runMain(fake);
    assert.equal(result, 0);
    assert.equal(fake.matching('GET', '/rest/api/2/project/TPMO/components').length, 0);
    assert.equal(fake.matching('PUT').length, 0);
    assert.equal(fake.matching('POST', /sprint/).length, 0);
    assert.equal(fake.matching('PATCH').length, 0);
    assert.equal(fake.matching('POST', '/rest/api/2/issue').length, 0);
  });

  test('ticket lookup failure is a warning', async () => {
    const fake = scenario({ ...keyed, tickets: [{ fail: 'connection' }] });
    const { result, stderr } = await runMain(fake);
    assert.equal(result, 0);
    assert.equal(fake.matching('PUT').length, 0);
    assert.equal(fake.matching('POST', /sprint/).length, 0);
    assert.ok(
      stderr.includes(
        `::warning::Failed to look up the Jira issue tagged ${LABEL}: ConnectionError`
      )
    );
  });

  test('ticket lookup failure drops request urls', async () => {
    const fake = scenario({
      ...keyed,
      tickets: [{ status: 403, statusText: 'Forbidden' }],
    });
    const { stderr } = await runMain(fake);
    assert.ok(stderr.includes('::warning::'));
    assert.ok(stderr.includes('HTTP 403 Forbidden'));
    assert.ok(!stderr.includes('jira.atl.workiva.net'));
    assert.ok(!stderr.includes('workiva.com'));
  });

  test('key added mid run still retries setup', async () => {
    const fake = scenario({
      titles: ['chore: foo', 'TPMO-947 chore: foo'],
      tickets: [null, 'TPMO-947'],
      sprintAnswer: { issues: [{ key: 'TPMO-947' }] },
    });
    const { result, stdout } = await runMain(fake);
    assert.equal(result, 0);
    assert.ok(stdout.includes('PR title now includes a Jira key; skipping ticket creation.'));
    assert.equal(fake.matching('POST', '/rest/api/2/issue').length, 0);
    const lookups = fake
      .matching('GET', '/rest/api/2/search')
      .filter((r) => jqlOf(r).includes('labels ='));
    assert.equal(lookups.length, 2);
    assert.equal(fake.matching('PUT', '/rest/api/2/issue/TPMO-947').length, 1);
    assert.equal(fake.matching('PATCH').length, 0);
  });
});

describe('active sprint', () => {
  test('board id defaults and honors override', () => {
    assert.equal(resolveBoardId(''), TPMO_BOARD_ID);
    assert.equal(resolveBoardId('99'), 99);
    assert.throws(() => resolveBoardId('nope'), ValueError);
    assert.throws(() => resolveBoardId('0'), /positive integer/);
  });

  test('board id reads JIRA_BOARD_ID by default', async () => {
    await withEnv({ JIRA_BOARD_ID: '77' }, () => assert.equal(resolveBoardId(), 77));
  });

  test('pick active sprint uses latest start', () => {
    assert.equal(pickActiveSprint([]), null);
    const only = { id: 1, name: 'only', startDate: '2026-09-01T00:00:00.000Z' };
    assert.deepEqual(pickActiveSprint([only]), only);
    const older = { id: 2, name: 'older', startDate: '2026-09-01T00:00:00.000Z' };
    const newer = { id: 3, name: 'newer', startDate: '2026-10-01T00:00:00.000Z' };
    assert.deepEqual(pickActiveSprint([older, newer]), newer);
  });

  test('already in sprint is a 400 that says already', () => {
    assert.equal(issueAlreadyInSprint(httpError(400, 'Issue is already in sprint')), true);
    assert.equal(issueAlreadyInSprint(httpError(400, 'sprint closed')), false);
    assert.equal(issueAlreadyInSprint(httpError(500, 'already')), false);
  });

  test('add posts the issue to the chosen sprint', async () => {
    const fake = new FakeFetch()
      .on({
        method: 'GET',
        path: '/rest/agile/1.0/board/25565/sprint',
        reply: (request) =>
          request.query['startAt'] === '0'
            ? { body: { isLast: false, values: [{ id: 1, name: 'old', startDate: '2026-09-01' }] } }
            : {
                body: {
                  isLast: true,
                  values: [{ id: 2, name: 'current', startDate: '2026-10-01' }],
                },
              },
      })
      .on({ method: 'POST', path: /\/sprint\/\d+\/issue$/, reply: {} });
    await capture(() =>
      using(fake, () =>
        addIssueToActiveSprint({ jiraBaseUrl: BASE, jiraToken: 'token', issueKey: 'TPMO-1' })
      )
    );
    const post = fake.requests.at(-1);
    assert.equal(post?.method, 'POST');
    assert.ok(post?.path.includes('/sprint/2/issue'));
    assert.deepEqual(post?.body, { issues: ['TPMO-1'] });
    assert.deepEqual(
      fake.matching('GET').map((request) => request.query),
      [
        { state: 'active', startAt: '0', maxResults: '50' },
        { state: 'active', startAt: '1', maxResults: '50' },
      ]
    );
  });

  test('add uses the board from JIRA_BOARD_ID', async () => {
    const fake = new FakeFetch()
      .on({
        method: 'GET',
        path: '/rest/agile/1.0/board/99/sprint',
        reply: {
          body: { isLast: true, values: [{ id: 5, startDate: '2026-10-01' }] },
        },
      })
      .on({ method: 'POST', path: '/rest/agile/1.0/sprint/5/issue', reply: {} });
    await withEnv({ JIRA_BOARD_ID: '99' }, () =>
      capture(() =>
        using(fake, () =>
          addIssueToActiveSprint({ jiraBaseUrl: BASE, jiraToken: 'token', issueKey: 'TPMO-1' })
        )
      )
    );
    assert.equal(fake.matching('POST').length, 1);
  });

  test('add treats already in sprint as success', async () => {
    const fake = new FakeFetch()
      .on({
        method: 'GET',
        path: '/rest/agile/1.0/board/25565/sprint',
        reply: {
          body: { isLast: true, values: [{ id: 2, startDate: '2026-10-01' }] },
        },
      })
      .on({
        method: 'POST',
        path: '/rest/agile/1.0/sprint/2/issue',
        reply: {
          status: 400,
          text: 'TPMO-1 is already in the sprint',
        },
      });
    const { stdout } = await capture(() =>
      using(fake, () =>
        addIssueToActiveSprint({ jiraBaseUrl: BASE, jiraToken: 'token', issueKey: 'TPMO-1' })
      )
    );
    assert.ok(stdout.includes('Jira issue TPMO-1 is already in sprint 2.'));
  });

  test('try add warns when no sprint is active', async () => {
    const fake = new FakeFetch().on({
      method: 'GET',
      path: '/rest/agile/1.0/board/25565/sprint',
      reply: {
        body: { isLast: true, values: [] },
      },
    });
    const { stderr } = await capture(() =>
      using(fake, () =>
        tryAddIssueToActiveSprint({ jiraBaseUrl: BASE, jiraToken: 'token', issueKey: 'TPMO-1' })
      )
    );
    assert.ok(stderr.includes('::warning::'));
    assert.ok(stderr.includes('no active sprint'));
  });

  test('changelog sprint field is case insensitive', () => {
    assert.equal(changelogMentionsSprint([]), false);
    assert.equal(changelogMentionsSprint([{ items: [{ field: 'status' }] }]), false);
    assert.equal(
      changelogMentionsSprint([{ items: [{ field: 'Sprint', fromString: 'S1' }] }]),
      true
    );
  });

  test('current sprint counts without reading history', async () => {
    const fake = new FakeFetch().on({
      method: 'GET',
      path: '/rest/api/2/search',
      reply: {
        body: { issues: [{ key: 'TPMO-1' }] },
      },
    });
    assert.equal(
      await using(fake, () =>
        issueHasBeenInASprint({ jiraBaseUrl: BASE, jiraToken: 'token', issueKey: 'TPMO-1' })
      ),
      true
    );
    assert.equal(fake.requests.length, 1);
    assert.ok(jqlOf(fake.requests[0] as RecordedRequest).includes('sprint is not EMPTY'));
  });

  test('backlog move still counts as planned', async () => {
    const issue = {
      key: 'TPMO-1',
      changelog: {
        total: 2,
        histories: [
          { items: [{ field: 'status' }] },
          { items: [{ field: 'Sprint', fromString: 'Sprint 1', toString: '' }] },
        ],
      },
    };
    const fake = new FakeFetch()
      .on({ method: 'GET', path: '/rest/api/2/search', reply: { body: { issues: [] } } })
      .on({ method: 'GET', path: '/rest/api/2/issue/TPMO-1', reply: { body: issue } });
    assert.equal(
      await using(fake, () =>
        issueHasBeenInASprint({ jiraBaseUrl: BASE, jiraToken: 'token', issueKey: 'tpmo-1' })
      ),
      true
    );
    assert.deepEqual(fake.unmatched, []);
    assert.equal(fake.matching('GET', '/rest/api/2/issue/TPMO-1')[0]?.query['expand'], 'changelog');
  });

  test('never sprinted ticket is not planned', async () => {
    const fake = new FakeFetch()
      .on({ method: 'GET', path: '/rest/api/2/search', reply: { body: { issues: [] } } })
      .on({
        method: 'GET',
        path: '/rest/api/2/issue/TPMO-1',
        reply: {
          body: { changelog: { total: 1, histories: [{ items: [{ field: 'status' }] }] } },
        },
      });
    assert.equal(
      await using(fake, () =>
        issueHasBeenInASprint({ jiraBaseUrl: BASE, jiraToken: 'token', issueKey: 'TPMO-1' })
      ),
      false
    );
  });

  test('partial or missing history is left alone', async () => {
    const statusOnly = [{ items: [{ field: 'status' }] }];
    for (const issue of [
      { changelog: { total: 50, histories: statusOnly } },
      { changelog: { histories: statusOnly } },
      { changelog: { total: null, histories: statusOnly } },
      { changelog: { total: 'n/a', histories: statusOnly } },
      { key: 'TPMO-1' },
    ]) {
      const fake = new FakeFetch().on({
        method: 'GET',
        path: '/rest/api/2/issue/TPMO-1',
        reply: { body: issue },
      });
      assert.equal(
        await using(fake, () =>
          issueChangelogMentionsSprint({
            jiraBaseUrl: BASE,
            jiraToken: 'token',
            issueKey: 'TPMO-1',
          })
        ),
        true,
        JSON.stringify(issue)
      );
    }
  });

  test('partial history with sprint is planned', async () => {
    const fake = new FakeFetch().on({
      method: 'GET',
      path: '/rest/api/2/issue/TPMO-1',
      reply: {
        body: {
          changelog: {
            total: 50,
            histories: [{ items: [{ field: 'Sprint', toString: 'Sprint 1' }] }],
          },
        },
      },
    });
    assert.equal(
      await using(fake, () =>
        issueChangelogMentionsSprint({ jiraBaseUrl: BASE, jiraToken: 'token', issueKey: 'TPMO-1' })
      ),
      true
    );
  });

  test('bad issue key never reaches jql', async () => {
    const fake = new FakeFetch();
    await assert.rejects(
      using(fake, () =>
        issueHasBeenInASprint({
          jiraBaseUrl: BASE,
          jiraToken: 'token',
          issueKey: 'TPMO-1 OR project = X',
        })
      ),
      ValueError
    );
    assert.equal(fake.requests.length, 0);
  });

  function sprintFake(planned: Reply): FakeFetch {
    return new FakeFetch()
      .on({ method: 'GET', path: '/rest/api/2/search', reply: planned })
      .on({
        method: 'GET',
        path: '/rest/api/2/issue/TPMO-1',
        reply: {
          body: { changelog: { total: 1, histories: [{ items: [{ field: 'status' }] }] } },
        },
      })
      .on({
        method: 'GET',
        path: '/rest/agile/1.0/board/25565/sprint',
        reply: {
          body: { isLast: true, values: [{ id: 2, startDate: '2026-10-01' }] },
        },
      })
      .on({ method: 'POST', path: '/rest/agile/1.0/sprint/2/issue', reply: {} });
  }

  test('new ticket is placed without a history lookup', async () => {
    const fake = sprintFake({ body: { issues: [] } });
    await capture(() =>
      using(fake, () =>
        placeIssueOnActiveSprint({
          jiraBaseUrl: BASE,
          jiraToken: 'token',
          issueKey: 'TPMO-1',
          options: { created: true },
        })
      )
    );
    assert.equal(fake.matching('GET', '/rest/api/2/search').length, 0);
    assert.equal(fake.matching('GET', '/rest/api/2/issue/TPMO-1').length, 0);
    assert.equal(fake.matching('POST', '/rest/agile/1.0/sprint/2/issue').length, 1);
  });

  test('reused planned ticket is not moved', async () => {
    const fake = sprintFake({ body: { issues: [{ key: 'TPMO-1' }] } });
    const { stdout } = await capture(() =>
      using(fake, () =>
        placeIssueOnActiveSprint({
          jiraBaseUrl: BASE,
          jiraToken: 'token',
          issueKey: 'TPMO-1',
          options: { created: false },
        })
      )
    );
    assert.equal(fake.matching('POST').length, 0);
    assert.ok(
      stdout.includes('already on a sprint or was moved off one; leaving sprint unchanged.')
    );
  });

  test('reused unsprinted ticket is placed', async () => {
    const fake = sprintFake({ body: { issues: [] } });
    await capture(() =>
      using(fake, () =>
        placeIssueOnActiveSprint({
          jiraBaseUrl: BASE,
          jiraToken: 'token',
          issueKey: 'TPMO-1',
          options: { created: false },
        })
      )
    );
    assert.equal(fake.matching('POST', '/rest/agile/1.0/sprint/2/issue').length, 1);
  });

  test('sprint lookup failure does not move a reused ticket', async () => {
    const fake = sprintFake({ status: 403, statusText: 'Forbidden' });
    const { stderr } = await capture(() =>
      using(fake, () =>
        placeIssueOnActiveSprint({
          jiraBaseUrl: BASE,
          jiraToken: 'token',
          issueKey: 'TPMO-1',
          options: { created: false },
        })
      )
    );
    assert.equal(fake.matching('POST').length, 0);
    assert.ok(stderr.includes('::warning::'));
  });
});

describe('component selection', () => {
  test('always uses tpm skills', () => {
    assert.equal(FALLBACK_COMPONENT, 'tpm-skills');
    assert.deepEqual(APP_COMPONENTS, {});
    assert.deepEqual(componentNamesForPaths([]), ['tpm-skills']);
    assert.deepEqual(componentNamesForPaths([], new Set(['tpm-skills', 'tpm-utility-apps'])), [
      'tpm-skills',
    ]);
  });

  test('missing component leaves components unset', async () => {
    const { stderr, result } = await capture(() =>
      componentNamesForPaths([], new Set(['tpm-utility-apps']))
    );
    assert.deepEqual(result, []);
    assert.ok(stderr.includes("'tpm-skills' is not a TPMO component; leaving components unset."));
  });

  test('create omits components', async () => {
    const fake = new FakeFetch().on({
      method: 'POST',
      path: '/rest/api/2/issue',
      reply: { body: { key: 'TPMO-1' } },
    });
    await using(fake, () =>
      createTpmoTask({
        jiraBaseUrl: BASE,
        jiraToken: 'token',
        options: {
          summary: 'summary',
          description: 'description',
          label: 'gh-pr-Workiva-tpm-skills-1',
          repository: REPOSITORY,
        },
      })
    );
    const fields = bodyOf<{ fields: Record<string, unknown> }>(fake.requests[0]).fields;
    assert.ok(!('components' in fields));
    assert.ok(!('assignee' in fields));
  });

  test('reuse sets components only when empty', async () => {
    const withComponents = new FakeFetch().on({
      method: 'GET',
      path: '/rest/api/2/issue/TPMO-1',
      reply: {
        body: { fields: { components: [{ name: 'tpm-skills' }] } },
      },
    });
    await capture(() =>
      using(withComponents, () =>
        setIssueComponentsIfEmpty({
          jiraBaseUrl: BASE,
          jiraToken: 'token',
          issueKey: 'TPMO-1',
          componentNames: ['tpm-skills'],
        })
      )
    );
    assert.equal(withComponents.requests.length, 1);
    assert.equal(withComponents.requests[0]?.method, 'GET');

    const empty = new FakeFetch()
      .on({
        method: 'GET',
        path: '/rest/api/2/issue/TPMO-1',
        reply: { body: { fields: { components: [] } } },
      })
      .on({ method: 'PUT', path: '/rest/api/2/issue/TPMO-1', reply: {} });
    await capture(() =>
      using(empty, () =>
        setIssueComponentsIfEmpty({
          jiraBaseUrl: BASE,
          jiraToken: 'token',
          issueKey: 'TPMO-1',
          componentNames: ['tpm-skills'],
        })
      )
    );
    const last = empty.requests.at(-1);
    assert.equal(last?.method, 'PUT');
    assert.deepEqual(last?.body, { fields: { components: [{ name: 'tpm-skills' }] } });
  });

  test('a TPMO component lookup failure still tags tpm-skills', async () => {
    const fake = scenario({ components: { status: 503, statusText: 'Unavailable' } });
    const { result, stderr } = await runMain(fake);
    assert.equal(result, 0);
    assert.ok(stderr.includes('could not list TPMO components (HTTP 503 Unavailable)'));
    assert.deepEqual(fake.matching('PUT', '/rest/api/2/issue/TPMO-947')[0]?.body, {
      fields: { components: [{ name: 'tpm-skills' }] },
    });
  });
});

interface ScenarioOptions {
  titles?: string[];
  tickets?: (string | null | Reply)[];
  assigned?: boolean;
  users?: object[];
  transition?: Reply;
  components?: Reply;
  componentPut?: Reply;
  sprintAnswer?: object;
  changelog?: object;
}

/**
 * The GitHub and Jira endpoints one run of `main()` touches, with answers for a PR by
 * patquinn-wk whose ticket is TPMO-947. Each option replaces one answer.
 */
function scenario(options: ScenarioOptions = {}): FakeFetch {
  const titles = options.titles ?? ['chore: foo'];
  const tickets = options.tickets ?? [null];
  let titleCalls = 0;
  let ticketCalls = 0;
  return new FakeFetch()
    .on({
      method: 'GET',
      path: PR_PATH,
      reply: () => {
        const title = titles[Math.min(titleCalls, titles.length - 1)];
        titleCalls += 1;
        return {
          body: { title, html_url: PR_URL, user: { login: 'patquinn-wk' }, assignees: [] },
        };
      },
    })
    .on({ method: 'PATCH', path: PR_PATH, reply: { body: {} } })
    .on({ method: 'GET', path: '/users/patquinn-wk', reply: { body: { name: 'Pat Quinn' } } })
    .on({ method: 'GET', path: `${PR_PATH}/commits`, reply: { body: [] } })
    .on({
      method: 'POST',
      path: '/repos/Workiva/tpm-skills/issues/112/assignees',
      reply: { body: {} },
    })
    .on({
      method: 'GET',
      path: '/rest/api/2/project/TPMO/components',
      reply: options.components ?? { body: [{ name: 'tpm-skills' }, { name: 'tpm-utility-apps' }] },
    })
    .on({
      method: 'GET',
      path: '/rest/api/2/user/assignable/search',
      reply: {
        body: options.users ?? [{ name: 'pat.quinn', displayName: 'Pat Quinn' }],
      },
    })
    .on({
      method: 'GET',
      path: '/rest/api/2/search',
      reply: (request) => {
        if (jqlOf(request).includes('sprint is not EMPTY')) {
          return { body: options.sprintAnswer ?? { issues: [] } };
        }
        const next = tickets[Math.min(ticketCalls, tickets.length - 1)];
        ticketCalls += 1;
        if (next !== null && typeof next === 'object') return next;
        return { body: { issues: next ? [{ key: next }] : [] } };
      },
    })
    .on({ method: 'POST', path: '/rest/api/2/issue', reply: { body: { key: 'TPMO-947' } } })
    .on({
      method: 'GET',
      path: /^\/rest\/api\/2\/issue\/TPMO-\d+\/transitions$/,
      reply: {
        body: { transitions: [{ id: '21', name: 'In Progress', to: { name: 'In Progress' } }] },
      },
    })
    .on({
      method: 'POST',
      path: /^\/rest\/api\/2\/issue\/TPMO-\d+\/transitions$/,
      reply: options.transition ?? {},
    })
    .on({ method: 'PUT', path: /^\/rest\/api\/2\/issue\/TPMO-\d+\/assignee$/, reply: {} })
    .on({
      method: 'PUT',
      path: /^\/rest\/api\/2\/issue\/TPMO-\d+$/,
      reply: options.componentPut ?? {},
    })
    .on({
      method: 'GET',
      path: /^\/rest\/api\/2\/issue\/TPMO-\d+$/,
      reply: (request) => {
        if (request.query['expand'] === 'changelog') {
          return { body: options.changelog ? { changelog: options.changelog } : { key: 'x' } };
        }
        switch (request.query['fields']) {
          case 'status':
            return { body: { fields: { status: { name: 'To Do' } } } };
          case 'assignee':
            return {
              body: { fields: { assignee: options.assigned ? { name: 'someone' } : null } },
            };
          case 'components':
            return { body: { fields: { components: [] } } };
          default:
            return { body: { fields: {} } };
        }
      },
    })
    .on({
      method: 'GET',
      path: '/rest/agile/1.0/board/25565/sprint',
      reply: {
        body: { isLast: true, values: [{ id: 7, name: 'Sprint 7', startDate: '2026-10-01' }] },
      },
    })
    .on({ method: 'POST', path: '/rest/agile/1.0/sprint/7/issue', reply: {} });
}

function envWith(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  return {
    GITHUB_TOKEN: 'g',
    GITHUB_REPOSITORY: REPOSITORY,
    PR_NUMBER: '112',
    JIRA_API_TOKEN: 'j',
    JIRA_BASE_URL: BASE,
    PR_IS_DRAFT: 'false',
    ...extra,
  };
}

async function runMain(fake: FakeFetch, extra: Record<string, string> = {}) {
  return capture(() => using(fake, () => main(envWith(extra))));
}
