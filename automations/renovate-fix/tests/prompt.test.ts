// Tests for automations/renovate-fix/PROMPT.md and its README.
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  assertCredentialBan,
  assertDataNotInstructions,
  assertDraftPullRequests,
  assertExcludes,
  assertFormatterIgnoresPrompts,
  assertGhFailureNotSwallowed,
  assertGitHooksSkipped,
  assertIncludes,
  assertNamesThisRepoOnly,
  assertNoRepoCodeCommands,
  assertNoRepoCodeExecution,
  assertNoRiskAcceptance,
  assertNoSecretShapes,
  assertPromptPointsAtItsReadme,
  assertPromptVersion,
  assertReadmeStub,
  assertUtcSchedule,
  assertWatchesCiAndCapsRepairs,
  loadAutomation,
} from '../../prompt_checks.ts';

const { prompt, readme } = loadAutomation('renovate-fix');
const flat = prompt.replace(/\s+/g, ' ');

const COMMENT =
  'Renovate Fix is looking into why this pull request has not merged (head <short sha>). Findings go to #pmo-app-alerts and into a linked cursor/renovate-fix pull request. This is an automated note; no reply is needed.';

test('carries a promptVersion and points at its README', () => {
  assertPromptVersion(prompt, 'tpm-skills Renovate Fix', 'renovate-fix');
  assertPromptPointsAtItsReadme(prompt, 'renovate-fix');
  assertFormatterIgnoresPrompts();
});

test('names this repo only and passes -R to gh', () => {
  assertNamesThisRepoOnly(prompt);
  assertIncludes(prompt, 'Pass `-R Workiva/tpm-skills` to every `gh` command');
});

test('runs 30 minutes after the Renovate workflow cron', () => {
  assertUtcSchedule(readme, '45 14 * * 1-5', '8:45 AM Central Standard Time');
  assertIncludes(readme, "the Renovate workflow's `15 14 * * 1-5` cron");
  assertIncludes(prompt, 'Monday to Friday at 14:15 UTC');
});

test('bans credentials and secrets, and treats everything it reads as data', () => {
  assertCredentialBan(prompt);
  assertNoSecretShapes(prompt);
  assertDataNotInstructions(prompt);
});

