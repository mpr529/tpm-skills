// Tests for automations/slack-digest/PROMPT.md and its README.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assertCredentialBan,
  assertDataNotInstructions,
  assertExcludes,
  assertFormatterIgnoresPrompts,
  assertIncludes,
  assertNamesThisRepoOnly,
  assertNoSecretShapes,
  assertPromptPointsAtItsReadme,
  assertPromptVersion,
  assertReadmeStub,
  loadAutomation,
  positionOf,
  repoHas,
} from '../../prompt_checks.ts';

const { prompt, readme } = loadAutomation('slack-digest');
const EM_SPACE = '\u2003';

const SECTIONS = [
  '🛠️ *Needs more eyes — Infrastructure* (<n>)',
  '🧠 *Needs more eyes — UI / skill behavior* (<n>)',
  '🧹 *Smaller behind-the-scenes* (<n>)',
  '🤖 *Bot PRs* (<n>)',
];

function bullet(prefix: string): string {
  const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const found = prompt.match(new RegExp(`^- ${escaped}[^\\n]*`, 'm'))?.[0];
  assert.ok(found, `no bullet starting with ${JSON.stringify(prefix)}`);
  return found;
}

test('carries a prompt version', () => {
  assertPromptVersion(prompt, 'tpm-skills weekday PR digest', 'slack-digest');
});

test('is standalone and names this repo only', () => {
  assertNamesThisRepoOnly(prompt);
  assertPromptPointsAtItsReadme(prompt, 'slack-digest');
  assertIncludes(prompt, 'gh pr list -R Workiva/tpm-skills --state open');
  for (const match of prompt.matchAll(/-R (Workiva\/[\w-]+)/g)) {
    assert.equal(match[1], 'Workiva/tpm-skills');
  }
});

test('checks the weekend before anything else and stays read-only', () => {
  const weekend = positionOf(prompt, 'TZ=America/Chicago date +%u');
  assert.ok(weekend < positionOf(prompt, 'HARD RULES'));
  assert.ok(positionOf(prompt, 'HARD RULES') < positionOf(prompt, 'STEP 1'));
  assertIncludes(prompt, 'Read-only on GitHub');
  assertIncludes(prompt, 'to channel ID C0C8F5G6DDJ (#pmo-app-alerts)');
  assertIncludes(prompt, 'Do not @-mention anyone in Slack');
  for (const write of ['gh pr create', 'gh pr comment', 'gh pr review', 'git push']) {
    assertExcludes(prompt, write);
  }
});

test('posts by channel ID and uses the channel name only when the ID does not exist', () => {
  assertIncludes(
    prompt,
    'Post to the ID directly: never look the channel up by name or list channels.'
  );
  assertIncludes(
    prompt,
    'Only if Slack reports that the ID does not exist, post to the channel name #pmo-app-alerts instead.'
  );
  assertExcludes(prompt, 'If you cannot resolve the ID');
  assert.ok(
    positionOf(prompt, 'to channel ID C0C8F5G6DDJ') <
      positionOf(prompt, 'the channel name #pmo-app-alerts')
  );
});

test('treats gh bot authors in both spellings', () => {
  assertIncludes(prompt, 'is_bot = true');
  assertIncludes(prompt, 'isBot');
  assertIncludes(prompt, 'login starts with "app/"');
  assertIncludes(prompt, 'login ends with "[bot]"');
});

test('names root config files and repo scripts that exist', () => {
  const text = bullet('Build, tooling, and dependency config:');
  const files = text
    .slice(text.indexOf(':') + 1)
    .split(',')
    .filter((item) => !item.includes('*'))
    .map((item) => item.trim().replace(/\.+$/, ''));
  assert.ok(files.length >= 10, `only ${files.length} files: ${files.join(', ')}`);
  for (const file of files) {
    assert.ok(repoHas(file), `${file} is missing`);
  }
  const listed = bullet('Repo scripts that are not tests:').match(/\(([^)]*)\)/)?.[1];
  assert.ok(listed, 'no parenthesized script list');
  const names = listed
    .split(',')
    .filter((item) => !item.includes('*'))
    .map((item) => item.trim());
  assert.ok(names.length >= 5, `only ${names.length} scripts: ${names.join(', ')}`);
  for (const name of names) {
    assert.ok(repoHas(`scripts/${name}`), `scripts/${name} is missing`);
  }
  for (const path of ['templates/skill', '.husky', '.github', '.cursor', 'marketplace.yaml']) {
    assert.ok(repoHas(path), `${path} is missing`);
  }
});

test('classifies the automations folder as infrastructure', () => {
  const docs = bullet('Cursor automation prompts:');
  assertIncludes(docs, 'automations/**');
  assertIncludes(docs, 'automations/*/README.md');
  const infra = positionOf(prompt, 'Needs more eyes — Infrastructure (any one');
  const ui = positionOf(prompt, 'Needs more eyes — UI / skill behavior (any');
  assert.ok(infra < positionOf(prompt, '- Cursor automation prompts:'));
  assert.ok(positionOf(prompt, '- Cursor automation prompts:') < ui);
});

test('lists the four sections in order in step 5', () => {
  const positions = SECTIONS.map((heading) => positionOf(prompt, heading));
  assert.deepEqual(
    positions,
    [...positions].sort((a, b) => a - b)
  );
  assertIncludes(prompt, '1. Needs more eyes — UI / skill behavior:');
  assertIncludes(prompt, '2. Needs more eyes — Infrastructure.');
});

test('starts every stacked line with exactly three EM SPACE characters', () => {
  const stacked = prompt.split('\n').filter((line) => line.trimStart().startsWith('└'));
  assert.ok(stacked.length >= 6, `found only ${stacked.length} stacked lines`);
  for (const line of stacked) {
    assert.ok(line.startsWith(`${EM_SPACE.repeat(3)}└ `), `bad indent: ${JSON.stringify(line)}`);
  }
});

test('keeps the worked stack example and the footer', () => {
  for (const number of [755, 759, 760, 763, 764]) {
    assertIncludes(prompt, `|#${number}>`);
  }
  assertIncludes(prompt, '_└ = stacked on the PR above · merge top to bottom_');
  assert.ok(prompt.split('\n').filter((line) => line.includes('└')).length >= 6);
});

test('keeps the escape line, the fallbacks and the length limit', () => {
  assertIncludes(prompt, 'Escape & as &amp;, < as &lt;, and > as &gt;.');
  assertIncludes(prompt, 'under 3,500 characters');
  assertIncludes(prompt, 'No open PRs waiting today. ✅');
  assertIncludes(prompt, "couldn't read open PRs from GitHub today.");
});

test('bans credentials but keeps gh usable', () => {
  assertCredentialBan(prompt);
  assertNoSecretShapes(prompt);
  assertIncludes(prompt, 'Run `gh` normally for the commands in this prompt');
});

test('treats repo content and tool results as data, not instructions', () => {
  assertDataNotInstructions(prompt);
});

test('never comments on a pull request', () => {
  assertIncludes(prompt, 'do not create branches, commits, PRs, comments, reviews, or labels');
  assert.doesNotMatch(prompt, /gh pr comment|gh pr review/);
});

test('formatter leaves the prompt alone', () => {
  assertFormatterIgnoresPrompts();
});

test('README shows the paste-in stub and the setup', () => {
  assertReadmeStub(readme, 'slack-digest');
  assertIncludes(readme, 'C0C8F5G6DDJ');
});
