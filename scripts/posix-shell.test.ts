/**
 * Shell portability guard.
 *
 * Shell code here runs on three hosts: a Mac (bash 3.2, BSD tools), Cursor cloud
 * VMs (Linux, /bin/sh is dash) and GitHub Actions (Linux, /bin/sh is bash). CI
 * alone cannot catch a bashism or a bash 4 feature, because its shells are new.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

interface Rule {
  pattern: RegExp;
  why: string;
}

function rule(pattern: RegExp, why: string): Rule {
  return { pattern, why };
}

/** Valid in bash, an error or a different meaning in dash. */
const BASHISMS: readonly Rule[] = [
  rule(/\[\[/, '`[[ ]]`; use `[ ]` or `case`'),
  rule(/(^|[\s;(])\w+=\(/, 'array assignment'),
  rule(/\$\{#?\w+\[/, 'array index'),
  rule(/<<</, '`<<<` here-string; pipe `printf` into it'),
  rule(/[<>]\(/, 'process substitution; use a temp file'),
  rule(/&>/, '`&>`; write `>file 2>&1`'),
  rule(/\{\w+\.\.\w+\}/, '`{a..b}` brace range'),
  rule(/\$\{\w+(:\d|\/\/?|\^|,)/, 'bash parameter expansion'),
  rule(/(^|[\s;])(declare|typeset|let|shopt|source)\s/, 'bash builtin; use `.` for `source`'),
  rule(/^\s*function\s+\w+/, '`function name`; write `name() {`'),
  rule(/\[ [^\]]*==/, '`==` inside `[ ]`; use `=`'),
  rule(/\becho -e\b/, '`echo -e`; use `printf`'),
  rule(/\$(RANDOM|BASH_\w+|PIPESTATUS|EPOCHSECONDS)\b/, 'bash-only variable'),
  rule(/\bpipefail\b/, '`set -o pipefail` is missing from older dash'),
];

/** Break on the Mac whether the shell is bash or sh: bash 4+ or GNU-only flags. */
const NONPORTABLE: readonly Rule[] = [
  rule(/\b(mapfile|readarray)\b|declare\s+-A\b/, 'bash 4+; macOS ships bash 3.2'),
  rule(/\$\{\w+(,,?|\^\^?)\}/, 'bash 4+ case change `${x,,}` / `${x^^}`; use `tr`'),
  rule(
    /\bsed\b[^|;&\n]*(\s-\w*i(?=\s|$)(?!\s+(''|""))|--in-place)/,
    '`sed -i` without a suffix argument is GNU-only; write `-i.bak` or a temp file'
  ),
  rule(/\bdate\b[^|;&\n]*\s(-d|--date)\b/, 'GNU `date -d`; BSD uses `-j -f` or `-v`'),
  rule(/\bstat\b[^|;&\n]*\s(-c|--format)\b/, 'GNU `stat -c`; BSD uses `stat -f`'),
  rule(/\bgrep\b[^|;&\n]*\s-\w*P/, 'GNU `grep -P`; use `grep -E`'),
  rule(/\breadlink\b[^|;&\n]*\s-\w*f/, 'GNU `readlink -f`; BSD lacks it'),
  rule(
    /(^|[;&|({`!]|\$\(|\b(if|then|do|else|exec|sudo)\b)\s*timeout\s/,
    '`timeout` is not installed on macOS'
  ),
];

const BASH_SHEBANG = /^#!\s*\/usr\/bin\/env bash\b/;
const BASH_DIRECTIVE = /^#\s*shellcheck\s+shell=bash\b/m;
const FENCE = /^[ \t]*```(?:sh|bash|shell)[ \t]*\n(.*?)^[ \t]*```/gms;
const DECLARE_BASH_HINT =
  'declare bash with `#!/usr/bin/env bash` (change a `#!/bin/bash` shebang to it), ' +
  'or `# shellcheck shell=bash` for a sourced lib';
const IGNORE = /portable-ok: \S/;

/** One finding per offending line; comments and `portable-ok: <reason>` lines pass. */
function lint(code: string, rules: readonly Rule[]): string[] {
  const findings: string[] = [];
  code.split(/\r?\n/).forEach((line, index) => {
    if (line.trimStart().startsWith('#') || IGNORE.test(line)) return;
    for (const { pattern, why } of rules) {
      if (pattern.test(line)) findings.push(`line ${index + 1}: ${why}: ${line.trim()}`);
    }
  });
  return findings;
}

function declaresBash(code: string): boolean {
  const head = code.slice(0, 2000);
  return BASH_SHEBANG.test(head) || BASH_DIRECTIVE.test(head);
}

function checkBashDeclaration(code: string): string[] {
  return declaresBash(code) ? [] : lint(code, BASHISMS);
}

function tracked(...pathspecs: string[]): string[] {
  const out = execFileSync('git', ['ls-files', '-z', '--', ...pathspecs], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  });
  return out.split('\0').filter((path) => path !== '');
}

function read(path: string): string {
  return readFileSync(join(REPO_ROOT, path), 'utf8');
}

function dedent(text: string): string {
  const lines = text.split('\n');
  const indents = lines
    .filter((line) => line.trim() !== '')
    .map((line) => line.length - line.trimStart().length);
  const common = indents.length > 0 ? Math.min(...indents) : 0;
  return lines.map((line) => (line.trim() === '' ? line.trim() : line.slice(common))).join('\n');
}

function shellBlocks(markdown: string): string[] {
  return [...markdown.matchAll(FENCE)].map((match) => dedent(match[1] ?? ''));
}

/** Every tracked shell script plus the fenced shell blocks in skill docs. */
function shellSources(): Array<{ name: string; code: string }> {
  const sources = tracked('*.sh').map((path) => ({ name: path, code: read(path) }));
  for (const path of tracked('skills/**/*.md')) {
    shellBlocks(read(path)).forEach((code, index) => {
      sources.push({ name: `${path} block ${index + 1}`, code });
    });
  }
  return sources;
}

test('bash declaration accepts a shebang and a shellcheck directive', () => {
  assert.equal(declaresBash('#!/usr/bin/env bash\nset -euo pipefail\n'), true);
  assert.equal(declaresBash('# shellcheck shell=bash\n\nfoo() { [[ -n $1 ]]; }\n'), true);
  assert.equal(declaresBash('#!/bin/sh\necho hi\n'), false);
  assert.equal(declaresBash('echo hi\n'), false);
});

test('an undeclared file fails on each bashism', () => {
  const fixtures = [
    'if [[ -n "$x" ]]; then :; fi',
    'files=(a b)',
    'echo "${files[0]}"',
    'grep x <<< "$v"',
    'diff <(sort a) b',
    'cmd &> log',
    'for i in {1..3}; do :; done',
    'echo "${v:0:1}"',
    'echo "${v//a/b}"',
    'echo "${v^^}"',
    'source ./env',
    'declare -x FOO=1',
    'function f { :; }',
    'if [ "$a" == b ]; then :; fi',
    'echo -e "a\\n"',
    'echo "$RANDOM"',
    'set -o pipefail',
  ];
  for (const line of fixtures) {
    assert.equal(checkBashDeclaration(`#!/bin/sh\n${line}\n`).length, 1, line);
  }
});

test('a shebang other than env bash is not a declaration', () => {
  const code = '#!/bin/bash\n[[ -n "$x" ]]\n';
  assert.equal(declaresBash(code), false);
  assert.equal(checkBashDeclaration(code).length, 1);
  assert.ok(DECLARE_BASH_HINT.includes('#!/bin/bash'));
});

test('a declared bash file may use bashisms', () => {
  assert.deepEqual(
    checkBashDeclaration('#!/usr/bin/env bash\nset -euo pipefail\n[[ -n "$x" ]]\n'),
    []
  );
});

test('an undeclared file passes POSIX code', () => {
  const code = [
    '#!/bin/sh',
    'if [ -n "$x" ]; then :; fi',
    'echo "${v:-default}" "${#v}" "${v%.md}"',
    'cmd >log 2>&1',
    'f() { :; }',
    '# [[ in a comment ]] is fine',
  ].join('\n');
  assert.deepEqual(checkBashDeclaration(code), []);
});

test('the non-portable rules fail on GNU flags and bash 4', () => {
  const fixtures = [
    'mapfile -t lines < f',
    'readarray -t lines < f',
    'declare -A map',
    'echo "${v,,}"',
    'echo "${v^^}"',
    "sed -i 's/a/b/' f",
    "sed -E -i 's/a/b/' f",
    "sed --in-place 's/a/b/' f",
    'sed -i',
    'sed -n -i',
    'date -d yesterday',
    'date -u -d @0 +%s',
    'stat -c %a dir',
    "grep -P '\\d' f",
    "grep -oP '\\d' f",
    'readlink -f path',
    'timeout 5 cmd',
    'if timeout 5 cmd; then :; fi',
    'out="$(timeout 5 cmd)"',
  ];
  for (const line of fixtures) {
    assert.equal(lint(line, NONPORTABLE).length, 1, line);
  }
});

test('the non-portable rules pass the portable forms', () => {
  const good = [
    "sed -i '' 's/a/b/' f",
    "sed -i.bak 's/a/b/' f",
    "sed -i'.bak' 's/a/b/' f",
    'sed -i.bak',
    "sed 's/a/b/' f > f.tmp && mv f.tmp f",
    'sed -n 1p f',
    'date -u +%Y-%m-%d',
    'stat -f %Lp dir',
    "grep -E '[0-9]' f",
    'grep -Fx -- x f',
    'readlink path',
    'gtimeout 5 cmd',
    "echo 'timeout is 5'",
    '# timeout 5 cmd',
    'stat -c %a dir  # portable-ok: Linux-only path',
  ];
  for (const line of good) {
    assert.deepEqual(lint(line, NONPORTABLE), [], line);
  }
});

test('a portable-ok marker needs a reason', () => {
  assert.deepEqual(lint('stat -c %a dir  # portable-ok: Linux-only', NONPORTABLE), []);
  assert.equal(lint('stat -c %a dir  # portable-ok:', NONPORTABLE).length, 1);
});

test('the fence pattern finds blocks at any indent', () => {
  const doc =
    '```bash\ntop\n```\n\n1. Step\n\n   ```sh\n   nested\n   ```\n\n```python\nnot shell\n```\n';
  assert.deepEqual(shellBlocks(doc), ['top\n', 'nested\n']);
});

test('a GNU flag in an indented block is flagged', () => {
  const doc = "1. Run it\n\n   ```bash\n   sed -i 's/a/b/' f\n   ```\n";
  const blocks = shellBlocks(doc);
  assert.equal(blocks.length, 1);
  assert.equal(lint(blocks[0] ?? '', NONPORTABLE).length, 1);
});

test('the scan finds the shell scripts and skill blocks to check', () => {
  const names = shellSources().map((source) => source.name);
  assert.ok(names.includes('scripts/run_skill_node_tests.sh'));
  assert.ok(names.includes('.cursor/wk-auth.sh'));
  assert.ok(
    names.some((name) => name.startsWith('skills/')),
    'no skill shell blocks'
  );
  const indented = tracked('skills/**/*.md').filter((path) =>
    /^[ \t]+```(?:sh|bash|shell)/m.test(read(path))
  );
  assert.ok(indented.length > 0, 'no indented skill shell block to prove the scan covers them');
  for (const path of indented) {
    assert.ok(
      names.some((name) => name.startsWith(`${path} block`)),
      path
    );
  }
});

test('every tracked .sh file declares bash or has no bashisms', () => {
  const findings = tracked('*.sh').flatMap((path) =>
    checkBashDeclaration(read(path)).map((finding) => `${path} ${finding}`)
  );
  assert.deepEqual(findings, [], DECLARE_BASH_HINT);
});

test('shell code avoids bash 4 and GNU-only flags', () => {
  // .cursor/ is cloud-agent setup that only ever runs on Linux VMs and CI.
  const findings = shellSources()
    .filter(({ name }) => !name.startsWith('.cursor/'))
    .flatMap(({ name, code }) => lint(code, NONPORTABLE).map((finding) => `${name} ${finding}`));
  assert.deepEqual(findings, []);
});