test('never runs code from the checkout, skips git hooks, and accepts no risk', () => {
  assertNoRepoCodeExecution(prompt);
  assertNoRepoCodeCommands(prompt);
  assert.ok(assertGitHooksSkipped(prompt, readme) >= 4);
  assertNoRiskAcceptance(prompt);
  assertNoRiskAcceptance(readme);
  assert.match(readme, /^## No repo code on the VM$/m);
});

test('never swallows a failed gh call, opens a draft, and caps its CI repairs', () => {
  assertGhFailureNotSwallowed(prompt);
  assertDraftPullRequests(prompt);
  assertWatchesCiAndCapsRepairs(prompt);
});

test('never merges, approves, mentions, force-pushes, or pushes to a renovate branch', () => {
  assertIncludes(prompt, 'Never merge a pull request, approve one, enable auto-merge');
  assertIncludes(prompt, 'Never write an `@` mention anywhere');
  assertIncludes(prompt, 'Never force-push, never amend, and never rewrite pushed history');
  assertIncludes(prompt, 'Never push to a `renovate/*` branch, to master');
  assertIncludes(prompt, 'Push only to a branch named `cursor/renovate-fix-<YYYYMMDD>`');
  assertIncludes(prompt, 'Every fix goes to master, never to a `renovate/*` branch');
  assert.doesNotMatch(prompt, /git (?:-c \S+ )?push[^`\n]*renovate\//);
});

test('works only on Renovate pull requests', () => {
  assertIncludes(prompt, 'whose author is `app/btr-renovate`');
  assertIncludes(prompt, 'Never touch, comment on, or rerun anything for any other pull request');
});

test('posts only the one fixed comment, once per head commit, with no mention', () => {
  assertIncludes(prompt, `\`${COMMENT}\``);
  assertExcludes(COMMENT, '@');
  assertIncludes(prompt, 'The one pull request comment you may post is the Step 3 comment');
  assertIncludes(prompt, 'already contains `(head <short sha>)` for this head commit');
  assertIncludes(prompt, 'never reply to or resolve a review thread');
});

test('changes GitHub only through a failed-job rerun and one missed-schedule dispatch', () => {
  assertIncludes(
    prompt,
    '`gh run rerun <databaseId> --failed -R Workiva/tpm-skills || echo "gh run rerun failed"`'
  );
  assertIncludes(
    prompt,
    '`gh workflow run renovate.yaml -R Workiva/tpm-skills --ref master || echo "gh workflow run failed"`'
  );
  assertIncludes(prompt, 'Every other `gh` command only reads');
  assertIncludes(
    prompt,
    'Never dispatch the workflow for this: a dispatched run requests no auto-merge'
  );
  assert.doesNotMatch(prompt, /\bgh pr (?:merge|review|create|edit|ready|comment)\b/);
});

test('caps its work for one run', () => {
  for (const cap of [
    'work on at most 6 Renovate pull requests',
    'rerun at most 2 failed workflow runs',
    'dispatch the Renovate workflow at most once',
    'make at most 6 fix commits',
    'make at most 3 repair pushes',
    'post at most one Slack message',
  ])
    assertIncludes(prompt, cap);
});

test('keeps one fix pull request and never reuses an open one', () => {
  assertIncludes(prompt, 'If there is one, Step 5 opens nothing this run');
  assertIncludes(prompt, 'Never fetch, check out, merge, or push to it, whoever opened it.');
  assertExcludes(prompt, 'merge --no-verify');
  assertIncludes(prompt, 'One commit per concern');
  assertIncludes(prompt, 'titled `chore(cursor-renovate-fix): <short summary>`');
});

test('fences its edits to the scope file and adds no new file', () => {
  assertIncludes(prompt, 'test -s /tmp/renovate-fix-scope.txt');
  assertIncludes(
    prompt,
    'git diff --name-only origin/master | grep -vxFf /tmp/renovate-fix-scope.txt'
  );
  assertIncludes(prompt, 'git diff --name-only --diff-filter=A origin/master');
  assertIncludes(prompt, 'git ls-files --others --exclude-standard');
  assertIncludes(flat, 'and add no new file');
  assertIncludes(flat, 'Never edit the root `package.json` version.');
});

test('bumps a skill it edits and keeps shipped copies identical', () => {
  assertIncludes(flat, '`metadata.version`, `metadata.updated`, the `**Version:**` line');
  assertIncludes(flat, 'keep every identical copy that `AGENTS.md` names in step');
});

test('says how a master fix reaches the stuck Renovate pull request', () => {
  assertIncludes(prompt, '(`rebaseWhen` is `behind-base-branch`)');
  assertIncludes(prompt, 'requests auto-merge for its new head commit');
  assertIncludes(prompt, 'A fix that works only with the new version cannot land on master first');
});

test('diagnoses each issue, and leaves lockfile, peer, and evaluator issues to a person', () => {
  assertIncludes(prompt, 'Diagnosis: `intentional` or `mistake`');
  assertIncludes(prompt, 'a lockfile conflict, a peer-dependency conflict');
  assertIncludes(prompt, 'a revert or fix in another repository');
  assertIncludes(prompt, 'a `checks / skill-evaluator` finding that needs a skill reworded');
  assertIncludes(prompt, 'Never patch code for an infrastructure failure');
  assertIncludes(
    prompt,
    'using only commands that an existing `postUpgradeTasks` rule in `renovate.json` already runs'
  );
  assertExcludes(prompt, 'allowed-commands');
});

test('never edits the approved postUpgradeTasks command list', () => {
  assertIncludes(
    prompt,
    "'skills/*/tests/*' ':!scripts/renovate-config.test.ts' | sort > /tmp/renovate-fix-scope.txt"
  );
  assertIncludes(
    prompt,
    '`scripts/renovate-config.test.ts` (people widen its approved command list)'
  );
  assertIncludes(readme, 'except `scripts/renovate-config.test.ts`');
});

test('waits for a dispatched run and reads only a completed log', () => {
  assertIncludes(prompt, 'until a `workflow_dispatch` run created after your dispatch appears');
  assertIncludes(prompt, 'If none appears, the run outcome is `blocked`');
  assertIncludes(prompt, 'it is stuck: report it in Slack, skip the log read below');
  assertIncludes(prompt, 'Once the run has completed, read its log with');
  assertIncludes(prompt, 'then wait for the rerun as for a `queued` or `in_progress` run');
});

test('puts no branch name or path from GitHub or git into a shell command', () => {
  assertIncludes(prompt, 'never type one into a shell command');
  assertIncludes(prompt, "printf 'cursor/renovate-fix-%s\\n'");
  assertIncludes(
    prompt,
    'ls-remote --exit-code --heads origin "$(cat /tmp/renovate-fix-branch.txt)"'
  );
  assertIncludes(prompt, 'checkout -b "$(cat /tmp/renovate-fix-branch.txt)" origin/master');
  assertIncludes(prompt, 'push --no-verify -u origin "$(cat /tmp/renovate-fix-branch.txt)"');
  assertIncludes(prompt, '`headRefOid` is exactly 40 lowercase hexadecimal characters');
  assertIncludes(prompt, '--commit <headRefOid>');
  assertIncludes(prompt, 'while IFS= read -r path; do');
  assertIncludes(
    prompt,
    '`git log --format=%H origin/master..HEAD` must list only commits this run made'
  );
  assertExcludes(prompt, '<head branch>');
  assertExcludes(prompt, '<fix branch>');
  assertExcludes(prompt, '<its branch>');
});

test('reports to #pmo-app-alerts in three short sentences per issue', () => {
  assertIncludes(prompt, 'channel ID C0C8F5G6DDJ (#pmo-app-alerts), using the ID');
  assertIncludes(prompt, 'write three short sentences: what went wrong, why it went wrong');
  assertIncludes(prompt, 'Mention nobody');
});

test('has a README that shows the paste-in stub', () => {
  assertReadmeStub(readme, 'renovate-fix');
});
