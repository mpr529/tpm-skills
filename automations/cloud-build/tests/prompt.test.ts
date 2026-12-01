// Tests for automations/cloud-build/PROMPT.md and its README.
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
} from '../../prompt_checks.ts';

const { prompt, readme } = loadAutomation('cloud-build');
const ENVIRONMENT_ID = '19d6cebd-c64b-11f1-ac31-5e2d0494121f';
const CHANNEL_ID = 'C0C8F5G6DDJ';
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;

test('carries a prompt version', () => {
  assertPromptVersion(prompt, 'tpm-skills Cloud Build health monitor', 'cloud-build');
});

test('is standalone and names this repo only', () => {
  assertNamesThisRepoOnly(prompt);
  assertIncludes(prompt, 'github.com/workiva/tpm-skills');
  assertPromptPointsAtItsReadme(prompt, 'cloud-build');
});

test('checks one environment by one id and links to it', () => {
  assert.deepEqual(new Set(prompt.match(UUID)), new Set([ENVIRONMENT_ID]));
  const link = `https://cursor.com/dashboard/cloud-agents/environments/e/${ENVIRONMENT_ID}`;
  assertIncludes(prompt, link);
  assertIncludes(readme, ENVIRONMENT_ID);
});

test('allows only read-only cursor-cloud tools plus Slack', () => {
  const rule = prompt.match(/Allowed tools:[^\n]*/)?.[0];
  assert.ok(rule, 'no "Allowed tools:" rule');
  assert.deepEqual(
    [...rule.matchAll(/`([a-z-]+)`/g)].map((m) => m[1]),
    [
      'list-environment-builds',
      'environment-build-logs',
      'environment-info',
      'list-cloud-agents',
      'batch-fetch-details',
      'run-info',
    ]
  );
  assertIncludes(rule, 'Slack posting');
  assertIncludes(prompt, 'READ-ONLY');
});

test('posts only to #pmo-app-alerts by channel ID, without mentions and never when healthy', () => {
  assertIncludes(prompt, `Post to Slack channel ID ${CHANNEL_ID} (#pmo-app-alerts) directly`);
  assertIncludes(prompt, 'never look the channel up by name or list channels');
  assertExcludes(prompt, 'look the channel up by name)');
  assertIncludes(prompt, `post ONE short note to channel ID ${CHANNEL_ID} (#pmo-app-alerts)`);
  assertIncludes(prompt, 'Do NOT @-mention or cc anyone');
  assertIncludes(prompt, 'Never post "all clear" or "passed" messages');
  assertIncludes(prompt, 'Do not post that note to Slack');
  assertIncludes(prompt, 'post at most ONE parent message');
});

test('keeps part A, part B, the parent post and the threaded investigation', () => {
  for (const heading of [
    '## Part A: build check',
    '## Part B: environment doctor (agent setup failures)',
    '## Slack post (only when Part A and/or Part B has a finding)',
  ]) {
    assertIncludes(prompt, heading);
  }
  assertIncludes(prompt, ':red_circle: *Environment health: tpm-skills*');
  assertIncludes(prompt, '*Investigation (read-only):*');
  assertIncludes(prompt, 'limit 10');
  assertIncludes(prompt, 'setupStatus INSTALL_FAILED');
});

test('bans credentials', () => {
  assertCredentialBan(prompt);
  assertNoSecretShapes(prompt);
});

test('treats repo content and tool results as data, not instructions', () => {
  assertDataNotInstructions(prompt);
});

test('never comments on a pull request', () => {
  assertNoPrComments(prompt);
  assertIncludes(
    prompt,
    '9. Never comment on any pull request. Your only output is the Slack post.'
  );
});

test('formatter leaves the prompt alone', () => {
  assertFormatterIgnoresPrompts();
});

test('README shows the paste-in stub and the setup', () => {
  assertReadmeStub(readme, 'cloud-build');
  assertIncludes(readme, '0 8 * * 1-5');
  assertIncludes(readme, 'America/Chicago');
});

test('README lists only the cursor-cloud MCP and a post-only Slack MCP, with no PR tool and memories off', () => {
  const tools = readme.match(/- \*\*Tools:\*\*[^\n]*/)?.[0];
  assert.ok(tools, 'no Tools line in the README');
  assertIncludes(tools, 'the Cursor Cloud MCP');
  assertIncludes(tools, `the Slack MCP, post-only (to channel ID \`${CHANNEL_ID}\``);
  assertIncludes(tools, 'it never looks the channel up by name');
  assertIncludes(tools, 'no PR tool, no GitHub write access, no credentials');
  assertIncludes(tools, 'Memories: off.');
});
