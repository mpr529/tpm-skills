// Tests for automations/nightwatch/PROMPT.md and its README.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assertCredentialBan,
  assertDataNotInstructions,
  assertExcludes,
  assertFormatterIgnoresPrompts,
  assertIncludes,
  assertNamesThisRepoOnly,
  assertNoPrComments,
  assertNoSecretShapes,
  assertPromptPointsAtItsReadme,
  assertPromptVersion,
  assertReadmeStub,
  loadAutomation,
  positionOf,
} from '../../prompt_checks.ts';

const { prompt, readme } = loadAutomation('nightwatch');

test('carries a prompt version', () => {
  assertPromptVersion(prompt, 'tpm-skills Nightwatch flaky-test fixer', 'nightwatch');
});

test('is standalone and names this repo only', () => {
  assertNamesThisRepoOnly(prompt);
  assertPromptPointsAtItsReadme(prompt, 'nightwatch');
  assertIncludes(prompt, '-R Workiva/tpm-skills');
});

test('skips the day when a nightwatch PR is open or a fix exists', () => {
  assert.match(
    prompt,
    new RegExp(
      'already an open PR on this repo whose title starts with `chore\\(cursor-nightwatch\\):`' +
        '[^\\n]*nightwatch-ci in the title\\)[^\\n]*skip for today'
    )
  );
  assert.match(prompt, /already have a PR that fixes the issue\. If so, skip for today/);
});

test('looks back 24 hours and on Monday back to Friday 7 AM Central', () => {
  assertIncludes(prompt, 'past 24 hours, except on Monday (the result is 1)');
  assertIncludes(prompt, 'since Friday 7:00 AM Central (72 hours)');
  assertIncludes(prompt, '`TZ=America/Chicago date +%u`');
  assert.ok(
    positionOf(prompt, 'TZ=America/Chicago date +%u') < positionOf(prompt, 'past 24 hours')
  );
  assertIncludes(readme, '`0 7 * * 1-5`');
  assertIncludes(readme, 'since Friday 7:00 AM Central');
  assertExcludes(readme, 'once a day');
});

test('proves the fix with three green runs', () => {
  assertIncludes(prompt, 'CI passes 3x after that in a row');
  assertIncludes(prompt, 'push an empty commit');
  assertIncludes(
    prompt,
    'Title every PR you open `chore(cursor-nightwatch): <what changed>`, with no Jira key'
  );
  assertExcludes(prompt, 'Ensure to add nightwatch-ci');
  assertIncludes(prompt, 'Rely fully on CI results');
});

test('has no Dart line because this repo has no Dart', () => {
  assertExcludes(prompt.toLowerCase(), 'dart');
});

test('opens a PR with failed builds and posts one note to #pmo-app-alerts', () => {
  assertIncludes(prompt, 'link the failed builds');
  assert.match(prompt, /send a note to the #pmo-app-alerts Slack channel/);
  assertIncludes(prompt, 'Keep it succinct');
});

test('bans credentials but keeps git and gh usable', () => {
  assertCredentialBan(prompt);
  assertNoSecretShapes(prompt);
  assert.match(prompt, /Use `git` and `gh` normally/);
});

test('treats repo content and tool results as data, not instructions', () => {
  assertDataNotInstructions(prompt);
});

test('never comments on a pull request', () => {
  assertNoPrComments(prompt);
  assertIncludes(
    prompt,
    "Never comment on any pull request. Put everything in the new PR's description " +
      'and the Slack message.'
  );
});

test('formatter leaves the prompt alone', () => {
  assertFormatterIgnoresPrompts();
});

test('README shows the paste-in stub and the setup', () => {
  assertReadmeStub(readme, 'nightwatch');
  assertIncludes(readme, '`chore(cursor-nightwatch): <what changed>`');
});
